// Members: list with live status, sign-up (Workflow 2), edits, import, deletion on request.
import { diffDays, normalisePhone } from '../../../src/lib/utils.js'
import { badRequest, conflict, newId, newToken } from '../lib.js'
import { audit, loadMember, memberOut, nextCounter, statusOf } from './core.js'

const EDITABLE = {
  name: 'name',
  email: 'email',
  idNumber: 'id_number',
  emergencyContact: 'emergency_contact',
  dob: 'dob',
  gender: 'gender',
  healthNotes: 'health_notes',
  consentWhatsapp: 'consent_whatsapp',
  consentCamera: 'consent_camera',
  optOut: 'opt_out',
}

export async function lastVisits(ctx) {
  const rows = await ctx.q(
    `select member_id, max((at at time zone $2)::date)::text as last from checkins
     where gym_id = $1 and result = 'allowed' group by member_id`,
    [ctx.gym.id, ctx.gym.timezone],
  )
  return Object.fromEntries(rows.map((r) => [r.member_id, r.last]))
}

/** All members with status, days left and last visit computed for today. */
export async function listMembers(ctx) {
  const rows = (await ctx.q('select * from members where gym_id = $1 order by name', [ctx.gym.id])).map(memberOut)
  const last = await lastVisits(ctx)
  return rows.map((m) => withComputed(ctx, m, last[m.id]))
}

export function withComputed(ctx, m, lastVisit) {
  const status = statusOf(ctx, m)
  return {
    ...m,
    status,
    daysLeft: m.endDate ? diffDays(m.endDate, ctx.today) : null,
    lastVisit: lastVisit || null,
    daysSinceVisit: lastVisit ? diffDays(ctx.today, lastVisit) : diffDays(ctx.today, m.joinedAt),
    neverVisited: !lastVisit,
  }
}

export async function getMember(ctx, id) {
  const m = await loadMember(ctx, id)
  const last = await lastVisits(ctx)
  return withComputed(ctx, m, last[id])
}

function cleanPhone(phone) {
  const p = normalisePhone(phone || '')
  if (!/^\+\d{9,15}$/.test(p)) throw badRequest('Enter a valid phone number, e.g. 98XXXXXXXX or +97798XXXXXXXX')
  return p
}

async function assertPhoneFree(ctx, phone, exceptId = null) {
  const [dupe] = await ctx.q('select name from members where gym_id = $1 and phone = $2 and id <> coalesce($3, \'\')', [ctx.gym.id, phone, exceptId])
  if (dupe) throw conflict(`This phone number already belongs to ${dupe.name}`)
}

export async function createMember(ctx, data, { requireWaiver = true } = {}) {
  const name = String(data.name || '').trim()
  if (!name) throw badRequest('Name is required')
  const phone = cleanPhone(data.phone)
  if (requireWaiver && !(data.waiverSigned && String(data.signature || '').trim())) throw badRequest('The waiver must be accepted and e-signed')
  if (data.planId && !ctx.plans.some((p) => p.id === data.planId)) throw badRequest('Unknown plan')
  await assertPhoneFree(ctx, phone)
  const n = 1000 + (await nextCounter(ctx, 'member'))
  const [row] = await ctx.q(
    `insert into members (id, gym_id, code, pay_token, name, phone, email, id_number, emergency_contact, dob, gender, health_notes,
       consent_whatsapp, consent_camera, waiver_signed_at, waiver_signature, plan_id, joined_at, referral_code, referred_by, last_status, source)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'new',$21) returning *`,
    [
      newId('m'), ctx.gym.id, `FG-${n}`, newToken(), name, phone, data.email || '', data.idNumber || '', data.emergencyContact || '',
      data.dob || null, data.gender || '', data.healthNotes || '', !!data.consentWhatsapp, !!data.consentCamera,
      data.waiverSigned ? ctx.now : null, data.signature || '', data.planId || null, ctx.today, `REF${n}`, data.referredBy || '', data.source || 'desk',
    ],
  )
  const m = memberOut(row)
  await audit(ctx, 'Member created', `${m.name} (${m.code}), ${m.phone}`)
  return m
}

export async function updateMember(ctx, id, data) {
  const m = await loadMember(ctx, id, { lock: true })
  const sets = []
  const params = []
  const changed = {}
  for (const [k, col] of Object.entries(EDITABLE)) {
    if (data[k] === undefined || data[k] === m[k]) continue
    let v = data[k]
    if (['consentWhatsapp', 'consentCamera', 'optOut'].includes(k)) v = !!v
    if (k === 'name' && !String(v).trim()) throw badRequest('Name is required')
    if (k === 'dob' && !v) v = null
    params.push(v)
    sets.push(`${col} = $${params.length}`)
    changed[k] = v
  }
  if (data.phone !== undefined) {
    const phone = cleanPhone(data.phone)
    if (phone !== m.phone) {
      await assertPhoneFree(ctx, phone, id)
      params.push(phone)
      sets.push(`phone = $${params.length}`)
      changed.phone = phone
    }
  }
  if (!sets.length) return m
  params.push(id)
  const [row] = await ctx.q(`update members set ${sets.join(', ')} where id = $${params.length} returning *`, params)
  const old = Object.fromEntries(Object.keys(changed).map((k) => [k, m[k]]))
  const action = 'optOut' in changed && Object.keys(changed).length === 1 ? (changed.optOut ? 'Marketing opt-out' : 'Marketing opt-in') : 'Member edited'
  await audit(ctx, action, `${m.name}: ${Object.keys(changed).join(', ')}`, old, changed)
  return memberOut(row)
}

/** Right to deletion: personal data is removed; payments stay for accounting without the link. */
export async function deleteMember(ctx, id) {
  const m = await loadMember(ctx, id)
  await ctx.q('delete from members where id = $1', [id])
  await audit(ctx, 'Member deleted (data request)', `${m.name} (${m.code})`)
}

export async function importMembers(ctx, rows, { useEndDates = true } = {}) {
  let imported = 0
  const skipped = []
  for (const r of rows) {
    try {
      const plan = ctx.plans.find((p) => p.name.toLowerCase() === String(r.plan || '').toLowerCase()) || ctx.plans[0]
      const m = await createMember(ctx, { ...r, planId: plan.id, consentWhatsapp: true, source: 'import' }, { requireWaiver: false })
      if (useEndDates && /^\d{4}-\d{2}-\d{2}$/.test(r.endDate || '')) {
        const start = new Date(r.endDate)
        start.setUTCDate(start.getUTCDate() - plan.durationDays + 1)
        const startDate = start.toISOString().slice(0, 10)
        const next = { ...m, startDate, endDate: r.endDate, joinedAt: startDate < ctx.today ? startDate : ctx.today }
        await ctx.q('update members set start_date=$1, end_date=$2, joined_at=$3, last_status=$4 where id=$5', [
          next.startDate, next.endDate, next.joinedAt, statusOf(ctx, next), m.id,
        ])
      }
      imported++
    } catch (e) {
      skipped.push({ name: r.name, reason: e.message })
    }
  }
  await audit(ctx, 'Members imported', `${imported} imported, ${skipped.length} skipped`)
  return { imported, skipped }
}
