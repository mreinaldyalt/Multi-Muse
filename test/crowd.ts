// Many accounts whose turn has come at the same moment: only a few may be open at once, and all of them get their turn.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Snapshot } from '../server/types.ts'

const SITE = 7769, PORT = 7768, HOME = `http://localhost:${PORT}`, COUNT = 12
const seen = new Set<string>()
let loads = 0
const site = createServer((req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
  if (who && req.url === '/') seen.add(who)
  if (req.url === '/app.js') { loads++; res.setHeader('cache-control', 'public, max-age=31536000, immutable'); res.setHeader('content-type', 'text/javascript'); return void res.end('document.title="Muse é siap"') }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(who ? '<title>Muse</title><script src=/app.js></script><main><form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main>' : '<button>Log in</button>')
}).listen(SITE, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-crowd-'))
const program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const call = async (action: string, body: object = {}) => {
  const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) })
  const answer = await r.json() as any
  if (!r.ok) throw new Error(`${action}: ${answer.error}`)
  return answer
}
let failed = false
try {
  for (let i = 0; i < 60 && !await fetch(HOME).catch(() => null); i++) await sleep(250)
  const ids: string[] = []
  for (let i = 1; i <= COUNT; i++) ids.push((await call('account/add', { name: `a${i}` })).id)
  for (const id of ids) writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: id, path: '/', secure: false, httpOnly: true, hostOnly: true }]))
  await call('account/approve-all', { on: true })
  let most = 0, text = ''
  const from = Date.now(), reader = (await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } })).body!.getReader()
  while (seen.size < COUNT && Date.now() - from < 100_000) {
    text += new TextDecoder().decode((await reader.read()).value)
    for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
      if (!text.startsWith('data: ')) continue
      const s = JSON.parse(text.slice(6, i)) as Snapshot
      most = Math.max(most, s.accounts.filter((a) => a.phase !== 'closed').length)
    }
  }
  console.log(`paling banyak terbuka ${most}, sudah diperiksa ${seen.size} dari ${COUNT} (${((Date.now() - from) / 1000).toFixed(0)}s)`)
  assert.ok(most >= 1 && most <= 4, `terbuka bersamaan: ${most}`)
  assert.equal(seen.size, COUNT)
  // The first few come at the same moment, before there is anything to share.
  assert.ok(loads >= 1 && loads <= 4, `kode Muse diunduh ${loads} kali`)
  console.log(`kode Muse diunduh ${loads} kali untuk ${COUNT} akun`)
} catch (e) {
  failed = true
  console.error('GAGAL', e)
} finally {
  await call('quit').catch(() => {})
  await sleep(2000)
  program.kill()
  site.close()
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  process.exit(failed ? 1 : 0)
}
