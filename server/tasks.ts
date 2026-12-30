import { freemem } from 'node:os'
import { deliver, type Outcome } from './chat.ts'
import { sleep } from './chrome.ts'
import type { Files } from './files.ts'
import { SCRIPTS, type Manager, type Probe } from './manager.ts'
import { parseUsage } from './rules.ts'
import type { Broadcast } from './types.ts'

export class Tasks {
  broadcast: Broadcast | null = null
  private m: Manager
  private files: Files
  private cancelled = false
  private queue: { by?: string; start: () => void; drop: () => void }[] = []
  onDone: (text: string, bad: boolean) => void = () => {}

  constructor(m: Manager, files: Files) { this.m = m; this.files = files }

  get waiting() { return this.queue.length }

  /** Several accounts at a time, as memory allows. One given while another is running comes after it. Gives how it ended, account by account. */
  startBroadcast(ids: string[], text: string, fileIds: string[] = [], by?: string): Promise<Broadcast> {
    const known = ids.filter((id) => this.m.store.account(id))
    if (!text.trim() || !known.length) throw new Error('Tulis pesan dan pilih minimal satu akun')
    if (fileIds.length > 5) throw new Error('Paling banyak lima lampiran')
    const files = fileIds.map((id) => this.files.load(id))
    const job: Broadcast = { id: Date.now(), text, files: files.map((f) => f.name), by, running: true, items: known.map((id) => ({ id, state: 'queued' })) }
    let end = () => {}
    const done = new Promise<Broadcast>((ok) => { end = () => ok(job) }), start = () => this.send(job, files, end)
    const drop = () => { for (const i of job.items) i.state = 'cancelled'; job.running = false; end() }
    if (this.broadcast?.running) this.queue.push({ by, start, drop })
    else start()
    this.m.onChange()
    return done
  }

  private send(job: Broadcast, files: ReturnType<Files['load']>[], end: () => void) {
    const { text } = job
    this.broadcast = job
    this.cancelled = false
    const worker = async () => {
      for (let item; (item = job.items.find((i) => i.state === 'queued'));) {
        if (this.cancelled) { item.state = 'cancelled'; continue }
        item.state = 'sending'
        this.m.onChange()
        const outcome = await this.m.borrow(item.id, async (live) => {
          const result = await deliver(this.m, live, text, () => this.cancelled, files)
          if (live.hidden && result.state !== 'failed') await sleep(6000) // let it reach Muse before the page goes
          return result
        })
          .catch((e: Error): Outcome => ({ state: 'failed', reason: e.message }))
        Object.assign(item, outcome)
        this.m.onChange()
      }
    }
    void Promise.all(Array.from({ length: this.m.store.settings.atOnce ? this.m.room() : Math.max(2, this.m.room()) }, (_, i) => sleep(i * 700).then(worker))).then(() => {
      job.running = false
      end()
      const sent = job.items.filter((i) => i.state === 'sent').length
      const said = `Broadcast: ${sent} dari ${job.items.length} akun terkirim`
      this.m.store.note({ kind: 'broadcast', text: said, detail: text.slice(0, 300) })
      this.onDone(said, sent < job.items.length && !this.cancelled)
      this.queue.shift()?.start()
      this.m.onChange()
    })
    this.m.onChange()
  }

  /**
   * Keeps every account's quota known: right away for one that has none yet, soon after one was used, and otherwise now and
   * then. One at a time and out of sight, and not while there is other work or little memory.
   */
  private checking = false
  private tried = new Map<string, number>()
  async keepUsage() {
    const every = this.m.store.settings.quotaEvery * 3_600_000, now = Date.now()
    if (!every || this.checking || this.broadcast?.running || !this.m.chrome.alive || freemem() / 1048576 < 700) return
    const due = this.m.store.accounts.filter((a) => {
      const live = this.m.live.get(a.id), read = a.usage?.at ?? 0
      if ((a.login !== 'in' && a.login !== 'unknown') || (!live && !this.m.store.session(a.id)) || this.m.measuring.has(a.id)) return false
      if (now - (this.tried.get(a.id) ?? 0) < 30 * 60_000) return false
      const used = !!live || Math.max(a.openedAt ?? 0, this.m.usedAt.get(a.id) ?? 0) > read
      return !read || now - read > (used ? 30 * 60_000 : every)
    }).sort((x, y) => (x.usage?.at ?? 0) - (y.usage?.at ?? 0))[0]
    if (!due) return
    this.checking = true
    this.tried.set(due.id, now)
    await this.measure(due.id).catch(() => {}).finally(() => { this.checking = false })
  }

  /** Everything, or only what one assistant started. */
  cancelBroadcast(by?: string) {
    for (const q of this.queue) if (!by || q.by === by) q.drop()
    this.queue = this.queue.filter((q) => by && q.by !== by)
    if (!by || this.broadcast?.by === by) this.cancelled = true
    this.m.onChange()
  }

  /** Sees which accounts are signed in. */
  check(ids: string[]) {
    return this.m.each(ids, async (id) => {
      if (this.m.measuring.has(id)) return
      this.m.measuring.add(id)
      this.m.onChange()
      try { await this.m.settleLogin(id) } finally { this.m.measuring.delete(id); this.m.onChange() }
    })
  }

  /** Walks the account's page to its quota, laid out like a phone, which is the layout the walk was made for. */
  async measure(id: string) {
    if (this.m.measuring.has(id)) return
    this.m.measuring.add(id)
    this.m.onChange()
    try {
      // Never on a page the user may be looking at.
      await this.m.aside(id, async (live, account) => {
        const { chrome } = this.m
        const back = chrome.targets.get(live.tab)?.url ?? this.m.muse
        try {
          await chrome.page(live.tab, 'Emulation.setDeviceMetricsOverride', { width: 412, height: 900, deviceScaleFactor: 1, mobile: false })
          await this.m.emulate(live, true)
          await chrome.page(live.tab, 'Page.navigate', { url: this.m.muse })
          await sleep(3000)
          for (let tick = 1; tick <= 25; tick++) {
            const step = await chrome.run<{ state: string; text?: string }>(live.tab, SCRIPTS.usage, tick).catch(() => null)
            if (tick % 6 === 0) {
              const probe = await chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
              if (probe?.state === 'login' || probe?.state === 'blocked') throw new Error(probe.state === 'login' ? 'Akun ini perlu login dulu' : 'Akun ini dibatasi Meta')
            }
            const usage = step?.state === 'found' && step.text ? parseUsage(step.text, Date.now()) : null
            if (usage) {
              account.usage = usage
              this.m.store.save()
              this.m.store.addUsage(id, usage)
              return
            }
            await sleep(1400)
          }
          throw new Error('Halaman kuota tidak ditemukan')
        } finally {
          await this.m.fit(live).catch(() => {})
          if (!live.space) await this.m.emulate(live, false).catch(() => {})
          await chrome.page(live.tab, 'Page.navigate', { url: back }).catch(() => {})
        }
      })
    } finally {
      this.m.measuring.delete(id)
      this.m.onChange()
    }
  }
}
