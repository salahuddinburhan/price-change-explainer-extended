// Supplier -> item manager -> SAP export -> procurement. Scoping, double submission, large change, audit immutability.
import { beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allowedItems, createSapExport, createSubmission, decide, displayStatus, latestPrice, managerQueue, supplierHistory } from '../../server/utils/workflow'
import { login, MAX_FAILED } from '../../server/utils/accounts'
import { compareProduct } from '../../server/utils/comparison'
import { addDays, todayMyt } from '../../shared/utils/dates'
import { importedDb, people, SOON, sub } from './helpers'
import type { Db } from '../../server/db/client'

let db: Db
let p: Awaited<ReturnType<typeof people>>
beforeEach(async () => { db = await importedDb(); p = await people(db) })
const count = (sql: string) => (db.$client.prepare(sql).get() as { n: number }).n

describe('supplier scoping', () => {
  it('a supplier sees and submits only items they supply', () => {
    const ids = allowedItems(db, '100011').map(i => i.materialId)
    expect(ids).toContain('100018')
    expect(ids).not.toContain('100015') // supplied by Bintang, not Dongguan
    expect(() => createSubmission(db, p.dongguan, '100011', sub({ materialId: '100015', currency: 'MYR' }), 30)).toThrow(/items you supply/)
    expect(count('SELECT count(*) n FROM submissions')).toBe(0)
  })
  it('history shows only the supplier\'s own submissions', () => {
    createSubmission(db, p.dongguan, '100011', sub(), 30)
    createSubmission(db, p.bintang, '100003', sub({ price: '10.50', currency: 'MYR' }), 30)
    expect(supplierHistory(db, '100011').map(h => h.materialId)).toEqual(['100018'])
    expect(supplierHistory(db, '100003')).toHaveLength(1)
  })
})

describe('submission rules', () => {
  it('records % change against the latest SAP price, in MYR per unit', () => {
    expect(latestPrice(db, '100011', '100018', SOON)).toMatchObject({ price: '2.46', currency: 'USD', source: expect.stringMatching(/^SAP/) })
    const { submission } = createSubmission(db, p.dongguan, '100011', sub({ price: '2.95' }), 30)
    expect(submission.changePct).toBe('19.92')
    expect(submission.flaggedLargeChange).toBe(false)
    expect(submission.status).toBe('pending')
  })
  it('flags a large change for the item manager', () => {
    const { submission } = createSubmission(db, p.dongguan, '100011', sub({ price: '13.87' }), 30)
    expect(Number(submission.changePct)).toBeGreaterThan(30)
    expect(submission.flaggedLargeChange).toBe(true)
    expect(managerQueue(db)[0]).toMatchObject({ id: submission.id, flagged: true, direction: 'up' })
  })
  it('blocks a double submission (same item and date while pending), but a retry with the same key is harmless', () => {
    const first = sub()
    createSubmission(db, p.dongguan, '100011', first, 30)
    expect(createSubmission(db, p.dongguan, '100011', first, 30).duplicate).toBe(true)
    expect(() => createSubmission(db, p.dongguan, '100011', sub(), 30)).toThrow(/already have a pending/)
    expect(count('SELECT count(*) n FROM submissions')).toBe(1)
  })
  it('refuses past dates and dates more than two years ahead (Malaysia calendar)', () => {
    expect(() => createSubmission(db, p.dongguan, '100011', sub({ effectiveDate: addDays(todayMyt(), -1) }), 30)).toThrow(/past/)
    expect(() => createSubmission(db, p.dongguan, '100011', sub({ effectiveDate: addDays(todayMyt(), 800) }), 30)).toThrow(/two years/)
  })
  it('notifies the item managers (outbox)', () => {
    createSubmission(db, p.dongguan, '100011', sub(), 30)
    expect(count(`SELECT count(*) n FROM outbox WHERE to_email='manager@test.local'`)).toBe(1)
  })
})

describe('approval flow', () => {
  it('pending -> approved -> effective, and the re-costed product uses the approved price', () => {
    const { submission } = createSubmission(db, p.dongguan, '100011', sub({ price: '2.95' }), 30)
    const before = compareProduct(db, '200012', SOON)
    expect(before.submissionsApplied).toBe(0)
    decide(db, p.manager, { submissionId: submission.id, decision: 'approved', reason: '' })
    expect(supplierHistory(db, '100011')[0]!.status).toBe('approved')
    expect(displayStatus({ status: 'approved', effectiveDate: SOON, inSapAt: null }, SOON)).toBe('effective')
    const after = compareProduct(db, '200012', SOON)
    expect(after.submissionsApplied).toBe(1)
    expect(Number(after.totals.recost)).toBeGreaterThan(Number(before.totals.recost))
    const line = after.items.find(i => i.materialId === '100018')!
    expect(line.sourceIds).toContain(`SUB-${submission.id}`)
    expect(latestPrice(db, '100011', '100018', SOON)).toMatchObject({ price: '2.95', source: expect.stringMatching(/ubmission/) })
  })
  it('a rejection keeps the old price, needs a reason, and tells the supplier', () => {
    const { submission } = createSubmission(db, p.dongguan, '100011', sub(), 30)
    decide(db, p.manager, { submissionId: submission.id, decision: 'rejected', reason: 'No evidence of the steel increase' })
    const h = supplierHistory(db, '100011')[0]!
    expect(h).toMatchObject({ status: 'rejected', decisionReason: 'No evidence of the steel increase' })
    expect(latestPrice(db, '100011', '100018', SOON)!.price).toBe('2.46')
    expect(count(`SELECT count(*) n FROM outbox WHERE to_email='dongguan@test.local'`)).toBe(1)
  })
  it('a decision is final', () => {
    const { submission } = createSubmission(db, p.dongguan, '100011', sub(), 30)
    decide(db, p.manager, { submissionId: submission.id, decision: 'approved', reason: '' })
    expect(() => decide(db, p.manager, { submissionId: submission.id, decision: 'rejected', reason: 'changed my mind' })).toThrow(/already approved/)
    expect(() => db.$client.prepare(`UPDATE submissions SET status='pending' WHERE id=?`).run(submission.id)).toThrow()
    expect(() => db.$client.prepare(`UPDATE submissions SET price='1' WHERE id=?`).run(submission.id)).toThrow()
  })
  it('exports approved prices for SAP in SAP\'s CSV format', () => {
    const { submission } = createSubmission(db, p.dongguan, '100011', sub({ price: '2.95', reason: 'Steel up; see "mill" notice' }), 30)
    decide(db, p.manager, { submissionId: submission.id, decision: 'approved', reason: '' })
    const dir = mkdtempSync(join(tmpdir(), 'pce-'))
    const r = createSapExport(db, p.manager, dir)
    const csv = readFileSync(join(dir, r.fileName), 'utf8').split('\r\n')
    expect(r.fileName).toMatch(/^SAP_PRICE_UPDATE_\d{8}\.csv$/)
    expect(csv[0]).toBe('Vendor;Material;Net price;Crcy;Per;Valid from;Submission;Reason')
    expect(csv[1]).toMatch(/^0000100011;000000000000100018;2,95;USD;1;\d\d\.\d\d\.\d{4};\d+;Steel up/)
  })
})

describe('audit log', () => {
  it('records every change with who, when, old and new value, and cannot be edited or deleted', () => {
    const { submission } = createSubmission(db, p.dongguan, '100011', sub({ price: '2.95' }), 30)
    decide(db, p.manager, { submissionId: submission.id, decision: 'approved', reason: '' })
    const rows = db.$client.prepare(`SELECT action, user_email, old_value, new_value FROM audit_log WHERE entity IN ('submission','item_price') ORDER BY id`).all() as { action: string, user_email: string, old_value: string, new_value: string }[]
    expect(rows.map(r => r.action)).toEqual(['submission.created', 'submission.approved', 'price.changed'])
    const changed = rows[2]!
    expect(changed.user_email).toBe('manager@test.local')
    expect(JSON.parse(changed.old_value)).toMatchObject({ price: '2.46' })
    expect(JSON.parse(changed.new_value)).toMatchObject({ price: '2.95' })
    expect(() => db.$client.prepare(`UPDATE audit_log SET user_email='x'`).run()).toThrow(/append-only/)
    expect(() => db.$client.prepare(`DELETE FROM audit_log`).run()).toThrow(/append-only/)
  })
})

describe('sign-in', () => {
  it('locks the account after repeated wrong passwords and audits it', async () => {
    for (let i = 0; i < MAX_FAILED; i++) expect((await login(db, {}, 'buyer@test.local', 'wrong password!!')).ok).toBe(false)
    const r = await login(db, {}, 'buyer@test.local', 'correct horse battery')
    expect(r).toMatchObject({ ok: false, locked: true })
    expect(count(`SELECT count(*) n FROM audit_log WHERE action='login.locked'`)).toBe(1)
  })
  it('gives the same message for an unknown email and a wrong password', async () => {
    const a = await login(db, {}, 'nobody@test.local', 'whatever password')
    const b = await login(db, {}, 'buyer@test.local', 'wrong password!!')
    expect(a.ok || b.ok).toBe(false)
    if (!a.ok && !b.ok) expect(a.message).toBe(b.message)
  })
})
