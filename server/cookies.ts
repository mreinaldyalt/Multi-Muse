import type { Cookie } from './types.ts'

/** Only the sites a Muse account signs in through; anything else in a file is left out. */
const SITES = [
  'muse.ai', 'meta.ai', 'meta.com', 'facebook.com', 'fb.com', 'instagram.com',
  'accounts.google.com', 'google.com', 'appleid.apple.com', 'idmsa.apple.com',
]
/** The few cookies muse.ai sets for the whole domain; the rest, its sign-in above all, belong to the exact host. */
const WIDE = /^(datr|wd|dpr|_fbp|_fbc|_ga.*|_gid|_gcl_au|_ttp)$/
const AUTH = /^hatch|sess|token|auth|jwt|refresh|sid$|^xs$|^c_user$|^datr$|^sb$|^fr$|credential|login/i

const bare = (domain: string) => domain.trim().replace(/^\.+/, '').toLowerCase()
export const inSite = (domain: string, site: string) => bare(domain) === site || bare(domain).endsWith('.' + site)
/** The address given as Muse counts too; only the tests give another. */
export function serveSite(host: string) { if (!SITES.some((s) => inSite(host, s))) SITES.push(host) }
const wanted = (domain: string) => SITES.some((site) => inSite(domain, site))

type Raw = Record<string, unknown>
const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value))

function seconds(value: unknown): number | undefined {
  let n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  if (Number.isNaN(n) && typeof value === 'string') n = Date.parse(value) / 1000
  if (!Number.isFinite(n) || n <= 0) return undefined
  return Math.floor(n > 1e11 ? n / 1000 : n)
}

function sameSite(value: unknown): Cookie['sameSite'] {
  const v = text(value).toLowerCase()
  return v === 'lax' ? 'Lax' : v === 'strict' ? 'Strict' : v === 'none' || v === 'no_restriction' ? 'None' : undefined
}

/** Prefixed cookies are refused by the browser unless they follow their own rules. */
function settle(cookie: Cookie): Cookie {
  if (cookie.name.startsWith('__Host-')) return { ...cookie, hostOnly: true, domain: bare(cookie.domain), path: '/', secure: true }
  if (cookie.name.startsWith('__Secure-') || cookie.sameSite === 'None') return { ...cookie, secure: true }
  return cookie
}

function fromJson(item: Raw): Cookie | null {
  const name = text(item.name ?? item.Name)
  const domain = text(item.domain ?? item.Domain ?? item.host)
  if (!name || !domain) return null
  const hostOnly = typeof item.hostOnly === 'boolean' ? item.hostOnly : !domain.startsWith('.')
  return settle({
    name, domain, hostOnly,
    value: text(item.value ?? item.Value),
    path: text(item.path ?? item.Path) || '/',
    secure: Boolean(item.secure ?? item.Secure ?? true),
    httpOnly: Boolean(item.httpOnly ?? item.HttpOnly ?? false),
    sameSite: sameSite(item.sameSite ?? item.SameSite),
    expires: seconds(item.expirationDate ?? item.expires ?? item.expiry ?? item.Expires),
  })
}

/**
 * Android only tells an app the name and value of a cookie, so KKCM writes every one as httpOnly and for the
 * whole domain. Put in like that, the site's own renewal would land beside it as a second cookie of the same
 * name, and the stale one could sign the account out. So each gets the form the site itself gives it.
 */
function fromPhone(cookies: Cookie[], raw: Raw[]): Cookie[] {
  const phone = raw.length > 0 && raw.every((c) => c.httpOnly === true && c.storeId === null && c.sameSite === 'unspecified')
  if (!phone) return cookies
  return cookies.map((c) => {
    const exact = c.hostOnly || (bare(c.domain) === 'muse.ai' && !WIDE.test(c.name))
    return { ...c, httpOnly: AUTH.test(c.name), hostOnly: exact, domain: exact ? bare(c.domain) : c.domain }
  })
}

function list(value: unknown): Cookie[] {
  if (!Array.isArray(value)) return []
  const raw = value.filter((x): x is Raw => !!x && typeof x === 'object')
  return fromPhone(raw.map(fromJson).filter((c): c is Cookie => c !== null), raw)
}

function netscape(body: string): Cookie[] {
  const found: Cookie[] = []
  for (const line of body.split(/\r?\n/)) {
    const httpOnly = /^#HttpOnly_/i.test(line)
    if (line.startsWith('#') && !httpOnly) continue
    const f = line.replace(/^#HttpOnly_/i, '').split('\t')
    if (f.length < 7 || !f[5]) continue
    found.push(settle({
      domain: f[0], hostOnly: f[1].toUpperCase() !== 'TRUE', path: f[2] || '/', secure: f[3].toUpperCase() === 'TRUE',
      expires: seconds(f[4]), name: f[5], value: f.slice(6).join('\t'), httpOnly,
    }))
  }
  return found
}

function header(body: string): Cookie[] {
  return body.replace(/^\s*cookie\s*:/i, '').split(/;|\r?\n/).flatMap((part) => {
    const at = part.indexOf('=')
    const name = part.slice(0, at).trim()
    if (at <= 0 || !/^[^\s,;()<>@\\"/[\]?={}]+$/.test(name)) return []
    return [settle({ name, value: part.slice(at + 1).trim(), domain: '.muse.ai', hostOnly: false, path: '/', secure: true, httpOnly: AUTH.test(name) })]
  })
}

export type Parsed = { account: string; cookies: Cookie[]; expired: number; foreign: number }

function sift(account: string, cookies: Cookie[], now: number): Parsed {
  const kept = new Map<string, Cookie>()
  let expired = 0, foreign = 0
  for (const c of cookies) {
    if (!wanted(c.domain)) foreign++
    else if (c.expires !== undefined && c.expires <= now) expired++
    else kept.set([bare(c.domain), c.hostOnly, c.path, c.name].join('|'), c)
  }
  return { account, cookies: [...kept.values()], expired, foreign }
}

/** Reads a KKCM file (one account or all), a cookie extension's JSON, Playwright state, cookies.txt or a Cookie header. */
export function parseCookies(input: string, fallbackName: string, now = Date.now() / 1000): Parsed[] {
  const body = input.replace(/^\uFEFF/, '').trim()
  if (!body) return []
  if (body.startsWith('[') || body.startsWith('{')) {
    let root: unknown
    try { root = JSON.parse(body) } catch { return [] }
    if (Array.isArray(root)) return [sift(fallbackName, list(root), now)]
    const object = root as Raw
    if (Array.isArray(object.accounts)) {
      return (object.accounts as Raw[]).filter((a) => a && typeof a === 'object')
        .map((a, i) => sift(text(a.account ?? a.name) || `${fallbackName} ${i + 1}`, list(a.cookies), now))
    }
    return [sift(fallbackName, list(object.cookies), now)]
  }
  if (body.includes('\t')) return [sift(fallbackName, netscape(body), now)]
  const cookies = header(body)
  return cookies.length ? [sift(fallbackName, cookies, now)] : []
}

/** "kkcm-akun-1.json" becomes "Akun 1". */
export function nameFromFile(file: string): string {
  const base = file.replace(/\.[^.]*$/, '').replace(/^kkcm-/i, '').replace(/[-_]+/g, ' ').trim()
  return base ? base[0].toUpperCase() + base.slice(1) : 'Akun'
}

/** In the form Chrome's own cookie store takes. */
export function toChrome(c: Cookie) {
  const host = bare(c.domain)
  return {
    name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
    ...(c.hostOnly ? { url: `${c.secure ? 'https' : 'http'}://${host}${c.path}` } : { domain: '.' + host }),
    ...(c.sameSite ? { sameSite: c.sameSite } : {}),
    ...(c.expires ? { expires: c.expires } : {}),
  }
}

export type ChromeCookie = { name: string; value: string; domain: string; path: string; secure: boolean; httpOnly: boolean; session: boolean; expires: number; sameSite?: Cookie['sameSite'] }

export function fromChrome(cookies: ChromeCookie[]): Cookie[] {
  return cookies.filter((c) => wanted(c.domain)).map((c) => ({
    name: c.name, value: c.value, domain: c.domain, hostOnly: !c.domain.startsWith('.'), path: c.path,
    secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expires: c.session ? undefined : Math.floor(c.expires),
  }))
}

/** Where the site renewed a cookie in the other form (exact host or whole domain), only the renewed one is kept. */
export function dropStale(before: Cookie[], after: Cookie[]): Cookie[] {
  return after.filter((c) => {
    const twin = after.some((o) => o !== c && o.name === c.name && o.path === c.path && bare(o.domain) === bare(c.domain) && o.hostOnly !== c.hostOnly)
    return !twin || !before.some((b) => b.name === c.name && b.value === c.value && b.hostOnly === c.hostOnly && bare(b.domain) === bare(c.domain))
  })
}

function toJson(c: Cookie) {
  return {
    domain: c.domain, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, hostOnly: c.hostOnly,
    sameSite: c.sameSite === 'None' ? 'no_restriction' : c.sameSite?.toLowerCase() ?? 'unspecified',
    session: c.expires === undefined, storeId: '0', ...(c.expires ? { expirationDate: c.expires } : {}),
  }
}

/** The same two shapes KKCM writes, so a file goes both ways. */
export function encodeCookies(accounts: { name: string; cookies: Cookie[] }[]): string {
  if (accounts.length === 1) return JSON.stringify(accounts[0].cookies.map(toJson), null, 2)
  return JSON.stringify({
    format: 'kkcm-cookies', version: 1, accounts: accounts.map((a) => ({ account: a.name, cookies: a.cookies.map(toJson) })),
  }, null, 2)
}
