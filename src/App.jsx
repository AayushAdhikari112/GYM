import { useEffect, useState } from 'react'
import {
  BarChart3,
  Bell,
  BellRing,
  CheckSquare,
  ClipboardList,
  CreditCard,
  DoorOpen,
  Dumbbell,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Search,
  Settings as SettingsIcon,
  Tags,
  UserPlus,
  Users,
  CalendarDays,
  X,
} from 'lucide-react'
import { GymProvider, useGym } from './lib/store'
import { computeAlerts, memberStatus } from './lib/engine'
import { fmtDate } from './lib/utils'
import LoginPage from './components/LoginPage'
import Dashboard from './pages/Dashboard'
import FrontDesk from './pages/FrontDesk'
import Members from './pages/Members'
import Plans from './pages/Plans'
import Payments from './pages/Payments'
import Attendance from './pages/Attendance'
import Approvals from './pages/Approvals'
import Automation from './pages/Automation'
import Expenses from './pages/Expenses'
import Reports from './pages/Reports'
import AuditLog from './pages/AuditLog'
import Settings from './pages/Settings'
import PayPage from './pages/PayPage'
import MemberPage from './pages/MemberPage'

const NAV = [
  { group: 'Daily', items: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, Page: Dashboard },
    { id: 'desk', label: 'Front desk', icon: DoorOpen, Page: FrontDesk },
    { id: 'members', label: 'Members', icon: Users, Page: Members },
    { id: 'payments', label: 'Payments', icon: CreditCard, Page: Payments },
    { id: 'attendance', label: 'Attendance', icon: CalendarDays, Page: Attendance },
  ] },
  { group: 'Control', items: [
    { id: 'approvals', label: 'Approvals', icon: CheckSquare, Page: Approvals },
    { id: 'automation', label: 'Automation', icon: BellRing, Page: Automation },
    { id: 'expenses', label: 'Expenses', icon: Receipt, Page: Expenses },
    { id: 'plans', label: 'Plans', icon: Tags, Page: Plans },
  ] },
  { group: 'Owner', ownerOnly: true, items: [
    { id: 'reports', label: 'Reports', icon: BarChart3, Page: Reports, ownerOnly: true },
    { id: 'audit', label: 'Audit log', icon: ClipboardList, Page: AuditLog, ownerOnly: true },
    { id: 'settings', label: 'Settings', icon: SettingsIcon, Page: Settings, ownerOnly: true },
  ] },
]
const ALL = NAV.flatMap((g) => g.items)

function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const on = () => setHash(window.location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

function Shell() {
  const { state, user, today, now, logout, isOwner, toast } = useGym()
  const [page, setPage] = useState('dashboard')
  const [params, setParams] = useState({})
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [search, setSearch] = useState('')

  const allowed = (item) => !item.ownerOnly || isOwner
  const current = ALL.find((i) => i.id === page && allowed(i)) || ALL[0]
  const go = (id, p = {}) => {
    setPage(id)
    setParams({ ...p, _t: Date.now() })
    setSidebarOpen(false)
    window.scrollTo(0, 0)
  }

  const alerts = computeAlerts(state, today, now)
  const pending = state.approvals.filter((a) => a.status === 'pending').length
  const activeCount = state.members.filter((m) => ['active', 'grace'].includes(memberStatus(state, m, today))).length
  const Page = current.Page

  return (
    <div className="min-h-screen bg-[#f4f6f7] text-[#20252b]">
      {sidebarOpen && <button className="fixed inset-0 z-25 bg-[#141815]/35 md:hidden" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}

      <aside
        className={`no-print fixed inset-y-0 left-0 z-30 w-60 flex flex-col bg-[#202521] text-[#dfe5df] border-r border-[#303730] transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="h-[68px] shrink-0 flex items-center gap-2.5 px-5 border-b border-[#303730] font-[Manrope] text-[17px] font-bold tracking-[2px]">
          <div className="w-[34px] h-[34px] grid place-items-center rounded-lg bg-[#dcff52] text-[#202521] -rotate-3">
            <Dumbbell size={20} strokeWidth={2.5} />
          </div>
          <span>FORGE</span>
          <button className="ml-auto md:hidden w-9 h-9 grid place-items-center rounded-lg text-[#bbc3bb] hover:bg-[#293029]" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 pt-4 space-y-4" aria-label="Primary navigation">
          {NAV.filter((g) => !g.ownerOnly || isOwner).map((g) => (
            <div key={g.group} className="space-y-0.5">
              <p className="mx-2.5 mb-1.5 text-[#8f998f] text-[10.5px] font-bold uppercase tracking-[1.2px]">{g.group}</p>
              {g.items.filter(allowed).map(({ id, label, icon: Icon }) => {
                const active = current.id === id
                const badge = id === 'members' ? activeCount : id === 'approvals' ? pending || null : null
                return (
                  <button
                    key={id}
                    className={`relative w-full min-h-[40px] flex items-center gap-3 px-3 rounded-lg text-[13.5px] text-left transition-colors ${
                      active ? 'bg-[#343c35] text-[#f6faf6] font-medium' : 'text-[#bbc3bb] hover:bg-[#293029] hover:text-white'
                    }`}
                    onClick={() => go(id)}
                  >
                    {active && <span className="absolute -left-3 w-[3px] h-6 rounded-r bg-[#dcff52]" />}
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{label}</span>
                    {badge != null && (
                      <span className={`ml-auto min-w-[26px] px-1.5 py-0.5 rounded-full text-[10.5px] text-center ${id === 'approvals' ? 'bg-[#dcff52] text-[#202521] font-bold' : 'bg-[#3a423b] text-[#bac3ba]'}`}>
                        {badge}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[#303730]">
          <div className="h-[56px] grid grid-cols-[36px_1fr_30px] items-center gap-2.5 px-1.5">
            <div className="w-9 h-9 grid place-items-center rounded-full bg-[#c7d4c7] text-[#283028] text-xs font-bold">
              {user.name
                .split(' ')
                .map((p) => p[0])
                .join('')}
            </div>
            <div className="min-w-0">
              <strong className="block truncate text-[#f3f6f3] text-[13px]">{user.name}</strong>
              <span className="block truncate text-[#929b92] text-[11px]">{user.title}</span>
            </div>
            <button className="w-[30px] h-[30px] grid place-items-center rounded-lg text-[#929b92] hover:bg-[#2e362f] hover:text-[#dcff52]" aria-label="Sign out" title="Sign out" onClick={logout}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="min-h-screen md:ml-60">
        <header className="no-print sticky top-0 z-20 h-16 flex items-center gap-3 px-4 sm:px-7 bg-white/95 backdrop-blur border-b border-[#e5e9e6]">
          <button className="md:hidden w-9 h-9 grid place-items-center rounded-lg text-[#697169] hover:bg-[#f1f3f1]" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
            <Menu size={20} />
          </button>
          <form
            className="flex-1 sm:flex-initial sm:w-80 h-10 flex items-center gap-2.5 px-3 border border-[#e1e5e1] rounded-lg bg-[#fafbfa] text-[#929992] focus-within:border-[#202521] focus-within:bg-white"
            onSubmit={(e) => {
              e.preventDefault()
              go('members', { q: search, filter: 'all' })
              setSearch('')
            }}
          >
            <Search size={17} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a member…" aria-label="Find a member" className="min-w-0 flex-1 bg-transparent text-[13px] text-[#262c27] outline-none" />
          </form>
          <div className="ml-auto flex items-center gap-2">
            {state.clockOffset !== 0 && (
              <button onClick={() => go('automation')} className="hidden sm:block px-2.5 py-1 rounded-full bg-[#fff3e5] text-[#a8702f] text-[11px] font-semibold">
                Simulated date {fmtDate(today)}
              </button>
            )}
            <button className="relative w-9 h-9 grid place-items-center rounded-lg text-[#697169] hover:bg-[#f1f3f1]" aria-label={`${alerts.length} alerts`} title={`${alerts.length} alert(s)`} onClick={() => go('dashboard')}>
              <Bell size={18} />
              {alerts.length > 0 && <span className="absolute top-1 right-1 min-w-4 h-4 px-1 grid place-items-center rounded-full bg-[#ed7a66] text-white text-[9px] font-bold ring-2 ring-white">{alerts.length}</span>}
            </button>
            <button className="h-10 flex items-center gap-2 px-3.5 rounded-lg bg-[#252d27] text-white text-[13px] font-semibold hover:bg-[#354138]" onClick={() => go('members', { add: true })}>
              <UserPlus size={17} />
              <span className="hidden sm:inline">New member</span>
            </button>
          </div>
        </header>

        <div className="max-w-[1440px] mx-auto px-3 sm:px-7 py-5 sm:py-7">
          <Page key={current.id} go={go} params={params} />
        </div>
      </main>

      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`no-print fixed z-[70] right-4 bottom-4 sm:bottom-auto sm:top-20 max-w-[360px] px-4 py-3 rounded-lg border bg-white shadow-[0_10px_28px_rgba(32,37,33,0.14)] text-[13px] font-medium ${
            toast.tone === 'red' ? 'border-[#f4cbc2] text-[#9c3a28]' : toast.tone === 'amber' ? 'border-[#f1d9b8] text-[#8a5a22]' : 'border-[#ccd6cc] text-[#303831]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  )
}

function Loading() {
  const { loadError, refresh, logout } = useGym()
  return (
    <div className="min-h-screen grid place-items-center bg-[#f4f6f7] p-6">
      <div className="text-center grid gap-3 justify-items-center max-w-sm">
        <div className="w-10 h-10 grid place-items-center rounded-lg bg-[#dcff52] text-[#202521] -rotate-3">
          <Dumbbell size={22} strokeWidth={2.5} />
        </div>
        {loadError ? (
          <>
            <p className="text-sm font-semibold text-[#9c3a28]">{loadError}</p>
            <p className="text-xs text-[#7d867d]">
              Start it with <code className="px-1 rounded bg-[#e9ece9]">npm run dev</code> in the <code className="px-1 rounded bg-[#e9ece9]">server</code> folder.
            </p>
            <div className="flex gap-2">
              <button className="h-9 px-4 rounded-lg bg-[#202521] text-[#dcff52] text-xs font-bold" onClick={refresh}>
                Try again
              </button>
              <button className="h-9 px-4 rounded-lg border border-[#dde3de] text-xs" onClick={logout}>
                Sign out
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-[#5b635b]">Loading the gym…</p>
        )}
      </div>
    </div>
  )
}

function Root() {
  const { user, state } = useGym()
  const hash = useHashRoute()
  const pay = hash.match(/^#\/pay\/([\w-]+)/)
  if (pay) return <PayPage token={pay[1]} />
  const me = hash.match(/^#\/me\/([\w-]+)/)
  if (me) return <MemberPage token={me[1]} />
  if (!user) return <LoginPage />
  if (!state) return <Loading />
  return <Shell />
}

export default function App() {
  return (
    <GymProvider>
      <Root />
    </GymProvider>
  )
}
