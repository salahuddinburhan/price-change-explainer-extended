// Frozen FY2025 costing sheets: Old Product Bom/OldBOM_FY<yyyy>_<product>_<NAME>.xlsx.
// Sheet 'Costing FY2025': category headings, item rows (Item in column A) followed by one row
// per extra supplier, sub-totals and a totals block.
import ExcelJS from 'exceljs'
import { basename } from 'node:path'
import type { Dec } from '../../../shared/utils/money'
import type { FlagLog} from './common';
import { excelPrice, itemNo, strip } from './common'
import { cellText, cellValue, isFormula } from './excel'

export const OLD_BOM_RE = /^OldBOM_FY(\d{4})_(\d+)_(.+)\.xlsx$/i
const HEADER = ['Item', 'Part No', 'Part Description', 'Qty', 'UoM', 'Supplier', 'Origin', 'Cur', 'Price', 'Per', 'MYR / unit', 'Unit Cost (avg)', 'Ext. Cost', '% of Matl']

export interface OldLine { itemNo: string, materialId: string, description: string, qty: Dec | null, unitCost: Dec | null, extCost: Dec | null, ref: string }
export interface OldBom { productId: string, productDesc: string, costingDate: string | null, lines: OldLine[], materialTotal: Dec | null, ref: string }

const num = (v: unknown) => excelPrice(v).value

export async function readOldBom(path: string, log: FlagLog): Promise<OldBom> {
  const file = basename(path)
  const m = OLD_BOM_RE.exec(file)
  if (!m) throw new Error('file name is not OldBOM_FY<year>_<product>_<NAME>.xlsx')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path)
  const ws = wb.worksheets.find(w => w.name.toLowerCase().startsWith('costing'))
  if (!ws) throw new Error(`no 'Costing' sheet (sheets: ${wb.worksheets.map(w => w.name).join(', ')})`)

  let headerRow = 0
  for (let r = 1; r <= 25 && !headerRow; r++) {
    const t = HEADER.map((_, i) => cellText(ws.getRow(r).getCell(i + 1)))
    if (t.join('|') === HEADER.join('|')) headerRow = r
  }
  if (!headerRow) throw new Error('no costing header row (Item / Part No / ... / % of Matl)')
  const productId = cellText(ws.getCell('C2'))
  if (productId !== m[2]) log.add('product-id-mismatch', 'warning', `file name says ${m[2]}, sheet says ${productId}`, file)
  const cd = cellValue(ws.getCell('G3'))
  const costingDate = cd instanceof Date ? cd.toISOString().slice(0, 10) : null

  const lines: OldLine[] = []
  let materialTotal: Dec | null = null
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const cells = Array.from({ length: 14 }, (_, i) => row.getCell(i + 1))
    if (cells.some(isFormula)) log.add('formula-cell', 'warning', 'row holds a formula; kept as text, not run', `${file}!${ws.name}!${r}`)
    const v = cells.map(cellValue)
    if (!v.some(x => strip(x))) continue
    const a = strip(v[0])
    const low = a.toLowerCase()
    if (low.startsWith('sub-total') || low.startsWith('unit cost =')) continue
    if (low.startsWith('total material')) { materialTotal = num(v[12]); continue }
    if (/^(assembly labour|factory overhead|total product)/.test(low)) continue
    if (a && !v.slice(1).some(x => strip(x))) continue // category heading
    if (a) {
      const ext = num(v[12])
      lines.push({ itemNo: itemNo(a), materialId: strip(v[1]), description: strip(v[2]), qty: num(v[3]), unitCost: num(v[11]), extCost: ext, ref: `${file}!${ws.name}!${r}` })
      if (!ext) log.add('old-line-no-cost', 'warning', 'item row has no Ext. Cost', `${file}!${ws.name}!${r}`)
    }
    // rows with an empty Item column and a supplier are extra suppliers of the item above (not needed here)
  }
  if (!materialTotal) log.add('total-missing', 'warning', 'no TOTAL MATERIAL COST found', file)
  return { productId, productDesc: cellText(ws.getCell('F2')), costingDate, lines, materialTotal, ref: `${file}!${ws.name}` }
}
