// Test helpers: a fresh in-memory database with the real migrations, filled by the real import job.
// Data: sample_data/ (3 products, in the repo, used by CI). Set PCE_TEST_EXPORT_DIR and
// PCE_TEST_COMPANY_DIR to run the same tests on the full legacy folders (12 products).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { MIGRATIONS_DIR, migrate, migrationsFromDir, openDatabase, wrap, type Db } from '../../server/db/client'
import { runImport } from '../../server/jobs/import'
import { createUser } from '../../server/utils/accounts'
import type { Actor } from '../../server/utils/audit'
import { addDays, todayMyt } from '../../shared/utils/dates'

export const ROOT = fileURLToPath(new URL('../..', import.meta.url))
export const EXPORT_DIR = process.env.PCE_TEST_EXPORT_DIR || join(ROOT, 'sample_data/exports')
export const COMPANY_DIR = process.env.PCE_TEST_COMPANY_DIR || join(ROOT, 'sample_data/company_files')
export const FULL_DATA = !!process.env.PCE_TEST_EXPORT_DIR
export const ALIASES = readFileSync(join(ROOT, 'server/data/supplier_aliases.csv'), 'utf8')
export const SYSTEM: Actor = { userId: null, email: 'test' }

export function emptyDb(): Db {
  const sqlite = openDatabase(':memory:')
  migrate(sqlite, migrationsFromDir(MIGRATIONS_DIR))
  return wrap(sqlite)
}

export async function importedDb(exportDir = EXPORT_DIR, companyDir = COMPANY_DIR): Promise<Db> {
  const db = emptyDb()
  const r = await runImport(db, { exportDir, companyDir, aliasCsv: ALIASES, actor: SYSTEM })
  if (r.status !== 'ok') throw new Error(r.error)
  return db
}

export async function people(db: Db) {
  const mk = async (email: string, role: 'supplier' | 'item_manager' | 'procurement' | 'admin', vendorId?: string) => {
    const r = await createUser(db, SYSTEM, { email, name: email, role, vendorId, password: 'correct horse battery' })
    return { userId: r.id, email } as Actor
  }
  return {
    dongguan: await mk('dongguan@test.local', 'supplier', '100011'),
    bintang: await mk('bintang@test.local', 'supplier', '100003'),
    manager: await mk('manager@test.local', 'item_manager'),
    buyer: await mk('buyer@test.local', 'procurement'),
    admin: await mk('admin@test.local', 'admin'),
  }
}

/** An effective date that is always valid (30 days from today, Malaysia time). */
export const SOON = addDays(todayMyt(), 30)

export const sub = (o: Partial<{ materialId: string, price: string, currency: 'MYR' | 'USD' | 'EUR' | 'CNY', per: 1 | 100 | 1000, effectiveDate: string, reason: string }> = {}) => ({
  materialId: '100018', price: '2.60', currency: 'USD' as const, per: 1 as const, effectiveDate: SOON,
  reason: 'Stainless steel wire up 6% at our mill since October', idempotencyKey: randomUUID(), ...o,
})
