// Item manager's Excel price lists: 4 layouts detected from the header row (data_issues.md P1-P23).
// Each row keeps file!sheet!row so every legacy reason can be traced.
import ExcelJS from 'exceljs'
import { basename } from 'node:path'
import type { Dec } from '../../../shared/utils/money'
import type { FlagLog} from './common';
import { excelDate, excelPer, excelPrice, origin, strip } from './common'
import { YELLOW, cellText, cellValue, fillRgb, isFormula } from './excel'
import { cleanRemark, reasonStatus, type ReasonStatus } from './remarks'

const LAYOUTS: Record<string, string> = {
  'Date|Supplier|Cur|Price|Why': 'A',
  'Eff. Date|Supplier Name|Origin|CCY|UOM Qty|Unit Price|chg %|Supplier remarks|Recv': 'B',
  'No.|Date|Vendor|Curr|Before|After|Chg|Remarks': 'C',
  'Supplier|Local/OS|Effective|Cur|Per|Old Price|New Price|%|Reason (supplier)|Date rec\'d': 'D',
}
const COLUMN_MAP: Record<string, Record<string, string>> = {
  A: { date: 'Date', supplier: 'Supplier', currency: 'Cur', price: 'Price', remark: 'Why' },
  B: { date: 'Eff. Date', supplier: 'Supplier Name', origin: 'Origin', currency: 'CCY', per: 'UOM Qty', price: 'Unit Price', remark: 'Supplier remarks' },
  C: { date: 'Date', supplier: 'Vendor', currency: 'Curr', oldPrice: 'Before', price: 'After', remark: 'Remarks' },
  D: { supplier: 'Supplier', origin: 'Local/OS', date: 'Effective', currency: 'Cur', per: 'Per', oldPrice: 'Old Price', price: 'New Price', remark: 'Reason (supplier)' },
}
export const PRICE_LIST_RE = /^PriceList_(\d+)_(.+)\.xlsx$/i
const SEPARATOR = /^-+\s*\d{4}\s*-+$/

export interface PriceListEntry {
  materialId: string, supplierRaw: string, effectiveDate: string | null, dateAmbiguous: boolean, currency: string,
  price: Dec | null, per: number | null, origin: string | null, remark: string, reasonStatus: ReasonStatus,
  noReply: boolean, flags: string[], ref: string
}

export async function readPriceList(path: string, log: FlagLog): Promise<PriceListEntry[]> {
  const file = basename(path)
  const m = PRICE_LIST_RE.exec(file)
  if (!m) throw new Error('file name is not PriceList_<item>_<NAME>.xlsx')
  const materialId = m[1]!
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path)
  const ws = wb.worksheets[0]
  if (!ws) throw new Error('workbook has no sheet')
  const ncol = Math.max(ws.columnCount, 12)

  let layout = '', headerRow = 0, header: string[] = []
  for (let r = 1; r <= 15 && !layout; r++) {
    const texts = Array.from({ length: ncol }, (_, i) => cellText(ws.getRow(r).getCell(i + 1)))
    const key = texts.filter(Boolean).join('|')
    if (LAYOUTS[key]) { layout = LAYOUTS[key]!; headerRow = r; header = texts }
  }
  if (!layout) throw new Error('no known header row (expected one of the 4 price-list layouts)')
  const col: Record<string, number> = {}
  for (const [name, text] of Object.entries(COLUMN_MAP[layout]!)) col[name] = header.indexOf(text) + 1

  const out: PriceListEntry[] = []
  let currentSupplier = ''
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const ref = `${file}!${ws.name}!${r}`
    const cells = Array.from({ length: ncol }, (_, i) => row.getCell(i + 1))
    const texts = cells.map(cellText)
    if (!texts.some(Boolean)) continue
    if (SEPARATOR.test(texts[0]!) && !texts.slice(1).some(Boolean)) continue
    const val = (name: string): unknown => {
      if (!col[name]) return null
      const c = row.getCell(col[name]!)
      if (isFormula(c)) log.add('formula-cell', 'warning', `cell ${c.address} holds a formula; kept as text, not run`, ref)
      return cellValue(c)
    }
    const flags: string[] = []
    let supplier = strip(val('supplier'))
    if (layout === 'D') {
      if (supplier) currentSupplier = supplier
      else supplier = currentSupplier
    }
    if (!supplier) { flags.push('supplier-missing'); log.add('supplier-missing', 'warning', 'row has no supplier name', ref) }

    const d = excelDate(val('date'))
    if (!d.value) { flags.push('date-unreadable'); log.add('date-unreadable', 'warning', `date '${d.raw}' could not be read`, ref, d.raw) }
    if (d.ambiguous) { flags.push('date-ambiguous'); log.add('date-ambiguous', 'warning', `'${d.raw}' could be day/month or month/day; read as ${d.value} (day/month)`, ref, d.raw) }

    const cur = strip(val('currency')).toUpperCase()
    const p = excelPrice(val('price'))
    if (p.kind.startsWith('text')) flags.push('price-was-text')
    if (p.currencyInText && p.currencyInText !== cur) { flags.push('price-currency-differs'); log.add('price-currency-differs', 'warning', `price text says ${p.currencyInText}, currency column says ${cur}`, ref, p.raw) }
    if (p.kind === 'unparsed') { flags.push('price-unreadable'); log.add('price-unreadable', 'warning', `price '${p.raw}' could not be read`, ref, p.raw) }

    const per = col.per ? excelPer(val('per')).per : null
    const yellow = cells.some(c => fillRgb(c) === YELLOW)
    const remark = cleanRemark(val('remark'))
    if (yellow) { flags.push('no-reply'); log.add('no-reply', 'warning', 'yellow row: no reply yet from the supplier', ref, remark) }
    out.push({
      materialId, supplierRaw: supplier, effectiveDate: d.value, dateAmbiguous: d.ambiguous, currency: cur,
      price: yellow ? null : p.value, per, origin: col.origin ? origin(val('origin')) : null, remark,
      reasonStatus: reasonStatus(remark, yellow), noReply: yellow, flags, ref,
    })
  }
  return out
}
