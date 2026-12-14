// Everything the staff screens show, in the same shape the front end's rules (src/lib/engine.js) read.
// The screens read this snapshot; every change goes through its own API endpoint.
import { addDays } from '../../../src/lib/utils.js'
import { camel } from '../lib.js'

const iso = (v) => (v instanceof Date ? v.toISOString() : v)

export async function snapshot(ctx) {
  const g = ctx.gym.id
  const isOwner = ctx.user.role === 'owner'
  const since = addDays(ctx.today, -400)
  const [members, freezes, payments, checkins, messages, approvals, expenses, promos, closes, runs, counters] = await Promise.all([
    ctx.q('select * from members where gym_id = $1 order by code', [g]),
    ctx.q('select * from freezes where gym_id = $1 order by from_date', [g]),
    ctx.q('select * from payments where gym_id = $1 and date >= $2 order by at desc', [g, since]),
    ctx.q(`select * from checkins where gym_id = $1 and at > now() - interval '120 days' order by at desc`, [g]),
    ctx.q('select * from messages where gym_id = $1 order by created_at desc limit 1500', [g]),
    ctx.q('select * from approvals where gym_id = $1 order by created_at desc limit 500', [g]),
    ctx.q('select * from expenses where gym_id = $1 and date >= $2 order by date desc', [g, since]),
    ctx.q('select * from promos where gym_id = $1 order by code', [g]),
    ctx.q('select * from day_closes where gym_id = $1 order by at desc limit 120', [g]),
    ctx.q('select * from job_runs where gym_id = $1 order by run_date desc, at desc limit 200', [g]),
    ctx.q('select name, value from counters where gym_id = $1', [g]),
  ])

  const tokens = Object.fromEntries(members.map((m) => [m.id, m.pay_token]))
  const freezeMap = {}
  for (const f of freezes) (freezeMap[f.member_id] ||= []).push({ from: f.from_date, until: f.until_date, days: f.days, reason: f.reason })

  const audit = isOwner ? (await ctx.q('select * from audit_log where gym_id = $1 order by at desc limit 1500', [g])).map((a) => ({ id: String(a.id), at: iso(a.at), user: a.user_name, role: a.role, action: a.action, detail: a.detail })) : []

  // the screens show one scheduler run per day
  const byDay = new Map()
  for (const r of runs) {
    const d = byDay.get(r.run_date) || { id: `job_${r.run_date}`, date: r.run_date, at: iso(r.at), statusChanges: 0, blocked: 0, reminders: 0, winback: 0, dues: 0, inactivity: 0, failedRetries: 0, other: 0, messagesSent: 0, jobs: [] }
    const x = r.result || {}
    d.jobs.push(r.job)
    if (iso(r.at) > d.at) d.at = iso(r.at)
    for (const k of ['statusChanges', 'blocked', 'reminders', 'winback', 'dues', 'inactivity', 'failedRetries']) d[k] += x[k] || 0
    d.other += x.birthdays || 0
    byDay.set(r.run_date, d)
  }
  const jobRuns = [...byDay.values()].slice(0, 60)
  for (const d of jobRuns) d.messagesSent = d.reminders + d.winback + d.dues + d.inactivity + d.failedRetries + d.other + d.blocked

  return {
    version: 1,
    source: 'server',
    meta: { today: ctx.today, now: ctx.now.toISOString(), timezone: ctx.gym.timezone, gymId: g },
    settings: ctx.settings,
    plans: ctx.plans,
    members: members.map((r) => {
      const m = camel(r)
      const { waiverSignedAt, waiverSignature: _sig, createdAt: _c, gymId: _g, source: _s, ...rest } = m
      return { ...rest, waiverSigned: !!waiverSignedAt, waiverSignedAt, freezeHistory: freezeMap[m.id] || [] }
    }),
    payments: payments.map((r) => {
      const { periodStart, periodEnd, gymId: _g, ...p } = camel(r)
      return { ...p, period: periodStart ? { start: periodStart, end: periodEnd } : null }
    }),
    checkins: checkins.map((r) => ({ id: r.id, memberId: r.member_id, at: iso(r.at), device: r.device, result: r.result, reason: r.reason, flag: r.flag })),
    messages: messages.map((r) => ({
      id: r.id,
      at: iso(r.created_at),
      sentAt: iso(r.sent_at),
      memberId: r.member_id,
      template: r.template,
      kind: r.kind,
      channel: r.channel === 'whatsapp' ? 'WhatsApp' : r.channel === 'sms' ? 'SMS' : r.channel === 'email' ? 'Email' : r.channel || '—',
      text: r.text,
      status: r.status,
      note: r.note,
      key: r.dedupe_key,
      attempts: r.attempts,
      link: tokens[r.member_id] ? `${ctx.config.publicUrl}/#/pay/${tokens[r.member_id]}` : null,
    })),
    approvals: approvals.map((r) => {
      const { gymId: _g, ...a } = camel(r)
      return a
    }),
    expenses: expenses.filter((e) => isOwner || e.recorded_by === ctx.user.name).map((r) => ({ id: r.id, date: r.date, category: r.category, amount: r.amount, note: r.note, by: r.recorded_by })),
    promos: promos.map((r) => ({ code: r.code, pct: r.pct, limit: r.usage_limit, used: r.used, active: r.active })),
    // staff count the drawer without seeing the expected amount
    dayCloses: closes.map((r) => ({ id: r.id, date: r.date, at: iso(r.at), counted: r.counted, by: r.closed_by, note: r.note, ...(isOwner ? { expected: r.expected, diff: r.diff } : {}) })),
    audit,
    jobRuns,
    counters: Object.fromEntries(counters.map((c) => [c.name, c.value])),
    clockOffset: ctx.settings.clockOffsetDays || 0,
    lastJobsDate: jobRuns[0]?.date || null,
  }
}
