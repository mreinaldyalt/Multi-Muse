import { randomBytes } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Upload } from './chat.ts'
import type { Store } from './store.ts'
import type { StoredFile } from './types.ts'

const LIMIT = 20 * 1048576
const KEPT = 60

/** Files the user put here to send along with broadcasts, so that an assistant only has to name one. */
export class Files {
  list: StoredFile[]
  private store: Store

  constructor(store: Store) {
    this.store = store
    mkdirSync(join(store.dir, 'berkas'), { recursive: true })
    this.list = store.read<StoredFile[]>('berkas.json') ?? []
    rmSync(join(store.dir, 'kiriman'), { recursive: true, force: true })
  }

  private path(f: StoredFile) { return join(this.store.dir, 'berkas', f.id) }

  /** One with the same name takes the place of the older one. */
  add(b: { name?: unknown; type?: unknown; data?: unknown }): StoredFile {
    // A comma or plus would split the name in an order.
    const name = String(b.name ?? '').replace(/[|,+\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(-120), bytes = Buffer.from(String(b.data ?? ''), 'base64')
    if (!name || !bytes.length) throw new Error('Berkasnya kosong')
    if (bytes.length > LIMIT) throw new Error('Lampiran paling besar 20 MB')
    const old = this.list.find((f) => f.name.toLowerCase() === name.toLowerCase())
    if (!old && this.list.length >= KEPT) throw new Error(`Sudah ada ${KEPT} berkas. Hapus dulu yang tidak dipakai`)
    const file = { id: 'f' + randomBytes(6).toString('hex'), name, type: String(b.type ?? '').slice(0, 100), size: bytes.length, at: Date.now() }
    writeFileSync(this.path(file), bytes)
    this.list = [...this.list.filter((f) => f !== old), file]
    this.store.write('berkas.json', this.list)
    if (old) rmSync(this.path(old), { force: true })
    return file
  }

  remove(id: string) {
    const file = this.list.find((f) => f.id === id)
    if (!file) return
    this.list = this.list.filter((f) => f !== file)
    this.store.write('berkas.json', this.list)
    rmSync(this.path(file), { force: true })
  }

  /** By its name, a part of it that fits only one, or "terakhir" for the newest. */
  find(words: string): StoredFile {
    const w = words.trim().toLowerCase()
    if (/^(terakhir|terbaru)$/.test(w) && this.list.length) return this.list.at(-1)!
    const part = w ? this.list.filter((f) => f.name.toLowerCase().includes(w)) : []
    const file = this.list.find((f) => f.name.toLowerCase() === w) ?? (part.length === 1 ? part[0] : undefined)
    if (!file) throw new Error(part.length ? `Ada ${part.length} berkas bernama mirip "${words}"` : `Berkas "${words}" belum ada di halaman Broadcast`)
    return file
  }

  /** A copy under its own name, for a page to read. It goes again once the page has had time for that. */
  lend(file: StoredFile): string {
    const dir = join(this.store.dir, 'kiriman', randomBytes(6).toString('hex')), path = join(dir, file.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-') || 'berkas')
    mkdirSync(dir, { recursive: true })
    copyFileSync(this.path(file), path)
    setTimeout(() => rmSync(dir, { recursive: true, force: true }), 15 * 60_000).unref()
    return path
  }

  load(id: string): Upload {
    const file = this.list.find((f) => f.id === id)
    if (!file) throw new Error('Lampirannya sudah dihapus. Lampirkan lagi')
    return { name: file.name, type: file.type, data: readFileSync(this.path(file)).toString('base64') }
  }
}
