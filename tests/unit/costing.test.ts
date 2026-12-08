// 3.4 first check: with no submissions applied, the re-costing must reproduce SAP_EXPORT_COSTED_BOM.csv
// for every product (all 12 on the full data; the 3 sample products in CI).
import { describe, expect, it, beforeAll } from 'vitest'
import { checkReproducesSap, costItem, fxOn, loadCostingData } from '../../server/utils/costing'
import { D } from '../../shared/utils/money'
import { FULL_DATA, importedDb } from './helpers'
import type { Db } from '../../server/db/client'

let db: Db
beforeAll(async () => { db = await importedDb() })

describe('re-costing reproduces SAP before any submission', () => {
  it('every product, every line: unit cost exact (5 dp), value within 0.0001, total equal', () => {
    const res = checkReproducesSap(db)
    expect(res.length).toBe(FULL_DATA ? 12 : 3)
    for (const r of res) {
      expect(r.misses, `product ${r.productId}`).toEqual([])
      expect(r.unitExact).toBe(r.lines)
      expect(r.ok).toBe(true)
      expect(Math.abs(Number(r.ourTotal) - Number(r.sapTotal))).toBeLessThanOrEqual(0.0001 * r.lines)
    }
  })

  it('uses the TCURR rate valid on the date (latest valid_from <= date)', () => {
    const data = loadCostingData(db)
    expect(fxOn(data, 'USD', '2026-12-01').toFixed()).toBe('4.28')
    expect(fxOn(data, 'USD', '2025-12-31').toFixed()).toBe('4.2')
    expect(fxOn(data, 'MYR', '2026-12-01').toFixed()).toBe('1')
  })

  it('applies "per" (price per 1000 pieces)', () => {
    const data = loadCostingData(db)
    const screw = costItem(data, '100045', new D(1), '2026-12-01', false)
    for (const v of screw.vendors) expect(v.per).toBe(1000)
    expect(screw.unitCost.lt('0.1')).toBe(true)
  })
})
