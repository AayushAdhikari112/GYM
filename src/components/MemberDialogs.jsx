import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Printer } from 'lucide-react'
import { useGym } from '../lib/store'
import { METHODS, memberOf, methodLabel, planOf, quoteRenewal } from '../lib/engine'
import { addDays, fmtDate, fmtDateTime, money, normalisePhone } from '../lib/utils'
import { Button, Check, Field, Modal, inputCls } from './ui'

/* ---------- plan + payment block shared by sign-up and renewal ---------- */

function PaymentFields({ member, form, setForm }) {
  const { state, today, isOwner } = useGym()
  const cur = state.settings.currency
  const q = quoteRenewal(state, member, form.planId, form.discountPct, today)
  const limit = state.settings.discountLimitPct
  const needsApproval = Number(form.discountPct) > limit && !isOwner
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const applyPromo = (code) => {
    const p = state.promos.find((x) => x.code === code.trim().toUpperCase() && x.active)
    setForm((f) => ({ ...f, promo: p ? p.code : '', discountPct: p ? p.pct : f.discountPct, promoInput: code }))
  }
  const promoInvalid = form.promoInput && !state.promos.find((x) => x.code === form.promoInput.trim().toUpperCase() && x.active)
  const promoUsedUp = form.promo && (() => {
    const p = state.promos.find((x) => x.code === form.promo)
    return p && p.used >= p.limit
  })()

  return (
    <div className="grid gap-3.5">
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Membership plan">
          <select className={inputCls} value={form.planId} onChange={set('planId')}>
            {state.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {money(p.price, cur)} / {p.durationDays} days
              </option>
            ))}
          </select>
        </Field>
        <Field label="Promo code" hint={promoInvalid ? 'Code not found or inactive' : promoUsedUp ? 'This code reached its usage limit' : form.promo ? `${form.promo} applied` : 'Optional'}>
          <input className={inputCls} value={form.promoInput || ''} placeholder="e.g. NEWYEAR10" onChange={(e) => applyPromo(e.target.value)} />
        </Field>
        <Field label="Discount %" hint={`Above ${limit}% needs owner approval`}>
          <input className={inputCls} type="number" min="0" max="100" value={form.discountPct} onChange={set('discountPct')} />
        </Field>
        <Field label="Payment method">
          <select className={inputCls} value={form.method} onChange={set('method')}>
            {METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Amount paid now (${cur})`} hint="Pay less to record the rest as dues">
          <input className={inputCls} type="number" min="0" value={form.paid ?? ''} placeholder={String(q.total)} onChange={set('paid')} />
        </Field>
      </div>

      <div className="rounded-lg bg-[#f6f8f6] border border-[#e8ece8] p-3.5 text-xs text-[#4f574f] grid gap-1.5">
        <div className="flex justify-between">
          <span>{q.plan?.name} price</span>
          <span>{money(q.price, cur)}</span>
        </div>
        {q.discount > 0 && (
          <div className="flex justify-between text-[#4f7d51]">
            <span>Discount ({q.pct}%)</span>
            <span>−{money(q.discount, cur)}</span>
          </div>
        )}
        <div className="flex justify-between font-semibold text-[#202520] text-[13px]">
          <span>Total</span>
          <span>{money(q.total, cur)}</span>
        </div>
        {form.paid !== '' && form.paid != null && Number(form.paid) < q.total && (
          <div className="flex justify-between text-[#a8702f]">
            <span>Recorded as dues</span>
            <span>{money(q.total - Math.max(0, Number(form.paid) || 0), cur)}</span>
          </div>
        )}
        <div className="pt-1.5 mt-0.5 border-t border-[#e3e8e3] text-[#7a827a]">
          Valid {fmtDate(q.start)} → {fmtDate(q.end)}
        </div>
      </div>

      {needsApproval && (
        <div className="flex gap-2 items-start rounded-lg border border-[#f1d9b8] bg-[#fff8ee] p-3 text-xs text-[#8a5a22]">
          <AlertTriangle size={15} className="shrink-0 mt-px" />
          <span>
            {form.discountPct}% is above your {limit}% limit. This will be sent to the owner for approval; the membership starts once approved.
          </span>
        </div>
      )}
    </div>
  )
}

const blankPay = (planId) => ({ planId, discountPct: 0, promo: '', promoInput: '', method: 'cash', paid: '' })

/** What the server needs for a renewal; discounts are routed through approvals on the server. */
const renewalBody = (form) => ({
  planId: form.planId,
  discountPct: Number(form.discountPct) || 0,
  promo: form.promo || '',
  method: form.method,
  paid: form.paid === '' || form.paid == null ? null : Number(form.paid),
  reason: form.promo ? `Promo ${form.promo}` : form.reason || 'Desk discount',
})

/** Prevents double submits while a request is running. */
function useSubmit() {
  const [busy, setBusy] = useState(false)
  const wrap = (fn) => async (e) => {
    e?.preventDefault?.()
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } finally {
      setBusy(false)
    }
  }
  return [busy, wrap]
}

export function RenewModal({ memberId, onClose, onDone }) {
  const { state, run, notify } = useGym()
  const m = memberOf(state, memberId)
  const [form, setForm] = useState(() => blankPay(m?.planId || state.plans[0].id))
  const [busy, wrap] = useSubmit()
  if (!m) return null

  const submit = wrap(async () => {
    const res = await run((api) => api.post(`/members/${m.id}/renew`, renewalBody(form)))
    if (!res) return
    if (res.approval?.status === 'pending') notify('Discount sent to the owner for approval', 'amber')
    else notify(`${m.name} renewed — receipt sent`)
    onClose()
    if (res.payment) onDone?.(res.payment)
  })

  return (
    <Modal open title={`Renew / pay — ${m.name}`} subtitle={`${m.code} · current end date ${fmtDate(m.endDate)}`} onClose={onClose} width="max-w-[560px]">
      <form className="grid gap-4" onSubmit={submit}>
        <PaymentFields member={m} form={form} setForm={setForm} />
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Confirm payment'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function DuesModal({ memberId, onClose, onDone }) {
  const { state, run, notify } = useGym()
  const m = memberOf(state, memberId)
  const [amount, setAmount] = useState(m?.balanceDue || 0)
  const [method, setMethod] = useState('cash')
  const [busy, wrap] = useSubmit()
  if (!m) return null
  const submit = wrap(async () => {
    const res = await run((api) => api.post(`/members/${m.id}/dues`, { amount: Number(amount), method }))
    if (!res) return
    notify(`Collected ${money(res.payment.amount)} from ${m.name}`)
    onClose()
    onDone?.(res.payment)
  })
  return (
    <Modal open title="Collect dues" subtitle={`${m.name} owes ${money(m.balanceDue, state.settings.currency)}`} onClose={onClose}>
      <form className="grid gap-3.5" onSubmit={submit}>
        <Field label="Amount" hint="Instalments are fine — the rest stays on the ledger">
          <input className={inputCls} type="number" min="1" max={m.balanceDue} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Method">
          <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Record payment'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function FreezeModal({ memberId, onClose }) {
  const { state, today, run, notify } = useGym()
  const m = memberOf(state, memberId)
  const [days, setDays] = useState(14)
  const [from, setFrom] = useState(today)
  const [reason, setReason] = useState('')
  const [busy, wrap] = useSubmit()
  if (!m) return null
  const submit = wrap(async () => {
    const res = await run((api) => api.post(`/members/${m.id}/freeze`, { days: Number(days), reason, from }))
    if (!res) return
    const pending = res.approval?.status === 'pending'
    notify(pending ? 'Freeze sent to the owner for approval' : `Membership frozen for ${days} days`, pending ? 'amber' : 'green')
    onClose()
  })
  return (
    <Modal open title="Freeze membership" subtitle={`${m.name} · end date moves forward by the frozen days`} onClose={onClose}>
      <form className="grid gap-3.5" onSubmit={submit}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date">
            <input className={inputCls} type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Days" hint={`Up to ${state.settings.freezeAutoDays} days is automatic`}>
            <input className={inputCls} type="number" min="1" max="120" value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
        </div>
        <Field label="Reason">
          <input className={inputCls} value={reason} required placeholder="Travel, injury, exams…" onChange={(e) => setReason(e.target.value)} />
        </Field>
        <p className="text-xs text-[#6d756d]">
          Frozen {fmtDate(from)} → {fmtDate(addDays(from, Number(days || 1) - 1))}. New end date {fmtDate(addDays(m.endDate, Number(days || 0)))}.
        </p>
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Request freeze'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function RefundModal({ payment, onClose }) {
  const { state, run, notify } = useGym()
  const left = payment.amount - (payment.refunded || 0)
  const [amount, setAmount] = useState(left)
  const [reason, setReason] = useState('')
  const [busy, wrap] = useSubmit()
  const m = memberOf(state, payment.memberId)
  const submit = wrap(async () => {
    const amt = Math.min(left, Number(amount) || 0)
    if (amt <= 0) return
    const res = await run((api) => api.post(`/payments/${payment.id}/refund`, { amount: amt, reason }))
    if (!res) return
    const pending = res.approval?.status === 'pending'
    notify(pending ? 'Refund sent to the owner for approval' : `Refunded ${money(amt)}`, pending ? 'amber' : 'green')
    onClose()
  })
  return (
    <Modal open title="Request refund" subtitle={`${payment.receiptNo} · ${m?.name}`} onClose={onClose}>
      <form className="grid gap-3.5" onSubmit={submit}>
        <Field label="Amount" hint={`Refundable ${money(left)}. Above ${money(state.settings.refundLimit)} needs owner approval.`}>
          <input className={inputCls} type="number" min="1" max={left} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Reason">
          <input className={inputCls} required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Medical, relocation, double charge…" />
        </Field>
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={busy}>
            {busy ? 'Saving…' : 'Request refund'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/* ---------- sign-up / edit (Workflow 2) ---------- */

const emptyMember = {
  name: '',
  phone: '',
  email: '',
  idNumber: '',
  dob: '',
  gender: '',
  emergencyContact: '',
  healthNotes: '',
  consentWhatsapp: true,
  consentCamera: true,
  waiverSigned: false,
  signature: '',
  referredBy: '',
}

const EDIT_FIELDS = ['name', 'phone', 'email', 'idNumber', 'dob', 'gender', 'emergencyContact', 'healthNotes', 'consentWhatsapp', 'consentCamera']

export function MemberFormModal({ memberId, onClose, onCreated }) {
  const { state, run, notify } = useGym()
  const editing = memberId ? memberOf(state, memberId) : null
  const [form, setForm] = useState(() => {
    if (!editing) return { ...emptyMember }
    const f = { ...emptyMember }
    for (const k of EDIT_FIELDS) f[k] = editing[k] ?? ''
    return f
  })
  const [pay, setPay] = useState(() => blankPay(state.plans[0].id))
  const [error, setError] = useState('')
  const [busy, wrap] = useSubmit()
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const setB = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))

  const dupe = useMemo(() => {
    const p = normalisePhone(form.phone)
    return p && state.members.find((m) => m.phone === p && m.id !== memberId)
  }, [form.phone, state.members, memberId])

  const submit = wrap(async () => {
    setError('')
    const phone = normalisePhone(form.phone)
    if (!form.name.trim()) return setError('Name is required.')
    if (!/^\+\d{9,15}$/.test(phone)) return setError('Enter a valid phone number, e.g. 98XXXXXXXX or +97798XXXXXXXX.')
    if (!editing && !form.waiverSigned) return setError('The member must accept the waiver and health declaration.')
    if (!editing && !form.signature.trim()) return setError('Type the member’s full name as the e-signature.')

    if (editing) {
      const body = Object.fromEntries(EDIT_FIELDS.map((k) => [k, form[k]]))
      body.phone = phone
      const res = await run((api) => api.patch(`/members/${memberId}`, body))
      if (!res) return
      notify('Member updated')
      onClose()
      return
    }

    const res = await run((api) => api.post('/members', { ...form, phone, payment: renewalBody(pay) }))
    if (!res) return
    const pending = res.approval?.status === 'pending'
    notify(pending ? `${form.name} added — discount waiting for owner approval` : `${form.name} joined — welcome message and receipt sent`, pending ? 'amber' : 'green')
    onClose()
    onCreated?.({ member: res.member, pay: res.payment, approval: res.approval })
  })

  return (
    <Modal open title={editing ? `Edit ${editing.name}` : 'New member sign-up'} subtitle={editing ? editing.code : 'Details → consent → plan & payment → waiver'} onClose={onClose} width="max-w-[680px]">
      <form className="grid gap-5" onSubmit={submit} noValidate>
        <section className="grid gap-3">
          <h3 className="text-[11px] font-bold uppercase tracking-[1px] text-[#8a938a]">1 · Member details</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Full name *">
              <input className={inputCls} value={form.name} onChange={set('name')} autoFocus placeholder="e.g. Sita Gurung" />
            </Field>
            <Field label="Phone *" hint={dupe ? `Already used by ${dupe.name}` : 'Saved in +977 format'}>
              <input className={inputCls} value={form.phone} onChange={set('phone')} placeholder="98XXXXXXXX" />
            </Field>
            <Field label="Email">
              <input className={inputCls} type="email" value={form.email} onChange={set('email')} />
            </Field>
            <Field label="ID number">
              <input className={inputCls} value={form.idNumber} onChange={set('idNumber')} placeholder="Citizenship / passport" />
            </Field>
            <Field label="Date of birth">
              <input className={inputCls} type="date" value={form.dob || ''} onChange={set('dob')} />
            </Field>
            <Field label="Gender">
              <select className={inputCls} value={form.gender} onChange={set('gender')}>
                <option value="">—</option>
                <option>Female</option>
                <option>Male</option>
                <option>Other</option>
              </select>
            </Field>
            <Field label="Emergency contact">
              <input className={inputCls} value={form.emergencyContact} onChange={set('emergencyContact')} placeholder="Name · phone" />
            </Field>
            {!editing && (
              <Field label="Referred by (code)">
                <input className={inputCls} value={form.referredBy} onChange={set('referredBy')} placeholder="REF1001" />
              </Field>
            )}
            <Field label="Health notes" className="sm:col-span-2">
              <input className={inputCls} value={form.healthNotes} onChange={set('healthNotes')} placeholder="Injuries, conditions, medication" />
            </Field>
          </div>
        </section>

        <section className="grid gap-2">
          <h3 className="text-[11px] font-bold uppercase tracking-[1px] text-[#8a938a]">2 · Consent</h3>
          <Check checked={form.consentWhatsapp} onChange={setB('consentWhatsapp')}>
            Send reminders, receipts and offers on WhatsApp (SMS is used otherwise)
          </Check>
          <Check checked={form.consentCamera} onChange={setB('consentCamera')}>
            Allow entry camera snapshots for security
          </Check>
        </section>

        {!editing && (
          <>
            <section className="grid gap-3">
              <h3 className="text-[11px] font-bold uppercase tracking-[1px] text-[#8a938a]">3 · Plan and payment</h3>
              <PaymentFields member={null} form={pay} setForm={setPay} />
            </section>
            <section className="grid gap-3">
              <h3 className="text-[11px] font-bold uppercase tracking-[1px] text-[#8a938a]">4 · Waiver and health form</h3>
              <div className="rounded-lg border border-[#e4e8e4] bg-[#fafbfa] p-3 text-[11.5px] leading-relaxed text-[#5b635b] max-h-28 overflow-y-auto">
                I confirm I am fit to exercise and have declared any health conditions above. I understand that physical training carries a risk of injury and I use the
                facilities at my own risk. I will follow the gym rules and staff instructions. I agree that {state.settings.gymName} may store my details to manage my
                membership and may contact me about it. I can ask for my data to be deleted at any time.
              </div>
              <Check checked={form.waiverSigned} onChange={setB('waiverSigned')}>
                Member has read and accepts the waiver and health declaration
              </Check>
              <Field label="E-signature (type full name) *">
                <input className={`${inputCls} font-[cursive] text-[15px]`} value={form.signature} onChange={set('signature')} placeholder={form.name || 'Full name'} />
              </Field>
            </section>
          </>
        )}

        {error && <div className="px-3 py-2.5 rounded-lg border border-[#f4cbc2] bg-[#fff0ed] text-[#b2432f] text-xs font-medium">{error}</div>}
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Create member and take payment'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/* ---------- receipt ---------- */

export function ReceiptModal({ payment: given, onClose }) {
  const { state } = useGym()
  // prefer the stored record (it has the receipt period and member link)
  const payment = state.payments.find((p) => p.id === given.id) || given
  const m = memberOf(state, payment.memberId)
  const plan = planOf(state, payment.planId)
  const cur = state.settings.currency
  const period = payment.period || (payment.periodStart ? { start: payment.periodStart, end: payment.periodEnd } : null)
  const row = (a, b, strong) => (
    <div className={`flex justify-between gap-4 ${strong ? 'font-bold text-[#202520] text-[13px]' : ''}`}>
      <span>{a}</span>
      <span className="text-right">{b}</span>
    </div>
  )
  return (
    <Modal open title="Receipt" onClose={onClose} width="max-w-[440px]">
      <div className="print-area grid gap-4 text-xs text-[#4a524a]">
        <div className="flex items-start justify-between">
          <div>
            <p className="font-[Manrope] font-extrabold text-base text-[#202520] tracking-[1px]">{state.settings.gymName}</p>
            <p>{state.settings.address}</p>
            <p>{state.settings.gymPhone}</p>
          </div>
          <div className="text-right">
            <p className="font-semibold text-[#202520]">{payment.kind === 'refund' ? 'Refund note' : 'Payment receipt'}</p>
            <p>{payment.receiptNo}</p>
            <p>{fmtDateTime(payment.at)}</p>
          </div>
        </div>
        <div className="border-t border-dashed border-[#d5dbd5] pt-3 grid gap-1.5">
          {row('Member', `${m?.name || '—'} (${m?.code || ''})`)}
          {row('Phone', m?.phone || '—')}
          {payment.kind === 'membership' && row('Plan', plan?.name || '—')}
          {period && row('Period', `${fmtDate(period.start)} – ${fmtDate(period.end)}`)}
          {payment.kind === 'dues' && row('For', 'Outstanding dues')}
          {payment.refundOf && row('Refund of', payment.refundOf)}
        </div>
        <div className="border-t border-dashed border-[#d5dbd5] pt-3 grid gap-1.5">
          {payment.price != null && payment.kind === 'membership' && row('Price', money(payment.price, cur))}
          {payment.discount > 0 && row(`Discount${payment.promo ? ` (${payment.promo})` : ''}`, `−${money(payment.discount, cur)}`)}
          {payment.kind === 'membership' && row('Total', money(payment.total, cur))}
          {row(payment.kind === 'refund' ? 'Refunded' : 'Paid', money(payment.amount, cur), true)}
          {payment.kind === 'membership' && payment.total - payment.amount > 0 && row('Added to dues', money(payment.total - payment.amount, cur))}
          {row('Method', methodLabel(payment.method))}
          {row('Received by', payment.takenBy)}
        </div>
        <p className="text-center text-[11px] text-[#8c948c] pt-2 border-t border-dashed border-[#d5dbd5]">Thank you for training with us.</p>
      </div>
      <div className="flex justify-end gap-2.5 mt-5">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
        <Button icon={Printer} onClick={() => window.print()}>
          Print / save PDF
        </Button>
      </div>
    </Modal>
  )
}

export function CheckinResult({ result, member, onRenew }) {
  if (!result) return null
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 ${result.ok ? 'border-[#c9dec9] bg-[#edf6ed]' : 'border-[#f4cbc2] bg-[#fff0ed]'}`}>
      {result.ok ? <CheckCircle2 className="text-[#4f7d51] shrink-0" size={26} /> : <AlertTriangle className="text-[#b2432f] shrink-0" size={26} />}
      <div className="min-w-0 flex-1">
        <p className={`font-[Manrope] font-bold text-[15px] ${result.ok ? 'text-[#3f6d41]' : 'text-[#9c3a28]'}`}>{result.ok ? 'Door unlocked — welcome!' : 'Entry refused — door stays locked'}</p>
        <p className="text-xs text-[#5b635b] mt-0.5">
          {member?.name} · {result.reason}
        </p>
      </div>
      {!result.ok && result.renew && onRenew && (
        <Button size="sm" onClick={onRenew}>
          Renew now
        </Button>
      )}
    </div>
  )
}
