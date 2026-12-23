import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useGym } from '../lib/store'
import { sum } from '../lib/engine'
import { moneySummary } from '../lib/selectors'
import { fmtDate, money, monthLabel, toISODate, parseDate } from '../lib/utils'
import { Badge, Button, Card, Empty, Field, PageHeader, inputCls, td, th } from '../components/ui'
import { DateInput } from '../components/DateInput'

export const EXPENSE_CATEGORIES = ['Rent', 'Salaries', 'Trainers', 'Electricity', 'Water', 'Internet', 'Repairs', 'Equipment', 'Cleaning', 'Marketing', 'Supplies', 'Other']

export function lastMonths(today, n) {
  return Array.from({ length: n }, (_, i) => {
    const d = parseDate(today)
    d.setDate(1)
    d.setMonth(d.getMonth() - (n - 1 - i))
    const from = toISODate(d)
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0)
    const to = toISODate(end) > today ? today : toISODate(end)
    return { key: from.slice(0, 7), from, to }
  })
}

export default function Expenses() {
  const { state, today, run, notify, isOwner, user } = useGym()
  const cur = state.settings.currency
  const [form, setForm] = useState({ date: today, category: 'Repairs', amount: '', note: '' })
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    const amount = Number(form.amount)
    if (!(amount > 0)) return
    const res = await run((api) => api.post('/expenses', { date: form.date, category: form.category, amount, note: form.note }))
    if (!res) return
    const pending = res.approval?.status === 'pending'
    notify(pending ? 'Expense sent to the owner for approval' : 'Expense recorded', pending ? 'amber' : 'green')
    setForm((f) => ({ ...f, amount: '', note: '' }))
  }

  const months = lastMonths(today, 6).map((mo) => ({ ...mo, ...moneySummary(state, mo.from, mo.to) }))
  const maxBar = Math.max(1, ...months.flatMap((m) => [m.revenue, m.expenses]))
  const thisMonth = months[months.length - 1]
  const monthExp = state.expenses.filter((x) => x.date >= thisMonth.from && x.date <= thisMonth.to)
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ c, v: sum(monthExp.filter((x) => x.category === c), (x) => x.amount) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v)
  const visible = isOwner ? state.expenses : state.expenses.filter((x) => x.by === user.name)
  const myPending = state.approvals.filter((a) => a.type === 'expense' && a.status === 'pending' && (isOwner || a.requestedBy === user.name))

  return (
    <>
      <PageHeader eyebrow="Rent, salaries, bills and repairs" title={isOwner ? 'Expenses and profit' : 'Expenses'} />
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-3">
        <div className="grid gap-3 content-start">
          <Card title="Record an expense" subtitle={`Above ${money(state.settings.expenseAutoLimit, cur)} staff entries need owner approval`}>
            <form className="p-4 grid gap-3" onSubmit={submit}>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Date">
                  <DateInput required today={today} max={today} value={form.date} onChange={(iso) => setForm((x) => ({ ...x, date: iso }))} />
                </Field>
                <Field label="Category">
                  <select className={inputCls} value={form.category} onChange={set('category')}>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label={`Amount (${cur})`}>
                <input className={inputCls} type="number" min="1" required value={form.amount} onChange={set('amount')} />
              </Field>
              <Field label="Note / bill number">
                <input className={inputCls} value={form.note} onChange={set('note')} placeholder="e.g. NEA bill Dec, receipt #4411" />
              </Field>
              <Button type="submit" icon={Plus} className="justify-self-start">
                Add expense
              </Button>
              {myPending.length > 0 && <p className="text-xs text-[#a8702f]">{myPending.length} expense(s) waiting for owner approval.</p>}
            </form>
          </Card>

          {isOwner && (
            <Card title={`This month by category`} subtitle={`${money(thisMonth.expenses, cur)} spent`}>
              {byCat.length === 0 ? (
                <Empty>No expenses this month.</Empty>
              ) : (
                <ul className="p-4 grid gap-2.5">
                  {byCat.map(({ c, v }) => (
                    <li key={c} className="grid gap-1 text-xs">
                      <div className="flex justify-between">
                        <span>{c}</span>
                        <strong>{money(v, cur)}</strong>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#eef1ee]">
                        <div className="h-full rounded-full bg-[#d8a37f]" style={{ width: `${(v / thisMonth.expenses) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <div className="grid gap-3 content-start">
          {isOwner && (
            <Card title="Profit tracker" subtitle="Income minus expenses, last 6 months">
              <div className="p-4">
                <div className="h-44 flex items-end gap-3">
                  {months.map((m) => (
                    <div key={m.key} className="flex-1 h-full flex flex-col justify-end items-center gap-1">
                      <div className="w-full flex items-end justify-center gap-1 h-full">
                        <div className="w-1/2 max-w-5 rounded-t bg-[#a8bc74]" style={{ height: `${(m.revenue / maxBar) * 100}%` }} title={`Revenue ${money(m.revenue, cur)}`} />
                        <div className="w-1/2 max-w-5 rounded-t bg-[#e2b796]" style={{ height: `${(m.expenses / maxBar) * 100}%` }} title={`Expenses ${money(m.expenses, cur)}`} />
                      </div>
                      <span className="text-[10px] text-[#969e96]">{monthLabel(m.key)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-4 mt-2 text-[11px] text-[#6d756d]">
                  <span className="flex items-center gap-1.5">
                    <i className="w-2.5 h-2.5 rounded-sm bg-[#a8bc74]" /> Revenue
                  </span>
                  <span className="flex items-center gap-1.5">
                    <i className="w-2.5 h-2.5 rounded-sm bg-[#e2b796]" /> Expenses
                  </span>
                </div>
                <table className="w-full mt-3 border-collapse">
                  <thead>
                    <tr>
                      <th className={th}>Month</th>
                      <th className={`${th} text-right`}>Revenue</th>
                      <th className={`${th} text-right`}>Expenses</th>
                      <th className={`${th} text-right`}>Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {months.map((m) => (
                      <tr key={m.key}>
                        <td className={td}>{monthLabel(m.key)}</td>
                        <td className={`${td} text-right`}>{money(m.revenue, cur)}</td>
                        <td className={`${td} text-right`}>{money(m.expenses, cur)}</td>
                        <td className={`${td} text-right font-semibold ${m.profit < 0 ? 'text-[#b2432f]' : 'text-[#3f6d41]'}`}>{money(m.profit, cur)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card title="Expense log">
            {visible.length === 0 ? (
              <Empty>No expenses recorded.</Empty>
            ) : (
              <ul className="divide-y divide-[#f0f2f0]">
                {visible.slice(0, 60).map((x) => (
                  <li key={x.id} className="flex items-center gap-3 px-4 py-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <strong className="block text-[12.5px] text-[#303631]">{x.category}</strong>
                      <span className="text-[#8c948c]">
                        {fmtDate(x.date)} · {x.note || '—'} · {x.by}
                      </span>
                    </div>
                    <Badge tone="gray" dot={false}>
                      {money(x.amount, cur)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
