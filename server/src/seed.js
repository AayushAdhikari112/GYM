// Creates the gym, staff accounts and (optionally) the same demo data the front end uses.
import { createSeedState, USERS } from '../../src/lib/seed.js'
import { hashPassword, newToken } from './lib.js'

async function insertMany(q, table, cols, rows, chunk = 200) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk)
    const params = []
    const values = part.map((r) => `(${cols.map((c) => `$${params.push(r[c] ?? null)}`).join(',')})`)
    await q(`insert into ${table} (${cols.join(',')}) values ${values.join(',')}`, params)
  }
}

export async function seed(db, { password, demo = true, gymId = 'gym_main', timezone = 'Asia/Kathmandu' }) {
  if (!password || password.length < 8) throw new Error('Set SEED_PASSWORD (8+ characters) in server/.env to create the staff accounts')
  const [{ n }] = await db.query('select count(*)::int as n from gyms')
  if (n) return { skipped: true }

  const s = createSeedState()
  await db.tx(async (q) => {
    await q('insert into gyms (id, name, timezone, settings) values ($1,$2,$3,$4)', [gymId, s.settings.gymName, timezone, JSON.stringify(s.settings)])
    const hash = await hashPassword(password)
    for (const u of USERS) {
      await q('insert into staff (id, gym_id, name, email, role, password_hash) values ($1,$2,$3,$4,$5,$6)', [`st_${u.role}`, gymId, u.name, u.email, u.role, hash])
    }
    await insertGymData(q, gymId, s, demo)
  })
  return { skipped: false, members: s.members.length, payments: s.payments.length, checkins: s.checkins.length }
}

const GYM_TABLES = ['audit_log', 'job_runs', 'counters', 'day_closes', 'promos', 'expenses', 'approvals', 'messages', 'checkins', 'payment_intents', 'payments', 'freezes', 'members', 'plans']

/** Testing only: replaces one gym's data with fresh demo data. Staff accounts are kept. */
export async function resetDemo(db, gymId) {
  const s = createSeedState()
  await db.tx(async (q) => {
    for (const t of GYM_TABLES) await q(`delete from ${t} where gym_id = $1`, [gymId])
    await q('update gyms set settings = $1, name = $2 where id = $3', [JSON.stringify(s.settings), s.settings.gymName, gymId])
    await insertGymData(q, gymId, s, true)
  })
  return { members: s.members.length }
}

async function insertGymData(q, gymId, s, demo) {
  {
    await insertMany(
      q,
      'plans',
      ['id', 'gym_id', 'name', 'duration_days', 'price', 'access_start', 'access_end', 'grace_days', 'description'],
      s.plans.map((p) => ({ id: p.id, gym_id: gymId, name: p.name, duration_days: p.durationDays, price: p.price, access_start: p.accessStart, access_end: p.accessEnd, grace_days: p.graceDays, description: p.description })),
    )
    if (!demo) return

    await insertMany(
      q,
      'members',
      ['id', 'gym_id', 'code', 'pay_token', 'name', 'phone', 'email', 'id_number', 'emergency_contact', 'dob', 'gender', 'health_notes', 'consent_whatsapp', 'consent_camera', 'waiver_signed_at', 'waiver_signature', 'opt_out', 'plan_id', 'joined_at', 'start_date', 'end_date', 'balance_due', 'due_since', 'freeze_from', 'freeze_until', 'referral_code', 'last_status', 'source'],
      s.members.map((m) => ({
        id: m.id, gym_id: gymId, code: m.code, pay_token: newToken(), name: m.name, phone: m.phone, email: m.email, id_number: m.idNumber,
        emergency_contact: m.emergencyContact, dob: m.dob || null, gender: m.gender, health_notes: m.healthNotes, consent_whatsapp: m.consentWhatsapp,
        consent_camera: m.consentCamera, waiver_signed_at: m.waiverSigned ? `${m.joinedAt}T09:00:00Z` : null, waiver_signature: m.waiverSigned ? m.name : '',
        opt_out: m.optOut, plan_id: m.planId, joined_at: m.joinedAt, start_date: m.startDate, end_date: m.endDate, balance_due: m.balanceDue,
        due_since: m.dueSince, freeze_from: m.freezeFrom, freeze_until: m.freezeUntil, referral_code: m.referralCode, last_status: m.lastStatus, source: 'seed',
      })),
    )
    const freezes = s.members.flatMap((m) => (m.freezeHistory || []).map((f, i) => ({ id: `fz_${m.id}_${i}`, gym_id: gymId, member_id: m.id, from_date: f.from, until_date: f.until, days: f.days, reason: f.reason })))
    await insertMany(q, 'freezes', ['id', 'gym_id', 'member_id', 'from_date', 'until_date', 'days', 'reason'], freezes)
    await insertMany(
      q,
      'payments',
      ['id', 'gym_id', 'receipt_no', 'member_id', 'plan_id', 'date', 'at', 'amount', 'total', 'price', 'discount', 'discount_pct', 'promo', 'method', 'kind', 'status', 'resolved', 'period_start', 'period_end', 'taken_by'],
      s.payments.map((p) => ({
        id: p.id, gym_id: gymId, receipt_no: p.receiptNo, member_id: p.memberId, plan_id: p.planId, date: p.date, at: p.at, amount: p.amount, total: p.total,
        price: p.price ?? p.amount, discount: p.discount ?? 0, discount_pct: p.discountPct ?? 0, promo: p.promo ?? '', method: p.method, kind: p.kind,
        status: p.status, resolved: !!p.resolved, period_start: p.period?.start, period_end: p.period?.end, taken_by: p.takenBy,
      })),
    )
    await insertMany(
      q,
      'checkins',
      ['id', 'gym_id', 'member_id', 'at', 'device', 'result', 'reason', 'flag'],
      s.checkins.map((c) => ({ id: c.id, gym_id: gymId, member_id: c.memberId, at: c.at, device: c.device, result: c.result, reason: c.reason, flag: c.flag })),
    )
    await insertMany(
      q,
      'approvals',
      ['id', 'gym_id', 'type', 'member_id', 'amount', 'pct', 'days', 'reason', 'payload', 'requested_by', 'created_at', 'status'],
      s.approvals.map((a) => ({ id: a.id, gym_id: gymId, type: a.type, member_id: a.memberId, amount: a.amount, pct: a.pct, days: a.days, reason: a.reason, payload: JSON.stringify(a.payload), requested_by: a.requestedBy, created_at: a.createdAt, status: a.status })),
    )
    await insertMany(
      q,
      'expenses',
      ['id', 'gym_id', 'date', 'category', 'amount', 'note', 'recorded_by'],
      s.expenses.map((e) => ({ id: e.id, gym_id: gymId, date: e.date, category: e.category, amount: e.amount, note: e.note, recorded_by: e.by })),
    )
    await insertMany(q, 'promos', ['gym_id', 'code', 'pct', 'usage_limit', 'used', 'active'], s.promos.map((p) => ({ gym_id: gymId, code: p.code, pct: p.pct, usage_limit: p.limit, used: p.used, active: p.active })))
    await q(`insert into counters (gym_id, name, value) values ($1, 'receipt', $2), ($1, 'member', $3)`, [gymId, s.counters.receipt, s.members.length])
  }
}
