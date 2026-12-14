import { lastVisitMap, memberStatus, paidIn, planOf, sum } from './engine'
import { addDays, diffDays, toISODate } from './utils'

/** Members enriched with computed status, days left and last visit. */
export function memberRows(s, today) {
  const last = lastVisitMap(s)
  return s.members.map((m) => {
    const status = memberStatus(s, m, today)
    const lastVisit = last[m.id] || null
    return {
      ...m,
      status,
      plan: planOf(s, m.planId),
      daysLeft: m.endDate ? diffDays(m.endDate, today) : null,
      lastVisit,
      daysSinceVisit: lastVisit ? diffDays(today, lastVisit) : m.joinedAt ? diffDays(today, m.joinedAt) : null,
      neverVisited: !lastVisit,
    }
  })
}

export const isInactive = (r, days = 14) => r.status === 'active' && r.daysSinceVisit != null && r.daysSinceVisit >= days

export function checkinsOn(s, date) {
  return s.checkins.filter((c) => c.result === 'allowed' && toISODate(c.at) === date)
}

export function insideNow(s, now) {
  const cutoff = now.getTime() - 90 * 60000
  const seen = new Set()
  for (const c of s.checkins) {
    const t = new Date(c.at).getTime()
    if (c.result === 'allowed' && t >= cutoff && t <= now.getTime()) seen.add(c.memberId)
  }
  return seen.size
}

export function monthStart(today) {
  return `${today.slice(0, 7)}-01`
}

export function moneySummary(s, from, to) {
  const pays = paidIn(s, from, to)
  const revenue = sum(pays, (p) => p.amount)
  const cash = sum(pays.filter((p) => p.method === 'cash'), (p) => p.amount)
  const expenses = sum(s.expenses.filter((e) => e.date >= from && e.date <= to), (e) => e.amount)
  return { revenue, cash, digital: revenue - cash, expenses, profit: revenue - expenses, count: pays.length }
}

export function renewalStats(s, today) {
  const from = addDays(today, -30)
  const joinedOn = Object.fromEntries(s.members.map((m) => [m.id, m.joinedAt]))
  const renewals = s.payments.filter((p) => p.status === 'paid' && p.kind === 'membership' && p.date >= from && p.date <= today && joinedOn[p.memberId] !== p.date)
  const lapsed = s.members.filter((m) => {
    if (!m.endDate) return false
    const st = memberStatus(s, m, today)
    return (st === 'expired' || st === 'lost' || st === 'grace') && m.endDate >= from
  })
  const rate = renewals.length + lapsed.length ? Math.round((renewals.length / (renewals.length + lapsed.length)) * 100) : 100
  const week = renewals.filter((p) => p.date >= addDays(today, -6)).length
  return { renewals: renewals.length, lapsed: lapsed.length, rate, week }
}
