// The answer without AI: the same table, the reasons as written, grouped by a keyword theme.
// Used when there is no key, the AI times out after its retries, its output is unusable, the
// user's hourly limit or the daily cost cap is reached.
import type { Comparison } from '../comparison'
import { themeOf } from '../../jobs/parsers/remarks'
import type { Answer, ThemeOut } from './schema'
import { codeSummary, codeUnexplained } from './validate'

export function fallbackAnswer(c: Comparison, reason: string): Answer {
  const themes = new Map<string, ThemeOut>()
  for (const it of c.items.filter(i => i.direction !== 'none').sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change)))) {
    for (const id of it.sourceIds) {
      const s = c.sources[id]!
      if (s.status !== 'explained') continue
      const theme = themeOf(s.reason)
      const t = themes.get(theme) ?? { theme, explanation: 'Reasons grouped by keyword (no AI). Each reason is shown exactly as written.', quotes: [] }
      t.quotes.push({ itemId: it.materialId, itemName: it.description, supplier: s.supplier, date: s.date, quote: s.reason, sourceId: s.id, kind: s.kind, ref: s.ref, submissionId: s.submissionId, addedByCode: true })
      themes.set(theme, t)
    }
  }
  return {
    mode: 'fallback', summary: codeSummary(c), themes: [...themes.values()].sort((a, b) => b.quotes.length - a.quotes.length),
    unexplained: codeUnexplained(c), warnings: c.warnings, unverified: [], fxNotes: c.fxNotes, fallbackReason: reason,
    model: '', promptVersion: '', latencyMs: null, inputTokens: null, outputTokens: null, costMyr: null,
  }
}
