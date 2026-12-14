import { randomBytes } from 'node:crypto'

const bool = (v, d) => (v == null || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()))

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production'
  const missing = []
  const secret = (name) => {
    if (env[name]) return env[name]
    if (production) missing.push(name)
    return `dev-${name.toLowerCase()}-${randomBytes(12).toString('hex')}`
  }
  const config = {
    production,
    port: Number(env.PORT || 4000),
    host: env.HOST || '127.0.0.1',
    databaseUrl: env.DATABASE_URL || '',
    pgliteDir: env.PGLITE_DIR || './data/pglite',
    jwtSecret: secret('JWT_SECRET'),
    webhookSecret: secret('WEBHOOK_SECRET'),
    doorDeviceKey: secret('DOOR_DEVICE_KEY'),
    publicUrl: (env.PUBLIC_URL || 'http://localhost:5173').replace(/\/$/, ''),
    apiUrl: (env.API_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
    corsOrigin: env.CORS_ORIGIN || 'http://localhost:5173',
    allowClockSim: bool(env.ALLOW_CLOCK_SIM, !production),
    seedDemo: bool(env.SEED_DEMO, !production),
    seedPassword: env.SEED_PASSWORD || '',
    schedulerEnabled: bool(env.SCHEDULER, true),
    backupDir: env.BACKUP_DIR || './backups',
    mockWhatsappFail: env.MOCK_WHATSAPP_FAIL_SUFFIX || '',
    tokenTtl: env.TOKEN_TTL || '10h',
  }
  if (missing.length) throw new Error(`Missing required settings in production: ${missing.join(', ')}`)
  return config
}
