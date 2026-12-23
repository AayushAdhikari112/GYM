import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { login, makeApp, PASSWORD } from './helpers.js'
import { deliverOutbox, runJob } from '../src/services/scheduler.js'

let t
before(async () => {
  t = await makeApp()
})
after(async () => {
  await t?.close()
})

describe('auth and roles', () => {
  test('wrong password is refused, right one gives a token', async () => {
    const bad = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin', password: 'nope' } })
    assert.equal(bad.statusCode, 401)
    const api = await login(t.app, 'owner')
    const me = await api('GET', '/api/auth/me')
    assert.equal(me.json().user.role, 'owner')
  })

  test('no token â†’ 401', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/members' })
    assert.equal(res.statusCode, 401)
  })

  test('front desk cannot change settings or see reports', async () => {
    const desk = await login(t.app, 'desk')
    assert.equal((await desk('PUT', '/api/settings', { graceDays: 9 })).statusCode, 403)
    assert.equal((await desk('GET', '/api/reports/revenue')).statusCode, 403)
    assert.equal((await desk('GET', '/api/audit')).statusCode, 403)
    const dash = (await desk('GET', '/api/dashboard')).json()
    assert.equal(dash.money, null, 'desk must not see money')
  })

  test('5 wrong passwords lock the account', async () => {
    await t.db.query(`insert into staff (id, gym_id, name, email, role, password_hash) select 'st_x', gym_id, 'Temp', 'temp@forgegym.np', 'desk', password_hash from staff where id = 'st_desk'`)
    for (let i = 0; i < 5; i++) await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'temp@forgegym.np', password: 'wrong' } })
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'temp@forgegym.np', password: PASSWORD } })
    assert.equal(res.statusCode, 423)
  })
})

describe('sign-up (Workflow 2)', () => {
  test('creates the member, takes payment and queues welcome + receipt', async () => {
    const api = await login(t.app, 'desk')
    const res = await api('POST', '/api/members', {
      name: 'Asha Test',
      phone: '9800001111',
      waiverSigned: true,
      signature: 'Asha Test',
      consentWhatsapp: true,
      payment: { planId: 'p_monthly', method: 'cash' },
    })
    assert.equal(res.statusCode, 200, res.body)
    const { member, payment } = res.json()
    assert.equal(member.phone, '+9779800001111')
    assert.equal(member.status, 'active')
    assert.equal(payment.amount, 3500)
    assert.match(payment.receiptNo, /^RCPT-/)
    const msgs = await t.db.query('select template from messages where member_id = $1', [member.id])
    assert.deepEqual(msgs.map((m) => m.template).sort(), ['paymentReceived', 'welcome'])
  })

  test('duplicate phone and missing waiver are refused', async () => {
    const api = await login(t.app, 'desk')
    const dupe = await api('POST', '/api/members', { name: 'X', phone: '9800001111', waiverSigned: true, signature: 'X', payment: { planId: 'p_monthly' } })
    assert.equal(dupe.statusCode, 409)
    const noWaiver = await api('POST', '/api/members', { name: 'Y', phone: '9800002222', payment: { planId: 'p_monthly' } })
    assert.equal(noWaiver.statusCode, 400)
  })
})

describe('renewal length, extra days and start date', () => {
  test('4 months + 3 extra days from a picked start date', async () => {
    const api = await login(t.app, 'owner')
    const today = (await api('GET', '/api/auth/me')).json().today
    const start = new Date(`${today}T00:00:00Z`)
    start.setUTCDate(start.getUTCDate() - 2)
    const startDate = start.toISOString().slice(0, 10)
    const r = (await api('POST', '/api/members/m_032/renew', { planId: 'p_monthly', months: 4, extraDays: 3, startDate, method: 'cash' })).json()
    assert.equal(r.payment.amount, 9500 + 3500, 'priced as Quarterly + Monthly')
    assert.equal(r.payment.periodStart, startDate)
    const end = new Date(`${startDate}T00:00:00Z`)
    end.setUTCMonth(end.getUTCMonth() + 4)
    end.setUTCDate(end.getUTCDate() - 1 + 3)
    assert.equal(r.payment.periodEnd, end.toISOString().slice(0, 10))
    const [m] = await t.db.query(`select end_date, plan_id from members where id = 'm_032'`)
    assert.equal(m.end_date, r.payment.periodEnd)
    assert.equal(m.plan_id, 'p_quarterly')
  })

  test('limits: 13 months, 8 extra days and far-off dates are refused', async () => {
    const api = await login(t.app, 'desk')
    for (const body of [{ months: 13 }, { months: 2, extraDays: 8 }, { months: 1, startDate: '2020-01-01' }, { months: 1, startDate: '2026-02-30' }]) {
      const res = await api('POST', '/api/members/m_033/renew', { planId: 'p_monthly', method: 'cash', ...body })
      assert.equal(res.statusCode, 400, JSON.stringify(body))
    }
  })

  test('manual price: small cut goes through, a big cut from the desk needs approval', async () => {
    const desk = await login(t.app, 'desk')
    const ok = (await desk('POST', '/api/members/m_035/renew', { planId: 'p_monthly', months: 1, customPrice: 3300, method: 'cash' })).json()
    assert.equal(ok.payment.amount, 3300)
    assert.equal(ok.payment.price, 3500)
    const big = (await desk('POST', '/api/members/m_036/renew', { planId: 'p_monthly', months: 1, customPrice: 2000, method: 'cash' })).json()
    assert.equal(big.approval.status, 'pending')
    const higher = (await desk('POST', '/api/members/m_037/renew', { planId: 'p_monthly', months: 1, customPrice: 4000, method: 'cash' })).json()
    assert.equal(higher.payment.amount, 4000)
    const neg = await desk('POST', '/api/members/m_037/renew', { planId: 'p_monthly', customPrice: -5, method: 'cash' })
    assert.equal(neg.statusCode, 400)
  })

  test('a discounted renewal keeps its length when the owner approves it later', async () => {
    const desk = await login(t.app, 'desk')
    const req = (await desk('POST', '/api/members/m_034/renew', { planId: 'p_monthly', months: 2, extraDays: 7, discountPct: 20, method: 'cash' })).json()
    assert.equal(req.approval.status, 'pending')
    const owner = await login(t.app, 'owner')
    const done = (await owner('POST', `/api/approvals/${req.approval.id}/decide`, { approve: true })).json()
    assert.equal(done.result.amount, 5600, '2 × 3500 − 20%')
  })
})

describe('QR card and member page', () => {
  const pick = async () => {
    const [m] = await t.db.query(
      `select id, pay_token, card_code from members where end_date >= current_date + 20 and start_date <= current_date
       and freeze_until is null and balance_due = 0 order by code desc limit 1`,
    )
    return m
  }

  test('every member has a card code; scanning it checks the right member in', async () => {
    const [{ n }] = await t.db.query('select count(*)::int as n from members where card_code is null or length(card_code) <> 12')
    assert.equal(n, 0)
    const m = await pick()
    const desk = await login(t.app, 'desk')
    const res = (await desk('POST', '/api/checkins', { code: `fgc-${m.card_code.toLowerCase()}`, device: 'Front desk QR' })).json()
    assert.equal(res.member.id, m.id)
    const bad = await desk('POST', '/api/checkins', { code: 'FGC-000000000000' })
    assert.equal(bad.statusCode, 404)
  })

  test('member page shows card, days left, visits and receipts; no staff data', async () => {
    const m = await pick()
    const res = await t.app.inject({ method: 'GET', url: `/api/public/me/${m.pay_token}` })
    assert.equal(res.statusCode, 200)
    const d = res.json()
    assert.equal(d.member.card, `FGC-${m.card_code}`)
    assert.ok(d.member.daysLeft >= 20)
    assert.ok(Array.isArray(d.receipts) && Array.isArray(d.visitDays))
    assert.ok(['quiet', 'normal', 'busy'].includes(d.crowd.level))
    assert.equal(d.member.phone, undefined, 'no personal details beyond the member’s own card')
    assert.equal((await t.app.inject({ method: 'GET', url: '/api/public/me/not-a-real-token' })).statusCode, 404)
  })

  test('member can freeze once from their page; within the limit it applies at once', async () => {
    const m = await pick()
    const [before] = await t.db.query('select end_date from members where id = $1', [m.id])
    const url = `/api/public/me/${m.pay_token}/freeze`
    assert.equal((await t.app.inject({ method: 'POST', url, payload: { days: 7 } })).statusCode, 400, 'reason required')
    const ok = await t.app.inject({ method: 'POST', url, payload: { days: 7, reason: 'Travel' } })
    assert.equal(ok.json().status, 'applied')
    const [after] = await t.db.query('select end_date from members where id = $1', [m.id])
    assert.equal(Math.round((Date.parse(after.end_date) - Date.parse(before.end_date)) / 86400000), 7)
    assert.equal((await t.app.inject({ method: 'POST', url, payload: { days: 7, reason: 'Again' } })).statusCode, 400)
  })

  test('a new card disables the old QR code and the old link', async () => {
    const m = await pick()
    const owner = await login(t.app, 'owner')
    const { cardCode } = (await owner('POST', `/api/members/${m.id}/card/reissue`)).json()
    assert.notEqual(cardCode, m.card_code)
    assert.equal((await owner('POST', '/api/checkins', { code: `FGC-${m.card_code}` })).statusCode, 404)
    assert.equal((await t.app.inject({ method: 'GET', url: `/api/public/me/${m.pay_token}` })).statusCode, 404)
    const sent = (await owner('POST', `/api/members/${m.id}/card/send`)).json()
    assert.match(sent.message.text, /#\/me\//)
  })
})

describe('AD and BS calendar', () => {
  test('conversion matches known dates both ways', async () => {
    const { adToBS, bsToAD, fmtBS, bsMonthDays } = await import('../../src/lib/utils.js')
    assert.deepEqual(adToBS('2024-04-13'), { year: 2081, month: 0, date: 1 }) // 1 Baisakh 2081
    assert.equal(fmtBS('2026-12-23'), '08 Poush 2083')
    assert.equal(bsToAD(2083, 8, 1), '2026-12-16')
    assert.equal(bsToAD(2083, 12, 1), bsToAD(2084, 0, 1), 'month 12 rolls into the next year')
    assert.ok(bsMonthDays(2083, 0) >= 29 && bsMonthDays(2083, 0) <= 32)
  })

  test('calendar setting: only both, ad or bs', async () => {
    const owner = await login(t.app, 'owner')
    assert.equal((await owner('PUT', '/api/settings', { calendar: 'lunar' })).statusCode, 400)
    assert.equal((await owner('PUT', '/api/settings', { calendar: 'bs' })).statusCode, 200)
    assert.equal((await owner('GET', '/api/settings')).json().settings.calendar, 'bs')
    await owner('PUT', '/api/settings', { calendar: 'both' })
  })
})

describe('door access (Workflow 5)', () => {
  test('valid member is let in; a second scan minutes later is flagged', async () => {
    await t.db.query(`delete from checkins where member_id = 'm_020'`)
    const api = await login(t.app, 'desk')
    const first = (await api('POST', '/api/checkins', { memberId: 'm_020' })).json()
    assert.equal(first.ok, true, first.reason)
    const second = (await api('POST', '/api/checkins', { memberId: 'm_020' })).json()
    assert.equal(second.ok, false)
    assert.equal(second.flag, 'sharing')
  })

  test('expired, frozen and long-unpaid members are refused', async () => {
    const api = await login(t.app, 'desk')
    for (const [id, words] of [['m_009', /expired/], ['m_011', /frozen/], ['m_012', /dues/]]) {
      const r = (await api('POST', '/api/checkins', { memberId: id })).json()
      assert.equal(r.ok, false, id)
      assert.match(r.reason, words)
    }
  })

  test('door controller needs its device key', async () => {
    const bad = await t.app.inject({ method: 'POST', url: '/api/door/scan', headers: { 'x-device-key': 'nope' }, payload: { code: 'FG-1009' } })
    assert.equal(bad.statusCode, 401)
    const ok = await t.app.inject({ method: 'POST', url: '/api/door/scan', headers: { 'x-device-key': t.config.doorDeviceKey }, payload: { code: 'FG-1009' } })
    assert.equal(ok.json().open, false)
  })
})

describe('approvals (Workflow 7)', () => {
  test('desk discount above the limit waits; owner approval applies it', async () => {
    const desk = await login(t.app, 'desk')
    const [before] = await t.db.query(`select end_date from members where id = 'm_030'`)
    const req = (await desk('POST', '/api/members/m_030/renew', { planId: 'p_monthly', discountPct: 25, method: 'cash' })).json()
    assert.equal(req.approval.status, 'pending')
    assert.equal(req.payment, null)
    const [still] = await t.db.query(`select end_date from members where id = 'm_030'`)
    assert.equal(still.end_date, before.end_date, 'nothing applied before approval')

    const owner = await login(t.app, 'owner')
    assert.equal((await desk('POST', `/api/approvals/${req.approval.id}/decide`, { approve: true })).statusCode, 403)
    const done = (await owner('POST', `/api/approvals/${req.approval.id}/decide`, { approve: true })).json()
    assert.equal(done.approval.status, 'approved')
    assert.equal(done.result.discountPct, 25)
    assert.equal(done.result.amount, 2625)
    const [after] = await t.db.query(`select end_date from members where id = 'm_030'`)
    assert.ok(after.end_date > before.end_date)
  })

  test('small discount is approved automatically', async () => {
    const desk = await login(t.app, 'desk')
    const r = (await desk('POST', '/api/members/m_031/renew', { planId: 'p_monthly', promo: 'FRIEND5' })).json()
    assert.equal(r.approval.status, 'auto')
    assert.equal(r.payment.amount, 3325)
  })
})

describe('payment link â†’ webhook â†’ access (Workflow 3)', () => {
  test('signed webhook renews once; replays and bad signatures do nothing', async () => {
    const [{ pay_token: token }] = await t.db.query(`select pay_token from members where id = 'm_009'`)
    const page = await t.app.inject({ method: 'GET', url: `/api/public/pay/${token}` })
    assert.equal(page.json().member.status, 'expired')
    assert.equal(page.json().member.payToken, undefined)

    const co = (await t.app.inject({ method: 'POST', url: `/api/public/pay/${token}/checkout`, payload: { purpose: 'renew', planId: 'p_monthly', method: 'esewa' } })).json()
    assert.match(co.checkoutUrl, /mock-gateway\/checkout/)

    const raw = JSON.stringify({ type: 'payment.succeeded', intentId: co.intentId, amount: co.amount, gatewayRef: 'GW-1' })
    const forged = await t.app.inject({ method: 'POST', url: '/api/webhooks/payments/mock', headers: { 'content-type': 'application/json', 'x-signature': 'ab'.repeat(32) }, payload: raw })
    assert.equal(forged.statusCode, 401)

    const send = () => t.app.inject({ method: 'POST', url: '/api/webhooks/payments/mock', headers: { 'content-type': 'application/json', 'x-signature': t.app.gateway.sign(raw) }, payload: raw })
    assert.equal((await send()).json().ok, true)
    assert.equal((await send()).json().duplicate, true)

    const pays = await t.db.query(`select * from payments where member_id = 'm_009' and gateway_ref = 'GW-1'`)
    assert.equal(pays.length, 1)
    assert.equal(pays[0].taken_by, 'Online payment link')

    const desk = await login(t.app, 'desk')
    const entry = (await desk('POST', '/api/checkins', { memberId: 'm_009' })).json()
    assert.equal(entry.ok, true, 'payment restored door access')
  })

  test('mock checkout page completes the loop through the webhook', async () => {
    const [{ pay_token: token }] = await t.db.query(`select pay_token from members where id = 'm_012'`)
    const co = (await t.app.inject({ method: 'POST', url: `/api/public/pay/${token}/checkout`, payload: { purpose: 'dues', method: 'khalti' } })).json()
    assert.equal(co.amount, 1500)
    const res = await t.app.inject({ method: 'POST', url: `/mock-gateway/checkout/${co.intentId}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'outcome=success' })
    assert.match(res.body, /Payment received/)
    const [m] = await t.db.query(`select balance_due, due_since from members where id = 'm_012'`)
    assert.equal(m.balance_due, 0)
    assert.equal(m.due_since, null)
  })

  test('failed payment is recorded and the member gets a retry link', async () => {
    const [{ pay_token: token }] = await t.db.query(`select pay_token from members where id = 'm_008'`)
    const co = (await t.app.inject({ method: 'POST', url: `/api/public/pay/${token}/checkout`, payload: { purpose: 'renew', planId: 'p_monthly', method: 'card' } })).json()
    await t.app.inject({ method: 'POST', url: `/mock-gateway/checkout/${co.intentId}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'outcome=fail' })
    const [p] = await t.db.query(`select status from payments where member_id = 'm_008' order by at desc limit 1`)
    assert.equal(p.status, 'failed')
    const msgs = await t.db.query(`select template from messages where member_id = 'm_008' and template = 'failedPayment'`)
    assert.ok(msgs.length >= 1)
  })
})

describe('scheduler (section 5)', () => {
  test('reminders go out at 7/3/1 days and never twice', async () => {
    const r1 = await runJob(t.db, t.config, 'gym_main', 'messages')
    assert.ok(r1.reminders >= 3, JSON.stringify(r1))
    const keys = (await t.db.query(`select dedupe_key from messages where template = 'reminder'`)).map((x) => x.dedupe_key)
    for (const id of ['m_001', 'm_002', 'm_003']) assert.ok(keys.some((k) => k.startsWith(`rem-${id}-`)), id)
    assert.equal(await runJob(t.db, t.config, 'gym_main', 'messages'), null, 'already ran today')
    const r2 = await runJob(t.db, t.config, 'gym_main', 'messages', { force: true })
    assert.equal(r2.reminders, 0, 'forced re-run sends no duplicates')
  })

  test('status job locks out members whose grace period ended', async () => {
    const r = await runJob(t.db, t.config, 'gym_main', 'status')
    assert.ok(r.statusChanges >= 1)
    // m_007 ended 3 days ago: yesterday it was in its 2-day grace period, today it is expired
    const [m] = await t.db.query(`select last_status from members where id = 'm_007'`)
    assert.equal(m.last_status, 'expired')
  })

  test('outbox delivers queued messages', async () => {
    const delivered = await deliverOutbox(t.db, t.config, t.app.messenger)
    assert.ok(delivered > 0)
    const [{ n }] = await t.db.query(`select count(*)::int as n from messages where status = 'queued' and kind <> 'marketing'`)
    assert.equal(n, 0)
  })

  test('failed WhatsApp falls back to SMS', async () => {
    const [m] = await t.db.query(`select id, phone from members where id = 'm_020'`)
    await t.db.query(`insert into messages (id, gym_id, member_id, template, kind, channel, recipient, text, status) values ('msg_fb', 'gym_main', $1, 'reminder', 'billing', 'whatsapp', $2, 'hi', 'queued')`, [m.id, m.phone])
    const failing = { send: async ({ channel }) => (channel === 'whatsapp' ? { ok: false, error: 'down' } : { ok: true, ref: 'sms-1' }) }
    await deliverOutbox(t.db, t.config, failing)
    await deliverOutbox(t.db, t.config, failing)
    const [row] = await t.db.query(`select channel, status from messages where id = 'msg_fb'`)
    assert.deepEqual(row, { channel: 'sms', status: 'delivered' })
  })

  test('opted-out members get no marketing', async () => {
    const owner = await login(t.app, 'owner')
    const r = (await owner('POST', '/api/messages/broadcast', { segment: 'lost', text: 'Hi {name}' })).json()
    assert.ok(r.targets >= 1)
    const optedOut = await t.db.query(`select status from messages where template = 'broadcast' and member_id in (select id from members where opt_out)`)
    for (const m of optedOut) assert.equal(m.status, 'skipped')
  })
})

describe('screen snapshot', () => {
  test('owner gets everything; desk gets no audit log or expected cash', async () => {
    const owner = await login(t.app, 'owner')
    const o = (await owner('GET', '/api/snapshot')).json()
    assert.ok(o.members.length >= 40)
    assert.ok(o.audit.length > 0)
    assert.match(o.members[0].payToken, /\w{10,}/)
    assert.equal(typeof o.members[0].waiverSigned, 'boolean')
    const paid = o.payments.find((p) => p.kind === 'membership' && p.status === 'paid')
    assert.ok(paid.period?.start, 'payments carry their period')

    const desk = await login(t.app, 'desk')
    const d = (await desk('GET', '/api/snapshot')).json()
    assert.equal(d.audit.length, 0)
    for (const c of d.dayCloses) assert.equal(c.expected, undefined)
  })

  test('broadcast to members picked on screen', async () => {
    const owner = await login(t.app, 'owner')
    const r = (await owner('POST', '/api/messages/broadcast', { memberIds: ['m_021', 'm_022'], label: 'Birthday this month', text: 'Happy month {name}' })).json()
    assert.equal(r.targets, 2)
  })
})

describe('money controls', () => {
  test('day close hides the expected cash from staff and flags a mismatch', async () => {
    const desk = await login(t.app, 'desk')
    const r = (await desk('POST', '/api/day-closes', { counted: 1 })).json()
    assert.equal(r.expected, undefined)
    const owner = await login(t.app, 'owner')
    const list = (await owner('GET', '/api/day-closes')).json()
    assert.equal(typeof list.expectedToday, 'number')
    const alerts = (await owner('GET', '/api/dashboard')).json().alerts.map((a) => a.id)
    if (list.expectedToday !== 1) assert.ok(alerts.includes('cash'))
  })

  test('refund above the limit needs the owner', async () => {
    const [p] = await t.db.query(`select id, amount from payments where status = 'paid' and kind = 'membership' and amount > 3000 limit 1`)
    const desk = await login(t.app, 'desk')
    const r = (await desk('POST', `/api/payments/${p.id}/refund`, { amount: 3000, reason: 'Moved city' })).json()
    assert.equal(r.approval.status, 'pending')
    const small = (await desk('POST', `/api/payments/${p.id}/refund`, { amount: 500, reason: 'Double charge' })).json()
    assert.equal(small.approval.status, 'auto')
    const [after] = await t.db.query('select refunded from payments where id = $1', [p.id])
    assert.equal(after.refunded, 500)
  })

  test('every money action is in the audit log', async () => {
    const owner = await login(t.app, 'owner')
    const log = (await owner('GET', '/api/audit?limit=500')).json().map((a) => a.action)
    for (const a of ['Membership renewed', 'Dues collected', 'Refund issued', 'Discount request approved', 'Payment failed']) assert.ok(log.includes(a), a)
  })

  test('reset brings back the demo data and keeps staff logins', async () => {
    const owner = await login(t.app, 'owner')
    const desk = await login(t.app, 'desk')
    assert.equal((await desk('POST', '/api/dev/reset')).statusCode, 403)
    assert.equal((await owner('POST', '/api/dev/reset')).statusCode, 200)
    const [{ n }] = await t.db.query('select count(*)::int as n from members')
    assert.equal(n, 40)
    await login(t.app, 'owner')
  })
})
