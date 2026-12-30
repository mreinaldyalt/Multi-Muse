<script lang="ts">
  import { ask, type Snapshot } from './panel.svelte.ts'
  import PickAccounts from './PickAccounts.svelte'

  let { data }: { data: Snapshot } = $props()
  const box = $derived(data.inbox)
  const rows = $derived(data.assistants.flatMap((s) => { const a = data.accounts.find((x) => x.id === s.account); return a ? [{ s, a }] : [] }))
  const nameOf = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? 'Akun terhapus'
  const chosen = (boss: string) => box.reads[boss] ?? []
  const inReach = (team: string) => data.accounts.filter((a) => !data.assistants.some((s) => s.account === a.id) && (!team || a.teams?.includes(team)))
  const hear = (id: string, ids: string[]) => ask('inbox/assign', { id, ids })
  const fresh = (boss: string) => chosen(boss).filter((id) => box.fresh.includes(id)).length
  const says = (s: Snapshot['assistants'][number]) => !chosen(s.account).length ? 'Belum bisa membaca akun mana pun'
    : box.linked.includes(s.account) && fresh(s.account) ? `Menyiapkan ${fresh(s.account)} akun baru. Balasannya mulai dicatat setelah selesai`
    : box.linked.includes(s.account) ? 'Tersambung. Tinggal suruh lewat chatnya, misalnya "cek balasan ' + nameOf(chosen(s.account)[0]) + '"'
    : s.open ? 'Sedang disambungkan. Jangan klik apa pun di chatnya dulu' : 'Tinggal satu langkah: buka chatnya, sisanya otomatis'
  let leaving = $state(false), picking = $state('')
</script>

<section class="view">
  <h1>Sinkronisasi</h1>
  <dl>
    <dt>Untuk apa?</dt><dd>Supaya asisten bisa bekerja langsung dan membaca balasan akun lain sendiri, seperti konektor Gmail. Tanpa ini, perintah dan hasilnya memenuhi chat asisten.</dd>
    <dt>Kenapa wajib?</dt><dd>Asisten berjalan di server Muse dan tidak bisa melihat komputer Anda. Cloudflare menjadi kotak surat di antara keduanya. Tanpa ini asisten tetap jalan, tetapi lebih lambat dan lebih boros.</dd>
    <dt>Boros kuota?</dt><dd>Tidak. Balasan hanya disimpan, dan baru memakai kuota saat asisten membukanya.</dd>
  </dl>

  <h2>1. Hubungkan Cloudflare</h2>
  <div class="row"><span><b>{box.on ? 'Tersambung' : box.step ? 'Menyambungkan' : 'Belum terhubung'}</b>
      <small role="status">{box.step || box.reason || (box.on ? 'Cukup sekali, berlaku untuk semua asisten' : 'Gratis dan cukup sekali. Tekan Sambungkan, lalu klik Authorize di browser')}</small></span>
    <span class="pair">{#if box.on}{#if leaving}<button onclick={() => { leaving = false; ask('inbox/disconnect') }}>Ya, putuskan</button><button onclick={() => (leaving = false)}>Batal</button>{:else}<button disabled={!!box.step} onclick={() => (leaving = true)}>Putuskan</button>{/if}
      {:else}<a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noreferrer">Belum punya akun</a><button class="main" disabled={!!box.step} onclick={() => ask('inbox/connect')}>Sambungkan</button>{/if}</span></div>

  {#if box.on && rows.length}<div class="row"><span><b>Perintah tanpa baris kode di chat</b>
      <small role="status">{box.step ? 'Sedang diperbarui' : box.hands ? 'Aktif. Asisten langsung mengerjakan, tanpa menulis MM> di chat' : box.old ? 'Perlu diperbarui sekali. Tekan Perbarui, lalu klik Authorize di browser. Pilihan akun dan kuncinya tetap' : 'Menyambungkan'}</small></span>
    {#if box.old && !box.step}<button class="main" onclick={() => ask('inbox/connect')}>Perbarui</button>{/if}</div>{/if}

  <h2>2. Pilih akun yang dibaca tiap asisten</h2>
  {#if !box.on}<p class="soft">Bisa dipilih setelah Cloudflare terhubung.</p>
  {:else}
    {#each rows as { s, a } (a.id)}
      <div class="row"><span><b><i style:background={a.color}></i>{a.name}</b><small>{says(s)}</small>
          {#if chosen(a.id).length}<span class="chips">{#each chosen(a.id) as id (id)}<button onclick={() => hear(a.id, chosen(a.id).filter((x) => x !== id))} aria-label="Lepas {nameOf(id)} dari {a.name}">{nameOf(id)} ×</button>{/each}</span>{/if}
          {#if s.team && !inReach(s.team).length}<small>Kelompok {s.team} belum berisi akun lain. Tambahkan di <a href="#akun">Kelola akun</a>, atau <button class="link" onclick={() => ask('assistant/save', { id: a.id, team: '' })}>biarkan ia mengatur semua akun</button>.</small>{/if}</span>
        <span class="pair">{#if chosen(a.id).length && !box.linked.includes(a.id) && !s.open}<button class="main" onclick={() => ask('assistant/open', { id: a.id })}>Buka chat</button>{/if}
          <button disabled={!inReach(s.team).length} aria-expanded={picking === a.id} onclick={() => (picking = picking === a.id ? '' : a.id)}>Pilih akun</button></span></div>
      {#if picking === a.id}<PickAccounts boss={a} accounts={inReach(s.team)} {box} onclose={() => (picking = '')} />{/if}
    {:else}<p class="soft">Belum ada asisten. Tambahkan dulu di halaman <a href="#extension">Asisten</a>.</p>{/each}
  {/if}

  <p class="soft note">Jumlah akun tidak dibatasi. Akun ditengok bergiliran di latar, hanya beberapa sekaligus sesuai RAM yang kosong, jadi makin banyak akun makin lama gilirannya. Yang baru disuruh asisten didahulukan. Yang tersimpan hanya balasan setelah akunnya ditambahkan. Yang lebih lama dari 7 hari dihapus saat ada balasan baru. Kuncinya dibuat dan diisi otomatis, berbeda untuk tiap asisten. Komputer ini harus tetap menyala.</p>
</section>

<style>
  section { max-width: 760px }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 20px; margin: 16px 0 0 } dt { font-weight: 600 } dd { margin: 0; color: var(--soft) }
  h2 { margin: 28px 0 8px }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 14px 0; border-top: 1px solid var(--line) }
  b { font-weight: 600 } b i { display: inline-block; width: 12px; height: 12px; margin-right: 8px; border-radius: 3px; vertical-align: -1px } small { display: block; font-size: 13px; color: var(--soft) }
  .pair { display: flex; flex: none; align-items: center; gap: 10px } button { flex: none }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px }
  .note { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--line); font-size: 13px }
  @media (max-width: 620px) { .row { flex-wrap: wrap } dl { grid-template-columns: 1fr; gap: 2px } dd { margin-bottom: 8px } }
  .link { display: inline; min-height: 0; padding: 0; border: 0; background: none !important; text-decoration: underline; text-underline-offset: 3px; font-weight: 600 }
</style>
