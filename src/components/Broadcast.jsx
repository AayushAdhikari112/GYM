import { useMemo, useState } from 'react'
import { Send } from 'lucide-react'
import { useGym } from '../lib/store'
import { isInactive, memberRows } from '../lib/selectors'
import { addDays } from '../lib/utils'
import { Button, Field, Modal, inputCls } from './ui'

export const SEGMENTS = [
  { id: 'active', label: 'All active members', test: (r) => r.status === 'active' || r.status === 'grace' },
  { id: 'expiring', label: 'Expiring in 7 days', test: (r) => r.status === 'active' && r.daysLeft >= 0 && r.daysLeft <= 7 },
  { id: 'expired', label: 'Expired (not yet lost)', test: (r) => r.status === 'expired' || r.status === 'grace' },
  { id: 'lost', label: 'Lost members', test: (r) => r.status === 'lost' },
  { id: 'inactive', label: 'Inactive 14+ days', test: (r) => isInactive(r, 14) },
  { id: 'new', label: 'Joined in last 30 days', test: (r, today) => r.joinedAt >= addDays(today, -30) },
  { id: 'dues', label: 'Members with dues', test: (r) => r.balanceDue > 0 },
  { id: 'birthday', label: 'Birthday this month', test: (r, today) => r.dob && r.dob.slice(5, 7) === today.slice(5, 7) },
]

export function BroadcastModal({ initialSegment = 'active', onClose }) {
  const { state, today, run, notify } = useGym()
  const [busy, setBusy] = useState(false)
  const [segment, setSegment] = useState(initialSegment)
  const [planId, setPlanId] = useState('')
  const [text, setText] = useState('Hi {name}, ')
  const rows = useMemo(() => memberRows(state, today), [state, today])
  const seg = SEGMENTS.find((x) => x.id === segment) || SEGMENTS[0]
  const target = rows.filter((r) => seg.test(r, today) && (!planId || r.planId === planId))
  const reachable = target.filter((r) => !r.optOut)

  const send = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const res = await run((api) => api.post('/messages/broadcast', { memberIds: target.map((r) => r.id), label: seg.label, text }))
    setBusy(false)
    if (!res) return
    notify(`Broadcast: ${res.queued} queued for sending${res.skipped ? `, ${res.skipped} skipped (opt-out / weekly limit)` : ''}`)
    onClose()
  }

  return (
    <Modal open title="Message a segment" subtitle="Respects opt-outs, quiet hours and the weekly marketing limit" onClose={onClose} width="max-w-[560px]">
      <form className="grid gap-3.5" onSubmit={send}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Segment">
            <select className={inputCls} value={segment} onChange={(e) => setSegment(e.target.value)}>
              {SEGMENTS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Plan">
            <select className={inputCls} value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">All plans</option>
              {state.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Message" hint="Placeholders: {name} {plan} {endDate} {gym} {link} {amount}">
          <textarea className={`${inputCls} h-28 py-2 resize-none`} value={text} onChange={(e) => setText(e.target.value)} required />
        </Field>
        <p className="text-xs text-[#5b635b]">
          {target.length} member(s) in segment · {reachable.length} can receive marketing messages
        </p>
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" icon={Send} disabled={!target.length || busy}>
            Send to {target.length}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
