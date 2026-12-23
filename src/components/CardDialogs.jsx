// Staff windows for the QR membership card and the desk's camera scanner.
import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { Camera, Copy, Download, ExternalLink, Printer, RefreshCw, Send } from 'lucide-react'
import { useGym } from '../lib/store'
import { memberPageLink, planOf } from '../lib/engine'
import { memberRows } from '../lib/selectors'
import { Button, Modal } from './ui'
import { CardFace, downloadCardPng } from './MemberCard'

export function CardModal({ memberId, onClose }) {
  const { state, today, run, notify, isOwner } = useGym()
  const r = memberRows(state, today).find((x) => x.id === memberId)
  if (!r) return null
  const info = {
    gymName: state.settings.gymName,
    name: r.name,
    code: r.code,
    card: `FGC-${r.cardCode}`,
    endDate: r.endDate,
    status: r.status,
    planName: planOf(state, r.planId)?.name,
  }
  const link = memberPageLink(r)

  const send = async () => {
    const res = await run((api) => api.post(`/members/${r.id}/card/send`))
    if (res) notify(res.message ? 'Card and member page link queued on WhatsApp/SMS' : 'Already sent', res.message ? 'green' : 'amber')
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      notify('Member page link copied')
    } catch {
      notify(link, 'amber')
    }
  }
  const reissue = async () => {
    if (!window.confirm(`Issue a new card for ${r.name}? The old QR code and the old member page / payment link stop working straight away.`)) return
    const res = await run((api) => api.post(`/members/${r.id}/card/reissue`))
    if (res) notify('New card issued. Send it to the member.')
  }
  const print = () => window.print()


  return (
    <Modal open title={`Membership card — ${r.name}`} subtitle="The member shows this QR code at the desk to check in" onClose={onClose} width="max-w-[460px]">
      <div className="grid gap-3">
        <div className="print-area">
          <div className="max-w-[92mm] print:[print-color-adjust:exact] print:[-webkit-print-color-adjust:exact]"><CardFace {...info} /></div>
        </div>
        <div className="grid grid-cols-2 gap-2 no-print">
          <Button icon={Send} onClick={send}>
            Send to member
          </Button>
          <Button variant="secondary" icon={Copy} onClick={copy}>
            Copy page link
          </Button>
          <Button variant="secondary" icon={Download} onClick={() => downloadCardPng(info)}>
            Save image
          </Button>
          <Button variant="secondary" icon={Printer} onClick={print}>
            Print card
          </Button>
          <a href={link} target="_blank" rel="noreferrer" className="h-10 inline-flex items-center justify-center gap-2 rounded-lg text-[13px] font-semibold text-[#3d443e] hover:bg-[#f1f3f1]">
            <ExternalLink size={16} /> Open member page
          </a>
          <Button variant="ghost" icon={RefreshCw} onClick={reissue} title={isOwner ? '' : 'Logged in the audit log'}>
            Lost? New card
          </Button>
        </div>
        <p className="text-[11px] text-[#8c948c] no-print">
          The member page shows days left, visits, receipts and a freeze request. It uses the same private link as payment reminders, so keep it to the member.
        </p>
      </div>
    </Modal>
  )
}

/** Uses the device camera to read a member's QR card and checks them in. */
export function ScanModal({ onClose, onCode }) {
  const video = useRef(null)
  const canvas = useRef(null)
  const [error, setError] = useState('')
  const [paused, setPaused] = useState(false)
  const last = useRef({ text: '', at: 0 })

  useEffect(() => {
    let stream
    let raf
    let stopped = false
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot use the camera. Use a USB QR scanner in the search box instead.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      } catch (e) {
        setError(e.name === 'NotAllowedError' ? 'Camera permission was refused. Allow the camera for this site and try again.' : 'No camera found on this device.')
        return
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop())
      video.current.srcObject = stream
      await video.current.play().catch(() => {})
      const tick = () => {
        if (stopped) return
        const v = video.current
        const c = canvas.current
        if (v && c && v.readyState >= 2) {
          const w = 480
          const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360
          c.width = w
          c.height = h
          const g = c.getContext('2d', { willReadFrequently: true })
          g.drawImage(v, 0, 0, w, h)
          const hit = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
          const now = Date.now()
          // the same card is ignored for 4 seconds so one scan is one check-in
          if (hit?.data && (hit.data !== last.current.text || now - last.current.at > 4000)) {
            last.current = { text: hit.data, at: now }
            setPaused(true)
            Promise.resolve(onCode(hit.data)).finally(() => setTimeout(() => setPaused(false), 1500))
          }
        }
        raf = requestAnimationFrame(tick)
      }
      tick()
    }
    start()
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  return (
    <Modal open title="Scan membership card" subtitle="Hold the member's QR code in front of the camera" onClose={onClose} width="max-w-[520px]">
      {error ? (
        <div className="rounded-lg border border-[#f4cbc2] bg-[#fff0ed] p-4 text-[13px] text-[#9c3a28] flex gap-2">
          <Camera size={18} className="shrink-0" /> {error}
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-xl bg-black aspect-[4/3]">
          <video ref={video} className="w-full h-full object-cover" muted playsInline />
          <div className={`absolute inset-[18%] rounded-2xl border-4 transition-colors ${paused ? 'border-[#dcff52]' : 'border-white/70'}`} />
          <span className="absolute bottom-2 left-0 right-0 text-center text-[11px] text-white/80">{paused ? 'Card read' : 'Looking for a QR code…'}</span>
        </div>
      )}
      <canvas ref={canvas} className="hidden" />
      <p className="mt-3 text-[11px] text-[#8c948c]">A USB or Bluetooth QR scanner also works: scan into the search box on the Front desk page.</p>
    </Modal>
  )
}
