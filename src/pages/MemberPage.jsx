// The member's own page (#/me/<private token>): QR card, days left, visits, receipts and freeze request.
// No login: the private link works like a key, the same one used in payment reminders.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CalendarDays, ChevronDown, Download, Flame, MapPin, Phone, Receipt, RefreshCw, Snowflake, Users } from 'lucide-react'
import { api } from '../lib/api'
import { methodLabel } from '../lib/engine'
import { addDays, fmtDate, money, parseDate, setDateMode } from '../lib/utils'
import { Button, Field, inputCls } from '../components/ui'
import { DateInput } from '../components/DateInput'
import { CardFace, downloadCardPng } from '../components/MemberCard'

const CROWD = {
  quiet: { label: 'Quiet', tone: 'bg-[#e6f4e1] text-[#2f6b2c]', bar: 1 },
  normal: { label: 'Normal', tone: 'bg-[#fff3d9] text-[#8a5a22]', bar: 2 },
  busy: { label: 'Busy', tone: 'bg-[#fde3dd] text-[#9c3a28]', bar: 3 },
}

export default function MemberPage({ token }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const d = await api.get(`/public/me/${encodeURIComponent(token)}`, { auth: false })
      setDateMode(d.gym.calendar)
      setData(d)
      setError('')
    } catch (e) {
      setError(e.message || 'Could not load your page')
    }
  }, [token])
  useEffect(() => {
    load()
  }, [load])

  if (error) {
    return (
      <Shell>
        <div className="rounded-xl border border-[#f4cbc2] bg-[#fff0ed] p-5 text-sm text-[#9c3a28]">{error}</div>
      </Shell>
    )
  }
  if (!data) {
    return (
      <Shell>
        <p className="text-center text-sm text-[#5b635b] py-16">Loading your membership…</p>
      </Shell>
    )
  }

  const { gym, member: m, stats, receipts, crowd, freeze, today } = data
  const cur = gym.currency
  const payUrl = `#/pay/${token}`
  const ending = m.daysLeft != null && m.daysLeft >= 0 && m.daysLeft <= 7 && m.status === 'active'
  const lapsed = ['grace', 'expired', 'lost', 'new'].includes(m.status)
  const used = m.totalDays && m.daysLeft != null ? Math.min(1, Math.max(0, 1 - (m.daysLeft + 1) / m.totalDays)) : 0
  const cardInfo = { gymName: gym.name, name: m.name, code: m.code, card: m.card, endDate: m.endDate, status: m.status, planName: m.plan?.name }

  return (
    <Shell gymName={gym.name}>
      <p className="text-[13px] text-[#5b635b]">
        Namaste, <strong className="text-[#202520]">{m.name.split(' ')[0]}</strong>
      </p>

      {m.balanceDue > 0 && (
        <Notice tone="red" icon={AlertTriangle} action={<a href={payUrl} className="font-bold underline">Pay now</a>}>
          You have {money(m.balanceDue, cur)} unpaid. Pay to keep your door access.
        </Notice>
      )}
      {lapsed && m.status !== 'new' && (
        <Notice tone="red" icon={AlertTriangle} action={<a href={payUrl} className="font-bold underline">Renew</a>}>
          {m.status === 'grace' ? `Your membership ended on ${fmtDate(m.endDate)}. You are in the grace period — renew to keep training.` : `Your membership ended on ${fmtDate(m.endDate)}. Renew to open the door again.`}
        </Notice>
      )}
      {ending && (
        <Notice tone="amber" icon={CalendarDays} action={<a href={payUrl} className="font-bold underline">Renew early</a>}>
          {m.daysLeft === 0 ? 'Your membership ends today.' : `Your membership ends in ${m.daysLeft} day${m.daysLeft > 1 ? 's' : ''}.`} Renewing early adds the new days after your current end date.
        </Notice>
      )}
      {m.status === 'frozen' && (
        <Notice tone="blue" icon={Snowflake}>
          Frozen until {fmtDate(m.freezeUntil)}. Your end date was moved to {fmtDate(m.endDate)}.
        </Notice>
      )}

      <CardFace {...cardInfo} />
      <p className="text-center text-[11.5px] text-[#7d867d] -mt-1">Show this QR code at the front desk to check in.</p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" icon={Download} onClick={() => downloadCardPng(cardInfo)}>
          Save card
        </Button>
        <a href={payUrl} className="h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-[#dcff52] text-[#202521] text-[13px] font-bold border border-[#c9ec3e]">
          <RefreshCw size={16} /> {lapsed || m.balanceDue > 0 ? 'Renew / pay' : 'Renew'}
        </a>
      </div>

      {m.endDate && (
        <Section>
          <div className="flex items-end justify-between gap-3">
            <div className="shrink-0">
              <span className="block whitespace-nowrap text-[11px] text-[#7d867d]">{m.daysLeft >= 0 ? 'Days left' : 'Days since it ended'}</span>
              <strong className="font-[Manrope] text-[34px] leading-none text-[#202520]">{Math.abs(m.daysLeft)}</strong>
            </div>
            <div className="min-w-0 text-right text-[11px] leading-snug text-[#5b635b]">
              <strong className="block text-[12px] text-[#303631]">{m.plan?.name}</strong>
              <span className="block">From {fmtDate(m.startDate)}</span>
              <span className="block">To {fmtDate(m.endDate)}</span>
            </div>
          </div>
          <div className="mt-3 h-2.5 rounded-full bg-[#eef1ee] overflow-hidden">
            <div className={`h-full rounded-full ${m.daysLeft <= 7 ? 'bg-[#ed7a66]' : 'bg-[#202521]'}`} style={{ width: `${Math.round(used * 100)}%` }} />
          </div>
          {m.plan && (m.plan.accessStart > 0 || m.plan.accessEnd < 24) && (
            <p className="mt-2 text-[11.5px] text-[#7d867d]">
              Entry allowed {m.plan.accessStart}:00 – {m.plan.accessEnd}:00
            </p>
          )}
        </Section>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Stat label="Visits this month" value={stats.visitsThisMonth} />
        <Stat label="Week streak" value={stats.weekStreak} icon={Flame} hint={stats.weekStreak ? 'weeks in a row' : 'Visit this week to start one'} />
        <Stat label="Visits this year" value={stats.visitsTotal} />
        <Stat label="Last visit" value={stats.lastVisit ? fmtDate(stats.lastVisit).split(' (')[0] : 'Not yet'} small />
      </div>

      <Section>
        <div className="flex items-center gap-3">
          <Users size={18} className="text-[#5b635b]" />
          <div className="flex-1">
            <span className="block text-[11px] text-[#7d867d]">Gym right now</span>
            <strong className="text-[14px] text-[#202520]">{crowd.insideNow} people checked in (last 90 min)</strong>
          </div>
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${CROWD[crowd.level].tone}`}>{CROWD[crowd.level].label}</span>
        </div>
        <div className="mt-2.5 grid grid-cols-3 gap-1">
          {[1, 2, 3].map((i) => (
            <span key={i} className={`h-1.5 rounded-full ${i <= CROWD[crowd.level].bar ? 'bg-[#202521]' : 'bg-[#eef1ee]'}`} />
          ))}
        </div>
      </Section>

      <VisitCalendar days={data.visitDays} today={today} />

      <Receipts receipts={receipts} cur={cur} />

      <FreezeBox token={token} freeze={freeze} today={today} onDone={load} />

      <Section>
        <h2 className="text-[13px] font-semibold text-[#303631] mb-2">Your gym</h2>
        <div className="grid gap-2 text-[12.5px] text-[#4f574f]">
          {gym.phone && (
            <a href={`tel:${gym.phone}`} className="flex items-center gap-2 hover:underline">
              <Phone size={15} /> {gym.phone}
            </a>
          )}
          {gym.address && (
            <span className="flex items-center gap-2">
              <MapPin size={15} /> {gym.address}
            </span>
          )}
          {m.referralCode && (
            <span className="rounded-lg bg-[#f6f8f6] border border-[#e8ece8] px-3 py-2">
              Bring a friend: give them your code <strong className="text-[#202520]">{m.referralCode}</strong> when they join.
            </span>
          )}
        </div>
      </Section>

      <p className="text-center text-[10.5px] text-[#9aa29a] pb-6">Keep this link private — it opens your membership. Lost your phone? Ask the front desk for a new card.</p>
    </Shell>
  )
}

function Shell({ gymName, children }) {
  return (
    <div className="min-h-screen bg-[#f4f6f7]">
      <div className="max-w-[460px] mx-auto px-4 py-5 grid gap-3">
        {gymName && <p className="text-[11px] font-bold uppercase tracking-[1.5px] text-[#7d867d]">{gymName} · My membership</p>}
        {children}
      </div>
    </div>
  )
}

function Section({ children }) {
  return <section className="rounded-xl border border-[#e4e8e4] bg-white p-4">{children}</section>
}

function Notice({ tone, icon: Icon, action, children }) {
  const tones = {
    red: 'border-[#f4cbc2] bg-[#fff0ed] text-[#9c3a28]',
    amber: 'border-[#f1d9b8] bg-[#fff8ee] text-[#8a5a22]',
    blue: 'border-[#cfe0f2] bg-[#eff6fd] text-[#2c5a86]',
  }
  return (
    <div className={`flex gap-2.5 items-start rounded-xl border p-3 text-[12.5px] ${tones[tone]}`}>
      <Icon size={16} className="shrink-0 mt-px" />
      <span className="flex-1">{children}</span>
      {action}
    </div>
  )
}

function Stat({ label, value, hint, icon: Icon, small }) {
  return (
    <div className="rounded-xl border border-[#e4e8e4] bg-white p-3">
      <span className="flex items-center gap-1 text-[11px] text-[#7d867d]">
        {Icon && <Icon size={13} className="text-[#e0793d]" />}
        {label}
      </span>
      <strong className={`block font-[Manrope] text-[#202520] ${small ? 'text-[15px] mt-1' : 'text-[24px]'}`}>{value}</strong>
      {hint && <span className="block text-[10.5px] text-[#9aa29a]">{hint}</span>}
    </div>
  )
}

/** Last five weeks; filled days are visits. */
function VisitCalendar({ days, today }) {
  const set = new Set(days)
  const end = today
  const start = addDays(end, -(parseDate(end).getDay() + 28))
  const cells = Array.from({ length: 35 }, (_, i) => addDays(start, i))
  return (
    <Section>
      <div className="flex items-center justify-between mb-2.5">
        <h2 className="text-[13px] font-semibold text-[#303631]">Last 5 weeks</h2>
        <span className="text-[11px] text-[#7d867d]">{cells.filter((d) => set.has(d)).length} visits</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-[#9aa29a] mb-1">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d) => (
          <span
            key={d}
            title={fmtDate(d)}
            className={`aspect-square rounded-md grid place-items-center text-[11px] ${
              d > end ? 'text-[#d0d5d0]' : set.has(d) ? 'bg-[#202521] text-[#dcff52] font-bold' : 'bg-[#f3f5f3] text-[#7d867d]'
            } ${d === end ? 'ring-2 ring-[#dcff52] ring-offset-1' : ''}`}
          >
            {Number(d.slice(8))}
          </span>
        ))}
      </div>
    </Section>
  )
}

function Receipts({ receipts, cur }) {
  const [open, setOpen] = useState(null)
  return (
    <Section>
      <h2 className="text-[13px] font-semibold text-[#303631] mb-2 flex items-center gap-2">
        <Receipt size={15} /> Receipts
      </h2>
      {receipts.length === 0 && <p className="text-[12px] text-[#7d867d]">No payments yet.</p>}
      <ul className="divide-y divide-[#f0f2f0]">
        {receipts.map((r) => (
          <li key={r.receiptNo || r.date + r.amount}>
            <button className="w-full flex items-center gap-3 py-2.5 text-left" onClick={() => setOpen(open === r.receiptNo ? null : r.receiptNo)} aria-expanded={open === r.receiptNo}>
              <span className="min-w-0 flex-1">
                <strong className="block text-[12.5px] text-[#303631]">{r.kind === 'dues' ? 'Dues payment' : r.kind === 'refund' ? 'Refund' : r.plan || 'Membership'}</strong>
                <span className="block text-[11px] text-[#8c948c]">{fmtDate(r.date)}</span>
              </span>
              <strong className="text-[13px] text-[#202520]">{money(r.amount, cur)}</strong>
              <ChevronDown size={15} className={`text-[#9aa29a] transition-transform ${open === r.receiptNo ? 'rotate-180' : ''}`} />
            </button>
            {open === r.receiptNo && (
              <dl className="mb-3 rounded-lg bg-[#f6f8f6] p-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11.5px]">
                <Row k="Receipt" v={r.receiptNo} />
                <Row k="Paid by" v={methodLabel(r.method)} />
                {r.periodStart && <Row k="Period" v={`${fmtDate(r.periodStart)} → ${fmtDate(r.periodEnd)}`} />}
                {r.discount > 0 && <Row k="Discount" v={`−${money(r.discount, cur)} (list ${money(r.price, cur)})`} />}
                {r.total > r.amount && r.kind === 'membership' && <Row k="Left as dues" v={money(r.total - r.amount, cur)} />}
                {r.refunded > 0 && <Row k="Refunded" v={money(r.refunded, cur)} />}
                <Row k="Taken by" v={r.takenBy} />
              </dl>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}

const Row = ({ k, v }) => (
  <>
    <dt className="text-[#7d867d]">{k}</dt>
    <dd className="text-[#303631] text-right">{v}</dd>
  </>
)

function FreezeBox({ token, freeze, today, onDone }) {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState(7)
  const [from, setFrom] = useState(today)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  if (freeze.pending) {
    return (
      <Notice tone="blue" icon={Snowflake}>
        Freeze request for {freeze.pending.days} days{freeze.pending.from ? ` from ${fmtDate(freeze.pending.from)}` : ''} is waiting for the gym to approve.
      </Notice>
    )
  }
  if (!freeze.canRequest) return msg ? <Notice tone={msg.tone} icon={Snowflake}>{msg.text}</Notice> : null

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await api.post(`/public/me/${encodeURIComponent(token)}/freeze`, { days, from, reason }, { auth: false })
      setMsg({ tone: 'blue', text: res.status === 'applied' ? 'Your membership is frozen and your end date has moved. A confirmation was sent.' : 'Request sent. The gym will approve it soon.' })
      setOpen(false)
      onDone()
    } catch (err) {
      setMsg({ tone: 'red', text: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section>
      <button className="w-full flex items-center gap-2 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Snowflake size={16} className="text-[#3f78ad]" />
        <span className="flex-1">
          <strong className="block text-[13px] text-[#303631]">Going away? Freeze your membership</strong>
          <span className="block text-[11px] text-[#7d867d]">Your end date moves forward by the days you freeze.</span>
        </span>
        <ChevronDown size={16} className={`text-[#9aa29a] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {msg && <p className={`mt-2 text-[12px] ${msg.tone === 'red' ? 'text-[#9c3a28]' : 'text-[#2c5a86]'}`}>{msg.text}</p>}
      {open && (
        <form className="mt-3 grid gap-3" onSubmit={submit}>
          <Field label="How many days?" hint={days <= freeze.autoDays ? 'Applied straight away' : `More than ${freeze.autoDays} days needs the gym's approval`}>
            <div className="grid grid-cols-5 gap-1.5">
              {[7, 10, 15, 21, 30].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDays(n)}
                  className={`h-9 rounded-lg border text-[12.5px] font-semibold ${days === n ? 'border-[#202521] bg-[#202521] text-[#dcff52]' : 'border-[#dde3de] text-[#4f574f]'}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Starting">
            <DateInput required today={today} min={today} max={addDays(today, 30)} value={from} onChange={setFrom} />
          </Field>
          <Field label="Reason">
            <input className={inputCls} value={reason} maxLength={200} placeholder="e.g. Travelling to Pokhara" onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button type="submit" icon={Snowflake} disabled={busy || !reason.trim()}>
            {busy ? 'Sending…' : `Freeze for ${days} days`}
          </Button>
        </form>
      )}
    </Section>
  )
}
