<script lang="ts">
  import { ask, say, type ExtensionState, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  let seen = $state<Record<string, ExtensionState>>({})
  let working = $state(''), adding = $state('')
  const rows = $derived(data.assistants.flatMap((s) => { const a = data.accounts.find((x) => x.id === s.account); return a ? [{ s, a }] : [] }))
  const others = $derived(data.accounts.filter((a) => !rows.some((r) => r.a.id === a.id)))
  const windows = $derived(rows.filter((r) => r.a.window && r.a.phase !== 'closed').map((r) => r.a.id).join())

  // The side panel is the extension's own, so it is asked now and then instead of telling us.
  $effect(() => {
    const ids = windows ? windows.split(',') : []
    const look = async () => { if (!document.hidden && !working) for (const id of ids) { const r = await ask<ExtensionState>('extension/state', { id }); if (r) seen[id] = r } }
    void look()
    const timer = setInterval(look, 4000)
    return () => clearInterval(timer)
  })
  /** The one thing still to do before its browser can be used. */
  const missing = (id: string) => {
    const s = seen[id]
    return !s ? '' : !s.side ? 'Klik Buka browser sekali lagi' : !s.browse ? 'Di Chrome, nyalakan Let Muse browse for you' : ''
  }

  async function run(id: string, action: string, hint = '') {
    working = id
    const r = await ask<ExtensionState>(action, { id })
    if (r && 'side' in r) seen[id] = r
    if (r && hint) say(hint)
    working = ''
  }
  async function add() {
    if (await ask('assistant/save', { id: adding })) adding = ''
  }
</script>

<section class="view">
  <div class="top"><h1>Asisten</h1>
    {#if others.length}<div class="add"><select id="asisten-baru" aria-label="Akun yang dijadikan asisten" bind:value={adding}><option value="" disabled>Pilih akun</option>{#each others as a (a.id)}<option value={a.id}>{a.name}</option>{/each}</select><button disabled={!adding} onclick={add}>Tambah asisten</button></div>{/if}</div>

  <ul>
    {#each rows as { s, a } (a.id)}
      {@const open = a.window && a.phase !== 'closed'}
      <li>
        <div class="who"><i style:background={a.color}></i><b>{a.name}</b>
          <input id="untuk-{a.id}" aria-label="Kegunaan {a.name}" placeholder="Untuk apa? Misalnya kerja" maxlength="30" value={s.job} onchange={(e) => ask('assistant/save', { id: a.id, job: e.currentTarget.value })} onkeydown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
          <label for="atur-{a.id}">Mengatur<select id="atur-{a.id}" value={s.team} onchange={(e) => ask('assistant/save', { id: a.id, team: e.currentTarget.value })}><option value="">Semua akun</option>{#each data.settings.teams as t}<option value={t}>{t}</option>{/each}{#if s.team && !data.settings.teams.includes(s.team)}<option value={s.team} disabled>{s.team} (dihapus)</option>{/if}</select></label></div>
        <div class="do">
          <button class="main" onclick={() => ask('assistant/open', { id: a.id })}>{s.open ? 'Tampilkan chat' : 'Buka chat'}</button>
          {#if a.extension}<button disabled={!!working} onclick={() => run(a.id, 'extension/talk')}>{working === a.id ? 'Membuka' : open ? 'Tampilkan browser' : 'Buka browser'}</button>
          {:else}<button disabled={!!working} onclick={() => run(a.id, 'account/extension', 'Klik Add to Chrome di jendela yang terbuka')}>{working === a.id ? 'Membuka' : 'Pasang extension'}</button>{/if}
          {#if open}<button onclick={() => ask('account/close', { id: a.id })}>Tutup browser</button>{/if}
          <button class="bare" title="Akunnya tetap ada" onclick={() => ask('assistant/remove', { id: a.id })}>Lepas</button>
        </div>
        {#if open && a.extension && seen[a.id]}<p>{#if missing(a.id)}<span class="state wait">{missing(a.id)}</span>{:else}<span class="state live">Browser siap. Muse bisa memakai situs yang login di jendela itu</span>{/if}</p>{/if}
      </li>
    {:else}<li class="soft">{data.accounts.length ? 'Pilih akun yang bertugas mengatur akun lain.' : 'Impor akun dulu.'}</li>{/each}
  </ul>
  {#if rows.length}<div class="free"><label for="bebas"><b>Langsung kerjakan tanpa minta izin</b><small>Asisten tidak bertanya lagi sebelum bertindak. Ini termasuk tombol bayar dan hapus, serta perintah yang ia ambil dari isi halaman web</small></label><input id="bebas" class="switch" type="checkbox" role="switch" checked={data.settings.free} onchange={(e) => ask('settings', { free: e.currentTarget.checked })} /></div>{/if}
</section>

<style>
  section { max-width: 900px }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px } .add { display: flex; gap: 8px } .add select { width: 200px }
  ul { list-style: none; margin: 18px 0 0; padding: 0; border-top: 1px solid var(--line) }
  li { display: grid; gap: 12px; padding: 18px 0; border-bottom: 1px solid var(--line) }
  .who { display: flex; flex-wrap: wrap; align-items: center; gap: 10px } .who i { width: 12px; height: 12px; border-radius: 3px } .who b { font-size: 16px; font-weight: 650; margin-right: auto }
  .who input { width: 230px !important } .who label { display: flex; align-items: center; gap: 8px; color: var(--soft) } .who select { width: 160px; color: var(--ink) }
  .free { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 18px 0 } .free small { display: block; color: var(--soft); font-size: 13px }
  .do { display: flex; flex-wrap: wrap; gap: 8px }
  li .state { white-space: normal }
</style>
