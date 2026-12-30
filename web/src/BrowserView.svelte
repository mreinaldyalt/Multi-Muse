<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { app, ask, say, type Snapshot } from './panel.svelte.ts'
  import Native from './Native.svelte'

  let { data }: { data: Snapshot } = $props()
  const web = $derived(data.web), now = $derived(web.tabs.find((t) => t.id === web.active))
  let typed = $state(''), typing = $state(false), sharing = $state(false), to = $state('')
  let box = $state<HTMLInputElement>()
  /** The tab the user is on, when nothing was opened in it yet: there the address comes first, as in any browser. */
  const blank = $derived(now && !now.url ? now.id : '')
  $effect(() => { if (blank) untrack(() => { typed = ''; box?.focus() }) })
  $effect(() => { if (web.active) void tick().then(() => document.querySelector('.tabs .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })) })
  const helpers = $derived(data.assistants.flatMap((s) => data.accounts.find((a) => a.id === s.account) ?? []))
  $effect(() => { if (!typing) typed = now?.url ?? '' })

  async function go(e: SubmitEvent) {
    e.preventDefault()
    const r = ask('web/go', { to: typed })
    box?.blur()
    await r
  }
  async function share() {
    const helper = helpers.find((a) => a.id === to) ?? helpers[0]
    sharing = true
    if (await ask('web/share', { id: helper.id })) say(`${helper.name} sudah menerima halaman ini`)
    sharing = false
  }
</script>

<section>
  {#if !app}<p class="soft none">Browser ada di jendela Multi Muse, bukan di tab browser ini.</p>
  {:else}
    {#if web.tabs.length}<div class="tabs" role="tablist">
      {#each web.tabs as t (t.id)}<span class:on={t.id === web.active}><button role="tab" aria-selected={t.id === web.active} title={t.by ? `${data.accounts.find((a) => a.id === t.by)?.name ?? 'Asisten'} bekerja di tab ini. ${t.url}` : t.url} onclick={() => ask('web/pick', { id: t.id })}>{#if t.by}<i>Asisten</i>{/if}{t.title || t.url}</button><button aria-label="Tutup {t.title}" onclick={() => ask('web/close', { id: t.id })}>×</button></span>{/each}
      <button class="bare" aria-label="Tab baru" title="Tab baru" onclick={() => ask('web/new')}>+</button></div>{/if}
    <form onsubmit={go}>
      {#each [['back', '←', 'Kembali'], ['forward', '→', 'Maju'], ['reload', '↻', 'Muat ulang']] as [where, sign, label]}<button type="button" class="bare icon" aria-label={label} title={label} disabled={!now?.url} onclick={() => ask('web/move', { to: where })}>{sign}</button>{/each}
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:this={box} id="alamat" aria-label="Alamat atau pencarian" placeholder="Ketik alamat atau cari di Google" autocomplete="off" spellcheck="false" autofocus={!now} bind:value={typed} onfocus={() => { typing = true; box?.select() }} onblur={() => (typing = false)} />
      {#if now?.url && helpers.length}
        {#if helpers.length > 1}<select id="bagikan-ke" aria-label="Asisten yang diberi tahu" value={to || helpers[0].id} onchange={(e) => (to = e.currentTarget.value)}>{#each helpers as a}<option value={a.id}>{a.name}</option>{/each}</select>{/if}
        <button type="button" disabled={sharing} title="Isi dan gambar halaman ini dikirim ke chatnya" onclick={share}>{sharing ? 'Mengirim' : 'Kirim ke asisten'}</button>{/if}
    </form>
    {#if now?.url}<Native id="web" />
    {:else}<p class="soft none">Buka situs apa pun di sini. Login dan tabnya tetap tersimpan.</p>{/if}
  {/if}
</section>

<style>
  section { display: flex; flex-direction: column; height: 100% }
  .tabs { display: flex; gap: 4px; padding: 6px 12px 0; overflow-x: auto; scrollbar-width: none }
  .tabs span { display: flex; flex: 0 1 200px; min-width: 90px; border-radius: 6px; color: var(--soft) } .tabs span:hover { background: var(--hover) } .tabs span.on { background: var(--hover); color: var(--ink) }
  .tabs > button { position: sticky; right: 0; flex: none; background: var(--bg) !important }
  .tabs button { min-height: 30px; padding: 0 9px; border: 0; background: none } .tabs [role='tab'] { flex: 1; display: block; overflow: hidden; text-overflow: ellipsis; text-align: left } .tabs i { margin-right: 6px; font-style: normal; font-size: 12px; opacity: .7 }
  form { display: flex; align-items: center; gap: 8px; padding: 7px 12px; border-bottom: 1px solid var(--line) } form button { flex: none } form input { flex: 1 } .icon { width: 32px; padding: 0; font-size: 17px } .icon + .icon { margin-left: -6px } select { width: 160px !important; flex: none }
  .none { margin: auto; padding: 32px; text-align: center }
</style>
