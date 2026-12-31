import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sleep } from './chrome.ts'

/** What an inbox has to be able to do for all of this to work; the same as VERSION in cloud/worker.js. */
export const VERSION = 2
const WRANGLER = '4.177.0'
const NPM = { url: 'https://registry.npmjs.org/npm/-/npm-11.6.2.tgz', sum: '7iKzNfy8lWYs3zq4oFPa8EXZz5xt9gQNKJZau3B1ErLBb6bF7sBJ00x09485DOvRT2l5Gerbl3VlZNT57MxJVA==' }
const TOOL = 'node_modules/wrangler/bin/wrangler.js'
const API = 'https://api.cloudflare.com/client/v4'

/**
 * Puts the inbox in the user's own Cloudflare. That is done by Cloudflare's own tool, so that the user only has to press
 * Authorize; it is signed out again afterwards. The tool itself stays: it is large, and fetching it takes minutes.
 */
export class Cloud {
  private dir: string
  private kept: string
  constructor(data: string) { this.dir = join(data, 'cloudflare'); this.kept = join(data, 'alat', 'cloudflare') }

  async install(push: string, say: (step: string) => void): Promise<string> {
    rmSync(this.dir, { recursive: true, force: true })
    mkdirSync(this.dir, { recursive: true })
    let signedIn = false
    try {
      if (!this.ready) {
        const from = Date.now(), tell = () => say(`Mengunduh alat resmi Cloudflare, sekali ini saja. Biasanya 1 sampai 5 menit, sudah ${Math.round((Date.now() - from) / 1000)} detik`)
        tell()
        const clock = setInterval(tell, 5000)
        try { await this.fetchTool() } finally { clearInterval(clock) }
      }
      say('Klik Authorize di browser yang baru terbuka')
      await this.wrangler(['login', '--scopes', 'account:read', 'user:read', 'workers_scripts:write'], 150_000).catch(() => { throw new Error('Belum diizinkan di Cloudflare. Tekan Sambungkan lagi, lalu klik Authorize di browser') })
      signedIn = true
      say('Memasang kotak balasan')
      const token = (await this.wrangler(['auth', 'token'])).trim().split(/\s+/).at(-1)!
      const [account] = await this.api<{ id: string }[]>(token, '/accounts')
      if (!account) throw new Error('Akun Cloudflare ini belum siap. Buka email dari Cloudflare, klik verifikasinya, lalu coba lagi')
      const place = `/accounts/${account.id}/workers/subdomain`
      const { subdomain } = await this.api<{ subdomain: string }>(token, place).then((r) => (r?.subdomain ? r : Promise.reject()))
        .catch(() => this.api<{ subdomain: string }>(token, place, { subdomain: `mm-${randomBytes(5).toString('hex')}` }))
      const code = join(this.dir, 'kotak'), secrets = join(this.dir, 'rahasia.json')
      cpSync(fileURLToPath(new URL('cloud', import.meta.url)), code, { recursive: true })
      writeFileSync(secrets, JSON.stringify({ PUSH_KEY: push }))
      await this.wrangler(['deploy', '--cwd', code, '--secrets-file', secrets], 120_000, { CLOUDFLARE_ACCOUNT_ID: account.id })
      const url = `https://multi-muse-kotak.${subdomain}.workers.dev`
      say('Menunggu alamatnya aktif')
      await reachable(url, push)
      return url
    } finally {
      if (signedIn) await this.wrangler(['logout']).catch(() => {})
      rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    }
  }

  private get mark() { return join(this.kept, 'siap') }
  /** Whole, and the one that is wanted. */
  get ready() { try { return readFileSync(this.mark, 'utf8') === WRANGLER && existsSync(this.tool) } catch { return false } }

  async fetchTool() {
    mkdirSync(this.dir, { recursive: true })
    const got = await fetch(NPM.url, { signal: AbortSignal.timeout(120_000) }).catch(() => null)
    if (!got?.ok) throw new Error('Alat Cloudflare tidak bisa diunduh. Periksa internetnya')
    const file = Buffer.from(await got.arrayBuffer())
    if (createHash('sha512').update(file).digest('base64') !== NPM.sum) throw new Error('Unduhannya rusak atau diubah, jadi tidak dipakai')
    writeFileSync(join(this.dir, 'npm.tgz'), file)
    await this.run(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe'), ['-xf', join(this.dir, 'npm.tgz'), '-C', this.dir], 60_000)
    writeFileSync(join(this.dir, 'package.json'), '{"private":true}')
    // Nothing that comes along gets to run anything of its own while being installed.
    await this.run(process.execPath, [join(this.dir, 'package/bin/npm-cli.js'), 'install', `wrangler@${WRANGLER}`, '--ignore-scripts', '--no-audit', '--no-fund'], 600_000, {
      npm_config_cache: join(this.dir, 'cache'), npm_config_userconfig: join(this.dir, 'npmrc'), npm_config_registry: 'https://registry.npmjs.org/',
    })
    if (!existsSync(join(this.dir, TOOL))) throw new Error('Alat Cloudflare tidak lengkap. Coba lagi')
    rmSync(this.kept, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    mkdirSync(this.kept, { recursive: true })
    // Marked last: one that was cut off half way is fetched again.
    renameSync(join(this.dir, 'node_modules'), join(this.kept, 'node_modules'))
    writeFileSync(this.mark, WRANGLER)
  }

  private get tool() { return join(this.kept, TOOL) }
  /** With settings of its own: a login the user has for other work is neither used nor ended. */
  private wrangler(args: string[], limit = 60_000, env = {}) {
    const { CLOUDFLARE_API_TOKEN, CLOUDFLARE_API_KEY, CLOUDFLARE_EMAIL, ...rest } = process.env
    return this.run(process.execPath, [this.tool, ...args], limit, { ...env, XDG_CONFIG_HOME: join(this.dir, 'masuk'), WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' }, rest)
  }

  private run(command: string, args: string[], limit: number, env = {}, base: NodeJS.ProcessEnv = process.env): Promise<string> {
    return new Promise((done, fail) => {
      const child = spawn(command, args, { cwd: this.dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...base, ...env } })
      let out = '', bad = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (bad += d))
      const timer = setTimeout(() => child.kill(), limit)
      child.on('error', fail)
      child.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) return done(out)
        const why = (bad + out).replace(/\x1b\[[\d;]*m/g, '').split('\n').find((l) => /error/i.test(l))?.trim().slice(0, 200)
        fail(new Error(`Pemasangan di Cloudflare gagal${why ? `: ${why}` : '. Coba lagi'}`))
      })
    })
  }

  private async api<T>(token: string, path: string, put?: object): Promise<T> {
    const r = await fetch(API + path, { method: put ? 'PUT' : 'GET', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: put && JSON.stringify(put), signal: AbortSignal.timeout(30_000) })
    const body = await r.json().catch(() => null) as { success?: boolean; result: T; errors?: { message: string }[] } | null
    if (!body?.success) throw new Error(`Cloudflare menolak: ${body?.errors?.[0]?.message ?? r.status}`)
    return body.result
  }
}

/** A new address, and a new key, are not known everywhere at once. */
async function reachable(url: string, push: string) {
  let good = 0
  for (const from = Date.now(); Date.now() - from < 180_000;) {
    // Not the old one with the new key either.
    const r = await fetch(url + '/hands', { headers: { authorization: `Bearer ${push}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null)
    good = r?.status === 426 && (await r.json().catch(() => null) as { v?: number } | null)?.v === VERSION ? good + 1 : 0
    if (good >= 8) return
    await sleep(1000)
  }
  throw new Error('Kotaknya sudah terpasang tetapi belum bisa dihubungi. Tunggu beberapa menit, lalu tekan Sambungkan lagi')
}
