import { useEffect, useMemo, useState } from 'react'
import { Download, Lock, Undo2, Wallet } from 'lucide-react'
import { useGym } from '../lib/store'
import { METHODS, expectedCash, memberOf, methodLabel } from '../lib/engine'
import { memberRows, monthStart, moneySummary } from '../lib/selectors'
import { addDays, diffDays, downloadFile, fmtDate, fmtDateTime, money, toCSV } from '../lib/utils'
import { Badge, Button, Card, Empty, Field, PageHeader, Stat, Tabs, inputCls, td, th } from '../components/ui'
import { DuesModal, ReceiptModal, RefundModal } from '../components/MemberDialogs'
import { CircleDollarSign, Banknote, Smartphone, AlertTriangle } from 'lucide-react'

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: 'month', label: 'This month' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'all', label: 'All' },
]

export function rangeDates(id, today) {
  if (id === 'today') return [today, today]
  if (id === '7d') return [addDays(today, -6), today]
  if (id === 'month') return [monthStart(today), today]
  if (id === '90d') return [addDays(today, -89), today]
  return ['0000-01-01', '9999-12-31']
}

export default function Payments({ params = {}, go }) {
  const { state, today, isOwner } = useGym()
  const cur = state.settings.currency
  const [tab, setTab] = useState(params.tab || 'transactions')
  const [range, setRange] = useState('month')
  const [method, setMethod] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [refund, setRefund] = useState(null)
  const [dues, setDues] = useState(null)

  useEffect(() => {
    if (params.tab) setTab(params.tab)
  }, [params])

  const [from, to] = rangeDates(range, today)
  const list = state.payments.filter((p) => p.date >= from && p.date <= to && (!method || p.method === method))
  const sumry = moneySummary(state, from, to)
  const failed = state.payments.filter((p) => p.status === 'failed' && !p.resolved)
  const rows = useMemo(() => memberRows(state, today), [state, today])
  const owing = rows.filter((r) => r.balanceDue > 0).sort((a, b) => (a.dueSince < b.dueSince ? -1 : 1))

  const exportCSV = () => {
    const csv = toCSV(list, [
      { label: 'Date', value: 'date' },
      { label: 'Receipt', value: 'receiptNo' },
      { label: 'Member', value: (p) => memberOf(state, p.memberId)?.name || 'Deleted member' },
      { label: 'Type', value: 'kind' },
      { label: 'Method', value: (p) => methodLabel(p.method) },
      { label: 'Amount', value: 'amount' },
      { label: 'Discount', value: 'discount' },
      { label: 'Status', value: 'status' },
      { label: 'Taken by', value: 'takenBy' },
    ])
    downloadFile(`payments-${range}-${today}.csv`, csv)
  }

  return (
    <>
      <PageHeader eyebrow="Billing, receipts, dues and cash" title="Payments">
        <Button variant="secondary" icon={Download} onClick={exportCSV}>
          Export
        </Button>
      </PageHeader>

      <div className="mb-3">
        <Tabs
          tabs={[
            { id: 'transactions', label: 'Transactions' },
            { id: 'dues', label: 'Dues ledger', count: owing.length },
            { id: 'failed', label: 'Failed', count: failed.length },
            { id: 'close', label: 'Day close' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'transactions' && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <Stat label="Collected" value={isOwner ? money(sumry.revenue, cur) : sumry.count} hint={`${sumry.count} payments`} icon={CircleDollarSign} tone="orange" />
            <Stat label="Cash" value={isOwner ? money(sumry.cash, cur) : '—'} icon={Banknote} tone="green" />
            <Stat label="Digital" value={isOwner ? money(sumry.digital, cur) : '—'} hint="eSewa, Khalti, Fonepay, card, bank" icon={Smartphone} tone="blue" />
            <Stat label="Failed / unresolved" value={failed.length} icon={AlertTriangle} tone="red" onClick={() => setTab('failed')} />
          </section>
          <Card
            action={
              <div className="flex flex-wrap gap-2">
                <select className={`${inputCls} w-auto h-9`} value={range} onChange={(e) => setRange(e.target.value)}>
                  {RANGES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <select className={`${inputCls} w-auto h-9`} value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="">All methods</option>
                  {METHODS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            }
            title="Transactions"
            subtitle="Every money action is logged"
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Member</th>
                    <th className={`${th} hidden md:table-cell`}>Receipt</th>
                    <th className={th}>Type</th>
                    <th className={`${th} hidden sm:table-cell`}>Method</th>
                    <th className={`${th} text-right`}>Amount</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, 300).map((p) => {
                    const m = memberOf(state, p.memberId)
                    const refundable = p.status === 'paid' && p.kind !== 'refund' && p.amount - (p.refunded || 0) > 0
                    return (
                      <tr key={p.id} className="hover:bg-[#fafbfa]">
                        <td className={`${td} whitespace-nowrap`}>{fmtDate(p.date)}</td>
                        <td className={td}>
                          <button className="text-left font-semibold text-[#303631] hover:underline" onClick={() => m && go('members', { open: m.id })}>
                            {m?.name || 'Deleted member'}
                          </button>
                          <span className="block text-[10.5px] text-[#9aa29a]">{p.takenBy}</span>
                        </td>
                        <td className={`${td} hidden md:table-cell`}>{p.receiptNo || '—'}</td>
                        <td className={td}>
                          {p.status === 'failed' ? (
                            <Badge tone="red">Failed{p.resolved ? ' · resolved' : ''}</Badge>
                          ) : p.kind === 'refund' ? (
                            <Badge tone="violet">Refund</Badge>
                          ) : p.kind === 'dues' ? (
                            <Badge tone="amber">Dues</Badge>
                          ) : (
                            <Badge tone="green">{p.discount ? `Membership −${p.discountPct}%` : 'Membership'}</Badge>
                          )}
                        </td>
                        <td className={`${td} hidden sm:table-cell`}>{methodLabel(p.method)}</td>
                        <td className={`${td} text-right font-semibold whitespace-nowrap ${p.amount < 0 ? 'text-[#b2432f]' : 'text-[#303631]'}`}>
                          {money(p.amount, cur)}
                          {p.refunded ? <span className="block text-[10px] font-normal text-[#b2432f]">refunded {money(p.refunded, cur)}</span> : null}
                        </td>
                        <td className={`${td} whitespace-nowrap text-right`}>
                          {p.receiptNo && (
                            <Button size="sm" variant="ghost" onClick={() => setReceipt(p)}>
                              Receipt
                            </Button>
                          )}
                          {refundable && (
                            <Button size="sm" variant="ghost" icon={Undo2} onClick={() => setRefund(p)} title="Request refund">
                              <span className="sr-only">Refund</span>
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {list.length === 0 && <Empty>No payments in this period.</Empty>}
            </div>
          </Card>
        </>
      )}

      {tab === 'dues' && (
        <Card title="Dues ledger" subtitle={`Reminders go out automatically at +2, +5 days, then weekly. Access is blocked after ${state.settings.duesBlockDays} days.`}>
          {owing.length === 0 ? (
            <Empty>No one owes anything. </Empty>
          ) : (
            <ul className="divide-y divide-[#f0f2f0]">
              {owing.map((r) => {
                const days = diffDays(today, r.dueSince)
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <button className="min-w-0 flex-1 text-left" onClick={() => go('members', { open: r.id })}>
                      <strong className="block text-[13px] text-[#303631]">{r.name}</strong>
                      <span className="text-[11px] text-[#8c948c]">
                        {r.phone} · since {fmtDate(r.dueSince)} ({days} days)
                      </span>
                    </button>
                    {days >= state.settings.duesBlockDays && <Badge tone="red">Access blocked</Badge>}
                    <strong className="text-[13px] text-[#b2432f]">{money(r.balanceDue, cur)}</strong>
                    <Button size="sm" icon={Wallet} onClick={() => setDues(r.id)}>
                      Collect
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      )}

      {tab === 'failed' && (
        <Card title="Failed payments" subtitle="The member gets a retry link instantly, again after 2 days and after 5 days">
          {failed.length === 0 ? (
            <Empty>No unresolved failed payments.</Empty>
          ) : (
            <ul className="divide-y divide-[#f0f2f0]">
              {failed.map((p) => {
                const m = memberOf(state, p.memberId)
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs">
                    <button className="min-w-0 flex-1 text-left" onClick={() => m && go('members', { open: m.id })}>
                      <strong className="block text-[13px] text-[#303631]">{m?.name}</strong>
                      <span className="text-[#8c948c]">
                        {fmtDateTime(p.at)} · {methodLabel(p.method)}
                      </span>
                    </button>
                    <strong className="text-[13px]">{money(p.amount, cur)}</strong>
                    <Button size="sm" variant="secondary" onClick={() => m && go('members', { open: m.id })}>
                      Take payment at desk
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      )}

      {tab === 'close' && <DayClose />}

      {receipt && <ReceiptModal payment={receipt} onClose={() => setReceipt(null)} />}
      {refund && <RefundModal payment={refund} onClose={() => setRefund(null)} />}
      {dues && <DuesModal memberId={dues} onClose={() => setDues(null)} onDone={setReceipt} />}
    </>
  )
}

function DayClose() {
  const { state, today, run, notify, isOwner } = useGym()
  const cur = state.settings.currency
  const expected = expectedCash(state, today)
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const todaysClose = state.dayCloses.find((d) => d.date === today)

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const rec = await run((api) => api.post('/day-closes', { counted: Number(counted), note }))
    setBusy(false)
    if (!rec) return
    // staff only learn whether it matched, not by how much
    const matched = rec.matched ?? rec.diff === 0
    notify(matched ? 'Day closed — cash matches' : rec.diff != null ? `Mismatch of ${money(rec.diff, cur)} flagged to the owner` : 'Day closed — the count did not match and the owner was alerted', matched ? 'green' : 'red')
    setCounted('')
    setNote('')
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] gap-3">
      <Card title="Close today's cash" subtitle="Count the drawer — the system compares it with cash payments recorded today">
        <form className="p-4 grid gap-3.5" onSubmit={submit}>
          {isOwner && (
            <div className="rounded-lg bg-[#f6f8f6] p-3 text-xs flex justify-between">
              <span>Expected cash in drawer</span>
              <strong className="text-[13px]">{money(expected, cur)}</strong>
            </div>
          )}
          <Field label={`Counted cash (${cur})`} hint={isOwner ? '' : 'Expected amount is hidden from staff to keep the count honest'}>
            <input className={inputCls} type="number" min="0" required value={counted} onChange={(e) => setCounted(e.target.value)} />
          </Field>
          <Field label="Note">
            <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </Field>
          {todaysClose && <p className="text-xs text-[#a8702f]">Today was already closed at {fmtDateTime(todaysClose.at)} — closing again adds a new record.</p>}
          <Button type="submit" icon={Lock} className="justify-self-start" disabled={busy}>
            {busy ? 'Saving…' : 'Close the day'}
          </Button>
        </form>
      </Card>
      <Card title="Previous day closes">
        {state.dayCloses.length === 0 ? (
          <Empty>No day closes yet.</Empty>
        ) : (
          <ul className="divide-y divide-[#f0f2f0]">
            {state.dayCloses.slice(0, 20).map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <strong className="block text-[12.5px] text-[#303631]">{fmtDate(d.date)}</strong>
                  <span className="text-[#8c948c]">
                    by {d.by}
                    {d.note ? ` · ${d.note}` : ''}
                  </span>
                </div>
                <span>
                  {isOwner ? `${money(d.expected, cur)} expected · ` : ''}
                  {money(d.counted, cur)} counted
                </span>
                {isOwner && <Badge tone={d.diff === 0 ? 'green' : 'red'}>{d.diff === 0 ? 'Match' : money(d.diff, cur)}</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
