import { useEffect, useMemo, useState } from 'react'
import { Copy, CreditCard, DoorOpen, Download, Megaphone, Pencil, QrCode, Search, Send, Snowflake, Trash2, UserPlus, Wallet, X } from 'lucide-react'
import { useGym } from '../lib/store'
import { memberOf, methodLabel, payLink, TEMPLATE_META } from '../lib/engine'
import { isInactive, memberRows } from '../lib/selectors'
import { downloadFile, fmtDate, fmtDateTime, money, toCSV } from '../lib/utils'
import { Avatar, Badge, Button, Card, Empty, PageHeader, StatusBadge, Tabs, inputCls, td, th } from '../components/ui'
import { CheckinResult, DuesModal, FreezeModal, MemberFormModal, ReceiptModal, RenewModal } from '../components/MemberDialogs'
import { BroadcastModal } from '../components/Broadcast'
import { CardModal } from '../components/CardDialogs'

const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'active', label: 'Active', test: (r) => r.status === 'active' },
  { id: 'expiring', label: 'Expiring 7d', test: (r) => r.status === 'active' && r.daysLeft >= 0 && r.daysLeft <= 7 },
  { id: 'grace', label: 'Grace', test: (r) => r.status === 'grace' },
  { id: 'frozen', label: 'Frozen', test: (r) => r.status === 'frozen' },
  { id: 'expired', label: 'Expired', test: (r) => r.status === 'expired' },
  { id: 'lost', label: 'Lost', test: (r) => r.status === 'lost' },
  { id: 'inactive', label: 'Inactive 14d+', test: (r) => isInactive(r, 14) },
  { id: 'dues', label: 'With dues', test: (r) => r.balanceDue > 0 },
  { id: 'new', label: 'Awaiting payment', test: (r) => r.status === 'new' },
]

const SEGMENT_FOR = { expiring: 'expiring', expired: 'expired', lost: 'lost', inactive: 'inactive', dues: 'dues' }

export default function Members({ params = {}, go }) {
  const { state, today, isOwner } = useGym()
  const cur = state.settings.currency
  const [filter, setFilter] = useState(params.filter || 'all')
  const [planId, setPlanId] = useState('')
  const [q, setQ] = useState(params.q || '')
  const [openId, setOpenId] = useState(params.open || null)
  const [adding, setAdding] = useState(!!params.add)
  const [broadcast, setBroadcast] = useState(false)
  const [receipt, setReceipt] = useState(null)

  useEffect(() => {
    if (params.filter) setFilter(params.filter)
    if (params.open) setOpenId(params.open)
    if (params.add) setAdding(true)
    if (params.q != null) setQ(params.q)
  }, [params])

  const rows = useMemo(() => memberRows(state, today), [state, today])
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, rows.filter(f.test).length]))
  const f = FILTERS.find((x) => x.id === filter) || FILTERS[0]
  const t = q.trim().toLowerCase()
  const list = rows
    .filter(f.test)
    .filter((r) => !planId || r.planId === planId)
    .filter((r) => !t || r.name.toLowerCase().includes(t) || r.phone.includes(t) || r.code.toLowerCase().includes(t) || r.email.toLowerCase().includes(t))
    .sort((a, b) => (a.endDate || '9') < (b.endDate || '9') ? -1 : 1)

  const exportCSV = () => {
    const csv = toCSV(list, [
      { label: 'Code', value: 'code' },
      { label: 'Name', value: 'name' },
      { label: 'Phone', value: 'phone' },
      { label: 'Email', value: 'email' },
      { label: 'Plan', value: (r) => r.plan?.name },
      { label: 'Start', value: 'startDate' },
      { label: 'End', value: 'endDate' },
      { label: 'Status', value: 'status' },
      { label: 'Dues', value: 'balanceDue' },
      { label: 'Last visit', value: 'lastVisit' },
      { label: 'Joined', value: 'joinedAt' },
      { label: 'WhatsApp consent', value: (r) => (r.consentWhatsapp ? 'yes' : 'no') },
      { label: 'Opted out', value: (r) => (r.optOut ? 'yes' : 'no') },
    ])
    downloadFile(`members-${filter}-${today}.csv`, csv)
  }

  return (
    <>
      <PageHeader eyebrow={`${rows.length} members on record`} title="Members">
        <Button variant="secondary" icon={Download} onClick={exportCSV}>
          Export
        </Button>
        <Button variant="secondary" icon={Megaphone} onClick={() => setBroadcast(true)}>
          Message segment
        </Button>
        <Button icon={UserPlus} onClick={() => setAdding(true)}>
          New member
        </Button>
      </PageHeader>

      <Card>
        <div className="p-3 sm:p-4 grid gap-3 border-b border-[#edf0ed]">
          <Tabs tabs={FILTERS.map((x) => ({ id: x.id, label: x.label, count: counts[x.id] }))} value={filter} onChange={setFilter} />
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-[200px] h-10 flex items-center gap-2 px-3 border border-[#e1e5e1] rounded-lg bg-[#fafbfa] focus-within:border-[#202521] focus-within:bg-white">
              <Search size={16} className="text-[#929992]" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, code, email" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
            </div>
            <select className={`${inputCls} w-auto`} value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">All plans</option>
              {state.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Member</th>
                <th className={`${th} hidden md:table-cell`}>Phone</th>
                <th className={th}>Plan</th>
                <th className={th}>Ends</th>
                <th className={th}>Status</th>
                <th className={`${th} hidden sm:table-cell`}>Dues</th>
                <th className={`${th} hidden lg:table-cell`}>Last visit</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="hover:bg-[#fafbfa] cursor-pointer" onClick={() => setOpenId(r.id)}>
                  <td className={td}>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={r.name} size={34} />
                      <div className="min-w-0">
                        <strong className="block truncate text-[12.5px] text-[#303631] font-semibold">{r.name}</strong>
                        <span className="text-[11px] text-[#9aa29a]">{r.code}</span>
                      </div>
                    </div>
                  </td>
                  <td className={`${td} hidden md:table-cell`}>{r.phone}</td>
                  <td className={td}>{r.plan?.name}</td>
                  <td className={td}>
                    <span className="block whitespace-nowrap">{fmtDate(r.endDate)}</span>
                    {r.daysLeft != null && (
                      <span className={`text-[10.5px] ${r.daysLeft < 0 ? 'text-[#b2432f]' : r.daysLeft <= 7 ? 'text-[#a8702f]' : 'text-[#9aa29a]'}`}>
                        {r.daysLeft >= 0 ? `${r.daysLeft}d left` : `${-r.daysLeft}d ago`}
                      </span>
                    )}
                  </td>
                  <td className={td}>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className={`${td} hidden sm:table-cell ${r.balanceDue > 0 ? 'text-[#b2432f] font-semibold' : ''}`}>{r.balanceDue > 0 ? money(r.balanceDue, cur) : '—'}</td>
                  <td className={`${td} hidden lg:table-cell`}>{r.neverVisited ? 'Never' : `${r.daysSinceVisit}d ago`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length === 0 && <Empty>No members match these filters.</Empty>}
        </div>
        <div className="h-11 flex items-center px-4 text-[11px] text-[#9aa29a] border-t border-[#f0f2f0]">
          Showing {list.length} of {rows.length}
          {isOwner && (
            <button className="ml-auto underline" onClick={() => go('settings', { section: 'data' })}>
              Import from Excel / CSV
            </button>
          )}
        </div>
      </Card>

      {openId && memberOf(state, openId) && <MemberDrawer id={openId} onClose={() => setOpenId(null)} onReceipt={setReceipt} />}
      {adding && <MemberFormModal onClose={() => setAdding(false)} onCreated={(r) => (setOpenId(r.member.id), r.pay && setReceipt(r.pay))} />}
      {broadcast && <BroadcastModal initialSegment={SEGMENT_FOR[filter] || 'active'} onClose={() => setBroadcast(false)} />}
      {receipt && <ReceiptModal payment={receipt} onClose={() => setReceipt(null)} />}
    </>
  )
}

function MemberDrawer({ id, onClose, onReceipt }) {
  const { state, today, run, notify, isOwner } = useGym()
  const cur = state.settings.currency
  const r = memberRows(state, today).find((x) => x.id === id)
  const [tab, setTab] = useState('overview')
  const [modal, setModal] = useState(null)
  const [result, setResult] = useState(null)

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !modal && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal, onClose])

  if (!r) return null
  const payments = state.payments.filter((p) => p.memberId === id)
  const visits = state.checkins.filter((c) => c.memberId === id)
  const messages = state.messages.filter((m) => m.memberId === id)

  const doCheckIn = async () => {
    const res = await run((api) => api.post('/checkins', { memberId: id, device: 'Front desk' }))
    if (res) setResult(res)
  }
  const remind = async () => {
    const res = await run((api) => api.post(`/members/${id}/remind`))
    if (res) notify(res.message ? 'Message with payment link queued' : 'This message was already sent', res.message ? 'green' : 'amber')
  }
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(payLink(r))
      notify('Payment link copied')
    } catch {
      notify(payLink(r), 'amber')
    }
  }
  const toggleOptOut = () => run((api) => api.patch(`/members/${id}`, { optOut: !r.optOut }))
  const remove = async () => {
    if (!window.confirm(`Delete ${r.name} and their personal details? Payment records are kept for accounting with the name removed. This cannot be undone.`)) return
    const res = await run((api) => api.del(`/members/${id}`))
    if (!res) return
    notify('Member deleted')
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#141815]/30" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="w-full max-w-[520px] h-full overflow-y-auto bg-white shadow-[-12px_0_40px_rgba(20,24,21,0.16)]">
        <div className="sticky top-0 z-10 bg-white border-b border-[#edf0ed] p-4 grid gap-3">
          <div className="flex items-start gap-3">
            <Avatar name={r.name} size={48} />
            <div className="min-w-0 flex-1">
              <h2 className="font-[Manrope] font-bold text-lg text-[#202520] truncate">{r.name}</h2>
              <p className="text-xs text-[#7d867d]">
                {r.code} · {r.phone}
              </p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                <StatusBadge status={r.status} />
                {r.balanceDue > 0 && <Badge tone="red">Dues {money(r.balanceDue, cur)}</Badge>}
                {r.optOut && <Badge tone="gray">Opted out of marketing</Badge>}
              </div>
            </div>
            <button className="w-8 h-8 grid place-items-center rounded-lg text-[#697169] hover:bg-[#f1f3f1]" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" icon={DoorOpen} onClick={doCheckIn}>
              Check in
            </Button>
            <Button size="sm" variant="accent" icon={CreditCard} onClick={() => setModal('renew')}>
              Renew / pay
            </Button>
            {r.balanceDue > 0 && (
              <Button size="sm" variant="secondary" icon={Wallet} onClick={() => setModal('dues')}>
                Collect dues
              </Button>
            )}
            {r.endDate && r.status !== 'lost' && (
              <Button size="sm" variant="secondary" icon={Snowflake} onClick={() => setModal('freeze')}>
                Freeze
              </Button>
            )}
            <Button size="sm" variant="secondary" icon={QrCode} onClick={() => setModal('card')}>
              Card
            </Button>
            <Button size="sm" variant="secondary" icon={Send} onClick={remind}>
              Send pay link
            </Button>
            <Button size="sm" variant="ghost" icon={Copy} onClick={copyLink}>
              Copy link
            </Button>
            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setModal('edit')}>
              Edit
            </Button>
          </div>
          {result && <CheckinResult result={result} member={r} onRenew={() => setModal(r.balanceDue > 0 && r.status !== 'expired' ? 'dues' : 'renew')} />}
          <Tabs
            tabs={[
              { id: 'overview', label: 'Overview' },
              { id: 'payments', label: 'Payments', count: payments.length },
              { id: 'visits', label: 'Visits', count: visits.length },
              { id: 'messages', label: 'Messages', count: messages.length },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        <div className="p-4">
          {tab === 'overview' && (
            <div className="grid gap-4 text-xs">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Item k="Plan" v={r.plan?.name} />
                <Item k="Membership" v={r.endDate ? `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)}` : 'Not paid yet'} />
                <Item k="Joined" v={fmtDate(r.joinedAt)} />
                <Item k="Last visit" v={r.lastVisit ? fmtDate(r.lastVisit) : 'Never'} />
                <Item k="Email" v={r.email || '—'} />
                <Item k="ID number" v={r.idNumber || '—'} />
                <Item k="Date of birth" v={r.dob ? fmtDate(r.dob) : '—'} />
                <Item k="Emergency contact" v={r.emergencyContact || '—'} />
                <Item k="Referral code" v={r.referralCode} />
                <Item k="Referred by" v={r.referredBy || '—'} />
                <Item k="Health notes" v={r.healthNotes || 'None declared'} wide />
              </dl>
              <div className="rounded-lg border border-[#edf0ed] p-3 grid gap-1.5">
                <p className="font-semibold text-[#303631]">Consent and documents</p>
                <p>WhatsApp messages: {r.consentWhatsapp ? 'Yes' : 'No — SMS used'}</p>
                <p>Entry camera: {r.consentCamera ? 'Yes' : 'No'}</p>
                <p>Waiver and health form: {r.waiverSigned ? `Signed${r.waiverSignedAt ? ` ${fmtDateTime(r.waiverSignedAt)}` : ''}` : 'Not signed'}</p>
                <button className="justify-self-start mt-1 text-[#465446] font-semibold underline" onClick={toggleOptOut}>
                  {r.optOut ? 'Resume marketing messages' : 'Stop marketing messages (STOP)'}
                </button>
              </div>
              {r.freezeHistory?.length > 0 && (
                <div className="rounded-lg border border-[#edf0ed] p-3 grid gap-1">
                  <p className="font-semibold text-[#303631]">Freeze history</p>
                  {r.freezeHistory.map((fz, i) => (
                    <p key={i}>
                      {fmtDate(fz.from)} → {fmtDate(fz.until)} ({fz.days} days) · {fz.reason}
                    </p>
                  ))}
                </div>
              )}
              {isOwner && (
                <Button size="sm" variant="danger" icon={Trash2} className="justify-self-start" onClick={remove}>
                  Delete member data
                </Button>
              )}
            </div>
          )}

          {tab === 'payments' && (
            <ul className="grid gap-2">
              {payments.length === 0 && <Empty>No payments yet.</Empty>}
              {payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-lg border border-[#edf0ed] px-3 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <strong className="block text-[12.5px] text-[#303631]">
                      {money(p.amount, cur)} · {p.kind === 'membership' ? 'Membership' : p.kind === 'dues' ? 'Dues' : 'Refund'}
                    </strong>
                    <span className="text-[#8c948c]">
                      {fmtDate(p.date)} · {methodLabel(p.method)} {p.receiptNo ? `· ${p.receiptNo}` : ''}
                    </span>
                  </div>
                  {p.status === 'failed' ? <Badge tone="red">Failed</Badge> : p.receiptNo && <Button size="sm" variant="ghost" onClick={() => onReceipt(p)}>Receipt</Button>}
                </li>
              ))}
            </ul>
          )}

          {tab === 'visits' && (
            <ul className="grid gap-1.5">
              {visits.length === 0 && <Empty>No visits yet.</Empty>}
              {visits.slice(0, 60).map((c) => (
                <li key={c.id} className="flex items-center justify-between rounded-lg border border-[#edf0ed] px-3 py-2 text-xs">
                  <span>
                    {fmtDateTime(c.at)} · {c.device}
                  </span>
                  <Badge tone={c.result === 'allowed' ? 'green' : 'red'}>{c.result === 'allowed' ? 'Allowed' : c.reason}</Badge>
                </li>
              ))}
            </ul>
          )}

          {tab === 'messages' && (
            <ul className="grid gap-2">
              {messages.length === 0 && <Empty>No messages yet.</Empty>}
              {messages.map((m) => (
                <li key={m.id} className="rounded-lg border border-[#edf0ed] px-3 py-2.5 text-xs grid gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[#303631]">{TEMPLATE_META[m.template]?.label || m.template}</strong>
                    <Badge tone={m.status === 'delivered' ? 'green' : m.status === 'queued' ? 'blue' : m.status === 'skipped' ? 'gray' : 'red'}>{m.status}</Badge>
                  </div>
                  <p className="text-[#5b635b] break-words">{m.text}</p>
                  <span className="text-[10.5px] text-[#9aa29a]">
                    {fmtDateTime(m.at)} · {m.channel}
                    {m.note ? ` · ${m.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {modal === 'renew' && <RenewModal memberId={id} onClose={() => setModal(null)} onDone={onReceipt} />}
      {modal === 'dues' && <DuesModal memberId={id} onClose={() => setModal(null)} onDone={onReceipt} />}
      {modal === 'freeze' && <FreezeModal memberId={id} onClose={() => setModal(null)} />}
      {modal === 'card' && <CardModal memberId={id} onClose={() => setModal(null)} />}
      {modal === 'edit' && <MemberFormModal memberId={id} onClose={() => setModal(null)} />}
    </div>
  )
}

function Item({ k, v, wide }) {
  return (
    <div className={wide ? 'col-span-2' : ''}>
      <dt className="text-[10.5px] text-[#9aa29a]">{k}</dt>
      <dd className="text-[12.5px] text-[#303631] break-words">{v}</dd>
    </div>
  )
}
