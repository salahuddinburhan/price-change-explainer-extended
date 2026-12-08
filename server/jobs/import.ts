// Legacy import job (PR-9). Reads the SAP export folder and the company files folder READ-ONLY,
// then refreshes the database copies in ONE transaction, so it can be re-run at any time.
// Unknown items / suppliers are written to import_flags (never dropped). Approved submissions that
// a new SAP export now contains are marked "in SAP" (this keeps SAP and the system in step).
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { importFlags, importRuns, submissions } from '../db/schema'
import { D, fixed } from '../../shared/utils/money'
import { writeAudit, type Actor } from '../utils/audit'
import { FlagLog } from './parsers/common'
import { BOM_FILE, COSTED_FILE, CONDITIONS_FILE, readBom, readConditions, readCostedBom } from './parsers/sapCsv'
import { LFA1, MARA, TCURR, readFx, readMaterials, readVendors } from './parsers/se16'
import { PRICE_LIST_RE, readPriceList, type PriceListEntry } from './parsers/priceList'
import { OLD_BOM_RE, readOldBom, type OldBom } from './parsers/oldBom'
import { SupplierMapper, parseAliasCsv } from './parsers/suppliers'

export interface ImportOptions { exportDir: string, companyDir: string, aliasCsv: string, actor: Actor }
export interface ImportResult { runId: number, status: 'ok' | 'failed', counts: Record<string, number>, flags: number, reconciled: number, error?: string }

const SAP_FILES = [BOM_FILE, COSTED_FILE, CONDITIONS_FILE, MARA, LFA1, TCURR]
const str = (d: { toFixed: () => string } | null | undefined) => (d ? d.toFixed() : null)

export function checkFolders(exportDir: string, companyDir: string): string[] {
  const problems: string[] = []
  if (!exportDir || !existsSync(exportDir)) problems.push(`SAP export folder not found: ${exportDir || '(not set)'}`)
  else for (const f of SAP_FILES) if (!existsSync(join(exportDir, f))) problems.push(`missing SAP export file ${f}`)
  if (!companyDir || !existsSync(companyDir)) problems.push(`company files folder not found: ${companyDir || '(not set)'}`)
  return problems
}

function listFiles(dir: string, re: RegExp): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(f => re.test(f) && statSync(join(dir, f)).isFile()).sort()
}

export async function runImport(db: Db, opt: ImportOptions): Promise<ImportResult> {
  const startedAt = new Date().toISOString()
  const run = db.insert(importRuns).values({ startedAt, status: 'running', startedBy: opt.actor.userId, files: '[]', counts: '{}', flagsCount: 0, reconciled: 0 }).returning({ id: importRuns.id }).get()
  const log = new FlagLog()
  const files: string[] = []
  try {
    const problems = checkFolders(opt.exportDir, opt.companyDir)
    if (problems.length) throw new Error(problems.join('; '))

    // ---------- parse (read only) ----------
    const e = (f: string) => { files.push(`exports/${f}`); return join(opt.exportDir, f) }
    const materials = readMaterials(e(MARA))
    const vendorsList = readVendors(e(LFA1))
    const fx = readFx(e(TCURR))
    const bom = readBom(e(BOM_FILE), log)
    const costed = readCostedBom(e(COSTED_FILE), log)
    const conditions = readConditions(e(CONDITIONS_FILE), log)

    const plDir = join(opt.companyDir, 'price_lists')
    const priceList: PriceListEntry[] = []
    for (const f of listFiles(plDir, PRICE_LIST_RE)) {
      files.push(`company_files/price_lists/${f}`)
      try { priceList.push(...await readPriceList(join(plDir, f), log)) }
      catch (err) { log.add('file-unreadable', 'error', `price list not read: ${(err as Error).message}`, f) }
    }
    const obDir = join(opt.companyDir, 'Old Product Bom')
    const oldBoms: OldBom[] = []
    for (const f of listFiles(obDir, OLD_BOM_RE)) {
      files.push(`company_files/Old Product Bom/${f}`)
      try { oldBoms.push(await readOldBom(join(obDir, f), log)) }
      catch (err) { log.add('file-unreadable', 'error', `old BOM not read: ${(err as Error).message}`, f) }
    }

    // ---------- link and check ----------
    const itemIds = new Set(materials.map(m => m.materialId))
    const vendorIds = new Set(vendorsList.map(v => v.vendorId))
    const mapper = new SupplierMapper(vendorsList.map(v => ({ vendorId: v.vendorId, name: v.name })), parseAliasCsv(opt.aliasCsv))
    const plVendor = priceList.map(p => (p.supplierRaw ? mapper.vendorId(p.supplierRaw) : null))
    priceList.forEach((p, i) => {
      if (!itemIds.has(p.materialId)) log.add('unknown-item', 'warning', `price list item ${p.materialId} is not in SAP (MARA)`, p.ref, p.materialId)
      if (p.supplierRaw && !plVendor[i]) log.add('unknown-supplier', 'warning', `supplier '${p.supplierRaw}' is not an SAP vendor (LFA1); kept, not costed`, p.ref, p.supplierRaw)
    })
    for (const c of conditions) {
      if (!vendorIds.has(c.vendorId)) log.add('unknown-supplier', 'error', `vendor ${c.vendorId} in price conditions is not in LFA1`, c.ref, c.vendorId)
      if (!itemIds.has(c.materialId)) log.add('unknown-item', 'error', `material ${c.materialId} in price conditions is not in MARA`, c.ref, c.materialId)
    }
    for (const b of bom) if (!itemIds.has(b.componentId)) log.add('unknown-item', 'error', `BOM component ${b.componentId} is not in MARA`, b.ref, b.componentId)
    for (const o of oldBoms) {
      if (!bom.some(b => b.productId === o.productId)) log.add('unknown-product', 'warning', `old BOM product ${o.productId} is not in the SAP BOM`, o.ref, o.productId)
      for (const l of o.lines) if (!itemIds.has(l.materialId)) log.add('unknown-item', 'warning', `old BOM part ${l.materialId} is not in MARA`, l.ref, l.materialId)
    }

    // full-precision price: price-list row of the same vendor, item and date that rounds to SAP's 2-dp price
    const plByKey = new Map<string, { e: PriceListEntry, vendorId: string }[]>()
    priceList.forEach((p, i) => {
      const v = plVendor[i]
      if (!v || !p.effectiveDate) return
      const k = `${v}|${p.materialId}|${p.effectiveDate}`
      plByKey.set(k, [...(plByKey.get(k) ?? []), { e: p, vendorId: v }])
    })
    const sapRows = conditions.map((c) => {
      const cands = (plByKey.get(`${c.vendorId}|${c.materialId}|${c.validFrom}`) ?? []).filter(x => x.e.price)
      const agree = cands.find(x => fixed(x.e.price!, 2) === fixed(c.netPrice, 2))
      if (!agree && cands.length) log.add('sap-price-conflict', 'warning', `price list says ${cands.map(x => x.e.price!.toFixed()).join(', ')}, SAP says ${c.netPrice.toFixed()} (SAP is used for the cost)`, c.ref, `${c.vendorId}/${c.materialId}/${c.validFrom}`)
      return { c, price: agree ? agree.e.price!.toFixed() : c.netPrice.toFixed(), source: agree ? 'price_list' as const : 'sap' as const }
    })
    const sapKeys = new Set(conditions.map(c => `${c.vendorId}|${c.materialId}|${c.validFrom}`))
    const sapRunDate = costed.costingDate
    priceList.forEach((p, i) => {
      const v = plVendor[i]
      if (v && p.effectiveDate && p.price && sapRunDate && p.effectiveDate <= sapRunDate && !sapKeys.has(`${v}|${p.materialId}|${p.effectiveDate}`)) {
        const same = conditions.some(c => c.vendorId === v && c.materialId === p.materialId && c.validFrom <= p.effectiveDate! && c.validTo >= p.effectiveDate! && fixed(c.netPrice, 2) === fixed(p.price!, 2))
        if (!same) log.add('missing-in-sap', 'info', `price-list change on ${p.effectiveDate} (${p.price.toFixed()} ${p.currency}) is not in SAP`, p.ref)
      }
    })

    // ---------- write: one transaction ----------
    const now = new Date().toISOString()
    const sql = db.$client
    let reconciled = 0
    sql.transaction(() => {
      const upItem = sql.prepare(`INSERT INTO items (material_id, description, material_type, material_group, base_uom, updated_at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(material_id) DO UPDATE SET description=excluded.description, material_type=excluded.material_type, material_group=excluded.material_group, base_uom=excluded.base_uom, updated_at=excluded.updated_at`)
      for (const m of materials) upItem.run(m.materialId, m.description, m.type, m.group, m.uom, now)
      const upVendor = sql.prepare(`INSERT INTO vendors (vendor_id, name, country, city, order_currency, updated_at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(vendor_id) DO UPDATE SET name=excluded.name, country=excluded.country, city=excluded.city, order_currency=excluded.order_currency, updated_at=excluded.updated_at`)
      for (const v of vendorsList) upVendor.run(v.vendorId, v.name, v.country, v.city, v.currency, now)

      // derived copies: replaced as a whole (they mirror the latest export)
      sql.exec('DELETE FROM vendor_items; DELETE FROM bom_lines; DELETE FROM sap_costed_bom; DELETE FROM old_bom_lines; DELETE FROM sap_prices; DELETE FROM fx_rates; DELETE FROM pricelist_entries;')

      const descOf = new Map<string, string>()
      for (const b of bom) descOf.set(b.productId, b.productDesc)
      for (const l of costed.lines) descOf.set(l.productId, l.productDesc)
      const oldOf = new Map(oldBoms.map(o => [o.productId, o]))
      const upProduct = sql.prepare(`INSERT INTO products (product_id, description, sap_costing_date, sap_material_cost, old_costing_date, old_material_cost, old_source, updated_at) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(product_id) DO UPDATE SET description=excluded.description, sap_costing_date=excluded.sap_costing_date, sap_material_cost=excluded.sap_material_cost,
        old_costing_date=excluded.old_costing_date, old_material_cost=excluded.old_material_cost, old_source=excluded.old_source, updated_at=excluded.updated_at`)
      for (const [pid, desc] of descOf) {
        const o = oldOf.get(pid)
        upProduct.run(pid, desc, costed.costingDate, str(costed.totals.get(pid)), o?.costingDate ?? null, str(o?.materialTotal), o?.ref ?? null, now)
      }
      const insBom = sql.prepare('INSERT INTO bom_lines (product_id, item_no, component_id, qty, uom, valid_from) VALUES (?,?,?,?,?,?)')
      for (const b of bom) insBom.run(b.productId, b.itemNo, b.componentId, b.qty.toFixed(), b.uom, b.validFrom)
      const insCost = sql.prepare('INSERT INTO sap_costed_bom (product_id, item_no, component_id, description, qty, uom, unit_cost, value, currency, source_ref) VALUES (?,?,?,?,?,?,?,?,?,?)')
      for (const l of costed.lines) insCost.run(l.productId, l.itemNo, l.componentId, l.componentDesc, l.qty.toFixed(), l.uom, l.unitCost.toFixed(5), l.value.toFixed(4), l.currency, l.ref)
      const insOld = sql.prepare('INSERT INTO old_bom_lines (product_id, item_no, material_id, description, qty, unit_cost, ext_cost, source_ref) VALUES (?,?,?,?,?,?,?,?)')
      for (const o of oldBoms) for (const l of o.lines) if (l.extCost) insOld.run(o.productId, l.itemNo, l.materialId, l.description, str(l.qty), str(l.unitCost), l.extCost.toFixed(4), l.ref)
      const insPrice = sql.prepare('INSERT INTO sap_prices (vendor_id, material_id, net_price_sap, net_price, price_source, currency, per, valid_from, valid_to, source_ref) VALUES (?,?,?,?,?,?,?,?,?,?)')
      const insVi = sql.prepare('INSERT OR IGNORE INTO vendor_items (vendor_id, material_id) VALUES (?,?)')
      for (const r of sapRows) {
        insPrice.run(r.c.vendorId, r.c.materialId, r.c.netPrice.toFixed(), r.price, r.source, r.c.currency, r.c.per, r.c.validFrom, r.c.validTo, r.c.ref)
        if (vendorIds.has(r.c.vendorId) && itemIds.has(r.c.materialId)) insVi.run(r.c.vendorId, r.c.materialId)
      }
      const insFx = sql.prepare('INSERT OR REPLACE INTO fx_rates (from_currency, to_currency, valid_from, rate) VALUES (?,?,?,?)')
      for (const f of fx) insFx.run(f.from, f.to, f.validFrom, f.rate.toFixed())
      const insPl = sql.prepare('INSERT OR IGNORE INTO pricelist_entries (material_id, vendor_id, supplier_raw, effective_date, currency, price, per, remark, reason_status, no_reply, flags, source_ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      priceList.forEach((p, i) => insPl.run(p.materialId, plVendor[i], p.supplierRaw, p.effectiveDate, p.currency, str(p.price), p.per, p.remark, p.reasonStatus, p.noReply ? 1 : 0, p.flags.join(';'), p.ref))

      // reconciliation: approved submissions that the new SAP export now contains
      const pending = db.select().from(submissions).where(and(eq(submissions.status, 'approved'), isNull(submissions.inSapAt))).all()
      for (const s of pending) {
        const hit = conditions.find(c => c.vendorId === s.vendorId && c.materialId === s.materialId && c.validFrom === s.effectiveDate)
        if (!hit) continue
        if (hit.currency === s.currency && hit.per === s.per && fixed(hit.netPrice, 2) === fixed(new D(s.price), 2)) {
          db.update(submissions).set({ inSapAt: now, inSapRunId: run.id }).where(eq(submissions.id, s.id)).run()
          writeAudit(db, opt.actor, 'submission.in_sap', 'submission', s.id, { new: { sapPrice: hit.netPrice.toFixed(), ref: hit.ref } })
          reconciled++
        }
        else log.add('sap-differs-from-approved', 'warning', `SAP has ${hit.netPrice.toFixed()} ${hit.currency}/${hit.per} on ${s.effectiveDate}, approved submission ${s.id} says ${s.price} ${s.currency}/${s.per}`, hit.ref)
      }
    })()

    const counts = { materials: materials.length, vendors: vendorsList.length, fxRates: fx.length, bomLines: bom.length, costedLines: costed.lines.length,
      products: new Set(costed.lines.map(l => l.productId)).size, conditions: conditions.length, fullPrecisionPrices: sapRows.filter(r => r.source === 'price_list').length,
      priceListRows: priceList.length, oldBoms: oldBoms.length, oldBomLines: oldBoms.reduce((a, o) => a + o.lines.length, 0) }
    finish(db, run.id, 'ok', files, counts, log, reconciled)
    writeAudit(db, opt.actor, 'import.run', 'import_run', run.id, { new: { counts, flags: log.flags.length, reconciled } })
    return { runId: run.id, status: 'ok', counts, flags: log.flags.length, reconciled }
  }
  catch (err) {
    const msg = (err as Error).message
    finish(db, run.id, 'failed', files, {}, log, 0, msg)
    writeAudit(db, opt.actor, 'import.run', 'import_run', run.id, { new: { status: 'failed' }, reason: msg })
    return { runId: run.id, status: 'failed', counts: {}, flags: log.flags.length, reconciled: 0, error: msg }
  }
}

function finish(db: Db, runId: number, status: 'ok' | 'failed', files: string[], counts: Record<string, number>, log: FlagLog, reconciled: number, error?: string) {
  db.$client.transaction(() => {
    for (const f of log.flags) db.insert(importFlags).values({ runId, kind: f.kind, severity: f.severity, message: f.message, sourceRef: f.sourceRef ?? '', value: f.value ?? '' }).run()
    db.update(importRuns).set({ finishedAt: new Date().toISOString(), status, files: JSON.stringify(files), counts: JSON.stringify(counts), flagsCount: log.flags.length, reconciled, error: error ?? null }).where(eq(importRuns.id, runId)).run()
  })()
}
