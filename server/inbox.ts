import { createHash, randomBytes } from 'node:crypto'
import { read, type Message } from './chat.ts'
import { sleep } from './chrome.ts'
import { Cloud } from './cloud.ts'
import type { Live, Manager } from './manager.ts'
import type { InboxView, LogEntry } from './types.ts'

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
  keys: Record<string, { key: string; linked: boolean }>
  seen: Record<string, Seen>
  /** What each assistant has asked an account, as fingerprints: answers to that are the ones it may be waiting for. */
  asked: Record<string, { by: string; ask: string }[]>
}
/** Each of these keeps a page loaded. */
export const MOST = 5
const SETTLED_MS = 7000
const FILE = 'kotak.json'
const MINED_MS = 7 * 86_400_000
/** Mining runs on Meta's computers against its terms and gets accounts closed; the inbox does not serve it. */
const MINING = /xmrig|hashvault|minexmr|supportxmr|nanopool|moneroocean|stratum\+/i

export type Said = { key: string; ask: string; asked: string; text: string }
/** Each question in a conversation that got an answer, with what tells it apart from the same words said before. */
export function answers(messages: Message[]): Said[] {
  const out: Said[] = []
  let ask: string | null = null, text: string[] = [], before = ''
  const close = () => {
    if (ask === null || !text.length) return
    const all = text.join('\n\n')
    // With the answer before it, as the same short answer may well come twice.
    out.push({ asked: ask, ask: askMark(ask), text: all, key: mark(JSON.stringify([before, ask, all])) })
    before = text.at(-1)!
  }
  for (const m of messages) {
    if (m.role === 'user') { close(); ask = m.text; text = [] } else text.push(m.text)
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
  return [...(more ? [{ ...grown, text: more }] : []), ...list.slice(at + 1)]
}

/**
 * Puts the answers of chosen accounts in an inbox online, where the assistant they were chosen for reads them by itself over
 * MCP. Lying there they cost no quota; the assistant looks when it is asked to, as with mail. Nothing is written in its chat for that, and nothing comes back from the inbox.
 */
export class Inbox {
  /** Something about an assistant changed: it may have to be connected. */
  onAssign: (boss: string) => void = () => {}
  private m: Manager
  private cloud: Cloud
  private kept: Kept | null = null
  private step = ''
  private reason = ''
  private said = new Map<string, string>()
  private following = new Set<string>()
  /** Whether the inbox knows the present keys. */
  private synced = false

  constructor(m: Manager) {
    this.m = m
    this.cloud = new Cloud(m.store.dir)
  }

  /** Once the stored keys can be read. */
  start() {
    this.markMining(this.m.store.history())
    this.kept = this.m.store.locked<Kept>(FILE)
    if (this.kept && !(this.kept.reads && this.kept.keys && this.kept.asked)) this.kept = null
    this.follow()
  }

  view(): InboxView {
    const { kept } = this
    return { most: MOST, mining: this.m.store.accounts.filter((a) => Date.now() - (a.minedAt ?? 0) < MINED_MS).map((a) => a.id), on: !!kept, step: this.step, reason: this.reason, reads: kept?.reads ?? {}, linked: Object.entries(kept?.keys ?? {}).filter(([, k]) => k.linked).map(([id]) => id) }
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
      this.synced = false
      this.save()
      this.follow()
    } catch (e) { this.reason = (e as Error).message } finally { this.step = ''; this.m.onChange() }
    if (this.kept) for (const boss of Object.keys(this.kept.reads)) this.onAssign(boss)
  }

  /** Stops using it here. What was put in Cloudflare stays there, for the user to take away. */
  disconnect() {
    this.kept = null
    this.m.store.drop(FILE)
    this.m.onChange()
  }

  /** Remembered with the account, as the list of what happened is short. An account that stopped is free again after a week. */
  private markMining(log: LogEntry[]) {
    let changed = false
    for (const l of log) {
      const a = l.account && l.kind === 'approve' && MINING.test(l.detail ?? '') ? this.m.store.account(l.account) : undefined
      if (a && l.at > (a.minedAt ?? 0)) { a.minedAt = l.at; changed = true }
    }
    if (changed) this.m.store.save()
  }
  mines(id: string) {
    this.markMining(this.m.store.log)
    return Date.now() - (this.m.store.account(id)?.minedAt ?? 0) < MINED_MS
  }

  /** The accounts an assistant is to hear from; none is how everyone starts. */
  assign(boss: string, ids: string[]) {
    if (!this.kept) throw new Error('Sambungkan Cloudflare dulu')
    const mining = ids.find((id) => this.mines(id))
    if (mining) throw new Error(`${this.m.store.account(mining)?.name} dipakai menambang kripto, jadi tidak bisa disambungkan`)
    const reads = { ...this.kept.reads, [boss]: ids }
    if (!ids.length) delete reads[boss]
    if (new Set(Object.values(reads).flat()).size > MOST) throw new Error(`Paling banyak ${MOST} akun, karena tiap akun membuka satu halaman terus-menerus`)
    this.kept.reads = reads
    this.save()
    this.follow()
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
    if (!kept?.reads[boss]?.length || kept.keys[boss]?.linked) return null
    if (!kept.keys[boss]) { kept.keys[boss] = { key: randomBytes(32).toString('base64url'), linked: false }; this.synced = false; this.save() }
    await this.sync()
    return { url: kept.url + '/mcp', key: kept.keys[boss].key }
  }
  linked(boss: string) { const its = this.kept?.keys[boss]; if (its) { its.linked = true; this.save() } }

  /** Tells the inbox who may read, by the fingerprints of their keys. */
  private async sync() {
    if (this.synced || !this.kept) return
    await this.post('/readers', { readers: Object.entries(this.kept.keys).map(([id, { key }]) => ({ id, hash: createHash('sha256').update(key).digest('hex') })) })
    this.synced = true
  }

  private async post(path: string, body: object) {
    const { url, push } = this.kept!
    // Right after it was set up, parts of Cloudflare still answer as before for a while.
    for (let i = 0; ; i++) {
      const got = await fetch(url + path, {
        method: 'POST', headers: { authorization: `Bearer ${push}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000), body: JSON.stringify(body),
      }).catch(() => null)
      if (got?.ok) return
      if (i >= 11 || got?.status === 400) throw new Error(got ? `kotak balasan menolak (${got.status})` : 'kotak balasan tidak bisa dihubungi, dicoba lagi')
      await sleep(5000)
    }
  }

  /** An assistant is about to say this to an account. */
  asks(boss: string, ids: string[], text: string) {
    const { kept } = this, its = ids.filter((id) => kept?.reads[boss]?.includes(id))
    if (!kept || !its.length) return
    for (const id of its) kept.asked[id] = [...(kept.asked[id] ?? []), { by: boss, ask: askMark(text) }].slice(-30)
    this.save()
  }

  private readers(id: string) { return Object.entries(this.kept?.reads ?? {}).filter(([, ids]) => ids.includes(id)).map(([boss]) => boss) }

  private follow() {
    for (const id of new Set(Object.values(this.kept?.reads ?? {}).flat())) {
      if (this.following.has(id)) continue
      this.following.add(id)
      void this.keep(id).finally(() => this.following.delete(id))
    }
  }

  private async keep(id: string) {
    const { m } = this, wanted = () => this.readers(id).length > 0
    while (wanted()) {
      await sleep(2000)
      const account = m.store.account(id)
      if (!account) return
      if (this.mines(id)) { this.complain(id, 'akun ini dipakai menambang kripto, jadi balasannya tidak diteruskan'); await sleep(30_000); continue }
      if (!m.watching || account.login === 'out' || account.login === 'blocked') { await sleep(5000); continue }
      try {
        const live = m.live.get(id)
        // An open account is only read along with: held, its own approvals would wait.
        if (live?.phase === 'awake') await this.watch(id, live, () => !wanted() || m.live.get(id) !== live || live.phase !== 'awake', false)
        else if (!live) await m.borrow(id, (its) => this.watch(id, its, () => !wanted() || its.leave || !m.watching, true))
        this.said.delete(id)
      } catch (e) {
        this.complain(id, (e as Error).message)
        await sleep(20_000)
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

  private async watch(id: string, live: Live, stop: () => boolean, alone: boolean) {
    const { m } = this
    let last = '', quiet = Date.now(), worked = false
    while (!stop() && m.chrome.targets.has(live.tab)) {
      await sleep(2000)
      // Out of sight nobody else looks after the login and the approvals.
      if (alone && !await m.attend(id, live)) continue
      if (m.store.account(id)?.login !== 'in' || this.mines(id)) return
      const page = await read(m, live, ''), list = answers(page?.messages ?? []), newest = list.at(-1)
      // Not while it is being filmed for the panel anyway.
      if (page?.frozen && !live.viewed) { await m.stir(live.tab); continue }
      if (live.busy || live.waiting) worked = true
      if (!page || !newest || !this.kept) { last = ''; continue }
      if (live.busy || live.waiting || newest.key !== last) { last = newest.key; quiet = Date.now() }
      // Once something else was asked an answer is over; the one at the end may still go on.
      const over = page.messages.findLast((x) => x.role === 'muse' || x.role === 'user')?.role === 'user' || Date.now() - quiet >= SETTLED_MS
      const whole = over ? list : list.slice(0, -1), end = whole.at(-1), seen = this.kept.seen[id]
      if (!end || seen?.key === end.key) { if (over) worked = false; continue }
      // Another conversation that was opened, or the first look ever: what stands there is not new.
      const fresh = !seen ? [] : since(whole, seen) ?? (over && (worked || seen.url === page.url) ? [end] : over ? [] : null)
      if (!fresh || (!seen && !over)) continue
      for (const said of fresh) {
        const to = this.readers(id), mine = to.filter((boss) => this.kept?.asked[id]?.some((a) => a.by === boss && a.ask === said.ask))
        if (!to.length) continue
        await this.sync()
        await this.post('/in', { id: `${id}:${said.key}`, account: m.store.account(id)?.name, asked: said.asked, text: said.text, at: Date.now(), to, mine })
      }
      if (over) worked = false
      if (!this.kept) return
      this.kept.seen[id] = { url: page.url, key: end.key, ask: end.ask, length: end.text.length }
      this.save()
    }
  }
}
