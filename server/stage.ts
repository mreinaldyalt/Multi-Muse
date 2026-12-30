import { sleep } from './chrome.ts'
import type { Live, Manager } from './manager.ts'

/** Where Muse goes in the panel's window, in CSS pixels, with what is needed to turn them into the screen's. */
export type Spot = { x: number; y: number; w: number; h: number; scale: number; innerW: number; innerH: number; focus: boolean }
const number = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(-20_000, Math.min(20_000, Number(v))) : 0)
export const spot = (b: Record<string, unknown>): Spot => ({
  x: number(b.x), y: number(b.y), w: number(b.w), h: number(b.h), scale: Math.max(0.5, Math.min(5, number(b.scale) || 1)),
  innerW: number(b.innerW), innerH: number(b.innerH), focus: b.focus === true,
})
/** What a window has around its page: the border on three sides, and what is above the page. */
export const frame = (outerW: number, outerH: number, innerW: number, innerH: number): [border: number, above: number] => {
  const border = Math.max(0, Math.round((outerW - innerW) / 2))
  return [border, Math.max(0, Math.round(outerH - innerH - border))]
}

/** Shows an account's own Chrome window inside the panel's window, so it is as quick as Chrome itself. */
export class Stage {
  private m: Manager
  private on: { id: string; live: Live } | null = null
  private turn = 0
  /** What was asked for last. It may still be on its way, and can be left before it came. */
  private wanted = ''
  private around = frame(1022, 1142, 1000, 1000)

  private web: () => Promise<Live>

  /** `web` gives the window of the browser, which goes by the name 'web' here. */
  constructor(m: Manager, web: () => Promise<Live>) { this.m = m; this.web = web }

  shows(id: string) { return this.on?.id === id && this.m.live.get(id) === this.on.live }

  /** Leaves what the panel itself has to show on top of Muse open: left, top, width, height and corner, in its pixels. */
  holes(list: unknown, scale: number) {
    const all = (Array.isArray(list) ? list : []).slice(0, 6).map((h) => (Array.isArray(h) ? h : []).slice(0, 5).map((v) => Math.round(number(v) * scale))).filter((h) => h.length === 5 && h[2] > 0 && h[3] > 0)
    void this.m.chrome.window(`holes ${all.flat().join()}`)
  }

  async place(id: string, s: Spot) {
    const turn = ++this.turn, { chrome } = this.m
    this.wanted = id
    const live = await (id === 'web' ? this.web() : this.m.openScreen(id))
    if (turn !== this.turn) return
    if (!live.space) throw new Error('Akun ini sedang terbuka di jendela Chrome')
    if (this.on?.live !== live) {
      this.rest()
      this.on = { id, live }
      live.viewed = 1
      const left = () => this.on?.live !== live
      await chrome.page(live.tab, 'Emulation.clearDeviceMetricsOverride')
      await this.m.emulate(live, true)
      if (left()) return
      // Still hidden, but no longer minimised: Windows itself would only bring back its little stub.
      const { windowId, bounds } = await chrome.send('Browser.getWindowForTarget', { targetId: live.tab })
      if (left()) return
      if (bounds.windowState !== 'normal') await chrome.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } })
    }
    let seen = ''
    const at = [s.x, s.y, s.w, s.h, s.innerW, s.innerH].map((v) => Math.round(v * s.scale))
    for (let i = 0; i < 12 && turn === this.turn; i++) {
      const show = () => chrome.window(`show ${live.tab} ${[...at, ...this.around].join()}`, 'shown ' + live.tab)
      let outer = await show()
      if (!outer && turn === this.turn) {
        // On a busy computer the helper can have missed this window when it was new.
        await chrome.nameWindow(live.tab)
        if (turn !== this.turn) return
        outer = await show()
      }
      if (turn !== this.turn) return
      if (!outer) throw new Error('Jendela Muse tidak bisa ditempatkan di panel')
      if (i === 0 && s.focus && turn === this.turn) await chrome.page(live.tab, 'Page.bringToFront').catch(() => {})
      await sleep(i ? 150 : 60)
      const r = await chrome.page(live.tab, 'Runtime.evaluate', { expression: 'JSON.stringify([innerWidth*devicePixelRatio,innerHeight*devicePixelRatio])', returnByValue: true })
      const [w, h] = JSON.parse(r.result.value) as number[]
      const now = frame(Number(outer[0]), Number(outer[1]), w, h)
      if (now.every((n, k) => Math.abs(n - this.around[k]) <= 1)) break
      // A bar came or went above the page, or this computer has other borders. On a busy one the page can still have its size of
      // before: tabs and address bar are always there, so less than that is not a measure, and any other has to be seen twice.
      if (now[0] < 60 && now[1] > 40 * s.scale && now[1] < 400) { if (now.join() === seen) this.around = now; seen = now.join() }
    }
    if (turn !== this.turn) return
    // Two frames on, what is in the window is the page at this size and nothing black is left.
    await chrome.page(live.tab, 'Runtime.evaluate', { expression: 'new Promise((r)=>{setTimeout(r,500);requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,20)))})', awaitPromise: true }).catch(() => {})
    if (turn !== this.turn) return
    void chrome.window('bare ' + live.tab)
    live.minimized = false
  }

  private rest() {
    if (!this.on) return
    const { live } = this.on
    live.viewed = 0
    live.awakeAt = live.minimizedAt = Date.now()
    live.minimized = true
    this.on = null
  }

  leave(id?: string) {
    if (id && this.wanted !== id && this.on?.id !== id) return
    // Something else that was asked for since still comes.
    if (!id || this.wanted === id) { this.turn++; this.wanted = '' }
    this.rest()
    void this.m.chrome.window('hide')
  }

  private need(id: string) {
    if (!this.on || this.on.id !== id) throw new Error('Akun ini belum tampil di panel')
    return this.on.live
  }

  async go(id: string, to: string) {
    const live = this.need(id), { chrome } = this.m
    if (to === 'reload') return void await chrome.page(live.tab, 'Page.reload')
    if (to === 'home') {
      await chrome.send('Target.activateTarget', { targetId: live.tab })
      return void await chrome.page(live.tab, 'Page.navigate', { url: this.m.muse })
    }
    const { currentIndex, entries } = await chrome.page(live.tab, 'Page.getNavigationHistory') as { currentIndex: number; entries: { id: number; url: string }[] }
    const entry = entries[currentIndex + (to === 'back' ? -1 : 1)]
    if (entry && entry.url !== 'about:blank') await chrome.page(live.tab, 'Page.navigateToHistoryEntry', { entryId: entry.id })
  }

  async tab(id: string, tab: string, close: boolean) {
    const live = this.need(id), { chrome } = this.m
    if (!this.m.pagesOf(live.context).some((p) => p.targetId === tab)) return
    if (close && tab !== live.tab) await chrome.closePage(tab)
    await chrome.send('Target.activateTarget', { targetId: close ? live.tab : tab })
  }
}
