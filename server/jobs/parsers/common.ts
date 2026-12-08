// Cleaning helpers shared by the parsers (ported from Phase 1/2, docs/phase1/data_issues.md).
import { D, type Dec } from '../../../shared/utils/money'

export interface Flag { kind: string, severity: 'info' | 'warning' | 'error', message: string, sourceRef?: string, value?: string }
export class FlagLog {
  readonly flags: Flag[] = []
  add(kind: string, severity: Flag['severity'], message: string, sourceRef = '', value = '') {
    this.flags.push({ kind, severity, message, sourceRef, value: String(value).slice(0, 200) })
  }
}

export const strip = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim())

/** '000000000000200001' -> '200001' */
export const stripZeros = (v: unknown): string => strip(v).replace(/^0+/, '') || '0'

/** BOM item number as 4 digits: 10, '10', '0010' -> '0010' */
export function itemNo(v: unknown): string {
  let s = strip(v)
  if (s.endsWith('.0')) s = s.slice(0, -2)
  return /^\d+$/.test(s) ? s.padStart(4, '0') : s
}

/** SAP European number: '1.000' -> 1000, '0,70012' -> 0.70012, '3,45-' -> -3.45 */
export function euDecimal(v: unknown): Dec | null {
  let s = strip(v)
  if (!s) return null
  if (s.endsWith('-')) s = `-${s.slice(0, -1)}`
  s = s.replace(/\./g, '').replace(',', '.')
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`not a European number: ${String(v)}`)
  return new D(s)
}

/** Exact decimal from an Excel number (shortest round-trip text, so 0.5602 stays 0.5602). */
export function numberToDec(n: number): Dec {
  return new D(String(n))
}

export interface ParsedPrice { value: Dec | null, raw: string, kind: 'number' | 'text-with-currency' | 'text-number' | 'blank' | 'unparsed', currencyInText?: string }
const CUR_NUM = /^([A-Z]{3})\s*(\d+(?:\.\d+)?)$/

export function excelPrice(v: unknown): ParsedPrice {
  if (v === null || v === undefined || strip(v) === '') return { value: null, raw: '', kind: 'blank' }
  if (typeof v === 'number') return { value: numberToDec(v), raw: String(v), kind: 'number' }
  if (typeof v === 'boolean') return { value: null, raw: String(v), kind: 'unparsed' }
  const s = strip(v)
  const m = CUR_NUM.exec(s)
  if (m) return { value: new D(m[2]!), raw: s, kind: 'text-with-currency', currencyInText: m[1] }
  if (/^\d+(\.\d+)?$/.test(s)) return { value: new D(s), raw: s, kind: 'text-number' }
  return { value: null, raw: s, kind: 'unparsed' }
}

export function excelPer(v: unknown): { per: number | null, kind: 'number' | 'text-pc' | 'blank' | 'unparsed' } {
  const s = strip(v)
  if (!s) return { per: null, kind: 'blank' }
  if (['pc', 'pcs', 'ea'].includes(s.toLowerCase())) return { per: 1, kind: 'text-pc' }
  if (/^\d+(\.0+)?$/.test(s)) return { per: Number.parseInt(s, 10), kind: 'number' }
  return { per: null, kind: 'unparsed' }
}

export interface ParsedDate { value: string | null, raw: string, kind: string, ambiguous: boolean }
const MON = /^(\d{1,2})-([A-Za-z]{3})-(\d{2})$/
const SLASH = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/
const ISO = /^\d{4}-\d{2}-\d{2}$/
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')

function validYmd(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

/** Excel date cells: real dates, '01-Jan-27', '01/10/2025' (read dd/mm, flagged when ambiguous), ISO. */
export function excelDate(v: unknown): ParsedDate {
  if (v === null || v === undefined || strip(v) === '') return { value: null, raw: '', kind: 'blank', ambiguous: false }
  if (v instanceof Date) {
    const iso = v.toISOString().slice(0, 10)
    return { value: iso, raw: iso, kind: 'excel', ambiguous: false }
  }
  const s = strip(v)
  let m = MON.exec(s)
  if (m) {
    const mon = MONTHS.indexOf(m[2]!.toLowerCase())
    const val = mon >= 0 ? validYmd(2000 + Number(m[3]), mon + 1, Number(m[1])) : null
    return { value: val, raw: s, kind: val ? 'dd-Mon-yy' : 'unparsed', ambiguous: false }
  }
  m = SLASH.exec(s)
  if (m) {
    const a = Number(m[1]), b = Number(m[2]), y = Number(m[3])
    const val = validYmd(y, b, a)
    return { value: val, raw: s, kind: val ? 'slash' : 'unparsed', ambiguous: !!val && a <= 12 && b <= 12 && a !== b }
  }
  if (ISO.test(s)) {
    const [y, mo, d] = s.split('-').map(Number)
    const val = validYmd(y!, mo!, d!)
    return { value: val, raw: s, kind: val ? 'iso' : 'unparsed', ambiguous: false }
  }
  return { value: null, raw: s, kind: 'unparsed', ambiguous: false }
}

/** 'L' / 'Local' -> Local, 'OS' / 'Overseas' -> Overseas; '(FIXED)' marks a single fixed supplier. */
export function origin(v: unknown): string | null {
  const s = strip(v).toUpperCase().replace('(FIXED)', '').trim()
  if (s === 'L' || s === 'LOCAL') return 'Local'
  if (s === 'OS' || s === 'OVERSEAS') return 'Overseas'
  return s || null
}

/** CSV/formula-injection guard for files a spreadsheet may open. */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
}
