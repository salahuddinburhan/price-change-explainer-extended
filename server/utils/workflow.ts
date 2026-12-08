// Submission workflow (PR-8): pending -> approved / rejected (with the item manager's reason) ->
// effective on its date (MYT) -> "in SAP" once a later SAP export contains it.
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from '../db/client'
import { decisions, itemLatestPrice, items, outbox, sapExportRows, sapExports, sapPrices, submissions, users, vendorItems, vendors } from '../db/schema'
import { D, normaliseDecimal, pctChange } from '../../shared/utils/money'
import { todayMyt, toSapDate, addDays } from '../../shared/utils/dates'
import type { SubmissionInput } from '../../shared/utils/schemas'
import { writeAudit, type Actor } from './audit'
import { AppError } from './errors'
import { fxOn, loadCostingData } from './costing'
import { isVagueReason } from '../jobs/parsers/remarks'
import { safeCell } from '../jobs/parsers/common'

export type DisplayStatus = 'pending' | 'approved' | 'rejected' | 'effective' | 'in SAP'
export function displayStatus(s: { status: string, effectiveDate: string, inSapAt: string | null }, today = todayMyt()): DisplayStatus {
  if (s.status !== 'approved') return s.status as DisplayStatus
  if (s.inSapAt) return 'in SAP'
  return s.effectiveDate <= today ? 'effective' : 'approved'
}

export function allowedItems(db: Db, vendorId: string) {
  return db.select({ materialId: items.materialId, description: items.description, baseUom: items.baseUom })
    .from(vendorItems).innerJoin(items, eq(items.materialId, vendorItems.materialId))
    .where(eq(vendorItems.vendorId, vendorId)).orderBy(asc(items.materialId)).all()
}

/** The price the supplier's new price is compared with: the latest approved one, else SAP's latest record. */
export function latestPrice(db: Db, vendorId: string, materialId: string, onDate: string): { price: string, currency: string, per: number, source: string, effectiveDate: string } | null {
  const approved = db.select().from(submissions).where(and(eq(submissions.vendorId, vendorId), eq(submissions.materialId, materialId), eq(submissions.status, 'approved')))
    .orderBy(desc(submissions.effectiveDate), desc(submissions.id)).all().find(s => s.effectiveDate <= onDate)
  const sapRows = db.select().from(sapPrices).where(and(eq(sapPrices.vendorId, vendorId), eq(sapPrices.materialId, materialId))).orderBy(desc(sapPrices.validFrom)).all()
  const sap = sapRows.find(r => r.validFrom <= onDate) ?? sapRows[sapRows.length - 1]
  if (approved && (!sap || approved.effectiveDate >= sap.validFrom)) return { price: approved.price, currency: approved.currency, per: approved.per, source: `approved submission ${approved.id}`, effectiveDate: approved.effectiveDate }
  if (sap) return { price: sap.netPrice, currency: sap.currency, per: sap.per, source: `SAP (${sap.sourceRef})`, effectiveDate: sap.validFrom }
  return null
}

function myrPerUnit(db: Db, price: string, currency: string, per: number, date: string) {
  return new D(price).div(per).times(fxOn(loadCostingData(db), currency, date))
}

function notify(db: Db, to: { id: number | null, email: string }[], subject: string, body: string, submissionId: number | null) {
  const at = new Date().toISOString()
  for (const u of to) db.insert(outbox).values({ at, toUserId: u.id, toEmail: u.email, subject, body, submissionId }).run()
}

export function createSubmission(db: Db, actor: Actor, vendorId: string, input: SubmissionInput, largeChangePct: number) {
  const dup = db.select().from(submissions).where(eq(submissions.idempotencyKey, input.idempotencyKey)).get()
  if (dup) {
    if (dup.vendorId !== vendorId) throw new AppError(409, 'This form was already used. Reload the page and try again.')
    return { submission: dup, duplicate: true }
  }
  if (!db.select().from(vendorItems).where(and(eq(vendorItems.vendorId, vendorId), eq(vendorItems.materialId, input.materialId))).get())
    throw new AppError(403, 'You can only submit prices for items you supply.')
  const today = todayMyt()
  if (input.effectiveDate < today) throw new AppError(400, `The effective date cannot be in the past (today is ${today}, Malaysia time).`, { field: 'effectiveDate' })
  if (input.effectiveDate > addDays(today, 730)) throw new AppError(400, 'The effective date must be within the next two years.', { field: 'effectiveDate' })
  if (db.select().from(submissions).where(and(eq(submissions.vendorId, vendorId), eq(submissions.materialId, input.materialId), eq(submissions.effectiveDate, input.effectiveDate), eq(submissions.status, 'pending'))).get())
    throw new AppError(409, 'You already have a pending submission for this item and date. Wait for the item manager\'s decision.')

  const price = normaliseDecimal(input.price)
  const prev = latestPrice(db, vendorId, input.materialId, input.effectiveDate)
  let changePct: string | null = null
  if (prev) {
    const pct = pctChange(myrPerUnit(db, prev.price, prev.currency, prev.per, input.effectiveDate), myrPerUnit(db, price, input.currency, input.per, input.effectiveDate))
    changePct = pct ? pct.toFixed(2) : null
  }
  const flagged = changePct !== null && new D(changePct).abs().gt(largeChangePct)
  const row = db.insert(submissions).values({
    vendorId, materialId: input.materialId, price, currency: input.currency, per: input.per, effectiveDate: input.effectiveDate,
    reason: input.reason, status: 'pending', previousPrice: prev?.price ?? null, previousCurrency: prev?.currency ?? null, previousPer: prev?.per ?? null,
    previousSource: prev?.source ?? null, changePct, flaggedLargeChange: flagged, idempotencyKey: input.idempotencyKey, submittedBy: actor.userId!,
    createdAt: new Date().toISOString(),
  }).returning().get()
  writeAudit(db, actor, 'submission.created', 'submission', row.id, {
    old: prev ? { price: prev.price, currency: prev.currency, per: prev.per } : null,
    new: { vendorId, materialId: row.materialId, price, currency: row.currency, per: row.per, effectiveDate: row.effectiveDate, changePct, flagged }, reason: row.reason,
  })
  const managers = db.select({ id: users.id, email: users.email }).from(users).where(and(eq(users.role, 'item_manager'), eq(users.status, 'active'))).all()
  notify(db, managers, `New price submission ${row.id}${flagged ? ' (large change)' : ''}`, `Vendor ${vendorId}, item ${row.materialId}: ${price} ${row.currency}/${row.per} from ${row.effectiveDate}. Open the queue to review it.`, row.id)
  return { submission: row, duplicate: false }
}

export function supplierHistory(db: Db, vendorId: string) {
  const rows = db.select({ s: submissions, itemName: items.description, d: decisions })
    .from(submissions).innerJoin(items, eq(items.materialId, submissions.materialId)).leftJoin(decisions, eq(decisions.submissionId, submissions.id))
    .where(eq(submissions.vendorId, vendorId)).orderBy(desc(submissions.createdAt), desc(submissions.id)).all()
  const today = todayMyt()
  return rows.map(({ s, itemName, d }) => ({
    id: s.id, materialId: s.materialId, itemName, price: s.price, currency: s.currency, per: s.per, effectiveDate: s.effectiveDate, reason: s.reason,
    createdAt: s.createdAt, status: displayStatus(s, today), changePct: s.changePct, flagged: s.flaggedLargeChange,
    decisionReason: d?.decision === 'rejected' ? d.reason : null, decidedAt: d?.decidedAt ?? null, inSapAt: s.inSapAt,
  }))
}

export function managerQueue(db: Db) {
  const rows = db.select({ s: submissions, itemName: items.description, vendorName: vendors.name }).from(submissions)
    .innerJoin(items, eq(items.materialId, submissions.materialId)).innerJoin(vendors, eq(vendors.vendorId, submissions.vendorId))
    .where(eq(submissions.status, 'pending')).orderBy(desc(submissions.flaggedLargeChange), asc(submissions.createdAt)).all()
  return rows.map(({ s, itemName, vendorName }) => ({
    id: s.id, vendorId: s.vendorId, vendorName, materialId: s.materialId, itemName, price: s.price, currency: s.currency, per: s.per,
    effectiveDate: s.effectiveDate, reason: s.reason, createdAt: s.createdAt, previousPrice: s.previousPrice, previousCurrency: s.previousCurrency,
    previousPer: s.previousPer, previousSource: s.previousSource, changePct: s.changePct, flagged: s.flaggedLargeChange, reasonLooksVague: isVagueReason(s.reason),
    direction: s.changePct === null ? 'new' : Number(s.changePct) > 0 ? 'up' : Number(s.changePct) < 0 ? 'down' : 'same',
  }))
}

export function markOpened(db: Db, id: number) {
  db.update(submissions).set({ firstOpenedAt: new Date().toISOString() }).where(and(eq(submissions.id, id), isNull(submissions.firstOpenedAt))).run()
}

export function decide(db: Db, actor: Actor, input: { submissionId: number, decision: 'approved' | 'rejected', reason: string, secondsSpent?: number, checklist?: Record<string, boolean> }) {
  return db.$client.transaction(() => {
    const s = db.select().from(submissions).where(eq(submissions.id, input.submissionId)).get()
    if (!s) throw new AppError(404, 'Submission not found.')
    if (s.status !== 'pending') throw new AppError(409, `This submission was already ${s.status}.`)
    const now = new Date().toISOString()
    const secs = input.secondsSpent ?? (s.firstOpenedAt ? Math.round((Date.now() - Date.parse(s.firstOpenedAt)) / 1000) : null)
    db.insert(decisions).values({ submissionId: s.id, decidedBy: actor.userId!, decision: input.decision, reason: input.reason, checklist: JSON.stringify(input.checklist ?? {}), secondsSpent: secs, decidedAt: now }).run()
    db.update(submissions).set({ status: input.decision }).where(eq(submissions.id, s.id)).run()
    writeAudit(db, actor, input.decision === 'approved' ? 'submission.approved' : 'submission.rejected', 'submission', s.id,
      { old: { status: 'pending' }, new: { status: input.decision, secondsSpent: secs }, reason: input.reason || null })
    if (input.decision === 'approved') {
      const cur = db.select().from(itemLatestPrice).where(and(eq(itemLatestPrice.vendorId, s.vendorId), eq(itemLatestPrice.materialId, s.materialId))).get()
      if (!cur || s.effectiveDate >= cur.effectiveDate) {
        const vals = { submissionId: s.id, price: s.price, currency: s.currency, per: s.per, effectiveDate: s.effectiveDate, reason: s.reason, updatedAt: now }
        db.insert(itemLatestPrice).values({ vendorId: s.vendorId, materialId: s.materialId, ...vals })
          .onConflictDoUpdate({ target: [itemLatestPrice.vendorId, itemLatestPrice.materialId], set: vals }).run()
      }
      writeAudit(db, actor, 'price.changed', 'item_price', `${s.vendorId}/${s.materialId}`, {
        old: s.previousPrice ? { price: s.previousPrice, currency: s.previousCurrency, per: s.previousPer } : (cur ? { price: cur.price, currency: cur.currency, per: cur.per } : null),
        new: { price: s.price, currency: s.currency, per: s.per, effectiveDate: s.effectiveDate, submissionId: s.id }, reason: s.reason,
      })
    }
    const suppliers = db.select({ id: users.id, email: users.email }).from(users).where(and(eq(users.vendorId, s.vendorId), eq(users.status, 'active'))).all()
    notify(db, suppliers, `Your price submission ${s.id} was ${input.decision}`,
      input.decision === 'approved' ? `Item ${s.materialId}: ${s.price} ${s.currency}/${s.per} takes effect on ${s.effectiveDate}.` : `Item ${s.materialId}: rejected. Reason: ${input.reason}`, s.id)
    return { id: s.id, status: input.decision }
  })()
}

/** Approved prices not yet in SAP, as SAP_PRICE_UPDATE_<date>.csv for the item manager to key in. */
export function createSapExport(db: Db, actor: Actor, outDir: string) {
  const rows = db.select().from(submissions).where(and(eq(submissions.status, 'approved'), isNull(submissions.inSapAt)))
    .orderBy(asc(submissions.vendorId), asc(submissions.materialId), asc(submissions.effectiveDate)).all()
  if (!rows.length) throw new AppError(400, 'There are no approved prices waiting for SAP.')
  const eu = (s: string) => {
    const [i, f = ''] = new D(s).toFixed().split('.')
    return f ? `${i},${f}` : i!
  }
  const header = 'Vendor;Material;Net price;Crcy;Per;Valid from;Submission;Reason'
  const lines = rows.map(s => [s.vendorId.padStart(10, '0'), s.materialId.padStart(18, '0'), eu(s.price), s.currency, s.per === 1 ? '1' : s.per.toLocaleString('de-DE'), toSapDate(s.effectiveDate), String(s.id), safeCell(s.reason.replace(/[;\r\n]+/g, ' '))].join(';'))
  const content = `${[header, ...lines].join('\r\n')}\r\n`
  const day = todayMyt().replace(/-/g, '')
  mkdirSync(outDir, { recursive: true })
  let name = `SAP_PRICE_UPDATE_${day}.csv`
  for (let n = 2; existsSync(join(outDir, name)); n++) name = `SAP_PRICE_UPDATE_${day}_${n}.csv`
  writeFileSync(join(outDir, name), content, 'utf8')
  return db.$client.transaction(() => {
    const ex = db.insert(sapExports).values({ fileName: name, rows: rows.length, content, createdBy: actor.userId!, createdAt: new Date().toISOString() }).returning().get()
    for (const s of rows) db.insert(sapExportRows).values({ exportId: ex.id, submissionId: s.id }).run()
    writeAudit(db, actor, 'sap_export.created', 'sap_export', ex.id, { new: { file: name, rows: rows.length, submissions: rows.map(r => r.id) } })
    return { id: ex.id, fileName: name, rows: rows.length }
  })()
}

export function exportList(db: Db) {
  const waiting = db.select({ s: submissions, itemName: items.description, vendorName: vendors.name }).from(submissions)
    .innerJoin(items, eq(items.materialId, submissions.materialId)).innerJoin(vendors, eq(vendors.vendorId, submissions.vendorId))
    .where(and(eq(submissions.status, 'approved'), isNull(submissions.inSapAt))).orderBy(asc(submissions.effectiveDate)).all()
  const exported = new Set(db.select({ id: sapExportRows.submissionId }).from(sapExportRows).all().map(r => r.id))
  const files = db.select({ id: sapExports.id, fileName: sapExports.fileName, rows: sapExports.rows, createdAt: sapExports.createdAt }).from(sapExports).orderBy(desc(sapExports.id)).all()
  return { waiting: waiting.map(({ s, itemName, vendorName }) => ({ id: s.id, vendorName, itemName, materialId: s.materialId, price: s.price, currency: s.currency, per: s.per, effectiveDate: s.effectiveDate, exported: exported.has(s.id) })), files }
}

/** Item manager's time per decision (for the time-saved table). */
export function decisionTimes(db: Db) {
  const r = db.select({ n: sql<number>`count(*)`, avg: sql<number>`avg(seconds_spent)`, max: sql<number>`max(seconds_spent)` }).from(decisions).get()
  return { decisions: r?.n ?? 0, avgSeconds: r?.avg ? Math.round(r.avg) : null, maxSeconds: r?.max ?? null }
}

export function submissionsByIds(db: Db, ids: number[]) {
  return ids.length ? db.select().from(submissions).where(inArray(submissions.id, ids)).all() : []
}
