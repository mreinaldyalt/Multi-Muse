// Updates a copy of the program from releases of our own: a good one, a damaged one, and one that will not start.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PARTS } from '../server/update.ts'

const PORT = 7776, SITE = 7775, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const box = mkdtempSync(join(tmpdir(), 'mm update ')), root = join(box, 'Multi Muse'), data = join(root, 'data')
const copy = (to: string) => { for (const p of PARTS) { mkdirSync(dirname(join(to, p)), { recursive: true }); cpSync(p, join(to, p), { recursive: true }) } }
const setVersion = (dir: string, version: string) => { const f = join(dir, 'package.json'); writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), version }, null, 2)) }

let release: { version: string; zip: Buffer; sum: string } | null = null
function offer(version: string, change: (dir: string) => void = () => {}) {
  const dir = join(box, version, 'Multi Muse'), zip = join(box, version + '.zip')
  copy(dir); setVersion(dir, version); change(dir)
  mkdirSync(join(dir, 'node')); writeFileSync(join(dir, 'node/node.exe'), 'bukan node')
  execFileSync('C:/Windows/System32/tar.exe', ['-a', '-cf', zip, '-C', join(box, version), 'Multi Muse'])
  const bytes = readFileSync(zip)
  release = { version, zip: bytes, sum: createHash('sha256').update(bytes).digest('hex') }
}
let fetched = 0
const site = createServer(async (req, res) => {
  if (!release) return void res.writeHead(404).end()
  if (req.url === '/zip') {
    fetched++
    for (let i = 0; i < release.zip.length; i += 40_000) { res.write(release.zip.subarray(i, i + 40_000)); await sleep(20) }
    return void res.end()
  }
  res.end(JSON.stringify({ tag_name: 'v' + release.version, body: '', assets: [{ name: `Multi-Muse-${release.version}.zip`, size: release.zip.length, digest: 'sha256:' + release.sum, browser_download_url: `http://127.0.0.1:${SITE}/zip` }] }))
}).listen(SITE, '127.0.0.1')

const call = async (action: string, body: object = {}) => {
  const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) }), answer = await r.json() as any
  if (!r.ok) throw new Error(`${action}: ${answer.error}`)
  return answer
}
const state = async () => {
  const r = await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } }), reader = r.body!.getReader()
  let text = ''
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  return JSON.parse(text.slice(6)) as any
}
const until = async (what: string, look: () => any, limit = 40) => {
  const from = Date.now()
  for (;;) {
    const got = await Promise.resolve().then(look).catch(() => null)
    if (got) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`); return got }
    if (Date.now() - from > limit * 1000) throw new Error('Tidak tercapai: ' + what + ' ' + JSON.stringify((await state().catch(() => null))?.update))
    await sleep(100)
  }
}
let failed = false
try {
  copy(root); setVersion(root, '5.0.0')
  offer('5.1.0')
  spawn(join(root, 'Multi Muse.exe'), [], { cwd: root, env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_RELEASES: `http://127.0.0.1:${SITE}/` }, stdio: 'ignore' })
  await until('versi 5.0.0 menyala', async () => (await state()).update.version === '5.0.0')
  await call('settings', { quotaEvery: 0 })
  const { id } = await call('account/add', { name: 'Tetap' })
  await until('persentase unduhan terlihat, program tetap menjawab', async () => { const u = (await state()).update; return u.phase === 'downloading' && u.progress > 5 && u.progress < 95 })
  await until('5.1.0 siap', async () => (await state()).update.phase === 'ready')
  assert.deepEqual(await call('update/restart'), { why: '' })
  await until('dimulai ulang sebagai 5.1.0', async () => (await state()).update.version === '5.1.0')
  assert.equal((await state()).accounts[0].id, id)
  assert.equal(existsSync(join(data, 'pembaruan/siap')), false)
  assert.equal(existsSync(join(root, 'node')), false, 'Node yang dipakai tidak disentuh')
  await until('versi lama dihapus', () => !existsSync(join(data, 'pembaruan/lama')))

  offer('5.2.0'); release!.sum = '0'.repeat(64)
  await call('update/look').catch(() => {})
  await until('unduhan rusak ditolak', async () => /rusak/.test((await state()).update.reason ?? ''))
  assert.equal(existsSync(join(data, 'pembaruan/siap')), false)

  offer('5.3.0', (dir) => writeFileSync(join(dir, 'server/main.ts'), 'throw new Error("rusak")\n'))
  await call('update/look')
  await until('5.3.0 siap', async () => (await state()).update.phase === 'ready')
  const before = fetched
  await call('settings', { updateRestart: true }) // on a desktop nobody uses, by itself once a minute has passed
  await call('update/restart')
  await sleep(1500)
  await until('kembali ke 5.1.0 karena 5.3.0 gagal menyala', async () => (await state()).update.version === '5.1.0')
  assert.match(readFileSync(join(root, 'server/main.ts'), 'utf8'), /Updater/)
  await until('5.3.0 dilewati', async () => { const u = (await state()).update; return u.phase === 'idle' && u.checkedAt })
  await sleep(31_000)
  assert.equal(fetched, before)
  assert.equal(readFileSync(join(data, 'pembaruan/gagal.txt'), 'utf8'), '5.3.0')
  assert.equal((await state()).accounts[0].id, id)
  console.log('SEMUA LULUS')
} catch (e) { failed = true; console.error(e); try { console.error(readFileSync(join(data, 'program.log'), 'utf8').slice(-1500)) } catch {} } finally {
  await call('quit').catch(() => {})
  await sleep(2500)
  site.close()
  try { rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch {}
  process.exit(failed ? 1 : 0)
}
