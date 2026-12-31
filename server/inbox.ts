import { createHash, randomBytes } from 'node:crypto'
import { read, type Message } from './chat.ts'
import { sleep } from './chrome.ts'
import { Cloud, VERSION } from './cloud.ts'
import { Fault } from './fault.ts'
import { alike, type Mail } from './mail.ts'
import { SCRIPTS, type Live, type Manager, type Probe } from './manager.ts'
import { Line } from './line.ts'
import type { InboxView } from './types.ts'

type Seen = { url: string; key: string; ask: string; length: number }
const mark = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32)
/** The page may lay out a message a little differently from how it was sent. */
export const askMark = (text: string) => mark(text.replace(/\s+/g, ' ').trim().slice(0, 200))

/**
 * Kept in kotak.json, locked like the logins: where the inbox is, the key for putting things in, which accounts each assistant
 * is to hear from, and the key each assistant reads with. All of it is made on this computer and belongs to its user.
 */
type Kept = {
  url: string; push: string
  reads: Record<string, string[]>
  keys: Record<string, { key: string; linked: boolean; hands?: boolean; free?: boolean; version?: number }>
  seen: Record<string, Seen>
  /** What each assistant has asked an account, as fingerprints: answers to that are the ones it may be waiting for. */
  asked: Record<string, Asked[]>
  /** Accounts taken away from an assistant that the inbox has not been told of yet. */
  drops?: { reader: string; account: string }[]
}
/** `id`: the message it was, see mail.ts; `got`: answered, since then. */
type Asked = { by: string; ask: string; at?: number; got?: boolean; since?: number; id?: string; /** Answered while it was still at work: more may follow. */ going?: boolean }
/** What one stay at a page has shown so far. */
type Eye = { from: number; last: string; stable: number; quiet: number; worked: boolean; ready: boolean; /** The answer that was there while Muse was not writing. */ paused: string }
/** So long an account that was asked something is looked at before the others. */
const HURRY_MS = 10 * 60_000
const ASKED_MS = 86_400_000
/** So long an account that is not chosen is looked at for the one answer that was asked for. */
const WAITED_MS = 6 * 3_600_000
const SETTLED_MS = 7000
/** When an assistant waits for it, and the page itself says that Muse is not writing. */
const SOON_MS = 3000
/**
 * Something Muse left running keeps its stop button lit long after the answer is there, and whoever waits for that waits for
 * nothing. So words that stay as they are count as an answer too: soon when Muse was seen to stop once, later when it shows
 * something running beside the chat, else after a while.
 */
const PAUSED_MS = 15_000, BESIDE_MS = 30_000, UNCHANGED_MS = 60_000
const GOING = '\n\n(Catatan Multi Muse: tulisan ini sudah tidak bertambah, tetapi akunnya masih menjalankan sesuatu di latar. Kalau ini belum hasil akhirnya, tunggu lanjutannya dengan tunggu_balasan, id_pesan yang sama, dan setelah = id balasan ini.)'
/** A page that shows nothing new for so long, while an answer is waited for, is loaded again: its line to Muse may be gone. */
const STALE_MS = 3 * 60_000
/** What is still added to an answer so long after it began belongs to it. Later it is a report of the account's own, which wakes nobody. */
const PARTS_MS = 15 * 60_000
const FILE = 'kotak.json'

export type Said = { key: string; ask: string; asked: string; text: string; files: string[] }
/** Each question in a conversation that got an answer, with what tells it apart from the same words said before. */
export function answers(messages: Message[]): Said[] {
  const out: Said[] = []
  let ask: string | null = null, text: string[] = [], before = '', files: string[] = []
  const close = () => {
    if (ask === null || !text.length) return
    const all = text.join('\n\n')
    // With the answer before it, as the same short answer may well come twice.
    out.push({ asked: ask, ask: askMark(ask), text: all, files, key: mark(JSON.stringify([before, ask, all])) })
    before = text.at(-1)!
  }
  for (const m of messages) {
    // Files that came with a message are named under it here, and were not part of what was sent.
    if (m.role === 'user') { close(); ask = m.files?.length ? m.text.replace(/\n?\[berkas: [^\n]*\]$/, '') : m.text; text = []; files = [] } else { text.push(m.text); files.push(...m.files ?? []) }
  }
  close()
  return out
}

/** What came since the one seen last, and what that one has grown by. Null when that one is not there: another conversation. */
export function since(list: Said[], seen: { key: string; ask: string; length: number }): Said[] | null {
  let at = list.findIndex((x) => x.key === seen.key)
  if (at >= 0) return list.slice(at + 1)
  at = list.findLastIndex((x) => x.ask === seen.ask)
  if (at < 0) return null
  const grown = list[at], more = grown.text.length > seen.length ? grown.text.slice(seen.length).trim() : grown.text
  return [...(more ? [{ ...grown, text: more, files: grown.files.filter((f) => more.includes(f)) }] : []), ...list.slice(at + 1)]
}

/**
 * Puts the answers of chosen accounts in an inbox online, where the assistant they were chosen for reads them by itself over
 * MCP. Lying there they cost no quota; the assistant looks when it is asked to, as with mail. Nothing is written in its chat for that, and nothing comes back from the inbox.
 */
export class Inbox {
  /** Something about an assistant changed: it may have to be connected. */
  onAssign: (boss: string) => void = () => {}
  private m: Manager
  /** Over which assistants use the browser without writing in their chats. */
  readonly line = new Line(() => (this.kept && this.busy() ? { url: this.kept.url, push: this.kept.push } : null))
  /** Whether there is an assistant at all. */
  busy = () => false
  private cloud: Cloud
  private mail: Mail
  private kept: Kept | null = null
  private step = ''
  private reason = ''
  private said = new Map<string, string>()
  private following = new Set<string>()
  private readAt = new Map<string, number>()
  /** When an account was last really looked at, and since when its last answer reads as it does. */
  private sawAt = new Map<string, number>()
  private still = new Map<string, { key: string; at: number }>()
  /** Whether the inbox knows the present keys. */
  private synced = false

  constructor(m: Manager, mail: Mail) {
    this.m = m
    this.mail = mail
    this.cloud = new Cloud(m.store.dir)
    m.reader = { any: () => Object.keys(this.kept?.reads ?? {}).length > 0 || Object.keys(this.kept?.asked ?? {}).some((id) => this.owed(id, WAITED_MS).length > 0), wants: (id) => this.readers(id).length > 0, hurry: (id) => this.hurry(id), open: (id, live) => this.reading(id, live) }
  }

  /** Once the stored keys can be read. */
  start() {
    this.kept = this.m.store.locked<Kept>(FILE)
    if (this.kept && !(this.kept.reads && this.kept.keys && this.kept.asked)) this.kept = null
    setInterval(() => { this.follow(); void this.report() }, 2000).unref()
    this.line.start()
  }

  view(): InboxView {
    const { kept } = this
    // Until an account was seen once, what is new in it cannot be told from what is old.
    const fresh = [...new Set(Object.values(kept?.reads ?? {}).flat())].filter((id) => !kept?.seen[id] && !/out|blocked/.test(this.m.store.account(id)?.login ?? 'out'))
    const read = Object.fromEntries([...this.readAt])
    return { fresh, read, renew: !!kept && (this.line.old || (this.line.up && this.line.version < VERSION)), hands: this.line.up, old: this.line.old, on: !!kept, step: this.step, reason: this.reason, reads: kept?.reads ?? {}, linked: Object.entries(kept?.keys ?? {}).filter(([, k]) => k.linked).map(([id]) => id) }
  }
  private save() { if (this.kept) this.m.store.lock(FILE, this.kept); this.m.onChange() }

  async connect() {
    if (this.step) return
    this.reason = ''
    const push = randomBytes(32).toString('base64url')
    try {
      const url = await this.cloud.install(push, (step) => { this.step = step; this.m.onChange() })
      const old = this.kept
      // In the same place the assistants' keys still hold; elsewhere they need new ones.
      this.kept = { url, push, reads: old?.reads ?? {}, seen: old?.seen ?? {}, asked: old?.asked ?? {}, keys: old?.url === url ? old.keys : {} }
      if (old?.url === url) this.kept.drops = old.drops
      this.synced = false
      this.mail.again()
      this.save()
    } catch (e) { this.reason = (e as Error).message } finally { this.step = ''; this.m.onChange() }
    if (this.kept) for (const boss of Object.keys(this.kept.reads)) this.onAssign(boss)
  }

  /** Stops using it here. What was put in Cloudflare stays there, for the user to take away. */
  disconnect() {
    this.kept = null
    this.readAt.clear()
    this.m.store.drop(FILE)
    this.m.onChange()
  }

  /** The accounts an assistant is to hear from; none is how everyone starts. */
  assign(boss: string, ids: string[]) {
    if (!this.kept) throw new Error('Sambungkan Cloudflare dulu')
    const { kept } = this, gone = (kept.reads[boss] ?? []).filter((id) => !ids.includes(id)), reads = { ...kept.reads, [boss]: ids }
    if (!ids.length) delete reads[boss]
    kept.reads = reads
    for (const id of gone) {
      // Let go is let go, also of what was still being waited for.
      if (kept.asked[id]) kept.asked[id] = kept.asked[id].filter((a) => a.by !== boss)
      // Chosen again later, it starts from what is there by then, and not from where this ended.
      if (!this.readers(id).length) { delete kept.seen[id]; this.readAt.delete(id) }
      kept.drops = [...(kept.drops ?? []), { reader: boss, account: id }].slice(-500)
    }
    // An inbox that cannot be told now gets it later, and that must not take away what is chosen by then.
    if (!this.line.up || this.line.version < 2) kept.drops = kept.drops?.filter((d) => d.reader !== boss || !ids.includes(d.account))
    this.save()
    void this.report()
    if (ids.length) this.onAssign(boss)
  }

  /** An account that is gone, or an assistant that no longer is one, is out of all of it. */
  forget(id: string) {
    const { kept } = this
    if (!kept) return
    delete kept.reads[id]
    delete kept.seen[id]
    delete kept.asked[id]
    for (const [boss, ids] of Object.entries(kept.reads)) if (ids.includes(id)) { kept.reads[boss] = ids.filter((x) => x !== id); if (!kept.reads[boss].length) delete kept.reads[boss] }
    if (kept.keys[id]) { delete kept.keys[id]; this.synced = false; void this.sync().catch(() => {}) }
    this.save()
  }

  /** The address and key an assistant still has to be given, or null when there is nothing to do. */
  async wanting(boss: string): Promise<{ url: string; key: string } | null> {
    const { kept } = this
    if (!kept || kept.keys[boss]?.linked || (!kept.reads[boss]?.length && !this.line.up)) return null
    if (!kept.keys[boss]) { kept.keys[boss] = { key: randomBytes(32).toString('base64url'), linked: false }; this.synced = false; this.save() }
    await this.sync()
    return { url: kept.url + '/mcp', key: kept.keys[boss].key }
  }
  linked(boss: string) { const its = this.kept?.keys[boss]; if (its) { its.linked = true; this.save() } }
  /** Connected before there was a browser in the inbox, so it does not know of that yet. */
  unaware(boss: string) { const its = this.kept?.keys[boss]; return !!its?.linked && this.line.up && (!its.hands || (its.version ?? 1) < Math.min(VERSION, this.line.version)) }
  /** It knew of the tools already, as they were before. */
  handy(boss: string) { return !!this.kept?.keys[boss]?.hands }
  aware(boss: string) { const its = this.kept?.keys[boss]; if (its) { its.hands = true; its.version = this.line.version; this.save() } }

  /** Whether it still has to be told that it need not ask, or that it has to again. */
  mood(boss: string, free: boolean) { const its = this.kept?.keys[boss]; if (!its?.linked || !!its.free === free) return false; its.free = free; this.save(); return true }

  /** Tells the inbox who may read, by the fingerprints of their keys. */
  private async sync() {
    if (this.synced || !this.kept) return
    await this.post('/readers', { readers: Object.entries(this.kept.keys).map(([id, { key }]) => ({ id, hash: createHash('sha256').update(key).digest('hex') })) })
    this.synced = true
  }

  private async post(path: string, body: object, tries = 12) {
    const { url, push } = this.kept!
    // Right after it was set up, parts of Cloudflare still answer as before for a while.
    for (let i = 0; ; i++) {
      const got = await fetch(url + path, {
        method: 'POST', headers: { authorization: `Bearer ${push}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000), body: JSON.stringify(body),
      }).catch(() => null)
      if (got?.ok) return
      if (i >= tries - 1 || got?.status === 400) throw new Fault('INBOX_UNREACHABLE', got ? `kotak balasan menolak (${got.status})` : 'kotak balasan tidak bisa dihubungi, dicoba lagi')
      await sleep(5000)
    }
  }

  private reporting = false
  /** Passes on which accounts are out of reach now and how messages are doing. Tried again until it is through. */
  private async report() {
    if (this.reporting || !this.kept || !this.line.up || this.line.version < 2) return
    this.reporting = true
    try {
      for (let next; (next = this.kept?.drops?.[0]);) { await this.post('/drop', next, 1); this.kept!.drops = this.kept!.drops!.filter((d) => d !== next); this.save() }
      const news = this.mail.news().filter((l) => this.kept?.keys[l.by])
      if (news.length) try {
        await this.sync()
        await this.post('/status', { list: news.map((l) => ({ ...l, account: this.m.store.account(l.account)?.name ?? '?' })) }, 1)
      } catch (e) { this.mail.back(news); throw e }
    } catch { /* at the next round */ } finally { this.reporting = false }
  }

  /** It never got there, so there is no answer to look for. */
  unasked(letter: string) { for (const [id, list] of Object.entries(this.kept?.asked ?? {})) if (list.some((a) => a.id === letter)) { this.kept!.asked[id] = list.filter((a) => a.id !== letter); this.save() } }

  /** An assistant is about to say this to an account. */
  asks(boss: string, ids: string[], text: string, letter?: string) {
    const { kept } = this, its = ids.filter((id) => kept?.keys[boss]?.linked || kept?.reads[boss]?.includes(id))
    if (!kept || !its.length) return
    for (const id of its) kept.asked[id] = [...(kept.asked[id] ?? []), { by: boss, ask: askMark(text), at: Date.now(), ...(letter ? { id: letter } : {}) }].slice(-30)
    this.save()
  }

  /** Those it was chosen for, and those that asked it something just now: that answer is theirs in any case. */
  private readers(id: string) { return [...new Set([...Object.keys(this.kept?.reads ?? {}).filter((boss) => this.chosen(boss, id)), ...this.owed(id, WAITED_MS).map((a) => a.by)])] }
  private chosen(boss: string, id: string) { return !!this.kept?.reads[boss]?.includes(id) }

  /** Never looked at, or something was said to it and its answer may be there by now. */
  private hurry(id: string) {
    const used = this.m.usedAt.get(id) ?? 0
    // After that it is looked at less and less often, but never forgotten while an answer is still due.
    const owed = this.owed(id, WAITED_MS), since = Math.max(0, ...owed.map((a) => a.at ?? 0)), pause = Math.min(600_000, Math.max(45_000, (Date.now() - since) / 10))
    if (owed.length && Date.now() - (this.sawAt.get(id) ?? 0) > pause) return true
    return !this.kept?.seen[id] || this.owed(id, HURRY_MS).length > 0 || this.mail.awaited(id, HURRY_MS) || (used > (this.readAt.get(id) ?? 0) && Date.now() - used < HURRY_MS)
  }

  /** Looks at accounts now instead of when it is their turn, and waits a little for that. Gives when each was last seen. */
  async check(ids: string[], ms = 20_000): Promise<Map<string, number>> {
    const from = Date.now(), due = ids.filter((id) => this.owed(id, WAITED_MS).length > 0)
    for (const id of due) this.m.lookSoon(id)
    while (Date.now() - from < ms && due.some((id) => (this.sawAt.get(id) ?? 0) < from)) await sleep(250)
    return new Map(ids.flatMap((id) => { const at = this.sawAt.get(id); return at ? [[id, at] as const] : [] }))
  }

  /** What an assistant asked with this question. The page may show it a little differently, so the words themselves decide when nothing is the same. */
  private askedAs(id: string, asked: string, ask = askMark(asked)): Asked[] {
    const all = this.kept?.asked[id] ?? [], same = all.filter((a) => a.ask === ask)
    if (same.length) return same
    const near = all.filter((a) => { const sent = a.id && !a.got ? this.mail.get(a.id)?.text : ''; return !!sent && alike(sent.slice(0, 1500), asked.slice(0, 1500)) >= 0.85 }).slice(-1)
    for (const a of near) a.ask = ask
    return near
  }

  /** What was asked of an account lately and has no answer in the inbox yet, or not all of it. */
  private owed(id: string, ms: number) { return (this.kept?.asked[id] ?? []).filter((a) => (!a.got || a.going) && Date.now() - (a.at ?? 0) < ms) }

  /**
   * Accounts that are open are read along with, which costs nothing. The others are read when their turn comes to be looked at
   * (Manager.visit), so that however many are chosen, only a few pages are ever loaded.
   */
  private follow() {
    const { m } = this
    if (m.ending) return
    for (const id of new Set([...Object.values(this.kept?.reads ?? {}).flat(), ...Object.keys(this.kept?.asked ?? {}).filter((id) => this.readers(id).length)])) {
      const live = m.live.get(id)
      if (live?.phase !== 'awake' || this.following.has(id) || m.store.account(id)?.login !== 'in') continue
      this.following.add(id)
      void this.watch(id, live).finally(() => this.following.delete(id))
    }
  }

  private async watch(id: string, live: Live) {
    const { m } = this
    let look = this.reading(id, live), fresh = Date.now(), last = '', patience = STALE_MS
    while (!m.ending && this.readers(id).length && m.live.get(id) === live && live.phase === 'awake' && m.store.account(id)?.login === 'in' && m.chrome.targets.has(live.tab)) {
      await look()
      const owed = this.owed(id, WAITED_MS), now = this.still.get(id)?.key ?? ''
      if (!owed.length || now !== last) { last = now; fresh = Date.now(); patience = STALE_MS }
      else if (Date.now() - fresh > patience && !live.viewed && !live.held && !live.waiting) {
        // Never under the user's eyes, nor with something of theirs in the box.
        const probe = await m.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
        if (probe?.state === 'composer' && !probe.draft && !live.viewed && !live.held) { await m.chrome.page(live.tab, 'Page.reload').catch(() => {}); look = this.reading(id, live) }
        fresh = Date.now()
        patience = Math.min(patience * 2, 1_800_000)
      }
      // Asked something meanwhile, it is followed closely from the start.
      for (let i = 0; i < 3 && (!i || !this.owed(id, HURRY_MS).length); i++) await sleep(700)
    }
  }

  /** For one stay at a page: each call takes what came, and tells whether more is on its way. */
  private reading(id: string, live: Live): () => Promise<boolean> {
    const now = Date.now(), eye: Eye = { from: now, last: '', stable: now, quiet: now, worked: false, ready: false, paused: '' }
    return async () => {
      try {
        const more = await this.glance(id, live, eye)
        this.said.delete(id)
        if (!more) this.readAt.set(id, Date.now())
        return more
      } catch (e) {
        this.complain(id, (e as Error).message)
        return false
      }
    }
  }

  /** Once, not every half minute. */
  private complain(id: string, text: string) {
    if (this.said.get(id) === text) return
    this.said.set(id, text)
    this.m.store.note({ account: id, kind: 'error', text: `Kotak balasan: ${text}` })
    this.m.onChange()
  }

  /** Nothing is being done there any more, so nothing more of what was passed on early is to come. */
  private done(id: string) { for (const a of this.kept?.asked[id] ?? []) if (a.got && a.going) { a.going = undefined; a.since = Date.now() } }

  private async glance(id: string, live: Live, eye: Eye): Promise<boolean> {
    const { m } = this, now = Date.now()
    const page = await read(m, live, ''), list = answers(page?.messages ?? []), newest = list.at(-1)
    const waited = this.owed(id, HURRY_MS).length > 0, probe = waited && page ? await m.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null) : null
    if (probe) live.busy = probe.busy
    const busy = live.waiting || live.busy
    // Often only for a moment, before something in the background lights the button again, so also on a page that stands still.
    // One that was just loaded does not show the button yet.
    if (newest && !busy && page!.messages.at(-1)?.role === 'muse' && page!.age > 5000) eye.paused = newest.key
    // Not while it is being filmed for the panel anyway.
    if (page?.frozen && !live.viewed) { await m.stir(live.tab); return now - eye.from < 60_000 }
    if (live.busy || live.waiting) eye.worked = true
    if (!page || !newest || !this.kept) {
      eye.last = ''
      if (!page || !this.kept || now - eye.from < 15_000) return !!page && now - eye.from < 20_000
      // Nothing was ever said here, so whatever comes is new.
      if (!page.messages.length && !this.kept.seen[id]) { this.kept.seen[id] = { url: page.url, key: '', ask: '', length: 0 }; this.save() }
      return false
    }
    if (newest.key !== eye.last) { eye.last = newest.key; eye.stable = eye.quiet = now }
    const settled = probe && !probe.busy ? SOON_MS : SETTLED_MS
    if (busy) {
      eye.quiet = now
      // Whoever waits for it can see that it is being worked on, and at what.
      const on = page.messages.findLast((x) => x.role === 'user')?.text, says = page.messages.at(-1), its = on === undefined ? undefined : this.askedAs(id, on).findLast((a) => a.id && !a.got)
      if (its) this.mail.alive(its.id!, live.waiting ? 'Menunggu izin' : says?.role === 'muse' ? says.text.replace(/\s+/g, ' ').slice(-120) : '')
    }
    // A page that was just loaded fills up bit by bit, and half of it would look like another conversation.
    if (!eye.ready && now - eye.stable < settled) return true
    eye.ready = true
    this.sawAt.set(id, now)
    this.mail.looked(id, now)
    if (this.still.get(id)?.key !== newest.key) this.still.set(id, { key: newest.key, at: now })
    const end = page.messages.findLast((x) => x.role === 'muse' || x.role === 'user'), open = end?.role === 'user' ? askMark(end.text) : ''
    // Once something else was asked an answer is over; the one at the end may still go on.
    const calm = now - eye.quiet >= settled, kept = now - this.still.get(id)!.at
    const over = !!open || calm || (!live.waiting && ((eye.paused === newest.key && kept >= PAUSED_MS) || kept >= (probe?.tasks ? BESIDE_MS : UNCHANGED_MS)))
    // Whether the last one may still go on although it is passed on now.
    const going = busy && !open && !calm
    // Not waited for much longer than an answer takes to begin.
    const more = open ? now - eye.from < 60_000 : !over
    const whole = over ? list : list.slice(0, -1), last = whole.at(-1), seen = this.kept.seen[id]
    if (!last || seen?.key === last.key) {
      if (over && !going) { eye.worked = false; this.done(id) }
      return more
    }
    if (!seen && !over) return true
    // Muse went on with the answer that was passed on last. Without that one the rest looks like another conversation, and old
    // answers would go out once more.
    if (!over && seen?.key && !whole.some((x) => x.key === seen.key) && (newest.key === seen.key || newest.ask === seen.ask)) return more
    // An empty chat that turns out long had only not finished loading.
    let fresh = !seen ? null : seen.key ? since(whole, seen) : whole.length <= 3 ? whole : null
    if (!fresh) {
      // Another conversation that was opened, or the first look ever: only what an assistant asked is known to be new.
      const owed = this.owed(id, ASKED_MS)
      fresh = whole.filter((x, i) => x.ask !== open && this.askedAs(id, x.asked, x.ask).some((a) => owed.includes(a)) && i === whole.findLastIndex((y) => y.ask === x.ask))
      if (!fresh.length) {
        if (!over) return true
        if (seen && (eye.worked || seen.url === page.url)) fresh = [last]
      }
    }
    for (const said of fresh) {
      const its = this.askedAs(id, said.asked, said.ask), on = going && said.key === last.key, to = this.readers(id).filter((boss) => this.chosen(boss, id) || its.some((a) => a.by === boss))
      // The same words may have been sent before: this answers the first that has no answer yet, or goes on with the last.
      const which = (boss: string) => { const own = its.filter((a) => a.by === boss); return own.find((a) => !a.got) ?? own.at(-1) }, late = (a: Asked) => !!a.got && !a.going && Date.now() - (a.since ?? 0) > PARTS_MS
      if (!to.length) continue
      // What it said before it was taken away goes first, or this would go with it.
      if (this.kept.drops?.length && this.line.up && this.line.version >= 2) { void this.report(); return true }
      await this.sync()
      await this.post('/in', { id: `${id}:${said.key}`, account: m.store.account(id)?.name, asked: said.asked, text: said.text + (on && its.length ? GOING : ''), at: Date.now(), to, mine: to.filter((boss) => { const a = which(boss); return !!a && !late(a) }),
        refs: Object.fromEntries(to.flatMap((boss) => { const ref = which(boss)?.id; return ref ? [[boss, ref]] : [] })), files: said.files.map((f) => f.slice(0, 100)).slice(0, 50) })
      for (const boss of to) {
        const a = which(boss)
        if (!a) continue
        if (a.id) this.mail.answered(a.id, said.text.length, said.files)
        if (!a.got) { a.got = true; a.since = Date.now() }
        a.going = on || undefined
      }
    }
    if (over && !going) { eye.worked = false; this.done(id) }
    if (!this.kept || !this.readers(id).length) return false
    this.kept.seen[id] = { url: page.url, key: last.key, ask: last.ask, length: last.text.length }
    this.save()
    return more
  }
}
