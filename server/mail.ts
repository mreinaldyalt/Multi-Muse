import { randomBytes } from 'node:crypto'
import type { Store } from './store.ts'
import type { Letter, LetterState } from './types.ts'

const FILE = 'pesan.json', KEPT = 300, KEEP_MS = 7 * 86_400_000
/** So long without a sign of life, and it is said that nothing moves. */
export const STILL_MS = 10 * 60_000
/** So long the same words to the same account count as the same message, as long as there is no answer. */
const TWICE_MS = 10 * 60_000
/** Nobody waits for ever for a room that never got its answer. */
const HOLD_MS = 30 * 60_000, QUEUE_MS = 60 * 60_000
/** So long without a look, and what is said of it is said to be old. */
const UNSEEN_MS = 3 * 60_000, UNSEEN = 'Belum dilihat lagi sejak'
const clock = (at: number) => new Date(at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
const GOING: LetterState[] = ['sending', 'sent', 'working']

const words = (text: string) => new Set(text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 400))
/** How much two messages have in common, from 0 to 1. Short ones only count when they are the same: "lanjut" and "lanjutkan 2" are not. */
export function alike(a: string, b: string): number {
  const x = words(a), y = words(b)
  if (x.size < 8 || y.size < 8) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0
  let both = 0
  for (const w of x) if (y.has(w)) both++
  return both / (x.size + y.size - both)
}

type Kept = Letter & { text: string }
export type Wanted = { by: string; room: string; key: string; account: string; text: string }

/**
 * Every message an assistant sends to an account, from the order to the answer: under a name of its own, so that nobody has to
 * read a chat again to know what became of it. How it is doing goes to the inbox too, where the assistant can ask for it.
 */
export class Mail {
  onChange: () => void = () => {}
  private store: Store
  private list: Kept[] = []
  /** Changed since the inbox was last told. */
  private fresh = new Set<string>()
  private free: (() => void)[] = []
  /** When an account was last looked at. That nothing was heard of it means little when nobody looked. */
  private seen = new Map<string, number>()

  constructor(store: Store) { this.store = store }

  start(now = Date.now()) {
    this.list = this.store.locked<Kept[]>(FILE) ?? []
    // Whoever was sending is gone. To send it now, perhaps hours later, is not for this to decide.
    for (const l of this.list) {
      if (l.state === 'queued') this.set(l.id, 'failed', 'Program dimulai ulang sebelum pesannya terkirim. Kirim lagi kalau masih perlu')
      else if (l.state === 'sending') this.set(l.id, 'unsure', 'Program dimulai ulang saat mengirim. Lihat dulu di akunnya sebelum mengulang')
      else if (GOING.includes(l.state)) l.last = now
    }
    setInterval(() => this.tick(), 5000).unref()
  }

  /** Without the message itself, which can be long and is in the chat anyway. */
  view(): Letter[] { return this.list.slice(-30).map(({ text, ...l }) => l) }
  get(id: string) { return this.list.find((l) => l.id === id) }

  /** The one there is already for this, when it would only be sent twice. */
  same(w: Wanted, now = Date.now()): { letter: Letter; why: 'key' | 'twice' } | null {
    const its = this.list.filter((l) => l.by === w.by && l.account === w.account && !['failed', 'cancelled'].includes(l.state))
    const key = w.key ? its.findLast((l) => l.key === w.key) : undefined
    if (key) return { letter: key, why: 'key' }
    // A key of its own says that it is meant to be another one.
    if (w.key) return null
    const twice = its.findLast((l) => now - l.at < TWICE_MS && ['queued', ...GOING].includes(l.state) && alike(l.text, w.text) >= 0.85)
    return twice ? { letter: twice, why: 'twice' } : null
  }

  add(w: Wanted, state: LetterState = 'sending', now = Date.now()): Letter {
    const l: Kept = { id: 'msg_' + randomBytes(4).toString('hex'), by: w.by, room: w.room, key: w.key, account: w.account, title: w.text.replace(/\s+/g, ' ').trim().slice(0, 60), text: w.text.slice(0, 2000), size: w.text.length, state, at: now, changed: now, last: now, log: [[state, now]] }
    this.list = [...this.list.filter((x) => now - x.at < KEEP_MS), l].slice(-KEPT)
    this.touched(l)
    return l
  }

  set(id: string, state: LetterState, why = '', now = Date.now()) {
    const l = this.get(id)
    if (!l || l.state === state) return
    // An answer may be read before the sending is seen to be done.
    if (l.state === 'replied') return
    l.state = state
    l.why = why || undefined
    if (state !== 'working') l.doing = undefined
    l.changed = l.last = now
    // Only kept to tell the same message sent twice.
    if (['replied', 'failed', 'cancelled'].includes(state)) l.text = ''
    l.log = [...l.log, [state, now] as [LetterState, number]].slice(-30)
    this.touched(l)
  }

  /** The account is seen to be at work on it. */
  alive(id: string, doing: string, now = Date.now()) {
    const l = this.get(id)
    if (!l || !['sent', 'working', 'stalled'].includes(l.state)) return
    if (l.state !== 'working') this.set(id, 'working', '', now)
    l.last = now
    // Said now and then, not at every word.
    if (doing && doing !== l.doing && (now - l.changed > 30_000 || l.doing?.startsWith(UNSEEN))) { l.changed = now; l.doing = doing; this.touched(l) }
    else if (doing && !l.doing) { l.doing = doing; this.touched(l) }
  }

  looked(account: string, now = Date.now()) { this.seen.set(account, now) }

  answered(id: string, chars: number, files: string[]) {
    const l = this.get(id)
    if (!l) return
    this.set(id, 'replied')
    l.got = { chars: (l.got?.chars ?? 0) + chars, files: [...new Set([...(l.got?.files ?? []), ...files])] }
    this.touched(l)
  }

  /** Something was sent there and its account still shows life. */
  awaited(account: string, ms: number, now = Date.now()) { return this.list.some((l) => l.account === account && ['sent', 'working'].includes(l.state) && now - l.last < ms) }

  private going(l: Letter, now: number) { return l.state === 'sending' || (GOING.includes(l.state) && now - l.last < HOLD_MS) }
  /** What another room has an account at work on. */
  holder(account: string, by: string, room: string, now = Date.now()) { return this.list.findLast((l) => l.account === account && (l.by !== by || l.room !== room) && this.going(l, now)) }
  active(account: string, now = Date.now()): Letter[] { return this.list.filter((l) => l.account === account && (l.state === 'queued' || this.going(l, now) || (l.state === 'stalled' && now - l.at < 86_400_000))) }

  /** Waits until it is this one's turn: those of other rooms that came before it are done. False when it was called off. */
  async turn(id: string): Promise<boolean> {
    for (;;) {
      const l = this.get(id)
      if (l?.state !== 'queued') return false
      const ahead = this.holder(l.account, l.by, l.room) ?? this.list.find((x) => x.account === l.account && x.state === 'queued' && x.at <= l.at && x.id !== l.id && this.list.indexOf(x) < this.list.indexOf(l))
      if (!ahead) { this.set(id, 'sending'); return true }
      await new Promise<void>((done) => this.free.push(done))
    }
  }

  cancel(by: string) { for (const l of this.list) if (l.by === by && l.state === 'queued') this.set(l.id, 'cancelled', 'Dihentikan sebelum terkirim') }
  forget(id: string) { this.list = this.list.filter((l) => l.by !== id && l.account !== id); this.save(); this.wake() }

  tick(now = Date.now()) {
    for (const l of this.list) {
      const seen = Math.max(l.at, this.seen.get(l.account) ?? 0)
      if (['sent', 'working'].includes(l.state) && now - l.last > STILL_MS) this.set(l.id, 'stalled', now - seen < STILL_MS ? `Tidak ada tanda bekerja atau balasan selama ${Math.round(STILL_MS / 60_000)} menit`
        : `Akunnya belum bisa dilihat sejak ${clock(seen)}, jadi belum tentu belum selesai. Lihat langsung dengan perintah lihat`, now)
      else if (['sent', 'working'].includes(l.state) && now - seen > UNSEEN_MS && !l.doing?.startsWith(UNSEEN)) { l.doing = `${UNSEEN} ${clock(seen)}, jadi bisa saja sudah selesai`; l.changed = now; this.touched(l) }
      if (l.state === 'queued' && now - l.at > QUEUE_MS) this.set(l.id, 'failed', 'Akunnya terlalu lama dipakai ruang lain. Kirim lagi nanti', now)
    }
    this.wake()
  }

  /** What the inbox has not been told yet; `back` when it could not be. */
  news(): Letter[] { const its = this.list.filter((l) => this.fresh.has(l.id)).slice(0, 50).map(({ text, ...l }) => ({ ...l })); for (const l of its) this.fresh.delete(l.id); return its }
  back(list: Letter[]) { for (const l of list) this.fresh.add(l.id) }
  /** Another inbox knows nothing yet. */
  again() { for (const l of this.list) this.fresh.add(l.id) }

  private wake() { for (const f of this.free.splice(0)) f() }
  private touched(l: Letter) { this.fresh.add(l.id); this.save(); this.wake(); this.onChange() }
  private save() { this.store.lock(FILE, this.list) }
}
