// PR-7: every API route x every role, from the one permission table, and no route without an entry.
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { ROUTES, routeVerdict } from '../../server/utils/permissions'
import { ROLES, type Role } from '../../shared/utils/schemas'
import { ROOT } from './helpers'

const API = join(ROOT, 'server/api')
const files = (d: string): string[] => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [relative(API, join(d, f)).replace(/\\/g, '/')])
const concrete = (path: string) => path.replace(/:[a-z]+/g, '7')

describe('permission table', () => {
  it('every file under server/api has exactly one entry, and every entry has a file', () => {
    const onDisk = files(API).sort()
    expect(ROUTES.map(r => r.file).sort()).toEqual(onDisk)
  })
  it('every route file also checks the role itself (defence in depth)', () => {
    for (const r of ROUTES) {
      if (r.access === 'public') continue
      const src = readFileSync(join(API, r.file), 'utf8')
      expect(src, r.file).toMatch(/requireRole\(|requireUser\(/)
    }
  })
  for (const r of ROUTES) {
    it(`${r.method} ${r.path}`, () => {
      expect(routeVerdict(r.method, concrete(r.path), null)).toBe(r.access === 'public' ? 'ok' : 401)
      for (const role of ROLES as readonly Role[]) {
        const want = r.access === 'public' || r.access === 'signed-in' || r.access.includes(role) ? 'ok' : 403
        expect(routeVerdict(r.method, concrete(r.path), role), role).toBe(want)
      }
    })
  }
  it('unknown routes and wrong methods are refused', () => {
    expect(routeVerdict('GET', '/api/admin/secret', 'admin')).toBe(404)
    expect(routeVerdict('DELETE', '/api/admin/users', 'admin')).toBe(404)
    expect(routeVerdict('GET', '/api/admin/users/', 'supplier')).toBe(403)
  })
})
