import { useState } from 'react'
import {
  Activity,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  CreditCard,
  Dumbbell,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Search,
  Settings,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import './App.css'

const navItems = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Members', icon: Users },
  { label: 'Trainers', icon: Dumbbell },
  { label: 'Attendance', icon: CalendarDays },
  { label: 'Payments', icon: CreditCard },
]

const members = [
  { name: 'Aisha Khan', plan: 'Premium', joined: 'Dec 10, 2026', status: 'Active', initials: 'AK', color: 'coral' },
  { name: 'Marcus Reed', plan: 'Standard', joined: 'Dec 09, 2026', status: 'Active', initials: 'MR', color: 'blue' },
  { name: 'Elena Torres', plan: 'Premium', joined: 'Dec 08, 2026', status: 'Active', initials: 'ET', color: 'gold' },
  { name: 'David Park', plan: 'Basic', joined: 'Dec 07, 2026', status: 'Expiring', initials: 'DP', color: 'green' },
]

const attendance = [42, 58, 48, 72, 68, 88, 76]

function App() {
  const [activeNav, setActiveNav] = useState('Overview')
  const [query, setQuery] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [notice, setNotice] = useState('')

  const filteredMembers = members.filter((member) =>
    member.name.toLowerCase().includes(query.toLowerCase()),
  )

  const quickAction = () => {
    setNotice('New member form opened')
    window.setTimeout(() => setNotice(''), 2600)
  }

  return (
    <div className="app-shell">
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Dumbbell size={20} strokeWidth={2.5} /></div>
          <span>FORGE</span>
          <button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        </div>

        <nav className="nav-list" aria-label="Primary navigation">
          <p className="nav-label">Workspace</p>
          {navItems.map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`nav-item ${activeNav === label ? 'active' : ''}`}
              onClick={() => { setActiveNav(label); setSidebarOpen(false) }}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
              {label === 'Members' && <span className="nav-count">284</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setActiveNav('Settings')}>
            <Settings size={18} strokeWidth={1.8} />
            <span>Settings</span>
          </button>
          <div className="profile-card">
            <div className="avatar admin-avatar">JL</div>
            <div>
              <strong>Jordan Lee</strong>
              <span>Administrator</span>
            </div>
            <MoreHorizontal size={18} />
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
          <div className="search-box">
            <Search size={17} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search members..." aria-label="Search members" />
            <kbd>⌘ K</kbd>
          </div>
          <div className="topbar-actions">
            <button className="icon-button notification" aria-label="Notifications">
              <Bell size={18} />
              <span />
            </button>
            <button className="add-member" onClick={quickAction}><UserPlus size={17} /> Add member</button>
          </div>
        </header>

        <div className="dashboard">
          <div className="page-heading">
            <div>
              <p className="eyebrow">FRIDAY, DECEMBER 11</p>
              <h1>{activeNav}</h1>
            </div>
            <button className="date-button"><CalendarDays size={16} /> This month <ChevronDown size={15} /></button>
          </div>

          {notice && <div className="toast" role="status">{notice}</div>}

          <section className="metric-grid" aria-label="Business metrics">
            <article className="metric-card">
              <div className="metric-top"><span>Total members</span><div className="metric-icon orange"><Users size={18} /></div></div>
              <strong>284</strong>
              <p><span className="up">+12.5%</span> from last month</p>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span>Active now</span><div className="metric-icon green"><Activity size={18} /></div></div>
              <strong>47</strong>
              <p><span className="up">+8.2%</span> from yesterday</p>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span>Monthly revenue</span><div className="metric-icon blue"><CircleDollarSign size={18} /></div></div>
              <strong>$24,680</strong>
              <p><span className="up">+18.2%</span> from last month</p>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span>New members</span><div className="metric-icon violet"><TrendingUp size={18} /></div></div>
              <strong>38</strong>
              <p><span className="up">+6.4%</span> from last month</p>
            </article>
          </section>

          <section className="analytics-grid">
            <article className="panel attendance-panel">
              <div className="panel-heading">
                <div><h2>Attendance</h2><p>Member visits this week</p></div>
                <button className="icon-button"><MoreHorizontal size={18} /></button>
              </div>
              <div className="chart-area">
                <div className="chart-value"><strong>476</strong><span>total visits</span></div>
                <div className="chart" aria-label="Weekly attendance chart">
                  <div className="grid-lines"><i /><i /><i /><i /></div>
                  {attendance.map((height, index) => (
                    <div className="bar-column" key={index}>
                      <div className="bar-track"><div className="bar" style={{ height: `${height}%` }} /></div>
                      <span>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index]}</span>
                    </div>
                  ))}
                </div>
              </div>
            </article>

            <article className="panel membership-panel">
              <div className="panel-heading">
                <div><h2>Memberships</h2><p>Active plan distribution</p></div>
                <button className="icon-button"><MoreHorizontal size={18} /></button>
              </div>
              <div className="donut-wrap">
                <div className="donut"><div><strong>284</strong><span>members</span></div></div>
                <div className="legend">
                  <div><span className="legend-dot premium" /><p>Premium</p><strong>142</strong></div>
                  <div><span className="legend-dot standard" /><p>Standard</p><strong>96</strong></div>
                  <div><span className="legend-dot basic" /><p>Basic</p><strong>46</strong></div>
                </div>
              </div>
            </article>
          </section>

          <section className="panel members-panel">
            <div className="panel-heading table-heading">
              <div><h2>Recent members</h2><p>Latest member registrations</p></div>
              <button className="view-button">View all <ChevronRight size={15} /></button>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Member</th><th>Plan</th><th>Joined</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {filteredMembers.map((member) => (
                    <tr key={member.name}>
                      <td><div className="member"><div className={`avatar ${member.color}`}>{member.initials}</div><strong>{member.name}</strong></div></td>
                      <td><span className="plan-name">{member.plan}</span></td>
                      <td>{member.joined}</td>
                      <td><span className={`status ${member.status.toLowerCase() === 'expiring' ? 'expiring' : ''}`}><i />{member.status}</span></td>
                      <td><button className="icon-button row-menu" aria-label={`More actions for ${member.name}`}><MoreHorizontal size={17} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredMembers.length === 0 && <div className="empty-state">No members found</div>}
            </div>
            <div className="table-footer">
              <span>Showing {filteredMembers.length} of 284 members</span>
              <div><button className="icon-button" aria-label="Previous page"><ChevronLeft size={16} /></button><button className="page-current">1</button><button className="icon-button" aria-label="Next page"><ChevronRight size={16} /></button></div>
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}

export default App
