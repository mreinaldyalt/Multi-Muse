import { createServer, request, type Server } from 'node:http'
import { connect, type Socket } from 'node:net'
import { connect as secure } from 'node:tls'

export type Proxy = { kind: 'http' | 'https' | 'socks5'; host: string; port: number; user: string; pass: string }

/** Reads the ways proxies are usually written: a full address, host:port, or host:port:user:password. */
export function parseProxy(raw: string): Proxy {
  let text = raw.trim()
  const bare = /^([^:/\s@]+):(\d+):([^:]+):(.+)$/.exec(text)
  if (bare) text = `http://${encodeURIComponent(bare[3])}:${encodeURIComponent(bare[4])}@${bare[1]}:${bare[2]}`
  if (!/^[a-z0-9]+:\/\//i.test(text)) text = 'http://' + text
  const scheme = text.slice(0, text.indexOf(':')).toLowerCase().replace(/^socks5h$|^socks$/, 'socks5')
  let url: URL
  try { url = new URL('http' + text.slice(text.indexOf(':'))) } catch { throw new Error('Alamat proxy tidak terbaca') }
  if (!['http', 'https', 'socks5'].includes(scheme)) throw new Error('Proxy harus http, https, atau socks5')
  const port = Number(url.port || (/:80(\/|$)/.test(text) || scheme === 'http' ? 80 : scheme === 'https' ? 443 : 1080))
  return { kind: scheme as Proxy['kind'], host: url.hostname, port, user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) }
}
/** Without the password, for showing. */
export const proxyLabel = (p: Proxy) => `${p.kind}://${p.user ? p.user + '@' : ''}${p.host}:${p.port}`

/** Reads exactly as much as asked, or up to the blank line of an HTTP answer, and gives the rest back. */
function reader(socket: Socket) {
  let have = Buffer.alloc(0)
  const until = (size: () => number) => new Promise<Buffer>((done, fail) => {
    const end = (e?: Error) => { socket.off('data', more); socket.off('error', end); socket.off('close', closed); if (e) fail(e) }
    const closed = () => end(new Error('Proxy memutus sambungan'))
    const look = () => {
      const n = size()
      if (n <= 0 || have.length < n) return false
      const part = have.subarray(0, n)
      have = have.subarray(n)
      socket.pause()
      end()
      done(part)
      return true
    }
    const more = (d: Buffer) => { have = Buffer.concat([have, d]); look() }
    if (look()) return
    socket.on('data', more).on('error', end).on('close', closed)
    socket.resume()
  })
  return {
    take: (n: number) => until(() => n),
    head: () => until(() => { const at = have.indexOf('\r\n\r\n'); return at < 0 ? 0 : at + 4 }),
    giveBack: () => { if (have.length) socket.unshift(have) },
  }
}

/** A connection to host:port that goes through the proxy. The proxy looks the name up, not this computer. */
export async function through(p: Proxy, host: string, port: number): Promise<Socket> {
  const socket: Socket = p.kind === 'https' ? secure({ host: p.host, port: p.port, servername: p.host }) : connect(p.port, p.host)
  const timer = setTimeout(() => socket.destroy(new Error('Proxy tidak menjawab')), 20_000)
  try {
    await new Promise<void>((done, fail) => {
      socket.once(p.kind === 'https' ? 'secureConnect' : 'connect', () => { socket.off('error', fail); done() }).once('error', fail)
    })
    const read = reader(socket)
    if (p.kind === 'socks5') {
      socket.write(Buffer.from(p.user ? [5, 2, 0, 2] : [5, 1, 0]))
      const method = (await read.take(2))[1]
      if (method === 2) {
        const user = Buffer.from(p.user), pass = Buffer.from(p.pass)
        socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([pass.length]), pass]))
        if ((await read.take(2))[1] !== 0) throw new Error('Nama atau kata sandi proxy ditolak')
      } else if (method !== 0) throw new Error('Proxy meminta cara masuk yang tidak didukung')
      const name = Buffer.from(host)
      socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]))
      const answer = await read.take(4)
      if (answer[1] !== 0) throw new Error('Proxy menolak tujuan')
      await read.take(2 + (answer[3] === 1 ? 4 : answer[3] === 4 ? 16 : (await read.take(1))[0]))
    } else {
      const login = p.user ? `Proxy-Authorization: Basic ${Buffer.from(`${p.user}:${p.pass}`).toString('base64')}\r\n` : ''
      socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${login}\r\n`)
      const code = /^HTTP\/\d\.\d (\d+)/.exec((await read.head()).toString('latin1'))?.[1]
      if (code === '407') throw new Error('Nama atau kata sandi proxy ditolak')
      if (code !== '200') throw new Error(`Proxy menolak tujuan (${code ?? 'jawaban tidak dikenal'})`)
    }
    read.giveBack()
    return socket
  } catch (e) {
    socket.destroy()
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** Milliseconds for a full secure greeting with the site, and proof the proxy works. */
export async function timeProxy(p: Proxy, host: string): Promise<number> {
  const from = Date.now()
  const socket = await through(p, host, 443)
  return new Promise((done, fail) => {
    const tls = secure({ socket, servername: host })
    tls.setTimeout(15_000, () => tls.destroy(new Error('Situs tidak menjawab lewat proxy ini')))
    tls.once('secureConnect', () => { done(Date.now() - from); tls.destroy() }).once('error', fail)
  })
}

/**
 * A small proxy on this computer for each account that has one. Chrome cannot sign in to a proxy by itself,
 * so it talks to this one, which does. If it is not running the account has no network, never the bare one.
 */
export class Relays {
  private open = new Map<string, { server: Server; port: number; proxy: Proxy }>()

  port(id: string) { return this.open.get(id)?.port }

  async start(id: string, proxy: Proxy, wanted = 0): Promise<number> {
    this.stop(id)
    const entry = { server: createServer(), port: 0, proxy }
    entry.server.on('connect', (req, client, head) => {
      const at = (req.url ?? '').lastIndexOf(':')
      client.on('error', () => client.destroy())
      through(proxy, req.url!.slice(0, at).replace(/^\[|\]$/g, ''), Number(req.url!.slice(at + 1))).then((up) => {
        client.write('HTTP/1.1 200 OK\r\n\r\n')
        if (head.length) up.write(head)
        up.on('error', () => client.destroy()).on('close', () => client.destroy())
        client.on('close', () => up.destroy())
        up.pipe(client as Socket).pipe(up)
      }, () => client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'))
    })
    entry.server.on('request', (req, res) => {
      let to: URL
      try { to = new URL(req.url ?? '') } catch { res.writeHead(400).end(); return }
      const failed = () => { if (!res.headersSent) res.writeHead(502); res.end() }
      through(proxy, to.hostname, Number(to.port || 80)).then((socket) => {
        socket.resume() // handed over paused, and the site only speaks when spoken to
        const up = request({ createConnection: () => socket, method: req.method, path: to.pathname + to.search, headers: { ...req.headers, connection: 'close' } }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res) })
        up.on('error', failed)
        req.pipe(up)
      }, failed)
    })
    const listen = (port: number) => new Promise<number>((done, fail) => {
      entry.server.once('error', fail).listen(port, '127.0.0.1', () => { entry.server.off('error', fail); done((entry.server.address() as { port: number }).port) })
    })
    entry.port = await listen(wanted).catch(() => listen(0))
    this.open.set(id, entry)
    return entry.port
  }

  stop(id: string) {
    const entry = this.open.get(id)
    entry?.server.close()
    entry?.server.closeAllConnections()
    this.open.delete(id)
  }
}
