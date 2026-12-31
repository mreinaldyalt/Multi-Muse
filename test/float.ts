// The small window of an assistant among other programs: never stuck on top, and never stuck at all. On a desktop of its own
// (see desktop.cs): `node test/float.ts`.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Chrome } from '../server/chrome.ts'

const SITE = 7832, PORT = 7831, HOME = `http://localhost:${PORT}`, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const site = createServer((req, res) => {
  if (req.url === '/berkas') { res.writeHead(200, { 'content-type': 'text/markdown', 'content-disposition': 'attachment; filename="catatan uji.md"' }); return void res.end('# isi') }
  if (req.method === 'POST') return void req.resume().on('end', () => res.end())
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(`<title>Muse Uji</title><main><div id=log><div data-message-author-role=user>Lama</div><div data-message-author-role=assistant>Baik</div></div><form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.innerText=t;log.append(d)}
document.forms[0].onsubmit=e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value;if(!t)return;fetch('/send',{method:'POST',body:t});b.value='';add('user',t);setTimeout(()=>add('assistant','Siap'),500)}</script>`)
}).listen(SITE, '127.0.0.1')
const data = mkdtempSync(join(tmpdir(), 'mm-apung-')), folder = join(data, 'unduhan tujuan')
mkdirSync(join(data, 'import')); mkdirSync(folder)
execFileSync(join(process.env.WINDIR!, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', '/target:exe', `/out:${join(data, 'jendela.exe')}`, join(import.meta.dirname, 'windows.cs')], { windowsHide: true })
const program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_DOWNLOADS: folder, MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const call = async (action: string, body: object = {}) => { const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) }), a = await r.json() as any; if (!r.ok) throw new Error(`${action}: ${a.error}`); return a }
const state = async () => { const r = await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } }), d = r.body!.getReader(); let t = ''; while (!t.includes('\n\n')) t += new TextDecoder().decode((await d.read()).value); await d.cancel(); return JSON.parse(t.slice(6)) as any }
const until = async (what: string, look: () => any, limit = 30) => { for (const from = Date.now(); ;) { const got = await Promise.resolve().then(look).catch(() => null); if (got) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`); return got } if (Date.now() - from > limit * 1000) throw new Error('Tidak tercapai: ' + what); await sleep(150) } }
type W = { h: number; title: string; top: boolean; tool: boolean; min: boolean; front: boolean; answers: boolean }
const chrome = new Chrome(join(data, 'chrome')); (chrome as any).hideWindows = async () => {}
let failed = false, other: import("node:child_process").ChildProcess | undefined
try {
  await until('program menyala', () => fetch(HOME + '/api/ping').then(() => true))
  await call('settings', { quotaEvery: 0 })
  const { id } = await call('account/add', { name: 'Bos' }) as { id: string }
  writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: 'Bos', path: '/', secure: false, httpOnly: true, hostOnly: true }]))
  await call('assistant/save', { id })
  await until('panel terbuka', () => chrome.running || chrome.join())
  await call('assistant/open', { id })
  const tab = (await until('chat asisten terbuka', () => [...chrome.targets.values()].find((t) => t.url.startsWith(`http://127.0.0.1:${SITE}`))!)).targetId
  const its = other = spawn(join(data, 'jendela.exe'), [], { stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: its.stdout })[Symbol.asyncIterator]()
  const order = (o: string) => its.stdin.write(o + '\n'), list = async (): Promise<W[]> => { order('list'); return JSON.parse((await lines.next()).value as string) }
  const find = async (title: string) => (await list()).find((w) => w.title.startsWith(title))
  await until('program lain tampil', () => find('Program Lain'))
  await sleep(6000)
  const chat = (await find('Muse Uji'))!, panel = (await find('Multi Muse'))!
  assert.ok(chat && panel, 'panel dan chat terlihat ' + JSON.stringify(await list()))
  const above = async (a: number, b: number) => { const all = (await list()).map((w) => w.h); return all.indexOf(a) < all.indexOf(b) }, lain = (await find('Program Lain'))!.h
  const go = async (h: number | string) => { order('front ' + h); await sleep(700) }
  const never = async (when: string) => { const w = (await list()).find((x) => x.h === chat.h)!; assert.ok(!w.top, 'nyangkut paling depan ' + when); assert.ok(!w.tool, 'tidak ada di Alt+Tab ' + when); assert.ok(w.answers, 'tidak menjawab ' + when) }
  // Back and forth the way Alt+Tab does it.
  for (let i = 0; i < 6; i++) {
    await go(panel.h); assert.ok(await above(panel.h, chat.h), 'panel di atas chat'); await never('saat panel dipakai')
    await go(lain); assert.ok(await above(lain, chat.h), 'program lain di atas chat'); await never('saat program lain dipakai')
    if (i % 2) { await go(chat.h); await never('saat chat dipakai'); await go(lain); assert.ok(await above(lain, chat.h), 'program lain di atas chat sesudah chat dipakai') }
  }
  console.log('ok  pindah program bolak-balik: chat tidak pernah tertinggal di depan')
  // Changing menus and accounts makes, shows and hides windows; the chat behind the panel stays there, and one in front stays in front.
  const { id: lainnya } = await call('account/add', { name: 'Kedua' }) as { id: string }
  writeFileSync(join(data, 'import', lainnya + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: 'Kedua', path: '/', secure: false, httpOnly: true, hostOnly: true }]))
  const page = [...chrome.targets.values()].find((t) => t.url.startsWith(HOME + '/?app'))!.targetId
  const menus = async (check: (after: string) => Promise<void>) => { for (const to of ['muse/' + lainnya, 'aktivitas', 'muse/' + lainnya, 'sinkronisasi', 'akun', 'muse/' + lainnya]) { await chrome.page(page, 'Runtime.evaluate', { expression: `location.hash=${JSON.stringify(to)}` }); for (let i = 0; i < 8; i++) { await sleep(300); await check(to) } } }
  await go(panel.h); await menus(async (to) => assert.ok(await above(panel.h, chat.h), 'chat muncul sendiri saat ke menu ' + to))
  await go(chat.h); await menus(async (to) => assert.ok(await above(chat.h, panel.h), 'chat tertutup saat ke menu ' + to))
  await go(panel.h); order('min ' + chat.h); await sleep(500); await menus(async (to) => assert.ok((await list()).find((w) => w.h === chat.h)!.min, 'chat yang disembunyikan muncul saat ke menu ' + to))
  order('restore ' + chat.h); await sleep(500)
  console.log('ok  pindah menu: chat tetap di tempat yang ditinggalkan pengguna')
  // The list Alt+Tab shows, and some programs, are on top of everything themselves.
  await go(panel.h); order('top ya'); await go(lain); await never('di belakang jendela yang selalu di atas'); order('top tidak'); await sleep(300)
  order('min ' + chat.h); await until('bisa disembunyikan', async () => (await list()).find((w) => w.h === chat.h)!.min)
  await go(panel.h); await go(lain)
  assert.ok((await list()).find((w) => w.h === chat.h)!.min, 'tetap tersembunyi')
  order('restore ' + chat.h); await until('bisa dimunculkan lagi', async () => !(await list()).find((w) => w.h === chat.h)!.min)
  // The page puts up a question of its own, as when the same account is used elsewhere.
  const say = (e: string) => chrome.page(tab, 'Runtime.evaluate', { expression: e, userGesture: true, returnByValue: true })
  for (const ask of [`alert('dibuka di tempat lain')`, `confirm('muat ulang?')`, `prompt('nama?')`]) {
    await say(`setTimeout(()=>{${ask}},50)`); await sleep(1200)
    const got = await Promise.race([say('1+1').then((r) => r.result.value, () => 0), sleep(2500).then(() => 0)])
    assert.equal(got, 2, `halaman tertahan oleh ${ask}`); await never('sesudah ' + ask)
  }
  await say(`addEventListener('beforeunload',(e)=>{e.preventDefault();e.returnValue='x'});setTimeout(()=>location.reload(),50)`)
  await until('muat ulang tidak tertahan pertanyaan', async () => (await Promise.race([say(`performance.now()<8000&&document.readyState==='complete'`), sleep(1500).then(() => null)]))?.result.value, 12)
  // A page that has stopped answering for a while must not hold up its window.
  void say(`setTimeout(()=>{const t=Date.now();while(Date.now()-t<6000);},30)`); await sleep(1500)
  await go(panel.h); await go(chat.h); await go(lain)
  const w = (await list()).find((x) => x.h === chat.h)!
  assert.ok(w.answers && !w.top, 'jendelanya tetap menjawab saat halamannya macet')
  order('min ' + chat.h); await until('bisa disembunyikan saat halamannya macet', async () => (await list()).find((x) => x.h === chat.h)!.min, 4)
  order('restore ' + chat.h)
  await sleep(5000)
  await say(`Object.assign(document.createElement('a'),{href:'/berkas',download:'catatan uji.md'}).click()`)
  const done: any = await until('unduhan tercatat dengan tempatnya', async () => (await state()).log.find((l: any) => l.file), 20)
  assert.equal(done.file, join(folder, 'catatan uji.md')); assert.equal(done.account, id)
  await assert.rejects(call('download/show', { at: 1 }), /sudah tidak ada/)
  order('close ' + chat.h); await until('bisa ditutup', () => !chrome.targets.has(tab), 10)
} catch (e) { failed = true; console.error('GAGAL', e) }
other?.stdin?.end()
await call('quit').catch(() => {})
await Promise.race([new Promise((r) => program.once('exit', r)), sleep(10_000)])
site.close()
await sleep(800)
try { rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } catch {}
process.exit(failed ? 1 : 0)
