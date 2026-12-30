<script lang="ts">
  import { ask, show, status, type AccountView, type Snapshot } from './panel.svelte.ts'
  import Detail from './Detail.svelte'

  let { data, onimport }: { data: Snapshot; onimport: () => void } = $props()

  const FILTERS: [string, string, (a: AccountView) => boolean][] = [
    ['semua', 'Semua', () => true],
    ['aktif', 'Aktif', (a) => a.phase !== 'closed' && !a.hidden],
    ['izin', 'Menunggu izin', (a) => a.waiting && a.phase === 'awake'],
    ['login', 'Perlu login', (a) => a.login === 'out' || a.login === 'blocked'],
  ]
  let filter = $state('semua')
  let query = $state('')
  let roomy = $state(false)
  let tag = $state('')
  const tags = $derived([...new Set(data.accounts.flatMap((a) => a.tags ?? []))].sort((x, y) => x.localeCompare(y)))
  const best = $derived(data.accounts.filter((a) => a.login === 'in' && a.usage?.weekly !== undefined).sort((x, y) => x.usage!.weekly! - y.usage!.weekly!)[0])
  let picked = $state<string | null>(null)

  const test = $derived(FILTERS.find(([key]) => key === filter)![2])
  const rows = $derived(data.accounts.map((a, i) => ({ a, n: i + 1 })).filter(({ a }) => test(a) && (!tag || a.tags?.includes(tag)) && [a.name, ...(a.tags ?? [])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((x, y) => (roomy ? (x.a.usage?.weekly ?? 101) - (y.a.usage?.weekly ?? 101) : Number(!!y.a.pinned) - Number(!!x.a.pinned))))
  const chosen = $derived(data.accounts.find((a) => a.id === picked) ?? null)
  const active = $derived(data.accounts.filter((a) => a.phase !== 'closed' && !a.hidden).length)
  const allOn = $derived(data.accounts.every((a) => a.autoApprove))

  async function add() {
    const made = await ask<{ id: string }>('account/add')
    if (made) { filter = 'semua'; query = ''; picked = made.id }
  }
  const quota = (used: number) => (used >= 90 ? 'bad' : used >= 70 ? 'wait' : 'live')
</script>

<div class={["split", { open: chosen }]}>
  <section class="view">
    {#if data.accounts.length === 0}
      <div class="empty">
        <h1>Belum ada akun</h1>
        <p class="soft">Di aplikasi KKCM, buka Status, Sesi, lalu Ekspor semua. Pindahkan berkasnya ke komputer ini dan impor di sini. Setiap akun masuk tanpa login ulang selama sesinya masih berlaku.</p>
        <div class="buttons"><button class="main" onclick={onimport}>Impor cookie dari KKCM</button><button onclick={add}>Tambah akun kosong</button></div>
      </div>
    {:else}
      <div class="top">
        <h1>{data.accounts.length} akun, {active} terbuka</h1>
        <div class="buttons">{#if best}<button title="{best.name}, {best.usage!.weekly}% terpakai" onclick={() => show(best.id)}>Buka kuota terlonggar</button>{/if}<button disabled={data.accounts.some((a) => a.measuring) || !data.accounts.some((a) => a.login === 'in')} onclick={() => ask('account/usages', { ids: data.accounts.filter((a) => a.login === 'in').map((a) => a.id) })}>Cek kuota semua</button><button onclick={() => ask('account/approve-all', { on: !allOn })}>{allOn ? 'Matikan auto approve semua' : 'Auto approve semua'}</button><button class="main" onclick={add}>Tambah akun</button></div>
      </div>
      {#if data.collecting}<p class="soft">Menyiapkan login akun untuk dicek tanpa jendela, {data.collecting.done} dari {data.collecting.of}. Tunggu sebentar sebelum membuka akun.</p>
      {:else if data.watch.count}<p class="soft">{data.watch.on ? `Auto approve memantau ${data.watch.count} akun bergiliran tanpa membuka jendela. Satu putaran sekitar ${data.watch.minutes} menit.` : 'Pemantauan auto approve sedang berhenti. Nyalakan salah satu akun untuk melanjutkan.'}</p>{/if}
      <div class="tools">
        <div class="filters" role="group" aria-label="Saring akun">
          {#each FILTERS as [key, label, match]}
            {@const count = data.accounts.filter(match).length}
            {#if key === 'semua' || key === 'aktif' || count || filter === key}
              <button class="bare" aria-pressed={filter === key} onclick={() => (filter = key)}>{label} <span class="soft">{count}</span></button>
            {/if}
          {/each}
        </div>
        {#if tags.length}<select aria-label="Saring label" bind:value={tag}><option value="">Semua label</option>{#each tags as t}<option>{t}</option>{/each}</select>{/if}
        <input id="cari" type="search" placeholder="Cari akun" aria-label="Cari akun" bind:value={query} />
      </div>

      <table>
        <thead><tr><th>Akun</th><th>Status</th><th class="quota"><button class="sort" aria-pressed={roomy} title="Urutkan dari kuota paling longgar" onclick={() => (roomy = !roomy)}>Kuota mingguan{roomy ? ', paling longgar dulu' : ''}</button></th><th>Auto approve</th><th><span class="hidden">Tindakan</span></th></tr></thead>
        <tbody>
          {#each rows as { a, n } (a.id)}
            {@const s = status(a)}
            <tr class={{ picked: picked === a.id, wait: s.tone === 'wait' }} onclick={() => (picked = picked === a.id ? null : a.id)} ondblclick={() => show(a.id)}>
              <td><div class="who">
                <span class="mark" style:background={a.color}>{n}</span>
                <button class="name" onclick={(e) => { e.stopPropagation(); picked = a.id }}>{a.name}</button>
                {#if a.pinned}<span class="note">disematkan</span>{/if}{#each a.tags ?? [] as t}<span class="tag">{t}</span>{/each}{#if !a.extension && a.login === 'in'}<span class="note">tanpa extension</span>{/if}
              </div></td>
              <td><span class="state {s.tone}">{s.text}</span></td>
              <td class="quota">
                {#if a.usage?.weekly !== undefined}
                  <div class="bar"><span><i class={quota(a.usage.weekly)} style:width="{a.usage.weekly}%"></i></span>{a.usage.weekly}%</div>
                {:else}<span class="soft">Belum dicek</span>{/if}
              </td>
              <td><input class="switch" type="checkbox" role="switch" aria-label="Auto approve {a.name}" checked={a.autoApprove}
                onclick={(e) => e.stopPropagation()} onchange={(e) => ask('account/change', { id: a.id, autoApprove: e.currentTarget.checked })} /></td>
              <td class="act"><button disabled={a.phase === 'opening'} onclick={(e) => { e.stopPropagation(); show(a.id) }}>{a.phase === 'closed' || a.hidden ? 'Buka' : 'Tampilkan'}</button></td>
            </tr>
          {:else}
            <tr class="none"><td colspan="5" class="soft">Tidak ada akun yang cocok</td></tr>
          {/each}
        </tbody>
      </table>
      <p class="hint soft">Alt+1 sampai Alt+9 membuka akun sesuai nomornya.</p>
    {/if}
  </section>
  {#if chosen}{#key chosen.id}<Detail account={chosen} {data} onclose={() => (picked = null)} />{/key}{/if}
</div>

<style>
  .split { display: grid; min-height: 100% }
  .split.open { grid-template-columns: minmax(0, 1fr) 340px }
  .top, .tools { display: flex; align-items: center; justify-content: space-between; gap: 16px }
  .tools { margin: 18px 0 8px }
  .filters { display: flex; flex-wrap: wrap; margin-left: -9px }
  .filters button { color: var(--soft) }
  .filters button[aria-pressed='true'] { color: var(--ink); background: var(--hover) }
  .tools input { max-width: 200px } .tools select { width: 150px; margin-left: auto }
  .tag { padding: 1px 7px; border: 1px solid var(--edge); border-radius: 4px; font-size: 13px; white-space: nowrap }
  .top { flex-wrap: wrap }
  .buttons { display: flex; flex-wrap: wrap; gap: 10px }
  table { width: 100%; border-collapse: collapse }
  th { padding: 8px 12px; text-align: left; font-weight: 500; color: var(--soft); border-bottom: 1px solid var(--line) }
  td { padding: 0 12px; height: 52px; border-bottom: 1px solid var(--line) }
  th:first-child, td:first-child { padding-left: 8px }
  th:last-child, td:last-child { padding-right: 8px; text-align: right }
  tbody tr:not(.none) { cursor: pointer }
  tbody tr:not(.none):hover { background: var(--hover) }
  tr.wait { background: var(--wait-bg) }
  tr.picked { background: var(--side) }
  .who { display: flex; align-items: center; gap: 12px }
  .mark { flex: none; display: grid; place-content: center; min-width: 28px; height: 28px; padding: 0 5px; border-radius: 6px; color: #fff; font-weight: 650; font-size: 13px }
  .sort { min-height: 0; padding: 0; border: 0; background: none !important; font-weight: 500 } .sort:hover, .sort[aria-pressed='true'] { color: var(--ink) }
  .name { min-height: 28px; padding: 0; border: 0; background: none !important; font-weight: 600; overflow: hidden; text-overflow: ellipsis; display: block }
  .note { color: var(--soft); font-size: 13px; white-space: nowrap }
  .bar { display: flex; align-items: center; gap: 10px; max-width: 170px }
  .bar span { flex: 1; height: 6px; border-radius: 3px; background: var(--line); overflow: hidden }
  .bar i { display: block; height: 100% }
  .bar .live { background: var(--live) } .bar .wait { background: var(--wait) } .bar .bad { background: var(--bad) }
  .hint { margin-top: 14px; font-size: 13px }
  .hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
  @media (max-width: 1080px) { .open .quota, .open .note, .open .tag { display: none } }
  @media (max-width: 860px) { .split.open { grid-template-columns: minmax(0, 1fr) } .quota, .note { display: none } }
  @media (max-width: 640px) {
    thead { display: none }
    .top { flex-wrap: wrap } .tools { flex-wrap: wrap } .tools input { max-width: none }
    tr:not(.none) { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line) }
    td { height: auto; padding: 3px 8px; border: 0 }
    td:first-child { grid-column: 1 } td:nth-child(2) { grid-row: 2; padding-left: 48px } td:nth-child(4), .act { grid-row: 1 / 3 }
  }
</style>
