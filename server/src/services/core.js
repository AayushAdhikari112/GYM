// Shared building blocks for all services: request context, audit log,
// counters, member loading and the message outbox.
import { DEFAULT_SETTINGS, TEMPLATE_META, memberStatus, renderTemplate } from '../../../src/lib/engine.js'
import { fmtDate, money, setDateMode } from '../../../src/lib/utils.js'
import { camel, newId, notFound, wallClock } from '../lib.js'

export function mergeSettings(saved = {}) {
  return { ...DEFAULT_SETTINGS, ...saved, templates: { ...DEFAULT_SETTINGS.templates, ...(saved.templates || {}) } }
}

/**
 * Context passed to every service call.
 * q: query function (inside a transaction when needed), gym, settings, clock and the acting user.
 */
export async function buildCtx(q, config, gymId, user) {
  const [gym] = await q('select * from gyms where id = $1', [gymId])
  if (!gym) throw notFound('Gym not found')
  const settings = mergeSettings(gym.settings)
  // dates in messages, receipts and the audit log follow the gym's calendar setting (one gym per server)
  setDateMode(settings.calendar)
  const offset = config.allowClockSim ? settings.clockOffsetDays || 0 : 0
  const clock = wallClock(gym.timezone, offset)
  // shortest plans first; the full-access plan before the cheaper restricted one of the same length
  const plans = (await q('select * from plans where gym_id = $1 order by duration_days, price desc', [gymId])).map(planOut)
  return {
    q,
    config,
    gym: { id: gym.id, name: gym.name, timezone: gym.timezone },
    settings,
    plans,
    // the rules from src/lib/engine.js read plans and settings from a "state" object
    rules: { plans, settings },
    user: user || { id: null, name: 'System', role: 'system' },
    ...clock,
  }
}

export const withQ = (ctx, q) => ({ ...ctx, q })

export function planOut(row) {
  const p = camel(row)
  return { ...p, graceDays: p.graceDays ?? null }
}

export function memberOut(row) {
  return camel(row)
}

export async function loadMember(ctx, memberId, { lock = false } = {}) {
  const [row] = await ctx.q(`select * from members where gym_id = $1 and id = $2${lock ? ' for update' : ''}`, [ctx.gym.id, memberId])
  if (!row) throw notFound('Member not found')
  return memberOut(row)
}

export function statusOf(ctx, m) {
  return memberStatus(ctx.rules, m, ctx.today)
}

export async function audit(ctx, action, detail = '', oldValue = null, newValue = null) {
  await ctx.q(
    'insert into audit_log (gym_id, user_id, user_name, role, action, detail, old_value, new_value) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [ctx.gym.id, ctx.user.id, ctx.user.name, ctx.user.role, action, detail, oldValue && JSON.stringify(oldValue), newValue && JSON.stringify(newValue)],
  )
}

export async function nextCounter(ctx, name) {
  const [row] = await ctx.q(
    `insert into counters (gym_id, name, value) values ($1, $2, 1)
     on conflict (gym_id, name) do update set value = counters.value + 1 returning value`,
    [ctx.gym.id, name],
  )
  return row.value
}

export const payUrl = (config, m) => `${config.publicUrl}/#/pay/${m.payToken}`
/** The member's own page: card, days left, visits, receipts, freeze request. */
export const memberPageUrl = (config, m) => `${config.publicUrl}/#/me/${m.payToken}`

export function memberVars(ctx, m) {
  const plan = ctx.plans.find((p) => p.id === m.planId)
  return {
    name: m.name.split(' ')[0],
    plan: plan?.name || 'membership',
    endDate: fmtDate(m.endDate),
    code: m.code,
    gym: ctx.settings.gymName || ctx.gym.name,
    link: payUrl(ctx.config, m),
    pageLink: memberPageUrl(ctx.config, m),
    amount: money(m.balanceDue, ctx.settings.currency),
  }
}

function inQuietHours(settings, hour) {
  const { quietStart: a, quietEnd: b } = settings
  return a > b ? hour >= a || hour < b : hour >= a && hour < b
}
export { inQuietHours }

/**
 * Puts a message in the outbox (plan section 5 safety rules):
 * consent and opt-out, weekly marketing limit, de-duplication by key.
 * Delivery and quiet hours are handled by the outbox worker.
 * Returns the message, or null when the same key was already logged.
 */
export async function enqueueMessage(ctx, { memberId = null, template, vars = {}, key = null, text = null, kind = null }) {
  const meta = TEMPLATE_META[template] || { kind: 'marketing' }
  kind = kind || meta.kind
  let status = 'queued'
  let note = ''
  let channel = null
  let recipient = null
  let baseVars = { gym: ctx.settings.gymName || ctx.gym.name }

  if (memberId) {
    const m = await loadMember(ctx, memberId)
    baseVars = memberVars(ctx, m)
    if (m.consentWhatsapp && m.phone) [channel, recipient] = ['whatsapp', m.phone]
    else if (m.phone) [channel, recipient] = ['sms', m.phone]
    else if (m.email) [channel, recipient] = ['email', m.email]
    if (!channel) [status, note] = ['failed', 'No phone or email on file']
    if (kind === 'marketing' && status === 'queued') {
      if (m.optOut) [status, note] = ['skipped', 'Member opted out of marketing']
      else {
        const [{ n }] = await ctx.q(
          `select count(*)::int as n from messages where member_id = $1 and kind = 'marketing'
           and status in ('queued','delivered') and created_at > now() - interval '7 days'`,
          [memberId],
        )
        if (n >= ctx.settings.maxMarketingPerWeek) [status, note] = ['skipped', 'Weekly marketing limit reached']
      }
    }
  } else {
    kind = 'owner'
    channel = 'whatsapp'
    recipient = ctx.settings.ownerPhone || ctx.settings.gymPhone
  }

  const body = renderTemplate(text != null ? text : ctx.settings.templates[template], { ...baseVars, ...vars })
  const rows = await ctx.q(
    `insert into messages (id, gym_id, member_id, template, kind, channel, recipient, text, status, note, dedupe_key)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     on conflict (gym_id, dedupe_key) do nothing returning *`,
    [newId('msg'), ctx.gym.id, memberId, template, kind, channel, recipient, body, status, note, key],
  )
  return rows[0] ? camel(rows[0]) : null
}
