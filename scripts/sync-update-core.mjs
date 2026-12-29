#!/usr/bin/env node
/* Generates src/lib/update/update.js (a plain ES module) from the update-prompt rules file in the BACKEND repository
   (nibras-backend/docs/update/code/update.ts): the version rules, the policy parser (parsePolicy, which also cleans the
   "what's new" lines), the app decision (decideUpdate) and the server gate (serverGate). The release form in this admin
   panel therefore validates a policy EXACTLY as the server does: one source, so the phone, the browser, the admin form
   and the server's golden.json cannot disagree.

     node scripts/sync-update-core.mjs            write the generated module and golden.json
     node scripts/sync-update-core.mjs --check    exit 1 when they differ from the backend source

   This repository has no TypeScript compiler (and gains no dependency): the types are removed with Node's own
   `module.stripTypeScriptTypes` (Node 22.13+). update.ts only uses types that can simply be erased (no enum, no
   namespace), and uses no Node API (no Buffer, no process, no require), so the result runs in a browser as it is. The
   script proves that on every run: it stops when the source mentions Buffer, require() or process.

   golden.json is not stored upstream next to the source: golden.ts prints it. This script erases the types of
   update.ts + golden.ts in a scratch folder, runs golden.js with Node and keeps the output (every answer the rules give
   for a fixed grid of inputs). tests/updateCore.test.js replays it, and compares it with the backend's own copy at
   nibras-backend/src/test/resources/update/golden.json.

   Reads the backend repository; never writes to it. Set NIBRAS_BACKEND_DIR when it is not a sibling folder. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const OUT = join(ROOT, 'src', 'lib', 'update')
const BACKEND = process.env.NIBRAS_BACKEND_DIR ? resolve(process.env.NIBRAS_BACKEND_DIR) : resolve(ROOT, '..', 'nibras-backend')
const SRC = join(BACKEND, 'docs', 'update', 'code')
const CHECK = process.argv.includes('--check')

const HEADER = `/* GENERATED from nibras-backend/docs/update/code/update.ts — do not edit.
   Regenerate with: npm run update:sync   (npm run update:check fails when this copy is stale)
   Only the TypeScript types were erased: the source uses no Node API, so it is browser-safe as it is. */
`

const erase = (ts) => stripTypeScriptTypes(ts)

function build() {
  const update = readFileSync(join(SRC, 'update.ts'), 'utf8')
  const golden = readFileSync(join(SRC, 'golden.ts'), 'utf8')
  if (/\bBuffer\b|\brequire\(|\bprocess\./.test(update)) throw new Error('update.ts uses a Node API — it would not run in a browser; update scripts/sync-update-core.mjs')
  const js = erase(update)
  const tmp = mkdtempSync(join(tmpdir(), 'update-core-'))
  try {
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}')
    writeFileSync(join(tmp, 'update.js'), js)
    writeFileSync(join(tmp, 'golden.js'), erase(golden))
    const g = spawnSync(process.execPath, [join(tmp, 'golden.js')], { cwd: tmp, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (g.status !== 0) throw new Error(`golden.js failed:\n${g.stderr}`)
    const code = HEADER + js.split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n*$/, '\n')
    return { code, golden: JSON.stringify(JSON.parse(g.stdout), null, 1) + '\n' }
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

if (!existsSync(join(SRC, 'update.ts'))) {
  console.error(`update:sync — update.ts was not found (${SRC}; set NIBRAS_BACKEND_DIR).`)
  process.exit(CHECK ? 0 : 1)       // an admin-only checkout cannot check; the generated copy is still tested
}

const next = build()
const targets = [['update.js', next.code], ['golden.json', next.golden]]
let stale = 0
if (!CHECK) mkdirSync(OUT, { recursive: true })
for (const [name, want] of targets) {
  const file = join(OUT, name)
  if (CHECK) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== want) { stale += 1; console.error(`update:sync — src/lib/update/${name} is out of date`) }
  } else writeFileSync(file, want)
}
if (CHECK && stale) { console.error('Run: npm run update:sync'); process.exit(1) }
console.log(CHECK ? 'update:sync — the generated module matches the backend source' : 'update:sync — wrote src/lib/update/update.js and golden.json')
