// npm run create-admin -- --email you@company.com --name "Your Name"
// Asks for the password (not echoed); at least 12 characters. Creates an administrator account.
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline'
import { createUser } from '../server/utils/accounts'
import { openDb } from './_cli'

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string', default: 'Administrator' }, role: { type: 'string', default: 'admin' } } })
if (!values.email) { console.error('usage: npm run create-admin -- --email you@company.com --name "Your Name"'); process.exit(2) }

async function askHidden(q: string): Promise<string> {
  if (process.env.PCE_ADMIN_PASSWORD) return process.env.PCE_ADMIN_PASSWORD
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  const out = rl as unknown as { _writeToOutput: (s: string) => void, output: NodeJS.WriteStream }
  out._writeToOutput = s => out.output.write(s.includes(q) ? s : '*')
  return new Promise(res => rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); res(a) }))
}

const pw = await askHidden('Password (at least 12 characters): ')
if (pw.length < 12) { console.error('The password must have at least 12 characters.'); process.exit(1) }
const { sqlite, db } = openDb()
const r = await createUser(db, { userId: null, email: 'cli:create-admin' }, { email: values.email.toLowerCase(), name: values.name!, role: values.role as 'admin', password: pw })
console.log(`Account ${r.id} created for ${values.email} (${values.role}).`)
sqlite.close()
