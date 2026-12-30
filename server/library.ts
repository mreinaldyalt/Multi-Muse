import { randomBytes } from 'node:crypto'
import type { Store } from './store.ts'
import type { Library } from './types.ts'

/** A SKILL.md: a few "name: value" lines between dashes, then the text. Anything else is taken as plain text. */
export function parseSkill(text: string, fallback: string): { name: string; description: string; text: string } {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(clean)
  const field = (name: string) => new RegExp(`^${name}:[ \\t]*(.+)$`, 'm').exec(front?.[1] ?? '')?.[1].trim().replace(/^(["'])([\s\S]*)\1$/, '$2') ?? ''
  const body = clean.slice(front?.[0].length ?? 0).trim()
  return { name: (field('name') || /^#\s+(.+)$/m.exec(body)?.[1] || fallback).slice(0, 80), description: field('description').slice(0, 300), text: body }
}
export const toSkill = (p: { name: string; description: string; text: string }) =>
  `---\nname: ${JSON.stringify(p.name)}\ndescription: ${JSON.stringify(p.description)}\n---\n\n${p.text}\n`

export class Shelf {
  readonly data: Library
  rev = 0
  private store: Store
  private onChange: () => void

  constructor(store: Store, onChange: () => void) {
    this.store = store
    this.onChange = onChange
    this.data = { prompts: [], links: [], ...store.read<Partial<Library>>('pustaka.json') }
  }

  changed() { this.rev++; this.store.write('pustaka.json', this.data); this.onChange() }

  savePrompt(b: Record<string, any>) {
    const values = { name: String(b.name ?? '').trim().slice(0, 80) || 'Tanpa nama', description: String(b.description ?? '').trim().slice(0, 300), text: String(b.text ?? '').trim().slice(0, 60_000) }
    if (!values.text) throw new Error('Isi promptnya masih kosong')
    const old = this.data.prompts.find((p) => p.id === b.id)
    if (old) Object.assign(old, values)
    else this.data.prompts.push({ id: 'p' + randomBytes(4).toString('hex'), ...values })
    this.changed()
  }

  importPrompts(files: { name?: string; text?: string }[]) {
    for (const f of files) this.savePrompt(parseSkill(String(f.text ?? ''), String(f.name ?? 'Prompt').replace(/\.[^.]+$/, '')))
    return { count: files.length }
  }

  saveLink(b: Record<string, any>, muse: string) {
    let url: URL
    try { url = new URL(String(b.url ?? '').trim()) } catch { throw new Error('Alamatnya tidak terbaca') }
    if (url.origin !== new URL(muse).origin) throw new Error('Hanya tautan dari muse.ai yang bisa disimpan')
    if (this.data.links.some((l) => l.url === url.href)) throw new Error('Tautan ini sudah tersimpan')
    this.data.links.push({ id: 'l' + randomBytes(4).toString('hex'), title: String(b.title ?? '').trim().slice(0, 100) || url.pathname, url: url.href })
    this.changed()
  }

  remove(id: string) {
    this.data.prompts = this.data.prompts.filter((p) => p.id !== id)
    this.data.links = this.data.links.filter((l) => l.id !== id)
    this.changed()
  }
}
