import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { freemem } from 'node:os'
import { join } from 'node:path'
import { Approver } from './approve.ts'
import { HANDED, sleep, type Chrome, type Target } from './chrome.ts'
import { DOWNLOADS } from './downloads.ts'
import { dropStale, fromChrome, inSite, toChrome, type ChromeCookie } from './cookies.ts'
import { parseProxy, proxyLabel, Relays } from './proxy.ts'
import { LOOK_MS, lookersAllowed, nextToLook, RESTS, SETTLE_MS, slots, STAY_MS, teamKey, TURN_MS } from './rules.ts'
import type { Store } from './store.ts'
import type { Account, AccountView, Cookie, ExtensionState, Phase } from './types.ts'

export const EXTENSION = 'jnakhhjmpmoohbjgfccbccfoifnmbdjd'
const EXTENSION_PAGE = `https://chromewebstore.google.com/detail/muse-from-meta/${EXTENSION}`
const MARKER = 'mm_account'
const TICK_MS = 3000
/** Chrome answers only once the site does, and on a slow line that takes a while. */
const SLOW = 45_000
const COLORS = ['#2f6fde', '#c2410c', '#0f8a6a', '#a21caf', '#b7791f', '#475569', '#be123c', '#4d7c0f', '#0e7490']

const script = (name: string) => readFileSync(new URL(`./page/${name}.js`, import.meta.url), 'utf8').replace(/^(\s*\/\/[^\n]*\n)+/, '').trim()
export const SCRIPTS = { approve: script('approve'), broadcast: script('broadcast'), chat: script('chat'), usage: script('usage_nav'), probe: script('probe'), still: script('still'), popup: script('popup'), video: script('video'), film: script('film'), quiet: script('quiet'), look: script('look'), link: script('link'), file: script('file') }
const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 16)

export type Probe = { state: 'composer' | 'login' | 'blocked' | 'unknown'; draft: boolean; busy: boolean; /** Things left running in the background. */ tasks?: number; url: string; lost?: 'text' | 'files' }

/** An account whose window is open right now. */
export type Live = {
  context: string
  tab: string
  phase: Phase
  minimized: boolean
  minimizedAt: number
  awakeAt: number
  restedAt: number
  busy: boolean
  waiting: boolean
  checkedAt?: number
  /** Something else (a broadcast, a usage check) is driving the page. */
  held: number
  emulated: boolean
  loginAsks: number
  ticks: number
  /** Loaded without a window; `leave` asks its user to finish early. */
  hidden: boolean
  leave: boolean
  /** Set when the account lives in a space of its own, with a window that never shows, rather than in its Chrome profile. */
  space?: string
  /** The login it started with, and whether another has replaced it meanwhile. */
  before: Cookie[]
  stale: boolean
  size: { width: number; height: number; scale: number }
  /** Panels showing it right now. */
  viewed: number
  /** The Chrome it is in, when that is the one behind. */
  host?: Chrome
  approver: Approver
}

/** Chrome draws a new window in full for a moment before it is minimised. Chrome keeps a corner of it on the
 * screen; the lower right one, over the taskbar, is no black box over Muse. */
const ASIDE = { left: 20_000, top: 20_000, width: 1100, height: 800, windowState: 'minimized', background: true, focus: false }

export class Manager {
  readonly store: Store
  readonly chrome: Chrome
  readonly home: string
  readonly muse: string
  readonly live = new Map<string, Live>()
  readonly relays = new Relays()
  measuring = new Set<string>()
  onChange: () => void = () => {}
  private locks = new Map<string, Promise<unknown>>()
  private arrivals = new Map<string, (t: Target) => void>()
  private ticking = false
  private looking: string | null = null
  /** Accounts loaded without a window right now. */
  readonly ghosts = new Map<string, Live>()
  watching = false
  /** The program is on its way out. */
  ending = false
  private looks = new Map<string, { at: number; hot: boolean; failed: boolean }>()
  private lookers = 0
  private lookSeconds = 15
  private guarding: Promise<void> | null = null
  private guardIdle = 0
  private opening = new Set<string>()
  /** Reads the answers of some accounts while they are looked at anyway. `hurry`: an answer is being waited for. */
  reader: { any: () => boolean; wants: (id: string) => boolean; hurry: (id: string) => boolean; open: (id: string, live: Live) => () => Promise<boolean> } | null = null
  /** A page of an account opened another one. */
  onPopup: (id: string, tab: string) => void = () => {}
  /** The last message of an account that is open did not reach Muse. */
  onLost: (id: string, live: Live) => void = () => {}

  constructor(store: Store, chrome: Chrome, home: string, muse: string) {
    this.store = store
    this.chrome = chrome
    this.home = home
    this.muse = muse
    chrome.onChange = (kind, target) => {
      if (kind === 'gone' || kind === 'behind') {
        const here = (l: Live) => !!l.host === (kind === 'behind')
        for (const map of [this.live, this.ghosts]) for (const [id, l] of map) if (here(l)) map.delete(id)
      }
      else if (target) this.targetChanged(target)
      for (const tab of this.stirred.keys()) if (!chrome.targets.has(tab)) this.stirred.delete(tab)
      this.onChange()
    }
    chrome.onHanded = (tab, url) => void this.popup(tab, url).catch(() => {})
    setInterval(() => void this.tick(), TICK_MS)
  }

  private isMuse(url: string) {
    try { return new URL(url).origin === new URL(this.muse).origin } catch { return false }
  }
  private isRest(url: string) { return url.startsWith(this.home + '/rest/') }
  pagesOf(context: string) { return [...this.chrome.targets.values()].filter((t) => t.browserContextId === context) }

  private targetChanged(target: Target) {
    const id = target.url.startsWith(this.home + '/open/') ? target.url.slice(this.home.length + 6) : null
    if (id) this.arrivals.get(id)?.(target)
    for (const [key, live] of this.live) {
      if (live.context !== target.browserContextId) continue
      if (this.chrome.targets.has(target.targetId)) void this.setClock(key, target.targetId)
      const pages = this.pagesOf(live.context)
      if (!pages.length) this.live.delete(key)
      else if (!this.chrome.targets.has(live.tab)) live.tab = (pages.find((p) => this.isMuse(p.url)) ?? pages[0]).targetId
    }
  }

  /** One thing at a time per account. */
  private lock<T>(id: string, work: () => Promise<T>): Promise<T> {
    const run = (this.locks.get(id) ?? Promise.resolve()).catch(() => {}).then(work)
    this.locks.set(id, run)
    return run
  }

  private need(id: string): Account {
    const account = this.store.account(id)
    if (!account) throw new Error('Akun tidak ditemukan')
    return account
  }

  // --- the list ----------------------------------------------------------------

  add(name?: string): Account {
    const used = new Set(this.store.accounts.map((a) => a.name.toLowerCase()))
    let n = this.store.accounts.length + 1
    while (used.has(`akun ${n}`)) n++
    const count = this.store.accounts.length
    const account: Account = {
      id: 'a' + randomBytes(4).toString('hex'), name: name?.trim().slice(0, 40) || `Akun ${n}`,
      color: COLORS[count % COLORS.length], autoApprove: this.store.settings.approveNew, createdAt: Date.now(), login: 'unknown',
    }
    if (account.autoApprove) this.watching = true
    this.store.accounts.push(account)
    this.store.save()
    this.onChange()
    return account
  }

  /** Every connection of the account goes through it from its next opening on; null takes it away. */
  async setProxy(id: string, address: string | null) {
    const account = this.need(id)
    const proxy = address?.trim() ? parseProxy(address) : null
    this.dismiss(id)
    await this.close(id)
    await this.lock(id, async () => {
      await sleep(1200) // Chrome writes the profile's settings a last time when it lets go of them.
      this.store.setProxy(id, proxy ? address!.trim() : null)
      account.proxy = proxy ? proxyLabel(proxy) : undefined
      if (proxy) account.proxyPort = await this.relays.start(id, proxy, account.proxyPort)
      else { this.relays.stop(id); account.proxyPort = undefined }
    })
    this.store.save()
    this.onChange()
  }

  async startProxies() {
    for (const a of this.store.accounts) {
      if (!a.proxy) continue
      const address = this.store.proxy(a.id)
      if (address) a.proxyPort = await this.relays.start(a.id, parseProxy(address), a.proxyPort)
      else this.store.note({ account: a.id, kind: 'error', text: 'Alamat proxy tidak bisa dibaca. Isi ulang sebelum memakai akun ini' })
    }
    this.store.save()
  }

  /** An account that should have a proxy never goes out without it. */
  private proxyPort(account: Account): number | undefined {
    const port = this.relays.port(account.id)
    if (account.proxy && !port) throw new Error('Proxy akun ini belum siap. Isi ulang alamatnya')
    return port
  }

  private clocks = new Map<string, string>()
  private async setClock(id: string, tab: string) {
    const zone = this.store.account(id)?.timezone ?? ''
    if ((this.clocks.get(tab) ?? '') === zone) return
    this.clocks.set(tab, zone)
    await this.chrome.page(tab, 'Emulation.setTimezoneOverride', { timezoneId: zone }).catch(() => {})
  }

  change(id: string, patch: { name?: unknown; color?: unknown; autoApprove?: unknown; pinned?: unknown; tags?: unknown; join?: unknown; leave?: unknown; timezone?: unknown }) {
    const account = this.need(id)
    if (typeof patch.name === 'string' && patch.name.trim()) account.name = patch.name.trim().slice(0, 40)
    if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) account.color = patch.color
    if (typeof patch.pinned === 'boolean') account.pinned = patch.pinned || undefined
    if (Array.isArray(patch.tags)) {
      const tags = [...new Set(patch.tags.map((t) => String(t).trim().slice(0, 24)).filter(Boolean))].slice(0, 8)
      account.tags = tags.length ? tags : undefined
    }
    // A group's name; to leave them all, "*".
    if (typeof patch.leave === 'string' && patch.leave) this.regroup(account, (t) => (patch.leave === '*' ? [] : t.filter((x) => x !== this.team(patch.leave as string))))
    if (typeof patch.join === 'string' && patch.join) this.regroup(account, (t) => [...t, this.team(patch.join as string)])
    if (typeof patch.timezone === 'string') {
      try { if (patch.timezone) new Intl.DateTimeFormat('en', { timeZone: patch.timezone }) } catch { throw new Error('Zona waktu tidak dikenal') }
      account.timezone = patch.timezone || undefined
      const live = this.live.get(id)
      if (live) for (const page of this.pagesOf(live.context)) void this.setClock(id, page.targetId)
    }
    if (typeof patch.autoApprove === 'boolean') {
      account.autoApprove = patch.autoApprove
      if (patch.autoApprove) this.watching = true
      else this.ghosts.get(id)?.approver.reset()
    }
    this.store.save()
    this.onChange()
  }

  /** Kept in the order the groups are shown in, each once. */
  private regroup(a: Account, change: (teams: string[]) => string[]) {
    const next = change(a.teams ?? []), teams = this.store.settings.teams.filter((t) => next.includes(t))
    a.teams = teams.length ? teams : undefined
  }

  private team(name: string): string {
    const found = this.store.settings.teams.find((t) => teamKey(t) === teamKey(name))
    if (!found) throw new Error(`Kelompok "${name}" tidak ada`)
    return found
  }

  /** Makes a group, or changes the one called `old`; it then holds exactly these accounts, whatever others they are in. */
  saveTeam(old: string, wanted: string, ids: string[]): string {
    const { accounts, settings } = this.store, name = wanted.replace(/\s+/g, ' ').trim().slice(0, 30), key = teamKey(name)
    if (!key) throw new Error('Beri nama kelompoknya')
    if (/[|,+]/.test(name) || /^(semua|all|\d+)$/.test(key)) throw new Error('Nama kelompok tidak boleh berupa angka saja, "semua", atau memakai tanda | , +')
    if (settings.teams.some((t) => t !== old && teamKey(t) === key)) throw new Error(`Kelompok "${name}" sudah ada`)
    if (accounts.some((a) => a.name.toLowerCase() === key)) throw new Error('Nama itu sudah dipakai akun')
    settings.teams = settings.teams.includes(old) ? settings.teams.map((t) => (t === old ? name : t)) : [...settings.teams, name]
    for (const a of accounts) this.regroup(a, (t) => [...t.filter((x) => x !== old && x !== name), ...(ids.includes(a.id) ? [name] : [])])
    this.store.save()
    this.onChange()
    return name
  }

  removeTeam(name: string) {
    for (const a of this.store.accounts) this.regroup(a, (t) => t.filter((x) => x !== name))
    this.store.settings.teams = this.store.settings.teams.filter((t) => t !== name)
    this.store.save()
    this.onChange()
  }

  approveAll(on: boolean) {
    for (const a of this.store.accounts) a.autoApprove = on
    if (on) this.watching = true
    this.store.save()
    this.onChange()
  }

  move(id: string, to: number) {
    const from = this.store.accounts.findIndex((a) => a.id === id)
    if (from < 0) return
    const [account] = this.store.accounts.splice(from, 1)
    this.store.accounts.splice(Math.max(0, Math.min(to, this.store.accounts.length)), 0, account)
    this.store.save()
    this.onChange()
  }

  async remove(id: string, keep = false) {
    const account = this.need(id)
    this.dismiss(id)
    await this.close(id)
    await this.lock(id, async () => {
      await sleep(1200) // Chrome lets go of the profile's files a moment after its last window.
      await rm(join(this.chrome.userData, id), { recursive: true, force: true, maxRetries: 12, retryDelay: 400 })
    })
    if (keep) this.store.bin(account)
    this.store.dropPending(id)
    this.store.dropJar(id)
    this.store.setProxy(id, null)
    this.relays.stop(id)
    this.looks.delete(id)
    this.store.accounts = this.store.accounts.filter((a) => a.id !== id)
    this.store.save()
    this.onChange()
  }

  async restore(name: string) {
    const kept = this.store.unbin(name)
    if (!kept) throw new Error(`Akun "${name}" tidak ada di sampah`)
    if (this.store.accounts.some((a) => a.id === kept.account.id || a.name.toLowerCase() === name.toLowerCase())) throw new Error(`Akun "${name}" sudah ada`)
    const { proxy, proxyPort, imported, ...account } = kept.account
    this.store.accounts.push({ ...account, login: 'unknown' })
    if (kept.cookies.length) this.store.setPending(account.id, kept.cookies)
    this.store.save()
    if (kept.proxy) await this.setProxy(account.id, kept.proxy)
    kept.forget()
    this.onChange()
  }

  view(): AccountView[] {
    return this.store.accounts.map(({ imported, lastUrl, proxyPort, ...a }) => {
      const ghost = this.ghosts.get(a.id)
      const live = this.live.get(a.id) ?? ghost
      return {
        ...a, phase: live?.phase ?? (this.arrivals.has(a.id) || this.opening.has(a.id) ? 'opening' : 'closed'), minimized: live?.minimized ?? false,
        busy: live?.busy ?? false, waiting: live?.waiting ?? false, checkedAt: live?.checkedAt,
        extension: existsSync(join(this.chrome.userData, a.id, 'Extensions', EXTENSION)),
        watched: this.watching && !!a.autoApprove, pendingImport: a.login === 'unknown' && this.store.hasPending(a.id), hidden: !!ghost, window: !!live && !live.space, tabs: live?.space && !ghost && this.pagesOf(live.context).length > 1 ? this.pagesOf(live.context).map((p) => ({ id: p.targetId, title: p.title || p.url, main: p.targetId === live.tab })) : undefined, lookedAt: this.looks.get(a.id)?.at, measuring: this.measuring.has(a.id),
      }
    })
  }

  fail(id: string, error: unknown) {
    if (!this.store.account(id)) return // removed meanwhile
    this.store.note({ account: id, kind: 'error', text: error instanceof Error ? error.message : String(error) })
    this.onChange()
  }

  // --- windows -----------------------------------------------------------------

  adopt(target: Pick<Target, 'targetId' | 'browserContextId'>): Live {
    const now = Date.now()
    const live: Live = {
      context: target.browserContextId ?? '', tab: target.targetId, phase: 'opening', minimized: false, minimizedAt: now,
      awakeAt: now, restedAt: now, busy: false, waiting: false, held: 0, emulated: false, loginAsks: 0, ticks: 0, hidden: false, leave: false,
      before: [], stale: false, size: { width: 1100, height: 800, scale: 1 }, viewed: 0, approver: new Approver(),
    }
    return live
  }

  /** A page opened from an account's page: another window that stays minimised, in the same space. */
  private async popup(from: string, url: string) {
    const context = this.chrome.targets.get(from)?.browserContextId
    const [id, live] = [...this.live].find(([, l]) => l.space && l.context === context) ?? []
    if (!id || !live || !/^https?:/.test(url) || this.pagesOf(live.context).length > 8) return
    const tab = await this.page(id, live, url)
    this.onPopup(id, tab)
  }

  private async page(id: string, live: Live, url: string): Promise<string> {
    if (live.host) {
      const { targetId } = await live.host.send('Target.createTarget', { url: 'about:blank', browserContextId: live.space, newWindow: true })
      live.host.own.add(targetId)
      await this.dress(id, live, targetId)
      if (url !== 'about:blank') await this.chrome.page(targetId, 'Page.navigate', { url })
      return targetId
    }
    await this.chrome.expectWindow()
    const { targetId } = await this.chrome.send('Target.createTarget', { url: 'about:blank', browserContextId: live.space, newWindow: true, ...ASIDE })
    await this.dress(id, live, targetId)
    await this.chrome.nameWindow(targetId)
    if (url !== 'about:blank') await this.chrome.page(targetId, 'Page.navigate', { url })
    return targetId
  }

  /** Makes a page that nobody sees behave like one in view. */
  private async dress(id: string, live: Live, tab: string) {
    await this.fitTab(live, tab)
    await this.chrome.page(tab, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    await this.setClock(id, tab)
    await this.chrome.page(tab, 'Page.enable')
    await this.chrome.shared.serve(this.chrome, tab).catch(() => {})
    await this.chrome.page(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: `${SCRIPTS.popup}(${JSON.stringify(HANDED)})` })
    await this.chrome.page(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: `${SCRIPTS.quiet}()` })
  }

  async fitTab(live: Live, tab: string) {
    const { width, height, scale } = live.size
    await this.chrome.page(tab, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
  }
  /** Lays the pages out for the panel's size, or back to normal after something else changed it. */
  async fit(live: Live, size = live.size) {
    live.size = size
    if (live.space) for (const page of this.pagesOf(live.context)) await this.fitTab(live, page.targetId)
    else await this.chrome.page(live.tab, 'Emulation.clearDeviceMetricsOverride')
  }

  /** The account's page for showing in the panel. One that is open in a Chrome window stays there. */
  openScreen(id: string, size?: Live['size']): Promise<Live> {
    this.dismiss(id)
    return this.lock(id, async () => {
      const account = this.need(id)
      const open = this.live.get(id)
      if (open) return open
      this.opening.add(id)
      this.onChange()
      try {
        await this.makeRoom()
        const live = await this.summon(account, size)
        this.live.set(id, live)
        await this.load(account, live)
        account.openedAt = Date.now()
        this.store.save()
        return live
      } finally {
        this.opening.delete(id)
        this.onChange()
      }
    })
  }

  /** Accounts looked at a moment ago stay loaded so going back is instant, as many as memory allows. */
  private async makeRoom() {
    const free = freemem() / 1048576
    const keep = free > 2500 ? 5 : free > 1300 ? 3 : 1
    const idle = [...this.live].filter(([, l]) => l.space && !l.viewed && !l.held).sort((a, b) => b[1].awakeAt - a[1].awakeAt)
    for (const [id, live] of idle.slice(keep)) {
      const probe = await this.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
      if (!probe?.draft) void this.close(id)
    }
  }

  /** A newly imported login takes the place of whatever is there, also when the account is open. */
  async replaceLogin(id: string, cookies: Cookie[]) {
    const account = this.need(id)
    for (const l of [this.live.get(id), this.ghosts.get(id)]) if (l) l.stale = true
    this.dismiss(id)
    this.store.setPending(id, cookies)
    if (this.live.get(id)?.space) await this.close(id)
    account.login = 'unknown'
    account.lastUrl = undefined
    this.store.save()
  }

  /** Someone needs this account now: whoever only watches it lets go. */
  private dismiss(id: string) {
    const ghost = this.ghosts.get(id)
    if (ghost) ghost.leave = true
  }

  open(id: string, minimized = false): Promise<Live> {
    this.dismiss(id)
    return this.lock(id, async () => {
      while (this.collecting) await sleep(200)
      const account = this.need(id)
      let live = this.live.get(id)
      if (live?.space) {
        // From the panel to a window of its own: the login goes along.
        this.live.delete(id)
        await this.release(account, live)
        live = undefined
      }
      if (!live) {
        this.chrome.prepareProfile(id, account.name, this.proxyPort(account))
        const arrived = new Promise<Target>((done, fail) => {
          this.arrivals.set(id, done)
          setTimeout(() => fail(new Error('Jendela akun tidak muncul')), 40_000)
        })
        arrived.catch(() => {})
        this.onChange()
        try {
          await this.chrome.open(id, `${this.home}/open/${id}`)
          const target = await arrived
          // Chrome may open it the way its last window was, which is minimised.
          await (minimized ? this.chrome.minimize(target.targetId) : this.chrome.show(target.targetId)).catch(() => {})
          live = this.adopt(target)
          this.live.set(id, live)
          live.minimized = minimized
          await this.chrome.page(live.tab, 'Network.setCookies', {
            cookies: [{ name: MARKER, value: id, url: this.home, httpOnly: true, expires: Date.now() / 1000 + 34e6 }],
          })
        } finally {
          this.arrivals.delete(id)
        }
        await this.setClock(id, live.tab)
        await this.applyImport(account, live)
        await this.load(account, live)
        account.openedAt = Date.now()
        this.store.save()
      } else {
        const fresh = await this.applyImport(account, live)
        if (fresh || live.phase === 'resting') await this.load(account, live)
        if (!minimized) {
          await this.emulate(live, false)
          await this.chrome.show(live.tab)
          live.minimized = false
          if (this.looking === id) this.looking = null
        }
      }
      this.onChange()
      return live
    })
  }

  async load(account: Account, live: Live) {
    live.phase = 'awake'
    live.awakeAt = Date.now()
    const url = account.lastUrl && this.isMuse(account.lastUrl) ? account.lastUrl : this.muse
    await this.chrome.page(live.tab, 'Page.navigate', { url }, SLOW)
  }

  /** Swaps the page for a tiny one of our own; the window stays where it is. */
  private async rest(account: Account, live: Live, url: string) {
    if (this.isMuse(url)) account.lastUrl = url
    await this.emulate(live, false)
    await this.chrome.page(live.tab, 'Page.navigate', { url: `${this.home}/rest/${account.id}` })
    live.phase = 'resting'
    live.restedAt = Date.now()
    live.busy = false
    live.approver.reset()
    if (this.looking === account.id) this.looking = null
    this.store.save()
    this.onChange()
  }

  async restNow(id: string) {
    const account = this.need(id), live = this.live.get(id)
    if (!live || live.held || live.phase !== 'awake') return
    const look = await this.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
    if (look?.draft) throw new Error('Masih ada pesan yang belum dikirim di akun ini')
    await this.chrome.minimize(live.tab)
    live.minimized = true
    live.minimizedAt = Date.now()
    await this.rest(account, live, this.chrome.targets.get(live.tab)?.url ?? '')
  }

  /** Where the resting page goes when the user brings its window back, or null while it is still minimised. */
  async wakeUrl(id: string): Promise<string | null> {
    const account = this.store.account(id), live = this.live.get(id)
    // Not resting any more means it is already on its way back.
    if (!account || !live || live.phase !== 'resting' || await this.chrome.minimized(live.tab)) return null
    live.phase = 'awake'
    live.minimized = false
    live.awakeAt = Date.now()
    this.onChange()
    return account.lastUrl ?? this.muse
  }

  /** The account a page belongs to, also one in the small window of an assistant. */
  ownerOf(tab: string): string | undefined {
    const context = this.chrome.targets.get(tab)?.browserContextId
    return context ? [...this.live, ...this.ghosts, ...this.minis].find(([, l]) => l.context === context)?.[0] : undefined
  }

  close(id: string): Promise<void> {
    return this.lock(id, async () => {
      const live = this.live.get(id)
      if (!live) return
      if (live.space) {
        this.live.delete(id)
        await this.release(this.need(id), live)
        this.onChange()
        return
      }
      await this.remember(id, live).catch(() => {})
      for (const page of this.pagesOf(live.context)) await this.chrome.send('Target.closeTarget', { targetId: page.targetId }).catch(() => {})
      for (let i = 0; i < 20 && this.live.has(id); i++) await sleep(150)
      this.live.delete(id)
      if (this.looking === id) this.looking = null
      this.onChange()
    })
  }

  async showExtension(id: string) {
    await this.open(id)
    await this.chrome.open(id, EXTENSION_PAGE)
  }

  private setupPages(live: Live) { return this.pagesOf(live.context).filter((t) => t.url.startsWith(`chrome-extension://${EXTENSION}/setup/`)) }
  /** Chrome does not announce a side panel as a page, so it has to be asked for. */
  private async sidePanel(live: Live): Promise<Target | undefined> {
    const { targetInfos } = await this.chrome.send('Target.getTargets') as { targetInfos: Target[] }
    return targetInfos.find((t) => t.browserContextId === live.context && t.url.startsWith(`chrome-extension://${EXTENSION}/panel/`))
  }

  /** Opens an account's own window with Muse in Chrome's side panel. */
  async talkExtension(id: string): Promise<ExtensionState> {
    if (!existsSync(join(this.chrome.userData, id, 'Extensions', EXTENSION))) throw new Error('Extension belum terpasang di akun ini')
    const live = await this.open(id)
    if (!await this.sidePanel(live)) {
      // Chrome opens a side panel only for the extension itself, right after a click; one of its own pages can stand in for that.
      const { windowId } = await this.chrome.send('Browser.getWindowForTarget', { targetId: live.tab })
      if (!this.setupPages(live).length) await this.chrome.open(id, `chrome-extension://${EXTENSION}/setup/index.html`)
      for (let i = 0; i < 40 && !this.setupPages(live).length; i++) await sleep(100)
      const page = this.setupPages(live)[0]
      // Refused while the page is still settling in, so it is asked again.
      for (let n = 0; page && n < 12 && !await this.sidePanel(live); n++) {
        await this.chrome.page(page.targetId, 'Runtime.evaluate', { expression: `chrome.sidePanel.open({ windowId: ${Number(windowId)} })`, awaitPromise: true, userGesture: true }).catch(() => {})
        await sleep(300)
      }
      // Left standing when it did not work, since its own button does the same.
      if (await this.sidePanel(live)) for (const p of this.setupPages(live)) await this.chrome.closePage(p.targetId)
      await this.chrome.show(live.tab)
    }
    await sleep(1500)
    return this.extensionState(id)
  }

  /** What the extension itself says about whether Muse may use that browser. */
  async extensionState(id: string): Promise<ExtensionState> {
    this.need(id)
    const live = this.live.get(id)
    const state: ExtensionState = { window: !!live && !live.space, side: false, browse: null, says: '' }
    if (!live || live.space) return state
    const side = await this.sidePanel(live)
    if (!side) return state
    const seen = await this.chrome.run<{ browse: boolean | null; says: string }>(side.targetId, `(() => { const s = document.querySelector('[role=switch]'); return JSON.stringify({ browse: s ? s.ariaChecked === 'true' : null, says: document.body.innerText.trim().slice(0, 160) }) })`).catch(() => null)
    return { ...state, side: true, browse: seen?.browse ?? null, says: seen?.says ?? '' }
  }

  /** A minimised window is told it is in view, so the site keeps drawing cards the way it does on screen. */
  async emulate(live: Live, on: boolean) {
    if (live.emulated === on) return
    await this.chrome.page(live.tab, 'Emulation.setFocusEmulationEnabled', { enabled: on })
    live.emulated = on
  }

  private stirred = new Map<string, number>()
  /** Has a page that stands still drawn again, without bringing up its window: being filmed for a moment does that. */
  async stir(tab: string) {
    if (Date.now() - (this.stirred.get(tab) ?? 0) < 2000) return
    this.stirred.set(tab, Date.now())
    await this.chrome.page(tab, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    await this.chrome.page(tab, 'Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 32, maxHeight: 32, everyNthFrame: 1 }).catch(() => {})
    await sleep(300)
    await this.chrome.page(tab, 'Page.stopScreencast').catch(() => {})
  }

  /** Runs something that drives an account's page: where it is open already, else in a window that never shows. */
  async borrow<T>(id: string, work: (live: Live, account: Account) => Promise<T>): Promise<T> {
    const account = this.need(id)
    this.dismiss(id)
    if (this.live.has(id)) return this.use(account, this.live.get(id)!, work)
    return this.lock(id, () => (this.live.has(id) ? this.use(account, this.live.get(id)!, work) : this.haunt(account, work)))
  }

  /** When something was last sent for an account. */
  readonly usedAt = new Map<string, number>()

  /** Like borrow, but an account that is open keeps its page: the work gets one of its own beside it. */
  async aside<T>(id: string, work: (live: Live, account: Account) => Promise<T>): Promise<T> {
    const account = this.need(id), open = this.live.get(id)
    if (!open) return this.borrow(id, work)
    await this.remember(id, open).catch(() => {})
    const live = Object.assign(await this.summon(account, undefined, true), { hidden: true, held: 1 }), { lastUrl } = account
    try {
      await this.load(account, live)
      return await work(live, account)
    } finally {
      await this.release(account, live)
      account.lastUrl = lastUrl
    }
  }

  private async use<T>(account: Account, live: Live, work: (live: Live, account: Account) => Promise<T>): Promise<T> {
    live.held++
    try {
      // Without this a page that is minimised, or behind another window, is not drawn and Muse stays empty.
      await this.emulate(live, true)
      if (live.phase === 'resting') await this.load(account, live)
      return await work(live, account)
    } finally {
      live.held--
      live.awakeAt = live.minimizedAt = Date.now()
    }
  }

  /** Chrome quits without a window, so one small one is kept minimised while there is work out of sight. */
  async guard(): Promise<void> {
    while (this.collecting) await sleep(200)
    if (this.chrome.running && (this.guardTab() || [...this.live.values()].some((l) => !l.space))) return
    return (this.guarding ??= (async () => {
      if (this.chrome.running && this.chrome.own.size) {
        // Asked of a Chrome that is already up, a profile's window would show itself first.
        const { browserContextId } = await this.chrome.send('Target.createBrowserContext', {})
        await this.chrome.expectWindow()
        await this.chrome.send('Target.createTarget', { url: this.home + '/guard', browserContextId, newWindow: true, ...ASIDE })
      } else await this.chrome.open('Panel', this.home + '/guard', true)
      for (let i = 0; i < 60 && !this.guardTab(); i++) await sleep(100)
      const tab = this.guardTab()
      if (tab && !await this.chrome.minimized(tab)) await this.chrome.minimize(tab)
    })().finally(() => { this.guarding = null }))
  }
  // --- the panel in a window of its own --------------------------------------------

  panelTab() { return [...this.chrome.targets.values()].find((t) => t.url.startsWith(this.home + '/?app'))?.targetId }

  async openPanel() {
    const open = this.panelTab()
    if (open) return this.chrome.show(open)
    await this.chrome.open('Panel', `--app=${this.home}/?app`)
    for (let i = 0; i < 80 && !this.panelTab(); i++) await sleep(100)
    const tab = this.panelTab()
    if (!tab) return
    await this.chrome.show(tab)
    // Its size is remembered from then on; the first time it is too small for a chat beside the list.
    const { windowId, bounds } = await this.chrome.send('Browser.getWindowForTarget', { targetId: tab })
    if (bounds.windowState === 'normal' && bounds.width < 1100) await this.chrome.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'maximized' } })
  }

  /**
   * An account's real Muse in a small window that stays on top, in a space apart: neither the panel nor an extension in the
   * account's own window can see it.
   */
  /** Accounts in a small window of an assistant. */
  private minis = new Map<string, Live>()
  async openMini(account: Account, spot?: { left: number; top: number; width: number; height: number }): Promise<Live> {
    const { chrome } = this, live = await this.summon(account), empty = live.tab
    const { left, top, width, height } = spot ?? await chrome.page(empty, 'Runtime.evaluate', { expression: '({left:screen.availWidth-430,top:screen.availHeight-650,width:410,height:630})', returnByValue: true }).then((r) => r.result.value)
    // Only a page can open a window without tabs, and only after a click, which this counts as.
    await chrome.page(empty, 'Runtime.evaluate', { expression: `void window.open('about:blank','_blank','popup,left=${Number(left)},top=${Number(top)},width=${Number(width)},height=${Number(height)}')`, userGesture: true })
    const find = () => this.pagesOf(live.context).find((t) => t.targetId !== empty)?.targetId
    for (let i = 0; i < 50 && !find(); i++) await sleep(50)
    const tab = find()
    if (!tab) { await this.release(account, live); throw new Error('Jendela asisten tidak muncul') }
    live.tab = tab
    chrome.answers.add(tab)
    await chrome.floatWindow(tab)
    await chrome.page(tab, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    await this.setClock(account.id, tab)
    await chrome.page(tab, 'Page.enable')
    await chrome.shared.serve(chrome, tab).catch(() => {})
    await chrome.page(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: `${SCRIPTS.quiet}()` })
    // The window is there: on a slow line the page comes later, and what went wrong is on the page itself.
    void chrome.page(tab, 'Page.navigate', { url: this.muse }, SLOW).catch(() => {})
    await chrome.send('Browser.setWindowBounds', { windowId: (await chrome.send('Browser.getWindowForTarget', { targetId: tab })).windowId, bounds: { left, top, width, height } }).catch(() => {})
    await chrome.closePage(empty)
    this.minis.set(account.id, live)
    return live
  }
  rememberMini(account: Account, live: Live) { return this.remember(account.id, live).catch(() => {}) }
  closeMini(account: Account, live: Live) { this.minis.delete(account.id); return this.release(account, live) }

  private guardTab() { return [...this.chrome.targets.values()].find((t) => t.url === this.home + '/guard')?.targetId }

  /**
   * Gives an account a space of its own that is gone afterwards; its login is carried over. The window is
   * born minimised and never shows. A page without any window would not do: it is never drawn, and Muse waits for that.
   */
  private async summon(account: Account, size?: Live['size'], hidden = false): Promise<Live> {
    const { chrome } = this, host = hidden ? await chrome.behind() : null, there = host ?? chrome
    const before = this.store.session(account.id) ?? []
    const port = this.proxyPort(account)
    if (!host) await this.guard()
    const { browserContextId } = await there.send('Target.createBrowserContext', port ? { proxyServer: `http://127.0.0.1:${port}` } : {})
    const live = Object.assign(this.adopt({ targetId: '', browserContextId }), { space: browserContextId as string, before, minimized: true, ...(size ? { size } : {}), ...(host ? { host } : {}) })
    try {
      live.tab = await this.page(account.id, live, 'about:blank')
      live.emulated = true
      await there.send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: DOWNLOADS, eventsEnabled: true }).catch(() => {})
      for (const c of before) await chrome.page(live.tab, 'Network.setCookies', { cookies: [toChrome(c)] }).catch(() => {})
      return live
    } catch (e) {
      live.stale = true
      await this.release(account, live)
      throw e
    }
  }

  /** Ends such a space. The site may have renewed the login meanwhile, and then that is the one that counts. */
  private async release(account: Account, live: Live) {
    const { chrome } = this
    await this.remember(account.id, live).catch(() => {})
    const url = chrome.targets.get(live.tab)?.url ?? ''
    if (this.isMuse(url) && !live.stale && account.login === 'in') account.lastUrl = url
    // The pages first, and all of them: Chrome crashes when a space goes while a page still lives in it.
    for (const tab of new Set([live.tab, ...this.pagesOf(live.context).map((p) => p.targetId)])) {
      if (tab) await chrome.closePage(tab)
      this.clocks.delete(tab)
    }
    await (live.host ?? chrome).send('Target.disposeBrowserContext', { browserContextId: live.space }).catch(() => {})
    this.store.save()
  }

  private async haunt<T>(account: Account, work: (live: Live, account: Account) => Promise<T>): Promise<T> {
    const live = Object.assign(await this.summon(account, undefined, true), { hidden: true, held: 1 })
    try {
      this.ghosts.set(account.id, live)
      this.onChange()
      await this.chrome.page(live.tab, 'Page.addScriptToEvaluateOnNewDocument', { source: `${SCRIPTS.still}()` }).catch(() => {})
      await this.load(account, live)
      return await work(live, account)
    } finally {
      await this.release(account, live)
      this.ghosts.delete(account.id)
      this.onChange()
    }
  }

  /** Finds the accounts in a Chrome that was still open when the program started. */
  async rejoin() {
    // Left by a run that was cut off.
    const { browserContextIds } = await this.chrome.send('Target.getBrowserContexts') as { browserContextIds: string[] }
    for (const page of [...this.chrome.targets.values()]) if (browserContextIds.includes(page.browserContextId ?? '')) await this.chrome.closePage(page.targetId)
    for (const browserContextId of browserContextIds) await this.chrome.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
    const contexts = new Set([...this.chrome.targets.values()].map((t) => t.browserContextId).filter((x): x is string => !!x))
    for (const context of contexts) {
      const pages = this.pagesOf(context)
      const cookies = await this.jar(pages[0].targetId).catch(() => [])
      const id = cookies.find((c) => c.name === MARKER && c.domain === new URL(this.home).hostname)?.value
      if (!id || !this.store.account(id) || this.live.has(id)) continue
      const page = pages.find((p) => this.isMuse(p.url) || this.isRest(p.url)) ?? pages[0]
      const live = this.adopt(page)
      this.live.set(id, live)
      live.phase = this.isRest(page.url) ? 'resting' : 'awake'
    }
  }

  /** Waits until the page shows whether the account is signed in. */
  async settleLogin(id: string): Promise<Account['login']> {
    return this.borrow(id, async (live, account) => {
      for (let i = 0; i < 16; i++) {
        await sleep(1500)
        const probe = await this.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
        if (!probe || !this.isMuse(probe.url)) continue
        this.signedIn(account, live, probe)
        if (probe.state === 'composer' || probe.state === 'blocked' || live.loginAsks >= 3) break
      }
      live.checkedAt = Date.now()
      if (account.login === 'unknown') this.store.note({ account: id, kind: 'error', text: 'Halaman Muse tidak dikenali saat login diperiksa', detail: await this.describe(live) })
      return account.login
    })
  }

  /** What the page shows, for the activity list. */
  private async describe(live: Live) {
    const expression = `JSON.stringify([location.pathname, document.title, (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').slice(0, 160)])`
    const reply = await this.chrome.page(live.tab, 'Runtime.evaluate', { expression, returnByValue: true }).catch(() => null)
    try { return (JSON.parse(reply.result.value) as string[]).filter(Boolean).join('. ') } catch { return 'Halaman tidak menjawab' }
  }

  // --- cookies -----------------------------------------------------------------

  /** Asked through the account's own page. Chrome's Storage commands answer for whichever profile was used last. */
  private async jar(tab: string): Promise<ChromeCookie[]> {
    return (await this.chrome.page(tab, 'Network.getAllCookies')).cookies
  }

  async cookiesOf(id: string): Promise<Cookie[]> {
    const live = this.live.get(id)
    if (live) return fromChrome(await this.jar(live.tab))
    return this.store.session(id) ?? this.borrow(id, async (l) => fromChrome(await this.jar(l.tab)))
  }

  /** Copies what the profile holds, for when the account has no window. */
  private async remember(id: string, live: Live) {
    if (live.stale || !live.tab) return
    // Closed before anyone looked: ask the page itself whether this login is a good one.
    if (this.store.account(id)?.login !== 'in' && (await this.chrome.run<Probe>(live.tab, SCRIPTS.probe))?.state !== 'composer') return
    const cookies = fromChrome(await this.jar(live.tab))
    if (!live.space) { if (cookies.length) this.store.setJar(id, cookies); return }
    // Newer than what the profile has, so it goes in there when a window is opened.
    const after = dropStale(live.before, cookies)
    if (after.length && !live.stale && JSON.stringify(after) !== JSON.stringify(live.before)) { this.store.setPending(id, after); live.before = after }
  }

  /**
   * Accounts opened by an earlier version have their login only inside Chrome. It is copied out once, without
   * windows, so that looking at them later needs none either.
   */
  async collect() {
    const missing = this.store.accounts.filter((a) => a.openedAt && a.login !== 'out' && !this.store.session(a.id) && existsSync(join(this.chrome.userData, a.id)))
    if (!missing.length || !this.chrome.installed || this.chrome.running) return
    const site = new URL(this.muse).hostname
    let got = 0, lost = 0
    for (const a of missing) {
      if (this.chrome.running) break
      this.collecting = { done: got, of: missing.length }
      this.onChange()
      const read = () => this.chrome.quietCookies(a.id)
      const cookies = fromChrome(await read().catch(read).catch(() => []))
      if (cookies.some((c) => inSite(c.domain, site))) this.store.setJar(a.id, cookies)
      else lost++
      got++
    }
    this.collecting = null
    if (lost) this.store.note({ kind: 'info', text: `Login ${lost} akun tidak ditemukan di komputer ini. Impor ulang cookienya dari KKCM` })
    this.onChange()
  }
  collecting: { done: number; of: number } | null = null

  private async applyImport(account: Account, live: Live): Promise<boolean> {
    // One without an end date would be gone as soon as Chrome closes, and the login with it.
    const month = Math.floor(Date.now() / 1000) + 30 * 24 * 3600
    const cookies = this.store.pending(account.id)?.map((c) => ({ ...c, expires: c.expires ?? month }))
    if (!cookies) return false
    // What was there for the same sites belongs to the old login.
    const before = await this.jar(live.tab)
    const sites = [...new Set(cookies.map((c) => c.domain.replace(/^\.+/, '').split('.').slice(-2).join('.')))]
    for (const c of before) if (sites.some((s) => inSite(c.domain, s))) await this.deleteCookie(live, c)
    let failed = 0
    for (const c of cookies) {
      await this.chrome.page(live.tab, 'Network.setCookies', { cookies: [toChrome(c)] }).catch(() => { failed++ })
    }
    account.imported = cookies.filter((c) => inSite(c.domain, 'muse.ai')).map((c) => ({
      name: c.name, domain: c.hostOnly ? c.domain.replace(/^\.+/, '') : '.' + c.domain.replace(/^\.+/, ''), mark: fingerprint(c.value),
    }))
    const known = account.login === 'in'
    if (!known) { account.login = 'unknown'; account.lastUrl = undefined }
    live.loginAsks = 0
    this.store.setJar(account.id, cookies)
    this.store.dropPending(account.id)
    this.store.save()
    if (known && !failed) return true // only carried over from a look without a window
    const text = `${cookies.length - failed} cookie dipasang` + (failed ? `, ${failed} ditolak Chrome` : '')
    this.store.note({ account: account.id, kind: 'cookie', text })
    return true
  }

  private deleteCookie(live: Live, c: ChromeCookie) {
    return this.chrome.page(live.tab, 'Network.deleteCookies', { name: c.name, domain: c.domain, path: c.path }).catch(() => {})
  }

  /**
   * A phone cannot say whether a cookie was for the exact host or the whole domain. When the site renews one
   * in the other form both would be sent, and the stale one could sign the account out: ours is dropped.
   */
  private async heal(account: Account, live: Live) {
    if (!account.imported?.length) return
    const cookies = await this.jar(live.tab)
    const kept = []
    for (const mine of account.imported) {
      const same = cookies.find((c) => c.name === mine.name && c.domain === mine.domain)
      if (!same || fingerprint(same.value) !== mine.mark) continue // renewed or gone: nothing left to watch
      const twin = cookies.some((c) => c.name === mine.name && c !== same && c.path === same.path && c.domain.replace(/^\./, '') === mine.domain.replace(/^\./, ''))
      if (twin) await this.deleteCookie(live, same)
      else kept.push(mine)
    }
    if (kept.length === account.imported.length) return
    account.imported = kept.length ? kept : undefined
    this.store.save()
  }

  // --- watching ----------------------------------------------------------------

  private async tick() {
    this.watchNext()
    if (this.ticking || !this.chrome.alive) return
    this.restGuard()
    this.ticking = true
    try {
      await Promise.all([...this.live].map(([id, live]) => this.look(id, live).catch(() => {})))
      if (this.looking && this.live.get(this.looking)?.phase !== 'awake') this.looking = null
      if (!this.looking) {
        const resting = [...this.live].filter(([id, l]) => {
          const a = this.store.account(id)
          return l.phase === 'resting' && !l.held && a && (a.autoApprove || this.reader?.wants(id)) && a.login !== 'out' && a.login !== 'blocked'
        }).map(([id, l]) => ({ id, restedAt: l.restedAt }))
        const next = nextToLook(resting, this.store.settings.pace, Date.now())
        if (next) {
          this.looking = next
          await this.lock(next, async () => {
            const live = this.live.get(next)
            if (live?.phase === 'resting') await this.load(this.need(next), live)
          }).catch(() => { this.looking = null })
          this.onChange()
        }
      }
    } finally {
      this.ticking = false
    }
  }

  /** Leaves Chrome's helper window open only while something still needs it. */
  private behindAt = 0
  private restGuard() {
    const tab = this.guardTab()
    const behind = this.ghosts.size > 0 || this.lookers > 0 || this.measuring.size > 0 || this.watched().length > 0
    if (behind) this.behindAt = Date.now()
    else if (Date.now() - this.behindAt > Number(process.env.MM_IDLE ?? 180_000) && this.behindAt) { this.behindAt = 0; void this.chrome.endBehind() }
    const needed = [...this.ghosts.values(), ...this.live.values()].some((l) => l.space && !l.host)
    this.guardIdle = tab && !needed ? this.guardIdle + 1 : 0
    if (tab && this.guardIdle > 10) void this.chrome.send('Target.closeTarget', { targetId: tab }).catch(() => {})
  }

  /** Its turn comes next, however short ago the last one was. */
  lookSoon(id: string) { const its = this.looks.get(id); if (its && !its.failed) its.at = 0 }
  /** Whether others that someone waits for are due, so that one at work does not keep a place for minutes. */
  private pressed(id: string) {
    return !!this.reader && this.watched().some((a) => a.id !== id && !this.ghosts.has(a.id) && !this.looks.get(a.id)?.failed && Date.now() - (this.looks.get(a.id)?.at ?? 0) > 15_000 && this.reader!.hurry(a.id))
  }

  private watched() { return this.store.accounts.filter((a) => ((a.autoApprove && this.watching) || this.reader?.wants(a.id)) && a.login !== 'out' && a.login !== 'blocked' && !this.live.has(a.id) && !this.minis.has(a.id)) }

  watchInfo() {
    const all = this.watched(), count = all.filter((a) => a.autoApprove).length
    const round = (all.length * this.lookSeconds) / this.room() / 60
    return { on: this.watching, count, minutes: Math.max(1, Math.round(round + RESTS[this.store.settings.pace] / 60_000)) }
  }

  /** Starts looking at the accounts whose turn it is, as many at a time as memory allows. */
  /** When the user last did something on a screen in the panel. */
  handsOn = 0
  private lastQuiet = 0
  private watchNext() {
    // Answers are read also while nothing is approved: one has nothing to do with the other.
    if (this.ending || (!this.watching && !this.reader?.any())) return
    // Opening accounts is heavy: it waits for a pause while someone scrolls or types in the panel, though not for long.
    if (Date.now() - this.handsOn > 5000) this.lastQuiet = Date.now()
    else if (Date.now() - this.lastQuiet < 60_000) return
    // Other work out of sight takes its share, but one place is always left for approving.
    // An account being looked at is marked failed until its look is over, also while its page is still on the way.
    const others = [...this.ghosts.keys()].filter((id) => !this.looks.get(id)?.failed).length
    const most = lookersAllowed(this.room(), others, this.quiet(), this.store.settings.atOnce)
    while (this.lookers < most) {
      // Where something was going on a moment ago, the next question is more likely.
      const due = this.watched().filter((a) => !this.ghosts.has(a.id) && !this.arrivals.has(a.id) && !this.measuring.has(a.id) && !this.looks.get(a.id)?.failed)
        .map((a) => {
          const { at = 0, hot = false } = this.looks.get(a.id) ?? {}, hurry = !!this.reader?.hurry(a.id) && Date.now() - at > 15_000
          // Those that are read come sooner, but the ones that only wait for an approval are not kept waiting for ever.
          return { id: a.id, restedAt: at - (hot || hurry ? 300_000 : 0), ahead: hurry ? 600_000 : this.reader?.wants(a.id) ? 180_000 : 0 }
        })
      const id = nextToLook(due, this.store.settings.pace, Date.now())
      if (!id) return
      this.lookers++
      const from = Date.now()
      this.looks.set(id, { at: from, hot: false, failed: true })
      void this.visit(id).then((hot) => {
        this.looks.set(id, { at: Date.now(), hot, failed: false })
        this.lookSeconds = this.lookSeconds * 0.8 + ((Date.now() - from) / 1000) * 0.2
      }).catch((e) => {
        this.fail(id, e)
        // Tried again after the others, not at once.
        this.looks.set(id, { at: Date.now() + 120_000, hot: false, failed: false })
      }).finally(() => { this.lookers-- })
    }
  }

  /** One look at an account without a window: approve what waits, read what came, stay while its Muse is at work. */
  private visit(id: string): Promise<boolean> {
    return this.borrow(id, async (live, account) => {
      const from = Date.now()
      const read = this.reader?.wants(id) ? this.reader.open(id, live) : null
      let chatAt = 0, hot = false
      while (!live.leave && !this.ending && (account.autoApprove || read)) {
        let more = false
        await sleep(2500)
        const probe = await this.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
        const now = Date.now()
        if (probe && this.isMuse(probe.url)) {
          this.signedIn(account, live, probe)
          if (account.login === 'out' || account.login === 'blocked') break
          if (probe.state === 'composer') chatAt ||= now
          const changed = live.busy !== probe.busy
          live.busy = probe.busy
          const cards = this.store.log.length ? this.store.log.at(-1) : null
          live.waiting = await live.approver.scan(this.approvals(id, account, live))
          hot ||= live.busy || live.waiting || this.store.log.at(-1) !== cards
          if (changed) this.onChange()
          if (read && probe.state === 'composer') more = await read()
        }
        if (now - from > ((live.busy || live.waiting) && this.pressed(id) ? TURN_MS : STAY_MS)) break
        if (!live.busy && !live.waiting && !more && (chatAt ? now - chatAt > SETTLE_MS : now - from > LOOK_MS)) break
      }
      return hot
    })
  }

  private approvals(id: string, account: Account, live: Live) {
    return {
      run: (step: string, args: object) => this.chrome.run(live.tab, SCRIPTS.approve, step, { ...args, origin: new URL(this.muse).origin }),
      active: () => account.autoApprove && (live.hidden ? this.watching : !live.held),
      note: (text: string, detail: string) => { this.store.note({ account: id, kind: 'approve', text, detail }); this.onChange() },
    }
  }

  /** For whoever drives a page for long: keeps the login state and approvals going meanwhile. */
  async attend(id: string, live: Live) {
    const account = this.need(id)
    const probe = await this.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
    if (!probe || !this.isMuse(probe.url)) return null
    this.signedIn(account, live, probe)
    live.busy = probe.busy
    live.waiting = await live.approver.scan({ ...this.approvals(id, account, live), active: () => account.autoApprove })
    return { busy: live.busy, waiting: live.waiting, login: account.login }
  }

  /** Accounts where the user has written something that is not sent yet. */
  async drafts(): Promise<string[]> {
    const names = new Set<string>()
    await Promise.all([...this.chrome.targets.values()].filter((t) => this.isMuse(t.url) && this.chrome.own.has(t.targetId)).map(async (t) => {
      const probe = await this.chrome.run<Probe>(t.targetId, SCRIPTS.probe).catch(() => null)
      if (!probe?.draft) return
      const id = [...this.live].find(([, l]) => l.context === t.browserContextId)?.[0]
      names.add(this.store.account(id ?? '')?.name ?? 'chat asisten')
    }))
    return [...names]
  }

  /** How many pages out of sight the memory allows now. */
  /** Nobody is looking at an account now, so work behind it cannot make that one stutter. */
  private quiet() { return ![...this.live.values()].some((l) => l.viewed) }
  room() { return slots(freemem() / 1048576, this.store.settings.atOnce) }

  /** Works through a list of accounts, as many at a time as memory allows. */
  async each(ids: string[], work: (id: string) => Promise<unknown>) {
    const queue = [...ids]
    const worker = async () => { for (let id; (id = queue.shift());) await work(id).catch((e) => this.fail(id, e)) }
    await Promise.all(Array.from({ length: Math.min(ids.length, this.room()) }, worker))
  }

  /** Opens an address of Muse itself in the account's window. */
  async visitUrl(id: string, url: string) {
    if (!this.isMuse(url)) throw new Error('Hanya alamat Muse yang bisa dibuka di sini')
    const live = await this.openScreen(id)
    await this.chrome.page(live.tab, 'Page.navigate', { url })
  }

  private async look(id: string, live: Live) {
    const account = this.store.account(id)
    const target = this.chrome.targets.get(live.tab)
    if (!account || !target || live.held || live.phase === 'opening') return
    const now = Date.now()
    let minimized = await this.chrome.minimized(live.tab)
    if (live.space) {
      // Hidden ones may stay as they are, which makes coming back to them quicker.
      if (!minimized && !live.viewed && !this.chrome.hides) await this.chrome.minimize(live.tab)
      minimized = !live.viewed
    }
    if (minimized !== live.minimized) {
      live.minimized = minimized
      live.minimizedAt = now
      this.onChange()
    }
    if (this.isRest(target.url)) {
      live.phase = 'resting'
      return
    }
    if (live.phase === 'resting' && now - live.restedAt < TICK_MS) return
    // Still on the opening page: the step to Muse was lost, so take it again.
    if (target.url.startsWith(this.home + '/open/') && now - live.awakeAt > 2 * TICK_MS) return this.load(account, live)
    live.phase = 'awake'
    await this.emulate(live, (!!live.space && live.viewed > 0) || account.autoApprove || account.login === 'unknown')
    if (!this.isMuse(target.url)) return
    // A page nobody waits on is only glanced at.
    if (!account.autoApprove && account.login !== 'unknown' && live.ticks++ % 5) return

    const probe = await this.chrome.run<Probe>(live.tab, SCRIPTS.probe)
    if (!probe || live.held) return
    const before = [live.busy, live.waiting, account.login].join()
    live.busy = probe.busy
    live.checkedAt = now
    this.signedIn(account, live, probe)
    if (probe.lost && !probe.draft) this.onLost(id, live)
    live.waiting = await live.approver.scan(this.approvals(id, account, live))
    if (before !== [live.busy, live.waiting, account.login].join()) this.onChange()
    if (probe.state === 'composer' && account.imported && live.ticks % 20 === 0) await this.heal(account, live)
    if (account.autoApprove) live.ticks++
    if (live.ticks % 20 === 1) await this.remember(id, live).catch(() => {})

    if (live.space) {
      const idle = now - live.awakeAt, { sleepAfter } = this.store.settings
      if (!live.viewed && !probe.draft && !live.busy && !live.waiting && sleepAfter && idle > sleepAfter * 60_000) await this.close(id)
      return
    }
    // Pages the extension or the user opened in this window mean it is in use.
    if (!minimized || probe.draft || live.busy || live.waiting || this.pagesOf(live.context).length > 1) return
    const { pace, sleepAfter } = this.store.settings
    const since = now - Math.max(live.awakeAt, live.minimizedAt)
    const over = account.autoApprove ? pace !== 'fast' && since > LOOK_MS : sleepAfter > 0 && since > sleepAfter * 60_000
    if (over && !live.held) await this.lock(id, () => this.rest(account, live, target.url))
  }

  private signedIn(account: Account, live: Live, probe: Probe) {
    // A page still loading can look like a login for a moment.
    live.loginAsks = probe.state === 'login' ? live.loginAsks + 1 : 0
    const login = probe.state === 'composer' ? 'in' : probe.state === 'blocked' ? 'blocked' : live.loginAsks >= 2 ? 'out' : account.login
    if (login === account.login) return
    if (login === 'out') this.store.note({ account: account.id, kind: 'login', text: account.login === 'in' ? 'Sesi berakhir, Muse meminta login lagi' : 'Belum login' })
    else if (login === 'blocked') this.store.note({ account: account.id, kind: 'error', text: 'Meta membatasi akun ini atau meminta verifikasi. Buka akunnya untuk menyelesaikannya' })
    else if (login === 'in') this.store.note({ account: account.id, kind: 'login', text: 'Sudah login' })
    account.login = login
    this.store.save()
  }
}
