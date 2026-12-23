// Routes without staff login: the member payment link, gateway webhooks,
// the mock gateway's checkout page and the door scanner.
import { timingSafeEqual } from 'node:crypto'
import { quoteRenewal } from '../../../src/lib/engine.js'
import { addDays, fmtDate, money } from '../../../src/lib/utils.js'
import { badRequest, camel, newId, newToken, notFound } from '../lib.js'
import { buildCtx, memberOut, statusOf } from '../services/core.js'
import { payDues, recordFailedPayment, renew } from '../services/billing.js'
import { CARD_PREFIX, checkIn } from '../services/access.js'
import { requestApproval } from '../services/approvals.js'

/** Weeks in a row (ending this week or last week) with at least one visit. Weeks start on Sunday. */
function weekStreak(days, today) {
  const weekOf = (d) => {
    const t = new Date(`${d}T00:00:00Z`)
    return Math.floor((t.getTime() / 86400000 + 4) / 7) // Sunday-based week number
  }
  const weeks = new Set(days.map(weekOf))
  let w = weekOf(today)
  if (!weeks.has(w)) w -= 1 // this week has not started yet for them
  let n = 0
  while (weeks.has(w)) {
    n += 1
    w -= 1
  }
  return n
}

const ONLINE_METHODS = ['esewa', 'khalti', 'fonepay', 'card']
const GATEWAY_USER = { id: null, name: 'Payment gateway', role: 'system' }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export default async function publicRoutes(app) {
  const { db, config, gateway } = app

  async function memberByToken(q, token) {
    const [row] = await q('select * from members where pay_token = $1', [String(token)])
    if (!row) throw notFound('This payment link is not valid any more. Please contact the gym.')
    return memberOut(row)
  }

  /* ---------- Workflow 3: member opens the link from a reminder ---------- */

  app.get('/api/public/pay/:token', async (req) => {
    const m = await memberByToken(db.query, req.params.token)
    const ctx = await buildCtx(db.query, config, m.gymId, null)
    return {
      gym: { name: ctx.settings.gymName, currency: ctx.settings.currency },
      member: { firstName: m.name.split(' ')[0], status: statusOf(ctx, m), endDate: m.endDate, balanceDue: m.balanceDue, planId: m.planId },
      plans: ctx.plans.map((p) => {
        const qt = quoteRenewal(ctx.rules, m, p.id, 0, ctx.today)
        return { id: p.id, name: p.name, price: p.price, durationDays: p.durationDays, newStart: qt.start, newEnd: qt.end }
      }),
      methods: ONLINE_METHODS,
    }
  })

  app.post('/api/public/pay/:token/checkout', async (req) => {
    const { purpose = 'renew', planId, method } = req.body || {}
    if (!ONLINE_METHODS.includes(method)) throw badRequest('Choose a payment method')
    return db.tx(async (q) => {
      const m = await memberByToken(q, req.params.token)
      const ctx = await buildCtx(q, config, m.gymId, null)
      let amount
      if (purpose === 'dues') {
        if (!(m.balanceDue > 0)) throw badRequest('Nothing is due')
        amount = m.balanceDue
      } else if (purpose === 'renew') {
        const qt = quoteRenewal(ctx.rules, m, planId, 0, ctx.today)
        if (!qt.plan) throw badRequest('Choose a plan')
        amount = qt.total
      } else throw badRequest('Unknown payment')
      const [intent] = await q(
        `insert into payment_intents (id, gym_id, member_id, purpose, plan_id, amount, method, provider)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
        [newId('pi'), m.gymId, m.id, purpose, purpose === 'renew' ? planId : null, amount, method, gateway.name],
      )
      return { intentId: intent.id, amount, checkoutUrl: gateway.checkoutUrl(camel(intent)) }
    })
  })

  /* ---------- member's own page: QR card, days left, visits, receipts, freeze request ---------- */

  app.get('/api/public/me/:token', async (req) => {
    const m = await memberByToken(db.query, req.params.token)
    const ctx = await buildCtx(db.query, config, m.gymId, null)
    const tz = ctx.gym.timezone
    const plan = ctx.plans.find((p) => p.id === m.planId)
    const [visitRows, payRows, [crowd], [pendingFreeze]] = await Promise.all([
      db.query(
        `select at, (at at time zone $2)::date::text as day, result, reason from checkins
         where member_id = $1 and at > now() - interval '400 days' order by at desc`,
        [m.id, tz],
      ),
      db.query(
        `select receipt_no, date, at, amount, total, price, discount, method, kind, status, refunded, period_start, period_end, plan_id, taken_by
         from payments where member_id = $1 and status = 'paid' order by at desc limit 30`,
        [m.id],
      ),
      db.query(`select count(*)::int as n from checkins where gym_id = $1 and result = 'allowed' and at > now() - interval '90 minutes'`, [m.gymId]),
      db.query(`select days, payload, created_at from approvals where member_id = $1 and type = 'freeze' and status = 'pending' order by created_at desc limit 1`, [m.id]),
    ])
    const allowed = visitRows.filter((v) => v.result === 'allowed')
    const days = [...new Set(allowed.map((v) => v.day))]
    const month = ctx.today.slice(0, 7)
    const status = statusOf(ctx, m)
    const daysLeft = m.endDate ? Math.round((Date.parse(m.endDate) - Date.parse(ctx.today)) / 86400000) : null
    const inside = crowd?.n || 0
    return {
      gym: { name: ctx.settings.gymName, phone: ctx.settings.gymPhone, address: ctx.settings.address, currency: ctx.settings.currency, calendar: ctx.settings.calendar },
      today: ctx.today,
      member: {
        name: m.name,
        code: m.code,
        card: `${CARD_PREFIX}${m.cardCode}`,
        status,
        plan: plan ? { name: plan.name, accessStart: plan.accessStart, accessEnd: plan.accessEnd } : null,
        startDate: m.startDate,
        endDate: m.endDate,
        daysLeft,
        totalDays: m.startDate && m.endDate ? Math.round((Date.parse(m.endDate) - Date.parse(m.startDate)) / 86400000) + 1 : null,
        balanceDue: m.balanceDue,
        freezeFrom: m.freezeFrom,
        freezeUntil: m.freezeUntil,
        joinedAt: m.joinedAt,
        referralCode: m.referralCode,
      },
      stats: {
        visitsThisMonth: days.filter((d) => d.startsWith(month)).length,
        visitsTotal: days.length,
        weekStreak: weekStreak(days, ctx.today),
        lastVisit: days[0] || null,
      },
      visitDays: days.slice(0, 120),
      recentVisits: visitRows.slice(0, 15).map((v) => ({ at: v.at, result: v.result, reason: v.result === 'allowed' ? '' : v.reason })),
      receipts: payRows.map((p) => ({
        receiptNo: p.receipt_no,
        date: p.date,
        amount: p.amount,
        total: p.total,
        price: p.price,
        discount: p.discount,
        method: p.method,
        kind: p.kind,
        refunded: p.refunded,
        plan: ctx.plans.find((x) => x.id === p.plan_id)?.name || '',
        periodStart: p.period_start,
        periodEnd: p.period_end,
        takenBy: p.taken_by,
      })),
      crowd: { insideNow: inside, level: inside < 8 ? 'quiet' : inside < 20 ? 'normal' : 'busy' },
      freeze: {
        canRequest: status === 'active' && !pendingFreeze && !(m.freezeUntil && m.freezeUntil >= ctx.today),
        pending: pendingFreeze ? { days: pendingFreeze.days, from: pendingFreeze.payload?.from || null } : null,
        autoDays: ctx.settings.freezeAutoDays,
      },
    }
  })

  app.post('/api/public/me/:token/freeze', async (req) => {
    const days = Math.round(Number(req.body?.days))
    const reason = String(req.body?.reason || '').trim().slice(0, 200)
    if (!(days >= 3 && days <= 60)) throw badRequest('Choose 3 to 60 days')
    if (!reason) throw badRequest('Tell the gym why (e.g. travel, illness)')
    return db.tx(async (q) => {
      const m = await memberByToken(q, req.params.token)
      const ctx = await buildCtx(q, config, m.gymId, { id: null, name: `${m.name} (member page)`, role: 'member' })
      const from = req.body?.from || ctx.today
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || from < ctx.today || from > addDays(ctx.today, 30)) throw badRequest('Start the freeze within the next 30 days')
      if (statusOf(ctx, m) !== 'active') throw badRequest('Only an active membership can be frozen')
      const [pending] = await q(`select id from approvals where member_id = $1 and type = 'freeze' and status = 'pending'`, [m.id])
      if (pending || (m.freezeUntil && m.freezeUntil >= ctx.today)) throw badRequest('You already have a freeze requested or running')
      const { approval } = await requestApproval(ctx, { type: 'freeze', memberId: m.id, days, reason, payload: { from } })
      return { status: approval.status === 'pending' ? 'pending' : 'applied' }
    })
  })

  /* ---------- gateway webhook: payment confirms renewal and unlocks the door ---------- */

  app.post('/api/webhooks/payments/:provider', async (req, reply) => {
    if (req.params.provider !== gateway.name) return reply.status(404).send({ error: 'Unknown provider' })
    if (!gateway.verify(req.rawBody, req.headers['x-signature'])) {
      req.log.warn('payment webhook with a bad signature')
      return reply.status(401).send({ error: 'Bad signature' })
    }
    const ev = req.body || {}
    return db.tx(async (q) => {
      const [row] = await q('select * from payment_intents where id = $1 for update', [ev.intentId])
      if (!row) throw notFound('Unknown payment')
      const intent = camel(row)
      if (intent.status !== 'open') return { ok: true, duplicate: true } // gateways retry; apply once
      if (Number(ev.amount) !== intent.amount) throw badRequest('Amount does not match the payment request')
      const ctx = await buildCtx(q, config, intent.gymId, GATEWAY_USER)
      if (ev.type === 'payment.succeeded') {
        const args = { memberId: intent.memberId, method: intent.method, source: 'online', gatewayRef: ev.gatewayRef }
        const pay = intent.purpose === 'dues' ? await payDues(ctx, { ...args, amount: intent.amount }) : await renew(ctx, { ...args, planId: intent.planId })
        await q(`update payment_intents set status = 'paid', gateway_ref = $1, settled_at = now() where id = $2`, [ev.gatewayRef, intent.id])
        return { ok: true, paymentId: pay.id }
      }
      if (ev.type === 'payment.failed') {
        await recordFailedPayment(ctx, { memberId: intent.memberId, amount: intent.amount, method: intent.method, gatewayRef: ev.gatewayRef })
        await q(`update payment_intents set status = 'failed', gateway_ref = $1, settled_at = now() where id = $2`, [ev.gatewayRef, intent.id])
        return { ok: true }
      }
      throw badRequest('Unknown event')
    })
  })

  /* ---------- mock gateway (development only stand-in for eSewa / Khalti / Fonepay) ---------- */

  if (gateway.name === 'mock') {
    const page = (title, body) =>
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
      <style>body{font-family:system-ui,sans-serif;background:#f4f6f7;display:grid;place-items:center;min-height:100vh;margin:0}
      .c{background:#fff;border:1px solid #e4e8e4;border-radius:14px;padding:28px;max-width:380px;width:90%}
      button{width:100%;height:44px;border-radius:8px;border:0;font-weight:700;margin-top:10px;cursor:pointer}
      .ok{background:#202521;color:#dcff52}.no{background:#fdecea;color:#b2432f}small{color:#8c948c}a{color:#465446}</style></head>
      <body><div class="c">${body}</div></body></html>`

    app.get('/mock-gateway/checkout/:id', async (req, reply) => {
      const [i] = await db.query('select pi.*, m.name, m.pay_token from payment_intents pi join members m on m.id = pi.member_id where pi.id = $1', [req.params.id])
      if (!i) return reply.status(404).type('text/html').send(page('Not found', '<p>Payment not found.</p>'))
      if (i.status !== 'open') return reply.type('text/html').send(page('Done', `<p>This payment is already ${esc(i.status)}.</p>`))
      return reply.type('text/html').send(
        page(
          'Mock checkout',
          `<small>TEST GATEWAY — no real money</small><h2>Pay ${esc(money(i.amount))}</h2><p>${esc(i.name)} · ${esc(i.method)}</p>
          <form method="post"><input type="hidden" name="outcome" value="success"><button class="ok">Pay now</button></form>
          <form method="post"><input type="hidden" name="outcome" value="fail"><button class="no">Simulate a failed payment</button></form>`,
        ),
      )
    })

    app.post('/mock-gateway/checkout/:id', async (req, reply) => {
      const [i] = await db.query('select pi.*, m.pay_token from payment_intents pi join members m on m.id = pi.member_id where pi.id = $1', [req.params.id])
      if (!i) return reply.status(404).send({ error: 'Not found' })
      const ok = req.body?.outcome === 'success'
      const raw = JSON.stringify({ type: ok ? 'payment.succeeded' : 'payment.failed', intentId: i.id, amount: i.amount, gatewayRef: `MOCK-${newToken(8)}` })
      const res = await app.inject({ method: 'POST', url: '/api/webhooks/payments/mock', headers: { 'content-type': 'application/json', 'x-signature': gateway.sign(raw) }, payload: raw })
      const back = `${config.publicUrl}/#/pay/${i.pay_token}`
      if (res.statusCode !== 200) return reply.status(500).type('text/html').send(page('Error', `<p>Webhook failed: ${esc(res.body)}</p>`))
      if (!ok) return reply.type('text/html').send(page('Payment failed', `<h2>Payment failed</h2><p>Nothing was charged.</p><a href="${esc(back)}">Try again</a>`))
      const [m] = await db.query('select end_date from members where id = $1', [i.member_id])
      return reply.type('text/html').send(page('Paid', `<h2>Payment received</h2><p>Membership active until <b>${esc(fmtDate(m.end_date))}</b>. Door access is on and a receipt was sent.</p><a href="${esc(back)}">Back</a>`))
    })
  }

  /* ---------- door controller (Workflow 5) ---------- */

  app.post('/api/door/scan', async (req, reply) => {
    const key = Buffer.from(String(req.headers['x-device-key'] || ''))
    const expected = Buffer.from(config.doorDeviceKey)
    if (key.length !== expected.length || !timingSafeEqual(key, expected)) return reply.status(401).send({ error: 'Unknown device' })
    const { code, device = 'Door scanner', gymId } = req.body || {}
    const [gym] = gymId ? await db.query('select id from gyms where id = $1', [gymId]) : await db.query('select id from gyms order by created_at limit 1')
    if (!gym) throw notFound('Gym not found')
    const res = await db.tx(async (q) => checkIn(await buildCtx(q, config, gym.id, { id: null, name: device, role: 'device' }), { code, device }))
    // the controller only needs to know whether to open; the screen shows the reason
    return { open: res.ok, reason: res.reason, member: res.member?.name, renew: !!res.renew }
  })
}
