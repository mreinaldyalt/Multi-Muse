// Makes the two files of a release from what is committed, so nothing of the user's can slip in:
//   Multi-Muse-x.y.z.zip              to download, extract and use; brings its own Node
//   pembaruan-otomatis-x.y.z.zip      what the program fetches by itself
// `npm run release` only makes them, in rilis/. With `-- --publish` they also go to GitHub, with the account in GH_TOKEN.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PARTS } from './server/update.ts'

const NODE = 'v24.22.1'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const stop = (why) => { console.error(why); process.exit(1) }
const get = async (url) => { const r = await fetch(url); if (!r.ok) stop(`${url}: ${r.status}`); return Buffer.from(await r.arrayBuffer()) }

if (git('status', '--porcelain')) stop('Masih ada perubahan yang belum di-commit')
const notes = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).find((x) => x.startsWith(version + '\n'))?.slice(version.length).trim()
if (!notes) stop(`Tulis dulu perubahan versi ${version} di CHANGELOG.md`)

mkdirSync('rilis/node', { recursive: true })
if (!existsSync('rilis/node/node.exe')) {
  const exe = await get(`https://nodejs.org/dist/${NODE}/win-x64/node.exe`), sums = String(await get(`https://nodejs.org/dist/${NODE}/SHASUMS256.txt`))
  if (!sums.includes(createHash('sha256').update(exe).digest('hex') + '  win-x64/node.exe')) stop('node.exe tidak cocok dengan daftar resminya')
  writeFileSync('rilis/node/LICENSE', await get(`https://raw.githubusercontent.com/nodejs/node/${NODE}/LICENSE`))
  writeFileSync('rilis/node/node.exe', exe)
}
const full = `rilis/Multi-Muse-${version}.zip`, update = `rilis/pembaruan-otomatis-${version}.zip`
git('archive', '-o', update, 'HEAD', ...PARTS)
git('archive', '-o', full, '--prefix=Multi Muse/node/', '--add-file=rilis/node/node.exe', '--add-file=rilis/node/LICENSE', '--prefix=Multi Muse/', 'HEAD', ...PARTS)
console.log(full, update)

if (process.argv.includes('--publish')) {
  if (!process.env.GH_TOKEN) stop('GH_TOKEN belum diisi')
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) stop('Push dulu ke main')
  writeFileSync('rilis/catatan.md', `${notes}

**Cara pakai:** unduh \`Multi-Muse-${version}.zip\`, ekstrak, lalu buka **Multi Muse.exe**. Butuh Windows 10 atau 11 dan Google Chrome. Berkas \`pembaruan-otomatis\` dipakai program untuk memperbarui dirinya, tidak perlu diunduh.

---
Dibuat dan dimiliki oleh [@reinaldyalaratte](https://instagram.com/reinaldyalaratte). Lisensi [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): gratis, **dilarang untuk tujuan komersial**, kredit wajib dicantumkan, dan hasil ubahan harus berlisensi sama.
`)
  console.log(execFileSync('gh', ['release', 'create', `v${version}`, full, update, '--repo', 'mreinaldyalt/Multi-Muse', '--target', git('rev-parse', 'HEAD'), '--title', `Multi Muse ${version}`, '--notes-file', 'rilis/catatan.md'], { encoding: 'utf8' }))
}
