// The whole program against a real Chrome and a stand-in for Muse. Windows appear for about a minute.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Snapshot } from '../server/types.ts'

const SITE = 7791, PORT = 7790, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const visits: string[] = [], approved: string[] = [], messages: string[] = []
const site = createServer((req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
  if (req.url === '/' && req.method === 'GET') visits.push(who ?? '-')
  if (req.method === 'POST') {
    let b = ''
    req.on('data', (d) => (b += d)).on('end', () => { (req.url === '/approve' ? approved : messages).push(`${who}:${b}`); res.end() })
    return
  }
  res.setHeader('content-type', 'text/html')
  res.end(!who ? '<button>Log in</button>' : `<title>Muse</title><main style="display:none"><div id=log></div><section id=card></section>
<form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
requestAnimationFrame(()=>requestAnimationFrame(()=>{document.querySelector("main").style.display=""})) // like Muse, nothing shows until the page is drawn

const f=document.forms[0];f.onsubmit=e=>{e.preventDefault();const t=f[0].value;fetch('/send',{method:'POST',body:t});add('user',t);f[0].value='';setTimeout(()=>add('assistant','Siap'),300)}
function add(r,t){const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.style.padding='8px';d.textContent=t;log.append(d)}
for(const t of ${JSON.stringify(messages.filter((m) => m.startsWith(who + ':')).map((m) => m.slice(String(who).length + 1)))}){add('user',t);add('assistant','Siap')}
setTimeout(()=>{card.innerHTML='<div data-hatch-background-approval-surface=true><p>A task needs review</p><button id=rv>Review</button></div>';rv.onclick=()=>{
const p=document.createElement('div');p.setAttribute('role','dialog');p.innerHTML='<button aria-label="Close panel" id=cl>x</button><div><p>Muse ingin membaca kalender Anda. Izinkan akses ini?</p><div><span><button id=ok>Allow once</button><button id=ar aria-label="More allow options" aria-haspopup=menu aria-expanded=false style="width:20px;height:20px"></button></span><button>Deny</button></div></div>';document.body.append(p);
cl.onclick=()=>{p.remove();fetch('/approve',{method:'POST',body:'tutup'})};const done=(b)=>{fetch('/approve',{method:'POST',body:b});cl.nextSibling.remove();card.innerHTML='';document.getElementById('mn')?.remove()};ok.onclick=()=>done('sekali');
ar.onpointerdown=()=>{ar.setAttribute('aria-expanded','true');const m=document.createElement('div');m.id='mn';ar.setAttribute('aria-controls','mn');m.setAttribute('role','menu');m.innerHTML='<div role=menuitem>Always allow</div>';document.body.append(m);m.firstChild.onclick=()=>done('ok')}}},1500)</script>`)
}).listen(SITE, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-chrome-'))
writeFileSync(join(data, 'accounts.json'), JSON.stringify({ settings: { pace: 'balanced' } }))
const run = () => spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_IDLE: '5000', MM_PORT: String(PORT), MM_PANEL: '0', MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
let program = run()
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
const until = async (what: string, test: (s: Snapshot) => boolean, limit = 30) => {
  const from = Date.now()
  for (;;) {
    const s = await state().catch(() => null)
    if (s && test(s)) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`); return s }
    if (Date.now() - from > limit * 1000) { console.log(JSON.stringify(s, null, 1)); throw new Error('Tidak tercapai: ' + what) }
    await sleep(400)
  }
}
const cookie = (value: string) => [{ domain: '127.0.0.1', name: 'session_token', value, path: '/', secure: false, httpOnly: true, hostOnly: true }]

let failed = false
try {
  await until('program menyala tanpa membuka Chrome', (s) => !s.chrome.running)
  await call('settings', { quotaEvery: 0 })
  for (const [headers, why] of [[{}, 'tanpa tanda'], [{ 'x-multi-muse': '1', 'sec-fetch-site': 'cross-site' }, 'dari situs lain']] as const) {
    assert.equal((await fetch(`${HOME}/api/export`, { method: 'POST', headers, body: '{}' })).status, 403, why)
  }
  console.log('ok  permintaan asing ditolak')

  const one = (await call('account/add')).id, two = (await call('account/add')).id, three = (await call('account/add')).id
  // The stand-in is not muse.ai, so its cookies are queued the way an import leaves them.
  for (const [id, who] of [[one, 'satu'], [two, 'dua']]) writeFileSync(join(data, 'import', id + '.json'), JSON.stringify(cookie(who)))
  await call('account/open', { id: one })
  await until('akun 1 langsung login dari cookie impor', (s) => s.accounts[0].login === 'in' && !s.accounts[0].pendingImport)
  await until('akun 1 menunggu izin, tidak disetujui sendiri', (s) => s.accounts[0].waiting)
  assert.equal(approved.length, 0)
  await call('account/change', { id: two, autoApprove: true })
  await until('izin akun 2 disetujui tanpa membuka jendela', (s) => !s.accounts[1].pendingImport && s.log.some((l) => l.account === two && l.kind === 'approve'))
  assert.ok(approved.length && approved.every((x) => x === 'dua:ok' || x === 'dua:tutup') && approved.includes('dua:ok'), approved.join())
  await until('akun 2 dilepas setelah dicek', (s) => s.accounts[1].phase === 'closed' && s.watch.count === 1)
  await call('account/check', { ids: [three] })
  await until('akun 3 terbaca belum login, lalu ditutup lagi', (s) => s.accounts[2].login === 'out' && s.accounts[2].phase === 'closed')

  await call('broadcast/start', { ids: [one, two, three], text: 'Halo dari tes' })
  const s = await until('broadcast selesai', (x) => x.broadcast?.running === false, 60)
  assert.deepEqual(s.broadcast!.items.map((i) => i.state), ['sent', 'sent', 'failed'])
  assert.deepEqual([...messages].sort(), ['dua:Halo dari tes', 'satu:Halo dari tes'], 'tepat satu pesan per akun, masing-masing dengan loginnya')

  await call('account/open', { id: two })
  await sleep(1500)
  await call('account/rest', { id: two })
  await until('akun 2 istirahat', (x) => x.accounts[1].phase === 'resting')
  program.kill()
  await sleep(600)
  program = run()
  const back = await until('program dijalankan ulang, jendela akun dikenali lagi', (x) => x.chrome.running && x.accounts[0].phase === 'awake' && x.accounts[1].phase === 'resting')
  console.log('    memori', back.memory)
  await call('account/open', { id: two })
  await until('akun 2 kembali dari istirahat', (x) => x.accounts[1].phase === 'awake' && !x.accounts[1].minimized)
  // Account 2 was used last. Whatever is written to account 1 now must reach account 1 only.
  writeFileSync(join(data, 'import', one + '.json'), JSON.stringify(cookie('satu-baru')))
  visits.length = 0
  await call('account/open', { id: one })
  await until('cookie baru akun 1 terpasang', (x) => !x.accounts[0].pendingImport && visits.length > 0)
  await call('account/rest', { id: two })
  await call('account/open', { id: two })
  await until('akun 2 dimuat ulang', () => visits.length > 1)
  await call('account/check', { ids: [three] })
  await until('akun 3 diperiksa lagi', () => visits.length > 2)
  assert.deepEqual(visits.slice(0, 3), ['satu-baru', 'dua', '-'], 'setiap akun hanya membawa cookie miliknya')
  console.log('ok  cookie tiap akun terpisah')
  await call('account/close', { id: one })
  await call('account/remove', { id: two })
  await until('akun ditutup dan dihapus, kedua Chrome ikut tertutup', (x) => x.accounts.length === 2 && x.accounts[0].phase === 'closed' && !x.chrome.running)
  // Opening right after the last window closed must not get lost in the Chrome that is quitting.
  await Promise.all([call('account/open', { id: one }), call('account/open', { id: three })])
  await call('account/close', { id: one })
  await call('account/close', { id: three })
  await call('account/open', { id: one })
  await until('Chrome menyala lagi saat akun dibuka', (x) => x.accounts[0].login === 'in' && x.accounts[0].phase === 'awake')
  // As an earlier version left it: signed in, but with the login only inside Chrome.
  await call('quit')
  await sleep(2500)
  rmSync(join(data, 'jar', one + '.json'), { force: true })
  rmSync(join(data, 'import', one + '.json'), { force: true })
  program = run()
  await until('login diambil dari profil tanpa jendela', (x) => !x.collecting && existsSync(join(data, 'jar', one + '.json')))
  visits.length = 0
  await call('account/check', { ids: [one] })
  await until('login itu dipakai di latar', (x) => visits.length > 0 && x.accounts[0].phase === 'closed' && x.accounts[0].login === 'in')
  assert.deepEqual(visits, ['satu-baru'])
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
