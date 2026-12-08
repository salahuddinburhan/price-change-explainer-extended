// Shared bits of the command-line scripts: settings (same loader as the server) and the database.
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MIGRATIONS_DIR, migrate, migrationsFromDir, openDatabase, wrap } from '../server/db/client'
import { loadSettings } from '../server/utils/settings'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Load .env (if present) without overriding real environment variables. */
export function loadDotEnv() {
  try {
    for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*(#.*)?$/.exec(line)
      if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '')
    }
  }
  catch { /* no .env */ }
}

export function openDb() {
  loadDotEnv()
  const s = loadSettings()
  const sqlite = openDatabase(s.dbPath)
  migrate(sqlite, migrationsFromDir(MIGRATIONS_DIR))
  return { s, sqlite, db: wrap(sqlite) }
}

export const aliasCsv = () => readFileSync(join(ROOT, 'server/data/supplier_aliases.csv'), 'utf8')
