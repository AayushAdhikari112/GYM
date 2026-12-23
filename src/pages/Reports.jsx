import { useState } from 'react'
import { Download, Send } from 'lucide-react'
import { useGym } from '../lib/store'
import { METHODS, dailySummary, memberStatus, paidIn, sum } from '../lib/engine'
import { monthStart, moneySummary, renewalStats } from '../lib/selectors'
import { addDays, diffDays, fmtDate, money, toISODate } from '../lib/utils'
import { Button, Card, Field, PageHeader, Progress, inputCls } from '../components/ui'
import { rangeDates } from './Payments'
import { DateInput } from '../components/DateInput'

const RANGES = [
  { id: 'month', label: 'This month' },
  { id: '7d', label: 'Last 7 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
]

export default function Reports() {
  const { state, today, run, notify } = useGym()
  const cur = state.settings.currency
  const [range, setRange] = useState('month')
  const [summaryDate, setSummaryDate] = useState(addDays(today, -1))
  const [from, to] = rangeDates(range, today)
  const pays = paidIn(state, from, to)
  const ms = moneySummary(state, from, to)

  const byPlan = state.plans.map((p) => ({ label: p.name, v: sum(pays.filter((x) => x.planId === p.id && x.kind !== 'refund'), (x) => x.amount) })).sort((a, b) => b.v - a.v)
  const byMethod = METHODS.map((m) => ({ label: m.label, v: sum(pays.filter((x) => x.method === m.id), (x) => x.amount) })).sort((a, b) => b.v - a.v)
  const byStaff = Object.entries(
    pays.reduce((acc, p) => {
      acc[p.takenBy] = (acc[p.takenBy] || 0) + p.amount
      return acc
    }, {}),
  )
    .map(([label, v]) => ({ label, v }))
    .sort((a, b) => b.v - a.v)
  const discounts = sum(pays, (p) => p.discount || 0)
  const refunds = -sum(pays.filter((p) => p.kind === 'refund'), (p) => p.amount)

  const ren = renewalStats(state, today)
  const lostInRange = state.members.filter((m) => m.endDate && memberStatus(state, m, today) === 'lost' && addDays(m.endDate, state.settings.lostAfterDays) >= from && addDays(m.endDate, state.settings.lostAfterDays) <= to)
  const lengths = state.members.filter((m) => m.endDate).map((m) => diffDays(m.endDate < today ? m.endDate : today, m.joinedAt))
  const avgMonths = lengths.length ? (sum(lengths) / lengths.length / 30).toFixed(1) : '0'
  const newInRange = state.members.filter((m) => m.joinedAt >= from && m.joinedAt <= to).length
  const winback = state.payments.filter((p) => p.status === 'paid' && p.kind === 'membership' && p.date >= from && p.date <= to && state.messages.some((x) => x.memberId === p.memberId && ['winback1', 'winback2', 'finalOffer', 'expired'].includes(x.template) && toISODate(x.at) <= p.date)).length

  const monthRev = moneySummary(state, monthStart(today), today).revenue
  const monthNew = state.members.filter((m) => m.joinedAt >= monthStart(today)).length
  const summary = dailySummary(state, summaryDate)

  const exportAll = async (kind) => {
    const all = kind === 'audit' || range === 'all'
    const q = all ? '' : `?from=${from}&to=${to}`
    const name = { payments: 'accountant-sales', expenses: 'accountant-expenses', attendance: 'attendance', audit: 'audit-log' }[kind]
    await run((api) => api.download(`/exports/${kind}${q}`, `${name}-${all ? today : `${from}-to-${to}`}.csv`), { refresh: false })
  }

  const sendSummary = async () => {
    const res = await run((api) => api.post('/reports/daily-summary/send', { date: summaryDate }))
    if (res) notify('Summary queued for the owner’s WhatsApp')
  }
  return (
    <>
      <PageHeader eyebrow="Accounting, retention and goals" title="Reports">
        <select className={`${inputCls} w-auto`} value={range} onChange={(e) => setRange(e.target.value)}>
          {RANGES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </PageHeader>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <Kpi label="Revenue" value={money(ms.revenue, cur)} hint={`${ms.count} payments`} />
        <Kpi label="Expenses" value={money(ms.expenses, cur)} />
        <Kpi label="Profit" value={money(ms.profit, cur)} tone={ms.profit < 0 ? 'text-[#b2432f]' : 'text-[#3f6d41]'} />
        <Kpi label="Discounts given / refunds" value={`${money(discounts, cur)} / ${money(refunds, cur)}`} />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Breakdown title="Revenue by plan" rows={byPlan} cur={cur} color="#a8bc74" />
        <Breakdown title="Revenue by payment method" rows={byMethod} cur={cur} color="#8fb0c6" />
        <Breakdown title="Collected by" rows={byStaff} cur={cur} color="#c3b3dc" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-3 mt-3">
        <Card title="Retention and churn">
          <div className="p-4 grid grid-cols-2 gap-2 text-xs">
            <Kpi small label="Renewal rate (30 days)" value={`${ren.rate}%`} hint={`${ren.renewals} renewed, ${ren.lapsed} lapsed`} />
            <Kpi small label="New members" value={newInRange} hint="in this period" />
            <Kpi small label="Became lost" value={lostInRange.length} hint={`${state.settings.lostAfterDays}+ days after expiry`} />
            <Kpi small label="Average membership" value={`${avgMonths} months`} />
            <Kpi small label="Won back" value={winback} hint="renewed after a win-back message" />
            <Kpi small label="Opted out of marketing" value={state.members.filter((m) => m.optOut).length} />
          </div>
        </Card>

        <Card title="Goals this month">
          <div className="p-4 grid gap-4 text-xs">
            <div className="grid gap-1.5">
              <div className="flex justify-between">
                <span>Revenue</span>
                <strong>
                  {money(monthRev, cur)} / {money(state.settings.targetRevenue, cur)}
                </strong>
              </div>
              <Progress value={monthRev} max={state.settings.targetRevenue} />
            </div>
            <div className="grid gap-1.5">
              <div className="flex justify-between">
                <span>New members</span>
                <strong>
                  {monthNew} / {state.settings.targetNewMembers}
                </strong>
              </div>
              <Progress value={monthNew} max={state.settings.targetNewMembers} tone="#8fb0c6" />
            </div>
            <p className="text-[#8c948c]">Change targets in Settings.</p>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-3 mt-3">
        <Card title="Owner daily summary" subtitle="Sent automatically every night; preview or resend any day">
          <div className="p-4 grid gap-3">
            <Field label="Day">
              <DateInput className="max-w-[300px]" required today={today} max={today} value={summaryDate} onChange={setSummaryDate} />
            </Field>
            <pre className="whitespace-pre-wrap rounded-lg bg-[#e7f5dc] border border-[#cfe5be] p-3 text-[12.5px] text-[#26341f] font-sans">{summary.text}</pre>
            <Button size="sm" icon={Send} className="justify-self-start" onClick={sendSummary}>
              Send to me now
            </Button>
          </div>
        </Card>

        <Card title="Exports for your accountant" subtitle={`${range === 'all' ? 'All time' : `${fmtDate(from)} – ${fmtDate(to)}`}`}>
          <div className="p-4 grid gap-2">
            {[
              ['payments', 'Sales and receipts (CSV)'],
              ['expenses', 'Expenses (CSV)'],
              ['attendance', 'Attendance (CSV)'],
              ['audit', 'Full audit log (CSV)'],
            ].map(([k, l]) => (
              <Button key={k} variant="secondary" icon={Download} className="justify-start" onClick={() => exportAll(k)}>
                {l}
              </Button>
            ))}
            <p className="text-[11px] text-[#8c948c]">CSV files open in Excel and Google Sheets.</p>
          </div>
        </Card>
      </div>
    </>
  )
}

function Kpi({ label, value, hint, tone = 'text-[#252b26]', small }) {
  return (
    <div className={small ? 'rounded-lg bg-[#f6f8f6] p-2.5' : 'rounded-xl border border-[#e4e8e4] bg-white p-4'}>
      <span className="block text-[11px] text-[#7d867d]">{label}</span>
      <strong className={`block font-[Manrope] ${small ? 'text-[15px]' : 'text-[20px] mt-1'} ${tone}`}>{value}</strong>
      {hint && <span className="block text-[10.5px] text-[#9aa29a]">{hint}</span>}
    </div>
  )
}

function Breakdown({ title, rows, cur, color }) {
  const total = sum(rows, (r) => r.v)
  return (
    <Card title={title}>
      <ul className="p-4 grid gap-2.5">
        {rows.filter((r) => r.v !== 0).length === 0 && <li className="text-xs text-[#969d96]">No payments in this period.</li>}
        {rows
          .filter((r) => r.v !== 0)
          .map((r) => (
            <li key={r.label} className="grid gap-1 text-xs">
              <div className="flex justify-between gap-2">
                <span className="truncate">{r.label}</span>
                <strong className="whitespace-nowrap">
                  {money(r.v, cur)} <span className="font-normal text-[#9aa29a]">{total ? Math.round((r.v / total) * 100) : 0}%</span>
                </strong>
              </div>
              <div className="h-1.5 rounded-full bg-[#eef1ee]">
                <div className="h-full rounded-full" style={{ width: `${total ? Math.max(0, (r.v / total) * 100) : 0}%`, background: color }} />
              </div>
            </li>
          ))}
      </ul>
    </Card>
  )
}
