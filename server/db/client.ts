// Opens the SQLite database and applies the migrations in order (each in a transaction).
// Used by the server (server/utils/db.ts), the CLI scripts and the tests - no Nuxt imports here.
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as schema from './schema'

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database }
export interface Migration { name: string, sql: string }

export function openDatabase(path: string): Database.Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const sqlite = new Database(path)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  sqlite.pragma('synchronous = NORMAL')
  return sqlite
}

export function wrap(sqlite: Database.Database): Db {
  return drizzle(sqlite, { schema }) as Db
}

/** Read the .sql files of a folder (scripts and tests; the server reads its bundled copy). */
export function migrationsFromDir(dir: string): Migration[] {
  return readdirSync(dir).filter(f => f.endsWith('.sql')).sort()
    .map(name => ({ name, sql: readFileSync(join(dir, name), 'utf8') }))
}

/** Apply pending migrations. Returns the latest applied migration name (the schema version). */
export function migrate(sqlite: Database.Database, migrations: Migration[]): string {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`)
  const done = new Set(sqlite.prepare('SELECT name FROM schema_migrations').all().map(r => (r as { name: string }).name))
  for (const m of [...migrations].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(m.name)) continue
    sqlite.transaction(() => {
      sqlite.exec(m.sql)
      sqlite.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(m.name, new Date().toISOString())
    })()
  }
  return schemaVersion(sqlite)
}

export function schemaVersion(sqlite: Database.Database): string {
  const row = sqlite.prepare('SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1').get() as { name: string } | undefined
  return row?.name ?? 'none'
}

function resolveMigrationsDir(): string {
  try {
    return join(dirname(fileURLToPath(import.meta.url)), 'migrations')
  }
  catch {
    return join(process.cwd(), 'server/db/migrations')
  }
}

export const MIGRATIONS_DIR = resolveMigrationsDir()
