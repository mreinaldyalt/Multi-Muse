import { sleep } from './chrome.ts'
import { SCRIPTS, type Live, type Manager, type Probe } from './manager.ts'
import { Proof, type Signal } from './rules.ts'
import type { Account, SendState } from './types.ts'

type Answer = Signal & { ok?: boolean; clicked?: boolean; reason?: string; state?: string; before?: object }
export type Outcome = { state: SendState; reason?: string }
export type Upload = { name: string; type: string; data: string }
/** `files`: the names of those that came with it, which are at the end of the text too. */
export type Message = { role: 'user' | 'muse'; text: string; files?: string[] }
type Reading = { /** How long ago the page was loaded, in milliseconds. */ age: number; frozen: boolean; url: string; title: string; matches: number; reply: string; messages: Message[] }

const REASONS: Record<string, string> = {
  notready: 'Tombol kirim belum aktif', nocomposer: 'Kotak pesan hilang sebelum kirim', stillready: 'Pesan belum terkirim',
  nofile: 'Lampirannya tidak ada di pesan', uploading: 'Lampiran belum selesai diunggah',
}
const CHUNK = 262_144
const REPLY_MS = 15 * 60_000

const act = (m: Manager, live: Live) => (name: string, args: object = {}) => m.chrome.run<Answer>(live.tab, SCRIPTS.broadcast, name, args).catch(() => null)
export const read = (m: Manager, live: Live, needle: string) => m.chrome.run<Reading>(live.tab, SCRIPTS.chat, needle).catch(() => null)

/** Out of sight Chrome may stop drawing a page, and then Muse stops as well: a message pressed away would never leave. */
async function lively(m: Manager, live: Live) { if (!live.viewed && (await read(m, live, ''))?.frozen) await m.stir(live.tab) }

/** Waits for the chat box and gives the page's address, or says why there is none. */
async function ready(m: Manager, live: Live, cancelled: () => boolean): Promise<{ url: string } | Outcome> {
  const step = act(m, live)
  const origin = new URL(m.muse).origin
  await m.emulate(live, true)
  let asks = 0
  for (let i = 0; i < 40; i++) {
    if (cancelled()) return { state: 'cancelled' }
    const seen = await step('detect')
    // Never type into a page that is not the service itself, whatever it looks like.
    if (seen?.state === 'composer' && new URL(seen.url).origin === origin) return { url: seen.url }
    if (seen?.state === 'login' && ++asks >= 4) return { state: 'failed', reason: 'Belum login' }
    await sleep(900)
  }
  return { state: 'failed', reason: 'Halaman Muse tidak siap' }
}

async function type(m: Manager, live: Live, text: string, cancelled: () => boolean): Promise<Outcome | null> {
  const step = act(m, live)
  for (let i = 0; i < 8; i++) {
    if (cancelled()) return { state: 'cancelled' }
    await lively(m, live)
    if ((await step('insert', { text }))?.ok) {
      await sleep(450)
      if ((await step('check', { text }))?.ok) return null
    }
    await sleep(1500)
  }
  return { state: 'failed', reason: 'Teks tidak bisa dimasukkan' }
}

/** Puts a file on the message and waits until the page shows it. Gives how the page looked before, to check again at sending. */
export async function attach(m: Manager, live: Live, file: Upload, cancelled: () => boolean): Promise<object | Outcome> {
  const step = act(m, live)
  await step('filestart')
  for (let at = 0; at < file.data.length; at += CHUNK) {
    if (!(await step('filechunk', { data: file.data.slice(at, at + CHUNK) }))?.ok) return { state: 'failed', reason: 'Lampiran tidak bisa dimasukkan' }
  }
  for (let i = 0; i < 200; i++) {
    if (cancelled()) return { state: 'cancelled' }
    const seen = await step('attach', { name: file.name, type: file.type })
    if (seen?.ok) return seen.before ?? {}
    if (seen?.reason === 'impossible' || seen?.reason === 'nofile') return { state: 'failed', reason: 'Muse tidak menerima lampiran ini' }
    await sleep(700)
  }
  return { state: 'failed', reason: 'Lampiran terlalu lama diunggah' }
}

const LOST = /\s*\n?(Delivery not confirmed|Not delivered)\s*$/i
/** The user's last message as it stands on the page, when Muse says it was not confirmed. */
export async function lostText(m: Manager, live: Live): Promise<string | null> {
  const look = () => m.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
  if ((await look())?.lost !== 'text') return null
  // The answer may only have been late.
  await sleep(3000)
  const again = await look()
  if (again?.lost !== 'text' || again.draft || again.busy) return null
  return (await read(m, live, ''))?.messages.findLast((x) => x.role === 'user')?.text.replace(LOST, '').trim() || null
}

/** Loads the page again, which shows what Muse really has: whether that message is among it. Null when that cannot be told. */
export async function reachedMuse(m: Manager, live: Live, text: string, among = false): Promise<boolean | null> {
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 200)
  await m.chrome.page(live.tab, 'Page.reload', {}, 45_000).catch(() => {})
  let last = '', same = 0
  for (let i = 0; i < 60 && m.chrome.targets.has(live.tab); i++) {
    await sleep(1000)
    await lively(m, live)
    const chat = await read(m, live, ''), now = JSON.stringify(chat?.messages ?? [])
    if (chat?.messages.slice(-6).some((x) => x.role === 'user' && (flat(x.text) === flat(text) || (among && x.text.replace(/\s+/g, ' ').includes(flat(text)))))) return true
    same = chat && now === last ? same + 1 : 0
    last = now
    // An empty page is one that is still loading, unless it stays that way.
    if (same >= (chat?.messages.length ? 5 : 12) && (await m.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null))?.state === 'composer') return false
  }
  return null
}

/** Waits for a sign that Muse has the message, on a slow line longer; false when it says it does not, null when there is none. */
async function confirmed(m: Manager, live: Live, needle: string, cancelled: () => boolean): Promise<boolean | null> {
  for (let i = 0; i < 25 && !cancelled(); i += 0.5) {
    await sleep(500)
    if (i % 2 === 0) await lively(m, live)
    const probe = await m.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
    if (probe?.lost) return false
    if ((await read(m, live, needle.slice(0, 70)))?.reply) return true
    if (i >= 11 && probe?.busy) return true
  }
  return cancelled() || null
}

/** Like `send`, and sends again what got lost on the way, after making sure that it did. */
export async function deliver(m: Manager, live: Live, text: string, cancelled: () => boolean, files: Upload[] = []): Promise<Outcome> {
  for (let i = 0; ; i++) {
    const got = await send(m, live, text, cancelled, files)
    if (got.state !== 'sent' && got.state !== 'unsure') return got
    const sure = got.state === 'sent' ? await confirmed(m, live, text.split('\n')[0], cancelled) : null
    if (sure) return got
    // What Muse has when it is asked anew settles it either way.
    const there = await reachedMuse(m, live, text, files.length > 0)
    if (there) return { state: 'sent' }
    // It never said that it was lost, so sending it again could make two of it.
    if (sure === null) return { state: 'unsure', reason: 'Tidak ada tanda Muse menerima pesannya. Lihat dulu di akunnya sebelum mengulang' }
    if (there === null || i >= 2) return { state: 'failed', reason: 'Pesan tidak sampai ke Muse, mungkin karena internet lambat' }
  }
}

/** Types one message into an account's chat and watches until it has really left. */
export async function send(m: Manager, live: Live, text: string, cancelled: () => boolean, files: Upload[] = []): Promise<Outcome> {
  const step = act(m, live)
  const needle = text.split('\n')[0]
  const start = await ready(m, live, cancelled)
  if ('state' in start) return start
  for (const [id, l] of [...m.live, ...m.ghosts]) if (l === live) m.usedAt.set(id, Date.now())
  const attached: { name: string; before: object }[] = []
  for (const file of files) {
    const before = await attach(m, live, file, cancelled)
    if ('state' in before) return before as Outcome
    attached.push({ name: file.name, before })
  }
  const stuck = await type(m, live, text, cancelled)
  if (stuck) return stuck

  // At most two presses, the second only when the text is still there seven seconds later.
  let presses = 0, pressedAt = 0, left = false, why = 'notready'
  for (let i = 0; i < (files.length ? 60 : 18) && !left; i++) {
    await sleep(i ? 1200 : 500)
    await lively(m, live)
    if (cancelled() && !presses) return { state: 'cancelled' }
    const allow = presses === 0 || (presses < 2 && Date.now() - pressedAt >= 7000)
    const reply = await step('send', { needle, allowClick: allow, clickedBefore: presses > 0, alternate: false, files: attached })
    if (reply?.clicked) { presses++; pressedAt = Date.now() }
    left = !!reply?.ok
    if (!left) why = reply?.reason ?? why
  }
  if (!left) return { state: presses ? 'unsure' : 'failed', reason: REASONS[why] ?? 'Gagal mengirim' }

  const proof = new Proof()
  const since = Date.now()
  let other = false, seen: Signal | null = null
  for (let i = 0; i < 35; i++) {
    await sleep(900)
    await lively(m, live)
    const signal = await step('verify', { needle })
    if (!signal) continue
    seen = signal
    if (proof.add(signal, start.url)) return { state: 'sent' }
    if (!other && Date.now() - since > 7000 && !signal.found && signal.composerHasText && !signal.isLogin) {
      other = true
      proof.reset()
      await step('send', { needle, allowClick: true, clickedBefore: true, alternate: true, files: attached })
    }
  }
  if (seen) console.log('kirim tanpa bukti:', JSON.stringify({ why, presses, found: seen.found, box: seen.composerPresent, clear: seen.composerClear, length: (seen as Answer & { length?: number }).length, wanted: needle.length, gone: seen.composerTextGone, button: seen.sendState, moved: seen.url !== start.url }))
  return { state: 'unsure', reason: 'Tidak ada bukti terkirim. Cek di akunnya sebelum mengulang' }
}

/** Asks an account's Muse something and waits for the whole answer. */
export function converse(m: Manager, id: string, text: string, stopped: () => boolean): Promise<Outcome & { reply?: string }> {
  return m.borrow(id, async (live, account) => {
    const quit = () => stopped() || live.leave
    const start = await ready(m, live, quit)
    if ('state' in start) return start
    await sleep(1200) // the conversation is drawn a little after the box
    const needle = text.replace(/\s+/g, ' ').trim().slice(0, 70)
    const before = await read(m, live, needle)
    const sent = await deliver(m, live, text, quit)
    if (sent.state !== 'sent' && sent.state !== 'unsure') return sent

    const from = Date.now()
    let last = '', since = from
    while (Date.now() - from < REPLY_MS) {
      await sleep(1800)
      if (stopped()) return { state: 'cancelled', reason: 'Dihentikan. Pesannya sudah terkirim' }
      if (live.leave) return { state: 'failed', reason: 'Akun dibuka di jendela sebelum balasannya selesai' }
      if (!m.chrome.alive) return { state: 'unsure', reason: 'Chrome tertutup sebelum balasannya selesai' }
      const page = await m.attend(id, live)
      if (page?.login === 'out' || page?.login === 'blocked') return { state: 'failed', reason: 'Akun keluar dari login' }
      const now = await read(m, live, needle)
      const fresh = !!now?.reply && (now.matches > (before?.matches ?? 0) || now.reply !== before?.reply)
      const text = fresh ? now!.reply : ''
      if (text !== last || !page || page.busy || page.waiting) { last = text; since = Date.now() }
      // Some answers come in several parts with a pause between them.
      else if (text && Date.now() - since > 7000) return { state: 'sent', reply: text }
      else if (!text && Date.now() - since > 120_000) return { state: 'unsure', reason: 'Terkirim, tetapi balasannya tidak terbaca' }
    }
    return { state: 'unsure', reason: 'Muse belum selesai setelah 15 menit. Lihat di akunnya', reply: last || undefined }
  })
}

export function readChat(m: Manager, id: string): Promise<{ title: string; url: string; messages: Message[] }> {
  return m.borrow(id, async (live) => {
    const start = await ready(m, live, () => live.leave)
    if ('state' in start) throw new Error(start.reason ?? 'Dibatalkan')
    let seen: Reading | null = null
    for (let i = 0; i < 6; i++) {
      await sleep(1000)
      const now = await read(m, live, '')
      if (now?.messages.length && now.messages.length === seen?.messages.length) return now
      seen = now
    }
    if (!seen?.messages.length) throw new Error('Percakapan di akun ini tidak terbaca')
    return seen
  })
}

/** Leaves text in the box of an account's window for the user to look over and send. */
export async function compose(m: Manager, id: string, text: string) {
  const live = await m.openScreen(id)
  live.held++
  try {
    const start = await ready(m, live, () => false)
    if ('state' in start) throw new Error(start.reason)
    const probe = await m.chrome.run<{ draft: boolean }>(live.tab, SCRIPTS.probe)
    if (probe?.draft) throw new Error('Masih ada pesan yang belum dikirim di akun ini')
    const stuck = await type(m, live, text, () => false)
    if (stuck) throw new Error(stuck.reason)
  } finally {
    live.held--
  }
}

export function handoffText(from: Account, chat: { title: string; messages: Message[] }, wish: string): string {
  const lines = chat.messages.map((x) => `${x.role === 'user' ? 'Saya' : 'Muse'}: ${x.text}`)
  let size = 0, at = lines.length
  while (at > 0 && size + lines[at - 1].length < 14_000) size += lines[--at].length
  const kept = at < lines.length ? lines.slice(at) : [lines.at(-1)!.slice(-14_000)]
  return [
    'Lanjutkan pekerjaan dari percakapan lain. Di bawah ini catatannya, dari yang paling lama ke yang terbaru.',
    wish.trim() && `Yang saya minta sekarang: ${wish.trim()}`,
    `--- Catatan dari ${from.name} ---`, ...kept, '--- Akhir catatan ---',
    'Jangan ulangi yang sudah selesai. Sebutkan singkat posisi terakhirnya, lalu teruskan.',
  ].filter(Boolean).join('\n\n')
}
