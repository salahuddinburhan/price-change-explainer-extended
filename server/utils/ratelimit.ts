// Fixed-window in-memory rate limiter (one process). Used for the API (per IP) and sign-in (per IP).
const buckets = new Map<string, { start: number, n: number }>()

export function hit(key: string, limit: number, windowMs: number): { ok: boolean, retryAfter: number } {
  const now = Date.now()
  const b = buckets.get(key)
  if (!b || now - b.start >= windowMs) {
    buckets.set(key, { start: now, n: 1 })
    return { ok: true, retryAfter: 0 }
  }
  b.n++
  return { ok: b.n <= limit, retryAfter: Math.ceil((b.start + windowMs - now) / 1000) }
}

setInterval(() => {
  const now = Date.now()
  for (const [k, b] of buckets) if (now - b.start > 3600_000) buckets.delete(k)
}, 600_000).unref?.()
