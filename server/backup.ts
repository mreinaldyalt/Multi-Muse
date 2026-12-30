import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

type Envelope = { format: 'multi-muse-backup'; version: 1; salt: string; iv: string; tag: string; data: string }
const stretch = (password: string, salt: Buffer) => scryptSync(password.normalize('NFKC'), salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 })

/** Everything in one file that only the password opens. */
export function lock(value: unknown, password: string): string {
  if (password.length < 8) throw new Error('Kata sandi minimal 8 huruf')
  const salt = randomBytes(16), iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', stretch(password, salt), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  const b = (x: Buffer) => x.toString('base64')
  return JSON.stringify({ format: 'multi-muse-backup', version: 1, salt: b(salt), iv: b(iv), tag: b(cipher.getAuthTag()), data: b(data) } satisfies Envelope)
}

export function unlock<T>(text: string, password: string): T {
  let e: Envelope
  try { e = JSON.parse(text) } catch { throw new Error('Ini bukan berkas cadangan Multi Muse') }
  if (e?.format !== 'multi-muse-backup' || e.version !== 1) throw new Error('Ini bukan berkas cadangan Multi Muse')
  const b = (x: string) => Buffer.from(x, 'base64')
  try {
    const cipher = createDecipheriv('aes-256-gcm', stretch(password, b(e.salt)), b(e.iv))
    cipher.setAuthTag(b(e.tag))
    return JSON.parse(Buffer.concat([cipher.update(b(e.data)), cipher.final()]).toString('utf8')) as T
  } catch {
    throw new Error('Kata sandi salah, atau berkasnya rusak')
  }
}
