// Demo data, generated relative to "today" so the dashboard always looks alive.
import { DEFAULT_SETTINGS, memberStatus } from './engine.js'
import { addDays, diffDays, mulberry32, parseDate, toISODate } from './utils.js'

export const USERS = [
  // owner signs in with the login id "admin" (password: SEED_PASSWORD in server/.env)
  { email: 'admin', name: 'Jordan Lee', role: 'owner', title: 'Owner' },
  { email: 'desk@forgegym.np', name: 'Mina Rai', role: 'desk', title: 'Front desk' },
]

const PLANS = [
  { id: 'p_monthly', name: 'Monthly', durationDays: 30, price: 3500, accessStart: 5, accessEnd: 22, graceDays: null, description: 'Full access, all hours' },
  { id: 'p_quarterly', name: 'Quarterly', durationDays: 90, price: 9500, accessStart: 5, accessEnd: 22, graceDays: null, description: 'Save 10% vs monthly' },
  { id: 'p_half', name: 'Half-yearly', durationDays: 180, price: 18000, accessStart: 5, accessEnd: 22, graceDays: null, description: 'Includes 1 body assessment' },
  { id: 'p_annual', name: 'Annual', durationDays: 365, price: 32000, accessStart: 5, accessEnd: 22, graceDays: 5, description: 'Best value, 5 grace days' },
  { id: 'p_offpeak', name: 'Off-peak Monthly', durationDays: 30, price: 2200, accessStart: 10, accessEnd: 16, graceDays: null, description: 'Entry 10am–4pm only' },
]

const FIRST = ['Aarav', 'Sita', 'Bikash', 'Priya', 'Rohan', 'Anisha', 'Suman', 'Nisha', 'Kiran', 'Pooja', 'Dipesh', 'Asmita', 'Prakash', 'Sneha', 'Rajesh', 'Manisha', 'Sandeep', 'Ritika', 'Nabin', 'Elena', 'Marcus', 'Aisha', 'David', 'Sujata', 'Bibek', 'Kritika', 'Ramesh', 'Sabina', 'Ujjwal', 'Laxmi', 'Arjun', 'Bindu', 'Saurav', 'Jenisha', 'Hari', 'Rubina', 'Tenzin', 'Grace', 'Omar', 'Pratima']
const LAST = ['Shrestha', 'Gurung', 'Thapa', 'Maharjan', 'KC', 'Tamang', 'Rai', 'Bista', 'Basnet', 'Karki', 'Bhandari', 'Lama', 'Magar', 'Joshi', 'Pandey', 'Khadka', 'Dahal', 'Sharma', 'Oli', 'Ghimire']

// days left until end date for the first members, to show every automation case
const SCENARIOS = [7, 3, 1, 0, -1, -2, -3, -7, -12, -35, 'frozen', 'dues-block', 'dues-new', 'offpeak', 'inactive', 'inactive14']

export function createSeedState(now = new Date()) {
  const rand = mulberry32(20261214)
  const today = toISODate(now)
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]
  const methods = ['cash', 'cash', 'esewa', 'khalti', 'fonepay', 'card']

  const members = []
  const payments = []
  let receipt = 0
  const nextReceipt = (date) => `RCPT-${date.slice(0, 4)}-${String(++receipt).padStart(5, '0')}`

  for (let i = 0; i < 40; i++) {
    const name = `${FIRST[i]} ${LAST[(i * 7) % LAST.length]}`
    const sc = SCENARIOS[i]
    let planId = i % 9 === 0 ? 'p_annual' : i % 4 === 0 ? 'p_quarterly' : i % 7 === 0 ? 'p_half' : 'p_monthly'
    if (sc === 'offpeak') planId = 'p_offpeak'
    if (typeof sc === 'number' || sc === 'dues-block' || sc === 'dues-new') planId = i % 3 === 0 ? 'p_quarterly' : 'p_monthly'
    const plan = PLANS.find((p) => p.id === planId)

    let left
    if (typeof sc === 'number') left = sc
    else if (sc === 'frozen') left = 40
    else left = 8 + Math.floor(rand() * (plan.durationDays - 8))
    if (left > plan.durationDays) left = plan.durationDays - 2
    const joinedToday = i === 39
    if (joinedToday) left = plan.durationDays - 1

    const endDate = addDays(today, left)
    const periods = 1 + Math.floor(rand() * 5)
    const joinedAt = joinedToday ? today : addDays(endDate, -plan.durationDays * periods + 1)
    const id = `m_${String(i + 1).padStart(3, '0')}`

    const m = {
      id,
      code: `FG-${1001 + i}`,
      name,
      phone: `+97798${String(41000000 + Math.floor(rand() * 8999999)).slice(0, 8)}`,
      email: `${name.split(' ')[0].toLowerCase()}@example.com`,
      idNumber: `CIT-${10000 + Math.floor(rand() * 89999)}`,
      emergencyContact: `${pick(FIRST)} · +97798${String(10000000 + Math.floor(rand() * 8999999)).slice(0, 8)}`,
      dob: `${1985 + Math.floor(rand() * 20)}-${String(1 + Math.floor(rand() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`,
      gender: rand() > 0.5 ? 'Female' : 'Male',
      healthNotes: i % 6 === 0 ? 'Mild knee pain — avoid deep squats' : '',
      consentWhatsapp: i % 11 !== 5,
      consentCamera: true,
      waiverSigned: true,
      optOut: i === 8,
      planId,
      joinedAt,
      startDate: addDays(endDate, -plan.durationDays + 1),
      endDate,
      balanceDue: 0,
      dueSince: null,
      freezeFrom: null,
      freezeUntil: null,
      freezeHistory: [],
      referralCode: `REF${1001 + i}`,
      regular: 0.35 + rand() * 0.5,
      lastStatus: null,
    }
    if (sc === 'frozen') {
      m.freezeFrom = addDays(today, -5)
      m.freezeUntil = addDays(today, 9)
      m.freezeHistory = [{ from: m.freezeFrom, until: m.freezeUntil, days: 15, reason: 'Travelling' }]
    }
    if (sc === 'dues-block') {
      m.balanceDue = 1500
      m.dueSince = addDays(today, -9)
    }
    if (sc === 'dues-new') {
      m.balanceDue = 800
      m.dueSince = addDays(today, -2)
    }
    if (sc === 'inactive') m.regular = -7
    if (sc === 'inactive14') m.regular = -14

    // payment history: one payment per period, back to the join date
    let pEnd = endDate
    while (true) {
      const pStart = addDays(pEnd, -plan.durationDays + 1)
      if (pStart < joinedAt) break
      if (pStart <= today) {
        const disc = rand() < 0.15 ? 10 : 0
        const total = plan.price - Math.round((plan.price * disc) / 100)
        const short = (sc === 'dues-block' || sc === 'dues-new') && pEnd === endDate ? m.balanceDue : 0
        const method = pick(methods)
        const date = pStart
        payments.push({
          id: `pay_s${payments.length}`,
          receiptNo: null,
          memberId: id,
          planId,
          date,
          at: new Date(parseDate(date).getTime() + (8 + Math.floor(rand() * 11)) * 3600000).toISOString(),
          amount: total - short,
          total,
          price: plan.price,
          discount: plan.price - total,
          discountPct: disc,
          promo: disc ? 'NEWYEAR10' : '',
          method,
          kind: 'membership',
          status: 'paid',
          takenBy: method === 'cash' ? pick(['Mina Rai', 'Jordan Lee']) : rand() > 0.5 ? 'Online payment link' : 'Mina Rai',
          period: { start: pStart, end: pEnd },
        })
      }
      pEnd = addDays(pStart, -1)
    }
    members.push(m)
  }

  // receipts in date order
  payments.sort((a, b) => (a.at < b.at ? -1 : 1))
  for (const p of payments) p.receiptNo = nextReceipt(p.date)
  payments.reverse()

  // one failed online payment, two days ago
  payments.unshift({
    id: 'pay_fail1',
    receiptNo: null,
    memberId: 'm_007',
    planId: 'p_monthly',
    date: addDays(today, -2),
    at: new Date(parseDate(addDays(today, -2)).getTime() + 19 * 3600000).toISOString(),
    amount: 3500,
    total: 3500,
    method: 'khalti',
    kind: 'membership',
    status: 'failed',
    resolved: false,
    takenBy: 'Online payment link',
  })

  // check-ins for the last 35 days
  const checkins = []
  const hourWeights = [0, 0, 0, 0, 0, 3, 8, 9, 6, 3, 2, 2, 2, 2, 2, 3, 5, 9, 10, 7, 4, 2, 0, 0]
  const nowHour = now.getHours()
  for (let back = 35; back >= 0; back--) {
    const date = addDays(today, -back)
    const weekday = parseDate(date).getDay()
    for (const m of members) {
      if (date < m.joinedAt) continue
      if (m.regular < 0 && back < -m.regular) continue
      const plan = PLANS.find((p) => p.id === m.planId)
      if (date > m.endDate) continue
      if (m.freezeFrom && date >= m.freezeFrom && date <= m.freezeUntil) continue
      const chance = Math.abs(m.regular) * (weekday === 6 ? 0.55 : 1)
      if (rand() > Math.min(0.9, chance)) continue
      const hours = []
      for (let h = plan.accessStart; h < plan.accessEnd; h++) for (let k = 0; k < hourWeights[h]; k++) hours.push(h)
      const hour = pick(hours)
      if (back === 0 && hour >= nowHour) continue
      const t = new Date(parseDate(date).getTime() + hour * 3600000 + Math.floor(rand() * 59) * 60000)
      checkins.push({ id: `ci_s${checkins.length}`, memberId: m.id, at: t.toISOString(), device: rand() > 0.3 ? 'Door scanner' : 'Front desk', result: 'allowed', reason: 'Valid membership', flag: null })
    }
  }
  // a couple of blocked attempts for realism
  const blockedAt = (daysBack, hour) => new Date(parseDate(addDays(today, -daysBack)).getTime() + hour * 3600000 + 12 * 60000).toISOString()
  checkins.push({ id: 'ci_b1', memberId: 'm_009', at: blockedAt(1, 18), device: 'Door scanner', result: 'blocked', reason: 'Membership expired', flag: null })
  checkins.push({ id: 'ci_b2', memberId: 'm_012', at: blockedAt(2, 7), device: 'Door scanner', result: 'blocked', reason: 'Unpaid dues', flag: null })
  checkins.sort((a, b) => (a.at < b.at ? 1 : -1))
  for (const m of members) delete m.regular

  // expenses for the last 6 months
  const expenses = []
  for (let k = 5; k >= 0; k--) {
    const d = parseDate(today)
    d.setDate(1)
    d.setMonth(d.getMonth() - k)
    const month = toISODate(d)
    const add = (day, category, amount, note) => {
      const date = addDays(month, day)
      if (date <= today) expenses.push({ id: `ex_s${expenses.length}`, date, category, amount, note, by: 'Jordan Lee' })
    }
    add(0, 'Rent', 45000, 'Monthly rent')
    add(0, 'Salaries', 38000, 'Front desk and cleaning staff')
    add(4, 'Trainers', 25000, 'Trainer retainers')
    add(9, 'Electricity', 7000 + Math.floor(rand() * 3000), 'NEA bill')
    add(9, 'Internet', 2500, 'Fibre plan')
    if (rand() > 0.4) add(14, 'Repairs', 2000 + Math.floor(rand() * 9000), 'Treadmill belt / cable service')
    if (rand() > 0.6) add(18, 'Marketing', 5000, 'Instagram ads')
  }
  expenses.sort((a, b) => (a.date < b.date ? 1 : -1))

  const state = {
    version: 1,
    settings: structuredClone(DEFAULT_SETTINGS),
    plans: PLANS,
    members,
    payments,
    checkins,
    messages: [],
    approvals: [
      {
        id: 'ap_s1',
        type: 'discount',
        memberId: 'm_018',
        amount: 0,
        pct: 20,
        days: 0,
        reason: 'Corporate group of 4 joining together',
        payload: { memberId: 'm_018', planId: 'p_quarterly', planName: 'Quarterly', discountPct: 20, method: 'fonepay', promo: '' },
        requestedBy: 'Mina Rai',
        createdAt: new Date(now.getTime() - 3 * 3600000).toISOString(),
        status: 'pending',
        decidedBy: null,
        decidedAt: null,
      },
      {
        id: 'ap_s2',
        type: 'freeze',
        memberId: 'm_021',
        amount: 0,
        pct: 0,
        days: 30,
        reason: 'Knee surgery — doctor note attached',
        payload: { from: addDays(today, 1) },
        requestedBy: 'Mina Rai',
        createdAt: new Date(now.getTime() - 26 * 3600000).toISOString(),
        status: 'pending',
        decidedBy: null,
        decidedAt: null,
      },
    ],
    expenses,
    promos: [
      { code: 'NEWYEAR10', pct: 10, limit: 50, used: 9, active: true },
      { code: 'STUDENT15', pct: 15, limit: 100, used: 12, active: true },
      { code: 'FRIEND5', pct: 5, limit: 200, used: 31, active: true },
    ],
    dayCloses: [],
    audit: [],
    jobRuns: [],
    counters: { receipt },
    clockOffset: 0,
    lastJobsDate: addDays(today, -1),
  }
  for (const m of state.members) {
    // statuses as they were yesterday, so today's scheduler run reports today's changes
    m.lastStatus = memberStatus(state, m, addDays(today, -1))
  }
  void diffDays
  return state
}
