import { sleep, type Chrome } from './chrome.ts'
import type { Upload } from './chat.ts'
import type { Live, Manager } from './manager.ts'
import type { WebState } from './types.ts'

type Tab = { id: string; url: string; title: string; by?: string; target?: string }
type Kept = { tabs: Omit<Tab, 'target'>[]; active: string; targets: string[] }
const PROFILE = 'Browser', MAX_TABS = 20
/** A site only answers to this once it does, which a slow line makes long. */
const SLOW = 45_000

/** What was typed: an address as it is, anything else is looked up. */
export function address(typed: string): string {
  const text = typed.trim()
  if (!text) throw new Error('Tulis alamat atau kata yang dicari')
  if (/^https?:\/\//i.test(text) && URL.canParse(text)) return new URL(text).href
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text) && !/\s/.test(text)) throw new Error('Hanya alamat http dan https yang bisa dibuka')
  if (!/\s/.test(text) && /^(localhost|[^/?#]+\.[^/?#.]{2,}|\d+(\.\d+){3})(:\d+)?([/?#]|$)/i.test(text) && URL.canParse('https://' + text)) return new URL((isLocal('http://' + text) ? 'http://' : 'https://') + text).href
  return 'https://www.google.com/search?q=' + encodeURIComponent(text)
}
/** This computer or something else at home: the user may look at it, an assistant may not. */
export function isLocal(url: string): boolean {
  let host: string
  try { host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$|\.$/g, '') } catch { return true }
  return !host.includes('.') || host.includes(':') || /\.(localhost|local|lan|home|internal|arpa)$/.test(host)
    || /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
}

/** The browser in the panel: one window of a Chrome profile of its own, so sites stay signed in, laid in like an account's Muse. */
export class Web {
  onChange: () => void = () => {}
  private m: Manager
  private chrome: Chrome
  private home: string
  private tabs: Tab[]
  private active: string
  private live: Live | null = null
  private opening: Promise<Live> | null = null
  /** A tab being opened by the program, which is not one more. */
  private coming: ((target: string) => void) | null = null
  private count = 0
  private kept = ''

  constructor(m: Manager, home: string) {
    this.m = m
    this.chrome = m.chrome
    this.home = home
    const kept = m.store.read<Kept>('browser.json')
    this.tabs = kept?.tabs ?? []
    this.active = kept?.active ?? ''
    this.old = kept?.targets ?? []
    setInterval(() => void this.titles().catch(() => {}), 1500).unref()
  }
  private old: string[]
  /** Left by a run that was cut off; opened again when they are wanted. */
  async rejoin() { for (const t of this.old) if (this.chrome.targets.has(t)) await this.chrome.closePage(t) }

  view(): WebState { return { active: this.active, tabs: this.tabs.map(({ id, url, title, by }) => ({ id, url, title, ...(by ? { by } : {}) })) } }
  private get now() { return this.tabs.find((t) => t.id === this.active) }
  private changed() {
    const kept: Kept = { ...this.view(), targets: this.tabs.flatMap((t) => t.target ?? []) }, text = JSON.stringify(kept)
    if (text === this.kept) return
    this.kept = text
    this.m.store.write('browser.json', kept)
    this.onChange()
  }

  /** Chrome does not always tell when a page gets its title, or changes it. */
  private async titles() {
    if (!this.live?.viewed) return
    const { targetInfos } = await this.chrome.send('Target.getTargets') as { targetInfos: { targetId: string; title: string }[] }
    for (const { targetId, title } of targetInfos) { const page = this.chrome.targets.get(targetId); if (page && this.tabs.some((t) => t.target === targetId)) page.title = title }
    this.sync()
  }

  /** Follows what Chrome says about the pages: new titles, tabs a site opened, tabs closed with the keyboard. */
  sync() {
    const { live, chrome } = this
    if (!live) return
    const pages = this.m.pagesOf(live.context)
    if (!pages.length) {
      this.live = null
      for (const t of this.tabs) delete t.target
      return this.changed()
    }
    for (const p of pages) {
      const tab = this.tabs.find((t) => t.target === p.targetId)
      if (tab) {
        if (/^(https?|chrome-error):/.test(p.url) && !p.url.startsWith(this.home + '/web')) { if (p.url.startsWith('http')) tab.url = p.url; if (!p.title.startsWith('mm:')) tab.title = p.title || p.url }
      } else if (!this.known.has(p.targetId)) { this.known.add(p.targetId); void this.met(p.targetId, live) }
    }
    if (this.tabs.some((t) => t.target && !chrome.targets.has(t.target))) this.closing ??= setTimeout(() => { this.closing = null; this.drop() }, 1000)
    this.changed()
  }
  private closing: ReturnType<typeof setTimeout> | null = null

  /** Tabs that are gone while others are still there were closed. When Chrome quits they go one by one too, and are kept. */
  private drop() {
    if (!this.live || !this.m.pagesOf(this.live.context).length) return
    const lost = this.tabs.filter((t) => t.target && !this.chrome.targets.has(t.target))
    if (lost.length) {
      const at = this.tabs.findIndex((t) => t.id === this.active)
      this.tabs = this.tabs.filter((t) => !lost.includes(t))
      if (!this.now) { const next = this.tabs[Math.min(at, this.tabs.length - 1)]; this.active = next?.id ?? ''; if (next) void this.pick(next.id).catch(() => {}) }
    }
    this.changed()
  }
  private known = new Set<string>()

  private async met(target: string, live: Live) {
    if (this.coming) { const take = this.coming; this.coming = null; return take(target) }
    // A window of its own, such as one to sign in with, is left to the user.
    const window = (t: string) => this.chrome.send('Browser.getWindowForTarget', { targetId: t }).then((r) => r.windowId as number, () => -1)
    const beside = this.tabs.find((t) => t.target && t.target !== target)?.target
    if (!beside || await window(beside) !== await window(target) || !this.chrome.targets.has(target)) return
    const page = this.chrome.targets.get(target)!, tab: Tab = { id: this.name(), url: page.url, title: page.title || page.url, target }
    const from = this.tabs.find((t) => t.target && t.target === page.openerId)
    if (from?.by && this.driven.has(from.id)) {
      // An assistant's click opened it: it goes on there, and the user stays where they are.
      tab.by = from.by
      this.tabs.splice(this.tabs.indexOf(from) + 1, 0, tab)
      this.own.set(from.by, tab.id)
      const { now } = this
      if (now?.target && now !== from) await this.chrome.send('Target.activateTarget', { targetId: now.target }).catch(() => {})
      return this.changed()
    }
    this.tabs.splice(this.tabs.findIndex((t) => t.id === this.active) + 1, 0, tab)
    this.active = tab.id
    live.tab = target
    await this.chrome.nameWindow(target).catch(() => {})
    this.changed()
  }
  private name() { return 'w' + Date.now().toString(36) + ++this.count }

  /** The window with the tab the user is on, made when there is none yet. */
  screen(): Promise<Live> {
    const now = this.now
    if (!now?.url) return Promise.reject(new Error('Belum ada halaman yang dibuka'))
    if (this.live && now.target && this.chrome.targets.has(now.target)) return Promise.resolve(this.live)
    // What is being opened may be another tab than this one.
    if (this.opening) return this.opening.then(() => this.screen())
    return this.opening = this.load(now).finally(() => { this.opening = null })
  }

  private async load(tab: Tab): Promise<Live> {
    const { chrome, m } = this, from = this.tabs.find((t) => t.target && chrome.targets.has(t.target))
    if (!this.live || !from) {
      await m.guard()
      chrome.prepareProfile(PROFILE, PROFILE)
      await chrome.expectWindow(true)
      const url = this.home + '/web', find = () => [...chrome.targets.values()].find((t) => t.url === url)
      await chrome.open(PROFILE, url)
      for (let i = 0; i < 200 && !find(); i++) await sleep(100)
      const page = find()
      if (!page) throw new Error('Browser tidak bisa dibuka')
      this.known.add(page.targetId)
      tab.target = page.targetId
      this.live = Object.assign(m.adopt(page), { space: page.browserContextId, phase: 'awake' as const, minimized: true })
      await chrome.nameWindow(page.targetId)
    } else {
      const made = new Promise<string>((done, fail) => { this.coming = done; setTimeout(() => { this.coming = null; fail(new Error('Tab baru tidak terbuka')) }, 8000) })
      made.catch(() => {})
      // Only a page can add a tab to its own window, and only after a click, which this counts as.
      await chrome.page(from.target!, 'Runtime.evaluate', { expression: `void window.open('about:blank','_blank','noopener')`, userGesture: true })
      tab.target = await made
      this.live.tab = tab.target
      await chrome.nameWindow(tab.target)
    }
    this.live.tab = tab.target
    this.changed()
    void this.visit(tab, tab.url).catch(() => {})
    return this.live
  }

  // --- assistants ------------------------------------------------------------------

  /** The tab each assistant works in, by account, and the tabs where one is at work right now. */
  private own = new Map<string, string>()
  readonly driven = new Set<string>()
  tab(id: string) { return this.tabs.find((t) => t.id === id) }
  get current() { return this.now?.id ?? '' }
  /** Whether the user has this tab before them. */
  private viewed(tab: Tab) { return !!this.live?.viewed && this.active === tab.id }

  /** The assistant's own tab, or none yet. */
  tabOf(account: string) { return this.tabs.find((t) => t.id === this.own.get(account)) ?? this.tabs.find((t) => t.by === account) }

  /** Opens an address for an assistant in a tab of its own, behind the one the user is on. Gives the tab. */
  async goFor(account: string, url: string, fresh = false): Promise<string> {
    let tab = fresh ? undefined : this.tabOf(account)
    if (!tab) {
      if (this.tabs.length >= MAX_TABS) throw new Error(`Paling banyak ${MAX_TABS} tab. Tutup salah satu dulu`)
      this.tabs.push(tab = { id: this.name(), url, title: url, by: account })
      if (!this.now) this.active = tab.id
    }
    this.own.set(account, tab.id)
    tab.url = url
    const there = !!tab.target && this.chrome.targets.has(tab.target), target = await this.ready(tab.id)
    if (there) await this.chrome.page(target, 'Page.navigate', { url }, SLOW)
    this.changed()
    return tab.id
  }

  /** Goes on in another of its tabs. */
  turnTo(account: string, id: string) { if (this.tab(id)?.by === account) this.own.set(account, id) }

  /** The page of a tab, loaded when it is not, without bringing it before the user. */
  async ready(id: string): Promise<string> {
    const tab = this.tab(id)
    if (!tab) throw new Error('Tab itu sudah ditutup')
    while (this.opening) await this.opening.catch(() => {})
    if (!tab.target || !this.chrome.targets.has(tab.target)) {
      this.opening = (this.live ? this.slip(tab, this.live) : this.load(tab)).finally(() => { this.opening = null })
      try { await this.opening } catch (e) { if (!tab.target) this.tabs = this.tabs.filter((t) => t !== tab); this.changed(); throw e }
    }
    const target = tab.target!
    await this.plain(target)
    // Out of sight the window can have any size; one that is looked at has its own.
    await (this.viewed(tab) ? this.chrome.page(target, 'Emulation.clearDeviceMetricsOverride') : this.chrome.page(target, 'Emulation.setDeviceMetricsOverride', { width: 1200, height: 850, deviceScaleFactor: 1, mobile: false }))
    return target
  }

  private plained = new Set<string>()
  /** A window a site opens would come up on the user's screen; as a tab it can still talk to the page it came from. */
  private async plain(target: string) {
    if (this.plained.has(target)) return
    this.plained.add(target)
    const source = '(()=>{const open=window.open;window.open=function(url,name){return open.call(window,url,name)}})()'
    await this.chrome.page(target, 'Page.enable')
    await this.chrome.page(target, 'Page.addScriptToEvaluateOnNewDocument', { source })
    await this.chrome.page(target, 'Runtime.evaluate', { expression: source })
  }

  /** Adds a tab behind the others. Only a click with Ctrl does that, on a link of a page that is there. */
  private async slip(tab: Tab, live: Live): Promise<Live> {
    const from = this.tabs.find((t) => t.target && this.chrome.targets.has(t.target))!
    const made = new Promise<string>((done, fail) => { this.coming = done; setTimeout(() => { if (this.coming === done) this.coming = null; fail(new Error('Tab untuk asisten tidak terbuka')) }, 8000) })
    made.catch(() => {})
    await this.chrome.page(from.target!, 'Runtime.evaluate', { expression: `(()=>{const a=document.createElement('a');a.href='about:blank';a.target='_blank';a.rel='noopener';a.dispatchEvent(new MouseEvent('click',{ctrlKey:true,cancelable:true}))})()`, userGesture: true })
    tab.target = await made
    await this.chrome.page(tab.target, 'Page.enable')
    await this.plain(tab.target)
    await this.chrome.page(tab.target, 'Page.navigate', { url: tab.url }, SLOW)
    this.changed()
    return live
  }

  private async visit(tab: Tab, url: string) {
    tab.url = url
    // Answers only once the site does; what went wrong is on the page itself then.
    await this.chrome.send('Target.activateTarget', { targetId: tab.target }).catch(() => {})
    await this.chrome.page(tab.target!, 'Page.enable')
    await this.chrome.page(tab.target!, 'Page.navigate', { url })
  }

  /** An empty tab, there at once; its page comes with the first address. */
  blank() {
    if (this.tabs.length >= MAX_TABS) throw new Error(`Paling banyak ${MAX_TABS} tab. Tutup salah satu dulu`)
    const tab: Tab = { id: this.name(), url: '', title: 'Tab baru' }
    this.tabs.push(tab)
    this.active = tab.id
    this.changed()
  }

  /** Goes to an address in the tab the user is on, or in a new one. */
  async go(typed: string, fresh = false): Promise<void> {
    const url = address(typed)
    if (new URL(url).port === new URL(this.home).port && isLocal(url)) throw new Error('Halaman Multi Muse sendiri tidak dibuka di sini')
    let tab = this.now
    if (fresh || !tab) {
      if (this.tabs.length >= MAX_TABS) throw new Error(`Paling banyak ${MAX_TABS} tab. Tutup salah satu dulu`)
      this.tabs.push(tab = { id: this.name(), url, title: url })
      await this.pick(tab.id)
    } else if (tab.target) void this.visit(tab, url).catch(() => {})
    else { tab.url = tab.title = url; this.changed(); await this.screen() }
    this.changed()
  }

  async pick(id: string) {
    const tab = this.tabs.find((t) => t.id === id)
    if (!tab) return
    this.active = id
    this.changed()
    if (!tab.url) return
    if (tab.by && tab.target) await this.chrome.page(tab.target, 'Emulation.clearDeviceMetricsOverride').catch(() => {})
    if (this.opening) await this.opening.catch(() => {})
    if (this.active !== id) return
    const live = await this.screen()
    if (this.active !== id || live.tab === tab.target) return
    live.tab = tab.target!
    await this.chrome.send('Target.activateTarget', { targetId: tab.target })
    await this.chrome.nameWindow(tab.target!)
  }

  async close(id: string) {
    const at = this.tabs.findIndex((t) => t.id === id)
    if (at < 0) return
    const [tab] = this.tabs.splice(at, 1)
    if (this.active === id) {
      const next = this.tabs[Math.min(at, this.tabs.length - 1)]
      this.active = ''
      if (next && this.live) await this.pick(next.id).catch(() => {})
      else this.active = next?.id ?? ''
    }
    if (tab.target) await this.chrome.closePage(tab.target)
    this.changed()
  }

  async move(to: string) {
    const tab = this.now
    if (!tab?.target) return
    if (to === 'reload') return void await this.chrome.page(tab.target, 'Page.reload')
    const { currentIndex, entries } = await this.chrome.page(tab.target, 'Page.getNavigationHistory') as { currentIndex: number; entries: { id: number; url: string }[] }
    const entry = entries[currentIndex + (to === 'back' ? -1 : 1)]
    if (entry && /^https?:/.test(entry.url) && entry.url !== this.home + '/web') await this.chrome.page(tab.target, 'Page.navigateToHistoryEntry', { entryId: entry.id })
  }

  /** What an assistant gets to see of the tab the user is on: its words, and a picture for what is drawn, such as a chart. */
  async read(): Promise<{ title: string; url: string; text: string; picture: Upload | null }> {
    if (!this.now?.url) throw new Error('Belum ada halaman yang dibuka di Browser')
    await this.screen()
    const tab = this.now!, target = tab.target!
    let last = -1
    for (let i = 0; i < 12; i++) {
      const r = await this.chrome.page(target, 'Runtime.evaluate', { expression: `JSON.stringify([document.readyState,(document.body?document.body.innerText:'').length,location.href])`, returnByValue: true }).catch(() => null)
      const [state, size, at] = r ? JSON.parse(r.result.value) as [string, number, string] : ['', 0, '']
      if (state === 'complete' && size === last && at.startsWith('http') && at !== this.home + '/web') break
      last = size
      await sleep(700)
    }
    const r = await this.chrome.page(target, 'Runtime.evaluate', { expression: `JSON.stringify([location.href,document.title,(getSelection()+'').trim().slice(0,1500),(document.body?document.body.innerText:'').replace(/[ \\t]+/g,' ').replace(/\\s*\\n\\s*/g,'\\n').trim().slice(0,5000)])`, returnByValue: true })
    const [url, title, selected, words] = JSON.parse(r.result.value) as string[]
    // Asked of the page itself, as it may have gone on to somewhere else meanwhile.
    if (isLocal(url)) throw new Error('Halaman di komputer atau jaringan sendiri tidak dibagikan ke asisten')
    const shot = await Promise.race([this.chrome.page(target, 'Page.captureScreenshot', { format: 'jpeg', quality: 70 }).catch(() => null), sleep(6000).then(() => null)])
    return { title, url, text: (selected ? `Yang saya pilih: ${selected}\n` : '') + words, picture: shot?.data ? { name: 'halaman-browser.jpg', type: 'image/jpeg', data: shot.data } : null }
  }
}
