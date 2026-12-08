// Cuts the course's legacy folders down to 3 sample products (fictional course data) for sample_data/.
// Same layout and formats as the real folders, so the import reads it unchanged.
// Run: npx tsx scripts/make-sample.ts --exports <real exports> --company <real company_files>
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const SAMPLE_PRODUCTS = ['200005', '200009', '200012']
const EVAL_PRODUCTS = ['200003', '200008', '200011'] // kept unseen for evaluation
const { values: a } = parseArgs({ options: { exports: { type: 'string' }, company: { type: 'string' }, out: { type: 'string', default: 'sample_data' } } })
if (!a.exports || !a.company) throw new Error('usage: make-sample.ts --exports <dir> --company <dir> [--out sample_data]')
const out = resolve(a.out!)
const sapId = (s: string) => s.trim().replace(/^0+/, '')
const read = (p: string) => readFileSync(p, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)

function cutReport(src: string, dst: string, keep: (c: string[]) => boolean, group: (ln: string | null, c: string[] | null) => string): number {
  const lines = read(src)
  const res: string[] = []
  const counts = new Map<string, number>()
  let kept = 0
  for (const ln of lines) {
    const c = ln.split(';')
    if (/^\d/.test(ln)) {
      if (keep(c)) { res.push(ln); kept++; const g = group(null, c); counts.set(g, (counts.get(g) ?? 0) + 1) }
    }
    else if (ln.startsWith('**')) res.push(ln.replace(/;\d+;/, `;${kept};`))
    else if (ln.startsWith('*')) { const g = group(ln, null); if (counts.get(g)) res.push(ln.replace(/:;\d+;/, `:;${counts.get(g)};`)) }
    else res.push(ln)
  }
  writeFileSync(dst, `${res.join('\n')}\n`)
  return kept
}
function cutSe16(src: string, dst: string, keep: (c: string[]) => boolean): number {
  const lines = read(src)
  const start = lines.findIndex(l => l.includes('\t'))
  const rows = lines.slice(start + 1).filter(l => l.trim() && keep(l.split('\t')))
  const head = lines.slice(0, start + 1).map(l => l.replace(/(Number of entries selected:\s+)\d+/, `$1${rows.length}`))
  writeFileSync(dst, `${[...head, ...rows].join('\n')}\n`)
  return rows.length
}

const exp = join(out, 'exports'), com = join(out, 'company_files')
rmSync(exp, { recursive: true, force: true }); rmSync(com, { recursive: true, force: true })
mkdirSync(exp, { recursive: true }); mkdirSync(join(com, 'price_lists'), { recursive: true }); mkdirSync(join(com, 'Old Product Bom'), { recursive: true })
const prods = new Set(SAMPLE_PRODUCTS)
const items = new Set<string>()
for (const ln of read(join(a.exports, 'SAP_EXPORT_BOM.csv'))) { const c = ln.split(';'); if (/^\d/.test(ln) && prods.has(sapId(c[0]!))) items.add(sapId(c[3]!)) }
const prodGroup = (ln: string | null, c: string[] | null) => (c ? sapId(c[0]!) : sapId(/(\d{6,})/.exec(ln!)![1]!))
const nBom = cutReport(join(a.exports, 'SAP_EXPORT_BOM.csv'), join(exp, 'SAP_EXPORT_BOM.csv'), c => prods.has(sapId(c[0]!)), prodGroup)
const nCost = cutReport(join(a.exports, 'SAP_EXPORT_COSTED_BOM.csv'), join(exp, 'SAP_EXPORT_COSTED_BOM.csv'), c => prods.has(sapId(c[0]!)), prodGroup)
const vendors = new Set<string>()
const nCond = cutReport(join(a.exports, 'SAP_EXPORT_PRICE_CONDITIONS.csv'), join(exp, 'SAP_EXPORT_PRICE_CONDITIONS.csv'), (c) => { const ok = items.has(sapId(c[2]!)); if (ok) vendors.add(sapId(c[0]!)); return ok }, prodGroup)
const nMara = cutSe16(join(a.exports, 'SE16_MARA.txt'), join(exp, 'SE16_MARA.txt'), c => items.has(sapId(c[0]!)) || prods.has(sapId(c[0]!)))
const nLfa1 = cutSe16(join(a.exports, 'SE16_LFA1.txt'), join(exp, 'SE16_LFA1.txt'), c => vendors.has(sapId(c[0]!)))
copyFileSync(join(a.exports, 'SE16_TCURR.txt'), join(exp, 'SE16_TCURR.txt'))
let nPl = 0, nOb = 0
for (const f of readdirSync(join(a.company, 'price_lists')).sort()) if (/^PriceList_/.test(f) && items.has(f.split('_')[1]!)) { copyFileSync(join(a.company, 'price_lists', f), join(com, 'price_lists', f)); nPl++ }
for (const f of readdirSync(join(a.company, 'Old Product Bom')).sort()) if (/^OldBOM_FY/.test(f) && prods.has(f.split('_')[2]!)) { copyFileSync(join(a.company, 'Old Product Bom', f), join(com, 'Old Product Bom', f)); nOb++ }
for (const f of readdirSync(exp)) for (const pid of EVAL_PRODUCTS) if (new RegExp(`(^|;)0*${pid};`, 'm').test(readFileSync(join(exp, f), 'utf8'))) throw new Error(`${pid} leaked into ${f}`)
console.log(`products ${[...prods].join(', ')}: ${items.size} items, BOM ${nBom}, costed ${nCost}, conditions ${nCond}, MARA ${nMara}, LFA1 ${nLfa1}, price lists ${nPl}, old BOMs ${nOb} -> ${out}`)
