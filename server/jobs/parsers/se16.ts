// SAP SE16 table dumps: tab separated, title lines on top. MARA (materials), LFA1 (vendors),
// TCURR (exchange rates, GDATU stored as the inverted date 99999999 - yyyymmdd).
import { basename } from 'node:path'
import { D, type Dec } from '../../../shared/utils/money'
import { readText } from './sapCsv'
import { strip, stripZeros } from './common'

export const MARA = 'SE16_MARA.txt'
export const LFA1 = 'SE16_LFA1.txt'
export const TCURR = 'SE16_TCURR.txt'

function readTable(path: string, columns: string[]): { cells: Record<string, string>, line: number }[] {
  const lines = readText(path).split(/\r?\n/)
  const start = lines.findIndex(l => l.includes('\t'))
  if (start < 0) throw new Error(`${basename(path)}: no tab-separated header`)
  const header = lines[start]!.split('\t').map(h => h.trim())
  if (header.join('|') !== columns.join('|')) throw new Error(`${basename(path)}: unexpected columns ${header.join(', ')}`)
  return lines.slice(start + 1).map((ln, i) => ({ ln, line: start + 2 + i })).filter(x => x.ln.trim())
    .map(({ ln, line }) => ({ cells: Object.fromEntries(header.map((h, j) => [h, ln.split('\t')[j] ?? ''])), line }))
}

export interface Material { materialId: string, type: string, group: string, description: string, uom: string }
export function readMaterials(path: string): Material[] {
  return readTable(path, ['MATNR', 'MTART', 'MATKL', 'MAKTX', 'MEINS', 'ERSDA']).map(({ cells: c }) => ({
    materialId: stripZeros(c.MATNR), type: strip(c.MTART), group: strip(c.MATKL), description: strip(c.MAKTX), uom: strip(c.MEINS),
  }))
}

export interface Vendor { vendorId: string, name: string, country: string, city: string, currency: string }
export function readVendors(path: string): Vendor[] {
  return readTable(path, ['LIFNR', 'NAME1', 'LAND1', 'ORT01', 'WAERS']).map(({ cells: c }) => ({
    vendorId: stripZeros(c.LIFNR), name: strip(c.NAME1), country: strip(c.LAND1), city: strip(c.ORT01), currency: strip(c.WAERS),
  }))
}

/** '79759898' -> '2024-01-01' */
export function invertedDate(gdatu: string): string {
  const s = String(99999999 - Number.parseInt(strip(gdatu), 10))
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
}

export interface FxRate { from: string, to: string, validFrom: string, rate: Dec }
export function readFx(path: string): FxRate[] {
  return readTable(path, ['KURST', 'FCURR', 'TCURR', 'GDATU', 'UKURS', 'FFACT', 'TFACT']).map(({ cells: c }) => ({
    from: strip(c.FCURR), to: strip(c.TCURR), validFrom: invertedDate(c.GDATU!),
    rate: new D(strip(c.UKURS)).times(strip(c.TFACT)).div(strip(c.FFACT)),
  }))
}
