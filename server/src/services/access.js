// Workflow 5: door check-in. Expired, frozen, unpaid or wrong-hours members are refused.
import { fmtDate, fmtHour, money } from '../../../src/lib/utils.js'
import { newId, notFound } from '../lib.js'
import { audit, memberOut, statusOf } from './core.js'

export async function decideAccess(ctx, m) {
  const st = statusOf(ctx, m)
  if (st === 'new') return { ok: false, reason: 'No paid membership yet', renew: true }
  if (st === 'frozen') return { ok: false, reason: `Membership frozen until ${fmtDate(m.freezeUntil)}` }
  if (st === 'expired' || st === 'lost') return { ok: false, reason: `Membership expired on ${fmtDate(m.endDate)}`, renew: true }
  if (m.startDate && ctx.today < m.startDate) return { ok: false, reason: `Membership starts on ${fmtDate(m.startDate)}` }
  const plan = ctx.plans.find((p) => p.id === m.planId)
  if (plan && (ctx.hour < plan.accessStart || ctx.hour >= plan.accessEnd)) {
    return { ok: false, reason: `${plan.name} allows entry ${fmtHour(plan.accessStart)}–${fmtHour(plan.accessEnd)} only` }
  }
  const { duesBlockDays, currency } = ctx.settings
  if (m.balanceDue > 0 && m.dueSince) {
    const [{ days }] = await ctx.q('select ($1::date - $2::date)::int as days', [ctx.today, m.dueSince])
    if (days >= duesBlockDays) return { ok: false, reason: `Unpaid dues of ${money(m.balanceDue, currency)} for over ${duesBlockDays} days`, renew: true }
  }
  const [last] = await ctx.q(`select at from checkins where member_id = $1 and result = 'allowed' order by at desc limit 1`, [m.id])
  if (last) {
    const mins = (ctx.now - new Date(last.at)) / 60000
    if (mins >= 0 && mins < 20) return { ok: false, reason: `Already entered ${Math.max(1, Math.round(mins))} min ago — possible pass sharing`, flag: 'sharing' }
  }
  if (st === 'grace') return { ok: true, reason: `Grace period — membership ended ${fmtDate(m.endDate)}` }
  return { ok: true, reason: 'Valid membership' }
}

/** Text inside a member's QR card: FGC-<card code>. */
export const CARD_PREFIX = 'FGC-'

export async function checkIn(ctx, { memberId, code, device = 'Front desk' }) {
  let row
  if (memberId) {
    ;[row] = await ctx.q('select * from members where gym_id = $1 and id = $2', [ctx.gym.id, memberId])
  } else {
    const c = String(code || '').trim().toUpperCase()
    // a QR card (FGC-…) or the member code typed / scanned from a printed pass (FG-1001)
    ;[row] = c.startsWith(CARD_PREFIX)
      ? await ctx.q('select * from members where gym_id = $1 and card_code = $2', [ctx.gym.id, c.slice(CARD_PREFIX.length)])
      : await ctx.q('select * from members where gym_id = $1 and upper(code) = $2', [ctx.gym.id, c])
  }
  if (!row) throw notFound(String(code || '').toUpperCase().startsWith(CARD_PREFIX) ? 'This card is not valid any more (it may have been replaced)' : 'No member with that pass')
  const m = memberOut(row)
  const res = await decideAccess(ctx, m)
  await ctx.q('insert into checkins (id, gym_id, member_id, at, device, result, reason, flag) values ($1,$2,$3,$4,$5,$6,$7,$8)', [
    newId('ci'), ctx.gym.id, m.id, ctx.now, device, res.ok ? 'allowed' : 'blocked', res.reason, res.flag || null,
  ])
  if (res.flag === 'sharing') await audit(ctx, 'Security alert', `${m.name}: repeat entry blocked (possible pass sharing) at ${device}`)
  return { ...res, member: { id: m.id, name: m.name, code: m.code, status: statusOf(ctx, m), endDate: m.endDate, balanceDue: m.balanceDue } }
}
