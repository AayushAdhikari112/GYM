// Workflow 7: within the owner's limits a request is applied at once and logged;
// above them it waits for the owner, then is applied automatically.
import { approvalSummary, approvalWithinRules } from '../../../src/lib/engine.js'
import { badRequest, camel, newId, notFound } from '../lib.js'
import { audit, loadMember } from './core.js'
import { applyFreeze, refundPayment, renew } from './billing.js'

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1)

async function execute(ctx, a) {
  if (a.type === 'discount') return renew(ctx, a.payload)
  if (a.type === 'refund') return refundPayment(ctx, { paymentId: a.payload.paymentId, amount: a.amount, reason: a.reason })
  if (a.type === 'freeze') return applyFreeze(ctx, { memberId: a.memberId, days: a.days, from: a.payload.from, reason: a.reason })
  if (a.type === 'expense') {
    const [row] = await ctx.q(
      'insert into expenses (id, gym_id, date, category, amount, note, recorded_by) values ($1,$2,$3,$4,$5,$6,$7) returning *',
      [newId('ex'), ctx.gym.id, a.payload.date || ctx.today, a.payload.category, a.amount, a.payload.note || '', a.requestedBy],
    )
    return camel(row)
  }
}

export async function requestApproval(ctx, { type, memberId = null, amount = 0, pct = 0, days = 0, reason = '', payload = {} }) {
  if (!['discount', 'refund', 'freeze', 'expense'].includes(type)) throw badRequest('Unknown request type')
  const who = memberId ? (await loadMember(ctx, memberId)).name : ''
  const within = approvalWithinRules(ctx.rules, type, { amount, pct, days })
  const isOwner = ctx.user.role === 'owner'
  const status = within ? 'auto' : isOwner ? 'approved' : 'pending'
  const decidedBy = within ? 'Automatic (within limit)' : isOwner ? ctx.user.name : null
  const [row] = await ctx.q(
    `insert into approvals (id, gym_id, type, member_id, amount, pct, days, reason, payload, requested_by, status, decided_by, decided_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, case when $11 = 'pending' then null else now() end) returning *`,
    [newId('ap'), ctx.gym.id, type, memberId, amount, pct, days, reason, JSON.stringify(payload), ctx.user.name, status, decidedBy],
  )
  const a = camel(row)
  await audit(ctx, `${cap(type)} request ${status === 'pending' ? 'sent for approval' : status === 'auto' ? 'auto-approved' : 'approved by owner'}`, approvalSummary(a, who))
  const result = status === 'pending' ? null : await execute(ctx, a)
  return { approval: a, result }
}

export async function decideApproval(ctx, id, approve) {
  const [row] = await ctx.q('select * from approvals where gym_id = $1 and id = $2 for update', [ctx.gym.id, id])
  if (!row) throw notFound('Request not found')
  if (row.status !== 'pending') throw badRequest('This request was already decided')
  const status = approve ? 'approved' : 'rejected'
  const [updated] = await ctx.q('update approvals set status=$1, decided_by=$2, decided_at=now() where id=$3 returning *', [status, ctx.user.name, id])
  const a = camel(updated)
  const who = a.memberId ? (await loadMember(ctx, a.memberId).catch(() => null))?.name : ''
  await audit(ctx, `${cap(a.type)} request ${status}`, approvalSummary(a, who))
  const result = approve ? await execute(ctx, a) : null
  return { approval: a, result }
}
