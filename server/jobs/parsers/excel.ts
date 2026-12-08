// exceljs helpers. Formula cells are never calculated: their formula text is kept and flagged.
import type ExcelJS from 'exceljs'

export const YELLOW = 'FFF2CC' // legend in every price list: "yellow = no reply yet from supplier"

export function isSlaveMerged(cell: ExcelJS.Cell): boolean {
  return cell.isMerged && cell.master.address !== cell.address
}

export function isFormula(cell: ExcelJS.Cell): boolean {
  const v = cell.value as unknown
  return !!v && typeof v === 'object' && ('formula' in (v as object) || 'sharedFormula' in (v as object))
}

/** Plain value of a cell: number | string | Date | boolean | null. Merged non-master cells are empty. */
export function cellValue(cell: ExcelJS.Cell): unknown {
  if (isSlaveMerged(cell)) return null
  const v = cell.value as unknown
  if (v === null || v === undefined) return null
  if (v instanceof Date || typeof v !== 'object') return v
  const o = v as Record<string, unknown>
  if ('richText' in o) return (o.richText as { text: string }[]).map(t => t.text).join('')
  if ('formula' in o) return `=${String(o.formula)}`
  if ('sharedFormula' in o) return `=${String(o.sharedFormula)}`
  if ('text' in o) return String(o.text)
  if ('error' in o) return String(o.error)
  return null
}

export function cellText(cell: ExcelJS.Cell): string {
  const v = cellValue(cell)
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).trim()
}

export function fillRgb(cell: ExcelJS.Cell): string | null {
  const f = cell.fill as ExcelJS.FillPattern | undefined
  if (!f || f.type !== 'pattern' || f.pattern !== 'solid') return null
  const argb = f.fgColor?.argb
  return typeof argb === 'string' ? argb.slice(-6).toUpperCase() : null
}
