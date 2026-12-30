import { converse } from './chat.ts'
import { sleep } from './chrome.ts'
import type { Manager } from './manager.ts'
import type { AccountView, Batch } from './types.ts'

export const MAX_ITEMS = 200

export function splitPrompts(text: string, how: string, times: number): string[] {
  const list = how === 'repeat' ? Array.from({ length: Math.max(1, Math.min(MAX_ITEMS, times || 1)) }, () => text) : text.split(how === 'paragraphs' ? /\n\s*\n/ : /\n/)
  return list.map((x) => x.trim()).filter(Boolean)
}
/** Muse saying it has nothing left for this week. Long answers may talk about limits without being one. */
export const isSpent = (reply: string) =>
  reply.length < 500 && /(reached|hit|exceeded|out of)[^.]{0,40}(limit|quota|tokens)|limit (resets|reached)|(batas|kuota)[^.]{0,40}(tercapai|habis|terlampaui)/i.test(reply)

/** The free account to use next: the one with most quota left, or simply the one used longest ago. */
export function nextAccount(free: Pick<AccountView, 'id' | 'usage'>[], how: Batch['strategy'], used: Map<string, { times: number; at: number }>): string | null {
  const at = (id: string) => used.get(id)?.at ?? 0
  // The quota is not read again after every prompt, so each one counts as a little.
  const load = (a: Pick<AccountView, 'id' | 'usage'>) => (a.usage?.weekly ?? 50) + (used.get(a.id)?.times ?? 0) * 2
  const usable = free.filter((a) => (a.usage?.weekly ?? 0) < 99)
  return usable.sort((a, b) => (how === 'quota' ? load(a) - load(b) : 0) || at(a.id) - at(b.id))[0]?.id ?? null
}

/** A list of prompts handed out over accounts, each answer kept. */
export class Batches {
  job: Batch | null
  rev = 0
  private m: Manager
  private stopping = false

  constructor(m: Manager) {
    this.m = m
    this.job = m.store.read<Batch>('antrean.json')
    if (!this.job) return
    this.job.running = false
    for (const i of this.job.items) {
      if (i.state === 'working') { i.state = 'failed'; i.reason = 'Program berhenti sebelum selesai. Cek di akunnya sebelum mengulang' }
      else if (i.state === 'queued') i.state = 'cancelled'
    }
  }

  private changed() { this.rev++; this.m.store.write('antrean.json', this.job); this.m.onChange() }

  start(prompts: string[], accounts: string[], strategy: Batch['strategy'], gap: number) {
    if (this.job?.running) throw new Error('Antrean sebelumnya masih berjalan')
    if (!prompts.length || !accounts.length) throw new Error('Tulis prompt dan pilih minimal satu akun')
    if (prompts.length > MAX_ITEMS) throw new Error(`Paling banyak ${MAX_ITEMS} prompt sekali jalan`)
    this.job = { running: true, strategy, items: prompts.map((prompt) => ({ prompt, state: 'queued' })) }
    this.stopping = false
    this.changed()
    void this.run(this.job, accounts, Math.max(0, Math.min(600, gap || 0)) * 1000).finally(() => {
      this.job!.running = false
      for (const i of this.job!.items) if (i.state === 'queued') { i.state = 'cancelled'; if (!this.stopping) i.reason = 'Tidak ada akun yang bisa dipakai' }
      this.m.store.note({ kind: 'broadcast', text: `Antrean: ${this.job!.items.filter((i) => i.state === 'done').length} dari ${this.job!.items.length} prompt selesai` })
      this.changed()
    })
  }

  stop() { this.stopping = true }

  private async run(job: Batch, accounts: string[], gap: number) {
    const used = new Map<string, { times: number; at: number }>()
    const busy = new Set<string>(), spent = new Set<string>()
    const worker = async () => {
      while (!this.stopping) {
        const item = job.items.find((i) => i.state === 'queued')
        if (!item) return
        const free = this.m.store.accounts.filter((a) => accounts.includes(a.id) && !busy.has(a.id) && !spent.has(a.id) && a.login !== 'out' && a.login !== 'blocked')
        const id = nextAccount(free, job.strategy, used)
        if (!id) { if (!busy.size) return; await sleep(1000); continue }
        busy.add(id)
        const before = used.get(id)
        used.set(id, { times: (before?.times ?? 0) + 1, at: Date.now() })
        Object.assign(item, { state: 'working', account: id })
        this.changed()
        // The pause is per account: the others need not wait for it.
        if (before) await sleep(Math.max(0, before.at + gap - Date.now()))
        const got = this.stopping ? { state: 'cancelled' as const } : await converse(this.m, id, item.prompt, () => this.stopping).catch((e: Error) => ({ state: 'failed' as const, reason: e.message }))
        const reply = 'reply' in got ? got.reply : undefined
        used.set(id, { times: used.get(id)!.times, at: Date.now() })
        busy.delete(id)
        if (reply && isSpent(reply)) {
          spent.add(id) // this one goes to another account
          Object.assign(item, { state: 'queued', account: undefined })
        } else {
          Object.assign(item, { state: got.state === 'sent' && reply ? 'done' : got.state === 'cancelled' ? 'cancelled' : 'failed', reply, reason: 'reason' in got ? got.reason : undefined, at: Date.now() })
        }
        this.changed()
      }
    }
    await Promise.all(Array.from({ length: Math.min(accounts.length, this.m.room()) }, worker))
  }
}
