import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, Plus, RotateCcw, Save } from 'lucide-react'
import { useGym } from '../lib/store'
import { DEFAULT_TEMPLATES, TEMPLATE_META } from '../lib/engine'
import { downloadFile, normalisePhone, parseCSV, toISODate } from '../lib/utils'
import { Badge, Button, Card, Check, Field, PageHeader, Tabs, inputCls } from '../components/ui'

const listToStr = (a) => a.join(', ')
const strToList = (s) =>
  String(s)
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((x) => Number.isFinite(x) && x >= 0)

export default function Settings({ params = {} }) {
  const { state } = useGym()
  const [tab, setTab] = useState(params.section || 'general')
  useEffect(() => {
    if (params.section) setTab(params.section)
  }, [params])

  return (
    <>
      <PageHeader eyebrow="Change prices, timings, limits and message text without code" title="Settings" />
      <div className="mb-3">
        <Tabs
          tabs={[
            { id: 'general', label: 'Gym and targets' },
            { id: 'rules', label: 'Rules and limits' },
            { id: 'messages', label: 'Message templates' },
            { id: 'promos', label: 'Promo codes' },
            { id: 'data', label: 'Data and backup' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === 'general' && <General key={state.settings.gymName} />}
      {tab === 'rules' && <Rules />}
      {tab === 'messages' && <Templates />}
      {tab === 'promos' && <Promos />}
      {tab === 'data' && <Data />}
    </>
  )
}

function useSettingsForm(pick) {
  const { state, run, notify } = useGym()
  const [f, setF] = useState(() => pick(state.settings))
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const save = async (transform) => {
    const res = await run((api) => api.put('/settings', transform(f)))
    if (res) notify('Settings saved')
  }
  return { f, set, setF, save }
}

function General() {
  const { f, set, save } = useSettingsForm((s) => ({
    gymName: s.gymName,
    gymPhone: s.gymPhone,
    address: s.address,
    currency: s.currency,
    calendar: s.calendar || 'both',
    targetRevenue: s.targetRevenue,
    targetNewMembers: s.targetNewMembers,
  }))
  const submit = (e) => {
    e.preventDefault()
    save((x) => ({ ...x, targetRevenue: Number(x.targetRevenue) || 0, targetNewMembers: Number(x.targetNewMembers) || 0 }), 'Gym details')
  }
  return (
    <Card title="Gym details and monthly goals">
      <form className="p-4 grid sm:grid-cols-2 gap-3 max-w-[760px]" onSubmit={submit}>
        <Field label="Gym name">
          <input className={inputCls} value={f.gymName} onChange={set('gymName')} />
        </Field>
        <Field label="Phone">
          <input className={inputCls} value={f.gymPhone} onChange={set('gymPhone')} />
        </Field>
        <Field label="Address">
          <input className={inputCls} value={f.address} onChange={set('address')} />
        </Field>
        <Field label="Currency symbol">
          <input className={inputCls} value={f.currency} onChange={set('currency')} />
        </Field>
        <Field label="Calendar" hint="How dates are shown across the app, on receipts and in messages">
          <select className={inputCls} value={f.calendar} onChange={set('calendar')}>
            <option value="both">AD and BS — 23 Dec 2026 (08 Poush 2083)</option>
            <option value="ad">AD only — 23 Dec 2026</option>
            <option value="bs">BS only — 08 Poush 2083 BS</option>
          </select>
        </Field>
        <Field label="Monthly revenue target">
          <input className={inputCls} type="number" value={f.targetRevenue} onChange={set('targetRevenue')} />
        </Field>
        <Field label="New members target per month">
          <input className={inputCls} type="number" value={f.targetNewMembers} onChange={set('targetNewMembers')} />
        </Field>
        <Button type="submit" icon={Save} className="justify-self-start">
          Save
        </Button>
      </form>
    </Card>
  )
}

function Rules() {
  const { f, set, save } = useSettingsForm((s) => ({
    graceDays: s.graceDays,
    reminderDays: listToStr(s.reminderDays),
    winbackDays: listToStr(s.winbackDays),
    winbackOffers: listToStr(s.winbackOffers),
    lostAfterDays: s.lostAfterDays,
    duesBlockDays: s.duesBlockDays,
    discountLimitPct: s.discountLimitPct,
    refundLimit: s.refundLimit,
    freezeAutoDays: s.freezeAutoDays,
    expenseAutoLimit: s.expenseAutoLimit,
    quietStart: s.quietStart,
    quietEnd: s.quietEnd,
    maxMarketingPerWeek: s.maxMarketingPerWeek,
  }))
  const submit = (e) => {
    e.preventDefault()
    save((x) => {
      const out = { ...x }
      for (const k of Object.keys(out)) if (!['reminderDays', 'winbackDays', 'winbackOffers'].includes(k)) out[k] = Number(out[k]) || 0
      out.reminderDays = strToList(x.reminderDays).sort((a, b) => b - a)
      out.winbackDays = strToList(x.winbackDays).sort((a, b) => a - b)
      out.winbackOffers = strToList(x.winbackOffers)
      return out
    }, 'Rules')
  }
  const N = (k, label, hint) => (
    <Field label={label} hint={hint}>
      <input className={inputCls} type="number" min="0" value={f[k]} onChange={set(k)} />
    </Field>
  )
  const T = (k, label, hint) => (
    <Field label={label} hint={hint}>
      <input className={inputCls} value={f[k]} onChange={set(k)} />
    </Field>
  )
  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Card title="Renewals and expiry">
          <div className="p-4 grid sm:grid-cols-2 gap-3">
            {N('graceDays', 'Grace days after expiry', 'Door stays open; plans can override')}
            {T('reminderDays', 'Reminder days before expiry', 'e.g. 7, 3, 1')}
            {T('winbackDays', 'Win-back days after expiry', 'e.g. 3, 7, 30')}
            {T('winbackOffers', 'Win-back offers (%)', 'One per win-back day')}
            {N('lostAfterDays', 'Move to “lost” after (days)')}
            {N('duesBlockDays', 'Block access when dues are older than (days)')}
          </div>
        </Card>
        <Card title="Approval limits" subtitle="Requests within these limits are approved automatically">
          <div className="p-4 grid sm:grid-cols-2 gap-3">
            {N('discountLimitPct', 'Max discount without approval (%)')}
            {N('refundLimit', 'Max refund without approval')}
            {N('freezeAutoDays', 'Max freeze without approval (days)')}
            {N('expenseAutoLimit', 'Max staff expense without approval')}
          </div>
        </Card>
        <Card title="Message safety">
          <div className="p-4 grid sm:grid-cols-3 gap-3">
            {N('quietStart', 'Quiet hours start (0–23)')}
            {N('quietEnd', 'Quiet hours end (0–23)')}
            {N('maxMarketingPerWeek', 'Marketing messages per member per week')}
          </div>
        </Card>
      </div>
      <Button type="submit" icon={Save} className="justify-self-start">
        Save rules
      </Button>
    </form>
  )
}

function Templates() {
  const { state, run, notify } = useGym()
  const [t, setT] = useState(state.settings.templates)
  const keys = Object.keys(DEFAULT_TEMPLATES)
  const save = async () => {
    const res = await run((api) => api.put('/settings', { templates: t }))
    if (res) notify('Templates saved')
  }
  return (
    <Card title="Message templates" subtitle="Placeholders: {name} {plan} {endDate} {days} {code} {gym} {link} {amount} {receipt} {offer}. WhatsApp templates must be approved by Meta before going live." action={<Button size="sm" icon={Save} onClick={save}>Save templates</Button>}>
      <div className="p-4 grid lg:grid-cols-2 gap-3">
        {keys.map((k) => (
          <Field
            key={k}
            label={
              <span className="flex items-center gap-2">
                {TEMPLATE_META[k]?.label}
                <Badge tone={TEMPLATE_META[k]?.kind === 'marketing' ? 'violet' : 'blue'} dot={false}>
                  {TEMPLATE_META[k]?.kind}
                </Badge>
                {t[k] !== DEFAULT_TEMPLATES[k] && (
                  <button type="button" className="text-[11px] underline text-[#7d867d]" onClick={() => setT((x) => ({ ...x, [k]: DEFAULT_TEMPLATES[k] }))}>
                    reset
                  </button>
                )}
              </span>
            }
          >
            <textarea className={`${inputCls} h-20 py-2 resize-none`} value={t[k]} onChange={(e) => setT((x) => ({ ...x, [k]: e.target.value }))} />
          </Field>
        ))}
      </div>
    </Card>
  )
}

function Promos() {
  const { state, run, notify } = useGym()
  const [code, setCode] = useState('')
  const [pct, setPct] = useState(10)
  const [limit, setLimit] = useState(50)
  const add = (e) => {
    e.preventDefault()
    const c = code.trim().toUpperCase()
    if (!c || state.promos.some((p) => p.code === c)) return notify('Code is empty or already exists', 'amber')
    run((api) => api.post('/promos', { code: c, pct: Number(pct), limit: Number(limit) })).then((res) => res && (setCode(''), notify(`${c} created`)))
  }
  const toggle = (c) => {
    const p = state.promos.find((x) => x.code === c)
    run((api) => api.patch(`/promos/${encodeURIComponent(c)}`, { active: !p.active }))
  }
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-3">
      <Card title="New promo code" subtitle={`Codes above ${state.settings.discountLimitPct}% still need owner approval when staff use them`}>
        <form className="p-4 grid gap-3" onSubmit={add}>
          <Field label="Code">
            <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="DASHAIN20" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Discount %">
              <input className={inputCls} type="number" min="1" max="100" value={pct} onChange={(e) => setPct(e.target.value)} />
            </Field>
            <Field label="Usage limit">
              <input className={inputCls} type="number" min="1" value={limit} onChange={(e) => setLimit(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" icon={Plus} className="justify-self-start">
            Create code
          </Button>
        </form>
      </Card>
      <Card title="Codes">
        <ul className="divide-y divide-[#f0f2f0]">
          {state.promos.map((p) => (
            <li key={p.code} className="flex items-center gap-3 px-4 py-2.5 text-xs">
              <strong className="font-mono text-[13px] text-[#303631] flex-1">{p.code}</strong>
              <span>{p.pct}% off</span>
              <span className="text-[#8c948c]">
                {p.used}/{p.limit} used
              </span>
              <Badge tone={p.active ? 'green' : 'gray'}>{p.active ? 'Active' : 'Off'}</Badge>
              <Button size="sm" variant="ghost" onClick={() => toggle(p.code)}>
                {p.active ? 'Disable' : 'Enable'}
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

function Data() {
  const { state, today, run, notify, isOwner, resetData } = useGym()
  const csvRef = useRef(null)
  const [preview, setPreview] = useState(null)
  const [setDates, setSetDates] = useState(true)
  const [busy, setBusy] = useState(false)

  // the snapshot the screens use, as a readable copy for the owner's records
  const backup = () => {
    downloadFile(`forge-data-${today}.json`, JSON.stringify(state, null, 1), 'application/json')
    notify('Data copy downloaded')
  }

  const pickCSV = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const rows = parseCSV(await file.text())
    const get = (r, ...keys) => keys.map((k) => r[k]).find((v) => v) || ''
    const parsed = rows
      .map((r) => {
        const planName = get(r, 'plan', 'membership')
        const plan = state.plans.find((p) => p.name.toLowerCase() === planName.toLowerCase()) || state.plans[0]
        const end = get(r, 'end date', 'end_date', 'enddate', 'expiry', 'expiry date')
        return {
          name: get(r, 'name', 'full name', 'member'),
          phone: normalisePhone(get(r, 'phone', 'mobile', 'phone number')),
          email: get(r, 'email'),
          idNumber: get(r, 'id', 'id number', 'id_number'),
          planName: plan.name,
          endDate: /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : '',
        }
      })
      .filter((r) => r.name)
    const existing = new Set(state.members.map((m) => m.phone))
    for (const r of parsed) r.duplicate = existing.has(r.phone)
    setPreview(parsed)
  }

  const importRows = async () => {
    const ok = preview.filter((r) => !r.duplicate && r.phone)
    setBusy(true)
    const res = await run((api) => api.post('/members/import', { rows: ok.map((r) => ({ ...r, plan: r.planName })), useEndDates: setDates }))
    setBusy(false)
    if (!res) return
    notify(`Imported ${res.imported} member(s)${res.skipped?.length ? `, ${res.skipped.length} skipped` : ''}`, res.skipped?.length ? 'amber' : 'green')
    setPreview(null)
  }

  const template = () =>
    downloadFile('member-import-template.csv', 'name,phone,email,plan,end date,id number\nSita Gurung,9841000000,sita@example.com,Monthly,' + toISODate(new Date()) + ',CIT-12345\n')

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <Card title="Import members from Excel / CSV" subtitle="Save your Excel sheet as CSV. Columns: name, phone, email, plan, end date (YYYY-MM-DD), id number">
        <div className="p-4 grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Button icon={FileUp} onClick={() => csvRef.current?.click()}>
              Choose CSV file
            </Button>
            <Button variant="ghost" icon={Download} onClick={template}>
              Download template
            </Button>
            <input ref={csvRef} type="file" accept=".csv,text/csv" hidden onChange={pickCSV} />
          </div>
          {preview && (
            <div className="grid gap-2">
              <p className="text-xs text-[#5b635b]">
                {preview.length} row(s) found · {preview.filter((r) => r.duplicate).length} duplicate phone(s) will be skipped · {preview.filter((r) => !r.phone).length} without phone skipped
              </p>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-[#edf0ed] text-xs">
                {preview.slice(0, 50).map((r, i) => (
                  <div key={i} className={`flex justify-between gap-2 px-3 py-1.5 border-b border-[#f3f5f3] ${r.duplicate || !r.phone ? 'opacity-50 line-through' : ''}`}>
                    <span>{r.name}</span>
                    <span>{r.phone || 'no phone'}</span>
                    <span>{r.planName}</span>
                    <span>{r.endDate || '—'}</span>
                  </div>
                ))}
              </div>
              <Check checked={setDates} onChange={setSetDates}>
                Use the end dates from the file (otherwise members wait for their first payment)
              </Check>
              <div className="flex gap-2">
                <Button size="sm" onClick={importRows} disabled={busy}>
                  {busy ? 'Importing…' : `Import ${preview.filter((r) => !r.duplicate && r.phone).length} member(s)`}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setPreview(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card title="Backups" subtitle="Data is kept on the server. It backs itself up every night at 2:00 a.m. and keeps the last 14 days.">
        <div className="p-4 grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Button icon={Download} onClick={backup}>
              Download a copy now
            </Button>
          </div>
          <p className="text-xs text-[#8c948c]">Spreadsheet exports for your accountant are under Reports.</p>
          {isOwner && (
            <div className="border-t border-[#edf0ed] pt-3 grid gap-2">
              <p className="text-xs text-[#8c948c]">For testing only. Turned off on a live server.</p>
              <Button
                variant="danger"
                icon={RotateCcw}
                className="justify-self-start"
                onClick={async () => {
                  if (window.confirm('Replace ALL gym data on the server with fresh demo data? Staff accounts are kept. This cannot be undone.')) {
                    const res = await resetData()
                    if (res) notify('Demo data restored')
                  }
                }}
              >
                Reset to demo data
              </Button>
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}