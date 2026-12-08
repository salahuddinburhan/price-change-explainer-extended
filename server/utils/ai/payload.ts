// What is sent to the AI: only the fields needed (item, contribution, supplier name, reason text,
// source / submission ID). No prices per vendor, no user data, no emails. Reasons are wrapped as
// untrusted <reason> data.
import type { Comparison } from '../comparison'

export function buildPayload(c: Comparison) {
  const changed = c.items.filter(i => i.direction !== 'none')
  const usedSources = new Set(changed.flatMap(i => i.sourceIds))
  const payload = {
    product: `${c.productId} ${c.description}`,
    compared: { from: `FY2025 costing ${c.oldCostingDate}`, sap: `SAP costed BOM ${c.sapCostingDate}`, to: `re-costed with approved prices on ${c.costingDate}` },
    totals: { old_myr: c.totals.old, sap_myr: c.totals.sap, recosted_myr: c.totals.recost, change_myr: c.totals.change, change_pct: c.totals.pct,
      direction: Number(c.totals.change) > 0 ? 'up' : Number(c.totals.change) < 0 ? 'down' : 'unchanged' },
    changed_items: changed.map(i => ({ item_id: i.materialId, description: i.description, contribution_myr: i.change, pct_of_total_change: i.pctOfTotal,
      direction: i.direction, reason_status: i.reasonStatus, source_ids: i.sourceIds })),
    sources: [...usedSources].map(id => c.sources[id]!).map(s => ({ source_id: s.id, item_id: s.itemId, supplier: s.supplier, date: s.date,
      kind: s.kind === 'submission' ? 'approved supplier submission' : 'legacy price list remark', status: s.status })),
    fx_notes: c.fxNotes,
    warnings: c.warnings,
  }
  const reasons = [...usedSources].map(id => c.sources[id]!)
    .map(s => `<reason source_id="${s.id}">${s.reason.replace(/<\/?reason[^>]*>/gi, '')}</reason>`).join('\n')
  return { payload, reasons }
}

export function renderPrompt(template: string, c: Comparison): { system: string, user: string } {
  const normalized = template.replace(/\r\n/g, '\n')
  const system = normalized.split('## system')[1]!.split('## user')[0]!.trim()
  const userT = normalized.split('## user')[1]!.trim()
  const { payload, reasons } = buildPayload(c)
  const json = JSON.stringify(payload, null, 1)
  return { system, user: userT.replace('{payload}', () => json).replace('{reasons}', () => reasons || '(none)') }
}
