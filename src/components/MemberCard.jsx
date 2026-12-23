// The QR membership card: shown on the member's page, in the staff card window and printed.
// The QR holds only "FGC-<card code>"; the desk scans it to check the member in.
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Dumbbell } from 'lucide-react'
import { STATUS_META } from '../lib/engine'
import { fmtBS, parseDate } from '../lib/utils'

const QR_OPTS = { errorCorrectionLevel: 'M', margin: 1, color: { dark: '#202521', light: '#ffffff' } }
const fmtAD = (s) => parseDate(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })

export function useQr(text, width = 360) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let live = true
    if (!text) return undefined
    QRCode.toDataURL(text, { ...QR_OPTS, width }).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [text, width])
  return url
}

/** Credit-card sized membership card. */
export function CardFace({ gymName, name, code, card, endDate, status, planName, compact = false }) {
  const qr = useQr(card)
  const meta = STATUS_META[status] || { label: status || '—' }
  const ok = status === 'active' || status === 'grace'
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-[#202521] text-white shadow-[0_14px_40px_rgba(20,24,21,0.25)] ${compact ? 'p-4' : 'p-5'}`}>
      <div className="absolute -right-16 -top-16 w-48 h-48 rounded-full bg-[#dcff52]/10" />
      <div className="absolute -left-10 -bottom-20 w-44 h-44 rounded-full bg-[#dcff52]/5" />
      <div className="relative flex items-center gap-2">
        <span className="w-7 h-7 grid place-items-center rounded-lg bg-[#dcff52] text-[#202521] -rotate-3">
          <Dumbbell size={16} strokeWidth={2.5} />
        </span>
        <strong className="font-[Manrope] tracking-[1.5px] text-[13px] uppercase truncate">{gymName}</strong>
        <span className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold ${ok ? 'bg-[#dcff52] text-[#202521]' : 'bg-[#ed7a66] text-white'}`}>{meta.label}</span>
      </div>
      <div className="relative mt-4 flex items-end gap-4">
        <div className="min-w-0 flex-1 grid gap-2.5">
          <div>
            <span className="block text-[9.5px] uppercase tracking-[1.2px] text-[#a9b3a9]">Member</span>
            <strong className="block font-[Manrope] text-[17px] leading-tight truncate">{name}</strong>
            <span className="text-[11px] text-[#c9d2c9]">{code}</span>
          </div>
          <div>
            <span className="block text-[9.5px] uppercase tracking-[1.2px] text-[#a9b3a9]">Valid till</span>
            <strong className="block text-[13px]">{endDate ? fmtAD(endDate) : '—'}</strong>
            {endDate && fmtBS(endDate) && <span className="block text-[11px] text-[#c9d2c9]">{fmtBS(endDate)} BS</span>}
          </div>
          {planName && <span className="text-[11px] text-[#dcff52]">{planName}</span>}
        </div>
        <div className="shrink-0 rounded-xl bg-white p-1.5">
          {qr ? <img src={qr} alt={`QR code for ${name}`} className={compact ? 'w-[104px] h-[104px]' : 'w-[124px] h-[124px]'} /> : <div className={compact ? 'w-[104px] h-[104px]' : 'w-[124px] h-[124px]'} />}
        </div>
      </div>
    </div>
  )
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Draws the card as a PNG (for saving on a phone or sharing on WhatsApp). */
export async function downloadCardPng({ gymName, name, code, card, endDate, planName }) {
  const W = 1012
  const H = 638 // credit-card ratio
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  roundRect(g, 0, 0, W, H, 44)
  g.fillStyle = '#202521'
  g.fill()
  g.save()
  g.clip()
  g.fillStyle = 'rgba(220,255,82,0.10)'
  g.beginPath()
  g.arc(W - 60, 40, 220, 0, Math.PI * 2)
  g.fill()
  g.restore()

  g.fillStyle = '#dcff52'
  roundRect(g, 56, 56, 64, 64, 14)
  g.fill()
  g.fillStyle = '#202521'
  g.font = 'bold 34px Manrope, system-ui, sans-serif'
  g.fillText('F', 76, 101)
  g.fillStyle = '#ffffff'
  g.font = 'bold 34px Manrope, system-ui, sans-serif'
  g.fillText(String(gymName || '').toUpperCase(), 140, 101)

  const label = (t, y) => {
    g.fillStyle = '#a9b3a9'
    g.font = '600 22px system-ui, sans-serif'
    g.fillText(t.toUpperCase(), 56, y)
  }
  label('Member', 210)
  g.fillStyle = '#ffffff'
  g.font = 'bold 48px Manrope, system-ui, sans-serif'
  g.fillText(name.length > 22 ? `${name.slice(0, 21)}…` : name, 56, 266)
  g.fillStyle = '#c9d2c9'
  g.font = '28px system-ui, sans-serif'
  g.fillText(code, 56, 306)
  label('Valid till', 382)
  g.fillStyle = '#ffffff'
  g.font = 'bold 36px system-ui, sans-serif'
  g.fillText(endDate ? fmtAD(endDate) : '—', 56, 428)
  if (endDate && fmtBS(endDate)) {
    g.fillStyle = '#c9d2c9'
    g.font = '28px system-ui, sans-serif'
    g.fillText(`${fmtBS(endDate)} BS`, 56, 468)
  }
  if (planName) {
    g.fillStyle = '#dcff52'
    g.font = '600 28px system-ui, sans-serif'
    g.fillText(planName, 56, 560)
  }

  const qr = await QRCode.toDataURL(card, { ...QR_OPTS, width: 340 })
  const img = new Image()
  await new Promise((res, rej) => {
    img.onload = res
    img.onerror = rej
    img.src = qr
  })
  g.fillStyle = '#ffffff'
  roundRect(g, W - 56 - 372, H - 56 - 372, 372, 372, 26)
  g.fill()
  g.drawImage(img, W - 56 - 356, H - 56 - 356, 340, 340)

  const a = document.createElement('a')
  a.href = c.toDataURL('image/png')
  a.download = `${code}-membership-card.png`
  a.click()
}
