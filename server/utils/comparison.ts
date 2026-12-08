// Product comparison for procurement: last year's BOM (FY2025) -> today's SAP cost -> re-costed with
// approved submissions on date d. Per item: change, contribution, % of the total change, direction.
// Reasons ("sources") come from two places and every one keeps its origin:
//   SUB-<id>  an approved supplier submission (supplier + effective date)  explains SAP -> re-costed
//   PL-<id>   a legacy price-list remark (file!sheet!row)                  explains FY2025 -> SAP
import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '../db/client'
import { oldBomLines, pricelistEntries, products, sapCostedBom, submissions } from '../db/schema'
import { D, round, type Dec } from '../../shared/utils/money'
import { todayMyt } from '../../shared/utils/dates'
import { costItem, fxOn, loadCostingData, vendorPricesOn, type CostingData } from './costing'
import { reasonStatus } from '../jobs/parsers/remarks'

export type SourceStatus = 'explained' | 'vague' | 'none' | 'no_reply'
export interface Source {
  id: string, kind: 'submission' | 'price_list', itemId: string, vendorId: string, supplier: string, date: string
  reason: string, status: SourceStatus, ref: string, submissionId: number | null, inSap: boolean | null
}
export interface ItemChange {
  itemNo: string, materialId: string, description: string, qty: string
  old: string | null, sap: string, recost: string, change: string, sapDelta: string, subDelta: string
  pctOfTotal: string | null, direction: 'up' | 'down' | 'none'
  reasonStatus: 'explained' | 'unexplained' | 'fx_only' | 'unchanged'
  sourceIds: string[]
  vendors: { vendorId: string, name: string, used: string, currency: string, per: number, source: 'sap' | 'submission', submissionId: number | null, sapPrice: string, oldPrice: string | null }[]
}
export interface Comparison {
  productId: string, description: string, costingDate: string, sapCostingDate: string, oldCostingDate: string
  totals: { old: string, sap: string, recost: string, change: string, pct: string | null, oldToSap: string, sapToRecost: string }
  items: ItemChange[], sources: Record<string, Source>, warnings: string[], fxNotes: string[]
  submissionsApplied: number, pendingNotIncluded: number, approvedLater: number
}

const ZERO = new D(0)
const EPS = new D('0.00005')
const dir = (d: Dec): ItemChange['direction'] => (d.gt(EPS) ? 'up' : d.lt(EPS.neg()) ? 'down' : 'none')

export function compareProduct(db: Db, productId: string, costingDate?: string, data: CostingData = loadCostingData(db)): Comparison {
  const p = db.select().from(products).where(eq(products.productId, productId)).get()
  if (!p || !p.sapCostingDate) throw Object.assign(new Error('Product not found. Run the import first.'), { statusCode: 404 })
  const d = costingDate ?? (todayMyt() > p.sapCostingDate ? todayMyt() : p.sapCostingDate)
  const sapDate = p.sapCostingDate
  const oldDate = p.oldCostingDate ?? sapDate
  const sapLines = db.select().from(sapCostedBom).where(eq(sapCostedBom.productId, productId)).all().sort((a, b) => a.itemNo.localeCompare(b.itemNo))
  const oldLines = new Map(db.select().from(oldBomLines).where(eq(oldBomLines.productId, productId)).all().map(l => [l.materialId, l]))
  const warnings: string[] = []
  const sources: Record<string, Source> = {}
  const usedSubs = new Set<number>()

  const rows = sapLines.map((s) => {
    const qty = new D(s.qty)
    const recalcSap = costItem(data, s.componentId, qty, sapDate, false)
    const atD = costItem(data, s.componentId, qty, d, true)
    const sapV = new D(s.value)
    const recost = sapV.plus(atD.value.minus(recalcSap.value)) // keeps totals equal to SAP when nothing changed
    const old = oldLines.get(s.componentId)
    const oldV = old ? new D(old.extCost) : null
    if (!old) warnings.push(`Item ${s.componentId} ${s.description} is not in last year's BOM; its whole cost counts as a change.`)
    const oldVendors = vendorPricesOn(data, s.componentId, oldDate, false)
    return { s, qty, recalcSap, atD, sapV, recost, oldV, oldVendors }
  })

  const total = (f: (r: typeof rows[number]) => Dec | null) => rows.reduce((a, r) => a.plus(f(r) ?? ZERO), ZERO)
  const oldTotal = p.oldMaterialCost ? new D(p.oldMaterialCost) : total(r => r.oldV)
  const sapTotal = total(r => r.sapV)
  const recostTotal = total(r => r.recost)
  const change = recostTotal.minus(oldTotal)
  for (const ol of oldLines.values()) if (!rows.some(r => r.s.componentId === ol.materialId)) warnings.push(`Item ${ol.materialId} ${ol.description} was in last year's BOM but is no longer in SAP's BOM.`)

  const items: ItemChange[] = rows.map(({ s, recalcSap, atD, sapV, recost, oldV, oldVendors }) => {
    const ch = recost.minus(oldV ?? ZERO)
    const sapDelta = sapV.minus(oldV ?? ZERO)
    const subDelta = recost.minus(sapV)
    const sourceIds: string[] = []
    const vendorsOut: ItemChange['vendors'] = []
    let ownMoved = false

    // FY2025 -> SAP: legacy price-list remarks of vendors whose own price moved
    const sapVendors = recalcSap.vendors
    for (const v of sapVendors) {
      const ov = oldVendors.find(o => o.vendorId === v.vendorId)
      const moved = !ov || ov.price !== v.price || ov.currency !== v.currency || ov.per !== v.per
      if (moved && !sapDelta.abs().lte(EPS)) {
        ownMoved = true
        const rows2 = db.select().from(pricelistEntries).where(and(eq(pricelistEntries.vendorId, v.vendorId), eq(pricelistEntries.materialId, s.componentId))).all()
          .filter(e => e.effectiveDate && e.effectiveDate > oldDate && e.effectiveDate <= sapDate && !e.noReply)
          // only remarks for prices SAP has (not a price-list change SAP never got)
          .filter(e => (data.conditions.get(s.componentId) ?? []).some(c => c.vendorId === v.vendorId && c.validFrom === e.effectiveDate))
        for (const e of rows2) {
          const sapRec = (data.conditions.get(s.componentId) ?? []).find(c => c.vendorId === v.vendorId && c.validFrom === e.effectiveDate)
          if (e.price && sapRec && new D(e.price).toFixed(2) !== new D(sapRec.netPriceSap).toFixed(2))
            warnings.push(`${s.description}, ${v.vendorName}, ${e.effectiveDate}: the price list says ${e.price} but SAP has ${sapRec.netPriceSap}; the cost uses SAP's price, the remark is shown as written (${e.sourceRef}).`)
          const id = `PL-${e.id}`
          sources[id] = { id, kind: 'price_list', itemId: s.componentId, vendorId: v.vendorId, supplier: v.vendorName, date: e.effectiveDate!, reason: e.remark,
            status: reasonStatus(e.remark, e.reasonStatus === 'no_reply'), ref: e.sourceRef, submissionId: null, inSap: true }
          sourceIds.push(id)
        }
      }
    }
    if (!sapDelta.abs().lte(EPS)) {
      const removed = oldVendors.filter(o => !sapVendors.some(v => v.vendorId === o.vendorId))
      for (const r of removed) warnings.push(`${s.description}: ${r.vendorName} supplied it last year but has no valid SAP price now.`)
    }
    // SAP -> re-costed: approved submissions in use on date d
    for (const v of atD.vendors) {
      const ov = oldVendors.find(o => o.vendorId === v.vendorId)
      vendorsOut.push({ vendorId: v.vendorId, name: v.vendorName, used: v.price, currency: v.currency, per: v.per, source: v.source, submissionId: v.submissionId,
        sapPrice: (recalcSap.vendors.find(x => x.vendorId === v.vendorId) ?? v).sap.netPrice, oldPrice: ov?.price ?? null })
      if (v.source === 'submission' && v.submissionId) {
        const sub = [...(data.approved.get(`${v.vendorId}|${s.componentId}`) ?? [])].find(x => x.id === v.submissionId)!
        const sapRec = recalcSap.vendors.find(x => x.vendorId === v.vendorId)
        const differs = !sapRec || sapRec.price !== sub.price || sapRec.currency !== sub.currency || sapRec.per !== sub.per
        usedSubs.add(sub.id)
        if (differs) ownMoved = true
        const id = `SUB-${sub.id}`
        sources[id] = { id, kind: 'submission', itemId: s.componentId, vendorId: v.vendorId, supplier: v.vendorName, date: sub.effectiveDate, reason: sub.reason,
          status: reasonStatus(sub.reason, false), ref: `submission ${sub.id} (${v.vendorName}, effective ${sub.effectiveDate})`, submissionId: sub.id, inSap: !!sub.inSapAt }
        sourceIds.push(id)
      }
    }
    const usable = sourceIds.some(id => sources[id]!.status === 'explained')
    let rs: ItemChange['reasonStatus'] = 'unchanged'
    if (dir(ch) !== 'none') rs = usable ? 'explained' : ownMoved ? 'unexplained' : 'fx_only'
    return {
      itemNo: s.itemNo, materialId: s.componentId, description: s.description, qty: s.qty,
      old: oldV ? oldV.toFixed(4) : null, sap: sapV.toFixed(4), recost: recost.toFixed(4), change: ch.toFixed(4),
      sapDelta: sapDelta.toFixed(4), subDelta: subDelta.toFixed(4),
      pctOfTotal: change.isZero() ? null : round(ch.div(change).times(100), 2).toFixed(2), direction: dir(ch),
      reasonStatus: rs, sourceIds, vendors: vendorsOut,
    }
  })

  // FX notes (calculated from TCURR, not a reason given by anyone)
  const fxNotes: string[] = []
  const currencies = new Set(rows.flatMap(r => r.atD.vendors.map(v => v.currency)).filter(c => c !== 'MYR'))
  for (const c of [...currencies].sort()) {
    const a = fxOn(data, c, oldDate), b = fxOn(data, c, d)
    if (!a.eq(b)) fxNotes.push(`${c} -> MYR rate ${a.toFixed()} on ${oldDate} -> ${b.toFixed()} on ${d} (SAP TCURR).`)
  }
  for (const it of items) if (it.reasonStatus === 'unexplained') warnings.push(`${it.description} changed by RM ${it.change} but no reason is recorded.`)
  for (const s of Object.values(sources)) {
    if (s.status === 'vague') warnings.push(`The reason for ${s.id} ("${s.reason.slice(0, 60)}") is vague.`)
    if (s.status === 'none') warnings.push(`${s.id} (${s.ref}) has no usable reason ("${s.reason || 'blank'}").`)
    if (s.kind === 'submission' && !s.inSap) warnings.push(`Submission ${s.submissionId} is approved but not yet in SAP (export it for the item manager to key in).`)
  }

  // submissions not applied: pending, or approved but effective after d
  const materialIds = rows.map(r => r.s.componentId)
  const others = materialIds.length ? db.select({ id: submissions.id, status: submissions.status, eff: submissions.effectiveDate, large: submissions.flaggedLargeChange }).from(submissions).where(inArray(submissions.materialId, materialIds)).all() : []
  const pendingNotIncluded = others.filter(o => o.status === 'pending').length
  const approvedLater = others.filter(o => o.status === 'approved' && o.eff > d).length
  if (pendingNotIncluded) warnings.push(`${pendingNotIncluded} pending submission(s) for this product's items are not included (not approved yet).`)
  if (approvedLater) warnings.push(`${approvedLater} approved submission(s) take effect after ${d} and are not included.`)
  const usedFlagged = [...usedSubs].filter(id => others.find(o => o.id === id)?.large)
  if (usedFlagged.length) warnings.push(`Submission(s) ${usedFlagged.join(', ')} changed the price by more than the large-change limit (checked by the item manager).`)
  if (d !== sapDate) warnings.push(`Re-costed on ${d}; SAP's costed BOM is from ${sapDate}. Material cost only (no labour or overhead).`)

  return {
    productId, description: p.description, costingDate: d, sapCostingDate: sapDate, oldCostingDate: oldDate,
    totals: { old: oldTotal.toFixed(4), sap: sapTotal.toFixed(4), recost: recostTotal.toFixed(4), change: change.toFixed(4),
      pct: oldTotal.isZero() ? null : round(change.div(oldTotal).times(100), 2).toFixed(2),
      oldToSap: sapTotal.minus(oldTotal).toFixed(4), sapToRecost: recostTotal.minus(sapTotal).toFixed(4) },
    items, sources, warnings: [...new Set(warnings)], fxNotes, submissionsApplied: usedSubs.size, pendingNotIncluded, approvedLater,
  }
}

/** Default re-costing date: today (MYT), or later if approved prices for the product's items start later. */
export function defaultCostingDate(db: Db, productId: string): string {
  const p = db.select().from(products).where(eq(products.productId, productId)).get()
  const today = todayMyt()
  let d = p?.sapCostingDate && p.sapCostingDate > today ? p.sapCostingDate : today
  const mats = db.select({ m: sapCostedBom.componentId }).from(sapCostedBom).where(eq(sapCostedBom.productId, productId)).all().map(r => r.m)
  if (mats.length) {
    for (const s of db.select({ eff: submissions.effectiveDate }).from(submissions).where(and(eq(submissions.status, 'approved'), inArray(submissions.materialId, mats))).all())
      if (s.eff > d) d = s.eff
  }
  return d
}
