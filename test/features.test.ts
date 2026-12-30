import assert from 'node:assert/strict'
import { createServer as http } from 'node:http'
import { connect, createServer, type Server, type Socket } from 'node:net'
import { test } from 'node:test'
import { lock, unlock } from '../server/backup.ts'
import { isSpent, nextAccount, splitPrompts } from '../server/batch.ts'
import { handoffText } from '../server/chat.ts'
import { dropStale } from '../server/cookies.ts'
import { mentioned } from '../server/group.ts'
import { parseSkill, toSkill } from '../server/library.ts'
import { parseProxy, proxyLabel, Relays, through } from '../server/proxy.ts'
import { Vault } from '../server/vault.ts'

test('reads proxies in the usual spellings and never shows the password', () => {
  assert.deepEqual(parseProxy('1.2.3.4:8080:me:p@ss:x'), { kind: 'http', host: '1.2.3.4', port: 8080, user: 'me', pass: 'p@ss:x' })
  assert.deepEqual(parseProxy('socks5://me:s%40@host.example:1080'), { kind: 'socks5', host: 'host.example', port: 1080, user: 'me', pass: 's@' })
  assert.equal(parseProxy('host.example:3128').port, 3128)
  assert.equal(parseProxy('socks5h://h').port, 1080)
  assert.equal(proxyLabel(parseProxy('http://me:secret@h:81')), 'http://me@h:81')
  assert.throws(() => parseProxy('ftp://h:1'))
  assert.throws(() => parseProxy(''))
})

const listen = (s: Server) => new Promise<number>((done) => s.listen(0, '127.0.0.1', () => done((s.address() as { port: number }).port)))

test('goes through a socks5 proxy that asks for a password, sent in one burst or byte by byte', async () => {
  const site = http((_, res) => res.end('sampai')), sitePort = await listen(site)
  const names: string[] = []
  const socks = createServer((c: Socket) => {
    let have = Buffer.alloc(0), step = 0
    const drip = async (b: number[]) => { for (const x of b) { c.write(Buffer.from([x])); await new Promise((r) => setTimeout(r, 2)) } }
    const more = (d: Buffer) => {
      have = Buffer.concat([have, d])
      if (step === 0 && have.length >= 4) { step = 1; have = have.subarray(4); c.write(Buffer.from([5, 2])) }
      if (step === 1 && have.length >= 8) { step = 2; const ok = have.toString('latin1', 2, 4) + have.toString('latin1', 5, 8) === 'mepas'; have = have.subarray(8); c.write(Buffer.from([1, ok ? 0 : 1])) }
      if (step === 2 && have.length > 5 && have.length >= 7 + have[4]) {
        names.push(have.toString('latin1', 5, 5 + have[4]))
        step = 3
        c.off('data', more)
        void drip([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]).then(() => { const up = connect(sitePort, '127.0.0.1'); c.pipe(up).pipe(c); up.on('error', () => c.destroy()); c.on('error', () => up.destroy()) })
      }
    }
    c.on('data', more).on('error', () => {})
  })
  const port = await listen(socks), relays = new Relays()
  await assert.rejects(through(parseProxy(`socks5://me:bad@127.0.0.1:${port}`), 'muse.test', 80), /ditolak/)
  const local = await relays.start('a', parseProxy(`socks5://me:pas@127.0.0.1:${port}`))
  const answer = await new Promise<string>((done) => {
    const s = connect(local, '127.0.0.1', () => s.write('GET http://muse.test/ HTTP/1.1\r\nHost: muse.test\r\n\r\n'))
    let text = ''
    s.on('data', (d) => { text += d; if (text.includes('sampai')) { s.destroy(); done(text) } })
  })
  assert.match(answer, /200 OK/)
  assert.deepEqual(names, ['muse.test'], 'the proxy looks the name up')
  relays.stop('a'); socks.close(); site.close(); site.closeAllConnections()
})

test('splits prompts and hands them to the account with most room', () => {
  assert.deepEqual(splitPrompts('a\n\nb\r\nc', 'lines', 0), ['a', 'b', 'c'])
  assert.deepEqual(splitPrompts('a\nb\n\nc', 'paragraphs', 0), ['a\nb', 'c'])
  assert.equal(splitPrompts('x', 'repeat', 900).length, 200)
  const usage = (weekly?: number) => ({ at: 0, weekly })
  const all = [{ id: 'penuh', usage: usage(99) }, { id: 'baru' }, { id: 'longgar', usage: usage(10) }, { id: 'agak', usage: usage(13) }]
  assert.equal(nextAccount(all, 'quota', new Map()), 'longgar')
  assert.equal(nextAccount(all, 'quota', new Map([['longgar', { times: 2, at: 5 }]])), 'agak')
  assert.equal(nextAccount(all, 'turns', new Map([['baru', { times: 1, at: 9 }], ['longgar', { times: 1, at: 8 }], ['agak', { times: 1, at: 7 }]])), 'agak')
  assert.equal(nextAccount([all[0]], 'quota', new Map()), null)
  assert.ok(isSpent("You've reached your weekly limit. It resets on Friday."))
  assert.ok(!isSpent('Batas negara Indonesia ada di sini.'))
})

test('a named member answers alone, and longer names are not mistaken', () => {
  const team = [{ id: '1', name: 'Akun 1' }, { id: '12', name: 'Akun 12' }, { id: 'o', name: 'Owo' }]
  assert.deepEqual(mentioned('@akun 12 cek ini', team), ['12'])
  assert.deepEqual(mentioned('@Owo dan @Akun 1', team), ['1', 'o'])
  assert.deepEqual(mentioned('kirim ke a@owo.id', []), [])
})

test('skills survive export and import; plain text is accepted', () => {
  const p = { name: 'Ulas: kode', description: 'Kata "penting"', text: '# Judul\n\nIsi' }
  const back = parseSkill(toSkill({ ...p, description: 'Saat perlu' }), 'x')
  assert.deepEqual(back, { ...p, description: 'Saat perlu' })
  assert.deepEqual(parseSkill('Halo', 'berkas'), { name: 'berkas', description: '', text: 'Halo' })
})

test('a backup opens only with its password', () => {
  const file = lock({ a: 'rahasia' }, 'panjang-sekali')
  assert.ok(!file.includes('rahasia'))
  assert.deepEqual(unlock(file, 'panjang-sekali'), { a: 'rahasia' })
  assert.throws(() => unlock(file, 'salah-sekali'), /salah/)
  assert.throws(() => unlock('{}', 'panjang-sekali'), /bukan berkas/)
  assert.throws(() => lock({}, 'pendek'))
})

test('logins kept outside Chrome are sealed', () => {
  const v = new Vault(Buffer.alloc(32, 7)), box = v.seal([{ value: 'rahasia' }])
  assert.ok(!JSON.stringify(box).includes('rahasia'))
  assert.deepEqual(v.unseal(box), [{ value: 'rahasia' }])
  assert.throws(() => new Vault(Buffer.alloc(32, 8)).unseal(box))
})

test('a renewed cookie replaces its stale twin', () => {
  const c = (value: string, hostOnly: boolean) => ({ name: 's', value, domain: hostOnly ? 'muse.ai' : '.muse.ai', path: '/', secure: true, httpOnly: true, hostOnly })
  assert.deepEqual(dropStale([c('lama', false)], [c('lama', false), c('baru', true)]).map((x) => x.value), ['baru'])
  assert.equal(dropStale([c('lama', false)], [c('lama', false)]).length, 1)
})

test('a handoff keeps the newest part and fits', () => {
  const messages = Array.from({ length: 50 }, (_, i) => ({ role: 'user' as const, text: `pesan ${i} ` + 'x'.repeat(1000) }))
  const text = handoffText({ name: 'A' } as any, { title: '', messages }, 'lanjut')
  assert.ok(text.length < 16_000 && text.includes('pesan 49 ') && !text.includes('pesan 1 '))
})

test('asisten: perintah dibaca sekali, yang lama tidak diulang', async () => {
  const { commands, Orders } = await import('../server/assistant.ts')
  assert.deepEqual(commands('Oke.\nMM> chat akun1 | Halo | apa kabar?\nMM> buka @akun2.'), [
    { verb: 'chat', who: 'akun1', text: 'Halo | apa kabar?' }, { verb: 'buka', who: 'akun2', text: '' }])
  assert.deepEqual(commands('Oke. MM> chat A | satu MM> chat B | dua').map((c) => c.text), ['satu', 'dua'])
  assert.deepEqual(commands('Kucek dulu.\nMM> daftar').map((c) => c.verb), ['daftar'])
  assert.deepEqual(commands('Oke\nMM> ngawur akun1\nMM> kirim A | hai').map((c) => c.verb + c.who), ['unknownngawur', 'chatA'])
  assert.deepEqual(commands('Baris MM> di jawabanku dijalankan program.'), [], 'hanya dibicarakan')
  const u = (text: string) => ({ role: 'user' as const, text }), a = (text: string) => ({ role: 'muse' as const, text })
  const old = [u('satu'), a('MM> buka A'), u('dua'), a('MM> buka B')]
  const o = new Orders()
  let now = 0
  const see = (list: ReturnType<typeof u | typeof a>[], bottom = true) => o.see(list, bottom, now += 1000).map((c) => c.who + c.text)
  assert.deepEqual(see(old), [], 'yang sudah ada saat dibuka')
  for (let i = 0; i < 4; i++) assert.deepEqual(see(old), [])
  assert.deepEqual(see([...old, u('tiga')]), [])
  assert.deepEqual(see([...old, u('tiga'), a('MM> chat C | hal')]), [], 'masih ditulis')
  assert.deepEqual(see([...old, u('tiga'), a('MM> chat C | halo')]), [])
  assert.deepEqual(see([...old, u('tiga'), a('MM> chat C | halo')]), ['Chalo'])
  assert.deepEqual(see([...old, u('tiga'), a('MM> chat C | halo')]), [])
  assert.deepEqual(see(old.slice(0, 2), false), [], 'digulir ke atas')
  assert.deepEqual(see([...old.slice(2), u('tiga'), a('MM> chat C | halo')]), [], 'yang jauh dilepas halaman')
  assert.deepEqual(see([...old, u('tiga'), a('MM> chat C | halo'), u('tiga')]), [])
  assert.deepEqual(see([...old, u('tiga'), a('MM> chat C | halo'), u('tiga'), a('MM> chat C | halo')]), [], 'baru muncul')
  assert.deepEqual(see([...old, u('tiga'), a('MM> chat C | halo'), u('tiga'), a('MM> chat C | halo')]), ['Chalo'], 'diminta lagi')
  assert.deepEqual(see([u('lain'), a('MM> buka Z')]), [], 'pindah percakapan')
  for (let i = 0; i < 6; i++) assert.deepEqual(see([u('lain'), a('MM> buka Z')]), [])
  assert.deepEqual(see([u('lain'), a('MM> buka Z'), u('lagi'), a('MM> buka Y')]), [], 'muncul bersama jawabannya: riwayat')
  for (let i = 0; i < 3; i++) assert.deepEqual(see([u('lain'), a('MM> buka Z'), u('lagi'), a('MM> buka Y')]), [])
  // The page fills in bit by bit when it is opened.
  const p = new Orders(), full = [...old, u('makasih'), a('MM> chat D | makasih')]
  let at = 0
  for (const n of [1, 2, 3, 4, 5, 5, 6, 6, 6, 6, 6]) assert.deepEqual(p.see(full.slice(0, n), true, at += 600), [], 'saat memuat')
})

test('asisten: satu perintah untuk banyak akun', async () => {
  const { targets } = await import('../server/assistant.ts')
  const all = ['akun1', 'akun2', 'Al-Bahar 86', 'akun3', 'akun5'].map((name) => ({ name })), names = (who: string) => targets(who, all).map((a) => a.name).join()
  assert.equal(names('akun1-akun5'), 'akun1,akun2,akun3,akun5')
  assert.equal(names('AKUN1 - 3'), 'akun1,akun2,akun3')
  assert.equal(names('akun2, al-bahar 86 dan akun2'), 'akun2,Al-Bahar 86')
  assert.equal(names('semua'), all.map((a) => a.name).join())
  assert.equal(names('3'), 'Al-Bahar 86')
  assert.throws(() => names('akun1, budi'), /budi/)
  const grouped = [{ name: 'akun1', teams: ['Kerja'] }, { name: 'akun2', teams: ['Riset dan data'] }, { name: 'akun3', teams: ['Kerja', 'Riset dan data'] }, { name: 'akun4' }], of = (who: string) => targets(who, grouped).map((a) => a.name).join()
  assert.equal(of('grup kerja'), 'akun1,akun3')
  assert.equal(of('Riset dan data, akun4'), 'akun2,akun3,akun4')
  assert.equal(of('kelompok Kerja dan akun4'), 'akun1,akun3,akun4')
  assert.equal(of('Kerja, Riset dan data'), 'akun1,akun3,akun2', 'yang ada di keduanya sekali saja')
  assert.throws(() => of('kelompok Lain'), /Lain/)
  assert.throws(() => names(''))
})

test('asisten: hasil dari program tidak memicu baca lagi atau hapus', async () => {
  const { allowed, commands } = await import('../server/assistant.ts')
  const after = (text: string, order: string) => allowed(commands('MM> ' + order)[0], [{ role: 'user', text }, { role: 'muse', text: '' }])
  assert.equal(after('cek akun1', 'lihat akun1'), true)
  for (const order of ['lihat akun1', 'status semua', 'hapus akun1', 'approve semua | nyala']) assert.equal(after('Dari Multi Muse, isi chat:\nx', order), false, order)
  assert.equal(after('Dari Multi Muse, isi chat:\nx', 'chat akun2 | teruskan'), true)
})

test('asisten: kabar gagal boleh diperbaiki', async () => {
  const { allowed, commands } = await import('../server/assistant.ts')
  assert.equal(allowed(commands('MM> daftar')[0], [{ role: 'user', text: 'Dari Multi Muse, gagal: Perintah "x" tidak ada' }]), true)
  const after = (said: string, order: string) => allowed(commands('MM> ' + order)[0], [{ role: 'user', text: 'Dari Multi Muse, ' + said }])
  assert.deepEqual([after('bantuan, semua', 'daftar'), after('bantuan, semua', 'bantuan'), after('daftar 3 akun:', 'daftar'), after('daftar 3 akun:', 'bantuan')], [true, false, false, false], 'tidak berputar-putar')
  // After asking what there is, it can go on with what the user wanted.
  for (const said of ['bantuan, semua perintah:', 'daftar 3 akun:']) assert.equal(allowed(commands('MM> kelompok akun1 | Kerja')[0], [{ role: 'user', text: 'Dari Multi Muse, ' + said }]), true)
})

test('kelompok: nama, isi, dan ganti nama', async () => {
  const { Manager } = await import('../server/manager.ts')
  const store = { accounts: [{ id: 'a', name: 'Satu' }, { id: 'b', name: 'Dua' }], settings: { teams: [] }, save() {}, account(id: string) { return this.accounts.find((a: any) => a.id === id) } } as any
  const m = Object.assign(Object.create(Manager.prototype), { store, onChange() {} })
  const teams = () => store.accounts.map((a: any) => a.teams?.join('+') ?? '-').join()
  m.saveTeam('', 'Kerja', ['a'])
  assert.equal(teams(), 'Kerja,-')
  m.saveTeam('Kerja', 'Kantor', ['b'])
  assert.equal(teams(), '-,Kantor')
  assert.deepEqual(store.settings.teams, ['Kantor'])
  for (const bad of ['grup kantor', 'semua', '12', 'a|b', '  ', 'satu']) assert.throws(() => m.saveTeam('', bad, []), Error, bad)
  m.change('a', { join: 'kelompok kantor' })
  assert.equal(teams(), 'Kantor,Kantor')
  // As many groups as wanted, without leaving the others.
  for (let i = 1; i <= 30; i++) m.saveTeam('', `Tim ${i}`, ['a'])
  assert.equal(store.accounts[0].teams.length, 31)
  m.change('a', { join: 'Tim 3' })
  assert.equal(store.accounts[0].teams.length, 31, 'tidak dobel')
  m.change('a', { leave: 'Tim 3' })
  m.saveTeam('Tim 4', 'Tim Empat', ['a', 'b'])
  assert.ok(store.accounts[0].teams.includes('Tim Empat') && !store.accounts[0].teams.includes('Tim 3') && !store.accounts[0].teams.includes('Tim 4'))
  assert.equal(store.accounts[1].teams.join(), 'Kantor,Tim Empat')
  m.change('a', { leave: '*' })
  m.removeTeam('Kantor')
  assert.equal(teams(), '-,Tim Empat')
})

test('berkas: disimpan, dicari, diganti', async () => {
  const { Files } = await import('../server/files.ts')
  const { Store } = await import('../server/store.ts')
  const fs = await import('node:fs'), { join } = await import('node:path'), dir = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'mm-berkas-'))
  try {
    const f = new Files(new Store(dir)), data = (s: string) => Buffer.from(s).toString('base64')
    f.add({ name: 'promo juli.png', type: 'image/png', data: data('satu') })
    f.add({ name: 'harga, baru.pdf', data: data('dua') })
    assert.equal(f.find('promo').name, 'promo juli.png')
    assert.equal(f.find('terakhir').name, 'harga baru.pdf')
    assert.throws(() => f.find('zzz'))
    f.add({ name: 'PROMO juli.png', data: data('tiga') })
    assert.equal(f.list.length, 2)
    assert.equal(Buffer.from(f.load(f.find('promo juli.png').id).data, 'base64').toString(), 'tiga')
    f.remove(f.find('harga').id)
    assert.equal(fs.readdirSync(join(dir, 'berkas')).length, 1)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('kelompok: data lama satu kelompok dipindahkan', async () => {
  const { Store } = await import('../server/store.ts')
  const fs = await import('node:fs'), { join } = await import('node:path'), dir = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'mm-kelompok-'))
  try {
    fs.writeFileSync(join(dir, 'accounts.json'), JSON.stringify({ accounts: [{ id: 'a', name: 'A', team: 'Kerja' }, { id: 'b', name: 'B' }], settings: { teams: ['Kerja', 'Kosong'] } }))
    new Store(dir).save()
    const s = new Store(dir)
    assert.deepEqual(s.accounts.map((a) => [a.teams, 'team' in a]), [[['Kerja'], false], [undefined, false]])
    assert.deepEqual(s.settings.teams, ['Kerja', 'Kosong'])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
