// Windows launcher for the installed app (run by the bundled node.exe; no npm packages needed).
//
// First run (no settings.json yet), the Start-menu "Setup" shortcut (--setup), or a saved key that the
// AI service now rejects: opens the setup pop-up (a local page) BEFORE anything else:
//   - AI key (masked) with a "Test key" button; "Save and start" stays disabled until the test passes
//   - model under "Advanced"
//   - two folder pickers (each checked, with what was found in plain words), or "Use sample data"
//   - the first administrator (name, email, a password the user chooses)
// and writes %APPDATA%\PriceChangeExplainerExt\settings.json (readable by this Windows user only).
// Then (and on every later run) it starts the app on 127.0.0.1 (a free port if the usual one is busy)
// and opens the browser. Closing this window stops the app.
//
// Setup endpoint rules: listens on 127.0.0.1 only, answers only requests from 127.0.0.1 that carry the
// one-time token, closes as soon as the settings are saved, and can write only settings.json.
// The saved key is never sent back to the page (only its last four characters). The admin password
// goes to the app once through the environment; it is never written to disk or to a log.
import { createServer } from 'node:http'
import { createServer as createNetServer, connect } from 'node:net'
import { spawn, execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, createWriteStream } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const INSTALL = join(HERE, '..')
const APP_ENTRY = join(INSTALL, 'app', '.output', 'server', 'index.mjs')
const SAMPLE = join(INSTALL, 'sample_data')
const DATA = process.env.NUXT_APP_DATA_DIR || join(process.env.APPDATA || join(process.env.HOME || '.', '.config'), 'PriceChangeExplainerExt')
const SETTINGS = join(DATA, 'settings.json')
const MODELS = ['gpt-6-luna', 'gpt-5.6-luna']
const EXPORT_REQUIRED = ['SAP_EXPORT_PRICE_CONDITIONS.csv', 'SAP_EXPORT_COSTED_BOM.csv', 'SE16_TCURR.txt', 'SE16_MARA.txt', 'SE16_LFA1.txt']

const say = (...a) => console.log(...a)
const readSettings = () => (existsSync(SETTINGS) ? JSON.parse(readFileSync(SETTINGS, 'utf8')) : null)
const wantedPort = s => Number(process.env.PCE_PORT || s?.PCE_PORT || 3000)

function openBrowser(url) {
  if (process.env.PCE_NO_BROWSER) return
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
}

/** Is OUR app answering on this port? */
async function ourAppOn(p) {
  try {
    const r = await fetch(`http://127.0.0.1:${p}/api/health`, { signal: AbortSignal.timeout(2000) })
    return r.ok && typeof (await r.json()).schema === 'string'
  }
  catch { return false }
}
const answers = (host, p) => new Promise((resolve) => {
  const sock = connect({ host, port: p })
  sock.setTimeout(500)
  sock.once('connect', () => { sock.destroy(); resolve(true) }).once('timeout', () => { sock.destroy(); resolve(false) }).once('error', () => resolve(false))
})
const canBind = p => new Promise((resolve) => {
  const s = createNetServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)))
  s.listen(p, '127.0.0.1')
})
/** Free = nothing answers on 127.0.0.1 or ::1 (another program may hold the port on IPv6 only) and we can bind it. */
const portFree = async p => !(await answers('127.0.0.1', p)) && !(await answers('::1', p)) && canBind(p)
async function choosePort(p) {
  if (await portFree(p)) return p
  for (let q = p + 1; q < p + 50; q++) if (await portFree(q)) { say(`Port ${p} is in use by another program; using ${q} this time.`); return q }
  throw new Error(`No free port between ${p} and ${p + 49}.`)
}

// ---------- AI key ----------
async function testKey({ key, model, baseUrl }) {
  if (!key) return { ok: false, message: 'Enter the key first.' }
  if (!MODELS.includes(model)) return { ok: false, message: 'Choose a model under Advanced.' }
  const base = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')
  try {
    const r = await fetch(`${base}/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) })
    if (r.ok) return { ok: true, message: `The key works and can use ${model}.` }
    if (r.status === 401 || r.status === 403) return { ok: false, rejected: true, message: 'The AI service rejected this key. Check it and try again.' }
    if (r.status === 404) return { ok: false, message: `The key works, but ${model} is not available to it. Try the other model under Advanced.` }
    if (r.status === 429) return { ok: false, message: 'The key works but has no credit or is rate-limited right now.' }
    return { ok: false, message: `The AI service answered with status ${r.status}. Try again later.` }
  }
  catch { return { ok: false, offline: true, message: 'Could not reach the AI service. Check the internet connection or proxy.' } }
}
const last4 = k => (k ? `…${k.slice(-4)}` : '')

// ---------- folders ----------
function describeFolder(kind, dir) {
  if (!dir) return { ok: false, message: 'Choose a folder.' }
  if (!existsSync(dir)) return { ok: false, message: 'This folder does not exist.' }
  let files
  try { files = readdirSync(dir) }
  catch { return { ok: false, message: 'This folder cannot be read.' } }
  if (!files.length) return { ok: false, message: 'This folder is empty.' }
  if (kind === 'export') {
    const missing = EXPORT_REQUIRED.filter(f => !files.includes(f))
    const sap = files.filter(f => /^SAP_EXPORT_.*\.csv$/i.test(f)).length
    const se16 = files.filter(f => /^SE16_.*\.txt$/i.test(f)).length
    if (missing.length) return { ok: false, message: `Found ${sap} SAP export file(s) and ${se16} SE16 file(s), but ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing. Choose the folder with the SAP export files.` }
    return { ok: true, message: `Found ${sap} SAP export files and ${se16} SE16 tables (price conditions, costed BOM, exchange rates, items, vendors).` }
  }
  const xlsx = sub => (files.includes(sub) ? readdirSync(join(dir, sub)).filter(f => /\.xlsx$/i.test(f)).length : 0)
  const lists = xlsx('price_lists'), boms = xlsx('Old Product Bom')
  if (!lists || !boms) return { ok: false, message: `Expected the subfolders "price_lists" and "Old Product Bom" with Excel files; found ${lists} price list(s) and ${boms} old BOM file(s). Choose the company_files folder.` }
  return { ok: true, message: `Found ${lists} supplier price lists and ${boms} old product BOM files.` }
}

function pickFolder() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ path: '' })
    const ps = 'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; '
      + '$d.Description = "Choose the folder"; $w = New-Object System.Windows.Forms.Form; $w.TopMost = $true; '
      + 'if ($d.ShowDialog($w) -eq "OK") { [Console]::Out.Write($d.SelectedPath) }'
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true }, (_e, out) => resolve({ path: String(out || '').trim() }))
  })
}

// ---------- setup ----------
function validate(b, previous) {
  const errs = {}
  if (!b.useSample) {
    const e = describeFolder('export', b.exportDir), c = describeFolder('company', b.companyDir)
    if (!e.ok) errs.exportDir = e.message
    if (!c.ok) errs.companyDir = c.message
  }
  const skipAdmin = !!previous && !b.adminEmail && !b.adminPassword // re-running setup: the administrator already exists
  if (skipAdmin) return errs
  if (!b.adminName || b.adminName.trim().length < 2) errs.adminName = 'Enter the administrator\'s name.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.adminEmail || '')) errs.adminEmail = 'Enter a valid work email.'
  if (!b.adminPassword || b.adminPassword.length < 12) errs.adminPassword = 'Use at least 12 characters.'
  else if (b.adminPassword !== b.adminPassword2) errs.adminPassword2 = 'The two passwords are not the same.'
  return errs
}

function writeSettings(b, key, previous) {
  mkdirSync(DATA, { recursive: true })
  const s = {
    NUXT_APP_SECRET: previous?.NUXT_APP_SECRET || randomBytes(48).toString('hex'),
    NUXT_LLM_PROVIDER: 'openai',
    NUXT_LLM_API_KEY: key,
    NUXT_LLM_MODEL: b.model,
    NUXT_LLM_BASE_URL: b.baseUrl || '',
    NUXT_EXPORT_DIR: b.useSample ? join(SAMPLE, 'exports') : b.exportDir,
    NUXT_COMPANY_DIR: b.useSample ? join(SAMPLE, 'company_files') : b.companyDir,
    NUXT_DEMO_MODE: b.useSample ? 'true' : 'false',
    NUXT_AI_DAILY_COST_CAP_MYR: previous?.NUXT_AI_DAILY_COST_CAP_MYR || '20',
    PCE_PORT: previous?.PCE_PORT || '3000',
  }
  writeFileSync(SETTINGS, `${JSON.stringify(s, null, 2)}\n`, { mode: 0o600 })
  if (process.platform === 'win32') {
    // only this Windows user (plus SYSTEM and Administrators) may read the key
    execFile('icacls', [SETTINGS, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`, '/grant:r', '*S-1-5-18:F', '/grant:r', '*S-1-5-32-544:F'], { windowsHide: true }, () => {})
  }
  return s
}

async function setup(notice = '') {
  const token = randomBytes(16).toString('hex')
  const previous = readSettings()
  const page = readFileSync(join(HERE, 'setup.html'), 'utf8').replace('__CONFIG__', JSON.stringify({
    token, notice,
    sample: previous ? previous.NUXT_DEMO_MODE === 'true' : true,
    savedKey: last4(previous?.NUXT_LLM_API_KEY), // never the key itself
    model: previous?.NUXT_LLM_MODEL || MODELS[0],
    baseUrl: previous?.NUXT_LLM_BASE_URL || '',
    exportDir: previous && previous.NUXT_DEMO_MODE !== 'true' ? previous.NUXT_EXPORT_DIR : '',
    companyDir: previous && previous.NUXT_DEMO_MODE !== 'true' ? previous.NUXT_COMPANY_DIR : '',
    resetup: !!previous,
  }).replace(/</g, '\\u003c'))
  let done
  const finished = new Promise(r => (done = r))
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'" })
      res.end(type === 'application/json' ? JSON.stringify(body) : body)
    }
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    if (!local || (url.searchParams.get('t') !== token && req.headers['x-setup-token'] !== token)) return send(403, { message: 'Open the setup from the Start menu.' })
    if (req.method === 'GET' && url.pathname === '/') return send(200, page, 'text/html; charset=utf-8')
    if (req.method !== 'POST') return send(404, {})
    let raw = ''
    for await (const c of req) { raw += c; if (raw.length > 20000) return send(413, {}) }
    let b
    try { b = JSON.parse(raw || '{}') }
    catch { return send(400, { message: 'Bad request' }) }
    const keyOf = x => (x.key || (x.keepKey ? previous?.NUXT_LLM_API_KEY : '') || '').trim()
    if (url.pathname === '/pick-folder') return send(200, await pickFolder())
    if (url.pathname === '/check-folder') return send(200, describeFolder(b.kind === 'export' ? 'export' : 'company', String(b.dir || '')))
    if (url.pathname === '/test-key') {
      const r = await testKey({ key: keyOf(b), model: b.model, baseUrl: b.baseUrl })
      return send(200, { ok: r.ok, message: r.message })
    }
    if (url.pathname === '/save') {
      const errors = validate(b, previous)
      const key = keyOf(b)
      const t = await testKey({ key, model: b.model, baseUrl: b.baseUrl }) // the server checks the key too, not only the page
      if (!t.ok) errors.key = t.message
      if (Object.keys(errors).length) return send(400, { errors })
      const s = writeSettings(b, key, previous)
      const p = await choosePort(wantedPort(s))
      send(200, { url: `http://127.0.0.1:${p}` })
      server.close()
      done({ settings: s, port: p, admin: !b.adminEmail ? {} : { NUXT_ADMIN_EMAIL: b.adminEmail.trim().toLowerCase(), NUXT_ADMIN_NAME: b.adminName.trim(), NUXT_ADMIN_PASSWORD: b.adminPassword } })
      return
    }
    send(404, {})
  })
  await new Promise(r => server.listen(Number(process.env.PCE_SETUP_PORT || 0), '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/?t=${token}`
  say('The setup page is open in your browser. If it did not open, copy this address into the browser:')
  say(url)
  openBrowser(url)
  return finished
}

// ---------- the app ----------
/** Starts the app; resolves when /api/health answers. `once` = environment for this start only (first admin). */
async function startApp(settings, p, once = {}) {
  mkdirSync(join(DATA, 'logs'), { recursive: true })
  const logFile = join(DATA, 'logs', `app-${new Date().toISOString().slice(0, 10)}.log`)
  const log = createWriteStream(logFile, { flags: 'a' })
  const child = spawn(process.execPath, [APP_ENTRY], {
    cwd: join(INSTALL, 'app'),
    // NUXT_APP_SECRET must be in the environment (Nuxt seals the session cookie with it).
    // The AI key is NOT passed here: the app reads it from settings.json itself.
    env: { ...process.env, ...once, NUXT_APP_SECRET: settings.NUXT_APP_SECRET, NUXT_APP_DATA_DIR: DATA, PORT: String(p), HOST: '127.0.0.1', NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  child.stdout.pipe(log)
  child.stderr.pipe(log)
  let exited = null
  child.on('exit', (code) => { exited = code })
  for (let i = 0; i < 120; i++) {
    if (await ourAppOn(p)) {
      const url = `http://127.0.0.1:${p}`
      say(`\nPrice Change Explainer is running at ${url}`)
      say(`Data and settings: ${DATA}`)
      say(`Log file: ${logFile}`)
      say('\nKeep this window open while you use the app. Close it (or press Ctrl+C) to stop the app.')
      openBrowser(url)
      const stop = () => { child.kill('SIGTERM'); setTimeout(() => process.exit(0), 5000).unref() }
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, stop)
      child.on('exit', code => process.exit(code ?? 0))
      return child
    }
    if (exited !== null) break
    await new Promise(r => setTimeout(r, 500))
  }
  say(`The app did not start. Last lines of ${logFile}:`)
  try { say(readFileSync(logFile, 'utf8').trim().split('\n').slice(-15).join('\n')) }
  catch { /* no log */ }
  say('\nRun "Price Change Explainer - Setup" from the Start menu to change the settings.')
  child.kill()
  throw new Error('start failed')
}

async function main() {
  if (!existsSync(APP_ENTRY)) { say(`App files are missing (${APP_ENTRY}). Reinstall the app.`); process.exit(1) }
  let settings = readSettings()

  // Already running (e.g. the shortcut was clicked twice): just open it.
  if (settings && !process.argv.includes('--setup') && await ourAppOn(wantedPort(settings))) {
    say(`Already running at http://127.0.0.1:${wantedPort(settings)}`)
    openBrowser(`http://127.0.0.1:${wantedPort(settings)}`)
    return
  }

  let notice = ''
  if (settings && !process.argv.includes('--setup') && settings.NUXT_LLM_PROVIDER === 'openai') {
    // A bad key must not crash the app: if the AI service now rejects the saved key, open the setup again.
    const t = await testKey({ key: settings.NUXT_LLM_API_KEY, model: settings.NUXT_LLM_MODEL, baseUrl: settings.NUXT_LLM_BASE_URL })
    if (!t.ok && !t.offline) notice = `The saved AI key no longer works: ${t.message} Enter a new key.`
    if (t.offline) say('Could not reach the AI service; starting anyway (answers fall back to the reasons as written).')
  }

  if (!settings || notice || process.argv.includes('--setup')) {
    const r = await setup(notice)
    return startApp(r.settings, r.port, r.admin)
  }
  return startApp(settings, await choosePort(wantedPort(settings)))
}

main().catch((e) => {
  if (e?.message !== 'start failed') console.error(e?.message || e)
  if (process.platform === 'win32' && !process.env.PCE_NO_BROWSER) {
    say('\nPress Enter to close this window.')
    process.stdin.once('data', () => process.exit(1))
  }
  else process.exit(1)
})
