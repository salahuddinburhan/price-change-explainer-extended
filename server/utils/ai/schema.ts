// The AI's JSON output (validated with zod) and the answer the procurement page shows.
import { z } from 'zod'
import { THEMES } from '../../jobs/parsers/remarks'

export const PROMPT_VERSION = 'explain_v1'

export const llmAnswerSchema = z.object({
  summary: z.string(),
  themes: z.array(z.object({
    theme: z.string(),
    explanation: z.string(),
    items: z.array(z.object({ item_id: z.string(), supplier: z.string(), quote: z.string(), source_id: z.string() }).strict()),
  }).strict()),
  unexplained_items: z.array(z.object({ item_id: z.string(), note: z.string() }).strict()),
  warnings: z.array(z.string()),
}).strict()
export type LlmAnswer = z.infer<typeof llmAnswerSchema>

/** OpenAI structured-output schema (strict). */
export const responseFormat = {
  type: 'json_schema' as const,
  json_schema: {
    name: 'cost_change_explanation', strict: true,
    schema: {
      type: 'object', additionalProperties: false, required: ['summary', 'themes', 'unexplained_items', 'warnings'],
      properties: {
        summary: { type: 'string' },
        themes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['theme', 'explanation', 'items'], properties: {
          theme: { type: 'string', enum: [...THEMES] }, explanation: { type: 'string' },
          items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['item_id', 'supplier', 'quote', 'source_id'], properties: {
            item_id: { type: 'string' }, supplier: { type: 'string' }, quote: { type: 'string' }, source_id: { type: 'string' } } } },
        } } },
        unexplained_items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['item_id', 'note'], properties: { item_id: { type: 'string' }, note: { type: 'string' } } } },
        warnings: { type: 'array', items: { type: 'string' } },
      },
    },
  },
}

export interface Quote { itemId: string, itemName: string, supplier: string, date: string, quote: string, sourceId: string, kind: 'submission' | 'price_list', ref: string, submissionId: number | null, addedByCode: boolean }
export interface ThemeOut { theme: string, explanation: string, quotes: Quote[] }
export interface Answer {
  mode: 'ai' | 'fallback'
  summary: string
  themes: ThemeOut[]
  unexplained: { itemId: string, itemName: string, note: string }[]
  warnings: string[]
  unverified: string[]
  fxNotes: string[]
  fallbackReason: string
  model: string
  promptVersion: string
  latencyMs: number | null
  inputTokens: number | null
  outputTokens: number | null
  costMyr: string | null
}
