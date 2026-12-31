// The inbox's Worker in Cloudflare's own local runtime: `node test/inbox.mjs FOLDER`, where Wrangler is installed in FOLDER.
import { execSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'mm-kotak-')), U = 'http://127.0.0.1:8799'
cpSync('server/cloud', dir, { recursive: true })
writeFileSync(join(dir, '.dev.vars'), 'PUSH_KEY=isi\n')
const dev = spawn(process.execPath, [join(process.argv[2], 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--cwd', dir, '--port', '8799', '--ip', '127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
let log = ''
for (const s of [dev.stdout, dev.stderr]) s.on('data', (d) => (log += d))
const call = (path, key, body) => fetch(U + path, { method: 'POST', headers: { authorization: 'Bearer ' + key }, body: JSON.stringify(body) })
const tool = async (key, name, args) => (await (await call('/mcp', key, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result.content[0].text
const ok = (what, yes) => { console.log(yes ? 'ok ' : 'GAGAL', what); if (!yes) process.exitCode = 1 }
const readers = (...ids) => ({ readers: ids.map((id) => ({ id, hash: createHash('sha256').update('kunci-' + id).digest('hex') })) })
const put = async (id, text, to, mine = to) => (await (await call('/in', 'isi', { id, account: 'Satu', asked: 'soal kopi', text, at: Date.now(), to, mine })).json()).fresh
const { Line } = await import('../server/line.ts')
try {
  let up = false
  for (let i = 0; i < 60 && !up; i++) { await new Promise((r) => setTimeout(r, 500)); up = await fetch(U).then((r) => r.status === 404, () => false) }
  if (!up) throw new Error(log.slice(-1500))
  ok('pembaca belum dikenal ditolak', (await call('/mcp', 'kunci-a', {})).status === 401)
  ok('daftar pembaca', (await call('/readers', 'isi', readers('a', 'b'))).status === 200)
  ok('kunci pembaca tidak bisa mengisi atau menambah pembaca', (await call('/in', 'kunci-a', {})).status === 401 && (await call('/readers', 'kunci-a', readers('x'))).status === 401)
  ok('kunci pengisi tidak bisa membaca', (await call('/mcp', 'isi', {})).status === 401)
  ok('alat', (await (await call('/mcp', 'kunci-a', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).json()).result.tools.length === 7)
  ok('masuk sekali', await put('1', 'untuk a', ['a']) === true && await put('1', 'untuk a', ['a']) === false)
  ok('bukan untuk b', (await tool('kunci-b', 'balasan_baru')).startsWith('Tidak') && (await tool('kunci-b', 'cari_pesan', { akun: 'Satu' })).startsWith('Tidak'))
  ok('a membaca sekali', (await tool('kunci-a', 'balasan_baru')).includes('untuk a') && (await tool('kunci-a', 'balasan_baru')).startsWith('Tidak'))
  ok('yang terakhir masih ada', (await tool('kunci-a', 'cari_pesan', { akun: 'satu' })).includes('untuk a'))
  await put('2', 'untuk dua', ['a', 'b'])
  ok('dua pembaca, masing-masing sekali', (await tool('kunci-a', 'balasan_baru')).includes('untuk dua') && (await tool('kunci-b', 'balasan_baru')).includes('untuk dua'))
  const from = Date.now(), waiting = tool('kunci-a', 'tunggu_balasan')
  setTimeout(() => put('3', 'baru', ['a']), 2000)
  ok('yang menunggu langsung dibangunkan', (await waiting).includes('baru') && Date.now() - from < 5000)
  await put('4', 'jadwal rapat jam tiga', ['a'], [])
  ok('yang tidak ditanyakan asisten tidak membangunkannya', (await tool('kunci-a', 'balasan_baru')).startsWith('Tidak'))
  const [hit] = JSON.parse(await tool('kunci-a', 'cari_pesan', { cari: 'RAPAT' }))
  ok('tetapi bisa dicari dan dibaca', hit.cuplikan.includes('jam tiga') && (await tool('kunci-a', 'baca_pesan', { id: hit.id })).includes('jadwal rapat') && (await tool('kunci-b', 'baca_pesan', { id: hit.id })).startsWith('Tidak'))
  const at = Date.now(), topic = tool('kunci-a', 'tunggu_balasan', { akun: 'satu', cari: 'harga' })
  setTimeout(() => put('5', 'cuaca cerah', ['a'], []), 800)
  setTimeout(() => put('6', 'harga naik', ['a'], []), 2500)
  const heard = await topic
  ok('pemantau topik hanya bangun untuk yang cocok', heard.includes('harga naik') && !heard.includes('cuaca') && Date.now() - at >= 2400)
  // The way back: what an assistant asks for is done here, and only for one that may.
  ok('komputer belum tersambung', (await tool('kunci-a', 'browser', { langkah: 'klik 1' })).includes('tidak menyala'))
  ok('jalur baliknya terkunci', (await fetch(U + '/hands', { headers: { authorization: 'Bearer kunci-a' } })).status === 401)
  const done = [], line = new Line(() => ({ url: U, push: 'isi' }))
  line.onAsk = async (who, steps) => { done.push([who, steps]); if (steps === 'rusak') throw new Error('sengaja'); return { text: 'hasil ' + steps, image: steps === 'gambar' ? { name: 'x', type: 'image/jpeg', data: 'A'.repeat(400_000) } : null } }
  line.start()
  for (let i = 0; i < 50 && !line.up; i++) await new Promise((r) => setTimeout(r, 100))
  const t0 = Date.now(), said = await tool('kunci-a', 'browser', { langkah: 'klik 1' })
  ok(`dikerjakan di komputer dan langsung dijawab (${Date.now() - t0} ms)`, said === 'hasil klik 1' && done[0].join() === 'a,klik 1')
  const seen = (await (await call('/mcp', 'kunci-b', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'browser', arguments: { langkah: 'gambar' } } })).json()).result.content
  ok('gambar ikut', seen[1].type === 'image' && seen[1].data.length === 400_000 && done[1][0] === 'b')
  ok('kegagalan dikabarkan', (await tool('kunci-a', 'browser', { langkah: 'rusak' })) === 'Gagal [FAILED]: sengaja')
  ok('dua asisten bersamaan tidak tertukar', (await Promise.all(['a', 'b'].map((k) => tool('kunci-' + k, 'browser', { langkah: 'dari ' + k })))).join() === 'hasil dari a,hasil dari b')
  // Version 2: long answers, rooms, messages by name, and accounts that come and go.
  ok('memberi tahu versinya', (await (await fetch(U + '/hands', { headers: { authorization: 'Bearer isi' } })).json()).v === 2 && line.version === 2)
  const long = Array.from({ length: 1500 }, (_, i) => `baris ${i} "kutip" \\ \u{1F600}`).join('\n').padEnd(31_000, 'x'), sha = (t) => createHash('sha256').update(t).digest('hex')
  const send = (id, text, ref, more = {}) => call('/in', 'isi', { id, account: 'Dua', asked: 'tugas', text, at: Date.now(), to: ['a'], mine: ['a'], refs: { a: ref }, files: [], ...more })
  const tell = (...list) => call('/status', 'isi', { list: list.map((l) => ({ by: 'a', account: 'Dua', title: 'tugas', at: Date.now(), changed: Date.now(), log: [[l.state, Date.now()]], ...l })) })
  await tell({ id: 'msg_1', room: 'r1', state: 'sent' }, { id: 'msg_2', room: 'r2', state: 'working', doing: 'menulis' })
  await send('acc:1', long, 'msg_1', { files: ['laporan.md'] })
  let [m] = JSON.parse(await tool('kunci-a', 'balasan_baru', { ruang: 'r1' })), whole = m.isi, parts = 1
  ok('potongan disebut, total dan berkasnya ada', m.terpotong && m.total === long.length && m.berikutnya > 0 && m.id_pesan === 'msg_1' && m.berkas[0] === 'laporan.md' && m.jenis === 'reply')
  while (m.terpotong) { [m] = JSON.parse(await tool('kunci-a', 'baca_pesan', { id: m.id, mulai: m.berikutnya })); whole += m.isi; parts++ }
  ok(`jawaban ${long.length} huruf utuh dalam ${parts} bagian`, sha(whole) === sha(long))
  const none = await tool('kunci-a', 'balasan_baru', { ruang: 'r2' })
  ok('ruang lain tidak kebagian, tetapi tahu apa yang ditunggu', none.startsWith('Tidak') && none.includes('msg_2') && none.includes('menulis') && !none.includes('msg_1'))
  const cursor = async () => JSON.parse(await tool('kunci-a', 'balasan_baru', { id_pesan: 'msg_1', setelah: 0 })).length
  ok('dengan id atau setelah bisa dibaca berulang', await cursor() === 1 && await cursor() === 1)
  const other = tool('kunci-a', 'balasan_baru', { ruang: 'r9' }); ok('balasan ruang lain tidak bocor ke ruang baru', !(await other).includes('msg_1"'))
  await send('acc:7', 'untuk skrip lama', 'msg_1')
  ok('tanpa ruang tetap dapat, seperti skrip lama', (await tool('kunci-a', 'balasan_baru')).includes('untuk skrip lama'))
  await send('acc:9', 'belum diketahui ruangnya', 'msg_8')
  ok('sebelum ruangnya diketahui, tidak diberikan ke ruang lain', !(await tool('kunci-a', 'balasan_baru', { ruang: 'r2' })).includes('belum diketahui'))
  await tell({ id: 'msg_1', room: 'r1', state: 'working' })
  ok('kabar yang terlambat tidak membatalkan balasan', (await tool('kunci-a', 'status_pesan', { id_pesan: 'msg_1' })).includes('replied'))
  const early = tool('kunci-a', 'tunggu_balasan', { ruang: 'r3' }), t3 = Date.now()
  setTimeout(() => send('acc:2', 'mendahului', 'msg_3'), 500)
  setTimeout(() => tell({ id: 'msg_3', room: 'r3', state: 'replied' }), 1500)
  ok('balasan yang mendahului statusnya tidak tertahan', (await early).includes('mendahului') && Date.now() - t3 < 6000)
  const stuck = tool('kunci-a', 'tunggu_balasan', { id_pesan: 'msg_2' }), t4 = Date.now()
  setTimeout(() => tell({ id: 'msg_2', room: 'r2', state: 'stalled', why: 'diam' }), 800)
  ok('yang macet mengakhiri penantian', (await stuck).includes('stalled') && Date.now() - t4 < 6000)
  ok('garis waktu dan ongkos', ((s) => s.status === 'replied' && s.garis_waktu.length === 2 && s.panggilan > 0 && s.huruf_dibaca > 30_000)(JSON.parse(await tool('kunci-a', 'status_pesan', { id_pesan: 'msg_1' }))[0]) && (await tool('kunci-b', 'status_pesan', { id_pesan: 'msg_1' })).startsWith('Tidak'))
  line.onAsk = async (who, steps, more) => ({ text: JSON.stringify(more) })
  ok('ruang dan kunci sampai ke komputer', (await tool('kunci-a', 'akun', { perintah: 'daftar', ruang: 'r1', kunci: 'k1' })) === '{"room":"r1","key":"k1"}')
  const of = (word) => tool('kunci-a', 'cari_pesan', { akun: 'Dua', cari: word })
  await call('/drop', 'isi', { reader: 'a', account: 'acc' })
  ok('akun yang dicabut langsung tidak terbaca, yang lain tetap', (await of('')).startsWith('Tidak') && (await tool('kunci-a', 'cari_pesan', { akun: 'Satu' })).includes('kopi') === false && (await tool('kunci-a', 'cari_pesan', { cari: 'harga' })).includes('naik'))
  await send('acc:3', 'kembali lagi', 'msg_1')
  ok('dipasang lagi: yang baru masuk, yang lama tidak', (await of('')).includes('kembali lagi') && !(await of('')).includes('mendahului'))
  await call('/readers', 'isi', readers('a'))
  ok('pembaca yang dicabut ditolak', (await call('/mcp', 'kunci-b', {})).status === 401)
} catch (e) { console.log(e.message); process.exitCode = 1 }
try { execSync(`taskkill /pid ${dev.pid} /t /f`, { stdio: 'ignore' }) } catch {}
await new Promise((r) => setTimeout(r, 500))
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
process.exit()
