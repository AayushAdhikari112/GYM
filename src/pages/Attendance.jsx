import { useMemo, useState } from 'react'
import { Activity, Ban, DoorOpen, Send, TrendingUp } from 'lucide-react'
import { useGym } from '../lib/store'
import { memberOf } from '../lib/engine'
import { checkinsOn, insideNow, isInactive, memberRows } from '../lib/selectors'
import { addDays, fmtDate, fmtDateTime, fmtHour, toISODate } from '../lib/utils'
import { Badge, Button, Card, Empty, PageHeader, Stat, Tabs, td, th } from '../components/ui'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function Attendance({ go }) {
  const { state, today, now, run, notify } = useGym()
  const [filter, setFilter] = useState('all')
  const rows = useMemo(() => memberRows(state, today), [state, today])

  const from = addDays(today, -27)
  const recent = state.checkins.filter((c) => c.result === 'allowed' && toISODate(c.at) >= from)
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0))
  for (const c of recent) {
    const d = new Date(c.at)
    grid[d.getDay()][d.getHours()]++
  }
  const hours = Array.from({ length: 18 }, (_, i) => i + 5)
  const max = Math.max(1, ...grid.flat())
  const blockedToday = state.checkins.filter((c) => c.result === 'blocked' && toISODate(c.at) === today).length
  const avg = Math.round(recent.length / 28)
  const peak = (() => {
    let best = [0, 0, 0]
    grid.forEach((row, d) => row.forEach((v, h) => v > best[0] && (best = [v, d, h])))
    return best[0] ? `${DAYS[best[1]]} ${fmtHour(best[2])}` : '—'
  })()

  const log = state.checkins.filter((c) => filter === 'all' || (filter === 'blocked' ? c.result === 'blocked' : filter === 'flag' ? c.flag : c.result === 'allowed')).slice(0, 200)
  const inactive = rows.filter((r) => isInactive(r, 7)).sort((a, b) => b.daysSinceVisit - a.daysSinceVisit)

  const nudge = (r) => {
    run((api) => api.post(`/members/${r.id}/remind`, { template: 'inactivity' })).then((res) => res && notify(`Friendly nudge sent to ${r.name}`))
  }

  return (
    <>
      <PageHeader eyebrow="Door access, peak hours and quiet churn" title="Attendance" />
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <Stat label="Inside now" value={insideNow(state, now)} icon={Activity} tone="green" />
        <Stat label="Check-ins today" value={checkinsOn(state, today).length} hint={`Average ${avg} a day (28 days)`} icon={DoorOpen} tone="blue" />
        <Stat label="Refused today" value={blockedToday} hint="Expired, frozen, dues or wrong hours" icon={Ban} tone="red" />
        <Stat label="Busiest slot" value={peak} hint="Last 4 weeks" icon={TrendingUp} tone="violet" />
      </section>

      <Card title="Peak-hour heatmap" subtitle="Check-ins by hour and weekday, last 4 weeks — plan staff, cleaning and classes">
        <div className="p-4 overflow-x-auto">
          <table className="border-separate border-spacing-[3px] mx-auto">
            <thead>
              <tr>
                <th />
                {hours.map((h) => (
                  <th key={h} className="text-[9.5px] font-medium text-[#9aa29a] w-8">
                    {fmtHour(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <tr key={d}>
                  <td className="pr-2 text-[11px] text-[#7d867d]">{DAYS[d]}</td>
                  {hours.map((h) => {
                    const v = grid[d][h]
                    const a = v / max
                    return (
                      <td
                        key={h}
                        title={`${DAYS[d]} ${fmtHour(h)}: ${v} check-ins`}
                        className="w-8 h-7 rounded text-center text-[9.5px]"
                        style={{ background: v ? `rgba(127,157,105,${0.12 + a * 0.88})` : '#f3f5f3', color: a > 0.55 ? '#fff' : '#5d665d' }}
                      >
                        {v || ''}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-[1.5fr_1fr] gap-3 mt-3">
        <Card
          title="Access log"
          subtitle="Every door scan with result and reason"
          action={
            <Tabs
              tabs={[
                { id: 'all', label: 'All' },
                { id: 'allowed', label: 'Allowed' },
                { id: 'blocked', label: 'Refused' },
                { id: 'flag', label: 'Sharing alerts' },
              ]}
              value={filter}
              onChange={setFilter}
            />
          }
        >
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full border-collapse">
              <thead className="sticky top-0 bg-white">
                <tr>
                  <th className={th}>Time</th>
                  <th className={th}>Member</th>
                  <th className={`${th} hidden sm:table-cell`}>Device</th>
                  <th className={th}>Result</th>
                </tr>
              </thead>
              <tbody>
                {log.map((c) => {
                  const m = memberOf(state, c.memberId)
                  return (
                    <tr key={c.id}>
                      <td className={`${td} whitespace-nowrap`}>{fmtDateTime(c.at)}</td>
                      <td className={td}>
                        <button className="font-semibold text-[#303631] hover:underline text-left" onClick={() => m && go('members', { open: m.id })}>
                          {m?.name || 'Deleted member'}
                        </button>
                      </td>
                      <td className={`${td} hidden sm:table-cell`}>{c.device}</td>
                      <td className={td}>
                        {c.result === 'allowed' ? <Badge tone="green">Allowed</Badge> : <Badge tone="red">{c.reason}</Badge>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {log.length === 0 && <Empty>No entries.</Empty>}
          </div>
        </Card>

        <Card title="Inactive members" subtitle="Active plan but no visit for 7+ days. Nudges go out automatically at 7 and 14 days.">
          {inactive.length === 0 ? (
            <Empty>Everyone has been in this week.</Empty>
          ) : (
            <ul className="divide-y divide-[#f0f2f0]">
              {inactive.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                  <button className="min-w-0 flex-1 text-left" onClick={() => go('members', { open: r.id })}>
                    <strong className="block truncate text-[12.5px] text-[#303631]">{r.name}</strong>
                    <span className="text-[11px] text-[#8c948c]">{r.neverVisited ? `Joined ${fmtDate(r.joinedAt)}, never visited` : `Last visit ${fmtDate(r.lastVisit)}`}</span>
                  </button>
                  <Badge tone={r.daysSinceVisit >= 14 ? 'red' : 'amber'}>{r.daysSinceVisit} days</Badge>
                  <Button size="sm" variant="secondary" icon={Send} onClick={() => nudge(r)}>
                    <span className="hidden sm:inline">Nudge</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
