// Database access. Uses real PostgreSQL when DATABASE_URL is set,
// otherwise an embedded PostgreSQL (PGlite) so development needs no setup.
// Both speak the same SQL, so the code above this file does not care which one runs.
import { readdir, readFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

// keep DATE as 'YYYY-MM-DD' strings and BIGINT as numbers
const DATE_OID = 1082
const INT8_OID = 20
const NUMERIC_OID = 1700

export async function connect({ url = process.env.DATABASE_URL, dataDir = process.env.PGLITE_DIR } = {}) {
  if (url) {
    const pg = (await import('pg')).default
    pg.types.setTypeParser(DATE_OID, (v) => v)
    pg.types.setTypeParser(INT8_OID, (v) => Number(v))
    pg.types.setTypeParser(NUMERIC_OID, (v) => Number(v))
    const pool = new pg.Pool({ connectionString: url, max: 10 })
    const run = (client) => async (text, params = []) => (await client.query(text, params)).rows
    return {
      kind: 'postgres',
      query: run(pool),
      async tx(fn) {
        const client = await pool.connect()
        try {
          await client.query('BEGIN')
          const out = await fn(run(client))
          await client.query('COMMIT')
          return out
        } catch (e) {
          await client.query('ROLLBACK')
          throw e
        } finally {
          client.release()
        }
      },
      exec: (sql) => pool.query(sql),
      close: () => pool.end(),
    }
  }

  const { PGlite } = await import('@electric-sql/pglite')
  const dir = dataDir === 'memory' || !dataDir ? undefined : path.resolve(dataDir)
  if (dir) await mkdir(dir, { recursive: true })
  const parsers = { [DATE_OID]: (v) => v, [INT8_OID]: (v) => Number(v), [NUMERIC_OID]: (v) => Number(v) }
  const db = new PGlite(dir, { parsers })
  await db.waitReady
  // PGlite runs one statement at a time; chain transactions so they never interleave
  let chain = Promise.resolve()
  // the constructor-level DATE parser is ignored by this PGlite version, so pass parsers per query
  const run = (target) => async (text, params = []) => (await target.query(text, params, { parsers })).rows
  return {
    kind: dir ? 'pglite' : 'pglite-memory',
    query: run(db),
    tx(fn) {
      const next = chain.then(() => db.transaction((t) => fn(run(t))))
      chain = next.catch(() => {})
      return next
    },
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
  }
}

export async function migrate(db) {
  await db.exec('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())')
  const done = new Set((await db.query('select name from schema_migrations')).map((r) => r.name))
  const dir = path.join(here, 'migrations')
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  const applied = []
  for (const f of files) {
    if (done.has(f)) continue
    const sql = await readFile(path.join(dir, f), 'utf8')
    await db.exec(sql)
    await db.query('insert into schema_migrations (name) values ($1)', [f])
    applied.push(f)
  }
  return applied
}
