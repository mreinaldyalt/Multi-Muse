// An assistant is connected to the inbox by itself, and hears only answers to what it asked the accounts chosen for it.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

const SITE = 7812, PORT = 7811, BOX = 7813, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sent: { who: string; text: string }[] = [], keys: string[] = [], got: { path: string; key: string; body: any }[] = []
const body = (req: any) => new Promise<string>((done) => { let b = ''; req.on('data', (d: any) => (b += d)).on('end', () => done(b)) })
let early = 2
const box = createServer(async (req, res) => { if (req.url === '/hands') { res.statusCode = 404; return void res.end() } if (early-- > 0) { res.statusCode = 404; return void res.end() } got.push({ path: req.url!, key: req.headers.authorization ?? '', body: JSON.parse(await body(req)) }); res.end('{}') }).listen(BOX, '127.0.0.1')
// Answers "ujar:" with what follows, and a wish for a connector with Muse's card and its two dialogs.
const site = createServer(async (req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '-'
  if (req.url === '/kunci') { keys.push(await body(req)); return void res.end() }
  if (req.method === 'POST') { sent.push({ who, ...JSON.parse(await body(req)) }); return void res.end() }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(`<title>Muse</title><style>#log div{white-space:pre-wrap;padding:8px}</style><main><div id=log></div><form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.innerText=t;log.append(d);return d}
const old=${JSON.stringify(sent.filter((s) => s.who === who).map((s) => s.text)).replaceAll('<', '\\u003c')}
const reply=t=>t.includes('ujar:')?t.slice(t.indexOf('ujar:')+5).trim():'Siap'
add('user','Pesan lama');add('assistant','Jawaban lama');for(const t of old){add('user',t);add('assistant',reply(t))}
const dialog=h=>{const d=document.createElement('div');d.setAttribute('role','dialog');d.style='position:fixed;inset:20px;background:#fff';d.innerHTML=h;document.body.append(d);return d}
function card(){const c=document.createElement('div');c.innerHTML='<div>Kotak Balasan</div><div>Connector</div><div role=button><span>Connect</span></div>';log.append(c);c.querySelector('[role=button]').onclick=()=>{const a=dialog('<h2>Kotak Balasan</h2><p>Custom connector</p><button>Continue</button>');a.querySelector('button').onclick=()=>{a.remove();const k=dialog('<h2>Add custom connector</h2><p>Kotak Balasan</p><input type=password placeholder="API key"><button>Add</button>');k.querySelector('button').onclick=()=>{fetch('/kunci',{method:'POST',body:k.querySelector('input').value});k.remove()}}}}
document.forms[0].onsubmit=e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value;if(!t)return;fetch('/send',{method:'POST',body:JSON.stringify({text:t})});b.value='';requestAnimationFrame(()=>add('user',t));setTimeout(()=>requestAnimationFrame(()=>{add('assistant',reply(t));if(t.includes('konektor kustom'))card()}),900)}</script>`)
}).listen(SITE, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-sambung-'))
mkdirSync(join(data, 'import'), { recursive: true })
const start = () => spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const program = start()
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
    const found = await Promise.resolve().then(look).catch(() => null)
    if (found) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`); return found }
    if (Date.now() - from > limit * 1000) throw new Error('Tidak tercapai: ' + what + ' ' + JSON.stringify([sent.map((s) => [s.who, s.text.slice(0, 50)]), got, await state().then((s) => s.log.slice(-6)).catch(() => 0)]))
    await sleep(100)
  }
}
const chrome = new Chrome(join(data, 'chrome'));
(chrome as any).hideWindows = async () => {}
const CROWD = Array.from({ length: 9 }, (_, i) => `Ramai${i + 1}`)
let failed = false
try {
  await until('program menyala', () => fetch(HOME + '/api/ping').then(() => true))
  // Nothing is approved by itself, and answers are read all the same.
  await call('settings', { quotaEvery: 0, resume: false })
  const ids: string[] = []
  for (const name of ['Bos', 'Satu', 'Dua', ...CROWD]) {
    const { id } = await call('account/add', { name })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name, path: '/', secure: false, httpOnly: true, hostOnly: true }]))
    ids.push(id)
  }
  // New accounts begin as the user chose, and the ones there are stay as they were.
  await call('settings', { approveNew: true })
  const { id: fresh } = await call('account/add', { name: 'Baru' }), seen = (await state()).accounts
  assert.deepEqual([seen.find((a: any) => a.id === fresh).autoApprove, seen.find((a: any) => a.id === ids[1]).autoApprove], [true, false])
  await call('account/remove', { id: fresh }); await call('settings', { approveNew: false })
  console.log('ok  akun baru langsung auto approve kalau dipilih')
  await call('assistant/save', { id: ids[0] })
  await assert.rejects(call('inbox/assign', { id: ids[0], ids: [ids[1]] }), /Sambungkan Cloudflare/)
  console.log('ok  tanpa Cloudflare tidak ada yang disambungkan')
  // As after the button; that part needs a real Cloudflare.
  await call('quit')
  await new Promise((r) => program.once('exit', r))
  writeFileSync(join(data, 'kotak.json'), JSON.stringify({ url: `http://127.0.0.1:${BOX}`, push: 'isi', reads: {}, keys: {}, seen: {}, asked: {} }))
  const again = start()
  await until('menyala lagi', () => fetch(HOME + '/api/ping').then(() => true))
  await call('account/approve-all', { on: false })
  await call('assistant/open', { id: ids[0] })
  await until('Chrome tersambung', () => chrome.running || chrome.join())
  const tab = (await until('chat asisten', () => [...chrome.targets.values()].find((t) => t.url.startsWith(`http://127.0.0.1:${SITE}`)))).targetId
  await until('aturan', () => sent.some((s) => s.who === 'Bos' && s.text.includes('MM> chat')))
  await sleep(5000)
  assert.ok(!sent.some((s) => s.text.includes('konektor kustom')), 'asisten tanpa akun pilihan tidak diberi tahu apa pun')
  await assert.rejects(call('inbox/assign', { id: ids[0], ids: [ids[0]] }), /tidak diatur/)
  await call('inbox/assign', { id: ids[0], ids: [ids[1]] })
  const key = await until('kunci diisi di dialog Muse', () => keys[0], 60)
  await until('tercatat tersambung', async () => (await state()).inbox.linked.includes(ids[0]))
  const readers = got.find((g) => g.path === '/readers')!
  assert.equal(readers.key, 'Bearer isi')
  assert.deepEqual(readers.body.readers, [{ id: ids[0], hash: createHash('sha256').update(key).digest('hex') }])
  assert.ok(!sent.some((s) => s.text.includes(key)), 'kunci tidak pernah ditulis di chat')
  assert.ok(!readFileSync(join(data, 'kotak.json'), 'utf8').includes(key), 'kunci terkunci di disk')
  assert.ok(!JSON.stringify(await state()).includes(key), 'kunci tidak ditampilkan')
  console.log('ok  kunci hanya di tempatnya')

  const say = (text: string) => chrome.page(tab, 'Runtime.evaluate', { expression: `document.querySelector('textarea').value=${JSON.stringify(text)};document.forms[0].requestSubmit()` })
  const inbox = () => got.filter((g) => g.path === '/in').map((g) => g.body)
  // The first look at an account only learns what is there.
  await until('akun diikuti', async () => { const s = await state(); return s.inbox.fresh.length === 0 && s.inbox.reads[ids[0]] }, 60)
  assert.equal(inbox().length, 0, 'yang lama tidak dikirim')
  await call('broadcast/start', { ids: [ids[1]], text: 'dari pengguna ujar: bukan untuk asisten' })
  await until('pesan pengguna terkirim', () => sent.some((s) => s.who === 'Satu' && s.text.includes('dari pengguna')), 60)
  await until('balasannya tersimpan', () => inbox()[0], 40)
  assert.deepEqual(inbox().map((b) => [b.text, b.to, b.mine]), [['bukan untuk asisten', [ids[0]], []]], 'balasan untuk pengguna tersimpan, tanpa membangunkan asisten')
  got.splice(0, got.length, ...got.filter((g) => g.path !== '/in'))
  console.log('ok  yang bukan urusan asisten hanya disimpan')
  await say('ujar: MM> chat Satu | tolong ujar: ini balasannya')
  const answer = (await until('balasan untuk asisten masuk kotak', () => inbox()[0], 60))
  assert.equal(answer.text, 'ini balasannya'); assert.equal(answer.account, 'Satu'); assert.deepEqual(answer.mine, [ids[0]])
  // Three in a row, as in a real talk, and the user's next words right on their heels.
  await say('ujar: MM> chat Satu | ujar: kabar baik\nMM> chat Satu | ujar: saya Muse\nMM> chat Satu | ujar: suka kopi')
  await until('ketiga balasan beruntun masuk', () => inbox().length === 4, 70)
  assert.deepEqual(inbox().slice(1).map((b) => b.text), ['kabar baik', 'saya Muse', 'suka kopi'])
  // Minimised, Chrome stops drawing it; what is asked then has to be carried out all the same.
  const { windowId } = await chrome.send('Browser.getWindowForTarget', { targetId: tab })
  await chrome.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } })
  await sleep(2500)
  await say('ujar: MM> chat Satu | ujar: saat diperkecil')
  await until('perintah saat jendela diperkecil', () => inbox().some((b) => b.text === 'saat diperkecil'), 60)
  assert.equal((await chrome.send('Browser.getWindowForTarget', { targetId: tab })).bounds.windowState, 'minimized', 'jendelanya tidak dimunculkan')
  await say('ujar: MM> chat Dua | tolong ujar: akun lain')
  await until('pesan ke akun yang tidak dipilih', () => sent.some((s) => s.who === 'Dua'), 60)
  const other = await until('balasannya masuk walau akunnya tidak dipilih', () => inbox().find((b) => b.text === 'akun lain'), 60)
  assert.deepEqual([other.account, other.to, other.mine], ['Dua', [ids[0]], [ids[0]]])
  assert.equal(inbox().length, 6)
  assert.ok(!sent.some((s) => s.who === 'Bos' && s.text.includes('ini balasannya') && s.text.startsWith('Dari Multi Muse')), 'tidak ada pesan ke chat asisten')
  console.log('ok  tidak ada pesan balasan di chat asisten')
  // More accounts than are ever loaded at once: all are asked, all answers come, and what comes without being asked for too.
  await call('settings', { pace: 'fast' })
  await call('inbox/assign', { id: ids[0], ids: ids.slice(1) })
  await until('9 akun baru ditengok pertama kali', async () => (await state()).inbox.fresh.length === 0, 150)
  let most = 0
  const count = setInterval(() => void state().then((s) => { most = Math.max(most, s.accounts.filter((a: any) => a.hidden).length) }).catch(() => {}), 700)
  await say('ujar: MM> broadcast ' + CROWD.join(', ') + ' | ujar: hadir semua')
  const present = () => inbox().filter((b) => b.text === 'hadir semua')
  await until('balasan dari 9 akun masuk bergiliran', () => present().length >= CROWD.length, 200)
  assert.deepEqual(present().map((b) => b.account).sort(), [...CROWD].sort(), 'tiap akun sekali')
  assert.ok(present().every((b) => b.mine[0] === ids[0]))
  sent.push({ who: 'Ramai7', text: 'ujar: dari ponsel' })
  const phone = await until('balasan yang tidak diminta asisten', () => inbox().find((b) => b.text === 'dari ponsel'), 200)
  assert.equal(phone.account, 'Ramai7'); assert.deepEqual(phone.mine, [])
  await sleep(15_000)
  assert.equal(inbox().length, 6 + CROWD.length + 1, 'tidak ada yang dobel atau balasan lama')
  clearInterval(count)
  assert.ok(most <= 4, `paling banyak ${most} halaman sekaligus`)
  console.log(`ok  paling banyak ${most} halaman sekaligus untuk ${CROWD.length + 2} akun`)
  await call('quit').catch(() => {})
  await Promise.race([new Promise((r) => again.once('exit', r)), sleep(10_000)])
} catch (e) { failed = true; console.error(e) }
await call('quit').catch(() => {})
await sleep(2500)
site.close(); box.close()
try { rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } catch {}
process.exit(failed ? 1 : 0)
