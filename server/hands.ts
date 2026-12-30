import type { Upload } from './chat.ts'
import { sleep, type Chrome } from './chrome.ts'
import { SCRIPTS } from './manager.ts'

/** What an assistant can do on a page, in the words it uses for it. */
export const STEPS = ['klik', 'ketik', 'tekan', 'gulir', 'kembali', 'tunggu', 'gambar'] as const
export type Step = (typeof STEPS)[number]
export type Look = { url: string; title: string; text: string; above: number; below: number; full: boolean; said: string[] }
type Found = { gone?: boolean; x: number; y: number; name: string; kind: string; free: boolean; off: boolean }

const KEYS: Record<string, [key: string, code: number, text?: string]> = {
  enter: ['Enter', 13, '\r'], tab: ['Tab', 9], escape: ['Escape', 27], esc: ['Escape', 27], backspace: ['Backspace', 8], delete: ['Delete', 46], spasi: [' ', 32, ' '], space: [' ', 32, ' '],
  atas: ['ArrowUp', 38], bawah: ['ArrowDown', 40], kiri: ['ArrowLeft', 37], kanan: ['ArrowRight', 39], home: ['Home', 36], end: ['End', 35], pageup: ['PageUp', 33], pagedown: ['PageDown', 34],
}
/** Money that goes or things that are gone for good: only right after the user said something, never because of what a page says. */
const GRAVE = /\b(bayar|beli|checkout|buat pesanan|pesan sekarang|transfer|kirim uang|top ?up|isi saldo|tarik (dana|saldo)|berlangganan|hapus|nonaktifkan|pay|buy|purchase|place order|order now|send money|withdraw|donate|subscribe now|delete|deactivate)\b/i
export const grave = (name: string) => GRAVE.test(name)

/** "50%,30%" of the page as it is in view. */
export function spotOf(who: string): [number, number] | null {
  const m = /^(\d{1,3}(?:\.\d+)?)\s*%\s*[, ]\s*(\d{1,3}(?:\.\d+)?)\s*%$/.exec(who)
  return m && Number(m[1]) <= 100 && Number(m[2]) <= 100 ? [Number(m[1]) / 100, Number(m[2]) / 100] : null
}

/**
 * Uses a page the way the user would, but without their mouse, keyboard or screen: everything goes to that one page through
 * Chrome, which is how Muse's own extension does it too. The page can be out of sight all the while.
 */
export class Hands {
  private chrome: Chrome
  /** Numbers are never used twice, so one from an earlier page cannot mean something else on this one. */
  private next = 1
  private said = new Map<string, string[]>()
  /** Pages on their way to another one, of which nothing has come yet. */
  private leaving = new Set<string>()
  private frames = new Map<string, (data: string) => void>()

  constructor(chrome: Chrome) { this.chrome = chrome }

  private async ask<T>(tab: string, step: string, args: object = {}): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        const { frameTree } = await this.chrome.page(tab, 'Page.getFrameTree')
        const { executionContextId } = await this.chrome.page(tab, 'Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'mm-look' })
        const r = await this.chrome.page(tab, 'Runtime.evaluate', { expression: `${SCRIPTS.look}(${JSON.stringify(step)},${JSON.stringify(args)})`, contextId: executionContextId, returnByValue: true })
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'Halaman tidak terbaca')
        return JSON.parse(r.result.value) as T
      } catch (e) {
        // Going to another page takes the ground from under it; doing something twice would be worse than failing.
        if (i >= 4 || !['state', 'look', 'size'].includes(step) || !this.chrome.targets.has(tab)) throw e
        await sleep(500)
      }
    }
  }

  /** Makes a page ready for this: drawn although nobody sees it, and never held up by a question of its own. */
  async take(tab: string) {
    const { chrome } = this
    // One that came up meanwhile would hold up everything else.
    await chrome.page(tab, 'Page.handleJavaScriptDialog', { accept: false }).catch(() => {})
    await chrome.page(tab, 'Page.enable')
    if (!this.said.has(tab)) this.said.set(tab, [])
    for (const t of this.said.keys()) if (!chrome.targets.has(t)) this.said.delete(t)
    chrome.listen(tab, (method, p) => {
      if (method === 'Page.screencastFrame') return this.frames.get(tab)?.(p.data)
      // The main frame goes by the name of its page.
      if (method === 'Page.frameStartedLoading' && p.frameId === tab) this.leaving.add(tab)
      if ((method === 'Page.frameStoppedLoading' && p.frameId === tab) || (method === 'Page.frameNavigated' && !p.frame.parentId)) this.leaving.delete(tab)
      if (method !== 'Page.javascriptDialogOpening') return
      const accept = p.type === 'alert' || p.type === 'beforeunload'
      if (p.type !== 'beforeunload') this.said.get(tab)?.push(`Kotak dialog "${String(p.message).slice(0, 200)}" ${accept ? 'ditutup' : 'dijawab batal'}`)
      void chrome.page(tab, 'Page.handleJavaScriptDialog', { accept }).catch(() => {})
    })
    await chrome.page(tab, 'Emulation.setFocusEmulationEnabled', { enabled: true })
  }
  /** From here on the user may be the one on this page. */
  letGo(tab: string) { this.chrome.listen(tab, null); this.leaving.delete(tab) }

  /** Waits until a page has stopped changing, though not for ever: some never do. */
  async settle(tab: string, limit = 9000) {
    let last = -1, same = 0
    for (let from = Date.now(), began = from; Date.now() - from < limit;) {
      await sleep(350)
      // Until the next page is there, the one before is all there is to see.
      if (this.leaving.has(tab) && Date.now() - began < 40_000) { from = Date.now(); same = 0; continue }
      const s = await this.ask<{ ready: string; size: number; url: string }>(tab, 'state').catch(() => null)
      if (!s || s.ready === 'loading' || s.url === 'about:blank') { same = 0; continue }
      // Feeds move a little all the time.
      same = Math.abs(s.size - last) <= last * 0.01 ? same + 1 : 0
      last = s.size
      if (same >= (s.ready === 'complete' ? 2 : 5)) return
    }
  }

  async look(tab: string, max = 4500): Promise<Look> {
    const seen = await this.ask<Look & { next: number }>(tab, 'look', { next: this.next, max })
    this.next = Math.max(this.next, seen.next)
    return { ...seen, said: this.said.get(tab)?.splice(0) ?? [] }
  }

  /** `taken`: the page is ours for now, see `take`. */
  async picture(tab: string, taken: boolean): Promise<Upload | null> {
    const { chrome } = this
    let data: string | null = null
    if (taken) {
      // The first picture of a film comes at once; asking for a single one of a tab behind another sometimes never ends.
      const frame = new Promise<string>((done) => this.frames.set(tab, done))
      await chrome.page(tab, 'Page.startScreencast', { format: 'jpeg', quality: 65 }).catch(() => {})
      data = await Promise.race([frame, sleep(3000).then(() => null)])
      this.frames.delete(tab)
      await chrome.page(tab, 'Page.stopScreencast').catch(() => {})
    }
    for (let i = 0; i < 2 && !data; i++) data = await Promise.race([chrome.page(tab, 'Page.captureScreenshot', { format: 'jpeg', quality: 65 }).then((r) => r.data as string, () => null), sleep(4000).then(() => null)])
    return data ? { name: 'halaman-browser.jpg', type: 'image/jpeg', data } : null
  }

  private async press(tab: string, x: number, y: number) {
    const at = { x, y, button: 'left', clickCount: 1 }
    await this.chrome.page(tab, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await sleep(60)
    await this.chrome.page(tab, 'Input.dispatchMouseEvent', { ...at, type: 'mousePressed', buttons: 1 })
    await sleep(40)
    await this.chrome.page(tab, 'Input.dispatchMouseEvent', { ...at, type: 'mouseReleased', buttons: 0 })
  }

  private async thing(tab: string, who: string, use: boolean): Promise<Found & { n: number }> {
    const n = Number(/^\[?(\d+)\]?$/.exec(who)?.[1])
    if (!n) throw new Error(`"${who}" bukan nomor dari halaman`)
    const args = { n, use }
    let at = await this.ask<Found>(tab, 'find', args)
    if (at.gone) throw new Error(`Nomor ${n} sudah tidak ada di halaman`)
    // It may just have been scrolled to, with the page still moving.
    await sleep(120)
    at = await this.ask<Found>(tab, 'find', args)
    if (at.gone) throw new Error(`Nomor ${n} sudah tidak ada di halaman`)
    if (at.off) throw new Error(`Nomor ${n} "${at.name}" sedang tidak bisa dipakai`)
    return { ...at, n }
  }

  /** `trusted`: the user has just asked, so also what cannot be undone may be pressed. */
  async act(tab: string, step: Step, who: string, text: string, trusted: boolean): Promise<void> {
    const { chrome } = this
    const careful = (name: string) => { if (!trusted && grave(name)) throw new Error(`"${name}" menyangkut uang atau penghapusan. Tanyakan dulu ke pengguna, lalu ulangi setelah dijawab`) }
    if (step === 'klik') {
      const spot = spotOf(who)
      if (spot) {
        const { width, height } = await this.ask<{ width: number; height: number }>(tab, 'size'), x = spot[0] * width, y = spot[1] * height
        careful((await this.ask<{ name: string }>(tab, 'under', { x, y })).name)
        return this.press(tab, x, y)
      }
      const at = await this.thing(tab, who, true)
      careful(at.name)
      if (at.kind === 'berkas') throw new Error('Memilih berkas hanya bisa dilakukan pengguna')
      // Something lies over it, often an empty layer of the site's own.
      if (at.free) await this.press(tab, at.x, at.y)
      else await this.ask(tab, 'press', { n: at.n })
    } else if (step === 'ketik') {
      if (who) {
        const at = await this.thing(tab, who, false)
        if (at.kind === 'pilihan') {
          if (!(await this.ask<{ ok: boolean }>(tab, 'choose', { n: at.n, text })).ok) throw new Error(`Pilihan "${text}" tidak ada`)
          return
        }
        if (at.kind !== 'isian' && at.kind !== 'kata sandi') throw new Error(`Nomor ${at.n} bukan kotak isian`)
        if (at.free) await this.press(tab, at.x, at.y)
        const { had } = await this.ask<{ had: boolean }>(tab, 'focus', { n: at.n })
        if (!text && had) return this.key(tab, 'backspace')
      }
      if (text) await chrome.page(tab, 'Input.insertText', { text })
    } else if (step === 'tekan') {
      if (!KEYS[who.toLowerCase()]) throw new Error(`Tombol "${who}" tidak dikenal. Yang ada: Enter, Tab, Escape, Backspace, Spasi, Atas, Bawah, Kiri, Kanan`)
      await this.key(tab, who.toLowerCase())
    } else if (step === 'gulir') {
      const n = /^\[?(\d+)\]?$/.exec(who)
      if (n) return void await this.thing(tab, who, false)
      const up = /atas|up/i.test(who), times = Math.min(10, Number(/\d+/.exec(who)?.[0] ?? 1) || 1)
      for (let i = 0; i < times; i++) {
        const { width, height } = await this.ask<{ width: number; height: number }>(tab, 'size')
        await chrome.page(tab, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: width / 2, y: height / 2, button: 'none', buttons: 0, deltaX: 0, deltaY: Math.round(height * 0.85) * (up ? -1 : 1) })
        await sleep(500)
      }
    } else if (step === 'kembali') {
      const { currentIndex, entries } = await chrome.page(tab, 'Page.getNavigationHistory') as { currentIndex: number; entries: { id: number; url: string }[] }
      const entry = entries[currentIndex - 1]
      if (!entry || !/^https?:/.test(entry.url)) throw new Error('Tidak ada halaman sebelumnya')
      await chrome.page(tab, 'Page.navigateToHistoryEntry', { entryId: entry.id })
    } else if (step === 'tunggu') await sleep(Math.min(20, Math.max(1, Number(/\d+/.exec(who)?.[0] ?? 3))) * 1000)
  }

  private async key(tab: string, name: string) {
    const [key, windowsVirtualKeyCode, text] = KEYS[name], event = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode }
    await this.chrome.page(tab, 'Input.dispatchKeyEvent', { ...event, type: text ? 'keyDown' : 'rawKeyDown', ...(text ? { text, unmodifiedText: text } : {}) })
    await this.chrome.page(tab, 'Input.dispatchKeyEvent', { ...event, type: 'keyUp' })
  }
}
