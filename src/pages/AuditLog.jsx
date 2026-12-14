import { useState } from 'react'
import { Search } from 'lucide-react'
import { useGym } from '../lib/store'
import { fmtDateTime } from '../lib/utils'
import { Badge, Card, Empty, PageHeader, td, th } from '../components/ui'

export default function AuditLog() {
  const { state } = useGym()
  const [q, setQ] = useState('')
  const [who, setWho] = useState('')
  const users = [...new Set(state.audit.map((a) => a.user))]
  const t = q.trim().toLowerCase()
  const list = state.audit.filter((a) => (!who || a.user === who) && (!t || `${a.action} ${a.detail}`.toLowerCase().includes(t))).slice(0, 400)

  return (
    <>
      <PageHeader eyebrow="Every payment, refund, discount, edit and setting change" title="Audit log" />
      <Card>
        <div className="p-3 flex flex-wrap gap-2 border-b border-[#edf0ed]">
          <div className="flex-1 min-w-[200px] h-10 flex items-center gap-2 px-3 border border-[#e1e5e1] rounded-lg bg-[#fafbfa]">
            <Search size={16} className="text-[#929992]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search actions…" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
          </div>
          <select value={who} onChange={(e) => setWho(e.target.value)} className="h-10 px-3 border border-[#dde3de] rounded-lg bg-[#fafbfa] text-[13px]">
            <option value="">Everyone</option>
            {users.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Time</th>
                <th className={th}>User</th>
                <th className={th}>Action</th>
                <th className={th}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className="align-top">
                  <td className={`${td} whitespace-nowrap py-2.5`}>{fmtDateTime(a.at)}</td>
                  <td className={`${td} py-2.5 whitespace-nowrap`}>
                    {a.user}
                    <Badge tone={a.role === 'owner' ? 'lime' : a.role === 'desk' ? 'blue' : 'gray'} dot={false} className="ml-1.5">
                      {a.role}
                    </Badge>
                  </td>
                  <td className={`${td} py-2.5 font-semibold text-[#303631]`}>{a.action}</td>
                  <td className={`${td} py-2.5`}>{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length === 0 && <Empty>No matching entries.</Empty>}
        </div>
      </Card>
    </>
  )
}
