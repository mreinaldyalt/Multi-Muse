// The panel in its own window with the real Muse laid in it. Shows that window for a few seconds.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

const SITE = 7787, PORT = 7786, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const site = createServer((req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
  res.setHeader('content-type', 'text/html; charset=utf-8')
  if (req.url?.startsWith('/lambat')) return void setTimeout(() => res.end('<title>Halaman lambat</title><h1>Akhirnya</h1>'), 2500)
  if (req.url === '/lain') return void res.end('<title>Halaman lain</title><h1>Tab kedua</h1>')
  res.end(!who ? '<button>Log in</button>' : `<title>Muse</title><style>body{margin:0;font:16px system-ui;background:${who === 'satu' ? '#0a5' : '#a05'}}p{height:60px}</style><main style="display:none"><h1>Halo ${who}</h1><textarea placeholder="Message"></textarea><a id=a target=_blank href="/lain">buka tab</a>${'<p>isi</p>'.repeat(200)}</main><script>requestAnimationFrame(()=>requestAnimationFrame(()=>{document.querySelector('main').style.display=''}))</script>`)
}).listen(SITE, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-stage-'))
const program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const call = async (action: string, body: object = {}) => {
  const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) }), answer = await r.json() as any
  if (!r.ok) throw new Error(`${action}: ${answer.error}`)
  return answer
}
const until = async (what: string, look: () => any, limit = 15) => {
  const from = Date.now()
  for (;;) {
    const got = await look()
    if (got) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(2)}s)`); return got }
    if (Date.now() - from > limit * 1000) throw new Error('Tidak tercapai: ' + what + ' ' + JSON.stringify(windows?.()) + ' ' + await meter?.())
    await sleep(25)
  }
}
// Windows of our Chrome that are on screen: title and rectangle, the one on top first.
const LOOK = `Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class W{public struct R{public int l,t,r,b;}public delegate bool E(IntPtr h,IntPtr l);[DllImport("user32")]public static extern bool EnumWindows(E e,IntPtr l);[DllImport("user32")]public static extern bool IsWindowVisible(IntPtr h);[DllImport("user32")]public static extern int GetWindowThreadProcessId(IntPtr h,out int p);[DllImport("user32")]public static extern int GetWindowRgnBox(IntPtr h,out R r);[DllImport("user32")]public static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32")]public static extern bool SetProcessDPIAware();[DllImport("dwmapi")]public static extern int DwmGetWindowAttribute(IntPtr h,int a,out int v,int n);[DllImport("user32",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);public static string N(int q){string r="";EnumWindows((h,l)=>{int p;GetWindowThreadProcessId(h,out p);if(p==q&&IsWindowVisible(h)){var s=new StringBuilder(200);GetWindowText(h,s,200);R o,c;GetWindowRect(h,out o);GetWindowRgnBox(h,out c);int f;DwmGetWindowAttribute(h,1,out f,4);r+=s+"|"+o.l+"|"+o.t+"|"+(o.r-o.l)+"|"+(o.b-o.t)+"|"+(c.r-c.l)+"|"+(c.b-c.t)+"|"+f+"\\n";}return true;},IntPtr.Zero);return r;}}'; [void][W]::SetProcessDPIAware(); `
let failed = false, meter: undefined | (() => Promise<unknown>), windows: undefined | (() => { title: string; x: number; y: number; w: number; h: number; seenW: number; seenH: number; frame: boolean }[])
const chrome = new Chrome(join(data, 'chrome'));
(chrome as any).hideWindows = async () => {}
try {
  await until('program menyala', () => fetch(HOME + '/api/ping').then(() => true, () => false))
  await call('settings', { quotaEvery: 0 })
  const add = async (name: string) => {
    const { id } = await call('account/add', { name })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name.toLowerCase(), path: '/', secure: false, httpOnly: true, hostOnly: true }]))
    return id as string
  }
  const one = await add('Satu'), two = await add('Dua')
  await until('jendela aplikasi terbuka', async () => (chrome.running || await chrome.join()) && [...chrome.targets.values()].some((t) => t.url.startsWith(HOME + '/?app')))
  const panel = () => [...chrome.targets.values()].find((t) => t.url.startsWith(HOME + '/?app'))!.targetId
  const js = async (tab: string, expression: string) => (await chrome.page(tab, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value
  const pid = (await chrome.send('SystemInfo.getProcessInfo')).processInfo.find((p: any) => p.type === 'browser').id
  windows = () => execFileSync('powershell', ['-NoProfile', '-Command', LOOK + `[W]::N(${pid})`]).toString().trim().split(/\r?\n/).filter(Boolean).map((l) => { const [title, x, y, w, h, seenW, seenH, frame] = l.split('|'); return { title, frame: frame === '1', x: +x, y: +y, w: +w, h: +h, seenW: +seenW, seenH: +seenH } })
    // The keyboard sign Windows itself puts on a desktop of its own.
    .filter((w) => w.title || w.w !== w.h)
  /** How far, in pixels, Muse's page is off the place kept for it: left, top, right, bottom. It has to lie above the panel. */
  const off = async (who: string) => {
    const list = windows!(), p = list.findIndex((w) => w.title === 'Multi Muse'), m = list.findIndex((w) => w.title.startsWith('Muse'))
    if (m < 0 || p < 0 || m > p) return [999]
    const inside = (w: { x: number; y: number; w: number; h: number }, iw: number, ih: number) => { const side = Math.floor((w.w - iw) / 2); return { x: w.x + side, y: w.y + w.h - side - ih } }
    const [rx, ry, w, h, iw, ih] = JSON.parse(await js(panel(), `(()=>{const r=document.querySelector('.place').getBoundingClientRect();return JSON.stringify([r.x,r.y,r.width,r.height,innerWidth,innerHeight].map(v=>Math.round(v*devicePixelRatio)))})()`)) as number[]
    const at = inside(list[p], iw, ih)
    for (const t of chrome.targets.values()) if (t.url === `http://127.0.0.1:${SITE}/`) {
      const [name, mw, mh] = JSON.parse(await js(t.targetId, `JSON.stringify([document.querySelector('h1')?.innerText,Math.round(innerWidth*devicePixelRatio),Math.round(innerHeight*devicePixelRatio)])`))
      if (name !== who || mw === Math.round(412 * (await js(t.targetId, 'devicePixelRatio')))) continue // or the one its quota is read in
      const is = inside(list[m], mw, mh), x = is.x - at.x - rx, y = is.y - at.y - ry
      return [x, y, x + mw - w, y + mh - h]
    }
    return [999]
  }
  meter = async () => [await off('Halo satu'), await off('Halo dua')].join(' / ')
  /** In place, and all of it uncovered again after it was drawn. */
  const fits = async (who: string) => {
    if (!(await off(who)).every((n) => Math.abs(n) <= 2)) return false
    const m = windows!().find((w) => w.title.startsWith('Muse'))!, [w, h] = JSON.parse(await js(panel(), `(()=>{const r=document.querySelector('.place').getBoundingClientRect();return JSON.stringify([r.width,r.height].map(v=>v*devicePixelRatio))})()`)) as number[]
    return Math.abs(m.seenW - w) <= 2 && Math.abs(m.seenH - h) <= 2
  }
  const pick = (n: number) => js(panel(), `document.querySelectorAll('aside nav a')[${n}].click()`)
  const placed = () => js(panel(), `!!document.querySelector('.place') && !document.querySelector('.place p')`)

  // It may be covered by whatever the user is doing meanwhile.
  await chrome.page(panel(), 'Emulation.setFocusEmulationEnabled', { enabled: true })
  await until('daftar akun tampil', () => js(panel(), `document.querySelectorAll('aside nav a').length === 2`))
  await js(panel(), `(()=>{const [a,b]=document.querySelectorAll('aside nav a'),d=new DataTransfer(),r=b.getBoundingClientRect(),f=(e,t,y)=>e.dispatchEvent(new DragEvent(t,{bubbles:true,cancelable:true,dataTransfer:d,clientY:y}));f(a,'dragstart',0);f(b,'dragover',r.bottom-3);f(b,'drop',r.bottom-3);f(a,'dragend',0)})()`)
  await until('urutan akun digeser', async () => (await js(panel(), `[...document.querySelectorAll('aside nav b')].map(b=>b.innerText).join()`)) === 'Dua,Satu')
  await js(panel(), `[...document.querySelectorAll('aside nav a')][1].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',altKey:true,bubbles:true}))`)
  await until('dan dikembalikan dengan Alt+panah', async () => (await js(panel(), `[...document.querySelectorAll('aside nav b')].map(b=>b.innerText).join()`)) === 'Satu,Dua')
  let from = Date.now()
  await pick(0)
  await until('akun 1 menempel di panel', placed)
  await until('pas di tempatnya', () => fits('Halo satu'), 8)
  assert.equal(windows!().length, 2, 'hanya panel dan Muse yang tampil: ' + JSON.stringify(windows!()))
  await pick(1)
  await until('pindah ke akun 2', async () => await placed() && (await js(panel(), 'document.querySelector(".bar h1").innerText')) === 'Dua')
  await until('akun 2 pas di tempatnya', () => fits('Halo dua'), 8)
  from = Date.now()
  await pick(0)
  await until('kembali ke akun 1', placed)
  console.log('    ', Date.now() - from, 'ms')
  await until('utuh terlihat', () => fits('Halo satu'), 3)

  // Real clicks all over the switch and its words, each of which has to turn it.
  await js(panel(), `location.hash='sinkronisasi'`)
  await until('sakelar per akun di Sinkronisasi', () => js(panel(), `(()=>{if(!document.querySelector('.each label'))[...document.querySelectorAll('button')].find((b)=>b.innerText==='Atur per akun').click();const e=document.querySelector('.each label');e?.scrollIntoView({block:'center'});return !!e})()`))
  await sleep(300)
  const state = () => js(panel(), `document.querySelector('.each input').checked`), [sx, sy, sw, sh, lx, lw] = JSON.parse(await js(panel(), `(()=>{const s=document.querySelector('.each input').getBoundingClientRect(),l=document.querySelector('.each label').getBoundingClientRect();return JSON.stringify([s.x,s.y,s.width,s.height,l.x,l.width])})()`)) as number[]
  for (const [x, y] of [[sx + 2, sy + sh / 2], [sx + sw - 2, sy + sh / 2], [sx + sw / 2, sy + 1], [sx + sw / 2, sy + sh + 4], [lx + lw - 14, sy + sh / 2], [sx + 9, sy + sh / 2]]) {
    const was = await state()
    for (const type of ['mousePressed', 'mouseReleased']) await chrome.page(panel(), 'Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    await sleep(350)
    assert.notEqual(await state(), was, `klik di ${[x - sx, y - sy]}`)
  }
  console.log('ok  sakelar auto approve bisa diklik di mana saja')
  await js(panel(), `location.hash='muse/${one}'`)
  await until('kembali ke Muse', () => fits('Halo satu'), 8)
  const page = [...chrome.targets.values()].filter((t) => t.url === `http://127.0.0.1:${SITE}/`).length
  for (const t of chrome.targets.values()) if (t.url === `http://127.0.0.1:${SITE}/`) await js(t.targetId, `document.querySelector('textarea').value='belum dikirim'`)
  const reading = call('account/usage', { id: one }).catch(() => {})
  const behind = new Chrome(join(data, 'chrome-latar'))
  await until('kuota dibaca di Chrome yang tidak tampil', async () => (behind.running || await behind.join()) && [...behind.targets.values()].some((t) => t.url === `http://127.0.0.1:${SITE}/`))
  assert.equal([...chrome.targets.values()].filter((t) => t.url === `http://127.0.0.1:${SITE}/`).length, page, 'tidak ada halaman baru di Chrome yang dilihat pengguna')
  await sleep(3500)
  assert.ok(await fits('Halo satu'), 'yang terlihat tidak berubah')
  assert.equal(windows!().length, 2)
  void reading
  const back = [...chrome.targets.values()].filter((t) => t.url === `http://127.0.0.1:${SITE}/`)
  const smooth = await Promise.all(back.map(async (t) => [await js(t.targetId, 'document.querySelector("h1").innerText + (document.querySelector("textarea").value ? "" : " kuota")'), await js(t.targetId, `new Promise(r=>{let n=0,f=performance.now();const s=()=>{n++;performance.now()-f>1000?r(n):requestAnimationFrame(s)};s();setTimeout(()=>r(n),1500)})`)]))
  console.log('     gambar per detik', JSON.stringify(smooth))
  const first = back.find((t, i) => smooth[i][0] === 'Halo satu')!.targetId
  assert.ok(smooth.find((x) => x[0] === 'Halo satu')![1] > 40)

  await js(first, `document.getElementById('a').click()`)
  await chrome.page(first, 'Runtime.evaluate', { expression: `document.getElementById('a').click()`, userGesture: true })
  await until('tautan baru menjadi tab di panel', () => js(panel(), `document.querySelectorAll('.tabs span').length >= 2`))
  await js(panel(), `[...document.querySelectorAll('.tabs [aria-label^=Tutup]')].forEach(b=>b.click())`)
  await until('tab ditutup', () => js(panel(), `!document.querySelector('.tabs')`))

  const { windowId, bounds } = await chrome.send('Browser.getWindowForTarget', { targetId: panel() })
  const other = bounds.windowState === 'maximized' ? 'normal' : 'maximized'
  await chrome.send('Browser.setWindowBounds', { windowId, bounds: { windowState: other } })
  await until(`ikut saat ukuran panel berubah (${other})`, () => fits('Halo satu'), 8)
  await chrome.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } })
  await chrome.send('Browser.setWindowBounds', { windowId, bounds: { left: 120, top: 60, width: 950, height: 600 } })
  await until('ikut saat panel digeser', () => fits('Halo satu'), 8)

  await js(panel(), `document.querySelector('header button, .import')?.click()`)
  if (await js(panel(), `!!document.querySelector('dialog[open]')`)) {
    await until('jendela impor tidak tertutup Muse', () => windows!().length === 1)
    await js(panel(), `document.querySelector('dialog[open]').close()`)
    await until('Muse kembali', placed)
  }
  await js(panel(), `location.hash='akun'`)
  await until('halaman lain bebas dari Muse', () => windows!().length === 1)
  await js(panel(), `location.hash='muse/${one}'`)
  await until('Muse kembali di panel', async () => await placed() && windows!().length === 2)

  // The chat button lies over Muse: that window is open there, and a click reaches the button.
  await call('assistant/save', { id: two })
  await until('tombol chat tampil di atas Muse', () => js(panel(), `!!document.querySelector('.ball')`))
  await sleep(600)
  const laid = windows().filter((w) => w.title.startsWith('Muse'))
  assert.ok(laid.length && laid.every((w) => !w.frame), 'Windows tidak menggambar bingkai di atas panel')
  const under = async () => {
    const [x, y] = JSON.parse(await js(panel(), `(()=>{const r=document.querySelector('.ball').getBoundingClientRect();return JSON.stringify([(r.x+r.width/2)*devicePixelRatio,(r.y+r.height/2)*devicePixelRatio])})()`)) as number[]
    const [w, h] = JSON.parse(await js(panel(), 'JSON.stringify([innerWidth*devicePixelRatio,innerHeight*devicePixelRatio])')) as number[], p = windows!().find((v) => v.title === 'Multi Muse')!, side = Math.floor((p.w - w) / 2)
    return execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class U{public struct P{public int x,y;}[DllImport("user32")]public static extern IntPtr WindowFromPoint(P p);[DllImport("user32")]public static extern IntPtr GetAncestor(IntPtr h,uint f);[DllImport("user32")]public static extern bool SetProcessDPIAware();[DllImport("user32",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);public static string T(int x,int y){SetProcessDPIAware();P p;p.x=x;p.y=y;var s=new StringBuilder(99);GetWindowText(GetAncestor(WindowFromPoint(p),2),s,99);return s.ToString();}}'; [U]::T(${Math.round(p.x + side + x)},${Math.round(p.y + p.h - side - h + y)})`]).toString().trim()
  }
  assert.equal(await under(), 'Multi Muse', 'tombolnya yang kena klik, bukan Muse')
  const drag = async (dx: number, dy: number) => {
    const [x, y] = JSON.parse(await js(panel(), `(()=>{const r=document.querySelector('.ball').getBoundingClientRect();return JSON.stringify([r.x+26,r.y+26])})()`)) as number[]
    const mouse = (type: string, x: number, y: number) => chrome.page(panel(), 'Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 1, clickCount: 1 })
    await mouse('mousePressed', x, y)
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', x + (dx * i) / 8, y + (dy * i) / 8)
    await mouse('mouseReleased', x + dx, y + dy)
    return [x, y]
  }
  const [bx, by] = await drag(-140, -90)
  await sleep(500)
  const [ax, ay] = JSON.parse(await js(panel(), `(()=>{const r=document.querySelector('.ball').getBoundingClientRect();return JSON.stringify([r.x+26,r.y+26])})()`)) as number[]
  assert.ok(Math.abs(ax - bx + 140) < 3 && Math.abs(ay - by + 90) < 3, 'ikut digeser')
  assert.equal(await under(), 'Multi Muse', 'lubangnya ikut pindah')
  assert.ok(!(await js(panel(), `!!document.querySelector('ul[data-over]')`)), 'menggeser bukan mengklik')
  console.log('ok  tombol chat bisa digeser di atas Muse')
  await js(panel(), `document.querySelector('.ball').click()`)
  await until('chat asisten terbuka', async () => { for (const t of chrome.targets.values()) if (t.url.startsWith(`http://127.0.0.1:${SITE}/`) && (await js(t.targetId, 'outerWidth')) < 500 && (await js(t.targetId, 'document.querySelector("h1")?.innerText')) === 'Halo dua') return true })
  assert.ok(await js(panel(), `!!document.querySelector('.ball')`), 'tombolnya tetap ada untuk memunculkan chat yang tertutup panel')
  for (const t of [...chrome.targets.values()]) if (t.url.startsWith(`http://127.0.0.1:${SITE}/`) && (await js(t.targetId, 'outerWidth')) < 500 && (await js(t.targetId, 'document.title')) !== '') if ((await js(t.targetId, 'document.querySelector("h1")?.innerText')) === 'Halo dua') await chrome.send('Target.closeTarget', { targetId: t.targetId })

  await js(panel(), `location.hash='browser'`)
  await until('Browser kosong, tanpa Muse', () => windows!().length === 1)
  // Left for another menu while the site, and at first the browser itself, is still on its way: it stays away.
  const stays = async (what: string, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) assert.equal(windows!().length, 1, what + ': ' + JSON.stringify(windows!()))
    console.log('ok  ' + what)
  }
  void call('web/go', { to: `127.0.0.1:${SITE}/lambat` }).catch(() => {})
  await until('Browser sedang membuka', () => js(panel(), `!!document.querySelector('.place p')`))
  await js(panel(), `location.hash='akun'`)
  await until('situsnya selesai dimuat di belakang', () => [...chrome.targets.values()].some((t) => t.url.endsWith('/lambat')))
  await stays('tidak menimpa menu lain sesudah Browser ditinggal', 4000)
  await js(panel(), `location.hash='browser'`)
  await until('tampil begitu Browser dibuka lagi', async () => await placed() && windows!().some((w) => w.title.startsWith('Halaman lambat')))
  // In and out of it quickly, ending elsewhere.
  for (const hash of ['akun', 'browser', 'akun', 'browser', 'akun']) { await js(panel(), `location.hash='${hash}'`); await sleep(120) }
  await sleep(500)
  await stays('juga saat berpindah menu cepat-cepat', 2500)
  // The same for an account that still has to be opened.
  await call('account/close', { id: one })
  await js(panel(), `location.hash='muse/${one}'`)
  await sleep(250)
  await js(panel(), `location.hash='akun'`)
  await stays('begitu juga akun Muse yang masih dibuka', 6000)
  await js(panel(), `location.hash='browser'`)
  await call('web/go', { to: `127.0.0.1:${SITE}/lain` })
  await until('situs tampil di Browser', async () => await placed() && windows!().some((w) => w.title.startsWith('Halaman lain')))
  assert.equal(windows!().length, 2, JSON.stringify(windows!()))
  await call('web/go', { to: `127.0.0.1:${SITE}/lain?dua`, fresh: true })
  await until('tab kedua', () => js(panel(), `document.querySelectorAll('.tabs span').length === 2 && document.querySelectorAll('.tabs span')[1].className.includes('on')`))
  await sleep(1200)
  assert.equal(windows!().length, 2, 'tab baru tidak membuat jendela baru: ' + JSON.stringify(windows!()))
  await js(panel(), `document.querySelectorAll('.tabs [aria-label^=Tutup]')[1].click()`)
  await until('tab ditutup, yang pertama kembali', async () => await js(panel(), `document.querySelectorAll('.tabs span').length === 1`) && windows!().some((w) => w.title.startsWith('Halaman lain')))
  // The plus adds a tab at once, empty and ready to type in, and the site before it is out of the way.
  const strip = () => js(panel(), `JSON.stringify([...document.querySelectorAll('.tabs span')].map(s=>[s.querySelector('[role=tab]').innerText,s.className.includes('on')]))`).then(JSON.parse)
  await js(panel(), `document.querySelector('[aria-label="Tab baru"]').click()`)
  await until('tombol + langsung menambah tab', async () => { const t = await strip(); return t.length === 2 && t[1][0] === 'Tab baru' && t[1][1] })
  await until('tab baru kosong dan alamatnya siap diketik', async () => windows!().length === 1 && await js(panel(), `document.activeElement.id==='alamat' && document.activeElement.value===''`))
  await js(panel(), `(()=>{const b=document.getElementById('alamat');b.value='127.0.0.1:${SITE}/lambat?baru';b.dispatchEvent(new Event('input',{bubbles:true}));b.form.requestSubmit()})()`)
  await until('situsnya terbuka di tab baru itu', async () => { const t = await strip(); return t.length === 2 && t[1][0] === 'Halaman lambat' && await placed() && windows!().some((w) => w.title.startsWith('Halaman lambat')) })
  await js(panel(), `document.querySelector('.tabs [role=tab]').click()`)
  await until('kembali ke tab pertama', () => windows!().some((w) => w.title.startsWith('Halaman lain')))
  await js(panel(), `document.querySelector('[aria-label="Tab baru"]').click()`)
  await until('tab kosong lagi', async () => (await strip()).length === 3 && windows!().length === 1)
  await js(panel(), `document.querySelectorAll('.tabs [aria-label^=Tutup]')[2].click()`)
  await until('tab kosong ditutup', async () => (await strip()).length === 2 && await placed() && windows!().length === 2)
  await js(panel(), `document.querySelectorAll('.tabs [aria-label^=Tutup]')[1].click()`)
  await until('tersisa tab pertama', async () => (await strip()).length === 1 && windows!().some((w) => w.title.startsWith('Halaman lain')))
  await js(panel(), `location.hash='muse/${one}'`)
  await until('kembali ke Muse dari Browser', () => fits('Halo satu'), 10)

  await chrome.send('Target.closeTarget', { targetId: panel() })
  await until('panel ditutup, tidak ada jendela tersisa', () => windows!().length === 0)
  await sleep(2500)
  assert.ok(chrome.running, 'Chrome tetap hidup')
  await call('show')
  await until('panel dibuka lagi', () => [...chrome.targets.values()].some((t) => t.url.startsWith(HOME + '/?app')))
  await chrome.page(panel(), 'Emulation.setFocusEmulationEnabled', { enabled: true })
  await until('akun terakhir menempel lagi', placed)
  await until('dan pas lagi', () => fits('Halo satu'), 8)
} catch (e) {
  failed = true
  console.error('GAGAL', e)
} finally {
  await call('quit').catch(() => {})
  await sleep(1800)
  program.kill()
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  process.exit(failed ? 1 : 0)
}
