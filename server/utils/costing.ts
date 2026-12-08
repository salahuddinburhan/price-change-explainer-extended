// The SAP costing rule (Phase 1, docs: costing_rule.md), with decimal.js:
//   for every vendor info record of the component valid on date d:
//     MYR per unit = net price / per x FX(currency -> MYR, latest TCURR rate with valid_from <= d)
//   unit cost = ROUND(simple average over those vendors, 5 dp) half-up
//   value     = ROUND(qty x unit cost, 4 dp)
// Re-costing applies APPROVED submissions whose effective date (MYT) is on or before d: for a
// vendor x item the newest of {SAP record valid on d, approved submission} wins.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { bomLines, fxRates, products, sapCostedBom, sapPrices, submissions, vendors, items } from '../db/schema'
import { D, round, type Dec } from '../../shared/utils/money'

export interface SapPriceRec { id: number, vendorId: string, materialId: string, netPrice: string, netPriceSap: string, priceSource: string, currency: string, per: number, validFrom: string, validTo: string, sourceRef: string }
export interface ApprovedSub { id: number, vendorId: string, materialId: string, price: string, currency: string, per: number, effectiveDate: string, reason: string, inSapAt: string | null, createdAt: string }

export interface CostingData {
  conditions: Map<string, SapPriceRec[]> // by material
  fx: Map<string, { validFrom: string, rate: Dec }[]> // by currency, sorted
  approved: Map<string, ApprovedSub[]> // by vendor|material, sorted by effective date
  vendorName: Map<string, string>
  itemName: Map<string, string>
}

export function loadCostingData(db: Db): CostingData {
  const conditions = new Map<string, SapPriceRec[]>()
  for (const p of db.select().from(sapPrices).all()) conditions.set(p.materialId, [...(conditions.get(p.materialId) ?? []), p])
  const fx = new Map<string, { validFrom: string, rate: Dec }[]>()
  for (const r of db.select().from(fxRates).where(eq(fxRates.toCurrency, 'MYR')).all()) fx.set(r.fromCurrency, [...(fx.get(r.fromCurrency) ?? []), { validFrom: r.validFrom, rate: new D(r.rate) }])
  for (const list of fx.values()) list.sort((a, b) => a.validFrom.localeCompare(b.validFrom))
  const approved = new Map<string, ApprovedSub[]>()
  for (const s of db.select().from(submissions).where(eq(submissions.status, 'approved')).all()) {
    const k = `${s.vendorId}|${s.materialId}`
    approved.set(k, [...(approved.get(k) ?? []), s])
  }
  for (const list of approved.values()) list.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.id - b.id)
  return {
    conditions, fx, approved,
    vendorName: new Map(db.select({ id: vendors.vendorId, n: vendors.name }).from(vendors).all().map(v => [v.id, v.n])),
    itemName: new Map(db.select({ id: items.materialId, n: items.description }).from(items).all().map(v => [v.id, v.n])),
  }
}

export function fxOn(data: CostingData, currency: string, date: string): Dec {
  if (currency === 'MYR') return new D(1)
  const list = data.fx.get(currency) ?? []
  let hit: Dec | null = null
  for (const r of list) if (r.validFrom <= date) hit = r.rate
  if (!hit) throw new Error(`no ${currency} -> MYR rate valid on ${date}`)
  return hit
}

export interface VendorPrice {
  vendorId: string, vendorName: string, price: string, currency: string, per: number, fx: Dec, myrPerUnit: Dec
  source: 'sap' | 'submission', submissionId: number | null, sap: SapPriceRec, effectiveFrom: string
}

/** Vendor prices of one item on date d. applySubmissions=false is SAP alone. */
export function vendorPricesOn(data: CostingData, materialId: string, date: string, applySubmissions: boolean): VendorPrice[] {
  const valid = (data.conditions.get(materialId) ?? []).filter(c => c.validFrom <= date && c.validTo >= date)
  return valid.map((c) => {
    let price = c.netPrice, currency = c.currency, per = c.per, source: VendorPrice['source'] = 'sap', submissionId: number | null = null, from = c.validFrom
    if (applySubmissions) {
      const subs = (data.approved.get(`${c.vendorId}|${materialId}`) ?? []).filter(s => s.effectiveDate <= date && s.effectiveDate >= c.validFrom)
      const s = subs[subs.length - 1]
      if (s) { price = s.price; currency = s.currency; per = s.per; source = 'submission'; submissionId = s.id; from = s.effectiveDate }
    }
    const fx = fxOn(data, currency, date)
    return { vendorId: c.vendorId, vendorName: data.vendorName.get(c.vendorId) ?? c.vendorId, price, currency, per, fx,
      myrPerUnit: new D(price).div(per).times(fx), source, submissionId, sap: c, effectiveFrom: from }
  }).sort((a, b) => a.vendorId.localeCompare(b.vendorId))
}

export interface CostLine { itemNo: string, materialId: string, qty: Dec, unitCost: Dec, value: Dec, vendors: VendorPrice[] }

export function costItem(data: CostingData, materialId: string, qty: Dec, date: string, apply: boolean): Omit<CostLine, 'itemNo'> {
  const vp = vendorPricesOn(data, materialId, date, apply)
  if (!vp.length) throw new Error(`no vendor price valid on ${date} for item ${materialId}`)
  const avg = vp.reduce((a, v) => a.plus(v.myrPerUnit), new D(0)).div(vp.length)
  const unit = round(avg, 5)
  return { materialId, qty, unitCost: unit, value: round(qty.times(unit), 4), vendors: vp }
}

export function costProduct(db: Db, data: CostingData, productId: string, date: string, apply: boolean): { lines: CostLine[], total: Dec } {
  const lines = db.select().from(bomLines).where(eq(bomLines.productId, productId)).all()
    .sort((a, b) => a.itemNo.localeCompare(b.itemNo))
    .map(b => ({ itemNo: b.itemNo, ...costItem(data, b.componentId, new D(b.qty), date, apply) }))
  return { lines, total: lines.reduce((a, l) => a.plus(l.value), new D(0)) }
}

export interface ReproductionCheck { productId: string, lines: number, unitExact: number, valueWithinTolerance: number, sapTotal: string, ourTotal: string, ok: boolean, misses: string[] }

/** First check (3.4): with NO submissions, our costing on SAP's costing date must reproduce the SAP costed BOM. */
export function checkReproducesSap(db: Db, data: CostingData = loadCostingData(db)): ReproductionCheck[] {
  return db.select().from(products).all().filter(p => p.sapCostingDate).map((p) => {
    const ours = costProduct(db, data, p.productId, p.sapCostingDate!, false)
    const sap = db.select().from(sapCostedBom).where(and(eq(sapCostedBom.productId, p.productId))).all()
    const misses: string[] = []
    let unitExact = 0, within = 0
    for (const s of sap) {
      const o = ours.lines.find(l => l.itemNo === s.itemNo)
      if (!o) { misses.push(`${s.itemNo}: not costed`); continue }
      if (o.unitCost.eq(s.unitCost)) unitExact++
      else misses.push(`${s.itemNo} ${s.componentId}: unit ${o.unitCost.toFixed(5)} vs SAP ${s.unitCost}`)
      if (o.value.minus(s.value).abs().lte('0.0001')) within++
      else misses.push(`${s.itemNo} ${s.componentId}: value ${o.value.toFixed(4)} vs SAP ${s.value}`)
    }
    const sapTotal = new D(p.sapMaterialCost ?? '0')
    const ok = misses.length === 0 && unitExact === sap.length && ours.total.minus(sapTotal).abs().lte(new D('0.0001').times(sap.length))
    return { productId: p.productId, lines: sap.length, unitExact, valueWithinTolerance: within, sapTotal: sapTotal.toFixed(4), ourTotal: ours.total.toFixed(4), ok, misses }
  })
}
