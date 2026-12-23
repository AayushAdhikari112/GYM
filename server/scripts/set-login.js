// Sets a staff member's login id and password.
// Usage (from server/):  node --env-file-if-exists=.env scripts/set-login.js <role> <login> <password>
// Example:               node --env-file-if-exists=.env scripts/set-login.js owner admin admin123
// Stop the API server first when using the built-in database.
import { connect } from '../src/db.js'
import { hashPassword } from '../src/lib.js'

const [role, login, password] = process.argv.slice(2)
if (!role || !login || !password) {
  console.error('Usage: node scripts/set-login.js <role> <login> <password>')
  process.exit(1)
}

const db = await connect({ url: process.env.DATABASE_URL, dataDir: process.env.PGLITE_DIR || './data/pglite' })
const rows = await db.query(
  `update staff set email = $1, password_hash = $2, failed_logins = 0, locked_until = null
   where id = (select id from staff where role = $3 and active order by created_at limit 1)
   returning name, role`,
  [login.trim().toLowerCase(), await hashPassword(password), role],
)
console.log(rows.length ? `Updated ${rows[0].name} (${rows[0].role}): login "${login}"` : `No active ${role} account found`)
await db.close()
