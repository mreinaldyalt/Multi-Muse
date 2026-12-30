import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { UpdateState } from './types.ts'

const RELEASES = 'https://api.github.com/repos/mreinaldyalt/Multi-Muse/releases/latest'
/** What a release replaces. The user's data and the Node that came along stay as they are. */
export const PARTS = ['server', 'web/dist', 'Multi Muse.exe', 'package.json', 'README.md', 'LICENSE', 'CHANGELOG.md']
const LIMIT = 200 * 1048576

export function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.replace(/^v/, '').split('.').map(Number))
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}

type Release = { tag_name: string; body?: string; assets: { name: string; size: number; digest?: string; browser_download_url: string }[] }

/**
 * Newer versions from the project's releases: fetched while the program goes on working, unpacked beside it, and put in place
 * only when it stops. Everything here lives in data/pembaruan: `siap` is the one to come, `lama` the one it took the place of.
 */
export class Updater {
  state: UpdateState
  onChange: () => void = () => {}
  private root: string
  private dir: string
  private source: string
  private running: Promise<void> | null = null

  constructor(root: string, data: string, source = RELEASES) {
    this.root = root
    this.dir = join(data, 'pembaruan')
    this.source = source
    this.state = { version: this.versionIn(root) ?? '0.0.0', phase: 'idle', progress: 0 }
    const ready = this.versionIn(this.at('siap'))
    if (ready && existsSync(this.at('siap', '.lengkap')) && newer(ready, this.state.version)) this.set({ phase: 'ready', next: ready })
    else rmSync(this.at('siap'), { recursive: true, force: true })
  }

  private at(...parts: string[]) { return join(this.dir, ...parts) }
  private versionIn(folder: string): string | null {
    try { const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')); return /^\d+\.\d+\.\d+$/.test(version) ? version : null } catch { return null }
  }
  private set(change: Partial<UpdateState>) { this.state = { ...this.state, ...change }; this.onChange() }

  /** The version before this one has done its part once this one has proved to run. */
  settled() {
    rmSync(this.at('lama'), { recursive: true, force: true })
    if (!newer(this.failed(), this.state.version)) rmSync(this.at('gagal.txt'), { force: true })
  }
  /** A version that would not start here; the launcher went back and wrote it down. */
  private failed() { try { return readFileSync(this.at('gagal.txt'), 'utf8').trim() } catch { return '' } }

  /** Looks for a newer one, and fetches it when asked to. */
  look(fetchIt: boolean, asked = false): Promise<void> {
    if (this.state.phase === 'ready') return Promise.resolve()
    return (this.running ??= this.work(fetchIt, asked).catch((e: Error) => {
      this.set({ phase: 'failed', reason: /fetch|network|ENOTFOUND|timeout|aborted/i.test(`${e.message} ${e.name}`) ? 'GitHub tidak bisa dihubungi' : e.message })
    }).finally(() => { this.running = null }))
  }

  private async work(fetchIt: boolean, asked: boolean) {
    this.set({ phase: 'checking', reason: undefined })
    const reply = await fetch(this.source, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'multi-muse' }, signal: AbortSignal.timeout(20_000) })
    if (reply.status === 404) return this.set({ phase: 'idle', checkedAt: Date.now() })
    if (!reply.ok) throw new Error(`GitHub menjawab ${reply.status}`)
    const release = await reply.json() as Release, next = release.tag_name.replace(/^v/, '')
    if (!newer(next, this.state.version) || (this.failed() === next && !asked)) return this.set({ phase: 'idle', checkedAt: Date.now(), next: undefined })
    this.set({ next, notes: String(release.body ?? '').slice(0, 3000), checkedAt: Date.now() })
    if (!fetchIt) return this.set({ phase: 'available' })

    const asset = release.assets.find((a) => /^Multi-Muse-.*\.zip$/.test(a.name)), sum = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1]
    if (!asset || !sum || asset.size > LIMIT || new URL(asset.browser_download_url).origin !== (this.source === RELEASES ? 'https://github.com' : new URL(this.source).origin)) throw new Error('Berkas pembaruan di rilis ini tidak lengkap')
    this.set({ phase: 'downloading', progress: 0 })
    mkdirSync(this.dir, { recursive: true })
    const zip = this.at('unduhan.zip'), hash = createHash('sha256')
    let got = 0, shown = 0
    try {
      const file = await fetch(asset.browser_download_url, { headers: { 'user-agent': 'multi-muse' }, signal: AbortSignal.timeout(30 * 60_000) })
      if (!file.ok || !file.body) throw new Error(`Unduhan ditolak (${file.status})`)
      await pipeline(Readable.fromWeb(file.body as any), new Transform({
        transform: (chunk: Buffer, _, done) => {
          got += chunk.length
          hash.update(chunk)
          const progress = Math.min(99, Math.floor((got / asset.size) * 100))
          if (progress >= shown + 2) { shown = progress; this.set({ progress }) }
          done(got > asset.size ? new Error('Ukuran unduhan tidak cocok') : null, chunk)
        },
      }), createWriteStream(zip))
      if (hash.digest('hex') !== sum) throw new Error('Unduhan rusak atau diubah, jadi tidak dipakai')
      await this.unpack(zip, next)
    } finally { rmSync(zip, { force: true }) }
    this.set({ phase: 'ready', progress: 100 })
  }

  private async unpack(zip: string, version: string) {
    const to = this.at('siap')
    rmSync(to, { recursive: true, force: true })
    mkdirSync(to, { recursive: true })
    // The same file people download: everything is in one folder there, and the Node in it is left out.
    // Comes with Windows, reads zip files, and refuses paths that lead out of the folder.
    await new Promise<void>((done, fail) => execFile(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe'), ['-xf', zip, '-C', to, '--strip-components', '1', '--exclude', 'Multi Muse/node'], { windowsHide: true }, (e) => (e ? fail(new Error('Pembaruan tidak bisa dibuka')) : done())))
    if (this.versionIn(to) !== version || PARTS.some((p) => !existsSync(join(to, p))) || !existsSync(join(to, 'server/main.ts')) || !existsSync(join(to, 'web/dist/index.html'))) {
      rmSync(to, { recursive: true, force: true })
      throw new Error('Isi pembaruan tidak lengkap')
    }
    writeFileSync(join(to, '.lengkap'), version)
  }

  /** Puts the new version in place of this one, all of it or nothing. The program has to be started again right after. */
  apply() {
    if (this.state.phase !== 'ready') throw new Error('Belum ada pembaruan yang siap')
    const from = this.at('siap'), old = this.at('lama'), done: string[] = []
    rmSync(old, { recursive: true, force: true })
    try {
      for (const part of PARTS) {
        const here = join(this.root, part), kept = join(old, part)
        mkdirSync(dirname(kept), { recursive: true })
        mkdirSync(dirname(here), { recursive: true })
        if (existsSync(here)) move(here, kept)
        done.push(part)
        move(join(from, part), here)
      }
    } catch {
      for (const part of done.reverse()) {
        const here = join(this.root, part), kept = join(old, part)
        if (existsSync(here) && existsSync(kept)) rmSync(here, { recursive: true, force: true })
        if (existsSync(kept)) move(kept, here)
      }
      rmSync(from, { recursive: true, force: true })
      this.set({ phase: 'failed', reason: 'Berkas program sedang dipakai program lain. Versi lama tetap dipakai' })
      throw new Error(this.state.reason)
    }
    rmSync(from, { recursive: true, force: true })
  }
}

/** A folder someone looks into cannot be renamed for a moment, and one on another drive never. */
function move(from: string, to: string) {
  for (let i = 0; ; i++) {
    try { return renameSync(from, to) } catch (e) {
      if (i < 15) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); continue }
      if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
      cpSync(from, to, { recursive: true })
      return rmSync(from, { recursive: true, force: true })
    }
  }
}
