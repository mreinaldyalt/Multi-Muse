import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Upload } from './chat.ts'
import { Fault } from './fault.ts'
import type { Store } from './store.ts'
import type { StoredFile } from './types.ts'

export const LIMIT = 20 * 1048576
const KEPT = 60, RECEIVED = 40
/** What can be read as words. */
const WORDS = /\.(md|txt|csv|tsv|json|jsonl|log|html?|xml|ya?ml|js|ts|py|css|sql|ini|toml|srt|vtt)$/i

/** Files the user put here to send along with broadcasts, so that an assistant only has to name one. */
export class Files {
  list: StoredFile[]
  private store: Store

  constructor(store: Store) {
    this.store = store
    mkdirSync(join(store.dir, 'berkas'), { recursive: true })
    this.list = store.read<StoredFile[]>('berkas.json') ?? []
    for (const left of ['kiriman', 'terima']) rmSync(join(store.dir, left), { recursive: true, force: true })
  }

  private path(f: StoredFile) { return join(this.store.dir, 'berkas', f.id) }

  /** One with the same name takes the place of the older one. */
  add(b: { name?: unknown; type?: unknown; data?: unknown }): StoredFile {
    // A comma or plus would split the name in an order.
    const name = String(b.name ?? '').replace(/[|,+\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(-120), bytes = Buffer.from(String(b.data ?? ''), 'base64')
    if (!name || !bytes.length) throw new Error('Berkasnya kosong')
    if (bytes.length > LIMIT) throw new Error('Lampiran paling besar 20 MB')
    const old = this.list.find((f) => f.name.toLowerCase() === name.toLowerCase())
    if (!old && this.list.filter((f) => !f.from).length >= KEPT) throw new Error(`Sudah ada ${KEPT} berkas. Hapus dulu yang tidak dipakai`)
    const file = { id: 'f' + randomBytes(6).toString('hex'), name, type: String(b.type ?? '').slice(0, 100), size: bytes.length, at: Date.now(), sha256: createHash('sha256').update(bytes).digest('hex') }
    this.put(file, bytes, old ? [old] : [])
    return file
  }

  private put(file: StoredFile, bytes: Buffer, gone: StoredFile[]) {
    writeFileSync(this.path(file), bytes)
    this.list = [...this.list.filter((f) => !gone.includes(f)), file]
    this.store.write('berkas.json', this.list)
    for (const f of gone) rmSync(this.path(f), { force: true })
  }

  /** From an account. It never takes the place of what the user or another account has put here, and the oldest of these make room. */
  receive(given: string, bytes: Buffer, from: string, sha256: string): StoredFile {
    if (!bytes.length) throw new Error('Berkasnya kosong')
    const clean = given.replace(/[|,+\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(-100), dot = clean.lastIndexOf('.'), at = dot > 0 ? dot : clean.length
    const taken = (n: string) => this.list.some((f) => f.name.toLowerCase() === n.toLowerCase() && f.from !== from)
    let name = clean
    for (let i = 1; taken(name); i++) name = `${clean.slice(0, at)} (${from.replace(/[|,+]+/g, ' ')}${i > 1 ? ` ${i}` : ''})${clean.slice(at)}`
    const file: StoredFile = { id: 'f' + randomBytes(6).toString('hex'), name, type: '', size: bytes.length, at: Date.now(), from, sha256 }, received = this.list.filter((f) => f.from && f.name.toLowerCase() !== name.toLowerCase())
    this.put(file, bytes, [...this.list.filter((f) => f.name.toLowerCase() === name.toLowerCase()), ...received.slice(0, Math.max(0, received.length - RECEIVED + 1))])
    return file
  }

  /** Part of a file that is made of words, and how much there is of it. */
  words(file: StoredFile, from: number, most: number): { text: string; total: number; next: number | null } {
    if (!WORDS.test(file.name)) throw new Fault('FILE_NOT_TEXT', `"${file.name}" bukan berkas teks. Pakai terima ${file.name}`)
    const all = readFileSync(this.path(file), 'utf8'), start = Math.min(Math.max(0, from), all.length)
    let end = Math.min(all.length, start + most)
    if (end < all.length && /[\ud800-\udbff]/.test(all[end - 1])) end--
    return { text: all.slice(start, end), total: all.length, next: end < all.length ? end : null }
  }

  bytes(id: string): Buffer { const f = this.list.find((x) => x.id === id); if (!f) throw new Error('Berkasnya sudah dihapus'); return readFileSync(this.path(f)) }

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
