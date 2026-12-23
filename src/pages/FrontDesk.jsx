import { useCallback, useMemo, useRef, useState } from 'react'
import { Camera, CreditCard, DoorOpen, Search, UserPlus, Wallet } from 'lucide-react'
import { useGym } from '../lib/store'
import { memberOf } from '../lib/engine'
import { memberRows } from '../lib/selectors'
import { fmtDate, fmtTime, money, toISODate } from '../lib/utils'
import { Avatar, Badge, Button, Card, Empty, PageHeader, StatusBadge } from '../components/ui'
import { CheckinResult, DuesModal, MemberFormModal, ReceiptModal, RenewModal } from '../components/MemberDialogs'
import { ScanModal } from '../components/CardDialogs'

export default function FrontDesk({ go }) {
  const { state, today, run } = useGym()
  const cur = state.settings.currency
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState(null)
  const [result, setResult] = useState(null)
  const [modal, setModal] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const inputRef = useRef(null)

  const rows = useMemo(() => memberRows(state, today), [state, today])
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    const digits = t.replace(/\D/g, '')
    return rows
      .filter((r) => r.name.toLowerCase().includes(t) || r.code.toLowerCase() === t || r.code.toLowerCase().includes(t) || (digits.length >= 4 && r.phone.includes(digits)))
      .slice(0, 6)
  }, [q, rows])

  const sel = selected ? rows.find((r) => r.id === selected) : null

  const doCheckIn = async (id) => {
    setSelected(id)
    const res = await run((api) => api.post('/checkins', { memberId: id, device: 'Front desk' }))
    if (res) setResult({ ...res, memberId: id })
  }

  // QR card (FGC-…) from the camera or a USB scanner: the server finds the member and checks them in
  const checkInByCard = useCallback(
    async (text) => {
      const res = await run((api) => api.post('/checkins', { code: text.trim(), device: 'Front desk QR' }))
      if (res?.member) {
        setSelected(res.member.id)
        setResult({ ...res, memberId: res.member.id })
      }
      return res
    },
    [run],
  )

  const onKey = (e) => {
    if (e.key !== 'Enter') return
    const t = q.trim().toLowerCase()
    if (t.startsWith('fgc-')) {
      checkInByCard(q)
      setQ('')
      return
    }
    const exact = rows.find((r) => r.code.toLowerCase() === t)
    if (exact) {
      // scanned pass code → check in straight away
      doCheckIn(exact.id)
      setQ('')
    } else if (matches[0]) {
      setSelected(matches[0].id)
      setResult(null)
    }
  }

  const recent = state.checkins.slice(0, 14)
  const todayIns = state.checkins.filter((c) => c.result === 'allowed' && toISODate(c.at) === today).length

  const openRenewOrDues = () => {
    if (!sel) return
    setModal(sel.balanceDue > 0 && sel.status !== 'expired' && sel.status !== 'lost' ? 'dues' : 'renew')
  }

  return (
    <>
      <PageHeader eyebrow="Search · check in · take payment" title="Front desk">
        <Button variant="secondary" icon={UserPlus} onClick={() => setModal('add')}>
          New member
        </Button>
      </PageHeader>

      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-3">
        <div className="grid gap-3 content-start">
          <Card>
            <div className="p-4 grid gap-3">
              <div className="h-14 flex items-center gap-3 px-4 border-2 border-[#202521] rounded-xl bg-white">
                <Search size={20} className="text-[#697169]" />
                <input
                  ref={inputRef}
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={onKey}
                  placeholder="Name, phone, member code or scan QR card…"
                  className="min-w-0 flex-1 bg-transparent text-[16px] outline-none"
                  aria-label="Search member or scan pass"
                />
                <Button size="sm" variant="secondary" icon={Camera} onClick={() => setModal('scan')}>
                  Scan card
                </Button>
              </div>
              <p className="text-[11px] text-[#8c948c]">Scanning a QR card (camera or USB scanner) or typing a member code and pressing Enter checks the member in at once.</p>
              {matches.length > 0 && (
                <ul className="grid gap-1.5">
                  {matches.map((r) => (
                    <li key={r.id}>
                      <div
                        className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${selected === r.id ? 'border-[#202521] bg-[#fafbfa]' : 'border-[#edf0ed]'}`}
                      >
                        <button className="flex items-center gap-3 min-w-0 flex-1 text-left" onClick={() => (setSelected(r.id), setResult(null))}>
                          <Avatar name={r.name} size={34} />
                          <span className="min-w-0">
                            <strong className="block truncate text-[13px] text-[#303631]">{r.name}</strong>
                            <span className="text-[11px] text-[#8c948c]">
                              {r.code} · {r.phone}
                            </span>
                          </span>
                        </button>
                        <StatusBadge status={r.status} />
                        <Button size="sm" icon={DoorOpen} onClick={() => doCheckIn(r.id)}>
                          Check in
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {q && matches.length === 0 && <Empty>No member matches “{q}”.</Empty>}
            </div>
          </Card>

          {result && <CheckinResult result={result} member={memberOf(state, result.memberId)} onRenew={() => (setSelected(result.memberId), openRenewOrDues())} />}

          {sel && (
            <Card>
              <div className="p-4 grid gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Avatar name={sel.name} size={52} />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-[Manrope] font-bold text-lg text-[#202520]">{sel.name}</h2>
                    <p className="text-xs text-[#7d867d]">
                      {sel.code} · {sel.phone}
                    </p>
                  </div>
                  <StatusBadge status={sel.status} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <Info label="Plan" value={sel.plan?.name || '—'} />
                  <Info label="Ends" value={sel.endDate ? fmtDate(sel.endDate) : '—'} hint={sel.daysLeft != null ? (sel.daysLeft >= 0 ? `${sel.daysLeft} days left` : `${-sel.daysLeft} days ago`) : ''} />
                  <Info label="Dues" value={money(sel.balanceDue, cur)} tone={sel.balanceDue > 0 ? 'text-[#b2432f]' : ''} />
                  <Info label="Last visit" value={sel.lastVisit ? fmtDate(sel.lastVisit) : 'Never'} />
                </div>
                {sel.healthNotes && <p className="text-xs rounded-lg bg-[#fff8ee] border border-[#f1d9b8] text-[#8a5a22] px-3 py-2">Health note: {sel.healthNotes}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button icon={DoorOpen} onClick={() => doCheckIn(sel.id)}>
                    Check in
                  </Button>
                  <Button variant="accent" icon={CreditCard} onClick={() => setModal('renew')}>
                    Renew / pay
                  </Button>
                  {sel.balanceDue > 0 && (
                    <Button variant="secondary" icon={Wallet} onClick={() => setModal('dues')}>
                      Collect dues
                    </Button>
                  )}
                  <Button variant="ghost" onClick={() => go('members', { open: sel.id })}>
                    Open profile
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>

        <Card title="Door log" subtitle={`${todayIns} check-ins today`} action={<Button size="sm" variant="ghost" onClick={() => go('attendance')}>All</Button>}>
          <ul className="divide-y divide-[#f0f2f0]">
            {recent.map((c) => {
              const m = memberOf(state, c.memberId)
              return (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  <Avatar name={m?.name || '?'} size={30} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => (setSelected(c.memberId), setResult(null))}>
                    <strong className="block truncate text-[12.5px] text-[#303631]">{m?.name}</strong>
                    <span className="block truncate text-[11px] text-[#8c948c]">{c.result === 'allowed' ? c.device : c.reason}</span>
                  </button>
                  <div className="text-right">
                    <Badge tone={c.result === 'allowed' ? 'green' : 'red'}>{c.result === 'allowed' ? 'In' : 'Refused'}</Badge>
                    <span className="block text-[10px] text-[#9aa29a] mt-0.5">{toISODate(c.at) === today ? fmtTime(c.at) : fmtDate(toISODate(c.at))}</span>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>

      {modal === 'renew' && sel && <RenewModal memberId={sel.id} onClose={() => setModal(null)} onDone={setReceipt} />}
      {modal === 'dues' && sel && <DuesModal memberId={sel.id} onClose={() => setModal(null)} onDone={setReceipt} />}
      {modal === 'add' && <MemberFormModal onClose={() => setModal(null)} onCreated={(r) => (setSelected(r.member.id), r.pay && setReceipt(r.pay))} />}
      {receipt && <ReceiptModal payment={receipt} onClose={() => setReceipt(null)} />}
      {modal === 'scan' && <ScanModal onClose={() => setModal(null)} onCode={checkInByCard} />}
    </>
  )
}

function Info({ label, value, hint, tone = '' }) {
  return (
    <div className="rounded-lg bg-[#f6f8f6] p-2.5">
      <span className="block text-[10.5px] text-[#8c948c]">{label}</span>
      <strong className={`block text-[13px] text-[#252b26] ${tone}`}>{value}</strong>
      {hint && <span className="block text-[10px] text-[#9aa29a]">{hint}</span>}
    </div>
  )
}
