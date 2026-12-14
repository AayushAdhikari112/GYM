import { useState } from 'react'
import { Clock, Pencil, Plus, Trash2 } from 'lucide-react'
import { useGym } from '../lib/store'
import { memberStatus } from '../lib/engine'
import { fmtHour, money } from '../lib/utils'
import { Button, Card, Field, Modal, PageHeader, inputCls } from '../components/ui'

const blank = { name: '', durationDays: 30, price: 3000, accessStart: 5, accessEnd: 22, graceDays: '', description: '' }

export default function Plans() {
  const { state, today, run, notify, isOwner } = useGym()
  const cur = state.settings.currency
  const [edit, setEdit] = useState(null)

  const count = (id) => state.members.filter((m) => m.planId === id && ['active', 'grace', 'frozen'].includes(memberStatus(state, m, today))).length

  const remove = (p) => {
    if (state.members.some((m) => m.planId === p.id)) return notify('Move members to another plan before deleting it', 'amber')
    if (!window.confirm(`Delete the ${p.name} plan?`)) return
    run((api) => api.del(`/plans/${p.id}`)).then((res) => res && notify('Plan deleted'))
  }

  return (
    <>
      <PageHeader eyebrow="Prices, durations and access hours — no code needed" title="Plans">
        {isOwner && (
          <Button icon={Plus} onClick={() => setEdit({ ...blank })}>
            New plan
          </Button>
        )}
      </PageHeader>
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {state.plans.map((p) => (
          <Card key={p.id}>
            <div className="p-4 grid gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-[Manrope] font-bold text-[17px] text-[#202520]">{p.name}</h2>
                  <p className="text-xs text-[#8c948c]">{p.description || '—'}</p>
                </div>
                {isOwner && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEdit({ ...p, graceDays: p.graceDays ?? '' })} aria-label={`Edit ${p.name}`} />
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(p)} aria-label={`Delete ${p.name}`} />
                  </div>
                )}
              </div>
              <div className="flex items-baseline gap-1.5">
                <strong className="font-[Manrope] text-2xl text-[#252b26]">{money(p.price, cur)}</strong>
                <span className="text-xs text-[#8c948c]">/ {p.durationDays} days</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg bg-[#f6f8f6] p-2">
                  <span className="block text-[10px] text-[#8c948c]">Members</span>
                  <strong>{count(p.id)}</strong>
                </div>
                <div className="rounded-lg bg-[#f6f8f6] p-2">
                  <span className="block text-[10px] text-[#8c948c]">Grace days</span>
                  <strong>{p.graceDays ?? state.settings.graceDays}</strong>
                </div>
                <div className="rounded-lg bg-[#f6f8f6] p-2">
                  <span className="block text-[10px] text-[#8c948c]">Per month</span>
                  <strong>{money((p.price / p.durationDays) * 30, cur)}</strong>
                </div>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-[#5b635b]">
                <Clock size={13} /> Entry {fmtHour(p.accessStart)} – {fmtHour(p.accessEnd)}
              </p>
            </div>
          </Card>
        ))}
      </div>
      {edit && <PlanModal plan={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function PlanModal({ plan, onClose }) {
  const { run, notify } = useGym()
  const [f, setF] = useState(plan)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const clean = {
      ...f,
      name: f.name.trim(),
      durationDays: Math.max(1, Number(f.durationDays)),
      price: Math.max(0, Number(f.price)),
      accessStart: Number(f.accessStart),
      accessEnd: Number(f.accessEnd),
      graceDays: f.graceDays === '' ? null : Number(f.graceDays),
    }
    if (!clean.name || clean.accessEnd <= clean.accessStart) return notify('Check the name and access hours', 'amber')
    setBusy(true)
    const res = await run((api) => (clean.id ? api.put(`/plans/${clean.id}`, clean) : api.post('/plans', clean)))
    setBusy(false)
    if (!res) return
    notify('Plan saved')
    onClose()
  }
  const hours = Array.from({ length: 25 }, (_, i) => i)
  return (
    <Modal open title={plan.id ? `Edit ${plan.name}` : 'New plan'} subtitle="Changes apply to new sales and renewals" onClose={onClose}>
      <form className="grid gap-3" onSubmit={submit}>
        <Field label="Name">
          <input className={inputCls} value={f.name} onChange={set('name')} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price">
            <input className={inputCls} type="number" min="0" value={f.price} onChange={set('price')} />
          </Field>
          <Field label="Duration (days)">
            <input className={inputCls} type="number" min="1" value={f.durationDays} onChange={set('durationDays')} />
          </Field>
          <Field label="Entry from">
            <select className={inputCls} value={f.accessStart} onChange={set('accessStart')}>
              {hours.slice(0, 24).map((h) => (
                <option key={h} value={h}>
                  {fmtHour(h)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Entry until">
            <select className={inputCls} value={f.accessEnd} onChange={set('accessEnd')}>
              {hours.slice(1).map((h) => (
                <option key={h} value={h}>
                  {h === 24 ? 'midnight' : fmtHour(h)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Grace days" hint="Blank = gym default">
            <input className={inputCls} type="number" min="0" value={f.graceDays} onChange={set('graceDays')} />
          </Field>
        </div>
        <Field label="Description">
          <input className={inputCls} value={f.description} onChange={set('description')} />
        </Field>
        <div className="flex justify-end gap-2.5 mt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save plan'}</Button>
        </div>
      </form>
    </Modal>
  )
}
