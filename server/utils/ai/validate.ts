// Validator (from Phase 2): nothing the AI says reaches the page unless the data backs it.
// - every source ID must exist and be usable (explained / vague)
// - every quote must be an exact, non-empty part of that source's reason text
// - the quote must belong to the item it is listed under, and that item must have changed
// - the unexplained list is the code's list; changed items the AI left out are added from the data
// - every number in the summary / theme explanations must be one the code produced, and the
//   direction must match. Otherwise the code's text is used.
import type { Comparison } from '../comparison'
import { THEMES } from '../../jobs/parsers/remarks'
import type { Answer, LlmAnswer, Quote, ThemeOut } from './schema'

const NUM = /(?<![\w.])[-+]?(?:RM\s?)?\d+(?:[.,]\d+)?%?/g
const DOWN = /\b(fell|fall|falls|decreas\w*|dropped|drop|went down|lower|cheaper|reduc\w*)\b/i
const UP = /\b(rose|rise|rises|increas\w*|went up|higher|up)\b/i

function allowedNumbers(c: Comparison): Set<string> {
  const vals: string[] = [c.totals.old, c.totals.sap, c.totals.recost, c.totals.change, c.totals.oldToSap, c.totals.sapToRecost]
  if (c.totals.pct) vals.push(c.totals.pct)
  for (const i of c.items) {
    vals.push(i.change, i.sap, i.recost, i.sapDelta, i.subDelta, i.qty)
    if (i.old) vals.push(i.old)
    if (i.pctOfTotal) vals.push(i.pctOfTotal)
    for (const v of i.vendors) vals.push(v.used, v.sapPrice, ...(v.oldPrice ? [v.oldPrice] : []))
    vals.push(i.materialId)
  }
  for (const n of c.fxNotes.join(' ').match(/\d+(\.\d+)?/g) ?? []) vals.push(n)
  const out = new Set<string>()
  for (const v of vals) {
    const n = Number(v.replace('-', ''))
    if (Number.isNaN(n)) continue
    for (let dp = 0; dp <= 4; dp++) out.add(n.toFixed(dp))
    out.add(v.replace(/^-/, ''))
  }
  for (let i = 0; i <= 31; i++) out.add(String(i))
  for (const d of [c.costingDate, c.sapCostingDate, c.oldCostingDate]) for (const part of d.split('-')) { out.add(part); out.add(String(Number(part))) }
  out.add('2025'); out.add('2026'); out.add('2027')
  for (const s of Object.values(c.sources)) { out.add(String(s.submissionId ?? '')); out.add(s.id.split('-')[1]!) }
  return out
}

export function checkText(c: Comparison, text: string, checkDirection: boolean): string | null {
  const allowed = allowedNumbers(c)
  for (const m of text.match(NUM) ?? []) {
    const n = m.replace(/RM\s?/, '').replace(/%$/, '').replace(/^[+-]/, '').replace(',', '.')
    if (!allowed.has(n) && !allowed.has(n.replace(/^0+(?=\d)/, ''))) return `a number that is not in the data (${m})`
  }
  if (checkDirection) {
    const first = text.split(/[.;]/)[0] ?? ''
    const ch = Number(c.totals.change)
    if (ch > 0 && DOWN.test(first) && !UP.test(first)) return 'it said the cost went down, but it went up'
    if (ch < 0 && UP.test(first) && !DOWN.test(first)) return 'it said the cost went up, but it went down'
  }
  return null
}

export function codeSummary(c: Comparison): string {
  const ch = Number(c.totals.change)
  const dir = ch > 0 ? 'rose' : ch < 0 ? 'fell' : 'did not change'
  const top = c.items.filter(i => i.direction !== 'none').sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change))).slice(0, 3)
  let s = `The material cost of ${c.productId} ${c.description} ${dir} from RM ${c.totals.old} (FY2025) to RM ${c.totals.recost} (re-costed on ${c.costingDate}), a change of RM ${c.totals.change}${c.totals.pct ? ` (${c.totals.pct}%)` : ''}.`
  if (top.length) s += ` The biggest contributions are ${top.map(i => `${i.description} (RM ${i.change})`).join(', ')}.`
  const n = c.items.filter(i => i.reasonStatus === 'unexplained').length
  if (n) s += ` ${n} changed item(s) have no reason recorded.`
  return s
}

function quoteOf(c: Comparison, sid: string, text: string, addedByCode: boolean): Quote {
  const s = c.sources[sid]!
  const it = c.items.find(i => i.materialId === s.itemId)
  return { itemId: s.itemId, itemName: it?.description ?? s.itemId, supplier: s.supplier, date: s.date, quote: text, sourceId: s.id, kind: s.kind, ref: s.ref, submissionId: s.submissionId, addedByCode }
}

export function codeUnexplained(c: Comparison): Answer['unexplained'] {
  return c.items.filter(i => i.reasonStatus === 'unexplained' || i.reasonStatus === 'fx_only')
    .sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change)))
    .map(i => ({ itemId: i.materialId, itemName: i.description, note: i.reasonStatus === 'fx_only' ? 'suppliers kept their prices; the exchange rate moved the cost' : 'no reason recorded' }))
}

export interface ValidationReport { quotes: number, quotesOk: number, badSource: number, badQuote: number, wrongItem: number, notAReason: number, itemsMissing: number, summaryReplaced: boolean, explanationsReplaced: number, passed: boolean }

export function validateAnswer(c: Comparison, ans: LlmAnswer): { answer: Omit<Answer, 'model' | 'promptVersion' | 'latencyMs' | 'inputTokens' | 'outputTokens' | 'costMyr'>, report: ValidationReport } {
  const unverified: string[] = []
  const r: ValidationReport = { quotes: 0, quotesOk: 0, badSource: 0, badQuote: 0, wrongItem: 0, notAReason: 0, itemsMissing: 0, summaryReplaced: false, explanationsReplaced: 0, passed: false }
  const changed = new Set(c.items.filter(i => i.direction !== 'none').map(i => i.materialId))
  const themes = new Map<string, ThemeOut>()
  const covered = new Set<string>()
  const seen = new Set<string>()
  for (const t of ans.themes) {
    const name = (THEMES as readonly string[]).includes(t.theme.trim().toLowerCase()) ? t.theme.trim().toLowerCase() : 'other'
    let expl = t.explanation.trim()
    const why = checkText(c, expl, false)
    if (why) { r.explanationsReplaced++; unverified.push(`explanation of '${name}' replaced: ${why}`); expl = 'Reasons quoted below.' }
    const out = themes.get(name) ?? { theme: name, explanation: expl, quotes: [] }
    themes.set(name, out)
    for (const q of t.items) {
      r.quotes++
      const sid = q.source_id.trim().toUpperCase()
      const s = c.sources[sid]
      const label = `${sid} '${q.quote.slice(0, 60)}'`
      if (!s) { r.badSource++; unverified.push(`${label}: source ID does not exist`); continue }
      if (s.status !== 'explained') { r.notAReason++; unverified.push(`${label}: that source has no usable reason`); continue }
      const quote = q.quote.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
      if (quote.length < 2 || !s.reason.includes(quote)) { r.badQuote++; unverified.push(`${label}: quote is not exactly in the reason text`); continue }
      if (q.item_id.trim() !== s.itemId || !changed.has(s.itemId)) { r.wrongItem++; unverified.push(`${label}: does not belong to item ${q.item_id}`); continue }
      if (seen.has(`${sid}|${quote}`)) continue
      seen.add(`${sid}|${quote}`)
      out.quotes.push(quoteOf(c, sid, quote, false))
      covered.add(s.itemId)
      r.quotesOk++
    }
  }
  const themeList = [...themes.values()].filter(t => t.quotes.length)
  for (const t of themes.values()) if (!t.quotes.length) unverified.push(`theme '${t.theme}' removed: none of its quotes could be verified`)

  const unexplained = codeUnexplained(c)
  const unexplainedIds = new Set(unexplained.map(u => u.itemId))
  const missing = c.items.filter(i => changed.has(i.materialId) && !covered.has(i.materialId) && !unexplainedIds.has(i.materialId))
  r.itemsMissing = missing.length
  if (missing.length) {
    const added: ThemeOut = { theme: 'added from the data', explanation: 'The AI answer did not mention these items. Their reasons are shown as written.', quotes: [] }
    for (const it of missing) {
      const usable = it.sourceIds.filter(id => c.sources[id]!.status === 'explained')
      for (const id of usable) added.quotes.push(quoteOf(c, id, c.sources[id]!.reason, true))
      if (!usable.length) unexplained.push({ itemId: it.materialId, itemName: it.description, note: 'no reason recorded' })
    }
    if (added.quotes.length) themeList.push(added)
  }

  let summary = ans.summary.trim()
  const why = summary ? checkText(c, summary, true) : 'the summary was empty'
  if (why) { r.summaryReplaced = true; unverified.push(`summary replaced by the calculated one: ${why}`); summary = codeSummary(c) }
  r.passed = unverified.length === 0
  return { answer: { mode: 'ai', summary, themes: themeList, unexplained, warnings: c.warnings, unverified, fxNotes: c.fxNotes, fallbackReason: '' }, report: r }
}
