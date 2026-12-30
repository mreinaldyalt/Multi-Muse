<script lang="ts">
  import { ask, say, show, type Snapshot } from './panel.svelte.ts'
  import Detail from './Detail.svelte'

  let { data, onimport }: { data: Snapshot; onimport: () => void } = $props()
  const LOGIN = { in: ['Sudah login', 'live'], out: ['Perlu login', 'bad'], blocked: ['Dibatasi Meta', 'bad'], unknown: ['Belum dicek', 'off'] } as const

  /** The group shown; null for every account, an empty name for those without one. */
  let team = $state<string | null>(null)
  let query = $state(''), fresh = $state(''), working = $state('')
  let ticked = $state<string[]>([])
  let detail = $state<string | null>(null)
  let naming = $state<{ old: string; name: string } | null>(null)
  let removing: HTMLDialogElement
  let doomed = $state<string[]>([])

  const teams = $derived(data.settings.teams)
  const at = $derived(team && !teams.includes(team) ? null : team)
  const rows = $derived(data.accounts.map((a, i) => ({ a, n: i + 1 })).filter(({ a }) => (at === null || (a.team ?? '') === at) && [a.name, ...(a.tags ?? [])].join(' ').toLowerCase().includes(query.trim().toLowerCase())))
  // Only what can be seen is acted on.
  const picked = $derived(rows.filter(({ a }) => ticked.includes(a.id)).map(({ a }) => a.id))
  const chosen = $derived(data.accounts.find((a) => a.id === detail) ?? null)
  const name = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? ''

  async function add() {
    const made = await ask<{ id: string }>('account/add', { name: fresh })
    if (!made) return
    if (at) await ask('account/change', { id: made.id, team: at })
    fresh = ''
    say('Akun dibuat. Login di halaman Muse ini')
    show(made.id)
  }
  async function move(to: string) {
    if (to === '+') { naming = { old: '', name: '' }; return }
    const ids = picked
    for (const id of ids) if (!await ask('account/change', { id, team: to })) return
    ticked = []
    say(to ? `${ids.length} akun masuk ${to}` : `${ids.length} akun dilepas dari kelompoknya`)
  }
  async function keep() {
    const { old } = naming!, made = await ask<{ name: string }>('team/save', { ...naming, ids: old ? data.accounts.filter((a) => a.team === old).map((a) => a.id) : picked })
    if (!made) return
    naming = null; ticked = []; team = made.name
  }
  async function drop() {
    if (await ask('team/remove', { name: at! })) { say(`Kelompok ${at} dihapus. Akunnya tetap ada`); team = null }
  }
  function doom(ids: string[]) { doomed = ids; removing.showModal() }
  async function remove() {
    const ids = doomed
    let done = 0
    for (const id of ids) {
      working = `Menghapus ${done + 1} dari ${ids.length}`
      if (!await ask('account/remove', { id })) break
      done++
    }
    working = ''; ticked = []; doomed = []
    if (done) say(`${done} akun dihapus dari komputer ini`)
    removing?.close()
  }
</script>

<div class={['split', { open: chosen }]}>
  <section class="view">
    <div class="top"><h1>Kelola akun</h1>
      <form onsubmit={(e) => { e.preventDefault(); void add() }}><input id="akun-baru" aria-label="Nama akun baru" placeholder="Nama akun baru" maxlength="40" bind:value={fresh} /><button class="main">Tambah akun</button></form></div>

    {#if !data.accounts.length}
      <div class="empty"><p class="soft">Di KKCM, buka Status, Sesi, lalu Ekspor semua. Pindahkan berkasnya ke komputer ini dan impor di sini.</p><button class="main" onclick={onimport}>Impor cookie dari KKCM</button></div>
    {:else}
      <div class="teams" role="group" aria-label="Kelompok">
        <button aria-pressed={at === null} onclick={() => (team = null)}>Semua <span>{data.accounts.length}</span></button>
        {#each teams as t}<button aria-pressed={at === t} onclick={() => (team = t)}>{t} <span>{data.accounts.filter((a) => a.team === t).length}</span></button>{/each}
        {#if teams.length}<button aria-pressed={at === ''} onclick={() => (team = '')}>Tanpa kelompok <span>{data.accounts.filter((a) => !a.team).length}</span></button>{/if}
        <button class="bare" onclick={() => (naming = { old: '', name: '' })}>+ Kelompok baru</button>
      </div>

      <div class={['tools', { busy: picked.length }]}>
        {#if naming}<form onsubmit={(e) => { e.preventDefault(); void keep() }}>
            <!-- svelte-ignore a11y_autofocus -->
            <input id="nama-kelompok" aria-label="Nama kelompok" placeholder="Nama kelompok" maxlength="30" autofocus bind:value={naming.name} /><button class="main" disabled={!naming.name.trim()}>{naming.old ? 'Ganti nama' : picked.length ? `Buat dengan ${picked.length} akun` : 'Buat'}</button><button type="button" onclick={() => (naming = null)}>Batal</button></form>
        {:else if picked.length}<b>{picked.length} dipilih</b>
          <select id="pindah" aria-label="Pindahkan ke kelompok" value="" onchange={(e) => { void move(e.currentTarget.value === '-' ? '' : e.currentTarget.value); e.currentTarget.value = '' }}><option value="" disabled>Pindahkan ke kelompok</option>{#each teams as t}<option value={t}>{t}</option>{/each}<option value="-">Tanpa kelompok</option><option value="+">Kelompok baru</option></select>
          <button class="danger" onclick={() => doom(picked)}>Hapus</button><button class="bare" onclick={() => (ticked = [])}>Batal pilih</button>
        {:else}{#if at}<button onclick={() => (naming = { old: at!, name: at! })}>Ganti nama kelompok</button><button class="bare danger" onclick={drop}>Hapus kelompok</button>{:else}<span class="soft">Centang akun untuk memindahkan atau menghapusnya</span>{/if}{/if}
        <input id="cari" type="search" placeholder="Cari akun" aria-label="Cari akun" bind:value={query} />
      </div>

      <table>
        <thead><tr><th class="tick"><input type="checkbox" aria-label="Pilih semua" checked={rows.length > 0 && picked.length === rows.length} indeterminate={picked.length > 0 && picked.length < rows.length} onchange={(e) => (ticked = e.currentTarget.checked ? rows.map(({ a }) => a.id) : [])} /></th><th>Akun</th><th>Kelompok</th><th>Login</th><th></th></tr></thead>
        <tbody>
          {#each rows as { a, n } (a.id)}
            {@const [word, tone] = a.pendingImport ? ['Cookie siap dipasang', 'calm'] : LOGIN[a.login]}
            <tr class={{ on: ticked.includes(a.id) || detail === a.id }}>
              <td class="tick"><input type="checkbox" aria-label="Pilih {a.name}" checked={ticked.includes(a.id)} onchange={(e) => (ticked = e.currentTarget.checked ? [...ticked, a.id] : ticked.filter((x) => x !== a.id))} /></td>
              <td><button class="name" title="Nama, proxy, extension, dan lainnya" onclick={() => (detail = detail === a.id ? null : a.id)}><span class="mark" style:background={a.color}>{n}</span><b>{a.name}</b></button></td>
              <td><select aria-label="Kelompok {a.name}" value={a.team ?? ''} disabled={!teams.length} onchange={(e) => ask('account/change', { id: a.id, team: e.currentTarget.value })}><option value="">Tanpa kelompok</option>{#each teams as t}<option value={t}>{t}</option>{/each}</select></td>
              <td><span class="state {tone}">{word}</span></td>
              <td class="act"><button class="bare danger" onclick={() => doom([a.id])}>Hapus</button></td>
            </tr>
          {:else}<tr><td colspan="5" class="soft">Tidak ada akun di sini</td></tr>{/each}
        </tbody>
      </table>
    {/if}
  </section>
  {#if chosen}{#key chosen.id}<Detail account={chosen} {data} onclose={() => (detail = null)} />{/key}{/if}
</div>

<dialog bind:this={removing} oncancel={(e) => { if (working) e.preventDefault() }}>
  <div class="ask"><h2>Hapus {doomed.length === 1 ? name(doomed[0]) : `${doomed.length} akun`}?</h2>
    {#if doomed.length > 1}<p class="list">{doomed.map(name).join(', ')}</p>{/if}
    <p class="soft">Loginnya dihapus dari komputer ini. Akun Muse-nya sendiri dan login di HP tidak berubah.</p>
    <div class="buttons"><button class="main" disabled={!!working} onclick={remove}>{working || 'Hapus'}</button><button disabled={!!working} onclick={() => removing.close()}>Batal</button></div></div>
</dialog>

<style>
  .split { display: grid; min-height: 100% } .split.open { grid-template-columns: minmax(0, 1fr) 340px }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px } form { display: flex; gap: 8px } form input { width: 210px !important }
  .teams { display: flex; flex-wrap: wrap; gap: 6px; margin: 20px 0 14px } .teams span { opacity: .65 } .teams button[aria-pressed='true'] { background: var(--ink); border-color: var(--ink); color: var(--bg) }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 50px; padding: 8px; margin-bottom: 4px; border-radius: 8px; background: var(--side) } .tools.busy { background: var(--hover) } .tools > input { width: 180px !important; margin-left: auto } .tools > select { width: 210px } .tools > b, .tools > span { padding: 0 6px }
  table { width: 100%; border-collapse: collapse }
  th { padding: 8px; text-align: left; font-weight: 500; color: var(--soft); border-bottom: 1px solid var(--line) } td { padding: 0 8px; height: 48px; border-bottom: 1px solid var(--line) }
  .tick { width: 36px } .tick input { display: block } tr.on { background: var(--side) } tbody tr:hover { background: var(--hover) }
  .name { padding: 0; border: 0; background: none !important; gap: 12px; max-width: 100% } .name b { font-weight: 600; overflow: hidden; text-overflow: ellipsis } .name:hover b { text-decoration: underline; text-underline-offset: 3px }
  .mark { flex: none; display: grid; place-content: center; min-width: 28px; height: 28px; padding: 0 5px; border-radius: 6px; color: #fff; font-weight: 650; font-size: 13px }
  td select { width: 170px; min-height: 32px; border-color: transparent; background: none } td select:hover:not(:disabled), td select:focus { border-color: var(--edge); background: var(--bg) } td select option { background: var(--bg) } td select:disabled { color: var(--soft) }
  .act { text-align: right }
  .ask { display: grid; gap: 14px; padding: 22px } .list { max-height: 160px; overflow: auto } .buttons { display: flex; gap: 8px } dialog { width: min(440px, calc(100vw - 32px)) }
  @media (max-width: 860px) { .split.open { grid-template-columns: minmax(0, 1fr) } td select { width: 130px } }
</style>
