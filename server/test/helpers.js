import { loadConfig } from '../src/config.js'
import { connect, migrate } from '../src/db.js'
import { buildApp } from '../src/app.js'
import { seed } from '../src/seed.js'

export const PASSWORD = 'test-password-123'

/** Fresh in-memory database with demo data and a running app (no network). */
export async function makeApp(env = {}) {
  const config = loadConfig({ NODE_ENV: 'test', ALLOW_CLOCK_SIM: 'true', BACKUP_DIR: './data/test-backups', ...env })
  const db = await connect({ url: '', dataDir: 'memory' })
  await migrate(db)
  await seed(db, { password: PASSWORD, demo: true })
  // make every plan open all day so tests do not depend on the time they run
  await db.query('update plans set access_start = 0, access_end = 24')
  const app = await buildApp({ db, config })
  await app.ready()
  const close = async () => {
    await app.close()
    await db.close()
  }
  return { app, db, config, close }
}

export async function login(app, who = 'owner') {
  const email = who === 'owner' ? 'admin' : `${who}@forgegym.np`
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: PASSWORD } })
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`)
  const { token } = res.json()
  return (method, url, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } })
}
