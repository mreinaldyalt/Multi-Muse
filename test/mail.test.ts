import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { VERSION } from '../server/cloud.ts'
import { orderList, shortName } from '../server/assistant.ts'
import { Downloads, folderIn, keep } from '../server/downloads.ts'
import { codeOf, Fault } from '../server/fault.ts'
import { Files } from '../server/files.ts'
import { sameName } from '../server/hands.ts'
import { Line } from '../server/line.ts'
import { alike, Mail, STILL_MS } from '../server/mail.ts'
import type { Store } from '../server/store.ts'

const shelf = () => { const kept = new Map<string, string>(); return { locked: (f: string) => (kept.has(f) ? JSON.parse(kept.get(f)!) : null), lock: (f: string, v: unknown) => { kept.set(f, JSON.stringify(v)) } } as unknown as Store }
const LONG = 'tolong buatkan ringkasan laporan penjualan bulan ini lengkap dengan grafik dan tabelnya ya'
const want = (more = {}) => ({ by: 'bos', room: 'r1', key: '', account: 'x', text: LONG, ...more })

test('the same message twice is noticed, and one that only looks a bit like it is not', () => {
  assert.equal(alike('lanjut', 'Lanjut '), 1)
  assert.equal(alike('lanjutkan nomor 1', 'lanjutkan nomor 2'), 0)
  assert.ok(alike(LONG, LONG + ' segera') > 0.85)
  assert.ok(alike(LONG, 'tolong hapus semua laporan penjualan tahun lalu yang sudah tidak dipakai lagi di sana') < 0.5)
  const m = new Mail(shelf()), l = m.add(want())
  assert.deepEqual([m.same(want())?.letter.id, m.same(want())?.why], [l.id, 'twice'])
  assert.equal(m.same(want({ account: 'y' })), null)
  assert.equal(m.same(want({ key: 'baru' })), null)
  m.set(l.id, 'sent'); m.answered(l.id, 10, [])
  assert.equal(m.same(want()), null, 'answered: it may be asked again')
  const k = m.add(want({ key: 'k' }))
  m.set(k.id, 'sent'); m.answered(k.id, 5, [])
  assert.equal(m.same(want({ key: 'k' }))?.why, 'key', 'a key holds for good')
  m.set(m.add(want({ key: 'f' })).id, 'failed')
  assert.equal(m.same(want({ key: 'f' })), null, 'what never arrived may be sent again')
})

test('two rooms: one goes, the other waits its turn and then goes by itself', async () => {
  const m = new Mail(shelf()), a = m.add(want())
  assert.equal(m.holder('x', 'bos', 'r1'), undefined)
  assert.equal(m.holder('x', 'bos', 'r2')?.id, a.id)
  const b = m.add(want({ room: 'r2' }), 'queued'), c = m.add(want({ room: 'r3' }), 'queued')
  let went = ''
  void m.turn(b.id).then((yes) => { went += yes ? 'b' : '-' }); void m.turn(c.id).then((yes) => { went += yes ? 'c' : '-' })
  const calm = () => new Promise((r) => setTimeout(r, 5))
  m.set(a.id, 'sent'); await calm(); assert.equal(went, '')
  m.answered(a.id, 3, []); await calm(); assert.equal(went, 'b')
  m.set(b.id, 'sent'); m.set(c.id, 'cancelled'); await calm(); assert.equal(went, 'b-')
})

test('silence is told as such, work puts it off, and an answer ends everything', () => {
  const m = new Mail(shelf()), t = Date.now(), l = m.add(want(), 'sending', t)
  m.set(l.id, 'sent', '', t)
  m.alive(l.id, 'membuka situs', t + STILL_MS - 1)
  m.tick(t + STILL_MS + 1); assert.equal(m.get(l.id)?.state, 'working')
  m.tick(t + 3 * STILL_MS); assert.equal(m.get(l.id)?.state, 'stalled')
  assert.equal(m.holder('x', 'bos', 'r2', t + 3 * STILL_MS), undefined, 'a stuck one holds nobody up')
  m.answered(l.id, 30_000, ['a.md']); m.answered(l.id, 5, ['a.md'])
  assert.deepEqual([m.get(l.id)?.state, m.get(l.id)?.got], ['replied', { chars: 30_005, files: ['a.md'] }])
  m.set(l.id, 'failed'); assert.equal(m.get(l.id)?.state, 'replied')
  assert.deepEqual(m.view()[0].log.map(([s]) => s), ['sending', 'sent', 'working', 'stalled', 'replied'])
  assert.ok(!('text' in m.view()[0]))
})

test('after a restart nothing is sent by itself, and what was on its way is told', () => {
  const store = shelf(), m = new Mail(store), q = m.add(want(), 'queued'), s = m.add(want({ account: 'y' })), w = m.add(want({ account: 'z' }))
  m.set(w.id, 'sent')
  const again = new Mail(store); again.start()
  assert.deepEqual([q, s, w].map((l) => again.get(l.id)?.state), ['failed', 'unsure', 'sent'])
  const news = again.news()
  assert.equal(news.length, 2); assert.equal(again.news().length, 0)
  again.back(news); assert.equal(again.news().length, 2)
  again.forget('z'); assert.equal(again.get(w.id), undefined)
})

test('the program and the inbox it puts up agree on what an inbox can do', () => {
  assert.equal(Number(/^const VERSION = (\d+)$/m.exec(readFileSync('server/cloud/worker.js', 'utf8').replace(/\r/g, ''))?.[1]), VERSION)
})

test('a renewed inbox is gone to at once, and its version is not remembered from before', async () => {
  let version = 1, push = 'lama'
  const lines: string[] = [], site = createServer((_, res) => { res.statusCode = 426; res.end(JSON.stringify({ v: version })) })
  site.on('upgrade', (req, socket) => {
    lines.push(req.headers.authorization ?? '')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n')
    socket.on('error', () => {})
  })
  const url = await new Promise<string>((done) => site.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(site.address() as { port: number }).port}`)))
  let on = true
  const line = new Line(() => (on ? { url, push } : null)), until = async (what: string, yes: () => boolean) => { for (let i = 0; !yes(); i++) { assert.ok(i < 80, what); await new Promise((r) => setTimeout(r, 100)) } }
  line.start()
  await until('tersambung', () => line.up); assert.equal(line.version, 1)
  version = 2; push = 'baru'
  await until('pindah ke yang baru', () => line.up && line.version === 2 && lines.at(-1) === 'Bearer baru')
  on = false
  await until('putus', () => !line.up)
  site.close(); site.closeAllConnections()
})

test('errors have names that do not change, and addresses are no part of a name', () => {
  assert.equal(codeOf(new Fault('X', 'y')), 'X')
  assert.equal(codeOf(new Error('Satu perlu login dulu')), 'ACCOUNT_NOT_LOGGED_IN')
  assert.equal(codeOf('entah')  , 'FAILED')
  assert.equal(shortName('Toko Dua toko.dua+1@contoh.test'), 'Toko Dua')
  assert.equal(shortName('Toko Dua <toko@contoh.test>'), 'Toko Dua')
  assert.equal(shortName('Toko 3'), 'Toko 3')
  assert.ok(sameName('Keranjang (2)', 'Keranjang (3)') && sameName('Kirim pesan', 'Kirim') && !sameName('Simpan', 'Hapus akun'))
})

test('downloads: the moved folder is found, each one is told once, and nothing is written over', async () => {
  assert.equal(folderIn('\r\nHKEY\\x\r\n    {374D}    REG_EXPAND_SZ    %USERPROFILE%\\Unduhan Saya\r\n', { USERPROFILE: 'C:\\Users\\a b' }), 'C:\\Users\\a b\\Unduhan Saya')
  assert.equal(folderIn('ERROR'), '')
  const d = new Downloads(), told: string[] = []
  d.onDone = (n, p, t) => told.push([n, p, t].join()); d.onFailed = (n) => told.push('gagal ' + n)
  const run = (guid: string, state: 'completed' | 'canceled', tab = 't') => { d.hear('Browser.downloadWillBegin', { guid, suggestedFilename: 'a.txt', frameId: tab }); d.hear('Browser.downloadProgress', { guid, state: 'inProgress' }); d.hear('Browser.downloadProgress', { guid, state, filePath: 'C:\\x\\a (1).txt' }); d.hear('Browser.downloadProgress', { guid, state }) }
  run('1', 'completed'); run('2', 'canceled')
  const own = d.next('sendiri'); run('3', 'completed', 'sendiri')
  assert.equal(await own.file, 'C:\\x\\a (1).txt')
  assert.deepEqual(told, ['a (1).txt,C:\\x\\a (1).txt,t', 'gagal a.txt'])
  const dir = mkdtempSync(join(tmpdir(), 'mm-unduh-'))
  assert.deepEqual([keep('a.txt', Buffer.from('1'), dir), keep('a.txt', Buffer.from('2'), dir), keep('../b?.txt', Buffer.from('3'), dir)].map((p) => p.slice(dir.length + 1)), ['a.txt', 'a (1).txt', '.._b_.txt'])
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), '1')
  rmSync(dir, { recursive: true })
})

test('a received file is whole, stands beside the user\'s own, and is read in parts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mm-berkas-')), kept = new Map<string, unknown>()
  const f = new Files({ dir, read: (n: string) => kept.get(n) ?? null, write: (n: string, v: unknown) => { kept.set(n, v) } } as unknown as Store)
  const text = '\u{1F600}abc'.repeat(8000), data = Buffer.from(text), sha = createHash('sha256').update(data).digest('hex')
  f.add({ name: 'laporan.md', data: Buffer.from('punya pengguna').toString('base64') })
  const got = f.receive('laporan.md', data, 'Satu', sha), other = f.receive('laporan.md', data, 'Dua', sha), newer = f.receive('laporan.md', Buffer.from('baru'), 'Satu', 'x')
  assert.deepEqual([got.name, other.name, newer.name, f.list.length], ['laporan (Satu).md', 'laporan (Dua).md', 'laporan (Satu).md', 3])
  let all = ''
  for (let at: number | null = 0; at !== null;) { const part = f.words(other, at, 15_000); all += part.text; at = part.next }
  assert.equal(createHash('sha256').update(all).digest('hex'), sha)
  for (let i = 0; i < 45; i++) f.receive(`x${i}.md`, Buffer.from('x'), 'Satu', 'x')
  assert.equal(f.list.filter((x) => x.from).length, 40)
  assert.equal(f.list.filter((x) => !x.from).length, 1, 'the user\'s own stays')
  rmSync(dir, { recursive: true, force: true })
})

test('a message keeps all its lines, and only what is an order is taken for one', () => {
  const list = (t: string) => orderList(t, (w) => ['a', 'b', 'a, b'].includes(w.toLowerCase())).map((o) => [o.verb, o.who, o.text])
  assert.deepEqual(list('chat A | satu\nchat B | dua\nstatus A'), [['chat', 'A', 'satu'], ['chat', 'B', 'dua'], ['status', 'A', '']])
  assert.deepEqual(list('chat A | Tugas:\n1. **satu**\n\nhapus B\n- dua'), [['chat', 'A', 'Tugas:\n1. **satu**\n\nhapus B\n- dua']])
  assert.deepEqual(list('chat A | Tugas:\nhapus file lama\nterima kasih'), [['chat', 'A', 'Tugas:\nhapus file lama\nterima kasih']])
  assert.deepEqual(list('chat A | Tugas:\n- satu\nchat B | dua\n\nMM> daftar'), [['chat', 'A', 'Tugas:\n- satu'], ['chat', 'B', 'dua'], ['daftar', '', '']])
  assert.deepEqual(list('chat A |\nisi di bawah'), [['chat', 'A', 'isi di bawah']])
  assert.equal(list('chat A | Judul:\\n1. satu\\n\\n- dua')[0][2], 'Judul:\n1. satu\n\n- dua')
  assert.equal(list('chat A | buka C:\\new\\nama')[0][2], 'buka C:\\new\\nama')
  assert.deepEqual(list('buka contoh.com\nklik 3\nketik 4 | halo'), [['browser', 'contoh.com', ''], ['klik', '3', ''], ['ketik', '4', 'halo']])
  assert.equal(list('1. apa ini')[0][0], 'unknown')
})

test('when nobody could look, silence is not told as the account being stuck', () => {
  const m = new Mail(shelf()), t = Date.now(), l = m.add(want(), 'sending', t)
  m.set(l.id, 'sent', '', t)
  m.tick(t + 4 * 60_000); assert.match(m.get(l.id)!.doing!, /^Belum dilihat lagi sejak .*bisa saja sudah selesai/)
  m.looked('x', t + 5 * 60_000); m.alive(l.id, 'menulis', t + 5 * 60_000); assert.equal(m.get(l.id)?.doing, 'menulis')
  m.tick(t + 5 * 60_000 + STILL_MS + 1); assert.equal(m.get(l.id)?.state, 'stalled'); assert.match(m.get(l.id)!.why!, /belum tentu belum selesai/)
  const k = m.add(want({ account: 'y' }), 'sending', t); m.set(k.id, 'sent', '', t); m.looked('y', t + STILL_MS)
  m.tick(t + STILL_MS + 1); assert.match(m.get(k.id)!.why!, /Tidak ada tanda bekerja/)
})
