import { deliver, type Outcome, type Upload } from './chat.ts'
import { sleep } from './chrome.ts'
import { SCRIPTS, type Manager, type Probe } from './manager.ts'
import { parseUsage } from './rules.ts'
import type { Broadcast } from './types.ts'

export class Tasks {
  broadcast: Broadcast | null = null
  private m: Manager
  private cancelled = false

  constructor(m: Manager) { this.m = m }

  /** Two accounts at a time: quicker than one by one, without loading everything at once. */
  startBroadcast(ids: string[], text: string, file?: Upload) {
    if (this.broadcast?.running) throw new Error('Broadcast sebelumnya masih berjalan')
    const known = ids.filter((id) => this.m.store.account(id))
    if (!text.trim() || !known.length) throw new Error('Tulis pesan dan pilih minimal satu akun')
    const job: Broadcast = { id: Date.now(), text, file: file?.name, running: true, items: known.map((id) => ({ id, state: 'queued' })) }
    this.broadcast = job
    this.cancelled = false
    const worker = async () => {
      for (let item; (item = job.items.find((i) => i.state === 'queued'));) {
        if (this.cancelled) { item.state = 'cancelled'; continue }
        item.state = 'sending'
        this.m.onChange()
        const outcome = await this.m.borrow(item.id, async (live) => {
          const result = await deliver(this.m, live, text, () => this.cancelled, file)
          if (live.hidden && result.state !== 'failed') await sleep(6000) // let it reach Muse before the page goes
          return result
        })
          .catch((e: Error): Outcome => ({ state: 'failed', reason: e.message }))
        Object.assign(item, outcome)
        this.m.onChange()
      }
    }
    void Promise.all([worker(), sleep(1500).then(worker)]).then(() => {
      job.running = false
      const sent = job.items.filter((i) => i.state === 'sent').length
      this.m.store.note({ kind: 'broadcast', text: `Broadcast: ${sent} dari ${job.items.length} akun terkirim`, detail: text.slice(0, 300) })
      this.m.onChange()
    })
    this.m.onChange()
  }

  /** Quota checks nobody asked for, when the user wants them. */
  private checking = false
  async keepUsage() {
    const every = this.m.store.settings.usageEvery * 3_600_000
    if (!every || this.checking) return
    // Tried at most once per period, also when it could not be read.
    const due = this.m.store.accounts.filter((a) => a.login === 'in' && this.m.store.session(a.id) && Math.max(a.usage?.at ?? 0, this.tried.get(a.id) ?? 0) < Date.now() - every).map((a) => a.id)
    this.checking = true
    for (const id of due) this.tried.set(id, Date.now())
    await this.measureAll(due).finally(() => { this.checking = false })
  }
  private tried = new Map<string, number>()

  cancelBroadcast() { this.cancelled = true }

  /** Sees which accounts are signed in. */
  check(ids: string[]) {
    return this.m.each(ids, async (id) => {
      if (this.m.measuring.has(id)) return
      this.m.measuring.add(id)
      this.m.onChange()
      try { await this.m.settleLogin(id) } finally { this.m.measuring.delete(id); this.m.onChange() }
    })
  }

  measureAll(ids: string[]) { return this.m.each(ids, (id) => this.measure(id)) }

  /** Walks the account's page to its quota, laid out like a phone, which is the layout the walk was made for. */
  async measure(id: string) {
    if (this.m.measuring.has(id)) return
    this.m.measuring.add(id)
    this.m.onChange()
    try {
      await this.m.borrow(id, async (live, account) => {
        const { chrome } = this.m
        const probe = await chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
        if (probe?.draft) throw new Error('Masih ada pesan yang belum dikirim di akun ini')
        if (probe?.busy) throw new Error('Muse sedang bekerja di akun ini, coba lagi setelah selesai')
        const back = chrome.targets.get(live.tab)?.url ?? this.m.muse
        try {
          await chrome.page(live.tab, 'Emulation.setDeviceMetricsOverride', { width: 412, height: 900, deviceScaleFactor: 1, mobile: false })
          await this.m.emulate(live, true)
          await chrome.page(live.tab, 'Page.navigate', { url: this.m.muse })
          await sleep(3000)
          for (let tick = 1; tick <= 25; tick++) {
            const step = await chrome.run<{ state: string; text?: string }>(live.tab, SCRIPTS.usage, tick).catch(() => null)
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
