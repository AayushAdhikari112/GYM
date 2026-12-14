import Fastify from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import { HttpError } from './lib.js'
import { buildCtx } from './services/core.js'
import { createGateway, createMessenger } from './providers.js'
import staffRoutes from './routes/staff.js'
import publicRoutes from './routes/public.js'

/**
 * Builds the HTTP app. `db` comes from connect(); providers can be swapped in tests.
 */
export async function buildApp({ db, config, messenger, gateway, logger = false }) {
  const app = Fastify({ logger, trustProxy: true, bodyLimit: 5 * 1024 * 1024 })
  messenger = messenger || createMessenger(config, app.log)
  gateway = gateway || createGateway(config)
  app.decorate('db', db)
  app.decorate('config', config)
  app.decorate('messenger', messenger)
  app.decorate('gateway', gateway)

  // keep the raw body: payment webhooks are verified against the exact bytes received
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    req.rawBody = body
    if (!body) return done(null, {})
    try {
      done(null, JSON.parse(body))
    } catch (e) {
      e.statusCode = 400
      done(e)
    }
  })
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body)))
  })

  await app.register(cors, { origin: config.corsOrigin.split(',').map((s) => s.trim()), credentials: false })
  await app.register(jwt, { secret: config.jwtSecret, sign: { expiresIn: config.tokenTtl } })

  /** Runs fn(ctx) for the signed-in user; in a transaction unless readOnly. */
  app.decorate('withCtx', async (req, fn, { readOnly = false } = {}) => {
    const user = { id: req.user.sub, name: req.user.name, role: req.user.role }
    if (readOnly) return fn(await buildCtx(db.query, config, req.user.gymId, user))
    return db.tx(async (q) => fn(await buildCtx(q, config, req.user.gymId, user)))
  })

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError || (err.statusCode && err.statusCode < 500)) {
      return reply.status(err.statusCode || 400).send({ error: err.message })
    }
    req.log.error(err)
    return reply.status(500).send({ error: 'Something went wrong. The error was logged.' })
  })

  app.get('/api/health', async () => ({ ok: true, db: db.kind, time: new Date().toISOString() }))
  await app.register(publicRoutes)
  await app.register(staffRoutes, { prefix: '/api' })
  return app
}
