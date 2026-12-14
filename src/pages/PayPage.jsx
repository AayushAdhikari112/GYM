import { useEffect, useState } from 'react'
import { Dumbbell, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { STATUS_META } from '../lib/engine'
import { fmtDate, money } from '../lib/utils'
import { Badge, Button, Field, inputCls } from '../components/ui'

const LABELS = { esewa: 'eSewa', khalti: 'Khalti', fonepay: 'Fonepay QR', card: 'Card' }

/**
 * Member-facing payment page opened from the link in reminders (Workflow 3).
 * No staff login: the link's private token identifies the member. Paying goes to the
 * gateway's checkout page; the gateway's signed webhook renews the membership on the server.
 */
export default function PayPage({ token }) {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [planId, setPlanId] = useState('')
  const [method, setMethod] = useState('esewa')
  const [what, setWhat] = useState('renew')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    api
      .get(`/public/pay/${encodeURIComponent(token)}`, { auth: false })
      .then((d) => {
        if (!live) return
        setInfo(d)
        setPlanId(d.member.planId || d.plans[0]?.id)
        setWhat(d.member.balanceDue > 0 ? 'dues' : 'renew')
      })
      .catch((e) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [token])

  if (error && !info) {
    return (
      <Shell>
        <p className="text-sm text-[#5b635b]">{error}</p>
      </Shell>
    )
  }
  if (!info) {
    return (
      <Shell>
        <p className="text-sm text-[#5b635b]">Loading…</p>
      </Shell>
    )
  }

  const { gym, member: m, plans, methods } = info
  const cur = gym.currency
  const plan = plans.find((p) => p.id === planId) || plans[0]
  const amount = what === 'dues' ? m.balanceDue : plan?.price

  const pay = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.post(`/public/pay/${encodeURIComponent(token)}/checkout`, { purpose: what, planId, method }, { auth: false })
      window.location.href = res.checkoutUrl
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <Shell gym={gym.name}>
      <div className="grid gap-4">
        <div>
          <p className="text-xs text-[#8c948c]">Hi {m.firstName},</p>
          <h1 className="font-[Manrope] font-bold text-xl text-[#202520]">Renew your membership</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#5b635b]">
            <Badge tone={STATUS_META[m.status]?.tone}>{STATUS_META[m.status]?.label}</Badge>
            {m.endDate && <span>{m.status === 'active' ? 'Ends' : 'Ended'} {fmtDate(m.endDate)}</span>}
          </div>
        </div>

        {m.balanceDue > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {[
              ['dues', `Pay dues ${money(m.balanceDue, cur)}`],
              ['renew', 'Renew plan'],
            ].map(([id, label]) => (
              <button key={id} onClick={() => setWhat(id)} className={`h-11 rounded-lg border text-[13px] font-semibold ${what === id ? 'border-[#202521] bg-[#202521] text-[#dcff52]' : 'border-[#dde3de] bg-white'}`}>
                {label}
              </button>
            ))}
          </div>
        )}

        {what === 'renew' && (
          <>
            <Field label="Plan">
              <select className={inputCls} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {money(p.price, cur)}
                  </option>
                ))}
              </select>
            </Field>
            {plan && (
              <p className="text-xs text-[#5b635b] -mt-2">
                New period {fmtDate(plan.newStart)} → {fmtDate(plan.newEnd)}
              </p>
            )}
          </>
        )}

        <div className="grid grid-cols-2 gap-2">
          {methods.map((id) => (
            <button key={id} onClick={() => setMethod(id)} className={`h-11 rounded-lg border text-[13px] font-semibold ${method === id ? 'border-[#202521] ring-2 ring-[#dcff52]' : 'border-[#dde3de]'}`}>
              {LABELS[id] || id}
            </button>
          ))}
        </div>

        {error && <p className="rounded-lg border border-[#f4cbc2] bg-[#fff0ed] p-3 text-xs text-[#9c3a28]">{error}</p>}
        <Button size="lg" onClick={pay} disabled={busy || !amount}>
          {busy ? 'Opening checkout…' : `Pay ${money(amount, cur)}`}
        </Button>
        <p className="flex items-start gap-2 text-[11px] text-[#8c948c] border-t border-[#edf0ed] pt-3">
          <ShieldCheck size={14} className="shrink-0" />
          You pay on the payment provider’s secure page. Card details are never stored by the gym. Your membership and door access update as soon as the payment is confirmed.
        </p>
      </div>
    </Shell>
  )
}

function Shell({ gym = 'FORGE', children }) {
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-[#f4f6f7]">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#e4e8e4] bg-white p-6 shadow-[0_14px_36px_rgba(32,37,33,0.06)]">
        <div className="flex items-center gap-2.5 mb-5 font-[Manrope] font-bold tracking-[1.5px] text-[#202521]">
          <div className="w-8 h-8 grid place-items-center rounded-lg bg-[#dcff52] -rotate-3">
            <Dumbbell size={18} strokeWidth={2.5} />
          </div>
          {gym}
        </div>
        {children}
      </div>
    </div>
  )
}
