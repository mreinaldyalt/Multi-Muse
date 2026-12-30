// An assistant that uses web pages by itself: signs in, scrolls, follows links and uses another account's Muse, all out of sight.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

// Parts that do not need each other: "1" for forms and scrolling, "2" for new windows, pictures and Muse itself, "3" for tabs, "4" for messages lost on a bad line, "5" for files.
const PART = Number(process.argv[2]) || 1, SITE = 7794 + PART * 2, PORT = SITE - 1, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sent: { who: string; text: string; file: string }[] = []
// Keeps the conversation like Muse does, and answers with whatever follows "ujar:".
const asked: string[] = []
/** What got lost on its first way, once each. */
const gone = new Set<string>()
const site = createServer((req, res) => {
  if (req.headers.host?.startsWith('contoh.test')) {
    const url = new URL(req.url!, 'http://contoh.test')
    res.setHeader('content-type', 'text/html; charset=utf-8')
    if (url.pathname === '/lambat') return void setTimeout(() => res.end('<h1>Akhirnya sampai</h1>'), 5000)
    if (url.pathname === '/masuk') { asked.push(url.search); res.setHeader('set-cookie', 'masuk=ya; Path=/; Max-Age=999999') }
    const pages: Record<string, string> = {
      '/': `<form action=/masuk><label>Email <input name=email></label><input type=password name=sandi placeholder="Kata sandi"><select name=kota><option>Medan<option>Bandung</select><button>Masuk</button></form>`,
      '/masuk': `<h1>Beranda ${url.searchParams.get('email')}</h1><a href=/baru target=_blank>Artikel baru</a><a href=/lambat>Lambat</a><button onclick="window.open('/jendela','j','width=300,height=300')">Jendela</button><button onclick="document.title='TERHAPUS'">Hapus akun</button><button onclick="document.title=confirm('Yakin?')">Tanya</button><div id=feed></div><script>let n=0;const add=()=>{for(let i=0;i<20;i++){const p=document.createElement('p');p.style.height='80px';p.textContent='Kiriman '+ ++n;feed.append(p)}};add();onscroll=()=>{if(scrollY+innerHeight>document.body.scrollHeight-300)add()}</script>`,
      '/baru': `<h1>Isi artikel</h1><a href=http://127.0.0.1:${SITE}/>Rahasia</a>`, '/jendela': '<h1>Isi jendela</h1>',
      '/unggah': `<input type=file id=a hidden multiple><button onclick="a.click()">Pilih foto</button><label>Dokumen <input type=file id=b></label><p id=k></p><script>for(const f of [a,b])f.onchange=async()=>{k.innerText=f.id+' '+(await Promise.all([...f.files].map(async x=>x.name+'='+await x.text()))).join(' & ')}</script>`, '/saya': '<title>Halaman saya</title><h1>Milik pengguna</h1>',
    }
    return void res.end(pages[url.pathname] ?? '')
  }
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '-'
  if (req.method === 'POST') {
    let b = ''
    req.on('data', (d) => (b += d)).on('end', () => { const got = JSON.parse(b); if (got.text.includes('hilang') && !gone.has(who + got.text)) { gone.add(who + got.text); return void res.writeHead(500).end() } sent.push({ who, ...got }); res.end() })
    return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  const old = sent.filter((s) => s.who === who).map((s) => s.text)
  res.end(`<title>Muse</title><style>#log div{white-space:pre-wrap;padding:8px}</style><button onclick="document.title='Menu terbuka';this.textContent='Setelan terbuka';isi.showModal()">Setelan</button><dialog id=isi><button>Bahasa</button></dialog><main><div id=log></div><form><input type=file id=f hidden><span id=chip></span><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.innerText=t;log.append(d);return d}
const reply=t=>t.includes('ujar:')?t.split('ujar:')[1].trim().replaceAll(';;','\\n'):'Siap'
add('user','Pesan lama');add('assistant','MM> chat Satu | dari masa lalu');for(const t of ${JSON.stringify(old).replaceAll('<', '\\u003c')}){add('user',t);add('assistant',reply(t))}
f.onchange=()=>{chip.textContent=f.files[0].name};document.forms[0].onsubmit=e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value;if(!t)return;let bad=false;fetch('/send',{method:'POST',body:JSON.stringify({text:t,file:chip.textContent})}).then(r=>{bad=!r.ok});chip.textContent='';const mine=add('user',t);b.value='';setTimeout(()=>{if(bad){const e=document.createElement('span');e.setAttribute('role','alert');e.textContent='Delivery not confirmed';mine.append(e);return}const d=add('assistant','');const r=reply(t);let n=0;const i=setInterval(()=>{d.innerText=r.slice(0,n+=12);if(n>=r.length)clearInterval(i)},60)},900)}</script>`)
}).listen(SITE, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-asisten-'))
mkdirSync(join(data, 'import'), { recursive: true })
const program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_FLAGS: `--host-resolver-rules=MAP contoh.test:80 127.0.0.1:${SITE}`, MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const call = async (action: string, body: object = {}) => {
  const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) })
  const answer = await r.json() as any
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
    if (Date.now() - from > limit * 1000) throw new Error('Tidak tercapai: ' + what + ' ' + JSON.stringify(sent.map((s) => [s.who, s.text.slice(0, 60)])))
    await sleep(100)
  }
}
const chrome = new Chrome(join(data, 'chrome'));
(chrome as any).hideWindows = async () => {}
let failed = false
try {
  await until('program menyala', () => fetch(HOME + '/api/ping').then(() => true))
  await call('settings', { quotaEvery: 0 })
  const ids: string[] = []
  for (const name of ['Bos', 'Satu']) {
    const { id } = await call('account/add', { name })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name, path: '/', secure: false, httpOnly: true, hostOnly: true }]))
    ids.push(id)
  }
  for (const [name, text] of [['catatan kerja.txt', 'isi catatan'], ['foto.png', 'isi foto']]) await call('file/add', { name, type: '', data: Buffer.from(text).toString('base64') })
  await call('web/go', { to: 'http://contoh.test/saya' })
  await call('assistant/save', { id: ids[0] })
  await call('assistant/open', { id: ids[0] })
  await until('Chrome tersambung', () => chrome.running || chrome.join())
  const first = (await until('jendela kecil terbuka', () => [...chrome.targets.values()].find((t) => t.url.startsWith(`http://127.0.0.1:${SITE}`)))).targetId as string
  await until('aturan dikirim', () => sent.some((s) => s.who === 'Bos' && s.text.includes('MM> layar')))
  await sleep(9000)
  const active = (await state()).web.active
  const say = (text: string) => chrome.page(first, 'Runtime.evaluate', { expression: `document.querySelector('textarea').value=${JSON.stringify(text)};document.forms[0].requestSubmit()` })
  let looks = 0
  const results = () => sent.filter((s) => s.who === 'Bos' && s.text.startsWith('Dari Multi Muse, hasil browser'))
  const does = async (what: string, orders: string) => { await sleep(1500); await say(`${what} ujar: Oke.;;${orders}`); const n = looks++; const got = await until(what, () => results()[n], 30); return got.text as string }
  const no = (text: string, name: string) => { const m = new RegExp(`\\[(\\d+)\\] [a-z ]+ "${name}"`).exec(text); assert.ok(m, `${name} tidak ada di: ${text}`); return m[1] }
  const kept = async () => { const { web } = await state(); assert.equal(web.active, active, 'tab pengguna berpindah'); return web }

  let p = ''
  if (PART === 1) {
  p = await does('buka contoh.test', 'MM> browser http://contoh.test/')
  assert.equal((await kept()).tabs.length, 2)
  p = await does('login', `MM> ketik ${no(p, 'Email')} | a@b.id;;MM> ketik ${no(p, 'Kata sandi')} | rahasia|1;;MM> ketik ${no(p, 'kota')} | bandung;;MM> klik ${no(p, 'Masuk')}`)
  assert.equal(new URLSearchParams(asked[0]).toString(), 'email=a%40b.id&sandi=rahasia%7C1&kota=Bandung')
  assert.match(p, /Beranda a@b\.id/)
  assert.ok(!p.includes('Kiriman 19'))
  const menu = p
  p = await does('gulir', 'MM> gulir bawah 3')
  assert.ok(/Kiriman (2\d|3\d)/.test(p) && /layar di atas/.test(p), p)
  await does('dialog', `MM> gulir atas 5;;MM> klik ${no(menu, 'Tanya')}`)
  assert.match(results().at(-1)!.text, /Yakin\?" dijawab batal/)
  p = await does('situs lambat ditunggu', `MM> klik ${no(menu, 'Lambat')}`)
  assert.match(p, /Akhirnya sampai/)
  } else if (PART === 2) {
  const menu = await does('buka halaman', 'MM> browser http://contoh.test/masuk?email=x')
  p = await does('jendela baru tetap jadi tab di belakang', `MM> klik ${no(menu, 'Jendela')}`)
  assert.match(p, /Isi jendela/)
  assert.equal((await kept()).tabs.length, 3)
  p = await does('gambar', 'MM> browser http://contoh.test/masuk?email=x;;MM> gambar')
  assert.match(results().at(-1)!.file, /halaman-browser/)
  p = await does('tautan tab baru', `MM> klik ${no(p, 'Artikel baru')}`)
  assert.match(p, /Isi artikel/)
  p = await does('halaman di komputer sendiri ditolak', `MM> klik ${no(p, 'Rahasia')}`)
  assert.match(p, /tidak bisa dipakai asisten/)
  p = await does('layar akun lain', 'MM> layar Satu')
  await does('unggah ke Muse akun lain', 'MM> unggah | catatan')
  assert.match(results().at(-1)!.text, /catatan kerja\.txt/)
  assert.ok(/catatan kerja\.txt sudah dipilihkan/.test(results().at(-1)!.text), results().at(-1)!.text)
  p = await does('menu Muse', `MM> klik ${no(p, 'Setelan')}`)
  assert.ok(/"Bahasa"/.test(p) && !p.includes('Pesan lama'), 'hanya yang tampil di atas')
  assert.equal(sent.filter((s) => s.who === 'Satu').length, 0)
  p = await does('nomor yang salah dikabarkan', 'MM> klik 9999')
  assert.match(p, /Nomor 9999 sudah tidak ada/)
  p = await does('browser tanpa alamat tetap di akunnya', 'MM> browser')
  assert.match(p, /\[Muse akun Satu\]/); assert.doesNotMatch(p, /Milik pengguna/)
  p = await does('halaman pengguna', 'MM> tab 1')
  assert.match(p, /Milik pengguna/)
  await kept()
  } else if (PART === 5) {
  // Files: no window to pick them in, whichever way the page asks for them.
  p = await does('halaman unggah', 'MM> browser http://contoh.test/unggah')
  const photo = no(p, 'Pilih foto'), paper = no(p, 'Dokumen')
  p = await does('klik tombol unggah', `MM> klik ${photo}`)
  assert.ok(/Halaman meminta berkas/.test(p) && /"catatan kerja\.txt"/.test(p), p)
  p = await does('dua berkas sekaligus', 'MM> unggah | catatan, foto.png')
  assert.match(p, /a catatan kerja\.txt=isi catatan & foto\.png=isi foto/)
  p = await does('langsung ke kolom berkas', `MM> unggah ${paper} | foto`)
  assert.match(p, /b foto\.png=isi foto/)
  p = await does('berkas yang tidak ada', `MM> unggah ${paper} | rahasia.txt`)
  assert.match(p, /"rahasia\.txt" belum ada/)
  p = await does('daftar berkas', 'MM> berkas')
  assert.match(p, /Berkas yang ada: "foto\.png" \(\d+ B\), "catatan kerja\.txt" \(\d+ B\)/)
  await kept()
  } else if (PART === 4) {
  // The user's own words, then an order that goes to another account, then one that is open in the panel.
  await say('hilang di jalan ujar: Oke.;;MM> chat Satu | juga hilang')
  await until('pesan pengguna yang hilang dikirim ulang', () => sent.some((s) => s.who === 'Bos' && s.text.startsWith('hilang di jalan')), 60)
  await until('perintahnya dijalankan, dan pesan yang hilang di akun lain juga diulang', () => sent.some((s) => s.who === 'Satu' && s.text === 'juga hilang'), 60)
  await sleep(6000)
  assert.equal(gone.size, 2)
  assert.equal(new Set(sent.map((s) => s.who + s.text)).size, sent.length, 'tidak ada yang terkirim dua kali')
  } else {
  await does('buka dua tab', 'MM> browser http://contoh.test/baru;;MM> tab baru http://contoh.test/jendela')
  assert.match(results().at(-1)!.text, /Isi jendela/)
  assert.equal((await kept()).tabs.length, 3)
  p = await does('daftar tab', 'MM> tab')
  assert.match(p, /1\. ".*milik pengguna.*2\. .*3\. .*sedang kamu pakai/)
  p = await does('pindah tab', 'MM> tab 2')
  assert.match(p, /Isi artikel/)
  p = await does('tutup tab', 'MM> tab tutup 2')
  assert.match(p, /Isi jendela/)
  assert.equal((await kept()).tabs.length, 2)
  }
} catch (e) {
  failed = true
  console.error('GAGAL', e)
} finally {
  await call('quit').catch(() => {})
  await sleep(2500)
  program.kill()
  site.close()
  for (let i = 0; i < 10; i++) try { rmSync(data, { recursive: true, force: true }); break } catch { await sleep(500) }
  process.exit(failed ? 1 : 0)
}
