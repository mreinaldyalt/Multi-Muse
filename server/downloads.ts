import { execFileSync, spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'

const SHELL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders'
const KNOWN = '{374DE290-123F-4565-9164-39C4925E467B}'

/** The path in what `reg query` prints, with %NAMES% filled in. */
export function folderIn(printed: string, env: Record<string, string | undefined> = process.env): string {
  const path = /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(printed)?.[1] ?? ''
  return path.replace(/%([^%]+)%/g, (all, name: string) => env[name] ?? env[name.toUpperCase()] ?? all)
}

/** Where Windows keeps this user's downloads; many have moved it to another drive. */
export const DOWNLOADS = process.env.MM_DOWNLOADS ?? (() => {
  try {
    const path = folderIn(execFileSync('reg', ['query', SHELL, '/v', KNOWN], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }))
    if (path && existsSync(path)) return path
  } catch { /* not set: the usual place */ }
  return join(homedir(), 'Downloads')
})()

type Begun = { guid: string; suggestedFilename: string; frameId?: string }
type Progress = { guid: string; state: 'inProgress' | 'completed' | 'canceled'; filePath?: string }

/** Follows downloads by what Chrome tells of them, and says once where each one is. */
export class Downloads {
  private going = new Map<string, { name: string; tab: string }>()
  /** `tab`: the page it came from. */
  onDone: (name: string, path: string, tab: string) => void = () => {}
  onFailed: (name: string, tab: string) => void = () => {}

  private takers = new Map<string, (path: string | null) => void>()
  /** The next download of this page is for the program itself, and not told to the user. */
  next(tab: string): { file: Promise<string>; stop: () => void } {
    const file = new Promise<string>((done, fail) => this.takers.set(tab, (path) => (path ? done(path) : fail(new Error('Unduhan berkasnya gagal')))))
    file.catch(() => {})
    return { file, stop: () => { this.takers.delete(tab) } }
  }

  hear(method: string, params: Begun | Progress) {
    if (method === 'Browser.downloadWillBegin') { const { guid, suggestedFilename, frameId = '' } = params as Begun; this.going.set(guid, { name: suggestedFilename, tab: frameId }); return }
    const { guid, state, filePath } = params as Progress, its = this.going.get(guid)
    if (!its || state === 'inProgress') return
    this.going.delete(guid)
    const taker = this.takers.get(its.tab)
    if (taker) return taker(state === 'completed' ? filePath ?? null : null)
    if (state === 'completed') { const path = filePath || join(DOWNLOADS, its.name); this.onDone(basename(path), path, its.tab) } else this.onFailed(its.name, its.tab)
  }
}

/** Puts it among the downloads, beside whatever has the same name. */
export function keep(name: string, bytes: Buffer, dir = DOWNLOADS): string {
  const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/[. ]+$/, '') || 'berkas', ext = extname(clean), stem = basename(clean, ext)
  for (let i = 0; ; i++) {
    const path = join(dir, i ? `${stem} (${i})${ext}` : clean)
    try { writeFileSync(path, bytes, { flag: 'wx' }); return path } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
  }
}

export function reveal(path: string) {
  if (!existsSync(path)) throw new Error('Berkasnya sudah dipindah atau dihapus')
  spawn('explorer.exe', [`/select,"${path}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref()
}
