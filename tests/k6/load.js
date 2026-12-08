/* global __ENV, __VU */
// k6 capacity test (PR-15): 20 virtual users for 5 minutes moving through the main pages and APIs.
// Mix: 9 suppliers, 4 item managers, 7 procurement users. The AI answer is NOT part of this test
// (target: pages and APIs p95 < 1 s); see submission/capacity.md for how to run it.
//   docker run --rm -v "$PWD/tests/k6:/k6" grafana/k6 run -e BASE=http://host.docker.internal:3500 /k6/load.js
import http from 'k6/http'
import { check, group, sleep } from 'k6'
import { Trend } from 'k6/metrics'

const BASE = __ENV.BASE || 'http://localhost:3000'
const PASSWORD = __ENV.DEMO_PASSWORD || 'Demo-Password-2026' // demo mode only
const pageTime = new Trend('page_duration', true)
const apiTime = new Trend('api_duration', true)

export const options = {
  noCookiesReset: true, // keep the session between iterations, like a browser
  scenarios: {
    suppliers: { executor: 'constant-vus', vus: 9, duration: __ENV.DURATION || '5m', exec: 'supplier' },
    managers: { executor: 'constant-vus', vus: 4, duration: __ENV.DURATION || '5m', exec: 'manager' },
    procurement: { executor: 'constant-vus', vus: 7, duration: __ENV.DURATION || '5m', exec: 'buyer' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    page_duration: ['p(95)<1000'],
    api_duration: ['p(95)<1000'],
    checks: ['rate>0.99'],
  },
}

const SUPPLIERS = ['dongguan@demo.test', 'bintang@demo.test', 'hamburg@demo.test']
const JSON_HDR = { headers: { 'Content-Type': 'application/json' } }
let signedIn = false

function signIn(email) {
  if (signedIn) return
  const r = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email, password: PASSWORD }), { ...JSON_HDR, tags: { name: 'login' } })
  check(r, { 'signed in': x => x.status === 200 })
  signedIn = r.status === 200
}
const page = (path) => {
  const r = http.get(`${BASE}${path}`, { tags: { name: `page ${path}` } })
  pageTime.add(r.timings.duration)
  check(r, { [`page ${path} 200`]: x => x.status === 200 && !x.url.includes('/login') })
  return r
}
const api = (path, name = path) => {
  const r = http.get(`${BASE}${path}`, { tags: { name: `api ${name}` } })
  apiTime.add(r.timings.duration)
  check(r, { [`api ${name} 200`]: x => x.status === 200 })
  return r
}
const think = () => sleep(1 + Math.random() * 2)
const pick = a => a[Math.floor(Math.random() * a.length)]
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16) })

export function supplier() {
  signIn(SUPPLIERS[(__VU - 1) % SUPPLIERS.length])
  group('supplier', () => {
    page('/supplier/submit')
    const items = api('/api/supplier/items').json('items') || []
    think()
    if (items.length) {
      const it = pick(items)
      const latest = api(`/api/supplier/latest-price?materialId=${it.materialId}`, '/api/supplier/latest-price').json('latest')
      think()
      if (latest && Math.random() < 0.3) {
        const days = 30 + Math.floor(Math.random() * 600)
        const date = new Date(Date.now() + 8 * 3600e3 + days * 86400e3).toISOString().slice(0, 10)
        const price = (Number(latest.price) * (1 + (Math.random() - 0.4) * 0.2)).toFixed(2)
        const r = http.post(`${BASE}/api/supplier/submissions`, JSON.stringify({ materialId: it.materialId, price, currency: latest.currency, per: latest.per, effectiveDate: date,
          reason: 'Load test: raw material cost change at our mill', idempotencyKey: uuid() }), { ...JSON_HDR, tags: { name: 'api POST /api/supplier/submissions' } })
        apiTime.add(r.timings.duration)
        check(r, { 'submission accepted (or same item/date already pending)': x => x.status === 201 || x.status === 409 })
      }
    }
    page('/supplier/history')
    api('/api/supplier/history')
    think()
  })
}

export function manager() {
  signIn('item.manager@demo.test')
  group('item manager', () => {
    page('/manager/queue')
    const q = api('/api/manager/queue').json('queue') || []
    think()
    if (q.length && Math.random() < 0.5) {
      const s = q[Math.floor(Math.random() * q.length)]
      http.post(`${BASE}/api/manager/queue/${s.id}/open`, null, { tags: { name: 'api POST open' } })
      const approve = Math.random() < 0.7
      const r = http.post(`${BASE}/api/manager/decisions`, JSON.stringify({ submissionId: s.id, decision: approve ? 'approved' : 'rejected', reason: approve ? '' : 'Load test: please give a specific reason' }), { ...JSON_HDR, tags: { name: 'api POST /api/manager/decisions' } })
      apiTime.add(r.timings.duration)
      check(r, { 'decision saved (or someone else decided first)': x => x.status === 200 || x.status === 409 })
    }
    think()
    page('/manager/export')
    api('/api/manager/exports')
    api('/api/manager/stats')
    think()
  })
}

export function buyer() {
  signIn('procurement@demo.test')
  group('procurement', () => {
    page('/procurement')
    const products = api('/api/procurement/products').json() || []
    think()
    if (products.length) {
      const p = pick(products)
      api(`/api/procurement/compare?productId=${p.productId}`, '/api/procurement/compare')
    }
    think()
  })
}
