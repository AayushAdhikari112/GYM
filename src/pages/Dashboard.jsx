import { useMemo } from 'react'
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  CircleDollarSign,
  DoorOpen,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react'
import { useGym } from '../lib/store'
import { approvalSummary, computeAlerts, memberOf } from '../lib/engine'
import { checkinsOn, insideNow, isInactive, memberRows, monthStart, moneySummary, renewalStats } from '../lib/selectors'
import { addDays, fmtDateTime, money, parseDate, toISODate } from '../lib/utils'
import { Avatar, Badge, Button, Card, Empty, PageHeader, Progress, Stat } from '../components/ui'

const ALERT_TONE = { red: 'border-[#f4cbc2] bg-[#fff6f4] text-[#9c3a28]', amber: 'border-[#f1d9b8] bg-[#fffaf2] text-[#8a5a22]' }

export default function Dashboard({ go }) {
  const { state, today, now, user, isOwner, run, notify } = useGym()
  const cur = state.settings.currency
  const rows = useMemo(() => memberRows(state, today), [state, today])

  const todayIns = checkinsOn(state, today).length
  const inside = insideNow(state, now)
  const newToday = state.members.filter((m) => m.joinedAt === today).length
  const todayMoney = moneySummary(state, today, today)
  const month = moneySummary(state, monthStart(today), today)
  const dues = rows.filter((r) => r.balanceDue > 0)
  const duesTotal = dues.reduce((t, r) => t + r.balanceDue, 0)
  const ren = renewalStats(state, today)
  const expiring = rows.filter((r) => r.status === 'active' && r.daysLeft >= 0 && r.daysLeft <= 7).sort((a, b) => a.daysLeft - b.daysLeft)
  const alerts = computeAlerts(state, today, now)
  const pending = state.approvals.filter((a) => a.status === 'pending')
  const newThisMonth = state.members.filter((m) => m.joinedAt >= monthStart(today)).length

  const seg = (st) => rows.filter((r) => r.status === st).length
  const inactive = rows.filter((r) => isInactive(r, 14)).length

  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, i - 6)
    return { d, n: checkinsOn(state, d).length, label: parseDate(d).toLocaleDateString('en-GB', { weekday: 'short' }) }
  })
  const maxWeek = Math.max(1, ...week.map((w) => w.n))

  const remind = (r) => {
    run((api) => api.post(`/members/${r.id}/remind`, { template: 'reminder' })).then((res) => res && notify(`Reminder with payment link sent to ${r.name}`))
  }
  const decide = async (a, ok) => {
    const res = await run((api) => api.post(`/approvals/${a.id}/decide`, { approve: ok }))
    if (res) notify(ok ? 'Approved — applied automatically' : 'Rejected — requester notified', ok ? 'green' : 'amber')
  }

  const hour = now.getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <>
      <PageHeader eyebrow={parseDate(today).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} title={`${greet}, ${user.name.split(' ')[0]}`}>
        <Button variant="secondary" icon={DoorOpen} onClick={() => go('desk')}>
          Front desk
        </Button>
        <Button icon={UserPlus} onClick={() => go('members', { add: true })}>
          New member
        </Button>
      </PageHeader>

      {/* Today at a glance */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Today at a glance">
        <Stat label="Inside now" value={inside} hint="Checked in during the last 90 min" icon={Activity} tone="green" onClick={() => go('attendance')} />
        <Stat label="Check-ins today" value={todayIns} hint={`${state.checkins.filter((c) => c.result === 'blocked' && toISODate(c.at) === today).length} refused at the door`} icon={DoorOpen} tone="blue" onClick={() => go('attendance')} />
        <Stat label="New sign-ups today" value={newToday} hint={`${newThisMonth} this month`} icon={UserPlus} tone="violet" onClick={() => go('members')} />
        <Stat
          label="Revenue today"
          value={isOwner ? money(todayMoney.revenue, cur) : todayMoney.count}
          hint={isOwner ? `Cash ${money(todayMoney.cash, cur)} · digital ${money(todayMoney.digital, cur)}` : 'payments taken'}
          icon={CircleDollarSign}
          tone="orange"
          onClick={() => go('payments')}
        />
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[1.4fr_1fr] gap-3 mt-3">
        <div className="grid gap-3 content-start">
          {/* Alerts by exception */}
          <Card title="Needs your attention" subtitle="Alerts by exception — everything else runs automatically">
            {alerts.length === 0 ? (
              <div className="flex items-center gap-2.5 p-4 text-[13px] text-[#4f7d51]">
                <ShieldCheck size={18} /> All clear. No problems need you right now.
              </div>
            ) : (
              <ul className="grid gap-2 p-3">
                {alerts.map((a) => (
                  <li key={a.id}>
                    <button onClick={() => go(a.page)} className={`w-full flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left hover:brightness-[0.98] ${ALERT_TONE[a.tone]}`}>
                      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                      <span className="min-w-0">
                        <strong className="block text-[13px]">{a.title}</strong>
                        <span className="block text-[11.5px] opacity-80">{a.detail}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Renewals */}
          <Card
            title="Renewals"
            subtitle={`Reminders go out automatically ${state.settings.reminderDays.join(' / ')} days before expiry`}
            action={
              <div className="flex gap-4 text-right">
                <div>
                  <p className="text-[10px] text-[#9aa29a] uppercase">Renewed this week</p>
                  <strong className="text-sm text-[#303631]">{ren.week}</strong>
                </div>
                <div>
                  <p className="text-[10px] text-[#9aa29a] uppercase">Renewal rate (30d)</p>
                  <strong className="text-sm text-[#303631]">{ren.rate}%</strong>
                </div>
              </div>
            }
          >
            {expiring.length === 0 ? (
              <Empty>No memberships expire in the next 7 days.</Empty>
            ) : (
              <ul className="divide-y divide-[#f0f2f0]">
                {expiring.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                    <Avatar name={r.name} size={32} />
                    <button className="min-w-0 flex-1 text-left" onClick={() => go('members', { open: r.id })}>
                      <strong className="block truncate text-[12.5px] text-[#303631]">{r.name}</strong>
                      <span className="text-[11px] text-[#8c948c]">
                        {r.plan?.name} · {r.phone}
                      </span>
                    </button>
                    <Badge tone={r.daysLeft <= 1 ? 'red' : r.daysLeft <= 3 ? 'amber' : 'gray'}>{r.daysLeft === 0 ? 'Ends today' : `${r.daysLeft} day${r.daysLeft > 1 ? 's' : ''} left`}</Badge>
                    <Button size="sm" variant="secondary" icon={Send} onClick={() => remind(r)}>
                      <span className="hidden sm:inline">Remind</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Attendance */}
          <Card title="Check-ins this week" subtitle="Door scans that were allowed">
            <div className="h-48 flex items-end gap-2 sm:gap-3 px-4 pb-3 pt-6">
              {week.map((w) => (
                <div key={w.d} className="flex-1 h-full flex flex-col items-center justify-end gap-1.5">
                  <span className="text-[10px] text-[#7c847c] font-semibold">{w.n}</span>
                  <div className={`w-full rounded-t ${w.d === today ? 'bg-[#a8bc74]' : 'bg-[#d6e3b2]'}`} style={{ height: `${(w.n / maxWeek) * 75}%`, minHeight: 4 }} />
                  <span className="text-[10px] text-[#969e96]">{w.label}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="grid gap-3 content-start">
          {/* Money */}
          {isOwner && (
            <Card title="Money this month" subtitle="Revenue vs target, cash vs digital" action={<Button size="sm" variant="ghost" onClick={() => go('reports')}>Reports</Button>}>
              <div className="p-4 grid gap-3">
                <div>
                  <div className="flex items-baseline justify-between">
                    <strong className="font-[Manrope] text-2xl text-[#252b26]">{money(month.revenue, cur)}</strong>
                    <span className="text-[11px] text-[#8c948c]">target {money(state.settings.targetRevenue, cur)}</span>
                  </div>
                  <div className="mt-2">
                    <Progress value={month.revenue} max={state.settings.targetRevenue} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <MiniStat label="Cash" value={money(month.cash, cur)} />
                  <MiniStat label="Digital" value={money(month.digital, cur)} />
                  <MiniStat label="Expenses" value={money(month.expenses, cur)} onClick={() => go('expenses')} />
                  <MiniStat label="Profit" value={money(month.profit, cur)} tone={month.profit < 0 ? 'text-[#b2432f]' : 'text-[#3f6d41]'} />
                  <MiniStat label="Dues outstanding" value={money(duesTotal, cur)} hint={`${dues.length} member(s)`} onClick={() => go('payments', { tab: 'dues' })} />
                  <MiniStat label="New members" value={`${newThisMonth} / ${state.settings.targetNewMembers}`} hint="goal this month" />
                </div>
              </div>
            </Card>
          )}

          {/* Approvals */}
          <Card title="Approvals" subtitle="Discounts, refunds, freezes and expenses above your limits" action={pending.length > 0 && <Badge tone="amber">{pending.length} pending</Badge>}>
            {pending.length === 0 ? (
              <Empty>Nothing waiting for approval.</Empty>
            ) : (
              <ul className="divide-y divide-[#f0f2f0]">
                {pending.slice(0, 5).map((a) => (
                  <li key={a.id} className="px-4 py-3 grid gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Badge tone="violet" dot={false} className="capitalize">
                          {a.type}
                        </Badge>
                        <p className="mt-1 text-[12.5px] text-[#303631]">{approvalSummary(a, memberOf(state, a.memberId)?.name)}</p>
                        <p className="text-[11px] text-[#8c948c]">
                          by {a.requestedBy} · {fmtDateTime(a.createdAt)}
                        </p>
                      </div>
                    </div>
                    {isOwner ? (
                      <div className="flex gap-2">
                        <Button size="sm" variant="success" icon={CheckCircle2} onClick={() => decide(a, true)}>
                          Approve
                        </Button>
                        <Button size="sm" variant="danger" icon={XCircle} onClick={() => decide(a, false)}>
                          Reject
                        </Button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#a8702f]">Waiting for the owner</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Members */}
          <Card title="Members" subtitle="Tap a segment to open it and message it">
            <div className="grid grid-cols-3 gap-2 p-3">
              {[
                ['Active', seg('active'), 'active', 'text-[#3f6d41]'],
                ['Grace', seg('grace'), 'grace', 'text-[#a8702f]'],
                ['Frozen', seg('frozen'), 'frozen', 'text-[#4d7491]'],
                ['Expired', seg('expired'), 'expired', 'text-[#b2432f]'],
                ['Lost', seg('lost'), 'lost', 'text-[#69716a]'],
                ['Inactive 14d+', inactive, 'inactive', 'text-[#6d5d8c]'],
              ].map(([label, n, f, tone]) => (
                <button key={f} onClick={() => go('members', { filter: f })} className="rounded-lg border border-[#edf0ed] p-2.5 text-left hover:bg-[#fafbfa]">
                  <strong className={`block font-[Manrope] text-xl ${tone}`}>{n}</strong>
                  <span className="text-[11px] text-[#8c948c]">{label}</span>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Automation" subtitle="What the system did on its own">
            <div className="p-4 text-xs text-[#5b635b] grid gap-1.5">
              {state.jobRuns[0] ? (
                <>
                  <p className="flex items-center gap-2">
                    <BellRing size={14} /> Last scheduler run {fmtDateTime(state.jobRuns[0].at)}
                  </p>
                  <p>
                    {state.jobRuns[0].reminders} expiry reminders · {state.jobRuns[0].winback} win-back · {state.jobRuns[0].dues} dues · {state.jobRuns[0].inactivity} inactivity nudges ·{' '}
                    {state.jobRuns[0].blocked} members locked out
                  </p>
                </>
              ) : (
                <p>The scheduler has not run yet.</p>
              )}
              <Button size="sm" variant="secondary" className="mt-1 justify-self-start" icon={Users} onClick={() => go('automation')}>
                Open message log
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}

function MiniStat({ label, value, hint, tone = 'text-[#252b26]', onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={`rounded-lg bg-[#f6f8f6] p-2.5 text-left ${onClick ? 'hover:bg-[#eef2ee]' : ''}`}>
      <span className="block text-[10.5px] text-[#8c948c]">{label}</span>
      <strong className={`block text-[13.5px] ${tone}`}>{value}</strong>
      {hint && <span className="block text-[10px] text-[#9aa29a]">{hint}</span>}
    </Tag>
  )
}
