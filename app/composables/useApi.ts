// Plain-language error text from a failed $fetch / useFetch call.
export function errorText(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const err = e as { data?: { statusMessage?: string, message?: string }, statusMessage?: string, statusCode?: number }
  if (err?.statusCode === 0 || (e as Error)?.message?.includes('fetch failed')) return 'The server cannot be reached. Check the connection and try again.'
  return err?.data?.statusMessage || err?.statusMessage || fallback
}

export const ROLE_HOME: Record<string, string> = {
  supplier: '/supplier/submit', item_manager: '/manager/queue', procurement: '/procurement', admin: '/admin/users',
}
export const ROLE_LABEL: Record<string, string> = {
  supplier: 'Supplier', item_manager: 'Item manager', procurement: 'Procurement', admin: 'Administrator',
}

export function money(v: string | null | undefined, dp = 4): string {
  if (v === null || v === undefined || v === '') return '-'
  const n = Number(v)
  return Number.isNaN(n) ? v : n.toLocaleString('en-MY', { minimumFractionDigits: dp, maximumFractionDigits: dp })
}
export function signed(v: string | null | undefined, dp = 4): string {
  if (v === null || v === undefined) return '-'
  const n = Number(v)
  return `${n > 0 ? '+' : ''}${money(v, dp)}`
}
export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' })
}
export function newKey(): string {
  return crypto.randomUUID()
}
