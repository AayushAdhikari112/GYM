// Owner dashboard, alerts by exception and reports (plan sections 6 and 7).
import { addDays, fmtDate, money } from '../../../src/lib/utils.js'
import { camel } from '../lib.js'
import { listMembers } from './members.js'

const localDate = (tzParam) => `(at at time zone ${tzParam})::date`

export async function moneySummary(ctx, from, to) {
  const [p] = await ctx.q(
    `select coalesce(sum(amount),0)::int as revenue,
            coalesce(sum(amount) filter (where method = 'cash'),0)::int as cash,
            count(*)::int as count,
            coalesce(sum(discount),0)::int as discounts
     from payments where gym_id = $1 and status = 'paid' and date between $2 and $3`,
    [ctx.gym.id, from, to],
  )
  const [e] = await ctx.q('select coalesce(sum(amount),0)::int as expenses from expenses where gym_id = $1 and date between $2 and $3', [ctx.gym.id, from, to])
  return { ...p, digital: p.revenue - p.cash, expenses: e.expenses, profit: p.revenue - e.expenses }
}

async function countCheckins(ctx, date, result = 'allowed') {
  const [{ n }] = await ctx.q(`select count(*)::int as n from checkins where gym_id = $1 and result = $2 and ${localDate('$4')} = $3`, [ctx.gym.id, result, date, ctx.gym.timezone])
  return n
}

export async function dailySummary(ctx, date) {
  const m = await moneySummary(ctx, date, date)
  const cur = ctx.settings.currency
  const [{ n: newMembers }] = await ctx.q('select count(*)::int as n from members where gym_id = $1 and joined_at = $2', [ctx.gym.id, date])
  const [{ n: renewals }] = await ctx.q(`select count(*)::int as n from payments where gym_id = $1 and date = $2 and status = 'paid' and kind = 'membership'`, [ctx.gym.id, date])
  const checkins = await countCheckins(ctx, date)
  const blocked = await countCheckins(ctx, date, 'blocked')
  const [{ n: pending }] = await ctx.q(`select count(*)::int as n from approvals where gym_id = $1 and status = 'pending'`, [ctx.gym.id])
  const [dues] = await ctx.q('select count(*)::int as n, coalesce(sum(balance_due),0)::int as total from members where gym_id = $1 and balance_due > 0', [ctx.gym.id])
  const [{ n: failed }] = await ctx.q(`select count(*)::int as n from payments where gym_id = $1 and date = $2 and status = 'failed'`, [ctx.gym.id, date])
  const issues = []
  if (pending) issues.push(`${pending} approval(s) waiting`)
  if (dues.n) issues.push(`${dues.n} member(s) owe ${money(dues.total, cur)}`)
  if (failed) issues.push(`${failed} failed payment(s)`)
  if (blocked) issues.push(`${blocked} blocked entr${blocked === 1 ? 'y' : 'ies'}`)
  const text =
    `${ctx.settings.gymName} — summary for ${fmtDate(date)}\n` +
    `Revenue: ${money(m.revenue, cur)} (cash ${money(m.cash, cur)}, digital ${money(m.digital, cur)})\n` +
    `New members: ${newMembers} · Renewals: ${renewals} · Check-ins: ${checkins}\n` +
    `Issues: ${issues.length ? issues.join('; ') : 'none'}`
  return { date, ...m, newMembers, renewals, checkins, blocked, issues, text }
}

export async function computeAlerts(ctx) {
  const alerts = []
  const cur = ctx.settings.currency
  const [{ n: pending }] = await ctx.q(`select count(*)::int as n from approvals where gym_id = $1 and status = 'pending'`, [ctx.gym.id])
  if (pending) alerts.push({ id: 'approvals', tone: 'amber', title: `${pending} approval(s) waiting`, page: 'approvals' })
  const [{ n: failed }] = await ctx.q(`select count(*)::int as n from payments where gym_id = $1 and status = 'failed' and not resolved`, [ctx.gym.id])
  if (failed) alerts.push({ id: 'failed-payments', tone: 'red', title: `${failed} failed payment(s)`, page: 'payments' })
  const [dues] = await ctx.q(
    `select count(*)::int as n, coalesce(sum(balance_due),0)::int as total from members
     where gym_id = $1 and balance_due > 0 and due_since is not null and ($2::date - due_since) >= $3`,
    [ctx.gym.id, ctx.today, ctx.settings.duesBlockDays],
  )
  if (dues.n) alerts.push({ id: 'dues', tone: 'red', title: `${dues.n} member(s) blocked for dues`, detail: `${money(dues.total, cur)} unpaid`, page: 'payments' })
  const sharing = await ctx.q(`select count(*)::int as n from checkins where gym_id = $1 and flag = 'sharing' and ${localDate('$3')} = $2`, [ctx.gym.id, ctx.today, ctx.gym.timezone])
  if (sharing[0].n) alerts.push({ id: 'sharing', tone: 'red', title: 'Possible pass sharing', detail: `${sharing[0].n} repeat entries blocked today`, page: 'attendance' })
  const [close] = await ctx.q('select * from day_closes where gym_id = $1 order by at desc limit 1', [ctx.gym.id])
  if (close && close.diff !== 0 && close.date >= addDays(ctx.today, -1)) {
    alerts.push({ id: 'cash', tone: 'red', title: 'Cash mismatch at day close', detail: `${fmtDate(close.date)}: ${money(close.diff, cur)} (${close.closed_by})`, page: 'payments' })
  }
  const [{ n: failedMsgs }] = await ctx.q(`select count(*)::int as n from messages where gym_id = $1 and status = 'failed' and created_at > now() - interval '7 days'`, [ctx.gym.id])
  if (failedMsgs) alerts.push({ id: 'messages', tone: 'amber', title: `${failedMsgs} message(s) failed`, page: 'automation' })
  const [{ n: locked }] = await ctx.q(`select count(*)::int as n from staff where gym_id = $1 and locked_until > now()`, [ctx.gym.id])
  if (locked) alerts.push({ id: 'login', tone: 'red', title: `${locked} staff account(s) locked after failed logins`, page: 'audit' })
  // sudden drop: yesterday vs the same weekday over the previous 4 weeks
  const y = addDays(ctx.today, -1)
  const base = []
  for (const k of [7, 14, 21, 28]) base.push(await countCheckins(ctx, addDays(y, -k)))
  const avg = base.reduce((a, b) => a + b, 0) / base.length
  const yc = await countCheckins(ctx, y)
  if (avg >= 5 && yc < avg * 0.7) alerts.push({ id: 'drop', tone: 'amber', title: 'Check-ins dropped', detail: `Yesterday ${yc} vs usual ${Math.round(avg)}`, page: 'attendance' })
  return alerts
}

export async function dashboard(ctx) {
  const isOwner = ctx.user.role === 'owner'
  const monthFrom = `${ctx.today.slice(0, 7)}-01`
  const members = await listMembers(ctx)
  const seg = (s) => members.filter((m) => m.status === s).length
  const [{ n: inside }] = await ctx.q(
    `select count(distinct member_id)::int as n from checkins where gym_id = $1 and result = 'allowed' and at between $2::timestamptz - interval '90 minutes' and $2::timestamptz`,
    [ctx.gym.id, ctx.now],
  )
  const today = await moneySummary(ctx, ctx.today, ctx.today)
  const month = await moneySummary(ctx, monthFrom, ctx.today)
  const week = []
  for (let i = 6; i >= 0; i--) {
    const d = addDays(ctx.today, -i)
    week.push({ date: d, checkins: await countCheckins(ctx, d) })
  }
  const pending = (await ctx.q(`select * from approvals where gym_id = $1 and status = 'pending' order by created_at`, [ctx.gym.id])).map(camel)
  const dues = members.filter((m) => m.balanceDue > 0)
  return {
    today: ctx.today,
    insideNow: inside,
    checkinsToday: await countCheckins(ctx, ctx.today),
    refusedToday: await countCheckins(ctx, ctx.today, 'blocked'),
    newToday: members.filter((m) => m.joinedAt === ctx.today).length,
    newThisMonth: members.filter((m) => m.joinedAt >= monthFrom).length,
    paymentsToday: today.count,
    // money is for the owner only (roles and permissions)
    money: isOwner
      ? { today, month, duesTotal: dues.reduce((t, m) => t + m.balanceDue, 0), duesMembers: dues.length, targetRevenue: ctx.settings.targetRevenue, targetNewMembers: ctx.settings.targetNewMembers }
      : null,
    expiring: members
      .filter((m) => m.status === 'active' && m.daysLeft >= 0 && m.daysLeft <= 7)
      .sort((a, b) => a.daysLeft - b.daysLeft)
      .map((m) => ({ id: m.id, name: m.name, phone: m.phone, planId: m.planId, daysLeft: m.daysLeft })),
    segments: { active: seg('active'), grace: seg('grace'), frozen: seg('frozen'), expired: seg('expired'), lost: seg('lost'), new: seg('new'), inactive14: members.filter((m) => m.status === 'active' && m.daysSinceVisit >= 14).length },
    week,
    approvals: pending,
    alerts: await computeAlerts(ctx),
  }
}

export async function revenueReport(ctx, from, to) {
  const summary = await moneySummary(ctx, from, to)
  const byPlan = await ctx.q(
    `select p.name as label, coalesce(sum(x.amount),0)::int as value from payments x left join plans p on p.id = x.plan_id
     where x.gym_id = $1 and x.status = 'paid' and x.kind <> 'refund' and x.date between $2 and $3 group by p.name order by 2 desc`,
    [ctx.gym.id, from, to],
  )
  const byMethod = await ctx.q(
    `select method as label, coalesce(sum(amount),0)::int as value from payments where gym_id = $1 and status = 'paid' and date between $2 and $3 group by method order by 2 desc`,
    [ctx.gym.id, from, to],
  )
  const byStaff = await ctx.q(
    `select taken_by as label, coalesce(sum(amount),0)::int as value from payments where gym_id = $1 and status = 'paid' and date between $2 and $3 group by taken_by order by 2 desc`,
    [ctx.gym.id, from, to],
  )
  const [{ refunds }] = await ctx.q(`select coalesce(-sum(amount),0)::int as refunds from payments where gym_id = $1 and kind = 'refund' and date between $2 and $3`, [ctx.gym.id, from, to])
  return { from, to, ...summary, refunds, byPlan, byMethod, byStaff }
}
