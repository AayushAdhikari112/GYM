// Money: renewals, dues, failed payments, refunds, day close (plan sections 2B, Workflows 3 and 6).
import { methodLabel, quoteRenewal, renewalOptionsError } from '../../../src/lib/engine.js'
import { addDays, fmtDate, money } from '../../../src/lib/utils.js'
import { badRequest, camel, newId, notFound } from '../lib.js'
import { audit, enqueueMessage, loadMember, nextCounter, statusOf } from './core.js'

export const METHOD_IDS = ['cash', 'esewa', 'khalti', 'fonepay', 'card', 'bank']

async function receiptNo(ctx) {
  const n = await nextCounter(ctx, 'receipt')
  return `RCPT-${ctx.today.slice(0, 4)}-${String(n).padStart(5, '0')}`
}

async function insertPayment(ctx, p) {
  const [row] = await ctx.q(
    `insert into payments (id, gym_id, receipt_no, member_id, plan_id, date, at, amount, total, price, discount, discount_pct,
       promo, method, kind, status, resolved, refund_of, period_start, period_end, taken_by, gateway_ref, note)
     values ($1,$2,$3,$4,$5,$6,now(),$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) returning *`,
    [
      newId('pay'), ctx.gym.id, p.receiptNo ?? null, p.memberId, p.planId ?? null, ctx.today, p.amount, p.total ?? p.amount, p.price ?? p.amount,
      p.discount ?? 0, p.discountPct ?? 0, p.promo ?? '', p.method, p.kind, p.status ?? 'paid', p.resolved ?? false, p.refundOf ?? null,
      p.periodStart ?? null, p.periodEnd ?? null, p.takenBy, p.gatewayRef ?? null, p.note ?? '',
    ],
  )
  return camel(row)
}

const takenBy = (ctx, source) => (source === 'online' ? 'Online payment link' : ctx.user.name)

export function validMethod(method) {
  if (!METHOD_IDS.includes(method)) throw badRequest(`Unknown payment method "${method}"`)
}

/** Renew (or start) a membership. Discount approval rules are applied by the caller. */
export async function renew(
  ctx,
  { memberId, planId, discountPct = 0, promo = '', paid = null, method = 'cash', note = '', source = 'desk', gatewayRef = null, months = null, extraDays = 0, startDate = null, customPrice = null },
) {
  validMethod(method)
  const opts = { months, extraDays, startDate: startDate || null, customPrice }
  const bad = renewalOptionsError(opts, ctx.today)
  if (bad) throw badRequest(bad)
  const m = await loadMember(ctx, memberId, { lock: true })
  const quote = quoteRenewal(ctx.rules, m, planId, discountPct, ctx.today, opts)
  if (!quote.plan) throw badRequest('Unknown plan')
  // a longer purchase may be priced from a longer plan (e.g. 12 months = Annual)
  planId = quote.plan.id
  const amount = Math.max(0, Math.min(quote.total, paid == null || paid === '' ? quote.total : Math.round(Number(paid) || 0)))
  const wasActive = statusOf(ctx, m) === 'active'
  const isNew = !m.endDate
  const due = quote.total - amount
  const next = {
    ...m,
    planId,
    startDate: !wasActive || !m.startDate || quote.start <= m.startDate ? quote.start : m.startDate,
    endDate: quote.end,
    balanceDue: m.balanceDue + Math.max(0, due),
    dueSince: due > 0 ? m.dueSince || ctx.today : m.dueSince,
  }
  next.lastStatus = statusOf(ctx, next)
  await ctx.q(
    'update members set plan_id=$1, start_date=$2, end_date=$3, balance_due=$4, due_since=$5, last_status=$6 where id=$7',
    [next.planId, next.startDate, next.endDate, next.balanceDue, next.dueSince, next.lastStatus, m.id],
  )
  if (promo) await ctx.q('update promos set used = used + 1 where gym_id = $1 and code = $2', [ctx.gym.id, promo])
  await ctx.q(`update payments set resolved = true where member_id = $1 and status = 'failed' and not resolved`, [m.id])

  const pay = await insertPayment(ctx, {
    receiptNo: await receiptNo(ctx),
    memberId: m.id,
    planId,
    amount,
    total: quote.total,
    price: quote.price,
    discount: quote.discount,
    discountPct: quote.pct,
    promo,
    method,
    kind: 'membership',
    periodStart: quote.start,
    periodEnd: quote.end,
    takenBy: takenBy(ctx, source),
    gatewayRef,
    note,
  })
  if (isNew) await enqueueMessage(ctx, { memberId: m.id, template: 'welcome', key: `welcome-${m.id}` })
  await enqueueMessage(ctx, {
    memberId: m.id,
    template: 'paymentReceived',
    vars: { amount: money(amount, ctx.settings.currency), receipt: pay.receiptNo },
    key: `paid-${pay.id}`,
  })
  await audit(
    ctx,
    'Membership renewed',
    `${m.name}: ${quote.months ? `${quote.months} month(s)` : quote.plan.name} ${fmtDate(quote.start)} → ${fmtDate(quote.end)}, paid ${money(amount)} by ${methodLabel(method)}` +
      (quote.extraDays ? `, +${quote.extraDays} free day(s)` : '') +
      (quote.custom ? `, manual price ${money(quote.total)} (list ${money(quote.price)})` : quote.discount ? `, discount ${quote.pct}%` : '') +
      (due > 0 ? `, ${money(due)} added to dues` : ''),
    { endDate: m.endDate, balanceDue: m.balanceDue },
    { endDate: next.endDate, balanceDue: next.balanceDue },
  )
  return pay
}

export async function payDues(ctx, { memberId, amount, method = 'cash', source = 'desk', gatewayRef = null }) {
  validMethod(method)
  const m = await loadMember(ctx, memberId, { lock: true })
  if (!(m.balanceDue > 0)) throw badRequest('This member has no dues')
  const amt = Math.max(0, Math.min(m.balanceDue, Math.round(Number(amount) || 0)))
  if (!amt) throw badRequest('Enter an amount greater than zero')
  const balance = m.balanceDue - amt
  await ctx.q('update members set balance_due=$1, due_since=$2 where id=$3', [balance, balance > 0 ? m.dueSince : null, m.id])
  await ctx.q(`update payments set resolved = true where member_id = $1 and status = 'failed' and not resolved`, [m.id])
  const pay = await insertPayment(ctx, {
    receiptNo: await receiptNo(ctx),
    memberId: m.id,
    planId: m.planId,
    amount: amt,
    method,
    kind: 'dues',
    takenBy: takenBy(ctx, source),
    gatewayRef,
  })
  await enqueueMessage(ctx, { memberId: m.id, template: 'paymentReceived', vars: { amount: money(amt, ctx.settings.currency), receipt: pay.receiptNo }, key: `paid-${pay.id}` })
  await audit(ctx, 'Dues collected', `${m.name}: ${money(amt)} by ${methodLabel(method)}, remaining ${money(balance)}`)
  return pay
}

export async function recordFailedPayment(ctx, { memberId, amount, method, gatewayRef = null }) {
  const m = await loadMember(ctx, memberId)
  const pay = await insertPayment(ctx, { memberId, planId: m.planId, amount, method, kind: 'membership', status: 'failed', takenBy: 'Online payment link', gatewayRef })
  await enqueueMessage(ctx, { memberId, template: 'failedPayment', vars: { amount: money(amount, ctx.settings.currency) }, key: `fail-${pay.id}-0` })
  await audit(ctx, 'Payment failed', `${m.name}: ${money(amount)} via ${methodLabel(method)}`)
  return pay
}

/** Executes an approved refund. */
export async function refundPayment(ctx, { paymentId, amount, reason }) {
  const [row] = await ctx.q('select * from payments where gym_id = $1 and id = $2 for update', [ctx.gym.id, paymentId])
  if (!row) throw notFound('Payment not found')
  const p = camel(row)
  const left = p.amount - p.refunded
  if (p.status !== 'paid' || p.kind === 'refund' || amount > left || amount <= 0) throw badRequest(`At most ${money(left)} can be refunded`)
  await ctx.q('update payments set refunded = refunded + $1 where id = $2', [amount, p.id])
  const ref = await insertPayment(ctx, {
    receiptNo: await receiptNo(ctx),
    memberId: p.memberId,
    planId: p.planId,
    amount: -amount,
    total: -amount,
    price: -amount,
    method: p.method,
    kind: 'refund',
    refundOf: p.receiptNo,
    takenBy: ctx.user.name,
    note: reason,
  })
  await audit(ctx, 'Refund issued', `${p.receiptNo}: ${money(amount)} — ${reason}`)
  return ref
}

export async function applyFreeze(ctx, { memberId, days, from, reason }) {
  const m = await loadMember(ctx, memberId, { lock: true })
  if (!m.endDate) throw badRequest('Member has no membership to freeze')
  const start = from && from >= ctx.today ? from : ctx.today
  const until = addDays(start, days - 1)
  const endDate = addDays(m.endDate, days)
  await ctx.q('update members set freeze_from=$1, freeze_until=$2, end_date=$3 where id=$4', [start, until, endDate, m.id])
  await ctx.q('insert into freezes (id, gym_id, member_id, from_date, until_date, days, reason) values ($1,$2,$3,$4,$5,$6,$7)', [
    newId('fz'), ctx.gym.id, m.id, start, until, days, reason || '',
  ])
  await enqueueMessage(ctx, { memberId: m.id, template: 'freeze', vars: { from: fmtDate(start), until: fmtDate(until), endDate: fmtDate(endDate) }, key: `freeze-${m.id}-${start}` })
  await audit(ctx, 'Membership frozen', `${m.name}: ${fmtDate(start)} → ${fmtDate(until)}, new end ${fmtDate(endDate)}`)
}

export async function expectedCash(ctx, date = ctx.today) {
  const [{ total }] = await ctx.q(
    `select coalesce(sum(amount), 0)::int as total from payments where gym_id = $1 and date = $2 and status = 'paid' and method = 'cash'`,
    [ctx.gym.id, date],
  )
  return total
}

export async function closeDay(ctx, { counted, note = '' }) {
  const c = Math.round(Number(counted))
  if (!Number.isFinite(c) || c < 0) throw badRequest('Enter the counted cash')
  const expected = await expectedCash(ctx)
  const diff = c - expected
  const [row] = await ctx.q(
    'insert into day_closes (id, gym_id, date, expected, counted, diff, closed_by, note) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *',
    [newId('dc'), ctx.gym.id, ctx.today, expected, c, diff, ctx.user.name, note],
  )
  await audit(ctx, diff === 0 ? 'Day closed' : 'Cash mismatch at day close', `Expected ${money(expected)}, counted ${money(c)}${diff ? `, difference ${money(diff)}` : ''}`)
  return camel(row)
}
