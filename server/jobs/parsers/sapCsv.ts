// SAP list-report CSV exports (BOM, costed BOM, price conditions). ';' separated, European
// numbers, a title block that repeats at every page break, '*' group footers and a '**' total.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { Dec } from '../../../shared/utils/money'
import { sapDate } from '../../../shared/utils/dates'
import type { FlagLog} from './common';
import { euDecimal, itemNo, strip, stripZeros } from './common'

export const BOM_FILE = 'SAP_EXPORT_BOM.csv'
export const COSTED_FILE = 'SAP_EXPORT_COSTED_BOM.csv'
export const CONDITIONS_FILE = 'SAP_EXPORT_PRICE_CONDITIONS.csv'

const RULE = /^-+;/
export const BOM_HEADER = ['Product', 'Product description', 'Item', 'Component', 'Component description', 'Qty', 'UoM', 'Valid from']
export const COSTED_HEADER = [...BOM_HEADER.slice(0, 7), 'Unit cost', 'Value', 'Crcy']
export const CONDITIONS_HEADER = ['Vendor', 'Vendor name', 'Material', 'Material description', 'Net price', 'Crcy', 'Per', 'UoM', 'Valid from', 'Valid to', 'Chg %']

interface Report { file: string, titleLines: string[], rows: { cells: Record<string, string>, line: number }[], footer: string[] }

export function readText(path: string): string {
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
}

export function readReport(path: string, expected: string[], log: FlagLog): Report {
  const file = basename(path)
  const lines = readText(path).split(/\r?\n/)
  const rule = lines.findIndex(l => RULE.test(l))
  if (rule < 1) throw new Error(`${file}: no dashed rule line under the column header`)
  const header = lines[rule - 1]!.split(';').map(h => h.trim())
  if (header.join('|') !== expected.join('|')) throw new Error(`${file}: unexpected columns ${header.join(', ')}`)
  const rows: Report['rows'] = []
  const footer: string[] = []
  lines.slice(rule + 1).forEach((ln, i) => {
    const lineNo = rule + 2 + i
    if (ln.startsWith('*')) { footer.push(ln); return }
    if (!/^\d/.test(ln)) return // repeated page header block, blank ';;;' lines, rules
    const cells = ln.split(';')
    if (cells.length !== header.length) {
      log.add('sap-row-width', 'error', `line has ${cells.length} cells, expected ${header.length}; skipped`, `${file} line ${lineNo}`, ln.slice(0, 80))
      return
    }
    rows.push({ cells: Object.fromEntries(header.map((h, j) => [h, cells[j]!])), line: lineNo })
  })
  const total = footer.find(f => f.startsWith('**'))
  const n = total?.split(';').map(c => c.trim()).find(c => /^\d+$/.test(c))
  if (n && Number(n) !== rows.length) log.add('sap-footer-count', 'error', `footer says ${n} rows, ${rows.length} were read`, file)
  return { file, titleLines: lines.slice(0, rule - 1), rows, footer }
}

const req = (d: Dec | null, what: string): Dec => {
  if (!d) throw new Error(`missing ${what}`)
  return d
}

export interface BomRow { productId: string, productDesc: string, itemNo: string, componentId: string, componentDesc: string, qty: Dec, uom: string, validFrom: string | null, ref: string }
export function readBom(path: string, log: FlagLog): BomRow[] {
  const rep = readReport(path, BOM_HEADER, log)
  return rep.rows.map(({ cells: r, line }) => ({
    productId: stripZeros(r.Product), productDesc: strip(r['Product description']), itemNo: itemNo(r.Item),
    componentId: stripZeros(r.Component), componentDesc: strip(r['Component description']), qty: req(euDecimal(r.Qty), 'Qty'),
    uom: strip(r.UoM), validFrom: sapDate(r['Valid from']!), ref: `${rep.file} line ${line}`,
  }))
}

export interface CostedRow { productId: string, productDesc: string, itemNo: string, componentId: string, componentDesc: string, qty: Dec, uom: string, unitCost: Dec, value: Dec, currency: string, ref: string }
export interface CostedBom { lines: CostedRow[], totals: Map<string, Dec>, costingDate: string | null }
export function readCostedBom(path: string, log: FlagLog): CostedBom {
  const rep = readReport(path, COSTED_HEADER, log)
  const lines = rep.rows.map(({ cells: r, line }) => ({
    productId: stripZeros(r.Product), productDesc: strip(r['Product description']), itemNo: itemNo(r.Item),
    componentId: stripZeros(r.Component), componentDesc: strip(r['Component description']), qty: req(euDecimal(r.Qty), 'Qty'),
    uom: strip(r.UoM), unitCost: req(euDecimal(r['Unit cost']), 'Unit cost'), value: req(euDecimal(r.Value), 'Value'),
    currency: strip(r.Crcy), ref: `${rep.file} line ${line}`,
  }))
  const totals = new Map<string, Dec>()
  for (const f of rep.footer) {
    const cells = f.split(';')
    const label = cells.find(c => c.includes('Material cost'))
    if (label) totals.set(stripZeros(label.trim().split(/\s+/).pop()!.replace(/:$/, '')), req(euDecimal(cells[8]), 'material cost'))
  }
  let costingDate: string | null = null
  for (const t of rep.titleLines) {
    const m = /Costing date:\s*(\d{2}\.\d{2}\.\d{4})/.exec(t)
    if (m) costingDate = sapDate(m[1]!)
  }
  if (!costingDate) log.add('costing-date-missing', 'warning', 'no "Costing date" in the costed BOM header', rep.file)
  return { lines, totals, costingDate }
}

export interface ConditionRow { vendorId: string, vendorName: string, materialId: string, materialDesc: string, netPrice: Dec, currency: string, per: number, uom: string, validFrom: string, validTo: string, ref: string }
export function readConditions(path: string, log: FlagLog): ConditionRow[] {
  const rep = readReport(path, CONDITIONS_HEADER, log)
  return rep.rows.map(({ cells: r, line }) => ({
    vendorId: stripZeros(r.Vendor), vendorName: strip(r['Vendor name']), materialId: stripZeros(r.Material),
    materialDesc: strip(r['Material description']), netPrice: req(euDecimal(r['Net price']), 'Net price'), currency: strip(r.Crcy),
    per: req(euDecimal(r.Per), 'Per').toNumber(), uom: strip(r.UoM), validFrom: sapDate(r['Valid from']!)!,
    validTo: sapDate(r['Valid to']!)!, ref: `${rep.file} line ${line}`,
  }))
}
