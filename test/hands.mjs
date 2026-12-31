// An assistant uses the browser through its connector: `node test/hands.mjs FOLDER 1`, where Wrangler is installed in FOLDER.
// Part 1 is the browser and the orders, part 2 the messages between accounts and their files, part 3 many accounts at once.
// The inbox runs in Cloudflare's own local runtime, and nothing of the steps may show in the assistant's chat.
import assert from 'node:assert/strict'
import { execSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

const PART = process.argv[3] ?? '1', SITE = 7822 + PART * 10, PORT = 7821 + PART * 10, BOX = 7823 + PART * 10, HOME = `http://localhost:${PORT}`, U = `http://127.0.0.1:${BOX}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sent = []
// What the mock Muse says to "panjang", and the file it hands over for "lampirkan"; "lambat" takes a while.
const long = (n) => Array.from({ length: n }, (_, i) => `${i}. baris <b> "kutip" {a: ${i}} edit`).join('\n'), LONG = long(1000), FILE = '# Laporan\n' + long(1200)
const site = createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  if (req.headers.host?.startsWith('contoh.test')) {
    return void res.end(req.url === '/dua' ? '<h1>Halaman dua</h1><button onclick="document.title=\'TERHAPUS\'">Hapus akun</button>'
      : '<h1>Halaman satu</h1><label>Nama <input id=n oninput="k.innerText=\'Halo \'+n.value"></label><p id=k></p><a href=/dua>Lanjut</a><button onclick="f.click()">Unggah</button><input type=file id=f hidden onchange="k.innerText=\'dapat \'+f.files[0].name">')
  }
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '-'
  if (req.method === 'POST') { let b = ''; req.on('data', (d) => (b += d)).on('end', () => { sent.push({ who, at: Date.now(), ...JSON.parse(b) }); res.end() }); return }
  res.end(`<title>Muse</title><button onclick="this.textContent='Setelan terbuka'">Setelan</button><main><div id=log></div><form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.style.padding='8px';d.innerText=t;log.append(d)}
const long=${long},FILE='# Laporan\\n'+long(1200)
const ME=${JSON.stringify(who)},box=(h,p)=>{const d=document.createElement('div');d.innerHTML=h;p.append(d);return d}
const card=()=>{const c=box('<div data-testid="hatch-chat-file-card-776f" style="width:300px;height:60px"><span title="hasil.md">hasil.md</span><button style="width:200px;height:30px">uji kiriman berkas</button></div>',log).firstChild
c.querySelector('button').onclick=e=>{if(!e.isTrusted){box('<div data-testid=hatch-file-editor contenteditable=true style="position:fixed;inset:0;background:#fff">isi berkas</div>',document.body);document.forms[0].style.display='none'}}
c.onclick=e=>{if(!e.isTrusted)return;const v=box('<div role=dialog style="position:fixed;inset:0;background:#fff"><button data-testid=hatch-file-editor-more-actions>...</button></div>',document.body).firstChild
v.firstChild.onclick=()=>{const m=box('<button data-testid=hatch-file-editor-delete>Delete</button><button data-testid=hatch-file-editor-download>Download</button>',v);m.children[0].onclick=()=>document.title='TERHAPUS';m.children[1].onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([FILE]));a.download='hasil.md';a.click()}}}}
const side=box('',document.body),main=box('',document.body),stop=(at,html)=>{at.innerHTML=html}
const reply=t=>{if(t.includes('bagianmu')){add('assistant','SELESAI '+ME);if(/[13579]$/.test(ME)){stop(side,'<button aria-label="Stop task" data-pel-click=status_activity_stop_click style="width:20px;height:20px"></button>');setTimeout(()=>stop(main,'<button aria-label=Stop data-testid=hatch-composer-stop-button style="width:30px;height:30px"></button>'),1500)}return}
if(t.includes('latar')){add('assistant','SELESAI latar');stop(side,'<button aria-label="Stop task" data-pel-click=status_activity_stop_click style="width:20px;height:20px"></button>');setTimeout(()=>stop(main,'<button aria-label=Stop data-testid=hatch-composer-stop-button style="width:30px;height:30px"></button>'),1500)
setTimeout(()=>{add('assistant','hasil lanjutan');stop(side,'');stop(main,'')},45000);return}
if(t.includes('panjang'))add('assistant',long(1000));else if(t.includes('lampirkan')){add('assistant','Ini berkasnya');card()}else add('assistant','Siap')}
const later=(t,at)=>{const ms=at+(t.includes('lambat')||t.includes('bagianmu')?15000:300)-Date.now();ms>0?setTimeout(()=>reply(t),ms):reply(t)}
add('user','Lama');add('assistant','Jawaban lama')
// As Muse does it: the first box is only a picture of one, and what is in it goes when the real one comes.
if(${JSON.stringify(who)}!=='Bos'){const b=document.querySelector('textarea');b.dataset.hatchComposerPrehydrationInput='true';b.dataset.palsu='1';setTimeout(()=>{const n=b.cloneNode();n.value='';delete n.dataset.palsu;n.__reactProps$x={};b.replaceWith(n);document.querySelector('form button').remove();n.onkeydown=e=>{if(e.key==='Enter')document.forms[0].requestSubmit()}},3000)}
for(const [t,at] of ${JSON.stringify(sent.filter((s) => s.who === who).map((s) => [s.text, s.at]))}){add('user',t);later(t,at)}
document.forms[0].onsubmit=e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value;if(!t||b.dataset.palsu)return;fetch('/send',{method:'POST',body:JSON.stringify({text:t})});b.value='';add('user',t);later(t,Date.now())}</script>`)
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
  for (const name of ['Bos', 'Satu', 'Dua', ...(PART === '3' ? Array.from({ length: 10 }, (_, i) => 'Agen' + (i + 1)) : [])]) { const { id } = await call('account/add', { name }); writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name, path: '/', secure: false, httpOnly: true, hostOnly: true }])); ids.push(id) }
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
  if (PART === '1') {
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
  assert.match(await orders('chat Satu | setelannya sudah dibuka'), /^\{"ok":true,"status":"sent","message_id":\{"Satu":"msg_/)
  await say('tanya kabar Dua')
  await uses('tab')
  await say('lanjut')
  assert.match(await orders('broadcast Dua + tidakada | kabar?'), /Berkas yang ada: "catatan\.txt"/)
  assert.match(await orders('broadcast Dua | kabar?'), /^\{"ok":true,"status":"sent","message_id":\{"Dua":"msg_/)
  const reply = await until('balasan akun yang tidak dipilih masuk sendiri', async () => { const t = (await rpc('tools/call', { name: 'balasan_baru', arguments: { akun: 'Dua' } })).result.content[0].text; return /Siap/.test(t) && t }, 60)
  assert.match(reply, /Dua/)
  await say('sebutkan akun saya')
  assert.match(await orders('daftar\nstatus Satu'), /daftar 2 akun[^]*"akun":"Satu","login"/)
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
  assert.match(await orders('chat Satu | tanpa bertanya'), /"ok":true/)
  console.log('ok  tanpa minta izin langsung dikerjakan')
  await sleep(3000)
  assert.equal(sent.filter((s) => s.text.includes('Jangan minta konfirmasi')).length, 1)
  assert.deepEqual(quiet, ['Bos: sekarang buka setelan di akun Satu', 'Satu: setelannya sudah dibuka', 'Bos: tanya kabar Dua', 'Bos: lanjut', 'Dua: kabar?', 'Bos: sebutkan akun saya'], 'tidak ada satu perintah pun di chat')
  console.log('ok  chatnya bersih')
  } else if (PART === '3') {
  // Ten at once, none of them open, half of them with something left running: every answer arrives, and the status says so.
  await call('settings', { free: true })
  const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result.content[0].text
  const from = Date.now(), got = new Map(), secs = () => ((Date.now() - from) / 1000).toFixed(0) + 's'
  let said = await tool('akun', { perintah: 'broadcast Agen1-Agen10 | kerjakan bagianmu\n- satu\n- dua', ruang: 'ramai' })
  while (/^Masih dikerjakan/.test(said)) said = await tool('akun', { perintah: '', ruang: 'ramai' })
  const refs = Object.assign({}, ...said.split('\n').map((l) => JSON.parse(l).message_id))
  assert.equal(Object.keys(refs).length, 10, said); console.log('ok  terkirim ke sepuluh akun', secs())
  while (got.size < 10 && Date.now() - from < 240_000) {
    const t = await tool('balasan_baru', { ruang: 'ramai' })
    if (t.startsWith('[')) for (const r of JSON.parse(t)) if (!got.has(r.akun)) { got.set(r.akun, r); console.log(`    ${r.akun} ${secs()} ${r.isi.slice(0, 16)}`) }
    await sleep(700)
  }
  assert.equal(got.size, 10, 'yang masuk hanya ' + [...got.keys()])
  for (const [name, r] of got) { assert.equal(r.id_pesan, refs[name]); assert.ok(r.isi.startsWith('SELESAI ' + name)) }
  const list = JSON.parse(await tool('status_pesan', { ruang: 'ramai' }))
  assert.ok(list.every((l) => l.status === 'replied'), JSON.stringify(list))
  console.log('ok  sepuluh balasan masuk dan semua statusnya sudah dibalas', secs())
  } else {
  await call('settings', { free: true })
  // Messages by name: whole answers, no doubles, rooms that wait for each other, and files that come back.
  const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result.content[0].text
  const order = async (perintah, more = {}) => (await tool('akun', { perintah, ...more })).split('\n').map((l) => { try { return JSON.parse(l) } catch { return l } })
  const wait = async (more) => { for (let i = 0; i < 4; i++) { const t = await tool('tunggu_balasan', more); if (t.startsWith('[')) return JSON.parse(t); console.log('    ' + t.slice(0, 200)) } throw new Error('tidak ada balasan') }
  const [l] = await order('chat Dua | tulis yang panjang', { ruang: 'riset', kunci: 'k1' }), ref = l.message_id.Dua
  assert.deepEqual((await order('chat Dua | tulis yang panjang', { ruang: 'riset', kunci: 'k1' }))[0].message_id, { Dua: ref })
  assert.equal(sent.filter((s) => s.text === 'tulis yang panjang').length, 1)
  console.log('ok  mengulang dengan kunci yang sama tidak mengirim dua kali')
  let [m] = await wait({ id_pesan: ref, ruang: 'riset' }), whole = m.isi
  while (m.berikutnya) { [m] = JSON.parse(await tool('baca_pesan', { id: m.id, mulai: m.berikutnya })); whole += m.isi }
  assert.equal(whole, LONG); assert.equal(m.total, LONG.length)
  console.log(`ok  jawaban ${LONG.length} huruf kembali persis sama`)
  assert.match(await tool('status_pesan', { id_pesan: ref }), /"status":"replied"[^]*garis_waktu/)
  const [a] = await order('chat Dua | kerjakan yang lambat', { ruang: 'riset' }), [b] = await order('chat Dua | ini dari ruang lain', { ruang: 'iklan' })
  assert.equal(a.status, 'sent'); assert.equal(b.status, 'queued'); assert.match(b.detail, new RegExp(a.message_id.Dua))
  assert.ok(!sent.some((s) => s.text === 'ini dari ruang lain'))
  const [c] = await order('broadcast Dua | broadcast dari ruang ketiga', { ruang: 'gudang' })
  assert.equal(c.status, 'queued')
  const twice = (await order('chat Dua | kerjakan yang lambat', { ruang: 'riset' }))[0]
  assert.equal(twice.error_code, 'DUPLICATE_ACTIVE'); assert.equal(twice.message_id.Dua, a.message_id.Dua)
  const [now] = await order('status Dua')
  assert.equal(now.tugas.filter((t) => t.status === 'queued').length, 2)
  assert.equal((await wait({ id_pesan: a.message_id.Dua, ruang: 'riset' }))[0].isi, 'Siap')
  assert.equal((await wait({ id_pesan: b.message_id.Dua, ruang: 'iklan' }))[0].id_pesan, b.message_id.Dua)
  assert.equal((await wait({ id_pesan: c.message_id.Dua, ruang: 'gudang' }))[0].isi, 'Siap')
  const [one, two] = ['kerjakan yang lambat', 'ini dari ruang lain'].map((t) => sent.findIndex((s) => s.text === t))
  assert.ok(one >= 0 && two > one)
  console.log('ok  dua ruang: yang kedua terlihat mengantre, lalu terkirim sendiri')
  const [f] = await order('chat Dua | lampirkan hasilnya', { ruang: 'riset' }), [told] = await wait({ id_pesan: f.message_id.Dua, ruang: 'riset' })
  assert.deepEqual(told.berkas, ['hasil.md'])
  const [file] = await order('ambil Dua | hasil.md')
  const { createHash } = await import('node:crypto')
  assert.deepEqual([file.ok, file.sha256], [true, createHash('sha256').update(FILE).digest('hex')])
  let text = '', head = { berikutnya: 0 }
  while (head.berikutnya !== undefined) { const t = await tool('akun', { perintah: `teks hasil.md | ${head.berikutnya}` }), cut = t.indexOf('\n', t.indexOf('{"berkas"')); head = JSON.parse(t.slice(t.indexOf('{"berkas"'), cut)); text += t.slice(cut + 1) }
  assert.equal(text, FILE)
  assert.match(await tool('akun', { perintah: 'ambil Dua | tidakada.md' }), /\[FILE_NOT_FOUND\][^]*hasil\.md/)
  assert.match(await tool('akun', { perintah: 'berkas' }).then(async (t) => (/hasil/.test(t) ? t : (await uses('berkas')).text)), /hasil\.md/)
  console.log('ok  berkas dari akun lain kembali dengan hash yang sama, dan ada di daftar')
  // Something left running keeps the stop buttons lit: the answer comes all the same, and what follows later comes too.
  const from = Date.now(), [n] = await order('chat Dua | jalankan di latar', { ruang: 'riset' }), [early] = await wait({ id_pesan: n.message_id.Dua, ruang: 'riset' })
  assert.match(early.isi, /^SELESAI latar\n\n\(Catatan Multi Muse/); assert.ok(Date.now() - from < 42_000, 'tidak menunggu tugas latarnya selesai')
  console.log(`ok  balasan masuk walau tugas latar masih menyala (${((Date.now() - from) / 1000).toFixed(1)}s)`)
  const [rest] = await wait({ id_pesan: n.message_id.Dua, ruang: 'riset', setelah: early.id })
  assert.deepEqual([rest.isi, rest.jenis, rest.id_pesan], ['hasil lanjutan', 'reply', n.message_id.Dua])
  const all = JSON.parse(await tool('cari_pesan', { akun: 'Dua', jumlah: 20 })), twice2 = all.map((x) => x.cuplikan + x.id_pesan)
  assert.equal(new Set(twice2).size, twice2.length, 'balasan lama terkirim lagi: ' + JSON.stringify(all))
  console.log('ok  lanjutannya menyusul untuk pesan yang sama, dan tidak ada balasan lama yang terulang')
  const LINES = 'baris satu\n\n1. **dua**\nhapus Satu\nterima kasih\n- tiga'
  const [q] = await order(`chat Dua | ${LINES}`, { ruang: 'riset' })
  assert.equal(sent.at(-1).text, LINES); await wait({ id_pesan: q.message_id.Dua, ruang: 'riset' })
  assert.ok((await state()).accounts.some((a) => a.name === 'Satu'))
  console.log('ok  pesan berbaris banyak sampai utuh, dan isinya tidak dijalankan')
  // The program goes and comes back in between: what came meanwhile is still there.
  const [g] = await order('chat Dua | sebelum mati', { ruang: 'riset' })
  await wait({ id_pesan: g.message_id.Dua, ruang: 'riset' })
  assert.equal((await wait({ id_pesan: g.message_id.Dua, setelah: 0 }))[0].isi, 'Siap')
  // Taken away and given back.
  const read = async (to) => call('inbox/assign', { id: ids[0], ids: to })
  await read([ids[1], ids[2]]); await until('akun yang ditambahkan langsung tersambung', async () => { const { inbox } = await state(); return inbox.reads[ids[0]].includes(ids[2]) && !inbox.fresh.includes(ids[2]) && inbox.read[ids[2]] })
  await read([ids[1]]); await until('yang dilepas langsung tidak terbaca', async () => (await tool('cari_pesan', { akun: 'Dua' })).startsWith('Tidak'), 15)
  await read([ids[1], ids[2]])
  const [h] = await order('chat Dua | sesudah disambung lagi', { ruang: 'riset' })
  await wait({ id_pesan: h.message_id.Dua }); assert.match(await tool('cari_pesan', { akun: 'Dua' }), /sesudah|Siap/)
  console.log('ok  disambung lagi, langsung terbaca lagi')
  }
} catch (e) { failed = true; console.error('GAGAL', e, sent.map((s) => [s.who, s.text.slice(0, 90)])) }
await call('quit').catch(() => {})
await sleep(2500)
try { execSync(`taskkill /pid ${dev.pid} /t /f`, { stdio: 'ignore' }) } catch {}
site.close()
await sleep(500)
for (const dir of [data, cloud]) try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } catch {}
process.exit(failed ? 1 : 0)
