import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb)
const DAY = 86400000

export const newId = (prefix) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`
export const newToken = (bytes = 18) => randomBytes(bytes).toString('base64url')

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, 64)
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`
}

export async function verifyPassword(password, stored) {
  const [algo, saltHex, keyHex] = String(stored).split('$')
  if (algo !== 'scrypt' || !saltHex || !keyHex) return false
  const key = await scrypt(password, Buffer.from(saltHex, 'hex'), 64)
  const expected = Buffer.from(keyHex, 'hex')
  return expected.length === key.length && timingSafeEqual(expected, key)
}

/** The gym's wall-clock time (date, hour) in its own time zone, optionally shifted for testing. */
export function wallClock(timeZone, offsetDays = 0) {
  const now = new Date(Date.now() + (offsetDays || 0) * DAY)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { now, today: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) }
}

/** snake_case row → camelCase object; timestamps → ISO strings */
export function camel(row) {
  if (!row) return row
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    out[k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = v instanceof Date ? v.toISOString() : v
  }
  return out
}

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message)
    this.statusCode = status
    Object.assign(this, extra)
  }
}
export const notFound = (what = 'Not found') => new HttpError(404, what)
export const badRequest = (msg) => new HttpError(400, msg)
export const forbidden = (msg = 'You do not have permission for this') => new HttpError(403, msg)
export const conflict = (msg) => new HttpError(409, msg)
