# FORGE — Gym Management System

This is a gym management system built from the *Gym Management System — Owner Plan*. It has two parts:
- a React dashboard for the owner and the front desk
- a Node/PostgreSQL server that runs the rules, the automatic jobs and the payments

## Run it

You need two terminals. In the first one, start the API server (http://localhost:4000):

```powershell
cd server
copy .env.example .env   # set SEED_PASSWORD (the demo staff password) and the secrets
npm install
npm run dev
```

In the second one, start the dashboard (http://localhost:5173):

```powershell
npm install
npm run dev
```

Sign in as `admin` (owner) or `desk@forgegym.np` (front desk), with the `SEED_PASSWORD` you set in `server/.env`. To change a login later, stop the API and run `node --env-file-if-exists=.env scripts/set-login.js <role> <login> <password>` in `server/`.
The dev server forwards `/api` to port 4000.

## What is where

| Folder | Contents |
|---|---|
| `src/pages`, `src/components` | Screens: dashboard, front desk, members, payments, attendance, approvals, automation, expenses, plans, reports, audit log, settings, and the member payment page |
| `src/lib/engine.js` | Business rules: statuses, grace, access, quotes, message templates. Both the screens and the server use them. |
| `src/lib/store.jsx`, `src/lib/api.js` | Load the gym's data from the server; every change is an API call |
| `server/` | API, database schema, scheduler, message outbox, payment webhooks and tests. See [server/README.md](server/README.md). |

## Tests

```powershell
cd server
npm test
```
