// Date picking with both calendars: AD (Gregorian) and BS (Bikram Sambat, Nepali).
// Values are always AD 'YYYY-MM-DD' strings; BS is only how a date is shown and picked.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { BS_MONTHS, addDays, addMonths, adToBS, bsMonthDays, bsToAD, fmtBS, getDateMode, isISODate, parseDate, toISODate } from '../lib/utils'
import { inputCls } from './ui'

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const AD_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// BS conversion covers BS 2000–2090, i.e. AD 1943–2033
const AD_YEARS = [1944, 2033]
const BS_YEARS = [2000, 2089]
const pad = (n) => String(n).padStart(2, '0')
const fmtAD = (s) => parseDate(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })

/** Month position of a date in the chosen calendar. */
function viewOf(mode, iso) {
  if (mode === 'bs') {
    const b = adToBS(iso)
    if (b) return { y: b.year, m: b.month }
  }
  const d = parseDate(iso)
  return { y: d.getFullYear(), m: d.getMonth() }
}

/** Days of a month view as AD dates, with blanks before the 1st (weeks start on Sunday, as in Nepal). */
function monthCells(mode, { y, m }) {
  const first = mode === 'bs' ? bsToAD(y, m, 1) : `${y}-${pad(m + 1)}-01`
  if (!first) return []
  const count = mode === 'bs' ? bsMonthDays(y, m) : new Date(y, m + 1, 0).getDate()
  const offset = parseDate(first).getDay()
  return [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => addDays(first, i))]
}

function shift(mode, { y, m }, n) {
  if (mode === 'bs') {
    const t = y * 12 + m + n
    return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 }
  }
  const d = parseDate(addMonths(`${y}-${pad(m + 1)}-01`, n))
  return { y: d.getFullYear(), m: d.getMonth() }
}

/** Reads a typed date in the given calendar: 2026-12-23 (AD) or 2083-09-08 (BS). */
function parseTyped(mode, text) {
  const t = text.trim().replace(/[/.]/g, '-')
  if (mode === 'ad') return isISODate(t) ? t : null
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])]
  if (mo < 0 || mo > 11 || d < 1 || d > bsMonthDays(y, mo)) return null
  return bsToAD(y, mo, d)
}

/**
 * Month calendar with an AD/BS switch. Each day shows its date in both calendars.
 * Optional: a highlighted range (start–end), a marked day, limits and typed entry.
 */
export function DualCalendar({ value, start, end, marker, markerLabel, today, min, max, onPick, typing = false }) {
  const [mode, setMode] = useState(() => (getDateMode() === 'bs' ? 'bs' : 'ad'))
  const anchor = value || start || today || toISODate(new Date())
  const [view, setView] = useState(() => viewOf(mode, anchor))
  const [typed, setTyped] = useState('')
  const [typedError, setTypedError] = useState('')
  const cells = monthCells(mode, view)

  const switchMode = (next) => {
    if (next === mode) return
    // keep looking at the same days: use the middle of the month on screen
    const shown = cells.filter(Boolean)
    const chosen = value || start
    const mid = chosen && shown.includes(chosen) ? chosen : shown[14] || anchor
    setMode(next)
    setView(viewOf(next, mid))
    setTyped('')
    setTypedError('')
  }
  const pick = (iso) => {
    onPick(iso)
    setView(viewOf(mode, iso))
  }
  const submitTyped = () => {
    const iso = parseTyped(mode, typed)
    if (!iso) return setTypedError(mode === 'bs' ? 'Use BS year-month-day, e.g. 2083-09-08' : 'Use year-month-day, e.g. 2026-12-23')
    if ((min && iso < min) || (max && iso > max)) return setTypedError('That date is outside the allowed range')
    setTypedError('')
    setTyped('')
    pick(iso)
  }

  const days = cells.filter(Boolean)
  const other =
    days.length &&
    (mode === 'bs'
      ? `${parseDate(days[0]).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })} – ${parseDate(days[days.length - 1]).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`
      : (() => {
          const a = adToBS(days[0])
          const b = adToBS(days[days.length - 1])
          return a && b ? `${BS_MONTHS[a.month]}${a.year !== b.year ? ` ${a.year}` : ''} – ${BS_MONTHS[b.month]} ${b.year} BS` : ''
        })())
  const years = mode === 'bs' ? BS_YEARS : AD_YEARS
  const months = mode === 'bs' ? BS_MONTHS : AD_MONTHS
  const selCls = 'h-7 rounded-md border border-[#e1e6e1] bg-white px-1 text-[12px] font-semibold text-[#202520] cursor-pointer'

  return (
    <div className="rounded-lg border border-[#e4e8e4] bg-white p-3 select-none">
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="inline-flex rounded-md border border-[#dde3de] p-0.5 text-[11px] font-bold" role="tablist" aria-label="Calendar">
          {['ad', 'bs'].map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={mode === k}
              onClick={() => switchMode(k)}
              className={`px-2.5 h-6 rounded ${mode === k ? 'bg-[#202521] text-[#dcff52]' : 'text-[#5d655d] hover:bg-[#f1f3f1]'}`}
            >
              {k.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="text-[10.5px] text-[#8c948c] truncate">{other}</span>
      </div>

      <div className="flex items-center justify-between mb-2 gap-1">
        <button type="button" className="w-7 h-7 grid place-items-center rounded-md hover:bg-[#f1f3f1]" onClick={() => setView((v) => shift(mode, v, -1))} aria-label="Previous month">
          <ChevronLeft size={16} />
        </button>
        <div className="flex gap-1">
          <select className={selCls} value={view.m} onChange={(e) => setView((v) => ({ ...v, m: Number(e.target.value) }))} aria-label="Month">
            {months.map((n, i) => (
              <option key={n} value={i}>
                {n}
              </option>
            ))}
          </select>
          <select className={selCls} value={view.y} onChange={(e) => setView((v) => ({ ...v, y: Number(e.target.value) }))} aria-label="Year">
            {Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[1] - i).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className="w-7 h-7 grid place-items-center rounded-md hover:bg-[#f1f3f1]" onClick={() => setView((v) => shift(mode, v, 1))} aria-label="Next month">
          <ChevronRight size={16} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0.5 text-center text-[10.5px] text-[#8c948c] mb-1">
        {WEEKDAYS.map((d) => (
          <span key={d} className={d === 'Sa' ? 'text-[#c46a5a]' : ''}>
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((iso, i) => {
          if (!iso) return <span key={`b${i}`} />
          const disabled = (min && iso < min) || (max && iso > max)
          const inRange = start && end && iso >= start && iso <= end
          const edge = iso === value || (start && iso === start) || (end && iso === end)
          const b = adToBS(iso)
          const main = mode === 'bs' ? b?.date : Number(iso.slice(8))
          const sub = mode === 'bs' ? Number(iso.slice(8)) : b?.date
          return (
            <button
              key={iso}
              type="button"
              disabled={disabled}
              onClick={() => pick(iso)}
              title={`${fmtAD(iso)} · ${fmtBS(iso)} BS${iso === marker && markerLabel ? ` · ${markerLabel}` : ''}${iso === today ? ' · Today' : ''}`}
              className={`relative h-9 rounded-md leading-none transition-colors disabled:opacity-30 disabled:cursor-not-allowed flex flex-col items-center justify-center gap-0.5 ${
                edge ? 'bg-[#202521] text-[#dcff52] font-bold' : inRange ? 'bg-[#eef7c9] text-[#2b331f]' : 'text-[#3d443e] hover:bg-[#f1f3f1]'
              } ${iso === today && !edge ? 'ring-1 ring-[#202521]' : ''}`}
            >
              <span className="text-[12.5px]">{main}</span>
              <span className={`text-[8.5px] ${edge ? 'text-[#dcff52]/70' : 'text-[#9aa29a]'}`}>{sub}</span>
              {iso === marker && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#ed7a66]" />}
            </button>
          )
        })}
      </div>

      {typing && (
        <div className="mt-2.5 grid gap-1">
          <div className="flex gap-1.5">
            <input
              className="h-8 flex-1 min-w-0 rounded-md border border-[#dde3de] px-2 text-[12px] outline-none focus:border-[#202521]"
              placeholder={mode === 'bs' ? 'Type BS date: 2083-09-08' : 'Type date: 2026-12-23'}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  submitTyped()
                }
              }}
            />
            <button type="button" className="h-8 px-2.5 rounded-md bg-[#202521] text-[#dcff52] text-[11.5px] font-semibold" onClick={submitTyped}>
              Go
            </button>
          </div>
          {typedError && <span className="text-[10.5px] text-[#b2432f]">{typedError}</span>}
        </div>
      )}

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[#7d867d]">
        <span>Big number: {mode.toUpperCase()} · small: {mode === 'bs' ? 'AD' : 'BS'}</span>
        {marker && (
          <span className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#ed7a66]" /> {markerLabel || 'Marked day'}
          </span>
        )}
      </div>
    </div>
  )
}

/** Replaces <input type="date">: shows the date in AD and BS and opens the dual calendar. */
export function DateInput({ value, onChange, min, max, placeholder = 'Pick a date', className = '', required = false, today, id }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const pop = useRef(null)

  const place = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const w = 300
    const h = 410
    const below = window.innerHeight - r.bottom
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)),
      top: below >= h || r.top < h ? Math.min(r.bottom + 4, window.innerHeight - h - 8) : r.top - h - 4,
      width: w,
    })
  }
  useLayoutEffect(() => {
    if (open) place()
  }, [open])
  useEffect(() => {
    if (!open) return
    const away = (e) => {
      if (!pop.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false)
    }
    const esc = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc, true)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc, true)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  const bs = value ? fmtBS(value) : ''
  return (
    <div className={`relative ${className}`}>
      <button
        id={id}
        ref={btn}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`${inputCls} flex items-center gap-2 text-left w-full`}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <CalendarDays size={15} className="shrink-0 text-[#7d867d]" />
        {value ? (
          <span className="truncate">
            <span className="text-[#202520]">{fmtAD(value)}</span>
            {bs && <span className="text-[#7d867d]"> · {bs} BS</span>}
          </span>
        ) : (
          <span className="text-[#9aa29a]">{placeholder}</span>
        )}
      </button>
      {value && !required && (
        <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 grid place-items-center rounded hover:bg-[#eef1ee] text-[#7d867d]" onClick={() => onChange('')} aria-label="Clear date">
          <X size={13} />
        </button>
      )}
      {open && pos && (
        <div ref={pop} role="dialog" aria-label="Choose a date" className="fixed z-[80] shadow-xl rounded-lg" style={{ left: pos.left, top: pos.top, width: pos.width }}>
          <DualCalendar
            value={value}
            today={today}
            min={min}
            max={max}
            typing
            onPick={(iso) => {
              onChange(iso)
              setOpen(false)
            }}
          />
        </div>
      )}
    </div>
  )
}
