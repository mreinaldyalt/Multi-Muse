import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { join } from 'node:path'
import { attach, type Upload } from './chat.ts'
import { sleep } from './chrome.ts'
import { SCRIPTS, type Live, type Manager } from './manager.ts'

type Size = { width: number; height: number; scale: number }
type Screen = { id: string; live: Live; tab: string; viewers: Set<ServerResponse>; chooser?: number; timer?: NodeJS.Timeout; tabs: string; words: string; turn: number; wheel?: Wheel; hands: number; frames: number; read: number; cursor: string; at?: { x: number; y: number }; asking?: boolean; film: boolean; camera?: Camera; rate?: number; away?: boolean }
/** Where a page's film runs: the world that holds the camera and the worker that packs the pictures. */
type Camera = { tab: string; world: number; worker: string }
/** Scrolling still to be done: a turn of the wheel is spread out so the page glides instead of jumping. */
type Wheel = { x: number; y: number; modifiers: number; dx: number; dy: number; busy: number; timer: NodeJS.Timeout }
const FRAME = 1, NEWS = 2, WHOLE = 3, CHANGE = 4

const number = (v: unknown, min: number, max: number, or = min) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Number(v))) : or)
export const size = (w: unknown, h: unknown, s: unknown): Size => ({ width: Math.round(number(w, 320, 3000, 1100)), height: Math.round(number(h, 300, 2400, 800)), scale: number(s, 1, 2, 1) })

/** What the panel may do to a page: the mouse, the keyboard and text, nothing else. */
export function toChrome(e: Record<string, any>): [string, object] | null {
  const modifiers = number(e.mod, 0, 15)
  if (e.t === 'text') return typeof e.text === 'string' && e.text ? ['Input.insertText', { text: e.text.slice(0, 200_000) }] : null
  if (e.t === 'mouse' && ['mouseMoved', 'mousePressed', 'mouseReleased', 'mouseWheel'].includes(e.k)) {
    return ['Input.dispatchMouseEvent', {
      type: e.k, x: number(e.x, 0, 4000), y: number(e.y, 0, 4000), modifiers, button: e.k === 'mouseWheel' ? 'none' : e.down || e.k !== 'mouseMoved' ? 'left' : 'none',
      buttons: e.down ? 1 : 0, clickCount: number(e.n, 0, 3), ...(e.k === 'mouseWheel' ? { deltaX: number(e.dx, -5000, 5000, 0), deltaY: number(e.dy, -5000, 5000, 0) } : {}),
    }]
  }
  if (e.t === 'key' && ['keyDown', 'rawKeyDown', 'keyUp'].includes(e.k)) {
    const text = e.k === 'keyDown' ? String(e.text ?? '').slice(0, 4) : undefined
    return ['Input.dispatchKeyEvent', { type: e.k, key: String(e.key).slice(0, 30), code: String(e.code ?? '').slice(0, 30), windowsVirtualKeyCode: number(e.vk, 0, 255), modifiers, autoRepeat: e.rep === true, ...(text ? { text, unmodifiedText: text } : {}) }]
  }
  return null
}

/** Shows an account's page inside the panel: pictures of it go out, the user's clicks and keys go in. */
export class Screens {
  private m: Manager
  private uploads: string
  private open = new Map<string, Screen>()
  /** Pages that are being filmed, watched or not: starting anew takes longer than resting. */
  private films = new Map<string, Camera>()

  constructor(m: Manager, uploads: string) {
    this.m = m
    this.uploads = uploads
    rmSync(uploads, { recursive: true, force: true })
    m.onPopup = (id, tab) => { const s = this.open.get(id); if (s) void this.turnTo(id, s, tab) }
  }

  shownElsewhere: () => boolean = () => false
  private tell(s: Screen, news: object) { this.write(s, NEWS, Buffer.from(JSON.stringify(news))) }
  private write(s: Screen, kind: number, body: Buffer) {
    const head = Buffer.alloc(5)
    head[0] = kind
    head.writeUInt32LE(body.length, 1)
    for (const v of s.viewers) { v.write(head); v.write(body) }
  }
  private need(id: string) {
    const s = this.open.get(id)
    if (!s) throw new Error('Layar akun ini belum terbuka')
    return s
  }

  /** Keeps the answer open and fills it with pictures until the panel looks away. */
  async watch(id: string, view: Size, film: boolean, res: ServerResponse) {
    let gone = false
    res.on('close', () => { gone = true })
    if (this.shownElsewhere()) throw new Error('Muse tampil di jendela Multi Muse. Halaman ini boleh ditutup')
    const live = await this.m.openScreen(id, view)
    if (gone) { live.awakeAt = Date.now(); return }
    if (!live.space) throw new Error('Akun ini sedang terbuka di jendela Chrome')
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' })
    let s = this.open.get(id)
    if (s?.live !== live) { if (s) this.end(id, s); s = { id, live, tab: live.tab, viewers: new Set(), tabs: '', words: '', turn: 0, hands: 0, frames: 0, read: 0, cursor: '', film: false }; this.open.set(id, s) }
    const screen = s
    screen.viewers.add(res)
    screen.film = film
    screen.away = false
    screen.tabs = screen.words = ''
    live.viewed = screen.viewers.size
    res.on('close', () => {
      screen.viewers.delete(res)
      live.viewed = screen.viewers.size
      live.awakeAt = live.minimizedAt = Date.now()
      if (!screen.viewers.size) this.end(id, screen)
    })
    await this.m.fit(live, view)
    await this.turnTo(id, screen, screen.tab)
    screen.timer ??= setInterval(() => void this.report(id, screen).catch(() => {}), 1000)
    void this.report(id, screen).catch(() => {})
  }

  private end(id: string, s: Screen) {
    clearInterval(s.timer)
    if (s.wheel) clearInterval(s.wheel.timer)
    for (const v of s.viewers) v.end()
    s.viewers.clear()
    if (this.open.get(id) === s) this.open.delete(id)
    this.m.chrome.listen(s.tab, null)
    this.unfilm(s)
    s.turn++
    void this.m.chrome.page(s.tab, 'Page.stopScreencast').catch(() => {})
    this.m.chrome.picking.delete(s.tab)
    void this.m.chrome.page(s.tab, 'Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {})
  }

  private async turnTo(id: string, s: Screen, tab: string) {
    const { chrome } = this.m
    if (tab !== s.tab) {
      chrome.picking.delete(s.tab)
      chrome.listen(s.tab, null)
      await chrome.page(s.tab, 'Page.stopScreencast').catch(() => {})
    }
    this.unfilm(s)
    s.tab = tab
    s.words = ''
    const turn = ++s.turn
    chrome.listen(tab, (method, p) => {
      if (method === 'Page.screencastFrame') {
        s.frames++
        this.write(s, FRAME, Buffer.from(p.data, 'base64'))
        // The next picture is only asked for once this one is on its way, so a slow panel never lags behind.
        const next = () => void chrome.page(tab, 'Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {})
        const full = [...s.viewers].find((v) => v.writableLength > 300_000)
        if (full) full.once('drain', next)
        else next()
      } else if (method === 'Page.fileChooserOpened') {
        s.chooser = p.backendNodeId
        this.tell(s, { choose: p.mode === 'selectMultiple' ? 'many' : 'one' })
      } else if (method === 'Page.javascriptDialogOpening') {
        if (p.type === 'beforeunload') void chrome.page(tab, 'Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
        else this.tell(s, { dialog: { kind: p.type, text: p.message, value: p.defaultPrompt } })
      }
    })
    await chrome.page(tab, 'Page.enable')
    chrome.picking.add(tab)
    await chrome.page(tab, 'Page.setInterceptFileChooserDialog', { enabled: true })
    await this.m.fitTab(s.live, tab)
    if (turn !== s.turn) return
    await chrome.page(tab, 'Page.stopScreencast').catch(() => {})
    await this.pictures(s)
    if (s.film) void this.roll(s, turn)
    await this.report(id, s).catch(() => {})
  }

  private async told(call: Promise<any>): Promise<string> {
    const r = await call
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'film')
    return r.result.value
  }
  /** Speaks to the camera in the page, or to the worker behind it. */
  private camera(c: Camera, expression: string) { return this.told(this.m.chrome.page(c.tab, 'Runtime.evaluate', { expression, contextId: c.world, awaitPromise: true, returnByValue: true, userGesture: true })) }
  private packer(c: Camera, expression: string) { return this.told(this.m.chrome.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, c.worker)) }
  private rest(c: Camera) {
    void this.packer(c, 'mm.hide()').catch(() => {})
    void this.camera(c, 'mm.rate(1)').catch(() => {})
  }
  private unfilm(s: Screen) {
    if (s.camera) this.rest(s.camera)
    s.camera = undefined
  }

  private async film(tab: string, width: number, height: number): Promise<Camera> {
    const { chrome } = this.m, known = this.films.get(tab)
    if (known) {
      const ready = await Promise.all([this.packer(known, 'mm.show()'), this.camera(known, `mm.rate(60,${width},${height})`)]).catch(() => [])
      if (ready[0] === 'ok' && ready[1] === 'live') return known
      this.films.delete(tab)
    }
    const { frameTree } = await chrome.page(tab, 'Page.getFrameTree')
    const { executionContextId } = await chrome.page(tab, 'Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'mm' })
    const camera: Camera = { tab, world: executionContextId, worker: '' }
    camera.worker = await chrome.worker(tab, 'mm-film', () => this.camera(camera, `(${SCRIPTS.video})(${width},${height},${JSON.stringify(SCRIPTS.film)})`))
    // The worker answers before it has read its own code.
    for (let i = 0; await this.packer(camera, 'typeof mm') !== 'object'; i++) {
      if (i > 100) throw new Error('worker')
      await sleep(40)
    }
    for (const old of this.films.keys()) if (!chrome.targets.has(old)) this.films.delete(old)
    this.films.set(tab, camera)
    return camera
  }

  /** Single pictures are heavy to make; as soon as the film runs it takes over, and when it breaks off they come back. */
  private async roll(s: Screen, turn: number) {
    const { chrome } = this.m, { tab } = s
    const { width, height, scale } = s.live.size
    for (let failures = 0; failures < 3 && turn === s.turn;) {
      let running = false
      try {
        const camera = await this.film(tab, Math.round(width * scale), Math.round(height * scale))
        if (turn !== s.turn) { if (s.tab !== tab || !this.open.has(s.id)) this.rest(camera); return }
        s.camera = camera
        s.rate = 60
        while (turn === s.turn) {
          for (const piece of (await this.packer(camera, 'mm.next()')).split(' ')) {
            if (!piece || turn !== s.turn) continue
            if (!running) { running = true; failures = 0; void chrome.page(tab, 'Page.stopScreencast').catch(() => {}) }
            s.frames++
            this.write(s, piece[0] === 'K' ? WHOLE : CHANGE, Buffer.from(piece.slice(1), 'base64'))
          }
          const full = [...s.viewers].find((v) => v.writableLength > 500_000)
          if (full) await Promise.race([new Promise((r) => full.once('drain', r)), sleep(1000)])
        }
        return
      } catch (e) { if (process.env.MM_DEBUG) console.log('film', (e as Error).message)
        // The page was loaded anew, or this computer cannot film it.
        failures++
        if (turn !== s.turn) return
        this.films.delete(tab)
        s.camera = undefined
        if (running) await this.pictures(s).catch(() => {})
        await sleep(400)
      }
    }
  }
  private pictures(s: Screen) {
    const { width, height, scale } = s.live.size
    return this.m.chrome.page(s.tab, 'Page.startScreencast', { format: 'jpeg', quality: 75, maxWidth: Math.ceil(width * scale), maxHeight: Math.ceil(height * scale), everyNthFrame: 1 })
  }

  /** Full speed while someone uses the page, less when it only plays by itself. */
  private pace(s: Screen) {
    const rate = s.away ? 1 : Date.now() - s.hands > 3000 ? 15 : 60
    if (!s.camera || rate === s.rate) return
    s.rate = rate
    void this.camera(s.camera, `mm.rate(${rate})`).catch(() => {})
  }
  /** The panel itself is covered or minimised: hardly anything has to be drawn. */
  away(id: string, away: boolean) {
    const s = this.need(id)
    s.away = away
    if (!away) s.hands = Date.now()
    this.pace(s)
  }

  /** Tells the panel which pages there are, and what the shown one says, for readers that cannot see pictures. */
  private async report(id: string, s: Screen) {
    if (this.m.live.get(id) !== s.live) return this.end(id, s) // closed or put away: the panel asks again
    this.pace(s)
    const pages = this.m.pagesOf(s.live.context)
    if (!pages.some((p) => p.targetId === s.tab)) return this.turnTo(id, s, s.live.tab)
    const tabs = JSON.stringify(pages.map((p) => ({ id: p.targetId, title: p.title || p.url, main: p.targetId === s.live.tab })))
    if (tabs + s.tab !== s.tabs) { s.tabs = tabs + s.tab; this.tell(s, { tabs: JSON.parse(tabs), tab: s.tab }) }
    // Reading a long chat holds the page up, so only when it changed and nobody is scrolling or typing.
    if (s.words && (s.read === s.frames || Date.now() - s.hands < 1500)) return
    s.read = s.frames
    const reply = await this.m.chrome.page(s.tab, 'Runtime.evaluate', { expression: `document.body?document.body.innerText.slice(0,20000):''`, returnByValue: true })
    const words = String(reply.result?.value ?? '')
    if (words !== s.words) { s.words = words; this.tell(s, { words }) }
  }

  async resize(id: string, view: Size) {
    const s = this.need(id)
    await this.m.fit(s.live, view)
    await this.turnTo(id, s, s.tab)
  }

  async input(id: string, events: Record<string, any>[]) {
    const s = this.need(id)
    s.hands = this.m.handsOn = Date.now()
    this.pace(s)
    // Sent in order without waiting for each: Chrome keeps the order, and answers a click only when the page handled it.
    for (const e of events.slice(0, 300)) {
      const call = toChrome(e)
      if (!call) continue
      if (e.t === 'mouse') s.at = call[1] as { x: number; y: number }
      if (e.k === 'mousePressed' && s.wheel) s.wheel.dx = s.wheel.dy = 0 // a click lands on what is seen now
      if (e.k === 'mouseWheel') this.glide(s, call[1] as Wheel & { deltaX: number; deltaY: number })
      else void this.m.chrome.page(s.tab, ...call).catch(() => {})
    }
    if (s.at && !s.wheel) void this.point(s)
  }

  private glide(s: Screen, e: { x: number; y: number; modifiers: number; deltaX: number; deltaY: number }) {
    const { x, y, modifiers } = e
    if (s.wheel) return void Object.assign(s.wheel, { x, y, modifiers, dx: s.wheel.dx + e.deltaX, dy: s.wheel.dy + e.deltaY })
    const w: Wheel = s.wheel = { x, y, modifiers, dx: e.deltaX, dy: e.deltaY, busy: 0, timer: setInterval(() => step(), 15) }
    const part = (left: number) => (Math.abs(left) < 6 ? left : Math.sign(left) * Math.max(6, Math.abs(left) * 0.28))
    const step = () => {
      if (w.busy > 2) return // the page is still at the last ones; what comes meanwhile adds up instead of queueing
      if (!w.dx && !w.dy) {
        clearInterval(w.timer)
        s.wheel = undefined
        return void this.point(s)
      }
      const deltaX = part(w.dx), deltaY = part(w.dy)
      w.dx -= deltaX
      w.dy -= deltaY
      w.busy++
      s.hands = Date.now()
      void this.m.chrome.page(s.tab, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: w.x, y: w.y, modifiers: w.modifiers, button: 'none', buttons: 0, deltaX, deltaY }).catch(() => {}).finally(() => { w.busy-- })
    }
    step()
  }

  /** Tells the panel what the mouse looks like where it is now; one question at a time. */
  private async point(s: Screen) {
    if (s.asking || !s.at) return
    s.asking = true
    const at = s.at
    const expression = `(()=>{const e=document.elementFromPoint(${at.x},${at.y});return e?getComputedStyle(e).cursor+(e.closest('a,button,[role=button]')?'!':''):''})()`
    const reply = await this.m.chrome.page(s.tab, 'Runtime.evaluate', { expression, returnByValue: true }).catch(() => null)
    const found = String(reply?.result?.value ?? '')
    const cursor = /^(pointer|text|grab|grabbing|not-allowed|[a-z]+-resize)/.exec(found)?.[0] ?? (found.endsWith('!') ? 'pointer' : 'default')
    if (cursor !== s.cursor) this.tell(s, { cursor: s.cursor = cursor })
    await sleep(80)
    s.asking = false
    if (s.at !== at && !s.wheel) void this.point(s)
  }

  async copy(id: string): Promise<{ text: string }> {
    const expression = `(()=>{const e=document.activeElement;return e&&/^(TEXTAREA|INPUT)$/.test(e.tagName)&&e.selectionStart!==e.selectionEnd?e.value.slice(e.selectionStart,e.selectionEnd):String(getSelection())})()`
    const reply = await this.m.chrome.page(this.need(id).tab, 'Runtime.evaluate', { expression, returnByValue: true })
    return { text: String(reply.result?.value ?? '') }
  }

  async go(id: string, to: string) {
    const s = this.need(id), { chrome } = this.m
    if (to === 'reload') return void await chrome.page(s.tab, 'Page.reload')
    if (to === 'home') {
      await this.turnTo(id, s, s.live.tab)
      return void await chrome.page(s.tab, 'Page.navigate', { url: this.m.muse })
    }
    const { currentIndex, entries } = await chrome.page(s.tab, 'Page.getNavigationHistory') as { currentIndex: number; entries: { id: number; url: string }[] }
    const entry = entries[currentIndex + (to === 'back' ? -1 : 1)]
    if (entry && entry.url !== 'about:blank') await chrome.page(s.tab, 'Page.navigateToHistoryEntry', { entryId: entry.id })
  }

  async tab(id: string, tab: string, close: boolean) {
    const s = this.need(id)
    if (!this.m.pagesOf(s.live.context).some((p) => p.targetId === tab)) return
    if (close) {
      if (tab === s.live.tab) return
      if (tab === s.tab) await this.turnTo(id, s, s.live.tab)
      await this.m.chrome.closePage(tab)
    } else await this.turnTo(id, s, tab)
  }

  async answer(id: string, accept: boolean, promptText?: string) {
    await this.m.chrome.page(this.need(id).tab, 'Page.handleJavaScriptDialog', { accept, promptText })
  }

  /** Files the user picked, dropped or pasted: into the field the page asked for, else onto the message. */
  async files(id: string, files: Upload[], asked: boolean) {
    const s = this.need(id), node = s.chooser
    if (asked && node) {
      s.chooser = undefined
      if (!files.length) return
      const dir = join(this.uploads, randomBytes(6).toString('hex'))
      mkdirSync(dir, { recursive: true })
      const paths = files.map((f, i) => {
        const path = join(dir, f.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').slice(-120) || `berkas-${i}`)
        writeFileSync(path, Buffer.from(f.data, 'base64'))
        return path
      })
      await this.m.chrome.page(s.tab, 'DOM.setFileInputFiles', { files: paths, backendNodeId: node })
      // Read by the page when it uploads, which may take a while.
      setTimeout(() => rmSync(dir, { recursive: true, force: true }), 15 * 60_000).unref()
      return
    }
    for (const f of files) {
      const done = await attach(this.m, s.live, f, () => !this.open.has(id))
      if ('state' in done) throw new Error(String((done as { reason?: string }).reason ?? 'Dibatalkan'))
      await sleep(200)
    }
  }
}
