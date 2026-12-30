import type { Chrome } from './chrome.ts'

type Kept = { headers: { name: string; value: string }[]; body: string }
const ROOM = 60 * 1048576
const KINDS = ['Script', 'Stylesheet', 'Font']

/** Files a site says never change under their address. */
export function lasting(headers: { name: string; value: string }[]): boolean {
  const of = (name: string) => headers.filter((h) => h.name.toLowerCase() === name).map((h) => h.value.toLowerCase()).join(',')
  const control = of('cache-control')
  return !of('set-cookie') && !/no-store|no-cache|private/.test(control) && !/cookie|authorization|\*/.test(of('vary')) && (/immutable/.test(control) || Number(/max-age=(\d+)/.exec(control)?.[1] ?? 0) >= 86_400)
}

/**
 * The code Muse is made of, about 3 MB, fetched once for all accounts. Each account has a space of its own that starts out
 * empty, so Chrome would fetch it anew every time one is opened or looked at, and that alone can fill a slow line.
 */
export class Shared {
  private kept = new Map<string, Kept>()
  private size = 0
  saved = 0

  async serve(chrome: Chrome, tab: string) {
    await chrome.page(tab, 'Fetch.enable', { patterns: KINDS.map((resourceType) => ({ urlPattern: 'https://*', resourceType, requestStage: 'Request' })).concat(process.env.MM_DATA ? KINDS.map((resourceType) => ({ urlPattern: 'http://*', resourceType, requestStage: 'Request' })) : []) })
  }

  /** Every request that is held up here has to be let go again, whatever happens. */
  async paused(chrome: Chrome, tab: string, p: any) {
    const { requestId, request: { url, method } } = p, go = (params: object = {}) => chrome.page(tab, 'Fetch.continueRequest', { requestId, ...params })
    try {
      const status = p.responseStatusCode as number | undefined
      if (status === undefined && !p.responseErrorReason) {
        const known = method === 'GET' ? this.kept.get(url) : undefined
        if (!known) return void await go(method === 'GET' ? { interceptResponse: true } : {})
        // The ones used last stay longest.
        this.kept.delete(url)
        this.kept.set(url, known)
        this.saved += known.body.length
        return void await chrome.page(tab, 'Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: known.headers, body: known.body })
      }
      if (status === 200 && lasting(p.responseHeaders ?? [])) {
        const { body, base64Encoded } = await chrome.page(tab, 'Fetch.getResponseBody', { requestId })
        this.keep(url, { headers: p.responseHeaders.filter((h: { name: string }) => !/^(content-encoding|content-length|transfer-encoding)$/i.test(h.name)), body: base64Encoded ? body : Buffer.from(body).toString('base64') })
      }
      await go()
    } catch { await go().catch(() => {}) }
  }

  private keep(url: string, file: Kept) {
    if (this.kept.has(url) || file.body.length > ROOM / 4) return
    this.kept.set(url, file)
    this.size += file.body.length
    for (const [old, { body }] of this.kept) { if (this.size <= ROOM) break; this.kept.delete(old); this.size -= body.length }
  }
}
