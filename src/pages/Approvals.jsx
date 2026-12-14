import { useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { useGym } from '../lib/store'
import { approvalSummary, memberOf } from '../lib/engine'
import { fmtDateTime, money } from '../lib/utils'
import { Badge, Button, Card, Empty, PageHeader, Tabs } from '../components/ui'

const STATUS_TONE = { pending: 'amber', approved: 'green', auto: 'blue', rejected: 'red' }
const STATUS_LABEL = { pending: 'Pending', approved: 'Approved', auto: 'Auto-approved', rejected: 'Rejected' }

export default function Approvals() {
  const { state, run, notify, isOwner } = useGym()
  const st = state.settings
  const [tab, setTab] = useState('pending')
  const pending = state.approvals.filter((a) => a.status === 'pending')
  const list = tab === 'pending' ? pending : state.approvals.filter((a) => a.status !== 'pending')

  const decide = async (a, ok) => {
    const res = await run((api) => api.post(`/approvals/${a.id}/decide`, { approve: ok }))
    if (res) notify(ok ? 'Approved and applied' : 'Rejected', ok ? 'green' : 'amber')
  }

  return (
    <>
      <PageHeader eyebrow="Workflow 7 — owner stays in control without being at the gym" title="Approvals" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3 text-xs">
        {[
          ['Discounts', `up to ${st.discountLimitPct}% automatic`],
          ['Refunds', `up to ${money(st.refundLimit, st.currency)} automatic`],
          ['Freezes', `up to ${st.freezeAutoDays} days automatic`],
          ['Expenses', `up to ${money(st.expenseAutoLimit, st.currency)} automatic`],
        ].map(([a, b]) => (
          <div key={a} className="rounded-xl border border-[#e4e8e4] bg-white p-3">
            <strong className="block text-[13px] text-[#303631]">{a}</strong>
            <span className="text-[#8c948c]">{b}; above that the owner decides</span>
          </div>
        ))}
      </div>
      <Card
        action={
          <Tabs
            tabs={[
              { id: 'pending', label: 'Pending', count: pending.length },
              { id: 'history', label: 'History' },
            ]}
            value={tab}
            onChange={setTab}
          />
        }
        title={tab === 'pending' ? 'Waiting for a decision' : 'Decided requests'}
      >
        {list.length === 0 ? (
          <Empty>{tab === 'pending' ? 'Nothing waiting. Requests within your limits are approved automatically.' : 'No history yet.'}</Empty>
        ) : (
          <ul className="divide-y divide-[#f0f2f0]">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="violet" dot={false} className="capitalize">
                      {a.type}
                    </Badge>
                    <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
                  </div>
                  <p className="mt-1 text-[13px] text-[#303631]">{approvalSummary(a, memberOf(state, a.memberId)?.name)}</p>
                  <p className="text-[11px] text-[#8c948c]">
                    Requested by {a.requestedBy} · {fmtDateTime(a.createdAt)}
                    {a.decidedBy && ` · decided by ${a.decidedBy} ${a.decidedAt ? fmtDateTime(a.decidedAt) : ''}`}
                  </p>
                </div>
                {a.status === 'pending' &&
                  (isOwner ? (
                    <div className="flex gap-2">
                      <Button size="sm" variant="success" icon={CheckCircle2} onClick={() => decide(a, true)}>
                        Approve
                      </Button>
                      <Button size="sm" variant="danger" icon={XCircle} onClick={() => decide(a, false)}>
                        Reject
                      </Button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#a8702f]">Owner will decide</span>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
