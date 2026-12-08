// Supplier name variants -> SAP vendor IDs (LFA1). Reviewed aliases (Phase 1) first, then
// normalise + exact + unique prefix match. Anything else is flagged, never guessed.
import { strip } from './common'

const LEGAL = ['SDN BHD', 'SDN. BHD.', 'BHD', 'CO LTD', 'CO., LTD.', 'CO. LTD', 'COMPANY LIMITED', 'LIMITED', 'LTD',
  'GMBH', 'INC', 'JSC', 'PLC', 'LLC', 'CORP', 'CORPORATION']
const clean = (s: string) => s.toUpperCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim()
const SUFFIXES = [...new Set(LEGAL.map(clean))].sort((a, b) => b.length - a.length)

export function normalise(name: string): string {
  let s = clean(name ?? '')
  for (const suf of SUFFIXES) if (s.endsWith(` ${suf}`)) s = s.slice(0, -suf.length).trim()
  return s
}

export function parseAliasCsv(text: string): Map<string, string | null> {
  const out = new Map<string, string | null>()
  const [head, ...rows] = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
  const cols = head!.split(',')
  const ia = cols.indexOf('alias'), iv = cols.indexOf('vendor_id')
  for (const r of rows) {
    const c = r.split(',')
    out.set(c[ia]!, c[iv] ? c[iv]! : null)
  }
  return out
}

export class SupplierMapper {
  private cache = new Map<string, string | null>()
  private norm: { id: string, n: string }[]
  constructor(vendors: { vendorId: string, name: string }[], private reviewed: Map<string, string | null> = new Map()) {
    this.norm = vendors.map(v => ({ id: v.vendorId, n: normalise(v.name) }))
  }

  vendorId(alias: string): string | null {
    const a = strip(alias)
    if (this.cache.has(a)) return this.cache.get(a)!
    let id: string | null = null
    if (this.reviewed.has(a)) {
      const r = this.reviewed.get(a)!
      id = r && this.norm.some(v => v.id === r) ? r : null
      if (r === null || id) { this.cache.set(a, id); return id }
    }
    const n = normalise(a)
    const exact = this.norm.filter(v => v.n === n)
    if (exact.length === 1) id = exact[0]!.id
    else {
      const words = n.split(' ').filter(Boolean)
      const prefix = this.norm.filter(v => words.length && v.n.split(' ').slice(0, words.length).join(' ') === words.join(' '))
      if (prefix.length === 1) id = prefix[0]!.id
    }
    this.cache.set(a, id)
    return id
  }
}
