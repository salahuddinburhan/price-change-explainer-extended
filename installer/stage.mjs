// Builds the folder that Inno Setup packs (installer/stage/):
//   node/node.exe            the Node.js runtime (copied from the running node, or --node <path>)
//   app/.output/             the built app (npm run build first; on Windows, so better-sqlite3 is a Windows build)
//   app/scripts/*.mjs        backup / restore / retention
//   launcher/                launcher.mjs + setup.html
//   sample_data/             3 fictional products (for "Use sample data")
// Then checks that nothing secret is inside (no .env, no *.sqlite, nothing that looks like an API key).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'installer', 'stage')
const nodeArg = process.argv.indexOf('--node')
const nodeExe = nodeArg > 0 ? process.argv[nodeArg + 1] : process.execPath

if (!existsSync(join(root, '.output', 'server', 'index.mjs'))) { console.error('Run npm run build first.'); process.exit(1) }
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'node'), { recursive: true })
cpSync(nodeExe, join(out, 'node', process.platform === 'win32' ? 'node.exe' : basename(nodeExe)))
cpSync(join(root, '.output'), join(out, 'app', '.output'), { recursive: true })
for (const f of ['dbtool.mjs', 'backup.mjs', 'restore.mjs', 'retention.mjs']) cpSync(join(root, 'scripts', f), join(out, 'app', 'scripts', f))
for (const f of ['launcher.mjs', 'setup.html']) cpSync(join(root, 'installer', f), join(out, 'launcher', f))
cpSync(join(root, 'sample_data'), join(out, 'sample_data'), { recursive: true })
cpSync(join(root, 'LICENSE'), join(out, 'LICENSE.txt'))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
writeFileSync(join(out, 'VERSION.txt'), `${pkg.version}\n`)

// secret scan of everything that goes into the installer
const bad = []
const walk = d => readdirSync(d).forEach((f) => {
  const p = join(d, f)
  if (statSync(p).isDirectory()) return walk(p)
  if (/^\.env$|\.sqlite(-wal|-shm)?$|settings\.json$/.test(f)) bad.push(`${p} (file not allowed)`)
  else if (statSync(p).size < 5e6 && !/\.(node|exe|dll|png|woff2?|xlsx)$/.test(f) && /(^|[^A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}/.test(readFileSync(p, 'latin1'))) bad.push(`${p} (looks like an API key)`)
})
walk(out)
if (bad.length) { console.error('Refusing to package:\n' + bad.join('\n')); process.exit(1) }
console.log(`Staged ${out} (no secrets found)`)
