/* eslint-disable react-refresh/only-export-components */
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { STATUS_META } from '../lib/engine'
import { avatarColor, initials } from '../lib/utils'

const TONES = {
  green: 'bg-[#edf6ed] text-[#4f7d51]',
  amber: 'bg-[#fff3e5] text-[#a8702f]',
  red: 'bg-[#fdecea] text-[#b2432f]',
  blue: 'bg-[#eaf1f7] text-[#4d7491]',
  gray: 'bg-[#eff1ef] text-[#69716a]',
  lime: 'bg-[#202521] text-[#dcff52]',
  violet: 'bg-[#f1eff8] text-[#6d5d8c]',
}
const DOTS = { green: 'bg-[#70a174]', amber: 'bg-[#d69a5d]', red: 'bg-[#d4654f]', blue: 'bg-[#6e95b2]', gray: 'bg-[#9aa29a]', lime: 'bg-[#dcff52]', violet: 'bg-[#8d7bb5]' }

export function Badge({ tone = 'gray', dot = true, children, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${TONES[tone]} ${className}`}>
      {dot && <i className={`w-1.5 h-1.5 rounded-full ${DOTS[tone]}`} />}
      {children}
    </span>
  )
}

export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || { label: status, tone: 'gray' }
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

const BTN = {
  primary: 'bg-[#252d27] text-white hover:bg-[#354138] border border-[#252d27]',
  accent: 'bg-[#dcff52] text-[#202521] hover:bg-[#cff03f] border border-[#c9e83c]',
  secondary: 'bg-white text-[#3f4740] border border-[#dde3de] hover:bg-[#f4f6f7]',
  ghost: 'bg-transparent text-[#4f584f] border border-transparent hover:bg-[#eef1ee]',
  danger: 'bg-[#fdecea] text-[#b2432f] border border-[#f4cbc2] hover:bg-[#fbdcd6]',
  success: 'bg-[#edf6ed] text-[#3f6d41] border border-[#c9dec9] hover:bg-[#dff0df]',
}

export function Button({ variant = 'primary', size = 'md', icon: Icon, children, className = '', ...props }) {
  const sz = size === 'sm' ? 'h-8 px-2.5 text-xs gap-1.5' : size === 'lg' ? 'h-12 px-5 text-sm gap-2' : 'h-10 px-3.5 text-[13px] gap-2'
  return (
    <button
      className={`inline-flex items-center justify-center rounded-lg font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${sz} ${BTN[variant]} ${className}`}
      {...props}
    >
      {Icon && <Icon size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  )
}

export function Card({ title, subtitle, action, children, className = '', bodyClass = '' }) {
  return (
    <section className={`border border-[#e4e8e4] rounded-xl bg-white min-w-0 ${className}`}>
      {(title || action) && (
        <div className="min-h-[58px] flex flex-wrap items-center justify-between gap-2 px-[18px] py-3 border-b border-[#edf0ed]">
          <div className="min-w-0">
            <h2 className="text-[#303631] text-sm font-semibold">{title}</h2>
            {subtitle && <p className="text-[#9aa29a] text-[11px]">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  )
}

const ICON_TONES = {
  orange: 'bg-[#fff0e9] text-[#d8734f]',
  green: 'bg-[#edf7ec] text-[#5d9462]',
  blue: 'bg-[#edf3f8] text-[#66889e]',
  violet: 'bg-[#f1eff8] text-[#7a7199]',
  red: 'bg-[#fdecea] text-[#c0533d]',
  amber: 'bg-[#fff5e3] text-[#b7812f]',
}

export function Stat({ label, value, hint, icon: Icon, tone = 'green', onClick }) {
  const Tag = onClick ? 'button' : 'article'
  return (
    <Tag
      onClick={onClick}
      className={`min-h-[112px] p-4 border border-[#e4e8e4] rounded-xl bg-white text-left ${onClick ? 'hover:border-[#c9d1c9] transition-colors' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 text-[#707870] text-xs">
        <span>{label}</span>
        {Icon && (
          <div className={`w-[32px] h-[32px] shrink-0 grid place-items-center rounded-lg ${ICON_TONES[tone]}`}>
            <Icon size={17} />
          </div>
        )}
      </div>
      <strong className="block mt-2 text-[#252b26] font-[Manrope] text-[22px] font-bold leading-tight">{value}</strong>
      {hint && <p className="mt-1.5 text-[#9aa19a] text-[11px]">{hint}</p>}
    </Tag>
  )
}

export function Modal({ open, title, subtitle, onClose, children, width = 'max-w-[480px]' }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-60 grid place-items-center p-3 sm:p-4 bg-[#141815]/45 backdrop-blur-xs" role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`w-full ${width} max-h-[92vh] overflow-y-auto p-5 sm:p-6 border border-[#e4e8e4] rounded-xl bg-white shadow-[0_20px_44px_rgba(20,24,21,0.18)]`}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="font-[Manrope] text-lg font-bold text-[#202520]">{title}</h2>
            {subtitle && <p className="text-xs text-[#7d867d] mt-0.5">{subtitle}</p>}
          </div>
          <button className="w-8 h-8 shrink-0 grid place-items-center rounded-lg text-[#697169] hover:bg-[#f1f3f1]" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export const inputCls =
  'w-full h-10 px-3 border border-[#dde3de] rounded-lg bg-[#fafbfa] text-[13px] text-[#202520] outline-none focus:border-[#202521] focus:bg-white disabled:opacity-60'

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`grid gap-1.5 content-start ${className}`}>
      <span className="text-xs font-semibold text-[#3d443e]">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-[#8c948c]">{hint}</span>}
    </label>
  )
}

export function Check({ checked, onChange, children }) {
  return (
    <label className="flex items-start gap-2 text-[12.5px] text-[#454d46] cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-[#202521]" />
      <span>{children}</span>
    </label>
  )
}

export function Avatar({ name, size = 36 }) {
  return (
    <div className={`grid place-items-center rounded-full font-bold shrink-0 ${avatarColor(name)}`} style={{ width: size, height: size, fontSize: size * 0.32 }}>
      {initials(name)}
    </div>
  )
}

export function Empty({ children }) {
  return <div className="p-8 text-center text-[#969d96] text-xs">{children}</div>
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tabs.map((t) => {
        const id = typeof t === 'string' ? t : t.id
        const label = typeof t === 'string' ? t : t.label
        return (
          <button
            key={id}
            onClick={() => onChange(id)}
            className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors ${
              value === id ? 'bg-[#202521] text-[#dcff52]' : 'bg-[#f1f3f1] text-[#5d665d] hover:bg-[#e6ebe6]'
            }`}
          >
            {label}
            {t.count != null && <span className="ml-1.5 opacity-70">{t.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function PageHeader({ eyebrow, title, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        {eyebrow && <p className="mb-1 text-[#979f98] text-[10px] font-bold uppercase tracking-[1.1px]">{eyebrow}</p>}
        <h1 className="text-[#202520] font-[Manrope] text-2xl sm:text-[26px] font-bold leading-tight">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

export const th = 'h-9 px-4 text-[10.5px] font-semibold text-[#9da49d] text-left uppercase tracking-[0.4px] whitespace-nowrap'
export const td = 'h-[52px] px-4 text-xs text-[#5f675f] border-t border-[#f0f2f0]'

export function Progress({ value, max, tone = '#a8bc74' }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="h-2 rounded-full bg-[#eef1ee] overflow-hidden">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: tone }} />
    </div>
  )
}
