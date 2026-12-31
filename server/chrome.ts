import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Shared } from './shared.ts'

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

export type Target = { targetId: string; type: string; url: string; title: string; browserContextId?: string; openerId?: string }
type Reply = { id?: number; sessionId?: string; method?: string; params?: any; result?: any; error?: { message: string } }

/** Muse's extension is only offered for Chrome itself; the others are a way out when it is not installed. */
function findBrowser(): { path: string; name: string } | null {
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter((x): x is string => !!x)
  const kinds = [
    ['Google Chrome', 'Google/Chrome/Application/chrome.exe'],
    ['Microsoft Edge', 'Microsoft/Edge/Application/msedge.exe'],
    ['Brave', 'BraveSoftware/Brave-Browser/Application/brave.exe'],
  ]
  for (const [name, tail] of kinds) for (const root of roots) {
    const path = join(root, tail)
    if (existsSync(path)) return { path, name }
  }
  return null
}

/** Asks Windows to start it minimised, so its first window never comes up over what the user is doing. */
function startMinimized(path: string, args: string[]) {
  const quote = (s: string) => `'${s.replace(/'/g, "''")}'`
  const list = args.map((a) => quote(/\s/.test(a) ? `"${a}"` : a)).join(',')
  spawn('powershell', ['-NoProfile', '-Command', `Start-Process -FilePath ${quote(path)} -ArgumentList ${list} -WindowStyle Minimized`], { windowsHide: true, stdio: 'ignore' })
}

const COMPILER = join(process.env.WINDIR ?? 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
/** One of the small helpers for Windows itself, built once with the compiler that comes with it. */
async function tool(folder: string, code: string, name: string): Promise<string | null> {
  const source = fileURLToPath(new URL('./' + code, import.meta.url))
  const exe = join(folder, `${name}-${createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 8)}.exe`)
  if (existsSync(exe)) return exe
  if (!existsSync(COMPILER)) return null
  mkdirSync(folder, { recursive: true })
  await new Promise<void>((done) => { spawn(COMPILER, ['/nologo', '/optimize', '/target:winexe', `/out:${exe}`, source], { windowsHide: true, stdio: 'ignore' }).once('close', () => done()).once('error', () => done()) })
  return existsSync(exe) ? exe : null
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer().once('error', fail).listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => done(port))
    })
  })
}

export const HANDED = 'mm-hand:'

/**
 * One Chrome of our own, separate from the user's, in which every account is a profile. Sharing the
 * browser and graphics processes between accounts is what keeps many accounts affordable.
 */
export class Chrome {
  readonly userData: string
  name = ''
  version = ''
  targets = new Map<string, Target>()
  /** The pages of this Chrome itself; `targets` also has those of the one behind. */
  readonly own = new Set<string>()
  /** 'behind' is the other Chrome going, the one that works out of sight. */
  onChange: (kind: 'targets' | 'gone' | 'behind', target?: Target) => void = () => {}
  /** What all accounts load alike; the one behind has the same. */
  shared = new Shared()
  private path = ''
  private starting: Promise<void> | null = null
  private socket: WebSocket | null = null
  private nextId = 0
  private waiting = new Map<number, { done: (v: any) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }>()
  private sessions = new Map<string, Promise<string>>()
  private pageOf = new Map<string, string>()
  private ears = new Map<string, (method: string, params: any) => void>()

  constructor(userData: string) {
    this.userData = userData
    mkdirSync(userData, { recursive: true })
    const found = findBrowser()
    if (found) { this.path = found.path; this.name = found.name }
  }

  private get note() { return join(this.userData, 'multi-muse.json') }
  get installed() { return !!this.path }
  get running() { return this.socket?.readyState === WebSocket.OPEN }
  /** Either of the two is there. */
  get alive() { return this.running || !!this.other?.running }

  // --- the Chrome behind ---------------------------------------------------------

  private other: Chrome | null = null
  private coming: Promise<Chrome | null> | null = null
  private keeper: ChildProcess | null = null
  private refused = 0
  private refusedAt = 0
  /** The program is on its way out: a Chrome started now would be left behind, and be in the way of the next one. */
  private ending = false
  private has(targetId: string) { return this.other?.own.has(targetId) ? this.other : null }

  /**
   * A second Chrome, on a Windows desktop nobody sees, for all work out of sight. In the one the user looks at, every window
   * made for such work showed for a moment: Chrome draws a new one where the last one was before it puts it away.
   * Null when this computer does not allow it; the work is then done in the first one, as before.
   */
  behind(): Promise<Chrome | null> {
    if (this.other?.running) return Promise.resolve(this.other)
    if (this.ending) return Promise.reject(new Error('Program sedang berhenti'))
    // Whatever was in the way may be gone after a while.
    if (!this.path || (this.refused >= 2 && Date.now() - this.refusedAt < 180_000)) return Promise.resolve(null)
    return this.coming ??= this.startBehind().catch(() => { this.refused++; this.refusedAt = Date.now(); return null }).finally(() => { this.coming = null })
  }

  private async startBehind(): Promise<Chrome> {
    const exe = await tool(join(this.userData, '..', 'alat'), 'latar.cs', 'latar')
    if (!exe) throw new Error('compiler')
    const other = this.other ??= new Chrome(this.userData + '-latar')
    other.targets = this.targets
    other.shared = this.shared
    other.onDownload = (method, params) => this.onDownload(method, params)
    other.onChange = (kind, target) => this.onChange(kind === 'gone' ? 'behind' : kind, target)
    await this.endBehind()
    // Left by a run that was cut off.
    if (await other.join()) { await other.send('Browser.close').catch(() => {}); await sleep(500) }
    await other.unlocked()
    const port = await freePort()
    if (this.ending) throw new Error('Program sedang berhenti')
    // Known from here on, so that it can be found and closed even when this run ends before it answers.
    writeFileSync(other.note, JSON.stringify({ port, address: '' }))
    const keeper = this.keeper = spawn(exe, [other.path, ...other.args('Latar', port), 'about:blank'], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
    keeper.stdin!.on('error', () => {})
    let gone = false
    keeper.once('error', () => { gone = true }).once('exit', () => { gone = true })
    for (let i = 0; i < 100 && !gone; i++) {
      await sleep(200)
      if (await other.reach(port)) { this.refused = 0; return other }
    }
    keeper.stdin!.end()
    throw new Error('Chrome latar tidak merespons')
  }

  /** Closes both for good. */
  async end() {
    this.ending = true
    await Promise.all([this.send('Browser.close').catch(() => {}), (this.coming ?? Promise.resolve()).then(() => this.endBehind())])
  }

  /** Lets it go when there is nothing to do; it is back within seconds. */
  async endBehind() {
    if (this.other?.running) await this.other.send('Browser.close').catch(() => {})
    this.keeper?.stdin?.end()
    this.keeper = null
  }

  /** The processes of both, for how much memory they take. */
  async processes(): Promise<number[]> {
    const lists = await Promise.all([this, this.other].map((c) => (c?.running ? c.send('SystemInfo.getProcessInfo').catch(() => null) : null)))
    return lists.flatMap((l) => (l?.processInfo ?? []).map((p: { id: number }) => p.id))
  }

  private flags(profile: string) {
    return [`--user-data-dir=${this.userData}`, `--profile-directory=${profile}`, '--no-first-run', '--no-default-browser-check']
  }

  /**
   * Joins the Chrome started by an earlier run. Its private address was noted then and has to match, so
   * another Chrome that happens to use the port is never taken for ours.
   */
  async join(): Promise<boolean> {
    try {
      const last = JSON.parse(readFileSync(this.note, 'utf8')) as { port: number; address: string }
      // One that never answered has no address yet; then only its lock says that it is still there.
      if (!last.address && !existsSync(join(this.userData, 'lockfile'))) return false
      return await this.reach(last.port, last.address) && (await this.hideWindows(true), true)
    } catch {
      return false
    }
  }

  private helper: ChildProcess | null = null
  get hides() { return !!this.helper }
  private heard = new Map<string, (rest: string[]) => void>()
  /** Alt with a number, pressed in the panel's window or in the Muse on it. */
  onKey: (n: number) => void = () => {}
  /** Gives an order to the helper and waits a little for the answer. */
  async window(order: string, answer?: string): Promise<string[] | null> {
    // It takes a moment to start, the first time even to be built; a window that comes meanwhile would never be known to it.
    if (!this.helper && this.helping) await this.helping
    if (!this.helper) return null
    const said = answer ? new Promise<string[] | null>((done) => { this.heard.set(answer, done); setTimeout(() => done(null), 2000) }) : []
    if (order) this.helper.stdin!.write(order + '\n')
    try { return await said } finally { if (answer) this.heard.delete(answer) }
  }
  private asked = 0
  /** A window for work is about to be made: it is kept off the taskbar from its very first moment. `open`: also when it is not minimised. */
  async expectWindow(open = false) { const n = ++this.asked; await this.window(`expect ${n}${open ? ' open' : ''}`, `expecting ${n}`) }
  /** How long, in milliseconds, nobody has touched the keyboard or mouse; 0 when that is not known. */
  async idle(): Promise<number> { const n = ++this.asked; return Number((await this.window(`idle ${n}`, `idle ${n}`))?.[0]) || 0 }
  /** Keeps the window of a new, still empty page above the others. */
  async floatWindow(targetId: string) {
    if (this.helping) await this.helping
    if (!this.helper) return
    const known = this.window('', 'floated ' + targetId)
    await this.page(targetId, 'Runtime.evaluate', { expression: `document.title=${JSON.stringify('mf:' + targetId)}` })
    await known
  }
  /** Lets the helper know which window a new, still empty page is in. */
  async nameWindow(targetId: string) {
    if (this.helping) await this.helping
    if (!this.helper) return
    const known = this.window('', 'named ' + targetId)
    const title = (text: string) => this.page(targetId, 'Runtime.evaluate', { expression: `(()=>{const was=document.title;document.title=${JSON.stringify(text)};return was})()`, returnByValue: true })
    const was = (await title('mm:' + targetId)).result?.value
    await known
    if (was && !was.startsWith('mm:')) await title(was)
  }

  private helping: Promise<void> | null = null
  private hideWindows(joining: boolean): Promise<void> { return this.helping = this.help(joining).finally(() => { this.helping = null }) }
  private async help(joining: boolean) {
    try {
      const exe = await tool(join(this.userData, '..', 'alat'), 'hide.cs', 'sembunyi')
      const { processInfo } = await this.send('SystemInfo.getProcessInfo') as { processInfo: { type: string; id: number }[] }
      const pid = processInfo.find((p) => p.type === 'browser')?.id
      if (!exe || !pid) return
      const helper = this.helper = spawn(exe, joining ? [String(pid), 'join'] : [String(pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
      helper.once('error', () => {}).once('exit', () => { if (this.helper === helper) this.helper = null })
      helper.stdin!.on('error', () => {})
      let rest = ''
      helper.stdout!.on('data', (d) => {
        const lines = (rest + String(d)).split(/\r?\n/)
        rest = lines.pop()!
        for (const line of lines) {
          const [what, who, ...more] = line.split(' ')
          if (what === 'key') this.onKey(Number(who))
          else this.heard.get(`${what} ${who}`)?.(more)
        }
      })
    } catch { /* they stay on the taskbar then, minimised */ }
  }

  private async reach(port: number, address?: string): Promise<boolean> {
    try {
      const reply = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })
      const info = await reply.json() as { Browser: string; webSocketDebuggerUrl: string }
      if (address && info.webSocketDebuggerUrl !== address) return false
      await this.connect(info.webSocketDebuggerUrl)
      this.version = info.Browser.split('/')[1] ?? ''
      if (!address) writeFileSync(this.note, JSON.stringify({ port, address: info.webSocketDebuggerUrl }))
      return true
    } catch {
      return false
    }
  }

  /** Opens a page in a profile, which is what loads that profile; Chrome itself is started when it has to be. */
  async open(profile: string, url: string, quiet = false) {
    if (this.starting) await this.starting.catch(() => {})
    // Its last window just closed: Chrome is on its way out and would lose the request.
    for (let i = 0; i < 40 && this.running && !this.own.size; i++) await sleep(150)
    if (this.running) return this.openProfile(profile, url)
    this.starting = this.launch(profile, url, quiet).finally(() => { this.starting = null })
    await this.starting
  }

  private async unlocked() {
    for (let i = 0; i < 80 && existsSync(join(this.userData, 'lockfile')); i++) await sleep(150)
  }

  private async launch(profile: string, url: string, quiet: boolean) {
    if (!this.path) throw new Error('Google Chrome dan Microsoft Edge tidak ditemukan. Pasang salah satunya dulu')
    // Held by a Chrome that is still closing; a new one would only hand its page to that one.
    await this.unlocked()
    const port = await freePort()
    const args = [...this.args(profile, port), url]
    if (quiet) startMinimized(this.path, args)
    else spawn(this.path, args, { detached: true, stdio: 'ignore' }).unref()
    for (let i = 0; i < 75; i++) {
      await sleep(200)
      if (await this.reach(port)) return void await this.hideWindows(false)
    }
    throw new Error('Chrome tidak merespons. Tutup semua jendela Chrome milik Multi Muse lalu coba lagi')
  }

  private args(profile: string, port: number) {
    return [
      ...this.flags(profile), `--remote-debugging-port=${port}`, '--disable-sync', '--disable-background-mode',
      // Pages out of sight would otherwise get the lowest priority there is, and those are the ones shown in the panel.
      '--disable-renderer-backgrounding',
      // Lets a tab be filmed for the panel without asking; it only ever covers the tab itself.
      '--auto-accept-this-tab-capture',
      // Helpers Chrome would otherwise start again in every profile.
      '--disable-default-apps', '--disable-component-extensions-with-background-pages',
      '--disk-cache-size=52428800', '--media-cache-size=20971520',
      '--disable-features=SkiaGraphite,CalculateNativeWinOcclusion,Translate,OptimizationGuideOnDeviceModel,OptimizationGuideModelDownloading,OptimizationHints,MediaRouter,GlobalMediaControls',
      ...(process.env.MM_FLAGS?.split(/ (?=--)/) ?? []),
    ]
  }

  /** Reads the cookies of a profile without any window. Only while our Chrome is not running, as both need the same folder. */
  async quietCookies(profile: string): Promise<any[]> {
    await this.unlocked()
    const port = await freePort()
    const child = spawn(this.path, [...this.flags(profile), '--headless=new', `--remote-debugging-port=${port}`, '--disable-sync', '--disable-extensions', 'about:blank'], { stdio: 'ignore' })
    try {
      for (let i = 0; i < 60; i++) {
        await sleep(150)
        const pages = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(1000) }).then((r) => r.json(), () => null) as { type: string; webSocketDebuggerUrl: string }[] | null
        const page = pages?.find((p) => p.type === 'page')
        if (!page) continue
        const socket = new WebSocket(page.webSocketDebuggerUrl)
        return await new Promise<any[]>((done, fail) => {
          setTimeout(() => fail(new Error('Profil tidak terbaca')), 8000).unref()
          socket.onopen = () => socket.send('{"id":1,"method":"Network.getAllCookies"}')
          socket.onmessage = (e) => {
            const m = JSON.parse(String(e.data))
            if (m.id !== 1) return
            socket.send('{"id":2,"method":"Browser.close"}')
            done(m.result?.cookies ?? [])
          }
          socket.onerror = () => fail(new Error('Profil tidak terbaca'))
        })
      }
      throw new Error('Profil tidak terbaca')
    } finally {
      for (let i = 0; i < 40 && child.exitCode === null; i++) await sleep(100)
      if (child.exitCode === null) child.kill()
      await this.unlocked()
    }
  }

  private openProfile(profile: string, url: string) {
    spawn(this.path, [...this.flags(profile), url], { detached: true, stdio: 'ignore' }).unref()
  }

  /** Gives a new profile its name before Chrome first sees it, and points a closed one at its proxy, if any. */
  prepareProfile(profile: string, name: string, proxyPort?: number) {
    const dir = join(this.userData, profile), file = join(dir, 'Preferences')
    const fresh = !existsSync(file)
    if (fresh) mkdirSync(dir, { recursive: true })
    const prefs = fresh ? { profile: { name, using_default_name: false } } as Record<string, any> : JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>
    const server = proxyPort ? `http://127.0.0.1:${proxyPort}` : undefined
    // Without a place of its own a window copies the last one, and that is a minimised one of ours.
    const placed = !!prefs.browser?.window_placement
    if (!placed) prefs.browser = { ...prefs.browser, window_placement: { left: 60, top: 40, right: 1260, bottom: 800, maximized: false, work_area_left: 0, work_area_top: 0, work_area_right: 1366, work_area_bottom: 728 } }
    if (!fresh && placed && prefs.proxy?.server === server) return
    if (server) {
      prefs.proxy = { mode: 'fixed_servers', server }
      // Calls would otherwise reveal the computer's own address.
      prefs.webrtc = { ...prefs.webrtc, ip_handling_policy: 'disable_non_proxied_udp' }
    } else {
      delete prefs.proxy
      if (prefs.webrtc) delete prefs.webrtc.ip_handling_policy
    }
    writeFileSync(file, JSON.stringify(prefs))
  }

  private connect(url: string): Promise<void> {
    return new Promise((done, fail) => {
      const socket = new WebSocket(url)
      socket.onerror = () => fail(new Error('Sambungan ke Chrome gagal'))
      socket.onmessage = (e) => this.receive(JSON.parse(String(e.data)) as Reply)
      socket.onclose = () => {
        if (this.socket !== socket) return
        this.socket = null
        for (const id of this.own) this.targets.delete(id)
        this.own.clear()
        this.sessions.clear()
        this.pageOf.clear()
        this.ears.clear()
        for (const w of this.waiting.values()) { clearTimeout(w.timer); w.fail(new Error('Chrome ditutup')) }
        this.waiting.clear()
        this.onChange('gone')
      }
      socket.onopen = () => {
        this.socket = socket
        this.send('Target.setDiscoverTargets', { discover: true, filter: [{ type: 'page' }] }).then(() => done(), fail)
      }
    })
  }

  private receive(m: Reply) {
    if (m.id !== undefined) {
      const w = this.waiting.get(m.id)
      if (!w) return
      this.waiting.delete(m.id)
      clearTimeout(w.timer)
      if (m.error) w.fail(new Error(m.error.message))
      else w.done(m.result)
      return
    }
    if (m.method === 'Browser.downloadWillBegin' || m.method === 'Browser.downloadProgress') return this.onDownload(m.method, m.params)
    if (m.sessionId && m.method) {
      const page = this.pageOf.get(m.sessionId)
      if (page) this.onPage(page, m.method, m.params)
      return
    }
    if (m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') {
      const info = m.params.targetInfo as Target
      if (info.type !== 'page') return
      this.own.add(info.targetId)
      this.targets.set(info.targetId, info)
      this.onChange('targets', info)
    } else if (m.method === 'Target.targetDestroyed') {
      const gone = this.targets.get(m.params.targetId)
      this.targets.delete(m.params.targetId)
      this.own.delete(m.params.targetId)
      this.sessions.delete(m.params.targetId)
      this.ears.delete(m.params.targetId)
      this.answers.delete(m.params.targetId)
      if (gone) this.onChange('targets', gone)
    } else if (m.method === 'Target.detachedFromTarget') {
      this.sessions.delete(m.params.targetId)
    }
  }

  /** What Chrome tells of downloads, where it was asked to; see downloads.ts. */
  onDownload: (method: string, params: any) => void = () => {}

  /** What a page reports by itself; null stops listening. */
  listen(targetId: string, ear: ((method: string, params: any) => void) | null) {
    const { ears } = this.has(targetId) ?? this
    if (ear) ears.set(targetId, ear)
    else ears.delete(targetId)
  }
  /** Who answers when a page asks for files, so that no window to pick them in comes up. `picking`: pages where the panel does. */
  private choosers = new Map<string, (p: { backendNodeId?: number; mode: string }) => void>()
  readonly picking = new Set<string>()
  async chooser(targetId: string, take: ((p: { backendNodeId?: number; mode: string }) => void) | null) {
    const { choosers } = this.has(targetId) ?? this
    if (take) choosers.set(targetId, take)
    else choosers.delete(targetId)
    if (take || !this.picking.has(targetId)) await this.page(targetId, 'Page.setInterceptFileChooserDialog', { enabled: !!take })
  }
  /** Pages the program works on while the user looks at them: a question the page itself puts up is answered at once. */
  readonly answers = new Set<string>()
  /** Addresses a page wanted to open in a new tab; see page/popup.js. */
  onHanded: (targetId: string, url: string) => void = () => {}
  private onPage(targetId: string, method: string, params: any) {
    if (method === 'Page.fileChooserOpened' && this.choosers.has(targetId)) return this.choosers.get(targetId)!(params)
    if (method === 'Fetch.requestPaused') return void this.shared.paused(this, targetId, params)
    if (method === 'Page.javascriptDialogOpening' && params.type === 'prompt' && params.message.startsWith(HANDED)) {
      void this.page(targetId, 'Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
      this.onHanded(targetId, params.message.slice(HANDED.length))
    } else if (method === 'Page.javascriptDialogOpening' && this.answers.has(targetId)) {
      // Left standing, it would hold up the page and with that everything else in its window.
      const accept = params.type === 'alert' || params.type === 'beforeunload'
      void this.page(targetId, 'Page.handleJavaScriptDialog', { accept }).catch(() => {})
    } else if (method === 'Target.attachedToTarget') this.workers.get(targetId)?.(params)
    else this.ears.get(targetId)?.(method, params)
  }

  send(method: string, params: object = {}, sessionId?: string, timeout = 10_000): Promise<any> {
    return new Promise((done, fail) => {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return fail(new Error('Chrome belum berjalan'))
      const id = ++this.nextId
      const timer = setTimeout(() => { this.waiting.delete(id); fail(new Error(`${method}: tidak ada jawaban`)) }, timeout)
      this.waiting.set(id, { done, fail, timer })
      this.socket.send(JSON.stringify({ id, method, params, sessionId }))
    })
  }

  /** Sends to one page, attaching to it the first time. */
  async page(targetId: string, method: string, params: object = {}, timeout?: number): Promise<any> {
    const other = this.has(targetId)
    if (other) return other.page(targetId, method, params, timeout)
    let session = this.sessions.get(targetId)
    if (!session) {
      session = this.send('Target.attachToTarget', { targetId, flatten: true }).then((r) => { this.pageOf.set(r.sessionId, targetId); return r.sessionId as string })
      this.sessions.set(targetId, session)
      session.catch(() => this.sessions.delete(targetId))
    }
    return this.send(method, params, await session, timeout)
  }

  /** Waits for a worker of that name to appear in the page while `start` runs, and gives a way to talk to it. */
  async worker(targetId: string, name: string, start: () => Promise<unknown>): Promise<string> {
    let found = (_: string) => {}
    const session = new Promise<string>((done) => { found = done })
    this.workers.set(targetId, (p) => { if (p.targetInfo.title === name) found(p.sessionId) })
    try {
      await this.page(targetId, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
      await start()
      return await Promise.race([session, sleep(4000).then(() => { throw new Error('worker') })])
    } finally { this.workers.delete(targetId) }
  }
  private workers = new Map<string, (p: any) => void>()

  /** Runs one of the page scripts, which all answer with a JSON string. */
  async run<T>(targetId: string, script: string, ...args: unknown[]): Promise<T | null> {
    const expression = `${script}(${args.map((a) => JSON.stringify(a)).join(',')})`
    const reply = await this.page(targetId, 'Runtime.evaluate', { expression, returnByValue: true })
    if (reply.exceptionDetails || typeof reply.result?.value !== 'string') return null
    return JSON.parse(reply.result.value) as T
  }

  /** Closes a page and waits until it is really gone. */
  async closePage(targetId: string): Promise<void> {
    const other = this.has(targetId)
    if (other) return other.closePage(targetId)
    this.sessions.delete(targetId)
    await this.send('Target.closeTarget', { targetId }).catch(() => {})
    for (let i = 0; i < 40 && this.running; i++) {
      const alive = await this.send('Target.getTargetInfo', { targetId }).then(() => true, () => false)
      if (!alive) break
      await sleep(50)
    }
    await sleep(300) // its process lets go a moment later
  }

  async minimized(targetId: string): Promise<boolean> {
    const { bounds } = await this.send('Browser.getWindowForTarget', { targetId })
    return bounds.windowState === 'minimized'
  }

  async minimize(targetId: string) {
    const { windowId } = await this.send('Browser.getWindowForTarget', { targetId })
    await this.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } })
  }

  async show(targetId: string) {
    const { windowId, bounds } = await this.send('Browser.getWindowForTarget', { targetId })
    if (bounds.windowState === 'minimized') await this.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } })
    await this.send('Target.activateTarget', { targetId })
  }
}
