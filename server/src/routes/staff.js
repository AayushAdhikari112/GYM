// Staff API (owner and front desk). Everything here needs a signed-in user.
import { DEFAULT_SETTINGS, quoteRenewal, renewalOptionsError } from '../../../src/lib/engine.js'
import { addDays, toCSV } from '../../../src/lib/utils.js'
import { badRequest, camel, forbidden, hashPassword, newId, newToken, notFound, verifyPassword } from '../lib.js'
import { audit, buildCtx, enqueueMessage, mergeSettings } from '../services/core.js'
import { closeDay, expectedCash, payDues, renew, validMethod } from '../services/billing.js'
import { decideApproval, requestApproval } from '../services/approvals.js'
import { checkIn } from '../services/access.js'
import { createMember, deleteMember, getMember, importMembers, listMembers, updateMember } from '../services/members.js'
import { dailySummary, dashboard, revenueReport } from '../services/reports.js'
import { JOBS, deliverOutbox, runJob } from '../services/scheduler.js'
import { snapshot } from '../services/snapshot.js'
import { resetDemo } from '../seed.js'

const LOCK_AFTER = 5
const LOCK_MINUTES = 15

export default async function staffRoutes(app) {
  const { db, config } = app

  /* ---------- auth ---------- */

  app.post('/auth/login', async (req, reply) => {
    const email = String(req.body?.email || '').trim().toLowerCase()
    const password = String(req.body?.password || '')
    const [s] = await db.query('select * from staff where lower(email) = $1 and active', [email])
    if (!s) return reply.status(401).send({ error: 'Wrong email or password' })
    return db.tx(async (q) => {
      const ctx = await buildCtx(q, config, s.gym_id, { id: s.id, name: s.name, role: s.role })
      if (s.locked_until && new Date(s.locked_until) > new Date()) {
        return reply.status(423).send({ error: `Account locked after repeated failed logins. Try again after ${LOCK_MINUTES} minutes or ask the owner.` })
      }
      if (!(await verifyPassword(password, s.password_hash))) {
        const fails = s.failed_logins + 1
        if (fails >= LOCK_AFTER) {
          await q(`update staff set failed_logins = 0, locked_until = now() + interval '${LOCK_MINUTES} minutes' where id = $1`, [s.id])
          await audit(ctx, 'Account locked', `${s.name}: ${LOCK_AFTER} failed logins from ${req.ip}`)
        } else {
          await q('update staff set failed_logins = $1 where id = $2', [fails, s.id])
          await audit(ctx, 'Login failed', `${s.name} from ${req.ip}`)
        }
        return reply.status(401).send({ error: 'Wrong email or password' })
      }
      await q('update staff set failed_logins = 0, locked_until = null, last_login_at = now() where id = $1', [s.id])
      await audit(ctx, 'Signed in', `${s.name} from ${req.ip}`)
      const token = app.jwt.sign({ sub: s.id, gymId: s.gym_id, name: s.name, role: s.role })
      return { token, user: { id: s.id, name: s.name, email: s.email, role: s.role } }
    })
  })

  // everything below requires a valid token for an active staff account
  app.register(async (api) => {
    api.addHook('onRequest', async (req) => {
      try {
        await req.jwtVerify()
      } catch {
        throw Object.assign(new Error('Please sign in again'), { statusCode: 401 })
      }
      const [s] = await db.query('select active, role from staff where id = $1', [req.user.sub])
      if (!s || !s.active) throw Object.assign(new Error('This account is disabled'), { statusCode: 401 })
      req.user.role = s.role // role changes take effect immediately
    })
    const owner = {
      preHandler: async (req) => {
        if (req.user.role !== 'owner') throw forbidden('Only the owner can do this')
      },
    }
    const ctxOf = (req, fn, opts) => app.withCtx(req, fn, opts)
    const read = (req, fn) => app.withCtx(req, fn, { readOnly: true })

    api.get('/auth/me', async (req) => read(req, async (ctx) => ({ user: { id: req.user.sub, name: req.user.name, role: req.user.role }, gym: ctx.gym, today: ctx.today })))

    api.post('/auth/change-password', async (req) => {
      const { current, next } = req.body || {}
      if (String(next || '').length < 10) throw badRequest('Use at least 10 characters for the new password')
      return ctxOf(req, async (ctx) => {
        const [s] = await ctx.q('select password_hash from staff where id = $1', [req.user.sub])
        if (!(await verifyPassword(String(current || ''), s.password_hash))) throw badRequest('Current password is wrong')
        await ctx.q('update staff set password_hash = $1 where id = $2', [await hashPassword(next), req.user.sub])
        await audit(ctx, 'Password changed', req.user.name)
        return { ok: true }
      })
    })

    /* ---------- settings, plans, promos ---------- */

    api.get('/settings', async (req) => read(req, async (ctx) => ({ settings: ctx.settings, plans: ctx.plans, timezone: ctx.gym.timezone, today: ctx.today })))

    api.put('/settings', owner, async (req) =>
      ctxOf(req, async (ctx) => {
        const body = req.body || {}
        const allowed = Object.keys(DEFAULT_SETTINGS).concat(['ownerPhone'])
        const next = { ...ctx.settings }
        const changed = []
        for (const k of allowed) {
          if (body[k] === undefined || JSON.stringify(body[k]) === JSON.stringify(ctx.settings[k])) continue
          const def = DEFAULT_SETTINGS[k]
          if (typeof def === 'number' && !Number.isFinite(Number(body[k]))) throw badRequest(`${k} must be a number`)
          if (Array.isArray(def) && !Array.isArray(body[k])) throw badRequest(`${k} must be a list`)
          if (k === 'calendar' && !['both', 'ad', 'bs'].includes(body[k])) throw badRequest('calendar must be both, ad or bs')
          next[k] = typeof def === 'number' ? Number(body[k]) : body[k]
          changed.push(k)
        }
        const [old] = await ctx.q('select settings from gyms where id = $1', [ctx.gym.id])
        await ctx.q('update gyms set settings = $1, name = $2 where id = $3', [JSON.stringify(next), next.gymName || ctx.gym.name, ctx.gym.id])
        await audit(ctx, 'Settings changed', changed.join(', ') || 'no changes', pick(mergeSettings(old.settings), changed), pick(next, changed))
        return { settings: next }
      }),
    )

    api.post('/plans', owner, async (req) => ctxOf(req, (ctx) => savePlan(ctx, null, req.body)))
    api.put('/plans/:id', owner, async (req) => ctxOf(req, (ctx) => savePlan(ctx, req.params.id, req.body)))
    api.delete('/plans/:id', owner, async (req) =>
      ctxOf(req, async (ctx) => {
        const [{ n }] = await ctx.q('select count(*)::int as n from members where plan_id = $1', [req.params.id])
        if (n) throw badRequest('Move members to another plan before deleting this one')
        const [p] = await ctx.q('delete from plans where gym_id = $1 and id = $2 returning name', [ctx.gym.id, req.params.id])
        if (!p) throw notFound('Plan not found')
        await audit(ctx, 'Plan deleted', p.name)
        return { ok: true }
      }),
    )

    api.get('/promos', async (req) => read(req, async (ctx) => (await ctx.q('select * from promos where gym_id = $1 order by code', [ctx.gym.id])).map(camel)))
    api.post('/promos', owner, async (req) =>
      ctxOf(req, async (ctx) => {
        const code = String(req.body?.code || '').trim().toUpperCase()
        const pct = Number(req.body?.pct)
        const limit = Number(req.body?.limit || 100)
        if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw badRequest('Codes use 3–20 letters or numbers')
        if (!(pct >= 1 && pct <= 100)) throw badRequest('Discount must be 1–100%')
        const rows = await ctx.q('insert into promos (gym_id, code, pct, usage_limit) values ($1,$2,$3,$4) on conflict do nothing returning *', [ctx.gym.id, code, pct, limit])
        if (!rows.length) throw badRequest('That code already exists')
        await audit(ctx, 'Promo code created', `${code}: ${pct}% (limit ${limit})`)
        return camel(rows[0])
      }),
    )
    api.patch('/promos/:code', owner, async (req) =>
      ctxOf(req, async (ctx) => {
        const [p] = await ctx.q('update promos set active = $1 where gym_id = $2 and code = $3 returning *', [!!req.body?.active, ctx.gym.id, req.params.code])
        if (!p) throw notFound('Code not found')
        await audit(ctx, `Promo code ${p.active ? 'enabled' : 'disabled'}`, p.code)
        return camel(p)
      }),
    )

    /* ---------- members ---------- */

    api.get('/members', async (req) =>
      read(req, async (ctx) => {
        const { status, q: search } = req.query || {}
        let list = await listMembers(ctx)
        if (status) list = list.filter((m) => m.status === status)
        if (search) {
          const t = String(search).toLowerCase()
          list = list.filter((m) => m.name.toLowerCase().includes(t) || m.phone.includes(t) || m.code.toLowerCase().includes(t))
        }
        return list.map(publicMember)
      }),
    )

    api.get('/members/:id', async (req) =>
      read(req, async (ctx) => {
        const m = await getMember(ctx, req.params.id)
        const id = req.params.id
        const [payments, visits, messages, freezes] = await Promise.all([
          ctx.q('select * from payments where member_id = $1 order by at desc limit 100', [id]),
          ctx.q('select * from checkins where member_id = $1 order by at desc limit 60', [id]),
          ctx.q('select * from messages where member_id = $1 order by created_at desc limit 60', [id]),
          ctx.q('select * from freezes where member_id = $1 order by from_date desc', [id]),
        ])
        return { member: publicMember(m), payments: payments.map(camel), visits: visits.map(camel), messages: messages.map(camel), freezes: freezes.map(camel) }
      }),
    )

    // Workflow 2: sign-up, plan and payment in one step
    api.post('/members', async (req) =>
      ctxOf(req, async (ctx) => {
        const body = req.body || {}
        const payment = body.payment || {}
        if (!payment.planId) throw badRequest('Choose a plan')
        const m = await createMember(ctx, { ...body, planId: payment.planId })
        const res = await renewRequest(ctx, m.id, payment)
        return { member: publicMember(await getMember(ctx, m.id)), ...res }
      }),
    )

    api.patch('/members/:id', async (req) => ctxOf(req, async (ctx) => publicMember(await updateMember(ctx, req.params.id, req.body || {}))))
    api.delete('/members/:id', owner, async (req) => ctxOf(req, async (ctx) => (await deleteMember(ctx, req.params.id), { ok: true })))
    api.post('/members/import', owner, async (req) => ctxOf(req, (ctx) => importMembers(ctx, req.body?.rows || [], { useEndDates: req.body?.useEndDates !== false })))

    api.post('/members/:id/renew', async (req) => ctxOf(req, (ctx) => renewRequest(ctx, req.params.id, req.body || {})))
    api.post('/members/:id/dues', async (req) => ctxOf(req, async (ctx) => ({ payment: await payDues(ctx, { memberId: req.params.id, amount: req.body?.amount, method: req.body?.method || 'cash' }) })))
    api.post('/members/:id/freeze', async (req) =>
      ctxOf(req, async (ctx) => {
        const days = Math.round(Number(req.body?.days))
        if (!(days >= 1 && days <= 180)) throw badRequest('Freeze for 1–180 days')
        if (!String(req.body?.reason || '').trim()) throw badRequest('Give a reason')
        return requestApproval(ctx, { type: 'freeze', memberId: req.params.id, days, reason: req.body.reason, payload: { from: req.body.from || ctx.today } })
      }),
    )
    api.post('/members/:id/remind', async (req) =>
      ctxOf(req, async (ctx) => {
        const m = await getMember(ctx, req.params.id)
        const asked = req.body?.template
        if (asked && !['reminder', 'dues', 'inactivity'].includes(asked)) throw badRequest('Unknown message type')
        const template = asked || (m.balanceDue > 0 ? 'dues' : 'reminder')
        const days = template === 'inactivity' ? (m.daysSinceVisit ?? 0) : Math.max(0, m.daysLeft ?? 0)
        const msg = await enqueueMessage(ctx, { memberId: m.id, template, vars: { days } })
        await audit(ctx, 'Manual message sent', `${m.name}: ${template}`)
        return { message: msg }
      }),
    )

    /* ---------- QR membership card and member page ---------- */

    api.post('/members/:id/card/send', async (req) =>
      ctxOf(req, async (ctx) => {
        const m = await getMember(ctx, req.params.id)
        const msg = await enqueueMessage(ctx, { memberId: m.id, template: 'memberCard' })
        await audit(ctx, 'Membership card sent', m.name)
        return { message: msg }
      }),
    )
    // lost phone or card: a new QR code and a new private link; the old ones stop working at once
    api.post('/members/:id/card/reissue', async (req) =>
      ctxOf(req, async (ctx) => {
        const m = await getMember(ctx, req.params.id)
        const [row] = await ctx.q(
          `update members set card_code = upper(substr(md5(random()::text || clock_timestamp()::text), 1, 12)), pay_token = $1
           where gym_id = $2 and id = $3 returning card_code`,
          [newToken(), ctx.gym.id, m.id],
        )
        await audit(ctx, 'Membership card replaced', `${m.name}: old QR code and member link disabled`)
        return { cardCode: row.card_code }
      }),
    )

    /* ---------- check-in ---------- */

    api.post('/checkins', async (req) => ctxOf(req, (ctx) => checkIn(ctx, { memberId: req.body?.memberId, code: req.body?.code, device: req.body?.device || 'Front desk' })))
    api.get('/checkins', async (req) =>
      read(req, async (ctx) => {
        const limit = Math.min(500, Number(req.query?.limit) || 100)
        const result = req.query?.result
        const rows = await ctx.q(
          `select c.*, m.name as member_name from checkins c left join members m on m.id = c.member_id
           where c.gym_id = $1 ${result ? 'and c.result = $3' : ''} order by c.at desc limit $2`,
          result ? [ctx.gym.id, limit, result] : [ctx.gym.id, limit],
        )
        return rows.map(camel)
      }),
    )
    api.get('/attendance/heatmap', async (req) =>
      read(req, async (ctx) => {
        const rows = await ctx.q(
          `select extract(dow from at at time zone $2)::int as dow, extract(hour from at at time zone $2)::int as hour, count(*)::int as n
           from checkins where gym_id = $1 and result = 'allowed' and at > now() - interval '28 days' group by 1, 2`,
          [ctx.gym.id, ctx.gym.timezone],
        )
        return rows
      }),
    )

    /* ---------- payments ---------- */

    api.get('/payments', async (req) =>
      read(req, async (ctx) => {
        const { from = '0001-01-01', to = '9999-12-31', method } = req.query || {}
        const rows = await ctx.q(
          `select p.*, m.name as member_name from payments p left join members m on m.id = p.member_id
           where p.gym_id = $1 and p.date between $2 and $3 ${method ? 'and p.method = $4' : ''} order by p.at desc limit 1000`,
          method ? [ctx.gym.id, from, to, method] : [ctx.gym.id, from, to],
        )
        return rows.map(camel)
      }),
    )
    api.get('/payments/:id', async (req) =>
      read(req, async (ctx) => {
        const [p] = await ctx.q(
          `select p.*, m.name as member_name, m.code as member_code, m.phone as member_phone, pl.name as plan_name
           from payments p left join members m on m.id = p.member_id left join plans pl on pl.id = p.plan_id where p.gym_id = $1 and p.id = $2`,
          [ctx.gym.id, req.params.id],
        )
        if (!p) throw notFound('Payment not found')
        return { payment: camel(p), gym: { name: ctx.settings.gymName, address: ctx.settings.address, phone: ctx.settings.gymPhone, currency: ctx.settings.currency } }
      }),
    )
    api.post('/payments/:id/refund', async (req) =>
      ctxOf(req, async (ctx) => {
        const [p] = await ctx.q('select * from payments where gym_id = $1 and id = $2', [ctx.gym.id, req.params.id])
        if (!p) throw notFound('Payment not found')
        const amount = Math.round(Number(req.body?.amount))
        if (!(amount > 0 && amount <= p.amount - p.refunded)) throw badRequest(`Refund between 1 and ${p.amount - p.refunded}`)
        if (!String(req.body?.reason || '').trim()) throw badRequest('Give a reason')
        return requestApproval(ctx, { type: 'refund', memberId: p.member_id, amount, reason: req.body.reason, payload: { paymentId: p.id } })
      }),
    )

    api.get('/day-closes', async (req) =>
      read(req, async (ctx) => {
        const rows = (await ctx.q('select * from day_closes where gym_id = $1 order by at desc limit 60', [ctx.gym.id])).map(camel)
        const isOwner = req.user.role === 'owner'
        // staff count the drawer without seeing the expected amount
        return { expectedToday: isOwner ? await expectedCash(ctx) : null, closes: isOwner ? rows : rows.map(({ expected: _e, diff: _d, ...r }) => r) }
      }),
    )
    api.post('/day-closes', async (req) =>
      ctxOf(req, async (ctx) => {
        const rec = await closeDay(ctx, req.body || {})
        return req.user.role === 'owner' ? rec : { id: rec.id, date: rec.date, counted: rec.counted, matched: rec.diff === 0 }
      }),
    )

    /* ---------- approvals and expenses ---------- */

    api.get('/approvals', async (req) =>
      read(req, async (ctx) => {
        const status = req.query?.status
        const rows = await ctx.q(
          `select a.*, m.name as member_name from approvals a left join members m on m.id = a.member_id
           where a.gym_id = $1 ${status ? 'and a.status = $2' : ''} order by a.created_at desc limit 300`,
          status ? [ctx.gym.id, status] : [ctx.gym.id],
        )
        return rows.map(camel)
      }),
    )
    api.post('/approvals/:id/decide', owner, async (req) => ctxOf(req, (ctx) => decideApproval(ctx, req.params.id, !!req.body?.approve)))

    api.get('/expenses', async (req) =>
      read(req, async (ctx) => {
        const own = req.user.role !== 'owner'
        const rows = await ctx.q(`select * from expenses where gym_id = $1 ${own ? 'and recorded_by = $2' : ''} order by date desc limit 500`, own ? [ctx.gym.id, req.user.name] : [ctx.gym.id])
        return rows.map(camel)
      }),
    )
    api.post('/expenses', async (req) =>
      ctxOf(req, async (ctx) => {
        const { date = ctx.today, category, amount, note = '' } = req.body || {}
        const amt = Math.round(Number(amount))
        if (!(amt > 0)) throw badRequest('Enter an amount')
        if (!category) throw badRequest('Choose a category')
        if (date > ctx.today) throw badRequest('Expense date cannot be in the future')
        return requestApproval(ctx, { type: 'expense', amount: amt, reason: note, payload: { date, category, note } })
      }),
    )

    /* ---------- messages ---------- */

    api.get('/messages', async (req) =>
      read(req, async (ctx) => {
        const { kind, status } = req.query || {}
        const params = [ctx.gym.id]
        let where = 'x.gym_id = $1'
        if (kind) where += ` and x.kind = $${params.push(kind)}`
        if (status) where += ` and x.status = $${params.push(status)}`
        const rows = await ctx.q(`select x.*, m.name as member_name from messages x left join members m on m.id = x.member_id where ${where} order by x.created_at desc limit 300`, params)
        return rows.map(camel)
      }),
    )
    api.post('/messages/broadcast', async (req) =>
      ctxOf(req, async (ctx) => {
        const { segment = 'active', planId = '', text, memberIds, label } = req.body || {}
        if (!String(text || '').trim()) throw badRequest('Write a message')
        if (Array.isArray(memberIds)) {
          // the screen already picked the members (e.g. birthdays this month)
          if (memberIds.length > 5000) throw badRequest('Too many members in one broadcast')
          const ids = new Set(memberIds.map(String))
          const targets = (await listMembers(ctx)).filter((m) => ids.has(m.id))
          let queued = 0
          for (const m of targets) {
            const msg = await enqueueMessage(ctx, { memberId: m.id, template: 'broadcast', text, kind: 'marketing' })
            if (msg?.status === 'queued') queued++
          }
          await audit(ctx, 'Broadcast sent', `${String(label || segment).slice(0, 80)}: ${queued} queued, ${targets.length - queued} skipped`)
          return { targets: targets.length, queued, skipped: targets.length - queued }
        }
        const tests = {
          active: (m) => m.status === 'active' || m.status === 'grace',
          expiring: (m) => m.status === 'active' && m.daysLeft >= 0 && m.daysLeft <= 7,
          expired: (m) => m.status === 'expired' || m.status === 'grace',
          lost: (m) => m.status === 'lost',
          inactive: (m) => m.status === 'active' && m.daysSinceVisit >= 14,
          dues: (m) => m.balanceDue > 0,
          new: (m) => m.joinedAt >= addDays(ctx.today, -30),
        }
        const test = tests[segment]
        if (!test) throw badRequest('Unknown segment')
        const targets = (await listMembers(ctx)).filter((m) => test(m) && (!planId || m.planId === planId))
        let queued = 0
        for (const m of targets) {
          const msg = await enqueueMessage(ctx, { memberId: m.id, template: 'broadcast', text, kind: 'marketing' })
          if (msg?.status === 'queued') queued++
        }
        await audit(ctx, 'Broadcast sent', `${segment}: ${queued} queued, ${targets.length - queued} skipped`)
        return { targets: targets.length, queued, skipped: targets.length - queued }
      }),
    )

    /* ---------- dashboard, reports, audit ---------- */

    api.get('/snapshot', async (req) => read(req, (ctx) => snapshot(ctx)))
    api.get('/dashboard', async (req) => read(req, (ctx) => dashboard(ctx)))
    api.post('/reports/daily-summary/send', owner, async (req) =>
      ctxOf(req, async (ctx) => {
        const date = req.body?.date || addDays(ctx.today, -1)
        const s = await dailySummary(ctx, date)
        // no de-duplication key: the owner asked for it again on purpose
        const message = await enqueueMessage(ctx, { template: 'ownerSummary', text: s.text })
        return { message }
      }),
    )
    api.get('/reports/revenue', owner, async (req) => read(req, (ctx) => revenueReport(ctx, req.query?.from || `${ctx.today.slice(0, 7)}-01`, req.query?.to || ctx.today)))
    api.get('/reports/daily-summary', owner, async (req) => read(req, (ctx) => dailySummary(ctx, req.query?.date || addDays(ctx.today, -1))))

    api.get('/exports/:kind', owner, async (req, reply) => {
      const csv = await read(req, (ctx) => exportCsv(ctx, req.params.kind, req.query || {}))
      await app.withCtx(req, (ctx) => audit(ctx, 'Data exported', `${req.params.kind} CSV`))
      reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${req.params.kind}.csv"`)
      return csv
    })

    api.get('/audit', owner, async (req) =>
      read(req, async (ctx) => (await ctx.q('select * from audit_log where gym_id = $1 order by at desc limit $2', [ctx.gym.id, Math.min(2000, Number(req.query?.limit) || 300)])).map(camel)),
    )

    /* ---------- scheduler control ---------- */

    api.get('/jobs', owner, async (req) =>
      read(req, async (ctx) => ({
        timetable: JOBS.map((j) => ({ job: j.job, at: `${String(j.at[0]).padStart(2, '0')}:${String(j.at[1]).padStart(2, '0')}`, label: j.label })),
        runs: (await ctx.q('select * from job_runs where gym_id = $1 order by at desc limit 40', [ctx.gym.id])).map(camel),
        clockOffsetDays: ctx.settings.clockOffsetDays || 0,
        today: ctx.today,
      })),
    )
    api.post('/jobs/run', owner, async (req) => {
      const job = req.body?.job
      if (!JOBS.some((j) => j.job === job)) throw badRequest('Unknown job')
      const result = await runJob(db, config, req.user.gymId, job, { force: true })
      const delivered = await deliverOutbox(db, config, app.messenger, req.log)
      return { job, result, delivered }
    })

    // testing only: move the gym's clock forward to watch reminders and lock-outs happen
    api.post('/dev/clock', owner, async (req) => {
      if (!config.allowClockSim) throw forbidden('Clock simulation is turned off on this server')
      const days = Math.round(Number(req.body?.days || 0))
      const reset = !!req.body?.reset
      await app.withCtx(req, async (ctx) => {
        const next = { ...ctx.settings, clockOffsetDays: reset ? 0 : (ctx.settings.clockOffsetDays || 0) + days }
        await ctx.q('update gyms set settings = $1 where id = $2', [JSON.stringify(next), ctx.gym.id])
        await audit(ctx, 'Test clock moved', reset ? 'reset to real date' : `+${days} day(s)`)
      })
      const results = {}
      if (!reset) for (const j of ['status', 'messages']) results[j] = await runJob(db, config, req.user.gymId, j)
      await deliverOutbox(db, config, app.messenger, req.log)
      const ctx = await buildCtx(db.query, config, req.user.gymId, null)
      return { today: ctx.today, results }
    })

    // testing only: wipe this gym's data and load the demo data again (staff accounts are kept)
    api.post('/dev/reset', owner, async (req) => {
      if (!config.allowClockSim) throw forbidden('Resetting data is turned off on this server')
      const res = await resetDemo(db, req.user.gymId)
      await app.withCtx(req, (ctx) => audit(ctx, 'Demo data reset', `${res.members} members loaded`))
      return res
    })
  })
}

/* ---------- helpers ---------- */

function pick(obj, keys) {
  return Object.fromEntries(keys.map((k) => [k, obj[k]]))
}

function publicMember(m) {
  const { payToken: _t, ...rest } = m
  return rest
}

async function savePlan(ctx, id, body = {}) {
  const p = {
    name: String(body.name || '').trim(),
    durationDays: Math.round(Number(body.durationDays)),
    price: Math.round(Number(body.price)),
    accessStart: Math.round(Number(body.accessStart ?? 5)),
    accessEnd: Math.round(Number(body.accessEnd ?? 22)),
    graceDays: body.graceDays === '' || body.graceDays == null ? null : Math.round(Number(body.graceDays)),
    description: String(body.description || ''),
  }
  if (!p.name) throw badRequest('Plan name is required')
  if (!(p.durationDays > 0) || !(p.price >= 0)) throw badRequest('Check duration and price')
  if (!(p.accessStart >= 0 && p.accessEnd <= 24 && p.accessEnd > p.accessStart)) throw badRequest('Check access hours')
  const params = [p.name, p.durationDays, p.price, p.accessStart, p.accessEnd, p.graceDays, p.description]
  if (id) {
    const [old] = await ctx.q('select * from plans where gym_id = $1 and id = $2', [ctx.gym.id, id])
    if (!old) throw notFound('Plan not found')
    const [row] = await ctx.q(
      'update plans set name=$1, duration_days=$2, price=$3, access_start=$4, access_end=$5, grace_days=$6, description=$7 where id=$8 returning *',
      [...params, id],
    )
    await audit(ctx, 'Plan changed', `${p.name}: price ${old.price} → ${p.price}, ${old.duration_days} → ${p.durationDays} days`, camel(old), camel(row))
    return camel(row)
  }
  const [row] = await ctx.q(
    'insert into plans (id, gym_id, name, duration_days, price, access_start, access_end, grace_days, description) values ($8,$9,$1,$2,$3,$4,$5,$6,$7) returning *',
    [...params, newId('p'), ctx.gym.id],
  )
  await audit(ctx, 'Plan created', `${p.name}: ${p.price} / ${p.durationDays} days`)
  return camel(row)
}

/** Renewal from the desk: promo codes and discounts above the limit go through approvals. */
async function renewRequest(ctx, memberId, body) {
  const plan = ctx.plans.find((p) => p.id === body.planId)
  if (!plan) throw badRequest('Choose a plan')
  const method = body.method || 'cash'
  validMethod(method)
  let pct = Number(body.discountPct) || 0
  let promo = ''
  if (body.promo) {
    const [p] = await ctx.q('select * from promos where gym_id = $1 and code = $2 and active and used < usage_limit', [ctx.gym.id, String(body.promo).trim().toUpperCase()])
    if (!p) throw badRequest('That promo code is not valid or has been used up')
    promo = p.code
    if (!body.discountPct) pct = p.pct
  }
  if (pct < 0 || pct > 100) throw badRequest('Discount must be 0–100%')
  // optional: length in months (1–12), free extra days (0–7) and a start date picked on the calendar
  const opts = {
    months: body.months == null || body.months === '' ? null : Number(body.months),
    extraDays: body.extraDays == null || body.extraDays === '' ? 0 : Number(body.extraDays),
    startDate: body.startDate || null,
  }
  // manual price typed by staff: replaces promo and discount %; a price below the list price counts as that much discount
  if (body.customPrice != null && body.customPrice !== '') {
    opts.customPrice = Number(body.customPrice)
    promo = ''
  }
  const bad = renewalOptionsError(opts, ctx.today)
  if (bad) throw badRequest(bad)
  if (opts.customPrice != null) pct = quoteRenewal(ctx.rules, null, plan.id, 0, ctx.today, opts).pct
  const label = opts.months ? `${opts.months} month(s)${opts.extraDays ? ` + ${opts.extraDays} day(s)` : ''}` : plan.name
  const payload = { memberId, planId: plan.id, planName: label, discountPct: opts.customPrice != null ? 0 : pct, promo, method, paid: body.paid ?? null, note: body.note || '', ...opts }
  if (pct > 0) {
    const { approval, result } = await requestApproval(ctx, { type: 'discount', memberId, pct, reason: body.reason || (promo ? `Promo ${promo}` : 'Desk discount'), payload })
    return { approval, payment: result || null }
  }
  return { payment: await renew(ctx, payload) }
}

async function exportCsv(ctx, kind, { from = '0001-01-01', to = '9999-12-31' }) {
  if (kind === 'members') {
    const list = await listMembers(ctx)
    return toCSV(list, [
      { label: 'Code', value: 'code' },
      { label: 'Name', value: 'name' },
      { label: 'Phone', value: 'phone' },
      { label: 'Email', value: 'email' },
      { label: 'Plan', value: (m) => ctx.plans.find((p) => p.id === m.planId)?.name },
      { label: 'Start', value: 'startDate' },
      { label: 'End', value: 'endDate' },
      { label: 'Status', value: 'status' },
      { label: 'Dues', value: 'balanceDue' },
      { label: 'Last visit', value: 'lastVisit' },
      { label: 'Joined', value: 'joinedAt' },
    ])
  }
  if (kind === 'payments') {
    const rows = (await ctx.q(`select p.*, m.name as member_name, pl.name as plan_name from payments p left join members m on m.id = p.member_id left join plans pl on pl.id = p.plan_id where p.gym_id = $1 and p.date between $2 and $3 order by p.at`, [ctx.gym.id, from, to])).map(camel)
    return toCSV(rows, [
      { label: 'Date', value: 'date' },
      { label: 'Receipt', value: 'receiptNo' },
      { label: 'Member', value: (p) => p.memberName || 'Deleted member' },
      { label: 'Plan', value: 'planName' },
      { label: 'Type', value: 'kind' },
      { label: 'Method', value: 'method' },
      { label: 'Price', value: 'price' },
      { label: 'Discount', value: 'discount' },
      { label: 'Amount', value: 'amount' },
      { label: 'Status', value: 'status' },
      { label: 'Taken by', value: 'takenBy' },
      { label: 'Gateway ref', value: 'gatewayRef' },
    ])
  }
  if (kind === 'expenses') {
    const rows = (await ctx.q('select * from expenses where gym_id = $1 and date between $2 and $3 order by date', [ctx.gym.id, from, to])).map(camel)
    return toCSV(rows, [
      { label: 'Date', value: 'date' },
      { label: 'Category', value: 'category' },
      { label: 'Amount', value: 'amount' },
      { label: 'Note', value: 'note' },
      { label: 'Recorded by', value: 'recordedBy' },
    ])
  }
  if (kind === 'attendance') {
    const rows = (await ctx.q(`select c.*, m.name as member_name from checkins c left join members m on m.id = c.member_id where c.gym_id = $1 and (c.at at time zone $4)::date between $2 and $3 order by c.at`, [ctx.gym.id, from, to, ctx.gym.timezone])).map(camel)
    return toCSV(rows, [
      { label: 'Time', value: 'at' },
      { label: 'Member', value: (c) => c.memberName || 'Deleted member' },
      { label: 'Device', value: 'device' },
      { label: 'Result', value: 'result' },
      { label: 'Reason', value: 'reason' },
    ])
  }
  if (kind === 'audit') {
    const rows = (await ctx.q('select * from audit_log where gym_id = $1 order by at', [ctx.gym.id])).map(camel)
    return toCSV(rows, [
      { label: 'Time', value: 'at' },
      { label: 'User', value: 'userName' },
      { label: 'Role', value: 'role' },
      { label: 'Action', value: 'action' },
      { label: 'Detail', value: 'detail' },
    ])
  }
  throw notFound('Unknown export')
}
