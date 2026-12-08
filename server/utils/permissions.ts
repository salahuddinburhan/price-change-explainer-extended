// The one permission table (PR-7). server/middleware/02.auth.ts enforces it for every /api route,
// and each route also calls requireRole(). tests/unit/permissions.test.ts checks every route x role,
// and that every file under server/api has an entry here.
import type { Role } from '../../shared/utils/schemas'

export type Access = 'public' | 'signed-in' | Role[]
export interface RouteRule { method: string, path: string, access: Access, file: string }

const S: Role[] = ['supplier'], M: Role[] = ['item_manager'], P: Role[] = ['procurement'], A: Role[] = ['admin']

export const ROUTES: RouteRule[] = [
  { method: 'GET', path: '/api/health', access: 'public', file: 'health.get.ts' },
  { method: 'POST', path: '/api/auth/login', access: 'public', file: 'auth/login.post.ts' },
  { method: 'POST', path: '/api/auth/logout', access: 'signed-in', file: 'auth/logout.post.ts' },
  { method: 'GET', path: '/api/auth/me', access: 'signed-in', file: 'auth/me.get.ts' },
  { method: 'POST', path: '/api/auth/password', access: 'signed-in', file: 'auth/password.post.ts' },
  { method: 'GET', path: '/api/notifications', access: 'signed-in', file: 'notifications.get.ts' },

  { method: 'GET', path: '/api/supplier/items', access: S, file: 'supplier/items.get.ts' },
  { method: 'GET', path: '/api/supplier/latest-price', access: S, file: 'supplier/latest-price.get.ts' },
  { method: 'GET', path: '/api/supplier/history', access: S, file: 'supplier/history.get.ts' },
  { method: 'POST', path: '/api/supplier/submissions', access: S, file: 'supplier/submissions.post.ts' },

  { method: 'GET', path: '/api/manager/queue', access: M, file: 'manager/queue.get.ts' },
  { method: 'POST', path: '/api/manager/queue/:id/open', access: M, file: 'manager/queue/[id]/open.post.ts' },
  { method: 'POST', path: '/api/manager/decisions', access: M, file: 'manager/decisions.post.ts' },
  { method: 'GET', path: '/api/manager/exports', access: M, file: 'manager/exports.get.ts' },
  { method: 'POST', path: '/api/manager/exports', access: M, file: 'manager/exports.post.ts' },
  { method: 'GET', path: '/api/manager/exports/:id', access: M, file: 'manager/exports/[id].get.ts' },
  { method: 'GET', path: '/api/manager/stats', access: M, file: 'manager/stats.get.ts' },

  { method: 'GET', path: '/api/procurement/products', access: P, file: 'procurement/products.get.ts' },
  { method: 'GET', path: '/api/procurement/compare', access: P, file: 'procurement/compare.get.ts' },
  { method: 'GET', path: '/api/procurement/explain', access: P, file: 'procurement/explain.get.ts' },

  { method: 'GET', path: '/api/admin/users', access: A, file: 'admin/users.get.ts' },
  { method: 'POST', path: '/api/admin/users', access: A, file: 'admin/users.post.ts' },
  { method: 'POST', path: '/api/admin/users/:id/status', access: A, file: 'admin/users/[id]/status.post.ts' },
  { method: 'POST', path: '/api/admin/users/:id/reset-password', access: A, file: 'admin/users/[id]/reset-password.post.ts' },
  { method: 'POST', path: '/api/admin/users/:id/vendor', access: A, file: 'admin/users/[id]/vendor.post.ts' },
  { method: 'GET', path: '/api/admin/vendors', access: A, file: 'admin/vendors.get.ts' },
  { method: 'GET', path: '/api/admin/import', access: A, file: 'admin/import.get.ts' },
  { method: 'POST', path: '/api/admin/import', access: A, file: 'admin/import.post.ts' },
  { method: 'GET', path: '/api/admin/audit', access: A, file: 'admin/audit.get.ts' },
  { method: 'GET', path: '/api/admin/outbox', access: A, file: 'admin/outbox.get.ts' },
  { method: 'GET', path: '/api/admin/ai-usage', access: A, file: 'admin/ai-usage.get.ts' },
]

/** Routes of nuxt-auth-utils (session read / clear for the signed-in user only). */
export const MODULE_ROUTES = ['/api/_auth/session']

function toRegex(path: string): RegExp {
  return new RegExp(`^${path.replace(/:[a-z]+/g, '[^/]+')}/?$`)
}
const COMPILED = ROUTES.map(r => ({ ...r, re: toRegex(r.path) }))

export function findRoute(method: string, path: string): RouteRule | undefined {
  return COMPILED.find(r => r.method === method && r.re.test(path))
}

/** Decide for a request: 'ok', 401 (not signed in) or 403 (wrong role). Unknown routes are refused. */
export function routeVerdict(method: string, path: string, role: Role | null): 'ok' | 401 | 403 | 404 {
  if (MODULE_ROUTES.includes(path)) return 'ok'
  const r = findRoute(method, path)
  if (!r) return 404
  if (r.access === 'public') return 'ok'
  if (!role) return 401
  if (r.access === 'signed-in') return 'ok'
  return r.access.includes(role) ? 'ok' : 403
}
