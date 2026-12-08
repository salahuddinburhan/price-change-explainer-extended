// Legacy price-list remarks: trimmed only (typos, case and Malay kept, so quotes stay exact),
// classified as explained / vague / none / no_reply, and given a keyword theme for the fallback.
import { strip } from './common'

export type ReasonStatus = 'explained' | 'vague' | 'none' | 'no_reply'
const BLANK = new Set(['', '-', '--', '- ?', 'n/a', 'na'])
const POINTERS = new Set(['see email', 'tbc', 'supplier to revert', 'chasing, no reply yet'])
const VAGUE = new Set(['price up', 'increase', 'supplier said cost up', 'price down', 'decrease', 'price increase', 'cost up', 'price revision'])

export const cleanRemark = (v: unknown): string => strip(v).replace(/\s+/g, ' ')

const stripQ = (s: string) => s.replace(/[ .!?]+$/, '')

export function reasonStatus(remark: string, noReply: boolean): ReasonStatus {
  const low = remark.trim().toLowerCase()
  if (noReply) return 'no_reply'
  if (BLANK.has(low) || POINTERS.has(stripQ(low))) return 'none'
  if (VAGUE.has(stripQ(low)) || /^(?:annual )?(?:price|cost) (?:adjustment|revision|increase|decrease)(?: for (?:next year|20\d{2}))?$/.test(stripQ(low))) return 'vague'
  return 'explained'
}

/** Vague check for a supplier's submitted reason (shown to the item manager as a hint). */
export function isVagueReason(reason: string): boolean {
  return reasonStatus(reason, false) !== 'explained'
}

export const THEMES = ['raw material', 'labour', 'freight and logistics', 'exchange rate', 'energy', 'tariff and duty',
  'discount and commercial terms', 'general increase', 'no change', 'other'] as const
export type Theme = (typeof THEMES)[number]

const THEME_PATTERNS: [Theme, RegExp][] = [
  ['energy', /electricity|energy|power tariff/],
  ['exchange rate', /exchange|currency|\bfx\b|f ?x ?i|usd stronger|rmb|eur rate|\brate adjust/],
  ['tariff and duty', /tariff|duty|dtuy|import/],
  ['freight and logistics', /freight|shipping|container|red sea|ocean|sea freight|logistic/],
  ['labour', /labou?r|labuor|laboru|wage|gaji|worker/],
  ['raw material', /resin|oil|petrochem|plastic|alumin|\balu\b|aul ingot|copper|steel|nickel|metal|raw material|material cost|mateiral|lme|ingot|\bpp\b/],
  ['discount and commercial terms', /discount|promo|proom|competitive|better price|commitment|volume|moq/],
  ['no change', /no change|unchanged|same as last year|hold price/],
  ['general increase', /inflation|general cost|annual|yearly|revision|revisino|review|rpice|across the board|increment|upgrade|adjustment|adjutsed|price up|increase|cost up/],
]

export function themeOf(text: string): Theme {
  const low = text.toLowerCase()
  for (const [name, re] of THEME_PATTERNS) if (re.test(low)) return name
  return 'other'
}
