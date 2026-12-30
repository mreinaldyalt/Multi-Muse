<script lang="ts">
  import { app, ask, connect, panel, say, show } from './panel.svelte.ts'
  import Accounts from './Accounts.svelte'
  import Activity from './Activity.svelte'
  import BatchView from './BatchView.svelte'
  import BroadcastView from './BroadcastView.svelte'
  import ExtensionView from './ExtensionView.svelte'
  import GroupsView from './GroupsView.svelte'
  import ImportDialog from './ImportDialog.svelte'
  import LibraryView from './LibraryView.svelte'
  import SettingsView from './SettingsView.svelte'
  import Workspace from './Workspace.svelte'

  const VIEWS = [['muse', 'Muse'], ['akun', 'Kelola akun'], ['broadcast', 'Broadcast'], ['grup', 'Diskusi'], ['antrean', 'Antrean'], ['extension', 'Asisten'], ['pustaka', 'Skill'], ['aktivitas', 'Aktivitas'], ['pengaturan', 'Pengaturan']] as const
  const current = () => VIEWS.find(([key]) => key === location.hash.slice(1).split('/')[0])?.[0] ?? 'muse'
  const named = () => (current() === 'muse' ? location.hash.split('/')[1] ?? '' : '')
  let view = $state(current())
  // Coming back from another page returns to the account that was shown.
  let shown = $state(named() || localStorage.getItem('akun') || '')
  function moved() {
    view = current()
    if (named()) { shown = named(); localStorage.setItem('akun', shown) }
  }
  let importer: ImportDialog
  let dropping = $state(false)

  connect()
  $effect(() => {
    const theme = panel.data?.settings.theme
    if (theme && theme !== 'system') document.documentElement.dataset.theme = theme
    else delete document.documentElement.dataset.theme
  })

  // More than these are opened from their own page.
  const helpers = $derived((panel.data?.assistants ?? []).map((s) => ({ s, name: panel.data!.accounts.find((a) => a.id === s.account)?.name ?? '' })).slice(0, 2))
  const gb = (mb: number) => (mb / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' GB'

  const update = $derived(panel.data?.update)
  let later = $state(''), blocked = $state('')
  async function restart(force = false) {
    const r = await ask<{ why: string }>('update/restart', { force })
    if (!r) return
    blocked = r.why
    if (!r.why) say('Memulai ulang ke versi baru')
  }

  function key(e: KeyboardEvent) {
    if (!e.altKey || e.ctrlKey || !/^[1-9]$/.test(e.key)) return
    const account = panel.data?.accounts[Number(e.key) - 1]
    if (!account) return
    e.preventDefault()
    show(account.id)
  }
  function drop(e: DragEvent) {
    e.preventDefault()
    dropping = false
    if (e.dataTransfer?.files.length) void importer.take(e.dataTransfer.files)
  }
</script>

<svelte:window onhashchange={moved} onkeydown={key} ondragover={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropping = true } }}
  ondragleave={(e) => { if (!e.relatedTarget) dropping = false }} ondrop={drop} />

<div class="shell">
  <header>
    <strong>Multi Muse</strong>
    <nav>
      {#each VIEWS as [key, label]}<a href="#{key}" aria-current={view === key ? 'page' : undefined}>{label}</a>{/each}
    </nav>
    {#if update?.phase === 'downloading'}<span class="fetching" role="status">Mengunduh pembaruan {update.progress}%</span>{/if}
    {#if panel.data?.memory}
      {@const m = panel.data.memory}
      <span class={["memory", { low: m.freeMb < 800 }]} title="Perkiraan memori semua jendela Muse, dan sisa RAM komputer">Muse {gb(m.chromeMb)}, RAM sisa {gb(m.freeMb)}</span>
    {/if}
    <button onclick={() => importer.show()}>Impor cookie</button>
    {#each helpers as { s, name } (s.account)}<button class="main helper" title="Chat asisten {name}" onclick={() => ask('assistant/open', { id: s.account })}>Chat {helpers.length === 1 ? 'asisten' : s.job || name}</button>
    {:else}<button class="main" onclick={() => (location.hash = 'extension')}>Chat asisten</button>{/each}
  </header>

  {#if !panel.online && panel.data}
    <div class="offline" role="alert">Program berhenti. Jalankan lagi Multi Muse.exe, halaman ini akan tersambung sendiri.</div>
  {/if}
  {#if panel.online && update?.phase === 'ready' && panel.data?.settings.updateNotify && later !== update.next}
    <div class="ready" role="status"><span>{blocked || `Versi ${update.next} siap dipakai${panel.data.settings.updateRestart ? '. Dimulai ulang sendiri saat komputer tidak dipakai' : ''}`}</span>
      <button class="main" onclick={() => restart(!!blocked)}>{blocked ? 'Tetap mulai ulang' : 'Mulai ulang'}</button><button class="bare" onclick={() => { later = update!.next!; blocked = '' }}>Nanti</button></div>
  {/if}
  <main>
    {#if panel.data}
      {#if view === 'muse'}<Workspace data={panel.data} id={shown} onimport={() => importer.show()} />
      {:else if view === 'akun'}<Accounts data={panel.data} onimport={() => importer.show()} />
      {:else if view === 'broadcast'}<BroadcastView data={panel.data} />
      {:else if view === 'grup'}<GroupsView data={panel.data} />
      {:else if view === 'antrean'}<BatchView data={panel.data} />
      {:else if view === 'extension'}<ExtensionView data={panel.data} />
      {:else if view === 'pustaka'}<LibraryView data={panel.data} />
      {:else if view === 'aktivitas'}<Activity data={panel.data} />
      {:else}<SettingsView data={panel.data} />{/if}
    {/if}
  </main>
</div>

<ImportDialog bind:this={importer} accounts={panel.data?.accounts ?? []} />
{#if dropping}<div class="drop">Lepas berkas cookie di sini</div>{/if}
{#if panel.toast}<div class={["toast", { bad: panel.toast.bad, app: app && view === 'muse' }]} role="status">{panel.toast.text}</div>{/if}

<style>
  .shell { height: 100%; display: grid; grid-template-rows: auto auto minmax(0, 1fr) }
  header { grid-row: 1; display: flex; align-items: center; gap: 20px; padding: 0 20px 0 28px; border-bottom: 1px solid var(--line); min-height: 56px }
  strong { font-size: 16px; font-weight: 750; font-stretch: 112%; white-space: nowrap }
  nav { display: flex; align-self: stretch; margin-right: auto }
  nav a { flex: none; display: flex; align-items: center; padding: 0 12px; color: var(--soft); text-decoration: none; font-weight: 550; border-block: 2px solid transparent }
  nav a:hover { color: var(--ink) }
  nav a[aria-current] { color: var(--ink); border-bottom-color: var(--ink) }
  .memory { color: var(--soft); white-space: nowrap }
  .helper { display: block; max-width: 150px; overflow: hidden; text-overflow: ellipsis } .helper + .helper { margin-left: -12px }
  .memory.low { color: var(--wait) }
  .fetching { color: var(--soft); font-size: 13px; white-space: nowrap }
  .ready { grid-row: 2; display: flex; align-items: center; gap: 10px; padding: 7px 20px 7px 28px; border-bottom: 1px solid var(--line); background: var(--side) } .ready span { margin-right: auto }
  .offline { grid-row: 2; padding: 9px 28px; background: var(--bad-bg); color: var(--bad) }
  main { grid-row: 3; overflow: auto }
  .drop { position: fixed; inset: 12px; display: grid; place-content: center; border: 2px dashed var(--ink); border-radius: 10px; background: color-mix(in srgb, var(--bg) 90%, transparent); font-size: 20px; font-weight: 600; pointer-events: none }
  .toast { position: fixed; left: 50%; bottom: 24px; translate: -50%; max-width: min(560px, calc(100vw - 32px)); padding: 11px 16px; border-radius: 8px; background: var(--ink); color: var(--bg); z-index: 5 }
  /* Muse lies over the rest there. */
  .toast.app { left: 12px; bottom: 56px; translate: none; max-width: 240px }
  .toast.bad { background: var(--bad); color: light-dark(#fff, #230806) }
  @media (max-width: 1500px) { .memory { display: none } }
  @media (max-width: 760px) {
    header { flex-wrap: wrap; gap: 0 12px; padding: 8px 16px 0 }
    strong { margin-right: auto }
    nav { order: 3; width: 100%; height: 42px; overflow-x: auto; scrollbar-width: none; margin-left: -12px }
  }
</style>
