<script lang="ts">
  import { ask, type AccountView } from './panel.svelte.ts'

  /** The groups of one account, to leave with a click and to join from the list. */
  let { account: a, teams }: { account: AccountView; teams: string[] } = $props()
  const rest = $derived(teams.filter((t) => !a.teams?.includes(t)))
</script>

<span>
  {#each a.teams ?? [] as t (t)}<button aria-label="Keluarkan {a.name} dari {t}" title="Keluarkan dari {t}" onclick={() => ask('account/change', { id: a.id, leave: t })}>{t}<i>×</i></button>{/each}
  {#if rest.length}<select aria-label="Tambahkan {a.name} ke kelompok" value="" onchange={(e) => { void ask('account/change', { id: a.id, join: e.currentTarget.value }); e.currentTarget.value = '' }}><option value="" disabled>+ Kelompok</option>{#each rest as t}<option value={t}>{t}</option>{/each}</select>{/if}
</span>

<style>
  span { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding: 6px 0 }
  button { min-height: 28px; max-width: 180px; padding: 0 8px 0 10px; gap: 6px; font-size: 13px } i { font-style: normal; color: var(--soft) }
  select { width: 112px; min-height: 28px; padding: 2px 6px; border-color: transparent; background: none; color: var(--soft); font-size: 13px; cursor: pointer } select:hover, select:focus { border-color: var(--edge) } option { background: var(--bg); color: var(--ink) }
</style>
