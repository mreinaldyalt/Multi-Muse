// The Muse screen inside the panel, used through a real browser: clicks, typing, files, new tabs and switching accounts.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chrome } from '../server/chrome.ts'

const SITE = 7787, PORT = 7786, EYE = 7785, HOME = `http://localhost:${PORT}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const told: Record<string, any>[] = []
const site = createServer((req, res) => {
  const who = /(?:^|; )session_token=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
  if (req.method === 'POST') { let b = ''; req.on('data', (d) => (b += d)).on('end', () => { told.push({ who, ...JSON.parse(b) }); res.end() }); return }
  // Each visit renews the login, the way a real site does now and then.
  if (who) res.setHeader('set-cookie', `session_token=${who.split('.')[0]}.${Date.now()}; Path=/; HttpOnly; Max-Age=900000`)
  res.setHeader('content-type', 'text/html; charset=utf-8')
  if (req.url === '/lain') return void res.end(`<title>Halaman lain</title><h1>Tab kedua ${who}</h1>`)
  res.end(!who ? '<button>Log in</button>' : `<title>Muse</title><style>body{margin:0;font:16px system-ui;background:${who.startsWith('satu') ? '#dfe' : '#fde'}}main>*{position:absolute;left:20px}</style><main style="display:none"><h1 style="top:0">Halo ${who.split('.')[0]}</h1>
<textarea id=t style="top:80px;width:300px;height:60px" placeholder="Message"></textarea><button id=b style="top:160px" onclick="say({klik:event.detail,asli:event.isTrusted})">Kirim</button><a id=a style="top:200px" target=_blank href="/lain">buka tab</a><input id=f type=file style="top:240px" onchange="f.files[0].text().then(x=>say({berkas:f.files[0].name+':'+x}))"><button id=c style="top:280px" onclick="say({tanya:confirm('Yakin?')})">Tanya</button><div id=d style="top:1500px">bawah</div></main><script>
const say=x=>fetch('/tell',{method:'POST',body:JSON.stringify({...x,isi:t.value})});requestAnimationFrame(()=>requestAnimationFrame(()=>{document.querySelector('main').style.display='';}));onscroll=()=>{window.y=scrollY}</script>`)
}).listen(SITE, '127.0.0.1')

const data = mkdtempSync(join(tmpdir(), 'mm-screen-')), eyes = mkdtempSync(join(tmpdir(), 'mm-eyes-'))
const program = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, MM_DATA: data, MM_PORT: String(PORT), MM_PANEL: '0', MM_MUSE: `http://127.0.0.1:${SITE}/` }, stdio: 'inherit' })
const call = async (action: string, body: object = {}) => {
  const r = await fetch(`${HOME}/api/${action}`, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) })
  const answer = await r.json() as any
  if (!r.ok) throw new Error(`${action}: ${answer.error}`)
  return answer
}
const until = async (what: string, look: () => any, limit = 15) => {
  const from = Date.now()
  for (;;) {
    const got = await look()
    if (got) { console.log(`ok  ${what} (${((Date.now() - from) / 1000).toFixed(2)}s)`); return got }
    if (Date.now() - from > limit * 1000) throw new Error('Tidak tercapai: ' + what)
    await sleep(25)
  }
}

let failed = false, watching = true
const seen: string[] = []
const eye = spawn(join(process.env.ProgramFiles!, 'Google/Chrome/Application/chrome.exe'), ['--headless=new', `--remote-debugging-port=${EYE}`, `--user-data-dir=${eyes}`, '--window-size=1300,820', 'about:blank'])
try {
  await until('program menyala', () => fetch(HOME + '/api/ping').then(() => true, () => false))
  await call('settings', { quotaEvery: 0 })
  const add = async (name: string) => {
    const { id } = await call('account/add', { name })
    writeFileSync(join(data, 'import', id + '.json'), JSON.stringify([{ domain: '127.0.0.1', name: 'session_token', value: name.toLowerCase(), path: '/', secure: false, httpOnly: true, hostOnly: true }]))
    return id as string
  }
  const one = await add('Satu'), two = await add('Dua')
  const target = await until('browser panel siap', () => fetch(`http://127.0.0.1:${EYE}/json`).then((r) => r.json()).then((x: any) => x.find((t: any) => t.type === 'page'), () => null))
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => { ws.onopen = r })
  let n = 0
  const waiting = new Map<number, (v: any) => void>()
  let chooser: any = null
  ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) waiting.get(m.id)?.(m.result ?? m.error); else if (m.method === 'Page.fileChooserOpened') chooser = m.params; else if (m.method === 'Runtime.exceptionThrown') console.log('KESALAHAN PANEL', m.params.exceptionDetails.exception?.description) }
  const eyeSend = (method: string, params = {}) => new Promise<any>((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) })
  const js = async (expression: string) => (await eyeSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value
  await eyeSend('Runtime.enable'); await eyeSend('Page.enable'); await eyeSend('Page.setInterceptFileChooserDialog', { enabled: true })
  await eyeSend('Browser.grantPermissions', { origin: HOME, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] })
  await eyeSend('Page.addScriptToEvaluateOnNewDocument', { source: `const d=VideoDecoder.prototype.decode;window.films=0;VideoDecoder.prototype.decode=function(x){window.films++;return d.call(this,x)}` })
  await eyeSend('Page.navigate', { url: `${HOME}/#muse/${one}` })

  // Every window of the working Chrome, all the time.
  const inside = new Chrome(join(data, 'chrome'))
  const watcher = (async () => {
    while (watching) {
      if (!inside.running) await inside.join()
      for (const t of inside.targets.values()) {
        const w = await inside.send('Browser.getWindowForTarget', { targetId: t.targetId }).catch(() => null)
        if (w && w.bounds.windowState !== 'minimized') seen.push(`${t.url} ${w.bounds.windowState}`)
      }
      await sleep(40)
    }
  })()
  const page = () => [...inside.targets.values()].find((t) => t.url === `http://127.0.0.1:${SITE}/`)!
  /** Windows of the working Chrome that Windows itself lists on the taskbar and in Alt+Tab. */
  const listed = async () => {
    const pid = (await inside.send('SystemInfo.getProcessInfo')).processInfo.find((p: any) => p.type === 'browser').id
    return execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class W{public delegate bool E(IntPtr h,IntPtr l);[DllImport("user32")]public static extern bool EnumWindows(E e,IntPtr l);[DllImport("user32")]public static extern bool IsWindowVisible(IntPtr h);[DllImport("user32")]public static extern int GetWindowThreadProcessId(IntPtr h,out int p);[DllImport("user32",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);public static string N(int q){string r="";EnumWindows((h,l)=>{int p;GetWindowThreadProcessId(h,out p);if(p==q&&IsWindowVisible(h)){var s=new StringBuilder(200);GetWindowText(h,s,200);r+="["+s+"]";}return true;},IntPtr.Zero);return r;}}'; [W]::N(${pid})`]).toString().trim()
  }
  const words = () => js(`document.querySelector('.words')?.textContent ?? ''`)
  const live = () => js(`!!document.querySelector('canvas:not(.stale)')`)
  const rect = async () => JSON.parse(await js(`JSON.stringify(document.querySelector('.screen').getBoundingClientRect())`)) as { x: number; y: number; width: number; height: number }
  const click = async (x: number, y: number, times = 1) => {
    const r = await rect()
    for (let i = 1; i <= times; i++) for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await eyeSend('Input.dispatchMouseEvent', { type, x: r.x + x, y: r.y + y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : i })
  }
  const type = async (text: string) => { for (const ch of text) for (const t of ['keyDown', 'keyUp']) await eyeSend('Input.dispatchKeyEvent', { type: t, key: ch, code: 'Key' + ch.toUpperCase(), windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0), ...(t === 'keyDown' ? { text: ch } : {}) }) }
  const command = async (key: string, commands?: string[]) => { for (const t of ['rawKeyDown', 'keyUp']) await eyeSend('Input.dispatchKeyEvent', { type: t, key, code: 'Key' + key.toUpperCase(), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: 2, ...(commands ? { commands } : {}) }) }

  await until('layar akun 1 tampil di panel', async () => await live() && (await words()).includes('Halo satu'))
  const color = await js(`(()=>{const c=document.querySelector('canvas'),d=c.getContext('2d').getImageData(c.width-30,c.height-30,1,1).data;return [...d].slice(0,3).join()})()`)
  assert.match(color, /^2(1|2|3)\d,25\d,23\d$/, 'gambarnya memang halaman akun 1: ' + color)
  await until('siaran beralih ke video', async () => (await js('window.films ?? 0')) > 0, 20)
  await click(100, 110)
  await type('halo')
  await eyeSend('Input.insertText', { text: ' dunia é' })
  await click(40, 172)
  const first = await until('klik dan ketikan sampai ke halaman', () => told.find((x) => x.klik))
  assert.deepEqual([first.isi, first.klik, first.asli], ['halo dunia é', 1, true])
  await click(60, 91, 2) // selects a word
  await command('c')
  await until('Ctrl+C menyalin teks yang dipilih', async () => /^(halo|dunia)\s?$/.test(await js('navigator.clipboard.readText()').catch(() => '')))
  await click(100, 110)
  await command('a')
  await js(`navigator.clipboard.writeText('tempelan')`)
  await command('v', ['paste'])
  await click(40, 172)
  await until('Ctrl+A dan Ctrl+V', () => told.filter((x) => x.klik).at(-1)?.isi === 'tempelan')

  await click(60, 250)
  await until('halaman meminta berkas lewat panel', () => chooser)
  writeFileSync(join(data, 'contoh.txt'), 'isi contoh')
  await eyeSend('DOM.setFileInputFiles', { files: [join(data, 'contoh.txt')], backendNodeId: chooser.backendNodeId })
  await until('berkas sampai ke halaman', () => told.some((x) => x.berkas === 'contoh.txt:isi contoh'))
  await click(40, 292)
  await until('pertanyaan halaman tampil di panel', () => js(`document.querySelector('.dialog')?.innerText.includes('Yakin?')`))
  await js(`document.querySelector('.dialog button').click()`)
  await until('jawabannya diteruskan', () => told.some((x) => x.tanya === true))

  await click(50, 208)
  await until('tautan baru menjadi tab di panel', async () => (await words()).includes('Tab kedua satu') && await js(`document.querySelectorAll('.tabs span').length`) === 2)
  await js(`document.querySelector('.tabs [aria-label^=Tutup]').click()`)
  await until('tab ditutup, kembali ke Muse', async () => (await words()).includes('Halo satu') && !await js(`!!document.querySelector('.tabs')`))
  const r = await rect()
  await eyeSend('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r.x + 400, y: r.y + 300, deltaX: 0, deltaY: 400 })
  await until('gulir sampai ke halaman', async () => (await inside.page(page().targetId, 'Runtime.evaluate', { expression: 'scrollY', returnByValue: true })).result.value > 200)

  const slow = Date.now()
  await js(`[...document.querySelectorAll('aside nav a')][1].click()`)
  await until('pindah ke akun 2', async () => await live() && (await words()).includes('Halo dua'))
  console.log('    pertama kali', Date.now() - slow, 'ms')
  const quick = Date.now()
  await js(`[...document.querySelectorAll('aside nav a')][0].click()`)
  await until('kembali ke akun 1 yang masih siap', async () => await live() && (await words()).includes('Halo satu'))
  console.log('    berikutnya', Date.now() - quick, 'ms')
  assert.ok(Date.now() - quick < 2500)
  await eyeSend('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false })
  await until('ukuran layar ikut panel', async () => { const b = await rect(), c = JSON.parse(await js(`JSON.stringify([document.querySelector('canvas').width,document.querySelector('canvas').height])`)); return Math.abs(b.width - c[0]) <= 1 && Math.abs(b.height - c[1]) <= 1 })
  if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from((await eyeSend('Page.captureScreenshot')).data, 'base64'))

  await call('account/close', { id: one })
  assert.match(JSON.stringify(JSON.parse(readFileSync(join(data, 'import', one + '.json'), 'utf8'))), /sealed/, 'login yang diperbarui situs disimpan')
  await until('panel tahu layarnya ditutup', async () => !await live())
  await until('layar yang ditutup terbuka lagi sendiri dengan login terbaru', async () => await live() && (await words()).includes('Halo satu'))
  assert.equal(await listed(), '', 'tidak ada jendela di taskbar dan Alt+Tab')
  console.log('ok  tidak ada jendela di taskbar dan Alt+Tab')
  watching = false
  await watcher
  assert.deepEqual([...new Set(seen)], [], 'tidak ada jendela yang tampil')
  console.log('ok  tidak ada jendela yang tampil')
  await call('account/open', { id: one })
  await until('dipindah ke jendela Chrome, panel memberi tahu', () => js(`document.querySelector('section .empty')?.innerText.includes('jendela Chrome')`))
  const shown = await listed()
  if (!shown) console.log(await Promise.all([...inside.targets.values()].map(async (t) => t.url + ' ' + JSON.stringify((await inside.send('Browser.getWindowForTarget', { targetId: t.targetId })).bounds))))
  assert.match(shown, /^\[[^\]]+\]$/, 'hanya jendela yang diminta yang tampil')
  await js(`document.querySelector('section .empty button').click()`)
  await until('dipindah kembali ke panel, tetap login', async () => await live() && (await words()).includes('Halo satu'))
} catch (e) {
  failed = true
  console.error('GAGAL', e)
} finally {
  watching = false
  await call('quit').catch(() => {})
  eye.kill()
  await sleep(2000)
  program.kill()
  for (const d of [data, eyes]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  process.exit(failed ? 1 : 0)
}
