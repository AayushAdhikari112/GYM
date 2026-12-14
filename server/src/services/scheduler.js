// The daily scheduler (plan section 5) and the message outbox.
// Each job is claimed in job_runs before it runs, so it runs once per gym per day
// even if several server instances are running.
import { writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { diffDays, money } from '../../../src/lib/utils.js'
import { camel } from '../lib.js'
import { audit, buildCtx, enqueueMessage, inQuietHours, memberOut, statusOf } from './core.js'
import { lastVisits } from './members.js'
import { dailySummary } from './reports.js'

export const JOBS = [
  { job: 'status', at: [0, 5], label: 'Update membership statuses and lock expired members' },
  { job: 'backup', at: [2, 0], label: 'Back up the database' },
  { job: 'messages', at: [9, 0], label: 'Reminders, win-back, dues, inactivity, birthdays' },
  { job: 'owner_summary', at: [21, 0], label: 'Owner daily summary' },
]

const SYSTEM = { id: null, name: 'Scheduler', role: 'system' }

/* ---------- jobs ---------- */

export async function statusJob(ctx) {
  const r = { statusChanges: 0, blocked: 0, lost: 0 }
  const members = (await ctx.q('select * from members where gym_id = $1 and end_date is not null', [ctx.gym.id])).map(memberOut)
  for (const m of members) {
    const status = statusOf(ctx, m)
    if (status === m.lastStatus) continue
    if (status === 'expired') {
      r.blocked++
      await audit(ctx, 'Access blocked automatically', `${m.name}: membership expired (grace period over)`)
      await enqueueMessage(ctx, { memberId: m.id, template: 'expired', key: `exp-${m.id}-${m.endDate}` })
    } else if (status === 'lost') {
      r.lost++
      await audit(ctx, 'Moved to lost members', `${m.name}: ${ctx.settings.lostAfterDays}+ days since expiry`)
    } else if (m.lastStatus === 'frozen' && status === 'active') {
      await audit(ctx, 'Freeze ended', `${m.name}: membership active again`)
    }
    await ctx.q('update members set last_status = $1 where id = $2', [status, m.id])
    r.statusChanges++
  }
  return r
}

export async function messagesJob(ctx) {
  const st = ctx.settings
  const today = ctx.today
  const r = { reminders: 0, winback: 0, dues: 0, inactivity: 0, birthdays: 0, failedRetries: 0 }
  const members = (await ctx.q('select * from members where gym_id = $1 and end_date is not null', [ctx.gym.id])).map(memberOut)
  const last = await lastVisits(ctx)
  const send = async (key, args) => ((await enqueueMessage(ctx, { ...args, key })) ? 1 : 0)

  for (const m of members) {
    const status = statusOf(ctx, m)
    const left = diffDays(m.endDate, today)
    if (status === 'active' && st.reminderDays.includes(left)) r.reminders += await send(`rem-${m.id}-${m.endDate}-${left}`, { memberId: m.id, template: 'reminder', vars: { days: left } })
    if (status === 'active' && left === 0) r.reminders += await send(`eday-${m.id}-${m.endDate}`, { memberId: m.id, template: 'expiryDay' })

    const after = -left
    const wi = st.winbackDays.indexOf(after)
    if (wi >= 0 && status !== 'active' && status !== 'frozen') {
      const template = wi === st.winbackDays.length - 1 ? 'finalOffer' : wi === 0 ? 'winback1' : 'winback2'
      r.winback += await send(`wb-${m.id}-${m.endDate}-${after}`, { memberId: m.id, template, vars: { offer: st.winbackOffers[wi] ?? 10 } })
    }
    if (m.balanceDue > 0 && m.dueSince) {
      const d = diffDays(today, m.dueSince)
      if (d === 2 || d === 5 || (d > 0 && d % 7 === 0)) r.dues += await send(`dues-${m.id}-${m.dueSince}-${d}`, { memberId: m.id, template: 'dues' })
    }
    if (status === 'active' && last[m.id]) {
      const gap = diffDays(today, last[m.id])
      if (gap === 7 || gap === 14) r.inactivity += await send(`inact-${m.id}-${last[m.id]}-${gap}`, { memberId: m.id, template: 'inactivity', vars: { days: gap } })
    }
    if (m.dob && m.dob.slice(5) === today.slice(5)) r.birthdays += await send(`bday-${m.id}-${today.slice(0, 4)}`, { memberId: m.id, template: 'birthday' })
  }

  const failed = await ctx.q(`select * from payments where gym_id = $1 and status = 'failed' and not resolved and member_id is not null`, [ctx.gym.id])
  for (const p of failed.map(camel)) {
    const d = diffDays(today, p.date)
    if (d === 2 || d === 5) {
      r.failedRetries += await send(`fail-${p.id}-${d}`, { memberId: p.memberId, template: 'failedPayment', vars: { amount: money(p.amount, st.currency) } })
    }
  }
  return r
}

export async function ownerSummaryJob(ctx) {
  const s = await dailySummary(ctx, ctx.today)
  await enqueueMessage(ctx, { template: 'ownerSummary', text: s.text, key: `owner-${ctx.today}` })
  return { revenue: s.revenue, checkins: s.checkins }
}

const BACKUP_TABLES = ['gyms', 'staff', 'plans', 'members', 'freezes', 'payments', 'payment_intents', 'checkins', 'messages', 'approvals', 'expenses', 'promos', 'day_closes', 'audit_log', 'counters']

export async function backupJob(ctx) {
  const dir = path.resolve(ctx.config.backupDir, ctx.gym.id)
  await mkdir(dir, { recursive: true })
  const data = { gymId: ctx.gym.id, createdAt: new Date().toISOString(), tables: {} }
  for (const t of BACKUP_TABLES) {
    const col = t === 'gyms' ? 'id' : 'gym_id'
    const rows = await ctx.q(`select * from ${t} where ${col} = $1`, [ctx.gym.id])
    // never put password hashes in a backup file
    data.tables[t] = t === 'staff' ? rows.map(({ password_hash: _p, ...rest }) => rest) : rows
  }
  const file = path.join(dir, `backup-${ctx.today}.json`)
  await writeFile(file, JSON.stringify(data))
  // keep the newest 14
  const files = (await readdir(dir)).filter((f) => f.startsWith('backup-')).sort()
  for (const old of files.slice(0, Math.max(0, files.length - 14))) await rm(path.join(dir, old))
  return { file: path.basename(file), rows: Object.values(data.tables).reduce((t, x) => t + x.length, 0) }
}

const RUNNERS = { status: statusJob, messages: messagesJob, owner_summary: ownerSummaryJob, backup: backupJob }

/* ---------- running ---------- */

/** Runs one job for one gym if it has not run today. force=true runs it again (messages stay de-duplicated). */
export async function runJob(db, config, gymId, job, { force = false } = {}) {
  return db.tx(async (q) => {
    const ctx = await buildCtx(q, config, gymId, SYSTEM)
    const claimed = await q(
      `insert into job_runs (gym_id, job, run_date) values ($1, $2, $3)
       on conflict (gym_id, job, run_date) do ${force ? 'update set at = now()' : 'nothing'} returning job`,
      [gymId, job, ctx.today],
    )
    if (!claimed.length) return null
    const result = await RUNNERS[job](ctx)
    await q('update job_runs set result = $1 where gym_id = $2 and job = $3 and run_date = $4', [JSON.stringify(result), gymId, job, ctx.today])
    if (job !== 'backup') await audit(ctx, 'Scheduler ran', `${job}: ${JSON.stringify(result)}`)
    return result
  })
}

/** Runs every job whose time has come today and has not run yet. */
export async function dueJobs(db, config, log = console) {
  const gyms = await db.query('select id from gyms')
  const ran = []
  for (const { id } of gyms) {
    const ctx = await buildCtx(db.query, config, id, SYSTEM)
    const minutes = ctx.hour * 60 + ctx.minute
    for (const j of JOBS) {
      if (minutes < j.at[0] * 60 + j.at[1]) continue
      try {
        const res = await runJob(db, config, id, j.job)
        if (res) ran.push({ gym: id, job: j.job, res })
      } catch (e) {
        log.error?.(e, `job ${j.job} failed for ${id}`)
      }
    }
  }
  return ran
}

/** Sends queued messages. WhatsApp failures fall back to SMS; up to 3 attempts. */
export async function deliverOutbox(db, config, messenger, log = console) {
  const rows = await db.query(
    `select m.*, g.timezone, g.settings from messages m join gyms g on g.id = m.gym_id
     where m.status = 'queued' order by m.created_at limit 100`,
  )
  let delivered = 0
  for (const row of rows) {
    const msg = camel(row)
    if (msg.kind === 'marketing') {
      const ctx = await buildCtx(db.query, config, msg.gymId, SYSTEM)
      if (inQuietHours(ctx.settings, ctx.hour)) continue // waits until quiet hours end
    }
    let res
    try {
      res = await messenger.send({ channel: msg.channel, to: msg.recipient, text: msg.text, template: msg.template })
    } catch (e) {
      res = { ok: false, error: e.message }
    }
    if (res.ok) {
      await db.query(`update messages set status = 'delivered', sent_at = now(), provider_ref = $1, attempts = attempts + 1 where id = $2`, [res.ref, msg.id])
      delivered++
    } else if (msg.channel === 'whatsapp' && msg.memberId) {
      await db.query(`update messages set channel = 'sms', attempts = attempts + 1, note = $1 where id = $2`, [`WhatsApp failed (${res.error}) — sending by SMS`, msg.id])
    } else if (msg.attempts + 1 >= 3) {
      await db.query(`update messages set status = 'failed', attempts = attempts + 1, note = $1 where id = $2`, [res.error || 'Delivery failed', msg.id])
      log.warn?.({ id: msg.id }, 'message failed after 3 attempts')
    } else {
      await db.query('update messages set attempts = attempts + 1, note = $1 where id = $2', [res.error || 'Retrying', msg.id])
    }
  }
  return delivered
}

/** Starts the background loop: jobs once a minute, outbox every 15 seconds. */
export function startScheduler(db, config, messenger, log = console) {
  let busy = false
  const tick = async (withJobs) => {
    if (busy) return
    busy = true
    try {
      if (withJobs) {
        const ran = await dueJobs(db, config, log)
        for (const r of ran) log.info?.(r, 'scheduled job ran')
      }
      await deliverOutbox(db, config, messenger, log)
    } catch (e) {
      log.error?.(e, 'scheduler tick failed')
    } finally {
      busy = false
    }
  }
  let n = 0
  const timer = setInterval(() => tick(n++ % 4 === 0), 15000)
  tick(true)
  return () => clearInterval(timer)
}
