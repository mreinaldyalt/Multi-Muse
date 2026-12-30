import type { AccountView, Snapshot } from '../../server/types.ts'

export type { AccountView, Batch, Broadcast, ExtensionState, Group, Library, LogEntry, Settings, Snapshot } from '../../server/types.ts'

export const panel = $state<{ data: Snapshot | null; online: boolean; toast: { text: string; bad: boolean } | null }>({ data: null, online: false, toast: null })

/** The panel's own window, where the real Muse can be laid in. Any other browser gets pictures of it. */
export const app = new URLSearchParams(location.search).has('app')
export function connect() {
  const events = new EventSource('/api/events')
  events.onmessage = (e) => {
    const next = JSON.parse(e.data) as Snapshot
    if (panel.data && localStorage.getItem('notif') === '1') announce(panel.data, next)
    // A page from the version before would not fit the new program.
    if (panel.data && panel.data.update.version !== next.update.version) return location.reload()
    if (panel.data && next.settings.updateNotify && next.update.phase === 'ready' && panel.data.update.phase !== 'ready' && document.hidden && Notification.permission === 'granted') new Notification('Multi Muse', { body: `Versi ${next.update.next} siap. Mulai ulang untuk memakainya`, tag: 'pembaruan' })
    panel.data = next
    panel.online = true
  }
  events.addEventListener('go', (e) => { if (app) show((e as MessageEvent).data) })
  events.addEventListener('say', (e) => { const { text, bad } = JSON.parse((e as MessageEvent).data); say(text, bad) })
  events.onerror = () => { panel.online = false }
}

/** Tells Windows about an account that needs the user, when it starts to. */
function announce(before: Snapshot, now: Snapshot) {
  if (Notification.permission !== 'granted') return
  for (const a of now.accounts) {
    const old = before.accounts.find((b) => b.id === a.id)
    if (!old) continue
    const text = a.waiting && !old.waiting && !a.autoApprove ? 'Menunggu izin Anda' : a.login === 'out' && old.login === 'in' ? 'Diminta login lagi' : ''
    if (!text) continue
    const note = new Notification(a.name, { body: text, tag: a.id })
    note.onclick = () => { window.focus(); show(a.id); note.close() }
  }
}

/** Whatever is marked `data-over` stays visible above the Muse laid into the panel: that window is left open there. */
let sent = '', sending = false
export function reveal(again = false) {
  if (!app) return
  requestAnimationFrame(async () => {
    if (sending) return void setTimeout(reveal, 15)
    // A little around it too: the hole itself has hard edges, which would make round corners look torn.
    const holes = [...document.querySelectorAll<HTMLElement>('[data-over]')].map((e) => { const r = e.getBoundingClientRect(); return [r.x - 2, r.y - 2, r.width + 4, r.height + 4, Number(e.dataset.over) + 2] })
    const now = JSON.stringify({ holes, scale: devicePixelRatio })
    if (now === sent && !again) return
    sent = now
    sending = true
    try { await fetch('/api/screen/holes', { method: 'POST', headers: { 'x-multi-muse': '1' }, body: now }) } catch { sent = '' }
    sending = false
  })
}

/** Brings an account's Muse up in the panel. */
export const show = (id: string) => { location.hash = 'muse/' + id }

let hide: ReturnType<typeof setTimeout> | undefined
export function say(text: string, bad = false) {
  clearTimeout(hide)
  panel.toast = { text, bad }
  hide = setTimeout(() => { panel.toast = null }, bad ? 7000 : 3500)
}

/** Asks the server for something. A refusal is shown to the user and gives null. */
export async function ask<T = object>(action: string, body: object = {}): Promise<T | null> {
  try {
    const reply = await fetch('/api/' + action, { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify(body) })
    const answer = await reply.json()
    if (!reply.ok) throw new Error(answer.error)
    return answer as T
  } catch (e) {
    say(e instanceof TypeError ? 'Program tidak berjalan. Jalankan lagi Multi Muse.exe' : (e as Error).message, true)
    return null
  }
}

export type Tone = 'live' | 'wait' | 'bad' | 'calm' | 'off'
export function status(a: AccountView): { text: string; tone: Tone } {
  if (a.phase === 'opening') return { text: 'Membuka', tone: 'calm' }
  if (a.measuring && a.phase === 'closed') return { text: 'Memeriksa akun', tone: 'calm' }
  if (a.pendingImport) return { text: 'Cookie siap dipasang', tone: 'calm' }
  if (a.waiting && a.phase === 'awake') return { text: 'Menunggu izin', tone: 'wait' }
  if (a.login === 'blocked') return { text: 'Dibatasi Meta', tone: 'bad' }
  if (a.login === 'out') return { text: 'Perlu login', tone: 'bad' }
  if (a.hidden) return { text: a.busy ? 'Muse sedang bekerja' : 'Dicek di latar', tone: 'live' }
  if (a.phase === 'closed' && a.watched) return { text: a.lookedAt ? `Dipantau, dicek ${when(a.lookedAt)}` : 'Dipantau, menunggu giliran', tone: 'calm' }
  if (a.phase === 'closed') return { text: 'Tertutup', tone: 'off' }
  if (a.phase === 'resting') return { text: a.autoApprove ? 'Istirahat, dicek berkala' : 'Istirahat', tone: 'calm' }
  if (a.busy) return { text: 'Muse sedang bekerja', tone: 'live' }
  return { text: a.window ? (a.minimized ? 'Jendela diminimize' : 'Di jendela Chrome') : 'Terbuka', tone: 'live' }
}

const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' })
export function when(at: number): string {
  const date = new Date(at)
  return date.toDateString() === new Date().toDateString() ? clock.format(date) : `${day.format(date)} ${clock.format(date)}`
}

export function save(name: string, text: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }))
  link.download = name.replace(/[\\/:*?"<>|]+/g, '-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
/** For Excel, which would run a cell that starts like a formula. */
export const csv = (rows: (string | number)[][]) => '\uFEFF' + rows.map((r) => r.map((c) => {
  const text = typeof c === 'string' && /^[=+\-@\t]/.test(c) ? "'" + c : String(c)
  return `"${text.replace(/"/g, '""')}"`
}).join(',')).join('\r\n')

export async function saveCookies(ids: string[], label: string) {
  const answer = await ask<{ text: string; accounts: number }>('export', { ids })
  if (!answer) return
  save(`kkcm-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'akun'}.json`, answer.text)
  say(`Cookie ${answer.accounts} akun disimpan. Berkas ini sama dengan kata sandi, jangan dibagikan`)
}
