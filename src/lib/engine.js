// Business rules and automation for the gym.
// All functions that change data take a mutable copy of the state `s` and a context
// `ctx` = { today: 'YYYY-MM-DD', now: Date, user: { name, role } }.
import { addDays, addMonths, diffDays, fmtDate, fmtHour, isISODate, money, toISODate, uid } from './utils.js'

export const METHODS = [
  { id: 'cash', label: 'Cash' },
  { id: 'esewa', label: 'eSewa' },
  { id: 'khalti', label: 'Khalti' },
  { id: 'fonepay', label: 'Fonepay QR' },
  { id: 'card', label: 'Card' },
  { id: 'bank', label: 'Bank transfer' },
]
export const methodLabel = (id) => METHODS.find((m) => m.id === id)?.label || id
export const isDigital = (id) => id !== 'cash'

export const STATUS_META = {
  active: { label: 'Active', tone: 'green' },
  grace: { label: 'Grace period', tone: 'amber' },
  frozen: { label: 'Frozen', tone: 'blue' },
  expired: { label: 'Expired', tone: 'red' },
  lost: { label: 'Lost', tone: 'gray' },
  new: { label: 'Awaiting payment', tone: 'violet' },
}

export const TEMPLATE_META = {
  welcome: { label: 'Welcome', kind: 'billing' },
  paymentReceived: { label: 'Payment received', kind: 'billing' },
  reminder: { label: 'Expiry reminder', kind: 'billing' },
  expiryDay: { label: 'Expiry day', kind: 'billing' },
  expired: { label: 'Membership ended', kind: 'billing' },
  winback1: { label: 'Win-back (+3 days)', kind: 'marketing' },
  winback2: { label: 'Win-back (+7 days)', kind: 'marketing' },
  finalOffer: { label: 'Final offer (+30 days)', kind: 'marketing' },
  failedPayment: { label: 'Failed payment', kind: 'billing' },
  dues: { label: 'Dues reminder', kind: 'billing' },
  inactivity: { label: 'Inactivity nudge', kind: 'marketing' },
  birthday: { label: 'Birthday', kind: 'marketing' },
  freeze: { label: 'Freeze confirmed', kind: 'billing' },
  memberCard: { label: 'Membership card', kind: 'billing' },
  broadcast: { label: 'Broadcast', kind: 'marketing' },
  ownerSummary: { label: 'Owner daily summary', kind: 'owner' },
}

export const DEFAULT_TEMPLATES = {
  welcome: 'Welcome to {gym}, {name}! Your {plan} membership is active until {endDate}. Your pass code is {code} — show it at the door. Rules and member portal: {link}',
  paymentReceived: 'Thank you {name}! We received {amount} (receipt {receipt}). Your membership is active until {endDate}.',
  reminder: 'Hi {name}, your {plan} membership at {gym} ends in {days} day(s) on {endDate}. Renew in one tap: {link}',
  expiryDay: 'Hi {name}, your membership ends today. Renew now to keep your access: {link}',
  expired: 'Hi {name}, your membership has ended and door access is paused. Renew here any time: {link}',
  winback1: 'We miss you, {name}! Renew this week and get {offer}% off: {link}',
  winback2: '{name}, come back to {gym} — {offer}% off if you renew now: {link}',
  finalOffer: 'Last offer, {name}: {offer}% off your comeback membership at {gym}. {link}',
  failedPayment: 'Hi {name}, your payment of {amount} did not go through. Please try again: {link}',
  dues: 'Hi {name}, you have a balance of {amount} due at {gym}. Pay here: {link}',
  inactivity: "Hi {name}, we haven't seen you in {days} days. Your next workout is waiting at {gym}!",
  birthday: 'Happy birthday {name}! Enjoy a free smoothie at the {gym} front desk this week.',
  freeze: 'Hi {name}, your membership is frozen from {from} to {until}. Your new end date is {endDate}.',
  memberCard:
    'Hi {name}, here is your {gym} membership card. Show the QR code at the front desk to check in, and see your days left, visits and receipts here: {pageLink}',
}

export const DEFAULT_SETTINGS = {
  gymName: 'FORGE Fitness',
  gymPhone: '+9779801000000',
  address: 'Kathmandu, Nepal',
  currency: 'Rs',
  // how dates are shown and picked: 'both' = AD with BS (Bikram Sambat), 'ad' or 'bs'
  calendar: 'both',
  graceDays: 2,
  reminderDays: [7, 3, 1],
  winbackDays: [3, 7, 30],
  winbackOffers: [5, 10, 15],
  lostAfterDays: 30,
  duesBlockDays: 7,
  discountLimitPct: 10,
  refundLimit: 2000,
  freezeAutoDays: 15,
  expenseAutoLimit: 10000,
  quietStart: 21,
  quietEnd: 7,
  maxMarketingPerWeek: 3,
  targetRevenue: 150000,
  targetNewMembers: 10,
  templates: DEFAULT_TEMPLATES,
}

const CAP = 4000

/* ---------- small helpers ---------- */

export const nowISO = (ctx) => ctx.now.toISOString()
export const planOf = (s, id) => s.plans.find((p) => p.id === id)
export const memberOf = (s, id) => s.members.find((m) => m.id === id)
export const firstName = (name = '') => name.split(' ')[0]

export function payLink(m) {
  const base = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : ''
  // the server gives each member a private token, so links cannot be guessed from member ids
  return `${base}#/pay/${m.payToken || m.id}`
}

/** The member's own page with their QR card (same private token as the pay link). */
export function memberPageLink(m) {
  const base = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : ''
  return `${base}#/me/${m.payToken || m.id}`
}

export function audit(s, ctx, action, detail = '') {
  s.audit.unshift({ id: uid('au'), at: nowISO(ctx), user: ctx.user?.name || 'System', role: ctx.user?.role || 'system', action, detail })
  if (s.audit.length > CAP) s.audit.length = CAP
}

function nextReceipt(s, ctx) {
  s.counters.receipt += 1
  return `RCPT-${ctx.today.slice(0, 4)}-${String(s.counters.receipt).padStart(5, '0')}`
}

/* ---------- status and access ---------- */

export function memberStatus(s, m, today) {
  if (!m.endDate) return 'new'
  if (m.freezeFrom && m.freezeUntil && today >= m.freezeFrom && today <= m.freezeUntil) return 'frozen'
  const plan = planOf(s, m.planId)
  const grace = plan?.graceDays ?? s.settings.graceDays
  const after = diffDays(today, m.endDate)
  if (after <= 0) return 'active'
  if (after <= grace) return 'grace'
  if (after < s.settings.lostAfterDays) return 'expired'
  return 'lost'
}

export function lastVisitMap(s, beforeDate) {
  const map = {}
  for (const c of s.checkins) {
    if (c.result !== 'allowed') continue
    const d = toISODate(c.at)
    if (beforeDate && d >= beforeDate) continue
    if (!map[c.memberId] || map[c.memberId] < d) map[c.memberId] = d
  }
  return map
}

export function checkAccess(s, m, now) {
  const today = toISODate(now)
  const st = memberStatus(s, m, today)
  if (st === 'new') return { ok: false, reason: 'No paid membership yet', renew: true }
  if (st === 'frozen') return { ok: false, reason: `Membership frozen until ${fmtDate(m.freezeUntil)}` }
  if (st === 'expired' || st === 'lost') return { ok: false, reason: `Membership expired on ${fmtDate(m.endDate)}`, renew: true }
  if (m.startDate && today < m.startDate) return { ok: false, reason: `Membership starts on ${fmtDate(m.startDate)}` }
  const plan = planOf(s, m.planId)
  const h = now.getHours()
  if (plan && (h < plan.accessStart || h >= plan.accessEnd)) {
    return { ok: false, reason: `${plan.name} allows entry ${fmtHour(plan.accessStart)}–${fmtHour(plan.accessEnd)} only` }
  }
  if (m.balanceDue > 0 && m.dueSince && diffDays(today, m.dueSince) >= s.settings.duesBlockDays) {
    return { ok: false, reason: `Unpaid dues of ${money(m.balanceDue, s.settings.currency)} for over ${s.settings.duesBlockDays} days`, renew: true }
  }
  const last = s.checkins.find((c) => c.memberId === m.id && c.result === 'allowed')
  if (last) {
    const mins = (now - new Date(last.at)) / 60000
    if (mins >= 0 && mins < 20) {
      return { ok: false, reason: `Already entered ${Math.max(1, Math.round(mins))} min ago — possible pass sharing`, flag: 'sharing' }
    }
  }
  if (st === 'grace') return { ok: true, reason: `Grace period — membership ended ${fmtDate(m.endDate)}` }
  return { ok: true, reason: 'Valid membership' }
}

export function checkIn(s, ctx, memberId, device = 'Front desk') {
  const m = memberOf(s, memberId)
  if (!m) return { ok: false, reason: 'Member not found' }
  const res = checkAccess(s, m, ctx.now)
  s.checkins.unshift({
    id: uid('ci'),
    memberId,
    at: nowISO(ctx),
    device,
    result: res.ok ? 'allowed' : 'blocked',
    reason: res.reason,
    flag: res.flag || null,
  })
  if (s.checkins.length > 6000) s.checkins.length = 6000
  if (res.flag === 'sharing') audit(s, ctx, 'Security alert', `${m.name}: repeat entry blocked (possible pass sharing)`)
  return res
}

/* ---------- messaging ---------- */

function inQuietHours(settings, hour) {
  const { quietStart: a, quietEnd: b } = settings
  return a > b ? hour >= a || hour < b : hour >= a && hour < b
}

export function renderTemplate(text, vars) {
  return String(text || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? vars[k] : `{${k}}`))
}

export function memberVars(s, m) {
  const plan = planOf(s, m.planId)
  return {
    name: firstName(m.name),
    plan: plan?.name || 'membership',
    endDate: fmtDate(m.endDate),
    code: m.code,
    gym: s.settings.gymName,
    link: payLink(m),
    amount: money(m.balanceDue, s.settings.currency),
  }
}

/**
 * Sends (simulates) a message. Respects consent, opt-out, weekly marketing limit,
 * quiet hours and de-duplication by `key`. Every attempt is logged.
 */
export function sendMessage(s, ctx, { memberId = null, template, vars = {}, key, text, kind }) {
  if (key && s.messages.some((x) => x.key === key)) return null
  const meta = TEMPLATE_META[template] || { kind: 'marketing' }
  kind = kind || meta.kind
  const m = memberId ? memberOf(s, memberId) : null
  let status = 'delivered'
  let channel = 'WhatsApp'
  let note = ''

  if (m) {
    channel = m.consentWhatsapp && m.phone ? 'WhatsApp' : m.phone ? 'SMS' : m.email ? 'Email' : null
    if (!channel) {
      status = 'failed'
      note = 'No phone or email on file'
    }
    if (kind === 'marketing' && m.optOut) {
      status = 'skipped'
      note = 'Member opted out of marketing'
    } else if (kind === 'marketing') {
      const weekAgo = ctx.now.getTime() - 7 * 86400000
      const recent = s.messages.filter(
        (x) => x.memberId === m.id && x.kind === 'marketing' && x.status !== 'skipped' && new Date(x.at).getTime() > weekAgo,
      ).length
      if (recent >= s.settings.maxMarketingPerWeek) {
        status = 'skipped'
        note = 'Weekly marketing limit reached'
      } else if (inQuietHours(s.settings, ctx.now.getHours())) {
        status = 'queued'
        note = 'Quiet hours — will send at 9:00'
      }
    }
  } else {
    channel = 'WhatsApp + email (owner)'
  }

  const allVars = { ...(m ? memberVars(s, m) : { gym: s.settings.gymName }), ...vars }
  const body = text != null ? renderTemplate(text, allVars) : renderTemplate(s.settings.templates[template], allVars)
  const msg = {
    id: uid('msg'),
    at: nowISO(ctx),
    memberId,
    template,
    kind,
    channel: channel || '—',
    text: body,
    status,
    note,
    key: key || null,
    link: m ? payLink(m) : null,
  }
  s.messages.unshift(msg)
  if (s.messages.length > CAP) s.messages.length = CAP
  return msg
}

/* ---------- money ---------- */

/* ---------- renewal length and price ---------- */

export const MAX_MONTHS = 12
export const MAX_EXTRA_DAYS = 7
/** How far back a start date may be set (to charge for grace days already used). */
export const MAX_BACKDATE_DAYS = 31
export const MAX_FUTURE_START_DAYS = 90

export const planMonths = (p) => Math.max(1, Math.round((p?.durationDays || 30) / 30))
const sameAccess = (a, b) => a.accessStart === b.accessStart && a.accessEnd === b.accessEnd

/**
 * Price for a number of months, built from the plans with the same access hours as the chosen one,
 * longest first: 4 months of full access = Quarterly + Monthly. Missing pieces are prorated.
 */
export function priceForMonths(s, planId, months) {
  const chosen = planOf(s, planId)
  if (!chosen) return { price: 0, lines: [], plan: null }
  // longest first; for plans of the same length the chosen plan wins, then the full-price one
  const family = s.plans
    .filter((p) => sameAccess(p, chosen))
    .sort((a, b) => planMonths(b) - planMonths(a) || (b.id === chosen.id) - (a.id === chosen.id) || b.price - a.price)
  let left = months
  const lines = []
  const usedLengths = new Set()
  for (const p of family) {
    const pm = planMonths(p)
    if (usedLengths.has(pm)) continue // one plan per length
    usedLengths.add(pm)
    const count = Math.floor(left / pm)
    if (count > 0) {
      lines.push({ planId: p.id, name: p.name, count, price: p.price * count })
      left -= count * pm
    }
  }
  if (left > 0) {
    // no plan short enough: charge the shortest one by the month
    const small = family[family.length - 1]
    const price = Math.round((small.price / planMonths(small)) * left)
    lines.push({ planId: small.id, name: `${small.name} (${left} of ${planMonths(small)} months)`, count: 1, price })
  }
  return { price: lines.reduce((t, l) => t + l.price, 0), lines, plan: planOf(s, lines[0]?.planId) || chosen }
}

/** The day a renewal starts when nobody picks a date: the day after the current end, or today if it has lapsed. */
export function defaultRenewalStart(s, m, today) {
  const activeNow = m && m.endDate && memberStatus(s, m, today) === 'active' && m.endDate >= today
  return activeNow ? addDays(m.endDate, 1) : today
}

/**
 * Quote for a renewal or a new membership.
 * Without opts.months it sells the plan as defined (its price and number of days).
 * With opts: months (1–12, calendar months), extraDays (0–7 free days) and startDate (picked on the calendar).
 */
export function quoteRenewal(s, m, planId, discountPct = 0, today, opts = {}) {
  const pct = Math.max(0, Math.min(100, Number(discountPct) || 0))
  const months = opts.months == null || opts.months === '' ? null : Math.round(Number(opts.months))
  const extraDays = Math.max(0, Math.min(MAX_EXTRA_DAYS, Math.round(Number(opts.extraDays) || 0)))
  const start = opts.startDate || defaultRenewalStart(s, m, today)

  let plan, price, lines, end
  if (months) {
    const m2 = Math.max(1, Math.min(MAX_MONTHS, months))
    ;({ plan, price, lines } = priceForMonths(s, planId, m2))
    end = addDays(addMonths(start, m2), -1 + extraDays)
  } else {
    plan = planOf(s, planId)
    price = plan?.price || 0
    lines = plan ? [{ planId: plan.id, name: plan.name, count: 1, price }] : []
    end = addDays(start, (plan?.durationDays || 30) - 1 + extraDays)
  }
  let discount = Math.round((price * pct) / 100)
  let total = price - discount
  let finalPct = pct
  const custom = opts.customPrice != null && opts.customPrice !== '' && Number.isFinite(Number(opts.customPrice))
  if (custom) {
    // manual price typed by staff replaces the discount; below list price it counts as a discount
    total = Math.max(0, Math.round(Number(opts.customPrice)))
    discount = Math.max(0, price - total)
    finalPct = price ? Math.round((discount / price) * 100) : 0
  }
  const overlap = !!(m?.endDate && start <= m.endDate) // starting before the paid period ends charges those days twice
  return { plan, price, pct: finalPct, discount, total, custom, start, end, months, extraDays, lines, days: diffDays(end, start) + 1, overlap }
}

/** Checks a chosen start date / months / extra days. Returns an error message or ''. */
export function renewalOptionsError(opts, today) {
  if (opts.months != null && opts.months !== '') {
    const n = Number(opts.months)
    if (!Number.isInteger(n) || n < 1 || n > MAX_MONTHS) return `Choose 1 to ${MAX_MONTHS} months`
  }
  if (opts.extraDays != null && opts.extraDays !== '') {
    const n = Number(opts.extraDays)
    if (!Number.isInteger(n) || n < 0 || n > MAX_EXTRA_DAYS) return `Extra days must be 0 to ${MAX_EXTRA_DAYS}`
  }
  if (opts.customPrice != null && opts.customPrice !== '') {
    const n = Number(opts.customPrice)
    if (!Number.isFinite(n) || n < 0) return 'Enter a price of 0 or more'
  }
  if (opts.startDate) {
    if (!isISODate(opts.startDate)) return 'Start date is not a valid date'
    if (opts.startDate < addDays(today, -MAX_BACKDATE_DAYS)) return `Start date can be at most ${MAX_BACKDATE_DAYS} days ago`
    if (opts.startDate > addDays(today, MAX_FUTURE_START_DAYS)) return `Start date can be at most ${MAX_FUTURE_START_DAYS} days ahead`
  }
  return ''
}

function resolveFailed(s, memberId) {
  for (const p of s.payments) if (p.memberId === memberId && p.status === 'failed') p.resolved = true
}

export function applyRenewal(s, ctx, { memberId, planId, discountPct = 0, promo = '', paid, method = 'cash', note = '', source = 'desk' }) {
  const m = memberOf(s, memberId)
  if (!m) return null
  const q = quoteRenewal(s, m, planId, discountPct, ctx.today)
  const amount = Math.max(0, Math.min(q.total, paid == null ? q.total : Number(paid) || 0))
  const wasActive = memberStatus(s, m, ctx.today) === 'active'
  const isNew = !m.endDate
  m.planId = planId
  if (!wasActive || !m.startDate) m.startDate = q.start
  m.endDate = q.end
  const due = q.total - amount
  if (due > 0) {
    m.balanceDue = (m.balanceDue || 0) + due
    m.dueSince = m.dueSince || ctx.today
  }
  if (promo) {
    const pr = s.promos.find((p) => p.code === promo)
    if (pr) pr.used += 1
  }
  resolveFailed(s, m.id)
  const pay = {
    id: uid('pay'),
    receiptNo: nextReceipt(s, ctx),
    memberId: m.id,
    planId,
    date: ctx.today,
    at: nowISO(ctx),
    amount,
    total: q.total,
    price: q.price,
    discount: q.discount,
    discountPct: q.pct,
    promo,
    method,
    kind: 'membership',
    status: 'paid',
    takenBy: source === 'online' ? 'Online payment link' : ctx.user?.name || 'System',
    period: { start: q.start, end: q.end },
    note,
  }
  s.payments.unshift(pay)
  m.lastStatus = memberStatus(s, m, ctx.today)
  if (isNew) sendMessage(s, ctx, { memberId: m.id, template: 'welcome', key: `welcome-${m.id}` })
  sendMessage(s, ctx, {
    memberId: m.id,
    template: 'paymentReceived',
    vars: { amount: money(amount, s.settings.currency), receipt: pay.receiptNo },
  })
  audit(
    s,
    ctx,
    'Membership renewed',
    `${m.name}: ${q.plan?.name} until ${fmtDate(q.end)}, paid ${money(amount)} by ${methodLabel(method)}${q.discount ? `, discount ${q.pct}%` : ''}${due > 0 ? `, ${money(due)} added to dues` : ''}`,
  )
  return pay
}

export function payDues(s, ctx, { memberId, amount, method = 'cash', source = 'desk' }) {
  const m = memberOf(s, memberId)
  if (!m || !(m.balanceDue > 0)) return null
  const amt = Math.max(0, Math.min(m.balanceDue, Number(amount) || 0))
  if (!amt) return null
  m.balanceDue -= amt
  if (m.balanceDue <= 0) {
    m.balanceDue = 0
    m.dueSince = null
  }
  resolveFailed(s, m.id)
  const pay = {
    id: uid('pay'),
    receiptNo: nextReceipt(s, ctx),
    memberId: m.id,
    planId: m.planId,
    date: ctx.today,
    at: nowISO(ctx),
    amount: amt,
    total: amt,
    price: amt,
    discount: 0,
    discountPct: 0,
    method,
    kind: 'dues',
    status: 'paid',
    takenBy: source === 'online' ? 'Online payment link' : ctx.user?.name || 'System',
  }
  s.payments.unshift(pay)
  sendMessage(s, ctx, { memberId: m.id, template: 'paymentReceived', vars: { amount: money(amt, s.settings.currency), receipt: pay.receiptNo } })
  audit(s, ctx, 'Dues collected', `${m.name}: ${money(amt)} by ${methodLabel(method)}, remaining ${money(m.balanceDue)}`)
  return pay
}

export function recordFailedPayment(s, ctx, { memberId, amount, method }) {
  const m = memberOf(s, memberId)
  if (!m) return
  const pay = {
    id: uid('pay'),
    receiptNo: null,
    memberId,
    planId: m.planId,
    date: ctx.today,
    at: nowISO(ctx),
    amount,
    total: amount,
    method,
    kind: 'membership',
    status: 'failed',
    resolved: false,
    takenBy: 'Online payment link',
  }
  s.payments.unshift(pay)
  sendMessage(s, ctx, { memberId, template: 'failedPayment', vars: { amount: money(amount, s.settings.currency) }, key: `fail-${pay.id}-0` })
  audit(s, ctx, 'Payment failed', `${m.name}: ${money(amount)} via ${methodLabel(method)}`)
}

/* ---------- members (Workflow 2) ---------- */

export function createMember(s, ctx, data) {
  s.counters.member = (s.counters.member || 1040) + 1
  const m = {
    id: uid('m'),
    code: `FG-${s.counters.member}`,
    name: data.name.trim(),
    phone: data.phone,
    email: data.email || '',
    idNumber: data.idNumber || '',
    emergencyContact: data.emergencyContact || '',
    dob: data.dob || '',
    gender: data.gender || '',
    healthNotes: data.healthNotes || '',
    consentWhatsapp: !!data.consentWhatsapp,
    consentCamera: !!data.consentCamera,
    waiverSigned: !!data.waiverSigned,
    waiverSignedAt: data.waiverSigned ? nowISO(ctx) : null,
    waiverSignature: data.signature || '',
    optOut: false,
    planId: data.planId,
    joinedAt: ctx.today,
    startDate: null,
    endDate: null,
    balanceDue: 0,
    dueSince: null,
    freezeFrom: null,
    freezeUntil: null,
    freezeHistory: [],
    referralCode: `REF${s.counters.member}`,
    referredBy: data.referredBy || '',
    lastStatus: 'new',
    source: data.source || 'desk',
  }
  s.members.unshift(m)
  audit(s, ctx, 'Member created', `${m.name} (${m.code}), ${m.phone}`)
  return m
}

export function sendWelcome(s, ctx, memberId) {
  sendMessage(s, ctx, { memberId, template: 'welcome', key: `welcome-${memberId}` })
}

/* ---------- approvals (Workflow 7) ---------- */

export function approvalWithinRules(s, type, { amount = 0, pct = 0, days = 0 }) {
  const st = s.settings
  if (type === 'discount') return pct <= st.discountLimitPct
  if (type === 'refund') return amount <= st.refundLimit
  if (type === 'freeze') return days <= st.freezeAutoDays
  if (type === 'expense') return amount <= st.expenseAutoLimit
  return false
}

export function requestApproval(s, ctx, { type, memberId = null, amount = 0, pct = 0, days = 0, reason = '', payload = {} }) {
  const within = approvalWithinRules(s, type, { amount, pct, days })
  const isOwner = ctx.user?.role === 'owner'
  const status = within ? 'auto' : isOwner ? 'approved' : 'pending'
  const a = {
    id: uid('ap'),
    type,
    memberId,
    amount,
    pct,
    days,
    reason,
    payload,
    requestedBy: ctx.user?.name || 'Member',
    createdAt: nowISO(ctx),
    status,
    decidedBy: within ? 'Automatic (within limit)' : isOwner ? ctx.user.name : null,
    decidedAt: status === 'pending' ? null : nowISO(ctx),
  }
  s.approvals.unshift(a)
  const who = memberId ? memberOf(s, memberId)?.name : ''
  audit(s, ctx, `${cap(type)} request ${status === 'pending' ? 'sent for approval' : status === 'auto' ? 'auto-approved' : 'approved by owner'}`, approvalSummary(a, who))
  if (status !== 'pending') executeApproval(s, ctx, a)
  return a
}

export function decideApproval(s, ctx, id, approve) {
  const a = s.approvals.find((x) => x.id === id)
  if (!a || a.status !== 'pending') return
  a.status = approve ? 'approved' : 'rejected'
  a.decidedBy = ctx.user?.name
  a.decidedAt = nowISO(ctx)
  const who = a.memberId ? memberOf(s, a.memberId)?.name : ''
  audit(s, ctx, `${cap(a.type)} request ${a.status}`, approvalSummary(a, who))
  if (approve) executeApproval(s, ctx, a)
}

function executeApproval(s, ctx, a) {
  if (a.type === 'discount') {
    applyRenewal(s, ctx, a.payload)
  } else if (a.type === 'refund') {
    const p = s.payments.find((x) => x.id === a.payload.paymentId)
    if (!p) return
    p.refunded = (p.refunded || 0) + a.amount
    s.payments.unshift({
      id: uid('pay'),
      receiptNo: nextReceipt(s, ctx),
      memberId: p.memberId,
      planId: p.planId,
      date: ctx.today,
      at: nowISO(ctx),
      amount: -a.amount,
      total: -a.amount,
      method: p.method,
      kind: 'refund',
      status: 'paid',
      refundOf: p.receiptNo,
      takenBy: ctx.user?.name || 'System',
      note: a.reason,
    })
  } else if (a.type === 'freeze') {
    const m = memberOf(s, a.memberId)
    if (!m) return
    const from = a.payload.from || ctx.today
    m.freezeFrom = from
    m.freezeUntil = addDays(from, a.days - 1)
    m.endDate = addDays(m.endDate, a.days)
    m.freezeHistory = [...(m.freezeHistory || []), { from, until: m.freezeUntil, days: a.days, reason: a.reason }]
    sendMessage(s, ctx, { memberId: m.id, template: 'freeze', vars: { from: fmtDate(from), until: fmtDate(m.freezeUntil), endDate: fmtDate(m.endDate) } })
  } else if (a.type === 'expense') {
    s.expenses.unshift({ id: uid('ex'), ...a.payload, amount: a.amount, by: a.requestedBy })
  }
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1)

export function approvalSummary(a, who = '') {
  if (a.type === 'discount') return `${who}: ${a.pct}% discount on ${a.payload?.planName || 'renewal'}`
  if (a.type === 'refund') return `${who}: refund ${money(a.amount)} — ${a.reason || 'no reason given'}`
  if (a.type === 'freeze') return `${who}: freeze ${a.days} days — ${a.reason || 'no reason given'}`
  if (a.type === 'expense') return `${a.payload?.category}: ${money(a.amount)} — ${a.payload?.note || ''}`
  return ''
}

/* ---------- day close (cash handover) ---------- */

export function expectedCash(s, date) {
  return s.payments.filter((p) => p.date === date && p.status === 'paid' && p.method === 'cash').reduce((t, p) => t + p.amount, 0)
}

export function closeDay(s, ctx, { counted, note = '' }) {
  const expected = expectedCash(s, ctx.today)
  const diff = Number(counted) - expected
  const rec = { id: uid('dc'), date: ctx.today, at: nowISO(ctx), expected, counted: Number(counted), diff, by: ctx.user?.name, note }
  s.dayCloses.unshift(rec)
  audit(s, ctx, diff === 0 ? 'Day closed' : 'Cash mismatch at day close', `Expected ${money(expected)}, counted ${money(counted)}${diff ? `, difference ${money(diff)}` : ''}`)
  return rec
}

/* ---------- reporting helpers ---------- */

export function paidIn(s, from, to) {
  return s.payments.filter((p) => p.status === 'paid' && p.date >= from && p.date <= to)
}

export const sum = (arr, f = (x) => x) => arr.reduce((t, x) => t + (Number(f(x)) || 0), 0)

export function dailySummary(s, date) {
  const pays = paidIn(s, date, date)
  const revenue = sum(pays, (p) => p.amount)
  const cash = sum(pays.filter((p) => p.method === 'cash'), (p) => p.amount)
  const newMembers = s.members.filter((m) => m.joinedAt === date).length
  const renewals = pays.filter((p) => p.kind === 'membership').length
  const checkins = s.checkins.filter((c) => c.result === 'allowed' && toISODate(c.at) === date).length
  const blocked = s.checkins.filter((c) => c.result === 'blocked' && toISODate(c.at) === date).length
  const pending = s.approvals.filter((a) => a.status === 'pending').length
  const duesMembers = s.members.filter((m) => m.balanceDue > 0)
  const failed = s.payments.filter((p) => p.status === 'failed' && p.date === date).length
  const cur = s.settings.currency
  const issues = []
  if (pending) issues.push(`${pending} approval(s) waiting`)
  if (duesMembers.length) issues.push(`${duesMembers.length} member(s) owe ${money(sum(duesMembers, (m) => m.balanceDue), cur)}`)
  if (failed) issues.push(`${failed} failed payment(s)`)
  if (blocked) issues.push(`${blocked} blocked entr${blocked === 1 ? 'y' : 'ies'}`)
  const text =
    `${s.settings.gymName} — summary for ${fmtDate(date)}\n` +
    `Revenue: ${money(revenue, cur)} (cash ${money(cash, cur)}, digital ${money(revenue - cash, cur)})\n` +
    `New members: ${newMembers} · Renewals: ${renewals} · Check-ins: ${checkins}\n` +
    `Issues: ${issues.length ? issues.join('; ') : 'none'}`
  return { date, revenue, cash, digital: revenue - cash, newMembers, renewals, checkins, blocked, issues, text }
}

/* ---------- the daily scheduler (section 5) ---------- */

export function runDailyJobs(s, ctx) {
  const today = ctx.today
  const st = s.settings
  const r = { date: today, statusChanges: 0, blocked: 0, reminders: 0, winback: 0, dues: 0, inactivity: 0, failedRetries: 0, other: 0 }
  const before = s.messages.length

  // 12:05 a.m. — update membership statuses, lock expired members
  for (const m of s.members) {
    const status = memberStatus(s, m, today)
    if (status === m.lastStatus) continue
    if (status === 'expired') {
      r.blocked += 1
      audit(s, ctx, 'Access blocked automatically', `${m.name}: membership expired (grace period over)`)
      sendMessage(s, ctx, { memberId: m.id, template: 'expired', key: `exp-${m.id}-${m.endDate}` })
    } else if (status === 'lost') {
      audit(s, ctx, 'Moved to lost members', `${m.name}: ${st.lostAfterDays}+ days since expiry`)
    } else if (m.lastStatus === 'frozen' && status === 'active') {
      audit(s, ctx, 'Freeze ended', `${m.name}: membership active again`)
    }
    m.lastStatus = status
    r.statusChanges += 1
  }

  // 9:00 a.m. — reminders, win-back, dues, inactivity, birthdays
  const lastVisit = lastVisitMap(s, today)
  for (const m of s.members) {
    if (!m.endDate) continue
    const status = memberStatus(s, m, today)
    const left = diffDays(m.endDate, today)
    if (status === 'active' && st.reminderDays.includes(left)) {
      if (sendMessage(s, ctx, { memberId: m.id, template: 'reminder', vars: { days: left }, key: `rem-${m.id}-${m.endDate}-${left}` })) r.reminders++
    }
    if (status === 'active' && left === 0) {
      if (sendMessage(s, ctx, { memberId: m.id, template: 'expiryDay', key: `eday-${m.id}-${m.endDate}` })) r.reminders++
    }
    const after = -left
    const wi = st.winbackDays.indexOf(after)
    if (wi >= 0 && status !== 'active' && status !== 'frozen') {
      const template = wi === st.winbackDays.length - 1 ? 'finalOffer' : wi === 0 ? 'winback1' : 'winback2'
      if (sendMessage(s, ctx, { memberId: m.id, template, vars: { offer: st.winbackOffers[wi] ?? 10 }, key: `wb-${m.id}-${m.endDate}-${after}` })) r.winback++
    }
    if (m.balanceDue > 0 && m.dueSince) {
      const d = diffDays(today, m.dueSince)
      if (d === 2 || d === 5 || (d > 0 && d % 7 === 0)) {
        if (sendMessage(s, ctx, { memberId: m.id, template: 'dues', key: `dues-${m.id}-${m.dueSince}-${d}` })) r.dues++
      }
    }
    if (status === 'active' && lastVisit[m.id]) {
      const gap = diffDays(today, lastVisit[m.id])
      if (gap === 7 || gap === 14) {
        if (sendMessage(s, ctx, { memberId: m.id, template: 'inactivity', vars: { days: gap }, key: `inact-${m.id}-${lastVisit[m.id]}-${gap}` })) r.inactivity++
      }
    }
    if (m.dob && m.dob.slice(5) === today.slice(5)) {
      if (sendMessage(s, ctx, { memberId: m.id, template: 'birthday', key: `bday-${m.id}-${today.slice(0, 4)}` })) r.other++
    }
  }

  // failed payment retries at +2 and +5 days
  for (const p of s.payments) {
    if (p.status !== 'failed' || p.resolved) continue
    const d = diffDays(today, p.date)
    if (d === 2 || d === 5) {
      if (sendMessage(s, ctx, { memberId: p.memberId, template: 'failedPayment', vars: { amount: money(p.amount, st.currency) }, key: `fail-${p.id}-${d}` })) r.failedRetries++
    }
  }

  // release messages held by quiet hours
  for (const msg of s.messages) {
    if (msg.status === 'queued') {
      msg.status = 'delivered'
      msg.note = 'Sent after quiet hours'
    }
  }

  // 9:00 p.m. (previous day) — owner summary
  const y = addDays(today, -1)
  const summary = dailySummary(s, y)
  sendMessage(s, ctx, { template: 'ownerSummary', text: summary.text, key: `owner-${y}` })

  r.messagesSent = s.messages.length - before
  s.jobRuns.unshift({ id: uid('job'), at: nowISO(ctx), ...r })
  if (s.jobRuns.length > 60) s.jobRuns.length = 60
  s.lastJobsDate = today
  audit(s, ctx, 'Daily scheduler ran', `${r.statusChanges} status changes, ${r.messagesSent} messages`)
  return r
}

/* ---------- alerts by exception (section 7) ---------- */

export function computeAlerts(s, today, now) {
  const alerts = []
  const cur = s.settings.currency
  const pending = s.approvals.filter((a) => a.status === 'pending')
  if (pending.length) alerts.push({ id: 'ap', tone: 'amber', title: `${pending.length} approval(s) waiting`, detail: 'Discounts, refunds, freezes or expenses above your limits', page: 'approvals' })

  const failed = s.payments.filter((p) => p.status === 'failed' && !p.resolved)
  if (failed.length) alerts.push({ id: 'fp', tone: 'red', title: `${failed.length} failed payment(s)`, detail: 'Retry links are sent automatically at +2 and +5 days', page: 'payments' })

  const blockedDues = s.members.filter((m) => m.balanceDue > 0 && m.dueSince && diffDays(today, m.dueSince) >= s.settings.duesBlockDays)
  if (blockedDues.length) alerts.push({ id: 'du', tone: 'red', title: `${blockedDues.length} member(s) blocked for dues`, detail: `${money(sum(blockedDues, (m) => m.balanceDue), cur)} unpaid past ${s.settings.duesBlockDays} days`, page: 'payments' })

  const sharing = s.checkins.filter((c) => c.flag === 'sharing' && toISODate(c.at) === today)
  if (sharing.length) alerts.push({ id: 'sh', tone: 'red', title: 'Possible pass sharing', detail: `${sharing.length} repeat entr${sharing.length === 1 ? 'y' : 'ies'} blocked today`, page: 'attendance' })

  const lastClose = s.dayCloses[0]
  if (lastClose && lastClose.diff !== 0 && diffDays(today, lastClose.date) <= 1) {
    alerts.push({ id: 'cm', tone: 'red', title: 'Cash mismatch at day close', detail: `${fmtDate(lastClose.date)}: difference ${money(lastClose.diff, cur)} (${lastClose.by})`, page: 'payments' })
  }

  const failedMsgs = s.messages.filter((m) => m.status === 'failed' && diffDays(today, toISODate(m.at)) <= 7)
  if (failedMsgs.length) alerts.push({ id: 'fm', tone: 'amber', title: `${failedMsgs.length} message(s) failed`, detail: 'Members with no phone or email on file', page: 'automation' })

  // sudden drop in check-ins: yesterday vs average of the 4 previous same weekdays
  const y = addDays(today, -1)
  const count = (d) => s.checkins.filter((c) => c.result === 'allowed' && toISODate(c.at) === d).length
  const base = [7, 14, 21, 28].map((k) => count(addDays(y, -k)))
  const avg = sum(base) / base.length
  if (avg >= 5 && count(y) < avg * 0.7) {
    alerts.push({ id: 'dr', tone: 'amber', title: 'Check-ins dropped', detail: `Yesterday ${count(y)} vs usual ${Math.round(avg)} (−${Math.round((1 - count(y) / avg) * 100)}%)`, page: 'attendance' })
  }
  void now
  return alerts
}
