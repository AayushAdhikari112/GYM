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

/** a - b in whole days */
export function diffDays(a, b) {
  return Math.round((parseDate(a) - parseDate(b)) / DAY)
}

export function fmtDate(s) {
  if (!s) return '—'
  return parseDate(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function fmtDayMonth(s) {
  if (!s) return '—'
  return parseDate(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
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
