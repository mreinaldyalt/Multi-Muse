<script lang="ts">
  import { ask, csv, save, saveCookies, say, when, type Settings, type Snapshot } from './panel.svelte.ts'

  let { data, onimport }: { data: Snapshot; onimport: () => void } = $props()
  const PACES: [Settings['pace'], string, string][] = [
    ['fast', 'Cepat', 'Akun dicek bergiliran tanpa jeda. Paling cepat, prosesor paling sibuk'],
    ['balanced', 'Seimbang', 'Bergiliran. Setelah dicek, tiap akun istirahat minimal 90 detik'],
    ['light', 'Hemat', 'Bergiliran dengan istirahat minimal 5 menit. Paling ringan'],
  ]
  let notify = $state(localStorage.getItem('notif') === '1' && Notification.permission === 'granted')
  async function toggle(on: boolean) {
    notify = on && (await Notification.requestPermission()) === 'granted'
    localStorage.setItem('notif', notify ? '1' : '0')
    if (on && !notify) say('Chrome menolak notifikasi. Izinkan lewat ikon di sebelah kiri alamat', true)
  }
  let password = $state(''), restoring = $state<File | null>(null), working = $state(false)
  async function backup() {
    working = true
    const r = await ask<{ text: string; accounts: number }>('backup/save', { password })
    if (r) { save(`multi-muse-${new Date().toISOString().slice(0, 10)}.mmbackup`, r.text); say(`${r.accounts} akun dicadangkan`); password = '' }
    working = false
  }
  async function restore() {
    working = true
    const r = await ask<{ added: number }>('backup/restore', { text: await restoring!.text(), password })
    if (r) { say(r.added ? `${r.added} akun dipulihkan` : 'Semua akun di cadangan sudah ada di sini'); password = ''; restoring = null }
    working = false
  }
  async function history() {
    const r = await ask<{ rows: { id: string; at: number; weekly?: number; extraUsed?: number }[] }>('usage/history')
    if (!r?.rows.length) return say('Belum ada riwayat kuota')
    save('riwayat-kuota.csv', csv([['Waktu', 'Akun', 'Terpakai (%)', 'Tambahan terpakai (%)'], ...r.rows.map((x) => [new Date(x.at).toLocaleString('sv-SE'), data.accounts.find((a) => a.id === x.id)?.name ?? 'Akun terhapus', x.weekly ?? '', x.extraUsed ?? ''])]))
  }
  const UPDATES = [
    ['updateDownload', 'Unduh pembaruan otomatis', 'Di latar, saat program dibuka dan tiap 6 jam'],
    ['updateRestart', 'Mulai ulang otomatis', 'Setelah terunduh, saat komputer tidak dipakai selama satu menit'],
    ['updateNotify', 'Beri tahu saat pembaruan siap', 'Muncul di atas halaman dengan tombol mulai ulang'],
  ] as const
  const u = $derived(data.update)
  let blocked = $state('')
  async function restart() {
    const r = await ask<{ why: string }>('update/restart', { force: !!blocked })
    if (r) { blocked = r.why; say(r.why || 'Memulai ulang ke versi baru', !!r.why) }
  }
  const set = (patch: Partial<Settings>) => ask('settings', patch)
</script>

<section class="view">
  <h1>Pengaturan</h1>
  <fieldset><legend>Laju auto approve untuk akun yang tidak tampil</legend>
    {#each PACES as [key, label, text]}
      <label class="choice"><input type="radio" name="laju" checked={data.settings.pace === key} onchange={() => set({ pace: key })} /><span><b>{label}</b><small>{text}</small></span></label>
    {/each}
    <p class="soft">Jendela yang tampil di layar selalu disetujui langsung. Akun yang Muse-nya sedang bekerja tidak diistirahatkan.</p>
  </fieldset>
  <div class="row"><label for="semua"><b>Auto approve semua akun</b><small>{data.watch.count ? `${data.watch.on ? 'Memantau' : 'Berhenti memantau'} ${data.watch.count} akun tertutup, satu putaran sekitar ${data.watch.minutes} menit` : 'Semua izin disetujui sendiri, juga saat akunnya tertutup'}</small></label>
    <input id="semua" class="switch" type="checkbox" role="switch" checked={data.accounts.length > 0 && data.accounts.every((a) => a.autoApprove)} onchange={(e) => ask('account/approve-all', { on: e.currentTarget.checked })} /></div>
  <div class="row"><label for="tidur"><b>Tutup akun yang tidak dilihat</b><small>Akun yang baru dibuka tetap siap supaya pindahnya cepat. Yang masih menulis pesan atau bekerja tidak ditutup</small></label>
    <select id="tidur" value={data.settings.sleepAfter} onchange={(e) => set({ sleepAfter: Number(e.currentTarget.value) })}><option value={5}>Setelah 5 menit</option><option value={10}>Setelah 10 menit</option><option value={30}>Setelah 30 menit</option><option value={0}>Jangan pernah</option></select></div>
  <div class="row"><label for="sekaligus"><b>Akun yang dikerjakan bersamaan di latar</b><small>Makin banyak makin cepat, tapi makin berat. Perintah ke banyak akun tetap sampai ke semuanya, bergiliran. Jika RAM hampir habis, turun sendiri menjadi satu</small></label>
    <select id="sekaligus" value={data.settings.atOnce} onchange={(e) => set({ atOnce: Number(e.currentTarget.value) })}><option value={0}>Ikuti sisa RAM</option>{#each [1, 2, 4, 6, 10, 15] as n (n)}<option value={n}>{n} akun</option>{/each}</select></div>
  <div class="row"><label for="lanjut"><b>Lanjutkan auto approve saat program dijalankan</b><small>Berjalan di latar tanpa membuka jendela akun</small></label>
    <input id="lanjut" class="switch" type="checkbox" role="switch" checked={data.settings.resume} onchange={(e) => set({ resume: e.currentTarget.checked })} /></div>
  <div class="row"><label for="kuota"><b>Perbarui kuota</b><small>Di latar, satu akun setiap kali. Akun yang baru dipakai diperbarui setelah 30 menit</small></label>
    <span class="pair both"><button onclick={history}>Riwayat CSV</button><select id="kuota" value={data.settings.quotaEvery} onchange={(e) => set({ quotaEvery: Number(e.currentTarget.value) })}><option value={0}>Tidak</option><option value={6}>Setiap 6 jam</option><option value={12}>Setiap 12 jam</option><option value={24}>Setiap hari</option></select></span></div>
  <div class="row"><label for="notif"><b>Notifikasi Windows</b><small>Saat akun menunggu izin Anda atau diminta login lagi. Panel ini harus tetap terbuka</small></label>
    <input id="notif" class="switch" type="checkbox" role="switch" checked={notify} onchange={(e) => toggle(e.currentTarget.checked)} /></div>
  <div class="row"><label for="tema"><b>Tampilan</b></label>
    <select id="tema" value={data.settings.theme} onchange={(e) => set({ theme: e.currentTarget.value as Settings['theme'] })}><option value="system">Ikuti Windows</option><option value="light">Terang</option><option value="dark">Gelap</option></select></div>
  <div class="row"><span><b>Impor cookie</b><small>Dari KKCM atau berkas cookie lain. Bisa juga dijatuhkan ke jendela ini</small></span><button onclick={onimport}>Pilih berkas</button></div>
  <div class="row"><span><b>Ekspor cookie untuk KKCM</b><small>Semua akun dalam satu berkas tanpa kata sandi</small></span>
    <button disabled={!data.accounts.length} onclick={() => saveCookies(data.accounts.map((a) => a.id), 'semua akun')}>Ekspor semua</button></div>
  <div class="row"><span><b>Cadangan berkata sandi</b><small>Akun, login, proxy, diskusi, dan skill. Tanpa kata sandinya berkas ini tidak bisa dibuka lagi</small></span></div>
  <div class="vault"><input id="sandi" type="password" autocomplete="new-password" aria-label="Kata sandi cadangan" placeholder="Kata sandi, minimal 8 huruf" bind:value={password} />
    {#if restoring}<button class="main" disabled={working || !password} onclick={restore}>Pulihkan {restoring.name}</button><button onclick={() => (restoring = null)}>Batal</button>
    {:else}<button disabled={working || password.length < 8 || !data.accounts.length} onclick={backup}>Buat cadangan</button><label class="open"><input id="cadangan" type="file" accept=".mmbackup" onchange={(e) => (restoring = e.currentTarget.files?.[0] ?? null)} />Pulihkan dari berkas</label>{/if}</div>
  <h2>Pembaruan</h2>
  <div class="row"><span><b>Versi {u.version}</b><small>{u.phase === 'checking' ? 'Memeriksa' : u.phase === 'downloading' ? `Mengunduh versi ${u.next}, ${u.progress}%` : u.phase === 'ready' ? `Versi ${u.next} siap dipakai` : u.phase === 'available' ? `Versi ${u.next} tersedia` : u.phase === 'failed' ? u.reason : u.checkedAt ? `Sudah yang terbaru. Dicek ${when(u.checkedAt)}` : ''}</small></span>
    {#if u.phase === 'ready'}<button class="main" onclick={restart}>{blocked ? 'Tetap mulai ulang' : 'Mulai ulang'}</button>{:else}<button disabled={u.phase === 'checking' || u.phase === 'downloading'} onclick={() => ask('update/look')}>{u.phase === 'available' ? 'Unduh' : 'Cek pembaruan'}</button>{/if}</div>
  {#each UPDATES as [key, label, hint]}<div class="row"><label for={key}><b>{label}</b><small>{hint}</small></label><input id={key} class="switch" type="checkbox" role="switch" checked={data.settings[key]} onchange={(e) => set({ [key]: e.currentTarget.checked })} /></div>{/each}
  <div class="row"><span><b>Matikan program</b><small>Menutup semua jendela Muse. Login tetap tersimpan</small></span><button onclick={() => ask('quit')}>Matikan</button></div>
  <div class="about"><b>© 2026 <button class="link" onclick={() => ask('credit')}>@reinaldyalaratte</button>, pembuat dan pemilik Multi Muse</b>
    <p>Lisensi <b>CC BY-NC-SA 4.0</b> (Creative Commons Atribusi, NonKomersial, BerbagiSerupa).</p>
    <ul><li>Boleh dipakai, disalin, dan dibagikan gratis.</li><li>Dilarang untuk tujuan komersial: tidak boleh dijual, disewakan, dibundel di paket atau jasa berbayar, atau dimintai biaya pemasangan.</li><li>Kredit ke @reinaldyalaratte wajib dicantumkan dan tidak boleh dihapus.</li><li>Versi yang diubah harus menyebutkan perubahannya dan memakai lisensi yang sama.</li></ul>
    <p class="soft">Diberikan apa adanya tanpa jaminan. Tidak terkait dengan Meta. Izin komersial: Instagram @reinaldyalaratte. Teks lengkapnya ada di berkas LICENSE.</p></div>
</section>

<style>
  section { max-width: 760px }
  fieldset { margin: 20px 0 8px; padding: 0; border: 0 }
  legend { padding: 0 0 6px; font-weight: 650; font-size: 15px }
  .choice { display: flex; gap: 12px; padding: 10px 0; cursor: pointer } .choice input { flex: none; margin-top: 2px }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 14px 0; border-top: 1px solid var(--line) }
  .row:first-of-type { margin-top: 18px }
  b { font-weight: 600 } small { display: block; font-size: 13px; color: var(--soft) }
  select { width: 180px; flex: none } .switch, button { flex: none }
  .pair, .vault { display: flex; flex-wrap: wrap; align-items: center; gap: 8px } .vault { padding-bottom: 16px } .vault input[type='password'] { width: 260px }
  .both { flex: none; flex-wrap: nowrap }
  .open { text-decoration: underline; text-underline-offset: 3px; cursor: pointer; padding: 0 6px } .open:focus-within { outline: 2px solid var(--ink) } .open input { position: absolute; width: 1px; height: 1px; opacity: 0 }
  h2 { margin: 30px 0 8px } .link { display: inline; min-height: 0; padding: 0; border: 0; background: none !important; text-decoration: underline; text-underline-offset: 3px; font-weight: 600 }
  .about p { margin-top: 6px } .about ul { margin: 6px 0; padding-left: 18px } .about li { margin: 3px 0 }
  .about { padding-top: 14px; border-top: 1px solid var(--line); font-size: 13px }
</style>
