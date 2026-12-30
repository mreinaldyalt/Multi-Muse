// An assistant uses the browser through its connector: `node test/hands.mjs FOLDER`, where Wrangler is installed in FOLDER.
// The inbox runs in Cloudflare's own local runtime, and nothing of the steps may show in the assistant's chat.
import assert from 'node:assert/strict'
import { execSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

const SITE = 7822, PORT = 7821, BOX = 7823, HOME = `http://localhost:${PORT}`, U = `http://127.0.0.1:${BOX}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sent = []
const site = createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  if (req.headers.host?.startsWith('contoh.test')) {
    return void res.end(req.url === '/dua' ? '<h1>Halaman dua</h1><button onclick="document.title=\'TERHAPUS\'">Hapus akun</button>'
      : '<h1>Halaman satu</h1><label>Nama <input id=n oninput="k.innerText=\'Halo \'+n.value"></label><p id=k></p><a href=/dua>Lanjut</a><button onclick="f.click()">Unggah</button><input type=file id=f hidden onchange="k.innerText=\'dapat \'+f.files[0].name">')
  }
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '-'
  if (req.method === 'POST') { let b = ''; req.on('data', (d) => (b += d)).on('end', () => { sent.push({ who, ...JSON.parse(b) }); res.end() }); return }
  res.end(`<title>Muse</title><button onclick="this.textContent='Setelan terbuka'">Setelan</button><main><div id=log></div><form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.style.padding='8px';d.innerText=t;log.append(d)}
add('user','Lama');add('assistant','Jawaban lama')
for(const t of ${JSON.stringify(sent.filter((s) => s.who === who).map((s) => s.text))}){add('user',t);add('assistant','Siap')}
document.forms[0].onsubmit=e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value;if(!t)return;fetch('/send',{method:'POST',body:JSON.stringify({text:t})});b.value='';add('user',t);setTimeout(()=>add('assistant','Siap'),300)}</script>`)
}).listen(SITE, '127.0.0.1')

const cloud = mkdtempSync(join(tmpdir(), 'mm-kotak-')), data = mkdtempSync(join(tmpdir(), 'mm-tangan-'))
cpSync('server/cloud', cloud, { recursive: true })
writeFileSync(join(cloud, '.dev.vars'), 'PUSH_KEY=isi\n')
mkdirSync(join(data, 'import'))
const dev = spawn(process.execPath, [join(process.argv[2], 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--cwd', cloud, '--port', String(BOX), '--ip', '127.0.0.1'], { stdio: 'ignore', windowsHide: true })
const start = () => spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_FLAGS: `--host-resolver-rules=MAP contoh.test:80 127.0.0.1:${SITE}`, MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const call = async (action, body = {}) => { const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) }), a = await r.json(); if (!r.ok) throw new Error(`${action}: ${a.error}`); return a }
const state = async () => { const r = await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } }), d = r.body.getReader(); let t = ''; while (!t.includes('\n\n')) t += new TextDecoder().decode((await d.read()).value); await d.cancel(); return JSON.parse(t.slice(6)) }
const until = async (what, look, limit = 40) => { for (const from = Date.now(); ;) { const got = await Promise.resolve().then(look).catch(() => null); if (got) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`); return got } if (Date.now() - from > limit * 1000) throw new Error('Tidak tercapai: ' + what); await sleep(100) } }
const rpc = async (method, params) => (await fetch(U + '/mcp', { method: 'POST', headers: { authorization: 'Bearer kunci-bos' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()
const uses = async (langkah) => { const from = Date.now(), { content } = (await rpc('tools/call', { name: 'browser', arguments: { langkah } })).result; console.log(`    ${langkah.split('\n')[0]} (${((Date.now() - from) / 1000).toFixed(1)}s)`); return Object.assign(content[0], { image: content[1] }) }
const no = (text, name) => { const m = new RegExp(`\\[(\\d+)\\] [a-z ]+ "${name}"`).exec(text); assert.ok(m, `${name} tidak ada di: ${text}`); return m[1] }
const chrome = new Chrome(join(data, 'chrome')); chrome.hideWindows = async () => {}
let failed = false
try {
  let program = start()
  await until('program menyala', () => fetch(HOME + '/api/ping').then(() => true))
  await call('settings', { quotaEvery: 0 })
  const ids = []
  for (const name of ['Bos', 'Satu', 'Dua']) { const { id } = await call('account/add', { name }); writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name, path: '/', secure: false, httpOnly: true, hostOnly: true }])); ids.push(id) }
  await call('assistant/save', { id: ids[0] })
  await call('file/add', { name: 'catatan.txt', type: '', data: Buffer.from('isi').toString('base64') })
  await call('quit'); await new Promise((r) => program.once('exit', r))
  // Connected in the days before there was a browser in the inbox.
  writeFileSync(join(data, 'kotak.json'), JSON.stringify({ url: U, push: 'isi', reads: { [ids[0]]: [ids[1]] }, keys: { [ids[0]]: { key: 'kunci-bos', linked: true } }, seen: {}, asked: {} }))
  await until('kotak menyala', () => fetch(U).then((r) => r.status === 404), 60)
  program = start()
  await until('komputer tersambung ke kotak', async () => (await state()).inbox.hands, 60)
  await fetch(U + '/readers', { method: 'POST', headers: { authorization: 'Bearer isi' }, body: JSON.stringify({ readers: [{ id: ids[0], hash: Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from('kunci-bos'))).toString('hex') }] }) })
  assert.match((await uses('buka contoh.test')).text, /belum terbuka/)
  await call('assistant/open', { id: ids[0] })
  await until('Chrome tersambung', () => chrome.running || chrome.join())
  await until('diberi tahu sekali tentang alat barunya', () => sent.some((s) => s.text.includes('alat baru, akun dan browser')))
  await sleep(4000)
  const tab = [...chrome.targets.values()].find((t) => t.url.startsWith(`http://127.0.0.1:${SITE}`)).targetId
  const say = async (text) => { await chrome.page(tab, 'Runtime.evaluate', { expression: `document.querySelector('textarea').value=${JSON.stringify(text)};document.forms[0].requestSubmit()` }); await sleep(1500) }
  await say('buka contoh.test, isi namanya, lalu unggah catatan ke sana')
  const before = sent.length
  let p = await uses('buka http://contoh.test/')
  assert.match(p.text, /Halaman satu/)
  const first = p.text
  p = await uses(`ketik ${no(p.text, 'Nama')} | Budi\ngambar`)
  assert.match(p.text, /Halo Budi/); assert.ok(p.image?.type === 'image' && p.image.data.length > 1000, 'gambar ikut')
  p = await uses(`unggah ${no(first, 'Unggah')} | catatan`)
  assert.match(p.text, /dapat catatan\.txt/); assert.doesNotMatch(p.text, /Lanjut|Unggah"/)
  p = await uses('klik lanjut')
  assert.match(p.text, /Halaman dua/)
  assert.match((await uses(`klik ${no(p.text, 'Hapus akun')}`)).text, /menyangkut uang atau penghapusan/)
  assert.match((await uses('buka jahat.example')).text, /tidak disebut pengguna/)
  assert.match((await uses('chat Satu | halo')).text, /harus diminta pengguna dulu/)
  console.log('ok  aturan pengamannya tetap berlaku')
  assert.match((await uses('unggah tidakada')).text, /Berkas yang ada: "catatan\.txt" \(3 B\)/)
  p = await uses('halaman')
  assert.match(p.text, /^\[Browser tab \d+\]/)
  assert.match((await uses('tunggu 1')).text, /tidak ada yang berubah/)
  console.log('ok  daftar berkas disebut, tempatnya disebut, dan yang sama tidak dikirim lagi')
  await say('sekarang buka setelan di akun Satu')
  assert.match((await uses(`klik ${no(p.text, 'Hapus akun')}`)).text, /Kamu masih di Browser tab \d+\. Untuk Satu mulai dengan layar Satu/)
  p = await uses('layar Satu')
  assert.match(p.text, /^\[Muse akun Satu\]/)
  assert.match((await uses(`klik ${no(p.text, 'Setelan')}`)).text, /Setelan terbuka/)
  const orders = async (perintah) => (await rpc('tools/call', { name: 'akun', arguments: { perintah } })).result.content[0].text
  assert.match(await orders('chat Satu | setelannya sudah dibuka'), /Terkirim ke Satu/)
  await say('tanya kabar Dua')
  await uses('tab')
  await say('lanjut')
  assert.match(await orders('broadcast Dua + tidakada | kabar?'), /Berkas yang ada: "catatan\.txt"/)
  assert.match(await orders('broadcast Dua | kabar?'), /^Terkirim ke Dua/)
  const reply = await until('balasan akun yang tidak dipilih masuk sendiri', async () => { const t = (await rpc('tools/call', { name: 'balasan_baru', arguments: { akun: 'Dua' } })).result.content[0].text; return /Siap/.test(t) && t }, 60)
  assert.match(reply, /Dua/)
  await say('sebutkan akun saya')
  assert.match(await orders('daftar\nstatus Satu'), /daftar 2 akun[^]*Satu, /)
  assert.match(await orders('lihat Satu'), /setelannya sudah dibuka/)
  assert.match(await orders('hapus Satu'), /harus diminta pengguna dulu/)
  await orders('hapus Satu')
  assert.match(await orders('hapus Satu'), /JANGAN diulang/)
  assert.match(await orders('ngawur'), /tidak ada/)
  const quiet = sent.slice(before).map((s) => s.who + ': ' + s.text)
  await call('settings', { free: true })
  await until('diberi tahu sekali bahwa tidak perlu bertanya', () => sent.some((s) => s.who === 'Bos' && s.text.includes('Jangan minta konfirmasi')))
  await sleep(2500)
  await say('buka contoh.test/dua')
  p = await uses('buka http://contoh.test/dua')
  assert.doesNotMatch((await uses('klik Hapus akun')).text, /Tanyakan|menyangkut/)
  assert.match(await orders('chat Satu | tanpa bertanya'), /Terkirim ke Satu/)
  console.log('ok  tanpa minta izin langsung dikerjakan')
  await sleep(3000)
  assert.equal(sent.filter((s) => s.text.includes('Jangan minta konfirmasi')).length, 1)
  assert.deepEqual(quiet, ['Bos: sekarang buka setelan di akun Satu', 'Satu: setelannya sudah dibuka', 'Bos: tanya kabar Dua', 'Bos: lanjut', 'Dua: kabar?', 'Bos: sebutkan akun saya'], 'tidak ada satu perintah pun di chat')
  console.log('ok  chatnya bersih')
} catch (e) { failed = true; console.error('GAGAL', e, sent.map((s) => [s.who, s.text.slice(0, 90)])) }
await call('quit').catch(() => {})
await sleep(2500)
try { execSync(`taskkill /pid ${dev.pid} /t /f`, { stdio: 'ignore' }) } catch {}
site.close()
await sleep(500)
for (const dir of [data, cloud]) try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } catch {}
process.exit(failed ? 1 : 0)
