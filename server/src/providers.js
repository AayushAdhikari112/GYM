// Outside services behind small interfaces, so real ones can replace the mocks
// without touching the business code (plan steps 4 and 5).
import { createHmac, timingSafeEqual } from 'node:crypto'
import { newToken } from './lib.js'

/**
 * Messaging: { send({ channel, to, text, template }) → { ok, ref?, error? } }.
 * The mock logs every message and keeps the last ones in memory for tests.
 * A WhatsApp Business provider (Meta Cloud API, Twilio, WATI…) plugs in here.
 */
export function createMessenger(config, log = console) {
  const sent = []
  return {
    name: 'mock',
    sent,
    async send({ channel, to, text, template }) {
      if (channel === 'whatsapp' && config.mockWhatsappFail && String(to).endsWith(config.mockWhatsappFail)) {
        return { ok: false, error: 'WhatsApp delivery failed (mock)' }
      }
      const ref = `mock-${newToken(6)}`
      sent.push({ channel, to, text, template, ref, at: new Date().toISOString() })
      if (sent.length > 500) sent.shift()
      log.info?.({ channel, to, template }, `message sent: ${text.slice(0, 80)}`)
      return { ok: true, ref }
    },
  }
}

/**
 * Payment gateway: hosted checkout + signed webhooks.
 * The mock has its own checkout page (/mock-gateway/...) and signs webhooks with HMAC-SHA256,
 * the same pattern real gateways use. eSewa / Khalti / Fonepay adapters implement this interface.
 */
export function createGateway(config) {
  const sign = (raw) => createHmac('sha256', config.webhookSecret).update(raw).digest('hex')
  return {
    name: 'mock',
    checkoutUrl: (intent) => `${config.apiUrl}/mock-gateway/checkout/${intent.id}`,
    sign,
    verify(raw, signature) {
      if (!signature || typeof raw !== 'string') return false
      const a = Buffer.from(sign(raw), 'hex')
      const b = Buffer.from(String(signature), 'hex')
      return a.length === b.length && timingSafeEqual(a, b)
    },
  }
}
