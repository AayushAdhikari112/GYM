import { useState } from 'react'
import { ExternalLink, FastForward, Megaphone, Play, RotateCcw } from 'lucide-react'
import { useGym } from '../lib/store'
import { TEMPLATE_META, memberOf } from '../lib/engine'
import { fmtDate, fmtDateTime } from '../lib/utils'
import { Badge, Button, Card, Empty, PageHeader, Tabs, td, th } from '../components/ui'
import { BroadcastModal } from '../components/Broadcast'

const TIMETABLE = [
  ['12:05 a.m.', 'Update membership statuses (active → grace → expired → lost, freeze ends); lock expired members'],
  ['2:00 a.m.', 'Database backup on the server (keeps the last 14 days)'],
  ['9:00 a.m.', 'Expiry reminders (7/3/1 days), expiry-day notice, win-back offers (+3/+7/+30), dues and failed-payment reminders, inactivity nudges, birthdays'],
  ['9:00 p.m.', 'Owner summary of the day: revenue, cash vs digital, new members, renewals, check-ins, issues'],
  ['Every 15 s', 'Sends queued messages; WhatsApp failures fall back to SMS, marketing waits until quiet hours end'],
  ['Always', 'Payment through a link renews the membership, sends the receipt and restores door access instantly'],
]

const STATUS_TONE = { delivered: 'green', queued: 'blue', skipped: 'gray', failed: 'red' }

export default function Automation({ go }) {
  const { state, today, run, notify, isOwner, advanceClock, resetClock } = useGym()
  const [tab, setTab] = useState('all')
  const [broadcast, setBroadcast] = useState(false)

  const msgs = state.messages.filter((m) => tab === 'all' || (tab === 'owner' ? m.kind === 'owner' : tab === 'problems' ? m.status === 'failed' || m.status === 'skipped' : m.kind === tab)).slice(0, 250)

  // the server runs these by itself at their times; this runs them again now (messages stay de-duplicated)
  const runNow = async () => {
    const status = await run((api) => api.post('/jobs/run', { job: 'status' }), { refresh: false })
    const msgs = status && (await run((api) => api.post('/jobs/run', { job: 'messages' })))
    if (!msgs) return
    const r = { ...status.result, ...msgs.result }
    const sent = (r.reminders || 0) + (r.winback || 0) + (r.dues || 0) + (r.inactivity || 0) + (r.birthdays || 0) + (r.failedRetries || 0)
    notify(`Scheduler ran: ${sent} new message(s), ${r.statusChanges || 0} status change(s)`)
  }
  const moveClock = async (days) => {
    const res = await advanceClock(days)
    if (res) notify(days === 1 ? `Moved to ${fmtDate(res.today)} and ran the scheduler` : `Moved forward ${days} days to ${fmtDate(res.today)}`)
  }

  return (
    <>
      <PageHeader eyebrow="Reminders, win-back and the owner summary run by themselves" title="Automation and messages">
        <Button variant="secondary" icon={Megaphone} onClick={() => setBroadcast(true)}>
          Message a segment
        </Button>
      </PageHeader>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1fr] gap-3 mb-3">
        <Card title="Daily scheduler" subtitle={`Last run ${state.jobRuns[0] ? fmtDateTime(state.jobRuns[0].at) : 'never'} · runs once per day automatically`}>
          <ul className="divide-y divide-[#f0f2f0]">
            {TIMETABLE.map(([t, d]) => (
              <li key={t} className="grid grid-cols-[84px_1fr] gap-3 px-4 py-2.5 text-xs">
                <strong className="text-[#303631]">{t}</strong>
                <span className="text-[#5b635b]">{d}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Test the automation" subtitle="Move the system clock forward to watch reminders, lock-outs and win-back happen">
          <div className="p-4 grid gap-3 text-xs">
            <p className="text-[#5b635b]">
              System date: <strong className="text-[#202520]">{fmtDate(today)}</strong>
              {state.clockOffset ? <Badge tone="amber" className="ml-2">Simulated +{state.clockOffset} day(s)</Badge> : <Badge tone="green" className="ml-2">Real date</Badge>}
            </p>
            <div className="flex flex-wrap gap-2">
              {isOwner && (
                <>
                  <Button size="sm" icon={Play} onClick={runNow}>
                    Run today's jobs now
                  </Button>
                  <Button size="sm" variant="secondary" icon={FastForward} onClick={() => moveClock(1)}>
                    Next day
                  </Button>
                  <Button size="sm" variant="secondary" icon={FastForward} onClick={() => moveClock(7)}>
                    +7 days
                  </Button>
                  {state.clockOffset !== 0 && (
                    <Button size="sm" variant="ghost" icon={RotateCcw} onClick={async () => (await resetClock()) && notify('Back to the real date')}>
                      Real date
                    </Button>
                  )}
                </>
              )}
            </div>
            <p className="text-[#8c948c]">Running the jobs twice never sends the same reminder twice — every message is logged and checked first.</p>
            {state.jobRuns.length > 0 && (
              <table className="w-full border-collapse mt-1">
                <thead>
                  <tr>
                    <th className={th}>Run</th>
                    <th className={`${th} text-right`}>Reminders</th>
                    <th className={`${th} text-right`}>Win-back</th>
                    <th className={`${th} text-right`}>Dues</th>
                    <th className={`${th} text-right`}>Locked</th>
                  </tr>
                </thead>
                <tbody>
                  {state.jobRuns.slice(0, 5).map((j) => (
                    <tr key={j.id}>
                      <td className={td}>{fmtDate(j.date)}</td>
                      <td className={`${td} text-right`}>{j.reminders}</td>
                      <td className={`${td} text-right`}>{j.winback}</td>
                      <td className={`${td} text-right`}>{j.dues + (j.failedRetries || 0)}</td>
                      <td className={`${td} text-right`}>{j.blocked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      </div>

      <Card
        title="Message log"
        subtitle="Every message with channel and delivery status — prevents duplicates and allows retries"
        action={
          <Tabs
            tabs={[
              { id: 'all', label: 'All' },
              { id: 'billing', label: 'Billing' },
              { id: 'marketing', label: 'Marketing' },
              { id: 'owner', label: 'Owner summary' },
              { id: 'problems', label: 'Failed / skipped' },
            ]}
            value={tab}
            onChange={setTab}
          />
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>When</th>
                <th className={th}>To</th>
                <th className={th}>Message</th>
                <th className={`${th} hidden md:table-cell`}>Channel</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {msgs.map((m) => {
                const mem = m.memberId ? memberOf(state, m.memberId) : null
                return (
                  <tr key={m.id} className="align-top">
                    <td className={`${td} whitespace-nowrap py-2.5`}>{fmtDateTime(m.at)}</td>
                    <td className={`${td} py-2.5`}>
                      {mem ? (
                        <button className="font-semibold text-[#303631] hover:underline text-left" onClick={() => go('members', { open: mem.id })}>
                          {mem.name}
                        </button>
                      ) : (
                        <strong className="text-[#303631]">{m.memberId ? 'Deleted member' : 'Owner'}</strong>
                      )}
                    </td>
                    <td className={`${td} py-2.5 min-w-[260px]`}>
                      <strong className="block text-[11px] text-[#7d867d]">{TEMPLATE_META[m.template]?.label || m.template}</strong>
                      <span className="whitespace-pre-line break-words">{m.text.replace(/https?:\S+#\/pay\/\S+/g, '[payment link]')}</span>
                      {m.link && m.template !== 'ownerSummary' && /\{link\}|payment link|#\/pay\//.test(m.text) && (
                        <a href={m.link} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#465446] hover:underline">
                          Open member payment page <ExternalLink size={11} />
                        </a>
                      )}
                    </td>
                    <td className={`${td} hidden md:table-cell py-2.5 whitespace-nowrap`}>{m.channel}</td>
                    <td className={`${td} py-2.5`}>
                      <Badge tone={STATUS_TONE[m.status]}>{m.status}</Badge>
                      {m.note && <span className="block text-[10.5px] text-[#9aa29a] mt-0.5">{m.note}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {msgs.length === 0 && <Empty>No messages yet.</Empty>}
        </div>
      </Card>

      {broadcast && <BroadcastModal onClose={() => setBroadcast(false)} />}
    </>
  )
}
