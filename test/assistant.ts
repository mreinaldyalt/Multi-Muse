// The assistant: its small window with a stand-in Muse, and orders carried out for several accounts at once.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

const SITE = 7782, PORT = 7781, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sent: { who: string; text: string }[] = []
// Keeps the conversation like Muse does, and answers with whatever follows "ujar:".
const site = createServer((req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '-'
  if (req.method === 'POST') {
    let b = ''
    req.on('data', (d) => (b += d)).on('end', () => { sent.push({ who, text: JSON.parse(b) }); res.end() })
    return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  const old = sent.filter((s) => s.who === who).map((s) => s.text)
  res.end(`<title>Muse</title><style>#log div{white-space:pre-wrap;padding:8px}</style><main><div id=log></div><form><textarea placeholder="Message"></textarea><button type=submit aria-label=Send>Send</button></form></main><script>
const add=(r,t)=>{const d=document.createElement('div');d.dataset.messageAuthorRole=r;d.innerText=t;log.append(d);return d}
const reply=t=>t.includes('ujar:')?t.split('ujar:')[1].trim().replaceAll(';;','\\n'):'Siap'
add('user','Pesan lama');add('assistant','MM> chat Satu | dari masa lalu');for(const t of ${JSON.stringify(old).replaceAll('<', '\\u003c')}){add('user',t);add('assistant',reply(t))}
document.forms[0].onsubmit=e=>{e.preventDefault();const b=document.querySelector('textarea'),t=b.value;if(!t)return;fetch('/send',{method:'POST',body:JSON.stringify(t)});add('user',t);b.value='';setTimeout(()=>{const d=add('assistant','');const r=reply(t);let n=0;const i=setInterval(()=>{d.innerText=r.slice(0,n+=12);if(n>=r.length)clearInterval(i)},60)},900)}</script>`)
}).listen(SITE, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-asisten-'))
mkdirSync(join(data, 'import'), { recursive: true })
const program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const call = async (action: string, body: object = {}) => {
  const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) })
  const answer = await r.json() as any
  if (!r.ok) throw new Error(`${action}: ${answer.error}`)
  return answer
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
  const ids: string[] = []
  for (const name of ['Bos', 'Satu', 'Uji1', 'Uji2', 'Uji3', 'Uji4', 'Uji5']) {
    const { id } = await call('account/add', { name })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name, path: '/', secure: false, httpOnly: true, hostOnly: true }]))
    ids.push(id)
  }
  await call('assistant/choose', { id: ids[0] })
  await call('assistant/open')
  await until('Chrome tersambung', () => chrome.running || chrome.join())
  const mini = () => [...chrome.targets.values()].find((t) => t.url.startsWith(`http://127.0.0.1:${SITE}`) )!
  const first = (await until('jendela kecil terbuka', mini)).targetId as string
  const { bounds } = await chrome.send('Browser.getWindowForTarget', { targetId: first })
  assert.ok(bounds.width < 500 && bounds.windowState === 'normal', JSON.stringify(bounds))
  await until('aturan dikirim sekali', () => sent.some((s) => s.who === 'Bos' && s.text.includes('MM> chat')))
  const say = (text: string) => chrome.page(first, 'Runtime.evaluate', { expression: `document.querySelector('textarea').value=${JSON.stringify(text)};document.forms[0].requestSubmit()` })
  await sleep(9000)
  assert.equal(sent.filter((s) => s.who !== 'Bos').length, 0, 'perintah lama tidak dijalankan')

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

  const names = async () => {
    const r = await fetch(`${HOME}/api/events`, { headers: { 'sec-fetch-site': 'same-origin' } }), reader = r.body!.getReader()
    let text = ''
    while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value)
    await reader.cancel()
    return JSON.parse(text.slice(6)).accounts.map((a: any) => a.name) as string[]
  }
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
  await call('assistant/open')
  await until('dibuka lagi', mini)
  await sleep(9000)
  assert.equal(sent.length, count, 'membuka lagi tidak mengirim apa pun')
  assert.equal(new Set(sent.map((s) => s.who + s.text)).size, sent.length, 'tidak ada pesan ganda')
  console.log('ok  dibuka ulang tanpa mengulang perintah')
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
