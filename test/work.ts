// Groups, prompt queue, handoff, attachments, proxy and time zone against a real Chrome and a stand-in Muse behind a proxy.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Batch, Group, Snapshot } from '../server/types.ts'

const SITE = 7794, PROXY = 7795, PORT = 7793, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sent: { who: string; text: string; zone: string; file: string }[] = []
const site = createServer((req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
  if (req.method === 'POST') {
    let b = ''
    req.on('data', (d) => (b += d)).on('end', () => { sent.push({ who: who ?? '-', ...JSON.parse(b) }); res.end() })
    return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(!who ? '<button>Log in</button>' : `<title>Muse</title><style>#log div{white-space:pre-wrap;padding:8px}</style><main style="display:none"><div id=log></div>
<form><input type=file id=f hidden><span id=chip></span><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
requestAnimationFrame(()=>requestAnimationFrame(()=>{document.querySelector("main").style.display=""})) // like Muse, nothing shows until the page is drawn

const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.innerText=t;log.append(d);return d}
add('user','Pesan lama');add('assistant','Jawaban lama ${who}')
const held=[];f.onchange=()=>{held.push(...f.files);chip.textContent=held.map(x=>x.name).join(' ')}
document.forms[0].onsubmit=async e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value,file=(await Promise.all(held.splice(0).map(async x=>x.name+':'+await x.text()))).join();
fetch('/send',{method:'POST',body:JSON.stringify({text:t,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,file})});add('user',t);b.value='';chip.textContent=''
const stop=document.createElement('button');stop.setAttribute('aria-label','Stop');stop.textContent='x';document.querySelector('main').append(stop)
const d=add('assistant','');setTimeout(()=>{d.innerText='Sedang'},900);setTimeout(()=>{d.innerText='Balasan ${who}: '+t.length;stop.remove()},2600)}</script>`)
}).listen(SITE, '127.0.0.1')
// The only way to muse.test, and only with the right password.
let refused = 0
const tunnels: string[] = []
const proxy = createServer((_, res) => res.writeHead(400).end()).on('connect', (req, c, head) => {
  c.on('error', () => {})
  if (req.headers['proxy-authorization'] !== 'Basic ' + Buffer.from('me:pas').toString('base64')) { refused++; c.end('HTTP/1.1 407 No\r\n\r\n'); return }
  tunnels.push(req.url!)
  if (!req.url!.startsWith('muse.test:')) { c.end('HTTP/1.1 502 No\r\n\r\n'); return }
  const up = connect(SITE, '127.0.0.1', () => { c.write('HTTP/1.1 200 OK\r\n\r\n'); up.write(head); up.pipe(c).pipe(up) }).on('error', () => c.destroy())
}).listen(PROXY, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-work-'))
const program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_MUSE: 'http://muse.test/' }, stdio: 'inherit' })
const call = async (action: string, body: object = {}) => {
  const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) })
  const answer = await r.json() as any
  if (!r.ok) throw new Error(`${action}: ${answer.error}`)
  return answer
}
const state = async () => {
  const r = await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } })
  const reader = r.body!.getReader()
  let text = ''
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  return JSON.parse(text.slice(6)) as Snapshot
}
const until = async <T>(what: string, look: () => Promise<T>, test: (s: T) => boolean, limit = 60) => {
  const from = Date.now()
  for (;;) {
    const s = await look().catch(() => null)
    if (s && test(s)) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`); return s }
    if (Date.now() - from > limit * 1000) { console.log(JSON.stringify(s, null, 1)); throw new Error('Tidak tercapai: ' + what) }
    await sleep(500)
  }
}

// Watches every window of this Chrome for one that is not minimised.
const seen: string[] = []
let watching = true
async function watchWindows() {
  while (watching) {
    await sleep(150)
    try {
      const { address } = JSON.parse(readFileSync(join(data, 'chrome', 'multi-muse.json'), 'utf8'))
      const ws = new WebSocket(address)
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
      let n = 0
      const ask = (method: string, params = {}) => new Promise<any>((done) => {
        const id = ++n
        const on = (e: MessageEvent) => { const m = JSON.parse(String(e.data)); if (m.id === id) { ws.removeEventListener('message', on); done(m.result) } }
        ws.addEventListener('message', on)
        ws.send(JSON.stringify({ id, method, params }))
      })
      while (watching && ws.readyState === 1) {
        for (const t of (await ask('Target.getTargets')).targetInfos.filter((x: any) => x.type === 'page')) {
          const w = await ask('Browser.getWindowForTarget', { targetId: t.targetId })
          if (w && w.bounds.windowState !== 'minimized') seen.push(`${t.url} ${w.bounds.windowState}`)
        }
        await sleep(120)
      }
      ws.close()
    } catch { /* not started yet */ }
  }
}

let failed = false
try {
  await until('program menyala', state, () => true)
  await call('settings', { quotaEvery: 0 })
  const add = async (name: string) => {
    const { id } = await call('account/add', { name })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: 'muse.test', name: 'session_token', value: name.toLowerCase(), path: '/', secure: false, httpOnly: true, hostOnly: true }]))
    await call('account/proxy', { id, address: `http://me:pas@127.0.0.1:${PROXY}` })
    await call('account/change', { id, timezone: 'America/New_York', tags: ['kerja', ' kerja', ''], pinned: name === 'Dua' })
    return id as string
  }
  const one = await add('Satu'), two = await add('Dua')
  assert.ok(!readFileSync(join(data, 'proxy', one + '.json'), 'utf8').includes('pas@'), 'proxy tersimpan terkunci')
  assert.ok(!readFileSync(join(data, 'accounts.json'), 'utf8').includes('pas@'))
  const watcher = watchWindows()

  const { id: g } = await call('groups/save', { name: 'Tim', mode: 'commander', context: 'Latar tes', members: [{ id: one, role: 'Ketua' }, { id: two, role: 'Pelaksana' }] })
  await call('groups/send', { id: g, text: 'Rencanakan peluncuran' })
  await until('Chrome menyala', state, (s) => s.chrome.running)
  await sleep(500)
  const group = async () => ((await call('groups/list')).groups as Group[])[0]
  const first = JSON.parse(readFileSync(join(data, 'chrome-latar', 'multi-muse.json'), 'utf8')).address
  let now = await until('grup dengan pemimpin selesai', group, (x) => !x.running && x.messages.length > 1, 90)
  assert.deepEqual(now.messages.map((m) => [m.from === one ? 'satu' : m.from === two ? 'dua' : m.from, m.state]), [['user', 'done'], ['satu', 'done'], ['dua', 'done'], ['satu', 'done']])
  assert.match(now.messages[1].text, /^Balasan satu: \d+$/, 'hanya balasan baru, bukan percakapan lama')
  assert.ok(sent[1].text.includes(now.messages[1].text) && sent[1].text.includes('Peran Anda: Pelaksana') && sent[2].text.includes(now.messages[2].text), 'hasil diteruskan ke tahap berikutnya')
  assert.ok(sent.every((x) => x.zone === 'America/New_York'), 'zona waktu berlaku')
  await call('groups/send', { id: g, text: '@Dua jawab sendiri' })
  now = await until('hanya akun yang disebut menjawab', group, (x) => !x.running, 60)
  assert.deepEqual(now.messages.slice(5).map((m) => m.from), [two])

  sent.length = 0
  await call('batch/start', { text: 'satu\ndua dua\ntiga tiga tiga', split: 'lines', ids: [one, two], strategy: 'turns', gap: 0 })
  const job = await until('antrean selesai', async () => (await call('batch/get')).job as Batch, (j) => !j.running, 90)
  assert.deepEqual(job.items.map((i) => [i.state, i.reply?.replace(/\w+:/, ':')]), [['done', 'Balasan : 4'], ['done', 'Balasan : 7'], ['done', 'Balasan : 14']])
  assert.equal(sent.length, 3)
  assert.deepEqual([...new Set(sent.map((x) => x.who))].sort(), ['dua', 'satu'], 'dibagi ke kedua akun')

  sent.length = 0
  const attached = []
  for (const [name, text] of [['catatan.txt', 'isi berkas'], ['harga.txt', 'isi kedua']]) attached.push((await call('file/add', { name, type: 'text/plain', data: Buffer.from(text).toString('base64') }) as any).id)
  await call('broadcast/start', { ids: [two], text: 'Lihat berkas', files: attached })
  // The second one waits for the first instead of being refused.
  await call('broadcast/start', { ids: [two], text: 'Yang kedua' })
  await until('dua broadcast berurutan, satu dengan dua lampiran', state, (s) => s.broadcast?.running === false && s.broadcast.text === 'Yang kedua')
  assert.deepEqual(sent.map((x) => [x.who, x.text, x.file]), [['dua', 'Lihat berkas', 'catatan.txt:isi berkas,harga.txt:isi kedua'], ['dua', 'Yang kedua', '']])
  const chat = await call('account/chat', { id: one })
  assert.match(chat.text, /Pesan lama[\s\S]*Jawaban lama satu/)
  const addresses = () => JSON.parse(readFileSync(join(data, 'chrome-latar', 'multi-muse.json'), 'utf8')).address
  assert.equal(addresses(), first, 'Chrome tidak pernah mati selama tes')
  watching = false
  await watcher
  assert.deepEqual([...new Set(seen)], [], 'tidak ada jendela yang tampil selama kerja di latar')
  console.log('ok  tidak ada jendela yang tampil')

  sent.length = 0
  await call('account/handoff', { from: two, to: one, wish: 'Teruskan' })
  const s = await until('percakapan dipindah ke jendela akun 1', state, (x) => x.accounts[0].phase === 'awake' && !x.accounts[0].hidden)
  assert.equal(sent.length, 0, 'belum dikirim sebelum dibaca pemakai')
  assert.deepEqual([s.accounts[1].pinned, s.accounts[1].tags, s.accounts[0].proxy], [true, ['kerja'], `http://me@127.0.0.1:${PROXY}`])
  assert.ok(!JSON.stringify(s).includes('me:pas'))
  assert.equal(refused, 0)
  const before = tunnels.length
  await call('account/close', { id: one })
  await call('account/proxy', { id: one, address: 'http://me:salah@127.0.0.1:' + PROXY })
  await call('account/open', { id: one })
  await sleep(2500)
  assert.ok(refused > 0, 'jendela memakai proxy yang baru')
  assert.ok(!tunnels.slice(before).some((x) => x.startsWith('muse.test')), 'proxy rusak tidak dilewati')
  console.log('ok  jendela akun memakai proxynya, dan tidak lolos tanpa proxy')

  const { text } = await call('backup/save', { password: 'sandi-panjang' })
  assert.ok(!text.includes('session_token'))
  await call('account/remove', { id: two })
  assert.equal((await call('backup/restore', { text, password: 'sandi-panjang' })).added, 1)
  await call('account/check', { ids: [two] })
  await until('akun dari cadangan login lagi lewat proxynya', state, (x) => x.accounts.some((a) => a.id === two && a.login === 'in'))
} catch (e) {
  failed = true
  console.error('GAGAL', e)
} finally {
  watching = false
  await call('quit').catch(() => {})
  await sleep(2000)
  program.kill()
  site.close(); proxy.close()
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  process.exit(failed ? 1 : 0)
}
