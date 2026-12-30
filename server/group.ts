import { randomBytes } from 'node:crypto'
import { converse } from './chat.ts'
import type { Manager } from './manager.ts'
import type { Group, GroupMessage } from './types.ts'

const KEPT = 200
const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) + ' (dipotong)' : text)
type Reply = { name: string; text: string }
const quote = (replies: Reply[], each: number) => replies.map((r) => `Dari ${r.name}:\n${cut(r.text, each)}`).join('\n\n')

/** Members named with @ in the message; longer names first, so "Akun 1" does not answer for "Akun 12". */
export function mentioned(text: string, members: { id: string; name: string }[]): string[] {
  let rest = text.toLowerCase()
  const found: string[] = []
  for (const m of [...members].sort((a, b) => b.name.length - a.name.length)) {
    const tag = '@' + m.name.toLowerCase()
    if (rest.includes(tag)) { found.push(m.id); rest = rest.replaceAll(tag, ' ') }
  }
  return members.filter((m) => found.includes(m.id)).map((m) => m.id)
}

/** Several accounts working on one question: side by side, in rounds, led by one, or reviewing each other. */
export class Groups {
  readonly list: Group[]
  rev = 0
  private m: Manager
  private stops = new Set<string>()

  constructor(m: Manager) {
    this.m = m
    this.list = m.store.read<Group[]>('grup.json') ?? []
    for (const g of this.list) {
      g.running = false
      for (const x of g.messages) if (x.state === 'thinking') { x.state = 'failed'; x.reason = 'Program berhenti sebelum selesai' }
    }
  }

  private changed() { this.rev++; this.m.store.write('grup.json', this.list); this.m.onChange() }
  private need(id: string) {
    const g = this.list.find((x) => x.id === id)
    if (!g) throw new Error('Grup tidak ditemukan')
    return g
  }

  /** From a backup: only the ones not here yet. */
  add(list: Group[]) {
    for (const g of list) if (!this.list.some((x) => x.id === g.id)) this.list.push({ ...g, running: false })
    this.changed()
  }

  save(b: Record<string, any>): { id: string } {
    const members = (Array.isArray(b.members) ? b.members : []).filter((x: any) => this.m.store.account(x?.id)).slice(0, 12)
      .map((x: any) => ({ id: String(x.id), role: String(x.role ?? '').slice(0, 300) }))
    if (!members.length) throw new Error('Pilih minimal satu akun')
    const values = {
      name: String(b.name ?? '').trim().slice(0, 60) || 'Grup baru', members, context: String(b.context ?? '').slice(0, 6000),
      mode: (['parallel', 'rounds', 'commander', 'review'] as const).find((x) => x === b.mode) ?? 'parallel', rounds: Math.max(2, Math.min(5, Number(b.rounds) || 2)),
    }
    if (values.mode !== 'parallel' && members.length < 2) throw new Error('Cara kerja ini butuh minimal dua akun')
    let g = this.list.find((x) => x.id === b.id)
    if (g?.running) throw new Error('Grup masih bekerja')
    if (g) Object.assign(g, values)
    else this.list.push(g = { id: 'g' + randomBytes(4).toString('hex'), running: false, messages: [], ...values })
    this.changed()
    return { id: g.id }
  }

  remove(id: string) {
    this.stops.add(id)
    this.list.splice(this.list.indexOf(this.need(id)), 1)
    this.changed()
  }
  clear(id: string) {
    const g = this.need(id)
    if (g.running) throw new Error('Grup masih bekerja')
    g.messages = []
    this.changed()
  }
  stop(id: string) { this.stops.add(id) }

  send(id: string, text: string) {
    const g = this.need(id)
    if (g.running) throw new Error('Tunggu giliran ini selesai, atau hentikan dulu')
    if (!text.trim()) throw new Error('Tulis pesannya dulu')
    const members = g.members.flatMap((x) => { const a = this.m.store.account(x.id); return a ? [{ ...x, name: a.name }] : [] })
    const called = mentioned(text, members)
    const team = called.length ? members.filter((x) => called.includes(x.id)) : members
    if (!team.length) throw new Error('Grup ini tidak punya akun lagi')
    this.stops.delete(id)
    g.running = true
    g.messages = [...g.messages.slice(-KEPT), { at: Date.now(), from: 'user', text: text.trim(), state: 'done' }]
    this.changed()
    // Naming someone is asking just them, whatever the group's usual way of working.
    void this.work(g, team, text.trim(), called.length ? 'parallel' : g.mode).finally(() => { g.running = false; this.changed() })
  }

  private async work(g: Group, team: { id: string; role: string; name: string }[], question: string, mode: Group['mode']) {
    type Member = (typeof team)[number]
    const stopped = () => this.stops.has(g.id)
    const ask = async (who: Member, stage: string, task: string): Promise<Reply | null> => {
      if (stopped()) return null
      const message: GroupMessage = { at: Date.now(), from: who.id, text: '', stage, state: 'thinking' }
      g.messages.push(message)
      this.changed()
      const prompt = [
        `Pertanyaan: ${question}`, who.role && `Peran Anda: ${who.role}`, g.context.trim() && `Latar belakang:\n${g.context.trim()}`, task,
      ].filter(Boolean).join('\n\n')
      const got = await converse(this.m, who.id, prompt, stopped).catch((e: Error) => ({ state: 'failed' as const, reason: e.message, reply: undefined }))
      message.at = Date.now()
      message.text = got.reply ?? ''
      message.state = got.reply && got.state === 'sent' ? 'done' : 'failed'
      if (message.state === 'failed') message.reason = got.reason ?? 'Tidak ada balasan'
      this.changed()
      return got.reply ? { name: who.name, text: got.reply } : null
    }
    const all = async (who: Member[], stage: string, task: (x: Member) => string) => {
      const replies = new Map<string, Reply>()
      await this.m.each(who.map((x) => x.id), async (id) => {
        const member = who.find((x) => x.id === id)!
        const reply = await ask(member, stage, task(member))
        if (reply) replies.set(id, reply)
      })
      return replies
    }
    const [first, ...others] = team

    if (mode === 'parallel' || !others.length) { await all(team, 'Jawaban', () => ''); return }
    if (mode === 'rounds') {
      let last = await all(team, 'Putaran 1', () => '')
      for (let n = 2; n <= g.rounds && last.size > 1 && !stopped(); n++) {
        const before = last
        last = await all(team.filter((x) => before.has(x.id)), `Putaran ${n}`, (x) =>
          `Ini diskusi putaran ${n} dari ${g.rounds}. Pendapat peserta lain di putaran sebelumnya:\n\n${quote([...before].filter(([id]) => id !== x.id).map(([, r]) => r), 2500)}\n\n` +
          (n === g.rounds ? 'Ini putaran terakhir. Berikan kesimpulan akhir Anda dan sebutkan apa yang berubah dari pendapat sebelumnya.' : 'Tanggapi langsung: apa yang Anda setujui, apa yang Anda ragukan, dan apa yang terlewat.'))
      }
      return
    }
    if (mode === 'commander') {
      const plan = await ask(first, 'Pembagian tugas', `Anda memimpin tim ini:\n${others.map((x) => `- ${x.name}${x.role ? `: ${x.role}` : ''}`).join('\n')}\n\nBagi pekerjaannya. Untuk tiap anggota tulis namanya, tugasnya, dan hasil yang diminta. Jangan kerjakan tugasnya sekarang.`)
      if (!plan) return
      const done = await all(others, 'Pengerjaan', (x) => `${first.name} memimpin dan membagi tugas seperti ini:\n\n${cut(plan.text, 5000)}\n\nAnda adalah ${x.name}. Kerjakan bagian Anda saja sampai selesai.`)
      if (done.size) await ask(first, 'Kesimpulan', `Hasil kerja tim sudah masuk:\n\n${quote([...done.values()], 3500)}\n\nGabungkan menjadi satu jawaban akhir. Selesaikan perbedaan pendapat dan tutup dengan langkah berikutnya.`)
      return
    }
    const draft = await ask(first, 'Draf', 'Tulis jawaban versi pertama yang lengkap. Anggota lain akan memeriksanya.')
    if (!draft) return
    const reviews = await all(others, 'Pemeriksaan', () => `${first.name} menulis draf ini:\n\n${cut(draft.text, 7000)}\n\nPeriksa drafnya. Tunjukkan kesalahan, risiko, dan bagian yang kurang, dengan usul perbaikan yang jelas.`)
    if (reviews.size) await ask(first, 'Versi akhir', `Draf Anda sudah diperiksa:\n\n${quote([...reviews.values()], 3500)}\n\nTulis versi akhirnya. Pakai masukan yang benar, dan sebutkan singkat masukan yang tidak dipakai beserta alasannya.`)
  }
}
