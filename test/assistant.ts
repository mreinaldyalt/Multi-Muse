// The assistant: its small window with a stand-in Muse, and orders carried out for several accounts at once.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

// Two halves that do not need each other: "1" for one assistant, "2" for groups and several assistants.
const PART = process.argv[2] === '2' ? 2 : 1, SITE = 7780 + PART * 2, PORT = SITE - 1, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sent: { who: string; text: string; file: string }[] = []
// Keeps the conversation like Muse does, and answers with whatever follows "ujar:".
const site = createServer((req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '-'
  if (req.method === 'POST') {
    let b = ''
    req.on('data', (d) => (b += d)).on('end', () => { sent.push({ who, ...JSON.parse(b) }); res.end() })
    return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  const old = sent.filter((s) => s.who === who).map((s) => s.text)
  res.end(`<title>Muse</title><style>#log div{white-space:pre-wrap;padding:8px}</style><main><div id=log></div><form><input type=file id=f hidden><span id=chip></span><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.innerText=t;log.append(d);return d}
const reply=t=>t.includes('ujar:')?t.split('ujar:')[1].trim().replaceAll(';;','\\n'):'Siap'
add('user','Pesan lama');add('assistant','MM> chat Satu | dari masa lalu');for(const t of ${JSON.stringify(old).replaceAll('<', '\\u003c')}){add('user',t);add('assistant',reply(t))}
f.onchange=()=>{chip.textContent=f.files[0].name};document.forms[0].onsubmit=e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value;if(!t)return;fetch('/send',{method:'POST',body:JSON.stringify({text:t,file:chip.textContent})});chip.textContent='';add('user',t);b.value='';setTimeout(()=>{const d=add('assistant','');const r=reply(t);let n=0;const i=setInterval(()=>{d.innerText=r.slice(0,n+=12);if(n>=r.length)clearInterval(i)},60)},900)}</script>`)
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
  for (const name of ['Bos', 'Satu', 'Uji1', 'Uji2', 'Uji3', 'Uji4', 'Uji5']) {
    const { id } = await call('account/add', { name })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name, path: '/', secure: false, httpOnly: true, hostOnly: true }]))
    ids.push(id)
  }
  await call('team/save', { name: 'Kerja', ids: [ids[2], ids[3]] })
  await call('team/save', { name: 'Riset', ids: [ids[4], ids[5]] })
  await call('file/add', { name: 'promo.png', type: 'image/png', data: Buffer.from('gambar').toString('base64') })
  await call('assistant/save', { id: ids[0] })
  await call('assistant/open', { id: ids[0] })
  await until('Chrome tersambung', () => chrome.running || chrome.join())
  const mini = () => [...chrome.targets.values()].find((t) => t.url.startsWith(`http://127.0.0.1:${SITE}`) )!
  const first = (await until('jendela kecil terbuka', mini)).targetId as string
  const { bounds } = await chrome.send('Browser.getWindowForTarget', { targetId: first })
  assert.ok(bounds.width < 500 && bounds.windowState === 'normal', JSON.stringify(bounds))
  await until('aturan dikirim sekali', () => sent.some((s) => s.who === 'Bos' && s.text.includes('MM> chat')))
  const say = (text: string) => chrome.page(first, 'Runtime.evaluate', { expression: `document.querySelector('textarea').value=${JSON.stringify(text)};document.forms[0].requestSubmit()` })
  const look = async (e: string) => (await chrome.page(first, 'Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result?.value
  await sleep(9000)
  assert.equal(sent.filter((s) => s.who !== 'Bos').length, 0, 'perintah lama tidak dijalankan')

  const names = async () => {
    const r = await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } }), reader = r.body!.getReader()
    let text = ''
    while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value)
    await reader.cancel()
    return JSON.parse(text.slice(6)).accounts.map((a: any) => a.name) as string[]
  }
  if (PART === 1) {
  await say('ujar: Oke.;;MM> chat Uji1-Uji5 | Halo semua, apa kabar hari ini?')
  await until('satu perintah sampai ke lima akun', () => new Set(sent.filter((s) => s.text === 'Halo semua, apa kabar hari ini?').map((s) => s.who)).size === 5, 60)
  await say('ujar: MM> chat Uji1 | khusus satu;;MM> chat Uji2 | khusus dua')
  await until('pesan berbeda untuk tiap akun', () => sent.some((s) => s.who === 'Uji1' && s.text === 'khusus satu') && sent.some((s) => s.who === 'Uji2' && s.text === 'khusus dua'))
  await say('ujar: MM> lihat Uji1, Uji2')
  const seen = await until('isi chat dibaca untuk asisten', () => sent.find((s) => s.who === 'Bos' && s.text.startsWith('Dari Multi Muse, isi chat:')))
  assert.ok(seen.text.includes('khusus satu') && seen.text.includes('khusus dua'))
  await say('ujar: MM> approve Uji3 | nyala;;MM> tambah Baru')
  await until('pengaturan dan akun baru', async () => {
    const r = await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } }), reader = r.body!.getReader()
    let text = ''
    while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value)
    await reader.cancel()
    const s = JSON.parse(text.slice(6))
    return s.accounts.some((a: any) => a.name === 'Baru') && s.accounts.find((a: any) => a.name === 'Uji3').autoApprove
  })

    // What the user is writing is waited for, never touched.
    await say('ujar: Oke.;;MM> browser http://contoh.test/halaman;;MM> gambar')
    await until('halaman dibuka di Browser', async () => (await state()).web.tabs.length === 1)
    await look(`document.querySelector('textarea').value='tulisan saya'`)
    await sleep(6000)
    assert.equal(sent.some((s) => s.text.includes('hasil browser')), false)
    assert.equal(await look(`document.querySelector('textarea').value`), 'tulisan saya')
    await look(`document.querySelector('textarea').value=''`)
    const read = await until('isi halaman sampai ke asisten, dengan gambarnya', () => sent.find((s) => s.who === 'Bos' && s.text.startsWith('Dari Multi Muse, hasil browser')))
    assert.match(read.text, /contoh\.test\/halaman/)
    assert.match(read.file, /halaman-browser/)
    await call('web/go', { to: `http://127.0.0.1:${SITE}/` })
    await sleep(2500)
    await say('ujar: Oke.;;MM> browser')
    await until('halaman di komputer sendiri tidak dibagikan', () => sent.some((s) => s.who === 'Bos' && s.text.includes('tidak bisa dipakai asisten')))
  } else {
  await say('ujar: MM> bantuan')
  await until('bantuan hanya saat diminta', () => sent.some((s) => s.who === 'Bos' && s.text.startsWith('Dari Multi Muse, bantuan')))
  assert.ok(!sent[0].text.includes('Uji1') && sent[0].text.length < 1100, 'pesan awal pendek, tanpa nama akun')
  await say('ujar: Kucek dulu.;;MM> daftar')
  const list = await until('daftar akun per kelompok', () => sent.find((s) => s.who === 'Bos' && s.text.startsWith('Dari Multi Muse, daftar')))
  await until('pesan dari program hanya sebaris kecil', async () => await look(`[...document.querySelectorAll('[data-message-author-role=user]')].filter(d=>/^Dari Multi Muse|^Kamu bisa/.test(d.textContent)).every(d=>d.offsetHeight<=24)`), 6)
  assert.equal(await look(`[...document.querySelectorAll('[data-message-author-role=user]')].filter(d=>!/^Dari Multi Muse|^Kamu bisa/.test(d.textContent)).some(d=>d.hasAttribute('data-mm-quiet'))`), false, 'pesan pengguna tetap utuh')
  await until('kotak pesan kembali seperti semula', async () => await look(`!document.documentElement.hasAttribute('data-mm-busy')&&!document.querySelector('textarea').value`), 1)
  assert.match(list.text, /Kelompok Kerja: Uji1, Uji2\nKelompok Riset: Uji3, Uji4\nTanpa kelompok: Satu, Uji5/)
  await say('ujar: MM> broadcast grup kerja + promo | Ini promonya;;MM> broadcast Riset | Cari data')
  await until('broadcast per kelompok dengan gambar', () => ['Uji1', 'Uji2'].every((w) => sent.some((s) => s.who === w && s.text === 'Ini promonya' && s.file === 'promo.png')) && ['Uji3', 'Uji4'].every((w) => sent.some((s) => s.who === w && s.text === 'Cari data' && !s.file)), 60)
  await sleep(7000)
  await say('ujar: MM> kelompok Uji1 | Riset')
  await sleep(2500)
  await say('ujar: MM> broadcast Kerja, Riset | untuk dua kelompok')
  await until('akun di dua kelompok dikirimi sekali', () => ['Uji1', 'Uji2', 'Uji3', 'Uji4'].every((w) => sent.filter((s) => s.who === w && s.text === 'untuk dua kelompok').length === 1), 60)
  await sleep(7000)
  await say('ujar: MM> kelompok Uji1 | lepas Riset;;MM> chat Hantu | halo;;MM> ngawur')
  const wrong = await until('yang gagal dikabarkan sekali', () => sent.find((s) => s.who === 'Bos' && s.text.startsWith('Dari Multi Muse, gagal:')))
  assert.ok(wrong.text.includes('Hantu') && wrong.text.includes('ngawur'))

  // A second assistant, kept to one group.
  await call('assistant/save', { id: ids[1], job: 'Kerja', team: 'Kerja' })
  await call('assistant/open', { id: ids[1] })
  const second = (await until('asisten kedua terbuka bersamaan', () => [...chrome.targets.values()].find((t) => t.url.startsWith(`http://127.0.0.1:${SITE}`) && t.targetId !== first && t.browserContextId !== chrome.targets.get(first)!.browserContextId && sent.some((s) => s.who === 'Satu' && s.text.includes('kelompok Kerja')) ))).targetId as string
  await sleep(9000)
  const tell = (text: string) => chrome.page(second, 'Runtime.evaluate', { expression: `document.querySelector('textarea').value=${JSON.stringify(text)};document.forms[0].requestSubmit()` })
  await tell('ujar: MM> chat semua | khusus kerja')
  await until('asisten kedua hanya menyuruh kelompoknya', () => ['Uji1', 'Uji2'].every((w) => sent.some((s) => s.who === w && s.text === 'khusus kerja')), 60)
  await tell('ujar: MM> hapus Uji3')
  await until('akun di luar kelompoknya ditolak', () => sent.some((s) => s.who === 'Satu' && s.text.includes('Uji3 tidak termasuk')))
  assert.equal(sent.filter((s) => s.text === 'khusus kerja').length, 2)
  await call('assistant/remove', { id: ids[1] })
  await until('jendelanya tertutup saat dilepas', () => !chrome.targets.has(second))

  }
  if (PART === 1) {
  await say('ujar: MM> hapus Uji5')
  await until('akun dihapus', async () => !(await names()).includes('Uji5'))
  await say('ujar: MM> pulihkan Uji5')
  await until('akun dipulihkan', async () => (await names()).includes('Uji5'))
  await say('ujar: MM> chat Uji5 | masih login')
  await until('yang dipulihkan masih login', () => sent.some((s) => s.who === 'Uji5' && s.text === 'masih login'))

  await sleep(1500)
  const count = sent.length
  await chrome.closePage(first)
  await sleep(1500)
  await call('assistant/open', { id: ids[0] })
  await until('dibuka lagi', mini)
  await sleep(9000)
  assert.equal(sent.length, count, 'membuka lagi tidak mengirim apa pun')
  assert.equal(new Set(sent.map((s) => s.who + s.text)).size, sent.length, 'tidak ada pesan ganda')
  console.log('ok  dibuka ulang tanpa mengulang perintah')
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
