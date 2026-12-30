// Stopped at a bad moment, while the Chrome out of sight is just starting: nothing may be left that is in the way of the next run.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SITE = 7767, PORT = 7766, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let looks = 0
const site = createServer((_, res) => { looks++; res.setHeader('content-type', 'text/html'); res.end('<title>Muse</title><main><form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main>') }).listen(SITE, '127.0.0.1')
const data = mkdtempSync(join(tmpdir(), 'mm-ulang-')), lock = join(data, 'chrome-latar/lockfile')
const call = (action: string, body: object = {}) => fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) }).then((r) => r.json()) as Promise<any>
let program: ChildProcess
const start = async () => {
  program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'ignore' })
  for (let i = 0; i < 60 && !await fetch(HOME).catch(() => null); i++) await sleep(150)
}
const until = async (look: () => boolean, limit: number) => { for (let i = 0; i < limit * 10 && !look(); i++) await sleep(100); return look() }
let failed = false
try {
  await start()
  await call('settings', { resume: true, quotaEvery: 0 })
  mkdirSync(join(data, 'import'), { recursive: true })
  for (let i = 1; i <= 4; i++) {
    const { id } = await call('account/add', { name: `a${i}` })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: id, path: '/', secure: false, httpOnly: true, hostOnly: true }]))
  }
  await call('account/approve-all', { on: true })
  for (const wait of [100, 700, 3200]) {
    await until(() => existsSync(lock), 8)
    await sleep(wait)
    const gone = new Promise((done) => program.once('exit', done))
    await call('quit')
    await gone
    assert.ok(await until(() => !existsSync(lock), 6), `Chrome latar tertinggal setelah berhenti (${wait} md)`)
    await start()
  }
  console.log('ok  tidak ada yang tertinggal setelah berhenti')
  await until(() => existsSync(lock), 8)
  program!.kill()
  await sleep(300)
  await start()
  looks = 0
  assert.ok(await until(() => looks > 0 && existsSync(lock), 20), 'Chrome latar tidak jalan lagi')
  console.log('ok  jalan lagi setelah dimatikan paksa')
} catch (e) { failed = true; console.error('GAGAL', e) } finally {
  await call('quit').catch(() => {})
  await sleep(3000)
  program!.kill()
  site.close()
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  process.exit(failed ? 1 : 0)
}
