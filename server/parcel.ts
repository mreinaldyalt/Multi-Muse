import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { sleep } from './chrome.ts'
import { DOWNLOADS, type Downloads } from './downloads.ts'
import { Fault } from './fault.ts'
import { LIMIT, type Files } from './files.ts'
import { SCRIPTS, type Live, type Manager, type Probe } from './manager.ts'
import type { StoredFile } from './types.ts'

type Spot = { at: { x: number; y: number } | null }

/** Takes a file that an account's Muse has handed over in its chat, the way the user would, on a page nobody is looking at. */
export class Parcels {
  private m: Manager
  private files: Files
  private downloads: Downloads
  constructor(m: Manager, files: Files, downloads: Downloads) { this.m = m; this.files = files; this.downloads = downloads }

  fetch(id: string, wanted: string): Promise<StoredFile> {
    // Beside the page the user may have open: they would see it move.
    return this.m.aside(id, async (live, account) => {
      const { chrome } = this.m, ask = <T>(step: string, name = '') => chrome.run<T>(live.tab, SCRIPTS.file, step, name).catch(() => null)
      const name = await this.find(live, wanted, ask, account.name)
      const dir = join(this.m.store.dir, 'terima', randomBytes(6).toString('hex'))
      mkdirSync(dir, { recursive: true })
      const there = live.host ?? chrome, behave = (downloadPath: string) => there.send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId: live.space, downloadPath, eventsEnabled: true })
      const came = this.downloads.next(live.tab)
      try {
        await behave(dir)
        await this.press(live, 'card', name, ask, 10_000)
        // Some kinds have the button in plain sight, others in a menu.
        for (let i = 0; i < 40 && !(await ask<Spot>('more'))?.at && !(await ask<Spot>('download'))?.at; i++) await sleep(300)
        if (!(await ask<Spot>('download'))?.at) await this.press(live, 'more', '', ask, 3000)
        await this.press(live, 'download', '', ask, 5000)
        const path = await Promise.race([came.file, sleep(60_000).then(() => { throw new Fault('FILE_NOT_RECEIVED', `Berkas "${name}" tidak selesai diunduh dari ${account.name}`) })])
        if (statSync(path).size > LIMIT) throw new Fault('FILE_TOO_LARGE', `Berkas "${name}" lebih dari 20 MB. Ambil sendiri di Muse ${account.name}`)
        const data = readFileSync(path)
        return this.files.receive(name, data, account.name, createHash('sha256').update(data).digest('hex'))
      } finally {
        came.stop()
        // Left open, it lies over the chat.
        await ask('close')
        await behave(DOWNLOADS).catch(() => {})
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
    })
  }

  /** By its whole name or a part that fits only one; further up in the chat when it is not in view. */
  private async find(live: Live, wanted: string, ask: <T>(step: string, name?: string) => Promise<T | null>, account: string): Promise<string> {
    const w = wanted.trim().toLowerCase(), all = new Set<string>()
    let ups = 0, still = 0
    for (const from = Date.now(); Date.now() - from < 60_000 && !live.leave;) {
      await sleep(800)
      const probe = await this.m.chrome.run<Probe>(live.tab, SCRIPTS.probe).catch(() => null)
      if (probe?.state === 'login') { if (Date.now() - from > 8000) throw new Fault('ACCOUNT_NOT_LOGGED_IN', `${account} perlu login dulu`); continue }
      if (probe?.state !== 'composer') continue
      const names = (await ask<{ names: string[] }>('list'))?.names ?? [], hits = [...new Set(names.filter((n) => n.toLowerCase() === w))]
      for (const n of names) all.add(n)
      const part = hits.length ? hits : [...new Set(names.filter((n) => n.toLowerCase().includes(w)))]
      if (/^(terakhir|terbaru)$/.test(w) && names.length) return names.at(-1)!
      if (part.length === 1) return part[0]
      if (part.length > 1) throw new Fault('FILE_NOT_FOUND', `Ada ${part.length} berkas mirip "${wanted}": ${part.slice(0, 8).join(', ')}. Tulis nama lengkapnya`)
      // The chat is drawn a little after the box.
      if (++still < 5) continue
      if (++ups > 25 || !(await ask<{ moved: boolean }>('up'))?.moved) break
    }
    throw new Fault('FILE_NOT_FOUND', `Tidak ada berkas "${wanted}" di chat terakhir ${account}. ${all.size ? `Yang ada: ${[...all].slice(-10).join(', ')}` : 'Belum ada berkas yang dilampirkan di sana'}`)
  }

  private async press(live: Live, step: string, name: string, ask: <T>(step: string, name?: string) => Promise<T | null>, limit: number) {
    const { chrome } = this.m
    let last = ''
    for (const from = Date.now(); Date.now() - from < limit; await sleep(250)) {
      const at = (await ask<Spot>(step, name))?.at
      // Only once it stands still, or the click would land on something else.
      if (!at || JSON.stringify(at) !== last) { last = JSON.stringify(at); continue }
      const mouse = (type: string, more = {}) => chrome.page(live.tab, 'Input.dispatchMouseEvent', { type, x: at.x, y: at.y, ...more })
      await mouse('mouseMoved')
      await mouse('mousePressed', { button: 'left', buttons: 1, clickCount: 1 })
      await mouse('mouseReleased', { button: 'left', buttons: 0, clickCount: 1 })
      return
    }
    throw new Fault('FILE_NOT_RECEIVED', 'Muse tidak menampilkan tombol unduh untuk berkas ini')
  }
}
