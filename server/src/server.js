// Entry point: connect → migrate → seed (first run) → start scheduler → listen.
import { loadConfig } from './config.js'
import { connect, migrate } from './db.js'
import { buildApp } from './app.js'
import { seed } from './seed.js'
import { startScheduler } from './services/scheduler.js'

const config = loadConfig()
const db = await connect({ url: config.databaseUrl, dataDir: config.pgliteDir })
const applied = await migrate(db)
const app = await buildApp({ db, config, logger: { level: process.env.LOG_LEVEL || 'info' } })
app.log.info({ db: db.kind, migrations: applied }, 'database ready')

if (config.seedDemo || config.seedPassword) {
  const res = await seed(db, { password: config.seedPassword, demo: config.seedDemo })
  if (!res.skipped) app.log.info(res, 'created gym, staff accounts and demo data')
}

const stop = config.schedulerEnabled ? startScheduler(db, config, app.messenger, app.log) : () => {}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    stop()
    await app.close()
    await db.close()
    process.exit(0)
  })
}

await app.listen({ port: config.port, host: config.host })
