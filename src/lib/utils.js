import NepaliDate from 'nepali-date-converter'

export const DAY = 86400000

const pad = (n) => String(n).padStart(2, '0')

export function toISODate(d) {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}

export function parseDate(s) {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s, n) {
  const d = parseDate(s)
  d.setDate(d.getDate() + n)
  return toISODate(d)
}

/** Same day n months later; clamps to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(s, n) {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number)
  const first = new Date(y, m - 1 + n, 1)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return toISODate(new Date(first.getFullYear(), first.getMonth(), Math.min(d, last)))
}

export const isISODate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && toISODate(parseDate(s)) === s

/** a - b in whole days */
export function diffDays(a, b) {
  return Math.round((parseDate(a) - parseDate(b)) / DAY)
}

/* ---------- Nepali calendar (Bikram Sambat) ---------- */

export const BS_MONTHS = ['Baisakh', 'Jestha', 'Asar', 'Shrawan', 'Bhadra', 'Asoj', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra']

/** AD 'YYYY-MM-DD' → { year, month (0–11), date } in BS, or null outside the supported range (BS 2000–2090). */
export function adToBS(s) {
  if (!s) return null
  try {
    const { year, month, date } = new NepaliDate(parseDate(s)).getBS()
    return { year, month, date }
  } catch {
    return null
  }
}

/** BS year, month (0–11), day → AD 'YYYY-MM-DD', or null if out of range. */
export function bsToAD(year, month, date) {
  try {
    const y = year + Math.floor(month / 12)
    const m = ((month % 12) + 12) % 12
    return toISODate(new NepaliDate(y, m, date).toJsDate())
  } catch {
    return null
  }
}

export function bsMonthDays(year, month) {
  const first = bsToAD(year, month, 1)
  const next = bsToAD(year, month + 1, 1)
  return first && next ? diffDays(next, first) : 30
}

export const fmtBS = (s, withYear = true) => {
  const b = adToBS(s)
  if (!b) return ''
  return `${String(b.date).padStart(2, '0')} ${BS_MONTHS[b.month]}${withYear ? ` ${b.year}` : ''}`
}

/** How dates are shown: 'both' (default), 'ad' or 'bs'. Set from the gym's settings. */
let dateMode = 'both'
export const setDateMode = (m) => {
  dateMode = ['ad', 'bs', 'both'].includes(m) ? m : 'both'
}
export const getDateMode = () => dateMode

const fmtAD = (s, withYear) =>
  parseDate(s).toLocaleDateString('en-GB', withYear ? { day: '2-digit', month: 'short', year: 'numeric' } : { day: '2-digit', month: 'short' })

function fmtBoth(s, withYear) {
  const ad = fmtAD(s, withYear)
  const bs = fmtBS(s, withYear)
  if (dateMode === 'ad' || !bs) return ad
  if (dateMode === 'bs') return `${bs} BS`
  return `${ad} (${bs})`
}

export function fmtDate(s) {
  if (!s) return '—'
  return fmtBoth(s, true)
}

export function fmtDayMonth(s) {
  if (!s) return '—'
  return fmtBoth(s, false)
}

export function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

export function fmtDateTime(iso) {
  const d = new Date(iso)
  return `${fmtDayMonth(toISODate(d))}, ${fmtTime(iso)}`
}

export function fmtHour(h) {
  const hh = ((h + 11) % 12) + 1
  return `${hh}${h < 12 ? 'am' : 'pm'}`
}

export function money(n, cur = 'Rs') {
  const v = Math.round(Number(n) || 0)
  return `${v < 0 ? '-' : ''}${cur} ${Math.abs(v).toLocaleString('en-IN')}`
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`
}

export function initials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
}

const AVATARS = [
  'bg-[#f3d9d0] text-[#9c624f]',
  'bg-[#d9e6ec] text-[#587684]',
  'bg-[#eee2ba] text-[#856e35]',
  'bg-[#dce8d8] text-[#5e7858]',
  'bg-[#e6def2] text-[#6d5d8c]',
]

export function avatarColor(seed = '') {
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return AVATARS[h % AVATARS.length]
}

/** small deterministic PRNG so seed data is stable */
export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function toCSV(rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = columns.map((c) => esc(c.label)).join(',')
  const body = rows.map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(','))
  return [head, ...body].join('\n')
}

export function downloadFile(name, content, type = 'text/csv') {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function parseCSV(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  const clean = rows.filter((r) => r.some((c) => c.trim()))
  if (!clean.length) return []
  const head = clean[0].map((h) => h.trim().toLowerCase())
  return clean.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])))
}

/** normalise a phone to +977 international format when no country code is given */
export function normalisePhone(p = '') {
  const digits = p.replace(/[^\d+]/g, '')
  if (!digits) return ''
  if (digits.startsWith('+')) return digits
  if (digits.startsWith('977')) return `+${digits}`
  return `+977${digits.replace(/^0+/, '')}`
}

export function monthKey(s) {
  return String(s).slice(0, 7)
}

export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })
}
