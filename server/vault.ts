import { spawn } from 'node:child_process'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

/** Windows' own data protection: only this Windows user, on this computer, can turn the result back. */
function windows(action: 'Protect' | 'Unprotect', data: string): Promise<string> {
  const command = `Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());` +
    `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${action}($b,$null,'CurrentUser'))`
  return new Promise((done, fail) => {
    const run = spawn('powershell', ['-NoProfile', '-Command', command], { windowsHide: true })
    let out = ''
    run.stdout.on('data', (d) => (out += d))
    run.on('error', fail)
    run.on('close', (code) => (code === 0 && out.trim() ? done(out.trim()) : fail(new Error('Kunci penyimpanan tidak bisa dibuka'))))
    run.stdin.end(data)
  })
}

export type Sealed = { sealed: 1; iv: string; tag: string; data: string }

/** Locks the logins kept outside Chrome, the way Chrome locks its own. */
export class Vault {
  private key: Buffer
  constructor(key: Buffer) { this.key = key }

  static async open(file: string): Promise<Vault> {
    if (existsSync(file)) return new Vault(Buffer.from(await windows('Unprotect', readFileSync(file, 'utf8')), 'base64'))
    const key = randomBytes(32)
    writeFileSync(file, await windows('Protect', key.toString('base64')))
    return new Vault(key)
  }

  seal(value: unknown): Sealed {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
    return { sealed: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }
  }

  unseal<T>(box: Sealed): T {
    const cipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(box.iv, 'base64'))
    cipher.setAuthTag(Buffer.from(box.tag, 'base64'))
    return JSON.parse(Buffer.concat([cipher.update(Buffer.from(box.data, 'base64')), cipher.final()]).toString('utf8')) as T
  }
}
