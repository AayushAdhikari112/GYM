# FORGE Gym — API server

Node + Fastify + PostgreSQL. It follows section 8 of the owner plan, with these differences:

| Plan | Here | Why |
|---|---|---|
| PostgreSQL | Real PostgreSQL when `DATABASE_URL` is set, otherwise embedded PostgreSQL (PGlite) under `data/` | No setup needed for development. Both run the same SQL. |
| Redis + BullMQ | In-process scheduler. Each job is claimed in the `job_runs` table, so it runs once per gym per day. Messages go through an outbox table. | Redis is not installed. A queue can replace it later without changing the jobs. |
| WhatsApp / gateway | Mock providers in `src/providers.js`: messages are logged, and a test checkout page sends HMAC-signed webhooks | Real eSewa / Khalti / Fonepay / WhatsApp Business adapters use the same interface. |

## Run

```powershell
cd server
copy .env.example .env   # then fill in the secrets and SEED_PASSWORD
npm install
npm run dev              # http://localhost:4000  (restarts on file changes)
npm test                 # 25 end-to-end tests on an in-memory database
```

On the first start the server creates the gym, the owner and desk accounts (with `SEED_PASSWORD`) and the same demo data as the front end.
To start again from scratch, stop the server and delete `data/`.

To use your PostgreSQL 18 server:
1. Create a database: `createdb forge_gym`.
2. Set `DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/forge_gym` in `.env`.
3. Start the server. Migrations run by themselves.

## What runs on its own (gym time zone, Asia/Kathmandu)

| Time | Job |
|---|---|
| 00:05 | Update statuses. Lock members whose grace period has ended and send the "expired" message. |
| 02:00 | JSON backup to `backups/` (keeps the last 14; password hashes are left out) |
| 09:00 | Renewal reminders (7/3/1 days), expiry day, win-back (3/7/30 days), dues (day 2, day 5, then weekly), inactivity (7/14 days), birthdays, failed-payment retries |
| 21:00 | Owner daily summary |
| every 15 s | Outbox: sends queued messages. If WhatsApp fails it falls back to SMS; a message is marked failed after 3 attempts. Marketing waits outside quiet hours. |

Every message has a de-duplication key, so restarts and re-runs never send anything twice.

## Main endpoints

- `GET /api/snapshot`: all the gym's data the screens show, in the shape `src/lib/engine.js` reads. It's filtered by role: desk staff get no audit log and no expected cash.
- `POST /api/dev/reset`: replaces the gym's data with demo data (owner only; turned off when `ALLOW_CLOCK_SIM=false`)

- `POST /api/auth/login`: an account locks for 15 minutes after 5 wrong passwords
- `GET /api/dashboard`: the owner's morning view. Money figures are left out for desk staff.
- `GET/POST /api/members`, `POST /api/members/:id/renew | dues | freeze | remind`: sign-up and payment happen in one step. A discount above the limit goes to the owner for approval.
- `POST /api/checkins` (desk) and `POST /api/door/scan` (door controller, `x-device-key` header)
- `GET /api/approvals`, `POST /api/approvals/:id/decide`: owner only
- `GET/POST /api/day-closes`: staff count the cash without seeing the expected total
- `GET /api/public/pay/:token`, `POST .../checkout`: the member's payment link
- `POST /api/webhooks/payments/:provider`: signature check, applied once even if the gateway sends it again, amount check
- `GET /api/exports/:kind` (CSV: members, payments, expenses, attendance, audit) and `GET /api/audit`: owner only
- `POST /api/dev/clock`: moves the gym's clock forward for testing (turned off when `ALLOW_CLOCK_SIM=false`)
