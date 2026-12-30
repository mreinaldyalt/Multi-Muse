import type { Upload } from './chat.ts'
import { sleep } from './chrome.ts'

export type Reply = { text: string; image?: Upload | null }
/** Muse does not wait for ever for an answer of a tool. */
const PATIENCE = 45_000

/**
 * The way back from the inbox to this computer: an assistant calls a tool there, and the call comes in here over a connection
 * that this side opened and keeps. Nothing on this computer can be reached from outside.
 */
export class Line {
  /** Does what an assistant asks for, by the id of its account. */
  onAsk: (who: string, steps: string) => Promise<Reply> = async () => ({ text: '' })
  onChange: () => void = () => {}
  /** The inbox there is from before it could do this. */
  old = false
  up = false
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

  private async keep() {
    for (let wait = 2000; ;) {
      const at = this.where()
      if (!at) { this.set(false, false); await sleep(2000); continue }
      const same = () => { const now = this.where(); return now?.url === at.url && now.push === at.push }
      const r = await fetch(at.url + '/hands', { headers: { authorization: `Bearer ${at.push}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
      if (r?.status === 426) {
        const from = Date.now()
        await this.hold(at, same)
        if (Date.now() - from > 60_000) wait = 2000
      }
      this.set(false, r?.status === 404)
      // One that is too old stays so until the user renews it.
      for (const until = Date.now() + (r?.status === 404 ? 600_000 : wait); Date.now() < until && same();) await sleep(1000)
      wait = Math.min(60_000, wait * 2)
    }
  }

  private hold({ url, push }: { url: string; push: string }, same: () => boolean): Promise<void> {
    return new Promise((done) => {
      const line = new WebSocket(url.replace(/^http/, 'ws') + '/hands', { headers: { authorization: `Bearer ${push}` } } as unknown as string[])
      let heard = Date.now()
      const end = () => { clearInterval(beat); this.set(false, false); try { line.close() } catch {} done() }
      const beat = setInterval(() => {
        if (!same() || Date.now() - heard > 75_000) return end()
        if (line.readyState === WebSocket.OPEN) line.send('ping')
      }, 25_000)
      line.onopen = () => this.set(true, false)
      line.onclose = line.onerror = end
      line.onmessage = async ({ data }) => {
        heard = Date.now()
        if (data === 'pong') return
        const { id, who, steps } = JSON.parse(String(data)) as { id: string; who: string; steps: string }
        const { text, image } = await this.answer(who, steps)
        if (line.readyState !== WebSocket.OPEN) this.unsaid.set(who, text)
        else line.send(JSON.stringify({ id, text, ...(image ? { image: { data: image.data, type: image.type } } : {}) }))
      }
    })
  }

  private async answer(who: string, steps: string): Promise<Reply> {
    const before = this.late.get(who), lost = this.unsaid.get(who)
    if (lost !== undefined && !before) {
      this.unsaid.delete(who)
      return { text: `Sambungan sempat putus. Hasil panggilan sebelumnya: ${lost}${steps.trim() ? '\nPanggilan yang ini BELUM dijalankan. Ulangi kalau masih perlu' : ''}` }
    }
    if (before && steps.trim()) return { text: 'Panggilan sebelumnya masih dikerjakan, dan yang ini BELUM dijalankan. Panggil dengan langkah kosong untuk hasil yang tadi, lalu ulangi yang ini' }
    if (!before && !steps.trim()) return { text: 'Tidak ada yang sedang dikerjakan. Isi langkahnya' }
    const work = before ?? this.onAsk(who, steps).catch((e: Error): Reply => ({ text: `Gagal: ${e.message}` }))
    this.late.set(who, work)
    const got = await Promise.race([work, sleep(PATIENCE).then(() => null)])
    if (!got) return { text: 'Masih dikerjakan. Panggil lagi dengan langkah kosong untuk hasilnya' }
    this.late.delete(who)
    return got
  }
}
