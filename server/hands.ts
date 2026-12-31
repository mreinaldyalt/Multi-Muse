import type { Upload } from './chat.ts'
import { sleep, type Chrome } from './chrome.ts'
import { Fault } from './fault.ts'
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
const GRAVE = /\b(bayar|beli|checkout|buat pesanan|pesan sekarang|(?<!\b(?:file|data|berkas) )transfer(?! (?:file|data|berkas)\b)|kirim uang|top ?up|isi saldo|tarik (dana|saldo)|berlangganan|hapus|nonaktifkan|pay|buy|purchase|place order|order now|send money|withdraw|donate|subscribe now|delete|deactivate)\b/i
export const grave = (name: string) => GRAVE.test(name)

/** "50%,30%" of the page as it is in view. */
export function spotOf(who: string): [number, number] | null {
  const m = /^(\d{1,3}(?:\.\d+)?)\s*%\s*[, ]\s*(\d{1,3}(?:\.\d+)?)\s*%$/.exec(who)
  return m && Number(m[1]) <= 100 && Number(m[2]) <= 100 ? [Number(m[1]) / 100, Number(m[2]) / 100] : null
}

/** The numbers of what is called this: by the whole name, or else by a part of it. */
export function byName(text: string, name: string): number[] {
  const all = [...text.matchAll(/\[(\d+)\] [a-z ]+ "([^"]*)"/g)].map((m) => ({ n: Number(m[1]), name: m[2].toLowerCase() })), w = name.toLowerCase()
  const whole = all.filter((x) => x.name === w)
  return [...new Set((whole.length ? whole : all.filter((x) => x.name.includes(w))).map((x) => x.n))]
}

/** Whether it is still the same thing. Counters go up and names are cut off at different lengths. */
export function sameName(a: string, b: string): boolean {
  const [x, y] = [a, b].map((t) => t.toLowerCase().replace(/[\d…]+/g, ' ').replace(/\s+/g, ' ').trim())
  return !x || !y || x.includes(y) || y.includes(x)
}

/** What came and what went, line by line, or all of it when that is hardly more. */
export function changes(was: string[], now: string[]): string {
  const less = (a: string[], b: string[]) => { const left = new Map<string, number>(); for (const l of b) left.set(l, (left.get(l) ?? 0) + 1); return a.filter((l) => { const n = left.get(l) ?? 0; if (n) left.set(l, n - 1); return !n }) }
  const came = less(now, was), went = less(was, now), all = now.join('\n')
  if (!came.length && !went.length) return '(tidak ada yang berubah sejak tadi)'
  const again = new Set(came.map((l) => /^\[\d+\]/.exec(l)?.[0]))
  const text = ['(sama seperti tadi, kecuali:)', ...came.map((l) => '+ ' + l), ...went.filter((l) => !again.has(/^\[\d+\]/.exec(l)?.[0] ?? '-')).map((l) => '- ' + (/^\[\d+\]/.exec(l)?.[0] ?? (l.length > 60 ? l.slice(0, 60) + '…' : l)))].join('\n')
  return text.length < all.length * 0.6 ? text : all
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

  /** What a page wants files for, until it gets them. */
  private asked = new Map<string, { node: number; many: boolean }>()
  /** What there is to choose from, in words. */
  offer: () => string = () => ''

  constructor(chrome: Chrome) { this.chrome = chrome }

  /** While an assistant is on a page, that page asks it for files, and not the user with a window of Windows. */
  async asking<T>(tab: string, work: () => Promise<T>): Promise<T> {
    if (!this.said.has(tab)) this.said.set(tab, [])
    for (const t of this.asked.keys()) if (!this.chrome.targets.has(t)) this.asked.delete(t)
    await this.chrome.chooser(tab, (p) => {
      if (!p.backendNodeId) return
      this.asked.set(tab, { node: p.backendNodeId, many: p.mode === 'selectMultiple' })
      this.said.get(tab)?.push(`Halaman meminta berkas. Jawab dengan MM> unggah | NAMA BERKAS. ${this.offer()}`)
    })
    try { return await work() } finally { await this.chrome.chooser(tab, null).catch(() => {}) }
  }

  /** Gives files to the page: to what asked for them, to what is pressed for it now, or to the only place it has for files. */
  async give(tab: string, who: string, files: string[]) {
    const { chrome } = this
    if (who) {
      this.asked.delete(tab)
      const at = await this.thing(tab, who, true)
      if (at.free) await this.press(tab, at.x, at.y)
      else await this.ask(tab, 'press', { n: at.n })
      for (let i = 0; i < 20 && !this.asked.has(tab); i++) await sleep(200)
      if (!this.asked.has(tab)) throw new Error(`Nomor ${at.n} "${at.name}" tidak meminta berkas. Klik dulu sampai halamannya meminta`)
      this.said.get(tab)?.pop()
    }
    let its = this.asked.get(tab)
    if (!its) {
      const { root } = await chrome.page(tab, 'DOM.getDocument', { depth: 0 }), { nodeIds } = await chrome.page(tab, 'DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]:not([disabled])' }) as { nodeIds: number[] }
      if (nodeIds.length !== 1) throw new Error('Halaman belum meminta berkas. Klik dulu tombol unggahnya')
      const { node } = await chrome.page(tab, 'DOM.describeNode', { nodeId: nodeIds[0] }) as { node: { backendNodeId: number; attributes?: string[] } }
      its = { node: node.backendNodeId, many: !!node.attributes?.includes('multiple') }
    }
    if (files.length > 1 && !its.many) throw new Error('Halaman ini hanya menerima satu berkas sekali unggah')
    this.asked.delete(tab)
    await chrome.page(tab, 'DOM.setFileInputFiles', { files, backendNodeId: its.node }).catch(() => { throw new Error('Tempat unggahnya sudah hilang. Klik lagi tombol unggahnya') })
  }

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
    const start = Date.now(), usual = this.offs.get(tab) ?? Infinity
    for (let from = Date.now(), began = from; Date.now() - from < limit;) {
      await sleep(350)
      // Until the next page is there, the one before is all there is to see.
      if (this.leaving.has(tab) && Date.now() - began < 40_000) { from = Date.now(); same = 0; continue }
      const s = await this.ask<{ ready: string; size: number; url: string; off: number }>(tab, 'state').catch(() => null)
      if (!s || s.ready === 'loading' || s.url === 'about:blank') { same = 0; continue }
      // Feeds move a little all the time.
      same = Math.abs(s.size - last) <= last * 0.01 ? same + 1 : 0
      last = s.size
      // While it saves something a page often locks its switches; what they say until then is not true any more.
      if (s.off > usual && Date.now() - start < 6000) continue
      if (same >= (s.ready === 'complete' ? 2 : 5)) return
    }
  }

  /** How much of a page could not be used before something was done to it. */
  private offs = new Map<string, number>()
  private last = new Map<string, { url: string; lines: string[] }>()
  /** What each number was called when it was last told, for each page. */
  private told = new Map<string, Map<number, string>>()
  /** Only what is different from the last time, unless `whole` is asked for or most of it is: what was read before is still known. */
  async look(tab: string, whole = true, max = 4500): Promise<Look> {
    const seen = await this.ask<Look & { next: number }>(tab, 'look', { next: this.next, max })
    this.next = Math.max(this.next, seen.next)
    const lines = seen.text.split('\n'), was = this.last.get(tab)
    for (const t of this.last.keys()) if (!this.chrome.targets.has(t)) this.last.delete(t)
    this.last.set(tab, { url: seen.url, lines })
    for (const t of this.told.keys()) if (!this.chrome.targets.has(t)) this.told.delete(t)
    const names = this.told.get(tab) ?? new Map<number, string>()
    for (const [, n, name] of seen.text.matchAll(/^\[(\d+)\] [a-z ]+ "([^"]*)"/gm)) names.set(Number(n), name)
    this.told.set(tab, names)
    const text = !whole && was?.url === seen.url ? changes(was.lines, lines) : seen.text
    return { ...seen, text, said: this.said.get(tab)?.splice(0) ?? [] }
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

  /** The number of what has this name, so that a known way through menus can be asked for at once. Waits a little for a menu to open. */
  private async called(tab: string, who: string): Promise<number> {
    const name = who.replace(/^["'“]|["'”]$/g, '').trim()
    if (!name) throw new Error('Tulis nomor atau nama tombolnya')
    for (const from = Date.now(); ; await sleep(400)) {
      const seen = await this.ask<Look & { next: number }>(tab, 'look', { next: this.next, max: 30_000 })
      this.next = Math.max(this.next, seen.next)
      const hits = byName(seen.text, name)
      if (hits.length === 1) return hits[0]
      if (hits.length > 1) throw new Error(`Ada ${hits.length} yang bernama "${name}": nomor ${hits.slice(0, 8).join(', ')}. Pilih nomornya`)
      if (Date.now() - from > 4000) throw new Error(`"${name}" tidak ada di halaman`)
    }
  }

  private async thing(tab: string, who: string, use: boolean): Promise<Found & { n: number }> {
    const n = Number(/^\[?(\d+)\]?$/.exec(who)?.[1]) || await this.called(tab, who)
    const args = { n, use }
    let at = await this.ask<Found>(tab, 'find', args)
    if (at.gone) throw new Error(`Nomor ${n} sudah tidak ada di halaman`)
    // It may just have been scrolled to, with the page still moving.
    await sleep(120)
    at = await this.ask<Found>(tab, 'find', args)
    if (at.gone) throw new Error(`Nomor ${n} sudah tidak ada di halaman`)
    for (const from = Date.now(); at.off && !at.gone && Date.now() - from < 5000;) { await sleep(300); at = await this.ask<Found>(tab, 'find', args) }
    if (at.gone) throw new Error(`Nomor ${n} sudah tidak ada di halaman`)
    // Sites use the same button again for something else; a number means what it was when it was told.
    const was = /^\[?\d+\]?$/.test(who) ? this.told.get(tab)?.get(n) : undefined
    if (was && at.name && !sameName(was, at.name)) throw new Fault('BROWSER_SNAPSHOT_STALE', `Nomor ${n} sudah berganti isi: tadi "${was}", sekarang "${at.name}". Lihat halamannya lagi (halaman), lalu pilih`)
    if (at.off) throw new Error(`Nomor ${n} "${at.name}" sedang tidak bisa dipakai`)
    return { ...at, n }
  }

  /** `trusted`: the user has just asked, so also what cannot be undone may be pressed. */
  async act(tab: string, step: Step, who: string, text: string, trusted: boolean): Promise<void> {
    const { chrome } = this
    this.offs.delete(tab)
    if (step === 'klik' || step === 'tekan') await this.ask<{ off: number }>(tab, 'state').then((s) => this.offs.set(tab, s.off), () => {})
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
