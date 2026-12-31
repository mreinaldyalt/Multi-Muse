import type { Upload } from './chat.ts'
import { sleep } from './chrome.ts'
import { VERSION } from './cloud.ts'
import { codeOf } from './fault.ts'

/** `room`: which of its chats or tasks an assistant asks for; `key`: its own mark for this one call. */
export type Asking = { room: string; key: string }
export type Reply = { text: string; image?: Upload | null }
/** Muse does not wait for ever for an answer of a tool. */
const PATIENCE = 45_000

/**
 * The way back from the inbox to this computer: an assistant calls a tool there, and the call comes in here over a connection
 * that this side opened and keeps. Nothing on this computer can be reached from outside.
 */
export class Line {
  /** Does what an assistant asks for, by the id of its account. */
  onAsk: (who: string, steps: string, more: Asking) => Promise<Reply> = async () => ({ text: '' })
  onChange: () => void = () => {}
  /** The inbox there is from before it could do this. */
  old = false
  up = false
  /** What the inbox can do, as a number that goes up; 1 is from before it said so. */
  version = 1
  private where: () => { url: string; push: string } | null
  private going = false
  /** What is still being done for someone who was told to ask again. */
  private late = new Map<string, Promise<Reply>>()
  /** What came of the last call, when the connection was gone before it could be said. */
  private unsaid = new Map<string, string>()

  constructor(where: () => { url: string; push: string } | null) { this.where = where }

  start() {
    if (this.going) return
    this.going = true
    void this.keep()
  }

  private set(up: boolean, old: boolean) { if (up !== this.up || old !== this.old) { this.up = up; this.old = old; this.onChange() } }

  private async ask(at: { url: string; push: string }): Promise<number | undefined> {
    const r = await fetch(at.url + '/hands', { headers: { authorization: `Bearer ${at.push}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
    if (r?.status === 426) {
      const now = Number((await r.json().catch(() => null) as { v?: number } | null)?.v) || 1
      if (now !== this.version) { this.version = now; this.onChange() }
    }
    return r?.status
  }

  private async keep() {
    for (let wait = 2000; ;) {
      const at = this.where()
      if (!at) { this.set(false, false); await sleep(2000); continue }
      const same = () => { const now = this.where(); return now?.url === at.url && now.push === at.push }
      const status = await this.ask(at)
      if (status === 426) {
        const from = Date.now()
        await this.hold(at, same)
        if (Date.now() - from > 60_000) wait = 2000
      }
      this.set(false, status === 404)
      // One that is too old stays so until the user renews it.
      for (const until = Date.now() + (status === 404 ? 600_000 : wait); Date.now() < until && same();) await sleep(1000)
      wait = Math.min(60_000, wait * 2)
    }
  }

  private hold({ url, push }: { url: string; push: string }, same: () => boolean): Promise<void> {
    return new Promise((done) => {
      const line = new WebSocket(url.replace(/^http/, 'ws') + '/hands', { headers: { authorization: `Bearer ${push}` } } as unknown as string[])
      let heard = Date.now()
      const end = () => { clearInterval(beat); clearInterval(watch); this.set(false, false); try { line.close() } catch {} done() }
      const beat = setInterval(() => {
        if (Date.now() - heard > 75_000) return end()
        if (line.readyState === WebSocket.OPEN) line.send('ping')
      }, 25_000)
      // Renewed: the new one is gone to at once. And for a while parts of Cloudflare still answer as the old one did.
      let ticks = 0
      const watch = setInterval(() => {
        if (!same()) return end()
        if (++ticks % 15 === 0 && this.version < VERSION) void this.ask({ url, push })
      }, 1000)
      line.onopen = () => this.set(true, false)
      line.onclose = line.onerror = end
      line.onmessage = async ({ data }) => {
        heard = Date.now()
        if (data === 'pong') return
        const { id, who, steps, room = '', key = '' } = JSON.parse(String(data)) as { id: string; who: string; steps: string } & Partial<Asking>
        const { text, image } = await this.answer(who, steps, { room, key })
        if (line.readyState !== WebSocket.OPEN) this.unsaid.set(who + '/' + room, text)
        else line.send(JSON.stringify({ id, text, ...(image ? { image: { data: image.data, type: image.type } } : {}) }))
      }
    })
  }

  /** One call at a time for each room; what is late for one is never given to another. */
  private async answer(boss: string, steps: string, more: Asking): Promise<Reply> {
    const who = boss + '/' + more.room, before = this.late.get(who), lost = this.unsaid.get(who)
    if (lost !== undefined && !before) {
      this.unsaid.delete(who)
      return { text: `Sambungan sempat putus. Hasil panggilan sebelumnya: ${lost}${steps.trim() ? '\nPanggilan yang ini BELUM dijalankan. Ulangi kalau masih perlu' : ''}` }
    }
    if (before && steps.trim()) return { text: 'Panggilan sebelumnya masih dikerjakan, dan yang ini BELUM dijalankan. Panggil dengan langkah kosong untuk hasil yang tadi, lalu ulangi yang ini' }
    if (!before && !steps.trim()) return { text: 'Tidak ada yang sedang dikerjakan. Isi langkahnya' }
    const work = before ?? this.onAsk(boss, steps, more).catch((e: Error): Reply => ({ text: `Gagal [${codeOf(e)}]: ${e.message}` }))
    this.late.set(who, work)
    const got = await Promise.race([work, sleep(PATIENCE).then(() => null)])
    if (!got) return { text: 'Masih dikerjakan. Panggil lagi dengan langkah kosong untuk hasilnya' }
    this.late.delete(who)
    return got
  }
}
