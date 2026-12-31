import { execFile, spawn } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { freemem, totalmem } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openInUsersBrowser } from './browser.ts'
import { Chrome, sleep } from './chrome.ts'
import { encodeCookies, inSite, nameFromFile, parseCookies, serveSite, type Parsed } from './cookies.ts'
import { Mail } from './mail.ts'
import { Manager } from './manager.ts'
import { guardPage, webPage, openPage, restPage } from './pages.ts'
import { Store } from './store.ts'
import { Screens, size } from './screen.ts'
import { spot, Stage } from './stage.ts'
import { Web } from './web.ts'
import { Vault } from './vault.ts'
import { Batches, splitPrompts } from './batch.ts'
import { lock, unlock } from './backup.ts'
import { compose, deliver, handoffText, lostText, reachedMuse, readChat } from './chat.ts'
import { Downloads, keep, reveal } from './downloads.ts'
import { Files } from './files.ts'
import { Inbox } from './inbox.ts'
import { Groups } from './group.ts'
import { Shelf, toSkill } from './library.ts'
import { parseProxy, timeProxy } from './proxy.ts'
import { Assistants } from './assistant.ts'
import { Parcels } from './parcel.ts'
import { Tasks } from './tasks.ts'
import { Updater } from './update.ts'
import type { Account, Cookie, Library, Settings, Snapshot } from './types.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'web', 'dist')
const DATA = process.env.MM_DATA ?? join(ROOT, 'data')
const PORT = Number(process.env.MM_PORT ?? 7788)
const MUSE = process.env.MM_MUSE ?? 'https://muse.ai/'
const HOME = `http://localhost:${PORT}`
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
}

/** The panel as it was when the program started: a newer one, put here meanwhile, would not fit this server. */
const PAGES = new Map((readdirSync(DIST, { recursive: true }) as string[]).filter((f) => TYPES[extname(f)] && statSync(join(DIST, f)).isFile())
  .map((f) => ['/' + f.replaceAll('\\', '/'), readFileSync(join(DIST, f))]))

serveSite(new URL(MUSE).hostname)
const store = new Store(DATA)
const chrome = new Chrome(join(DATA, 'chrome'))
const manager = new Manager(store, chrome, HOME, MUSE)
const files = new Files(store)
const tasks = new Tasks(manager, files)
const groups = new Groups(manager)
const batches = new Batches(manager)
const assistants = new Assistants(manager, tasks, files)
// Only the real one follows the releases; tests have data of their own, and releases of their own when they want any.
const releases = process.env.MM_RELEASES ?? (process.env.MM_DATA ? '' : undefined)
const updater = new Updater(ROOT, DATA, releases)
const shelf = new Shelf(store, () => manager.onChange())
const screens = new Screens(manager, join(DATA, 'unggah'))
const web = new Web(manager, HOME), downloads = new Downloads()
const mail = new Mail(store), inbox = new Inbox(manager, mail)
assistants.mail = mail
assistants.parcels = new Parcels(manager, files, downloads)
assistants.inbox = inbox
inbox.onAssign = (id) => assistants.connect(id)
inbox.busy = () => assistants.view().length > 0
inbox.line.onAsk = async (who, steps, more) => {
  const from = Date.now(), verbs = steps.split('\n').map((l) => l.trim().split(/\s/)[0]).join('+')
  // What each call costs, without what was in it.
  const cost = (n: number, what: string) => console.log(`${new Date(from).toLocaleTimeString('id-ID')} ${verbs.slice(0, 80)}: ${((Date.now() - from) / 1000).toFixed(1)} dtk, ${n} huruf${what}`)
  try { const got = await assistants.direct(who, steps, more); cost(got.text.length, got.image ? ' + gambar' : ''); return got } catch (e) { cost((e as Error).message.length, ' (gagal)'); throw e }
}
inbox.line.onChange = () => { push(); if (inbox.line.up) for (const a of assistants.view()) assistants.connect(a.account) }
assistants.web = web
// A message that got lost in an account that is open is sent again, once for each time.
const saving = new Set<string>()
manager.onLost = (id, live) => {
  if (saving.has(id)) return
  saving.add(id)
  void (async () => {
    const text = await lostText(manager, live)
    if (!text || live.held) return
    live.held++
    try {
      if (await reachedMuse(manager, live, text) !== false) return
      const got = await deliver(manager, live, text, () => !chrome.targets.has(live.tab))
      store.note({ account: id, kind: got.state === 'sent' ? 'info' : 'error', text: got.state === 'sent' ? 'Pesan yang tidak sampai ke Muse dikirim ulang' : got.reason ?? 'Pesan tidak sampai ke Muse' })
    } finally { live.held-- }
  })().catch((e: Error) => manager.fail(id, e)).finally(() => setTimeout(() => saving.delete(id), 60_000))
}
const stage = new Stage(manager, () => web.screen())
// Pictures cost far more than the real thing, so not both at a time.
screens.shownElsewhere = () => !!manager.panelTab()
const bring = (id: string) => { for (const l of listeners) l.write(`event: go\ndata: ${id}\n\n`) }
chrome.onKey = (n) => { const a = store.accounts[n - 1]; if (a) bring(a.id) }
assistants.onShow = bring
assistants.onSay = tasks.onDone = (text, bad) => { for (const l of listeners) l.write(`event: say\ndata: ${JSON.stringify({ text, bad })}\n\n`) }
chrome.onDownload = (method, params) => downloads.hear(method, params)
downloads.onDone = (name, file, tab) => {
  store.note({ account: manager.ownerOf(tab), kind: 'info', text: `Mengunduh ${name}`, detail: file, file })
  assistants.onSay(`${name} tersimpan di ${dirname(file)}. Buka lewat Aktivitas`, false)
  push()
}
downloads.onFailed = (name, tab) => { store.note({ account: manager.ownerOf(tab), kind: 'error', text: `Unduhan ${name} gagal atau dibatalkan` }); push() }
const listeners = new Set<ServerResponse>()
let memory: Snapshot['memory'] = null

const snapshot = (): Snapshot => ({
  accounts: manager.view(), assistants: assistants.view(), inbox: inbox.view(), letters: mail.view(), update: updater.state, web: web.view(), files: files.list, settings: store.settings, log: store.log.slice(-200), broadcast: tasks.broadcast, waiting: tasks.waiting, watch: manager.watchInfo(),
  collecting: manager.collecting,
  revs: { groups: groups.rev, batch: batches.rev, library: shelf.rev },
  chrome: { running: chrome.alive, name: chrome.name, version: chrome.version }, memory,
})

let queued = false
function push() {
  if (queued || !listeners.size) return
  queued = true
  setTimeout(() => {
    queued = false
    const line = `data: ${JSON.stringify(snapshot())}\n\n`
    for (const l of listeners) l.write(line)
  }, 120)
}
updater.onChange = web.onChange = mail.onChange = push
const forward = manager.onChange
manager.onChange = () => { assistants.regrouped(); forward(); web.sync(); push() }

/** Asked for only while the panel is open, since listing processes is not free. */
async function measureMemory() {
  if (!chrome.alive) { memory = null; return }
  if (!listeners.size) return
  try {
    const ours = new Set(await chrome.processes())
    const image = chrome.name === 'Microsoft Edge' ? 'msedge.exe' : chrome.name === 'Brave' ? 'brave.exe' : 'chrome.exe'
    const csv = await new Promise<string>((done, fail) =>
      execFile('tasklist', ['/fo', 'csv', '/nh', '/fi', `imagename eq ${image}`], { windowsHide: true }, (e, out) => (e ? fail(e) : done(out))))
    let kb = 0
    for (const line of csv.split('\n')) {
      const cells = line.trim().split('","')
      if (cells.length >= 5 && ours.has(Number(cells[1]))) kb += Number(cells[4].replace(/\D/g, ''))
    }
    memory = { chromeMb: Math.round(kb / 1024), processes: ours.size, freeMb: Math.round(freemem() / 1048576), totalMb: Math.round(totalmem() / 1048576) }
    push()
  } catch { /* shown again at the next round */ }
}
setInterval(measureMemory, 20_000)
setInterval(() => void tasks.keepUsage().catch(() => {}), 10_000)

// --- the panel's requests --------------------------------------------------------

let preview: { token: string; items: Parsed[] } = { token: '', items: [] }
type Backup = { accounts: Account[]; sessions: Record<string, Cookie[]>; proxies: Record<string, string>; library: Library; groups: typeof groups.list }
type Body = Record<string, any>
const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x) => typeof x === 'string') : [])

const actions: Record<string, (b: Body) => unknown> = {
  'account/add': (b) => ({ id: manager.add(typeof b.name === 'string' ? b.name : undefined).id }),
  'account/change': (b) => manager.change(b.id, b),
  'account/approve-all': (b) => manager.approveAll(b.on === true),
  'account/move': (b) => { if (b.leave !== b.join) manager.change(b.id, { leave: b.leave, join: b.join }); manager.move(b.id, Number(b.to)) },
  'account/remove': async (b) => { await assistants.remove(b.id); inbox.forget(b.id); mail.forget(b.id); await manager.remove(b.id) },
  'team/save': (b) => {
    const old = String(b.old ?? ''), name = manager.saveTeam(old, String(b.name ?? ''), ids(b.ids))
    assistants.renamed(old, name)
    return { name }
  },
  'team/remove': (b) => manager.removeTeam(String(b.name)),
  'account/open': async (b) => { await manager.open(b.id) },
  'screen/input': (b) => screens.input(b.id, Array.isArray(b.events) ? b.events : []),
  'screen/away': (b) => screens.away(b.id, b.away === true),
  'screen/size': (b) => screens.resize(b.id, size(b.w, b.h, b.s)),
  'screen/place': (b) => stage.place(b.id, spot(b)),
  'screen/holes': (b) => stage.holes(b.holes, Math.max(0.5, Math.min(5, Number(b.scale) || 1))),
  'web/go': (b) => web.go(String(b.to ?? ''), b.fresh === true),
  'web/new': () => web.blank(),
  'web/pick': (b) => web.pick(String(b.id)),
  'web/close': (b) => web.close(String(b.id)),
  'web/move': (b) => web.move(String(b.to)),
  'web/share': (b) => assistants.share(b.id),
  'screen/leave': (b) => stage.leave(b.id),
  'screen/go': (b) => stage.shows(b.id) ? stage.go(b.id, String(b.to)) : screens.go(b.id, String(b.to)),
  'screen/tab': (b) => stage.shows(b.id) ? stage.tab(b.id, String(b.tab), b.close === true) : screens.tab(b.id, String(b.tab), b.close === true),
  'screen/copy': (b) => screens.copy(b.id),
  'screen/answer': (b) => screens.answer(b.id, b.accept === true, typeof b.text === 'string' ? b.text : undefined),
  'screen/files': (b) => screens.files(b.id, (Array.isArray(b.files) ? b.files as Body[] : []).map((f) => ({ name: String(f.name).slice(0, 200), type: String(f.type ?? ''), data: String(f.data ?? '') })), b.asked === true),
  'account/close': (b) => manager.close(b.id),
  'account/rest': (b) => manager.restNow(b.id),
  'account/extension': async (b) => { await manager.showExtension(b.id) },
  'assistant/open': (b) => assistants.open(b.id),
  'assistant/save': (b) => assistants.save(b.id, b),
  'assistant/remove': (b) => assistants.remove(b.id),
  'inbox/connect': () => { void inbox.connect() },
  'inbox/disconnect': () => inbox.disconnect(),
  'inbox/assign': (b) => assistants.hear(b.id, ids(b.ids)),
  'file/add': (b) => { const f = files.add(b); push(); return f },
  // A copy among the user's downloads, shown there; never over something that has that name already.
  'file/save': (b) => { const file = files.list.find((f) => f.id === b.id); if (!file) throw new Error('Berkasnya sudah dihapus'); reveal(keep(file.name, files.bytes(file.id))) },
  'file/remove': (b) => { files.remove(b.id); push() },
  'extension/talk': (b) => manager.talkExtension(b.id),
  'extension/state': (b) => manager.extensionState(b.id),
  'account/proxy': (b) => manager.setProxy(b.id, typeof b.address === 'string' ? b.address : null),
  'account/proxy-test': async (b) => {
    const address = store.proxy(b.id)
    if (!address) throw new Error('Akun ini tidak memakai proxy')
    return { ms: await timeProxy(parseProxy(address), new URL(MUSE).hostname) }
  },
  'account/chat': async (b) => {
    const chat = await readChat(manager, b.id)
    return { title: chat.title, text: `# ${chat.title}\n\n${chat.url}\n\n` + chat.messages.map((m) => `**${m.role === 'user' ? 'Saya' : 'Muse'}**\n\n${m.text}`).join('\n\n') + '\n' }
  },
  'account/handoff': async (b) => {
    const from = store.account(b.from), to = store.account(b.to)
    if (!from || !to || from === to) throw new Error('Pilih akun tujuan yang lain')
    const chat = await readChat(manager, from.id)
    await compose(manager, to.id, handoffText(from, chat, String(b.wish ?? '')))
    store.note({ account: to.id, kind: 'info', text: `Percakapan dari ${from.name} disiapkan di kotak pesan` })
  },
  'account/compose': (b) => compose(manager, b.id, String(b.text ?? '')),
  'account/visit': (b) => manager.visitUrl(b.id, String(b.url ?? '')),
  'usage/history': () => ({ rows: store.usageHistory() }),
  'groups/list': () => ({ groups: groups.list }),
  'groups/save': (b) => groups.save(b),
  'groups/remove': (b) => groups.remove(b.id),
  'groups/clear': (b) => groups.clear(b.id),
  'groups/send': async (b) => { groups.send(b.id, String(b.text ?? '')) },
  'groups/stop': (b) => groups.stop(b.id),
  'batch/get': () => ({ job: batches.job }),
  'batch/start': (b) => batches.start(splitPrompts(String(b.text ?? ''), String(b.split), Number(b.times)), ids(b.ids), b.strategy === 'turns' ? 'turns' : 'quota', Number(b.gap)),
  'batch/stop': () => batches.stop(),
  'library/get': () => shelf.data,
  'library/prompt': (b) => shelf.savePrompt(b),
  'library/import': (b) => shelf.importPrompts(Array.isArray(b.files) ? b.files : []),
  'library/export': (b) => {
    const prompt = shelf.data.prompts.find((p) => p.id === b.id)
    if (!prompt) throw new Error('Prompt tidak ditemukan')
    return { text: toSkill(prompt) }
  },
  'library/link': (b) => shelf.saveLink(b, MUSE),
  'library/remove': (b) => shelf.remove(b.id),
  'backup/save': async (b) => {
    const sessions: Backup['sessions'] = {}, proxies: Backup['proxies'] = {}
    for (const a of store.accounts) {
      const cookies = store.session(a.id) ?? (manager.live.has(a.id) ? await manager.cookiesOf(a.id) : null)
      if (cookies) sessions[a.id] = cookies
      const proxy = store.proxy(a.id)
      if (proxy) proxies[a.id] = proxy
    }
    const all: Backup = { accounts: store.accounts, sessions, proxies, library: shelf.data, groups: groups.list }
    return { text: lock(all, String(b.password ?? '')), accounts: store.accounts.length }
  },
  // Accounts already here are left alone: their login is newer than the one in the file.
  'backup/restore': async (b) => {
    const all = unlock<Backup>(String(b.text ?? ''), String(b.password ?? ''))
    let added = 0
    for (const a of all.accounts) {
      if (!/^a[0-9a-f]{8}$/.test(a.id) || store.account(a.id)) continue
      const { proxy, proxyPort, imported, ...rest } = a
      store.accounts.push({ ...rest, login: 'unknown', autoApprove: false })
      if (all.sessions[a.id]) store.setPending(a.id, all.sessions[a.id])
      if (all.proxies[a.id]) await manager.setProxy(a.id, all.proxies[a.id])
      added++
    }
    for (const p of all.library.prompts) if (!shelf.data.prompts.some((x) => x.id === p.id)) shelf.data.prompts.push(p)
    for (const l of all.library.links) if (!shelf.data.links.some((x) => x.id === l.id)) shelf.data.links.push(l)
    shelf.changed()
    groups.add(all.groups)
    store.save()
    push()
    return { added }
  },
  'account/usage': async (b) => { await tasks.measure(b.id) },
  'account/check': async (b) => { void tasks.check(ids(b.ids)) },
  'import/preview': (b) => {
    const items = (Array.isArray(b.files) ? b.files : []).flatMap((f: Body) => parseCookies(String(f.text ?? ''), nameFromFile(String(f.name ?? ''))))
      .filter((i) => i.cookies.length || i.expired || i.foreign)
    preview = { token: String(Date.now()), items }
    return {
      token: preview.token,
      items: items.map((i) => ({
        name: i.account, cookies: i.cookies.length, expired: i.expired,
        muse: i.cookies.some((c) => inSite(c.domain, 'muse.ai')),
        match: store.accounts.find((a) => a.name.toLowerCase() === i.account.toLowerCase())?.id ?? null,
      })),
    }
  },
  'import/apply': async (b) => {
    if (b.token !== preview.token) throw new Error('Berkas sudah berganti, pilih ulang berkasnya')
    const done: string[] = []
    for (const choice of (Array.isArray(b.choices) ? b.choices : []) as Body[]) {
      const item = preview.items[choice.index]
      if (!item?.cookies.length) continue
      const account = store.account(choice.target) ?? manager.add(item.account)
      await manager.replaceLogin(account.id, item.cookies)
      done.push(account.id)
    }
    preview = { token: '', items: [] }
    manager.onChange()
    return { ids: done }
  },
  export: async (b) => {
    const accounts = []
    for (const id of ids(b.ids)) {
      const cookies = await manager.cookiesOf(id)
      if (cookies.length) accounts.push({ name: store.account(id)!.name, cookies })
    }
    if (!accounts.length) throw new Error('Belum ada cookie login di akun yang dipilih')
    return { text: encodeCookies(accounts), accounts: accounts.length }
  },
  'broadcast/start': (b) => { tasks.startBroadcast(ids(b.ids), String(b.text ?? ''), ids(b.files)) },
  'broadcast/cancel': () => tasks.cancelBroadcast(),
  // Which file is looked up here: a page never gets to say what is opened.
  'download/show': (b) => {
    const file = store.log.findLast((l) => l.at === b.at && l.file)?.file
    if (!file) throw new Error('Catatan unduhannya sudah tidak ada')
    reveal(file)
  },
  'log/clear': () => { store.clearLog(); push() },
  settings: (b) => {
    const s: Settings = store.settings
    if (['fast', 'balanced', 'light'].includes(b.pace)) s.pace = b.pace
    if ([0, 5, 10, 30].includes(b.sleepAfter)) s.sleepAfter = b.sleepAfter
    if (['system', 'light', 'dark'].includes(b.theme)) s.theme = b.theme
    if ([0, 6, 12, 24].includes(b.quotaEvery)) s.quotaEvery = b.quotaEvery
    if ([0, 1, 2, 4, 6, 10, 15].includes(b.atOnce)) s.atOnce = b.atOnce
    for (const key of ['resume', 'approveNew', 'updateDownload', 'updateRestart', 'updateNotify', 'free'] as const) if (typeof b[key] === 'boolean') s[key] = b[key]
    store.save()
    if (typeof b.free === 'boolean') for (const a of assistants.view()) assistants.connect(a.account)
    push()
    if (b.updateDownload === true) void lookForUpdate()
  },
  'update/look': () => updater.look(true, true),
  // Refused while something would be lost by it, unless the user has seen that and still wants it.
  'update/restart': async (b) => {
    const why = b.force === true ? '' : await occupied()
    if (why) return { why }
    updater.apply()
    setTimeout(() => void quit(true), 200)
    return { why: '' }
  },
  credit: () => openInUsersBrowser('https://instagram.com/reinaldyalaratte', chrome.running),
  quit: () => { setTimeout(quit, 200) },
}

function readBody(req: IncomingMessage): Promise<Body> {
  return new Promise((done, fail) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (d: Buffer) => {
      size += d.length
      if (size > 30_000_000) { fail(new Error('Berkas terlalu besar')); req.destroy() } else parts.push(d)
    })
    req.on('end', () => { try { done(JSON.parse(Buffer.concat(parts).toString() || '{}')) } catch { fail(new Error('Permintaan tidak terbaca')) } })
    req.on('error', fail)
  })
}

function send(res: ServerResponse, code: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', ...extra })
  res.end(body)
}
const json = (res: ServerResponse, code: number, value: unknown) => send(res, code, 'application/json', JSON.stringify(value ?? {}))

/** Settled once the stored logins can be read and the proxies run; nothing is done for the panel before that. */
let prepared = () => {}
const ready = new Promise<void>((done) => { prepared = done })

/** The panel runs its own code and talks to its own server, whatever a name or a page title may contain. */
const PANEL_ONLY = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

async function handle(req: IncomingMessage, res: ServerResponse) {
  // The panel can hand out logins, so only itself may talk to this server: not other sites, not other names for this address.
  const host = req.headers.host ?? ''
  if (host !== `localhost:${PORT}` && host !== `127.0.0.1:${PORT}`) return json(res, 403, { error: 'Alamat tidak dikenal' })
  const url = new URL(req.url ?? '/', `http://${host}`)
  const path = url.pathname
  if (path.startsWith('/api/')) {
    if (path === '/api/ping') return json(res, 200, { app: 'multi-muse' })
    const site = req.headers['sec-fetch-site']
    if (site && site !== 'same-origin') return json(res, 403, { error: 'Ditolak' })
    if (path === '/api/events') {
      if (!site) return json(res, 403, { error: 'Ditolak' })
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      res.write(`data: ${JSON.stringify(snapshot())}\n\n`)
      listeners.add(res)
      req.on('close', () => listeners.delete(res))
      if (!memory) void measureMemory()
      return
    }
    if (path === '/api/screen') {
      if (req.headers['x-multi-muse'] !== '1') return json(res, 403, { error: 'Ditolak' })
      await ready
      const q = url.searchParams
      try { return await screens.watch(q.get('id') ?? '', size(q.get('w'), q.get('h'), q.get('s')), q.get('v') === '1', res) } catch (e) {
        if (res.headersSent) return void res.end()
        return json(res, 409, { error: e instanceof Error ? e.message : String(e) })
      }
    }
    const action = Object.hasOwn(actions, path.slice(5)) ? actions[path.slice(5)] : undefined
    if (!action || req.method !== 'POST') return json(res, 404, { error: 'Tidak ada' })
    if (req.headers['x-multi-muse'] !== '1') return json(res, 403, { error: 'Ditolak' })
    try {
      const body = await readBody(req)
      if (path !== '/api/show') await ready
      return json(res, 200, await action(body))
    } catch (e) {
      return json(res, 400, { error: e instanceof Error ? e.message : String(e) })
    }
  }
  const [, kind, id] = path.split('/')
  const account = id ? store.account(id) : undefined
  if (path === '/web') return send(res, 200, TYPES['.html'], webPage())
  if (path === '/guard') return send(res, 200, TYPES['.html'], guardPage())
  if (kind === 'open' && account) return send(res, 200, TYPES['.html'], openPage(account.name, account.color))
  if (kind === 'rest' && account) return send(res, 200, TYPES['.html'], restPage(account.id, account.name, account.color))
  if (kind === 'wake' && account) {
    const to = await manager.wakeUrl(account.id).catch(() => null)
    res.writeHead(to ? 302 : 204, to ? { location: to, 'cache-control': 'no-store' } : {})
    return res.end()
  }
  const file = PAGES.get(path === '/' ? '/index.html' : path)
  if (!file) return send(res, 404, 'text/plain', 'Tidak ada')
  send(res, 200, TYPES[extname(path)] ?? TYPES['.html'], file, path.startsWith('/assets/') ? { 'cache-control': 'max-age=31536000, immutable' } : { 'content-security-policy': PANEL_ONLY })
}

// --- start and stop ---------------------------------------------------------------

/** Opens the panel where the user already is: the browser they have open, else their default one. */
function showPanel() {
  if (process.env.MM_PANEL === '0') return
  // A window of our own can hold the real Muse; a page in someone else's browser can only show pictures of it.
  if (chrome.installed) return void manager.openPanel().catch(() => openInUsersBrowser(HOME, chrome.running))
  openInUsersBrowser(HOME, chrome.running)
}

async function quit(again = false) {
  const open = assistants.view().filter((s) => s.open).map((s) => s.account)
  store.save()
  manager.watching = false
  manager.ending = true
  await Promise.race([chrome.end(), sleep(8000)])
  await sleep(500)
  if (again) {
    if (open.length) store.write('buka.json', open)
    const exe = join(ROOT, 'Multi Muse.exe')
    // It waits for this one to be gone, and goes back to the version before should the new one not start.
    spawn(exe, ['--after', String(process.pid)], { cwd: ROOT, detached: true, stdio: 'ignore' }).unref()
  }
  process.exit(0)
}

// --- newer versions ----------------------------------------------------------------

const lookForUpdate = async () => { if (releases !== '') await updater.look(store.settings.updateDownload) }

/** What a restart would cut short, in words for the user. */
async function occupied(): Promise<string> {
  if (tasks.broadcast?.running || tasks.waiting) return 'Broadcast masih berjalan'
  if (batches.job?.running) return 'Antrean masih berjalan'
  if (groups.list.some((g) => g.running)) return 'Diskusi masih berjalan'
  const writing = await manager.drafts()
  return writing.length ? `Masih ada pesan yang belum dikirim di ${writing.join(', ')}` : ''
}

let restarting = false
/** By itself only when nobody is at the computer for a minute, so nothing is ever taken from under someone's hands. */
async function restartWhenQuiet() {
  if (restarting || !store.settings.updateRestart || updater.state.phase !== 'ready') return
  restarting = true
  try {
    if (await chrome.idle() < 60_000 || await occupied()) return
    updater.apply()
    await quit(true)
  } catch (e) { store.note({ kind: 'error', text: (e as Error).message }) } finally { restarting = false }
}

const server = createServer((req, res) => {
  handle(req, res).catch((e: Error) => { if (!res.headersSent) json(res, 500, { error: e.message }); else res.end() })
})
server.on('error', async (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRINUSE') throw e
  const other = await fetch(`${HOME}/api/ping`, { signal: AbortSignal.timeout(2000) }).then((r) => r.json()).catch(() => null) as { app?: string } | null
  if (other?.app !== 'multi-muse') {
    console.error(`Port ${PORT} dipakai program lain. Tutup program itu lalu jalankan lagi.`)
    process.exit(1)
  }
  // Already running: bring its panel forward instead of starting twice.
  await fetch(`${HOME}/api/show`, { method: 'POST', headers: { 'x-multi-muse': '1' } }).catch(() => {})
  process.exit(0)
})
// Longer than any pause of the panel's, or a request can meet a connection that is just being closed.
server.keepAliveTimeout = 120_000
actions.show = showPanel

server.listen(PORT, 'localhost', async () => {
  console.log(`Multi Muse berjalan di ${HOME}\nProgram berhenti sendiri setelah panel dan semua jendela Muse ditutup.`)
  await Vault.open(join(DATA, 'kunci')).then((v) => store.lockUp(v)).catch((e: Error) => store.note({ kind: 'error', text: `${e.message}. Login disimpan tanpa kunci` }))
  await manager.startProxies().catch((e: Error) => store.note({ kind: 'error', text: e.message }))
  const running = await chrome.join()
  if (running) { await manager.rejoin(); await web.rejoin() }
  if (running) showPanel()
  prepared()
  if (!running) await manager.collect().catch((e: Error) => store.note({ kind: 'error', text: e.message }))
  if (!running) showPanel()
  manager.watching = store.settings.resume
  mail.start()
  inbox.start()
  for (const id of store.read<string[]>('buka.json') ?? []) void assistants.open(id).catch(() => {})
  store.drop('buka.json')
  setTimeout(() => updater.settled(), 30_000)
  setTimeout(() => void lookForUpdate(), 4000)
  setInterval(() => void lookForUpdate(), 6 * 3_600_000)
  setInterval(() => void restartWhenQuiet(), 15_000)
  // With every window closed there is nothing left to do.
  let gone = 0
  setInterval(() => {
    gone = chrome.alive || listeners.size || tasks.broadcast?.running || batches.job?.running || groups.list.some((g) => g.running) ? 0 : gone + 1
    if (gone >= 12) process.exit(0)
  }, 5000)
})
// So that a stop can be explained afterwards.
process.on('uncaughtException', (e) => { console.error(e); store.note({ kind: 'error', text: 'Program berhenti karena kesalahan', detail: String(e.stack ?? e).slice(0, 600) }); store.save(); process.exit(1) })
for (const signal of ['SIGHUP', 'SIGINT', 'SIGBREAK'] as const) process.on(signal, () => { store.note({ kind: 'info', text: 'Program dihentikan dari luar' }); store.save(); process.exit(0) })
process.on('unhandledRejection', (e) => store.note({ kind: 'error', text: e instanceof Error ? e.message : String(e) }))
