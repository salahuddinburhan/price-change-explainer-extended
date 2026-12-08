// The server's database handle. Opened once; migrations (bundled as server assets) run on start.
import type Database from 'better-sqlite3'
import { rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { migrate, openDatabase, schemaVersion, wrap, type Db, type Migration } from '../db/client'
import { useSettings } from './settings'
import { logger } from './logger'

let sqlite: Database.Database | null = null
let db: Db | null = null
let opening: Promise<Db> | null = null

export async function readAsset(base: string, key: string): Promise<string> {
  const storage = useStorage(`assets:${base}`)
  const raw = await storage.getItemRaw(key)
  if (raw === null || raw === undefined) throw new Error(`server asset ${base}/${key} not found`)
  if (typeof raw === 'string') return raw
  return Buffer.from(raw as Uint8Array).toString('utf8')
}

async function bundledMigrations(): Promise<Migration[]> {
  const keys = (await useStorage('assets:migrations').getKeys()).filter(k => k.endsWith('.sql'))
  return Promise.all(keys.map(async k => ({ name: k.split(':').pop()!, sql: await readAsset('migrations', k) })))
}

export function useDb(): Promise<Db> {
  if (db) return Promise.resolve(db)
  if (!opening) {
    opening = (async () => {
      const s = useSettings()
      sqlite = openDatabase(s.dbPath)
      const version = migrate(sqlite, await bundledMigrations())
      logger.info({ schema: version }, 'database ready')
      db = wrap(sqlite)
      if (s.dbPath !== ':memory:') writeFileSync(`${s.dbPath}.pid`, JSON.stringify({ pid: process.pid, host: hostname(), since: new Date().toISOString() }))
      return db
    })().catch((e) => { opening = null; throw e })
  }
  return opening
}

export function dbStatus(): { ok: boolean, schema: string } {
  try {
    if (!sqlite) return { ok: false, schema: 'not open' }
    sqlite.prepare('SELECT 1').get()
    return { ok: true, schema: schemaVersion(sqlite) }
  }
  catch { return { ok: false, schema: 'unknown' } }
}

export function closeDb() {
  try { rmSync(`${useSettings().dbPath}.pid`, { force: true }) } catch { /* ignore */ }
  if (sqlite) {
    try { sqlite.pragma('wal_checkpoint(TRUNCATE)') } catch { /* ignore */ }
    sqlite.close()
    logger.info('database closed')
  }
  sqlite = null
  db = null
  opening = null
}
