<script lang="ts">
  import { ask, when, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const KINDS = [['', 'Semua'], ['approve', 'Izin'], ['broadcast', 'Broadcast'], ['login', 'Login'], ['error', 'Masalah']] as const
  let kind = $state('')
  const names = $derived(new Map(data.accounts.map((a) => [a.id, a])))
  const rows = $derived(data.log.filter((e) => !kind || e.kind === kind || (kind === 'login' && e.kind === 'cookie')).toReversed())
</script>

<section class="view">
  <div class="top"><h1>Aktivitas</h1>{#if data.log.length}<button onclick={() => ask('log/clear')}>Bersihkan</button>{/if}</div>
  <div class="filters" role="group" aria-label="Jenis aktivitas">{#each KINDS as [key, label]}<button class="bare" aria-pressed={kind === key} onclick={() => (kind = key)}>{label}</button>{/each}</div>
  <ul>
    {#each rows as e (e.at + e.text)}
      <li><time class="soft">{when(e.at)}</time><b>{e.account ? names.get(e.account)?.name ?? 'Akun terhapus' : 'Program'}</b>
        <div class={{ bad: e.kind === 'error' }}>{e.text}{#if e.detail}<p class="soft">{e.detail}</p>{/if}</div></li>
    {:else}<li class="none soft">Belum ada catatan. Izin yang disetujui, broadcast, dan perubahan login muncul di sini.</li>{/each}
  </ul>
</section>

<style>
  .top { display: flex; justify-content: space-between; align-items: center; gap: 16px }
  .filters { display: flex; flex-wrap: wrap; margin: 14px 0 8px -9px }
  .filters button { color: var(--soft) } .filters button[aria-pressed='true'] { color: var(--ink); background: var(--hover) }
  ul { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line) }
  li { display: grid; grid-template-columns: 104px 150px minmax(0, 1fr); gap: 16px; padding: 11px 0; border-bottom: 1px solid var(--line) }
  li.none { display: block } b { font-weight: 600; overflow-wrap: anywhere } p { max-width: 90ch; white-space: pre-line; overflow-wrap: anywhere } .bad { color: var(--bad) }
  @media (max-width: 640px) { li { grid-template-columns: auto minmax(0, 1fr); gap: 2px 12px } li div { grid-column: 1 / -1 } }
</style>
