<script lang="ts">
  import { app, ask, say, show, status, when, type AccountView, type Library, type Snapshot } from './panel.svelte.ts'
  import Native from './Native.svelte'
  import Screen from './Screen.svelte'

  let { data, id, onimport }: { data: Snapshot; id: string; onimport: () => void } = $props()
  const FILTERS: [string, string, (a: AccountView) => boolean][] = [
    ['semua', 'Semua', () => true],
    ['terbuka', 'Terbuka', (a) => a.phase !== 'closed' && !a.hidden],
    ['perhatian', 'Perlu dilihat', (a) => (a.waiting && !a.autoApprove) || a.login === 'out' || a.login === 'blocked'],
  ]
  let filter = $state('semua'), query = $state('')
  let folded = $state<string[]>(JSON.parse(localStorage.getItem('lipat') ?? '[]'))
  $effect(() => localStorage.setItem('lipat', JSON.stringify(folded)))
  let overTeam = $state<string | null>(null)
  /** The group being made or changed; accounts are then ticked in the list itself. */
  let draft = $state<{ old: string; name: string; ids: string[] } | null>(null)
  function edit(old: string) {
    draft = { old, name: old, ids: old ? data.accounts.filter((a) => a.teams?.includes(old)).map((a) => a.id) : [] }
    filter = 'semua'; query = ''
  }
  async function keepTeam() {
    if (await ask('team/save', draft!)) draft = null
  }
  async function dropTeam() {
    if (await ask('team/remove', { name: draft!.old })) { say(`Kelompok ${draft!.old} dihapus. Akunnya tetap ada`); draft = null }
  }
  let narrow = $state(localStorage.getItem('sempit') === '1')
  let shelf = $state<Library>({ prompts: [], links: [] })
  let sheet = $state<'' | 'lanjut' | 'tautan'>('')
  let to = $state(''), wish = $state(''), link = $state(''), working = $state('')

  const numbered = $derived(data.accounts.map((a, i) => ({ a, n: i + 1 })))
  const test = $derived(FILTERS.find(([k]) => k === filter)![2])
  const rows = $derived(numbered.filter(({ a }) => test(a) && [a.name, ...(a.tags ?? [])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((x, y) => Number(!!y.a.pinned) - Number(!!x.a.pinned)))
  const within = (a: AccountView, team: string) => (team ? !!a.teams?.includes(team) : !a.teams)
  // Accounts by group, once there are groups; one in several is under each, and those without any come last.
  const sections = $derived(data.settings.teams.length && !draft
    ? [...data.settings.teams, ''].map((team) => ({ team, head: true, rows: rows.filter(({ a }) => within(a, team)) })).filter((p) => p.rows.length || (p.team && filter === 'semua' && !query))
    : [{ team: '', head: false, rows }])
  const current = $derived(data.accounts.find((a) => a.id === id) ?? null)
  const asking = $derived(data.accounts.filter((a) => a.waiting && !a.autoApprove && a.id !== id))
  const usable = $derived(data.accounts.filter((a) => a.id !== id && a.login !== 'out' && a.login !== 'blocked').sort((x, y) => (x.usage?.weekly ?? 50) - (y.usage?.weekly ?? 50)))
  const best = $derived(data.accounts.filter((a) => a.login === 'in' && a.usage?.weekly !== undefined).sort((x, y) => x.usage!.weekly! - y.usage!.weekly!)[0])
  const open = $derived(data.accounts.filter((a) => a.phase !== 'closed' && !a.hidden).length)
  const rev = $derived(data.revs.library)
  $effect(() => { void rev; void ask<Library>('library/get').then((r) => { if (r) shelf = r }) })
  $effect(() => { void id; sheet = ''; wish = '' })
  $effect(() => localStorage.setItem('sempit', narrow ? '1' : '0'))
  const tone = (used: number) => (used >= 90 ? 'bad' : used >= 70 ? 'wait' : 'live')

  async function run(what: string, action: string, body: object) {
    working = what
    const r = await ask(action, body)
    working = ''
    return r
  }
  async function handoff() {
    const goal = usable.find((a) => a.id === to) ?? usable[0]
    if (!await run('lanjut', 'account/handoff', { from: id, to: goal.id, wish })) return
    say(`Sudah ditulis di kotak pesan ${goal.name}. Periksa lalu kirim`)
    show(goal.id)
  }
  async function keep() {
    if (await ask('library/link', { url: link, title: '' })) link = ''
  }
  // The order of the accounts, which is also the order of Alt+1 to Alt+9.
  let held = $state(''), from = $state(''), over = $state<{ id: string; team: string; after: boolean } | null>(null)
  /** Dragged to another group it goes there instead; with Ctrl it is in both. */
  const regroup = (e: DragEvent, join: string) => (join === from ? {} : { join, leave: e.ctrlKey ? '' : from })
  const place = (id: string) => data.accounts.findIndex((a) => a.id === id)
  function put(e: DragEvent) {
    if (held && over && (held !== over.id || from !== over.team)) {
      const was = place(held), to = held === over.id ? was : place(over.id) + (over.after ? 1 : 0)
      void ask('account/move', { id: held, to: to > was ? to - 1 : to, ...regroup(e, over.team) })
    }
    held = ''; over = null
  }
  function step(e: KeyboardEvent, a: AccountView, team: string) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    // Past its neighbour in the same group, whatever lies between them in the whole list.
    const near = data.accounts.filter((x) => (!sections[0].head || within(x, team)) && !x.pinned === !a.pinned), next = near[near.findIndex((x) => x.id === a.id) + (e.key === 'ArrowUp' ? -1 : 1)]
    if (next) void ask('account/move', { id: a.id, to: place(next.id) })
  }
  async function toWindow() {
    if (await run('jendela', 'account/open', { id })) say('Akun dibuka di jendela Chrome')
  }
</script>

<div class={['work', { narrow }]}>
  <aside aria-label="Akun">
    {#if !narrow}
      <input id="saring" type="search" placeholder="Cari akun" aria-label="Cari akun" bind:value={query} />
      <div class="filters" role="group" aria-label="Saring akun">{#each FILTERS as [key, label, match]}
        <button class="bare" aria-pressed={filter === key} onclick={() => (filter = key)}>{label} <span class="soft">{data.accounts.filter(match).length}</span></button>{/each}</div>
      {#each asking.slice(0, 3) as a (a.id)}<button class="asking" onclick={() => show(a.id)}><span>{a.name} menunggu izin</span><b>Buka</b></button>{/each}
    {/if}
    {#if draft && !narrow}<form class="draft" onsubmit={(e) => { e.preventDefault(); void keepTeam() }}>
      <!-- svelte-ignore a11y_autofocus -->
      <input id="kelompok-nama" aria-label="Nama kelompok" placeholder="Nama kelompok" maxlength="30" autofocus bind:value={draft.name} />
      <span class="soft">Centang akunnya di bawah. {draft.ids.length} dipilih</span>
      <div><button class="main" disabled={!draft.name.trim()}>Simpan</button><button type="button" onclick={() => (draft = null)}>Batal</button>{#if draft.old}<button type="button" class="bare danger" onclick={dropTeam}>Hapus</button>{/if}</div></form>{/if}
    <nav>
      {#each sections as part (part.team)}
        {#if part.head}<div class={['team', { over: overTeam === part.team }]} role="group" aria-label={part.team || 'Tanpa kelompok'} ondragover={(e) => { if (!held) return; e.preventDefault(); over = null; overTeam = part.team }} ondragleave={() => (overTeam = null)} ondrop={(e) => { if (held) { e.preventDefault(); void ask('account/change', { id: held, ...regroup(e, part.team) }); held = ''; overTeam = null } }}>
          <button class="bare fold" aria-expanded={!folded.includes(part.team)} onclick={() => (folded = folded.includes(part.team) ? folded.filter((t) => t !== part.team) : [...folded, part.team])}><i>{folded.includes(part.team) ? '▸' : '▾'}</i><b>{part.team || 'Tanpa kelompok'}</b><span class="soft">{part.rows.length}</span></button>
          {#if part.team && !narrow}<button class="bare change" onclick={() => edit(part.team)}>Ubah</button>{/if}</div>{/if}
        {#if !part.head || !folded.includes(part.team) || query}{#each part.rows as { a, n } (a.id)}
        {@const s = status(a)}
        {#if draft && !narrow}<label class="tick"><input type="checkbox" checked={draft.ids.includes(a.id)} onchange={(e) => { if (draft) draft.ids = e.currentTarget.checked ? [...draft.ids, a.id] : draft.ids.filter((x) => x !== a.id) }} /><span class="mark" style:background={a.color}>{n}</span><span class="who"><b>{a.name}</b>{#if a.teams}<small>{a.teams.join(', ')}</small>{/if}</span></label>
        {:else}<a href="#muse/{a.id}" aria-current={a.id === id ? 'page' : undefined} title={narrow ? `${a.name}. ${s.text}` : 'Geser untuk mengatur urutan atau pindah kelompok. Tahan Ctrl supaya ada di keduanya'}
          class={{ held: held === a.id, above: over?.id === a.id && over.team === part.team && !over.after, below: over?.id === a.id && over.team === part.team && over.after }} draggable="true" onkeydown={(e) => step(e, a, part.team)}
          ondragstart={(e) => { held = a.id; from = part.team; e.dataTransfer!.effectAllowed = 'copyMove'; e.dataTransfer!.setData('text/plain', a.name) }} ondragend={() => { held = ''; over = null; overTeam = null }}
          ondragover={(e) => { if (!held) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); overTeam = null; over = { id: a.id, team: part.team, after: e.clientY > r.top + r.height / 2 } }}
          ondrop={(e) => { if (held) { e.preventDefault(); put(e) } }}>
          <span class="mark" style:background={a.color}>{n}<i class={s.tone}></i></span>
          {#if !narrow}<span class="who"><b>{a.name}</b><small class={s.tone}>{s.text}</small></span>
            {#if a.usage?.weekly !== undefined}<span class="quota" title="Kuota mingguan terpakai"><i><i class={tone(a.usage.weekly)} style:width="{a.usage.weekly}%"></i></i>{a.usage.weekly}%</span>{/if}{/if}
        </a>{/if}
        {/each}{/if}
      {/each}
      {#if !rows.length}<p class="soft none">{data.accounts.length ? 'Tidak ada yang cocok' : 'Belum ada akun'}</p>{/if}
    </nav>
    <footer><button class="bare" onclick={() => (narrow = !narrow)} aria-label={narrow ? 'Lebarkan daftar akun' : 'Sempitkan daftar akun'}>{narrow ? '»' : '« Sempitkan'}</button>{#if !narrow && data.accounts.length && !draft}<button class="bare" title="{open} akun terbuka" onclick={() => edit('')}>+ Kelompok</button>{/if}</footer>
  </aside>

  <section>
    {#if current}
      <div class="bar">
        {#if !current.window}<span class="pair">{#each [['back', '←', 'Kembali'], ['forward', '→', 'Maju'], ['reload', '↻', 'Muat ulang'], ['home', '⌂', 'Halaman utama Muse']] as [where, sign, label]}<button class="bare icon" aria-label={label} title={label} onclick={() => ask('screen/go', { id, to: where })}>{sign}</button>{/each}</span>{/if}
        <h1>{current.name}</h1>
        <label class="auto"><input class="switch" type="checkbox" role="switch" checked={current.autoApprove} onchange={(e) => ask('account/change', { id, autoApprove: e.currentTarget.checked })} />Auto approve</label>
        <span class="gap"></span>
        {#if current.usage?.weekly !== undefined}<span class="soft" title="Dibaca {when(current.usage.at)}{current.usage.reset ? `, reset ${current.usage.reset}` : ''}. Diperbarui sendiri">Kuota terpakai {current.usage.weekly}%</span>{/if}
        {#if best && best.id !== id}<button title="{best.name}, {best.usage!.weekly}% terpakai" onclick={() => show(best.id)}>Kuota terlonggar</button>{/if}
        {#if usable.length}<button aria-expanded={sheet === 'lanjut'} onclick={() => (sheet = sheet === 'lanjut' ? '' : 'lanjut')}>Lanjutkan di akun lain</button>{/if}
        <button aria-expanded={sheet === 'tautan'} onclick={() => (sheet = sheet === 'tautan' ? '' : 'tautan')}>Tautan</button>
        {#if !current.window}<button disabled={!!working} title={app ? 'Untuk memasang dan memakai extension Muse' : 'Untuk memasang extension atau memakai mikrofon'} onclick={toWindow}>Jendela Chrome</button>{/if}
      </div>
      {#if sheet === 'lanjut'}
        <div class="sheet"><select aria-label="Akun tujuan" value={usable.some((a) => a.id === to) ? to : usable[0]?.id} onchange={(e) => (to = e.currentTarget.value)}>{#each usable as a}<option value={a.id}>{a.name}{a.usage?.weekly !== undefined ? `, ${a.usage.weekly}% terpakai` : ''}</option>{/each}</select>
          <input id="lanjut-pesan" aria-label="Yang harus dikerjakan berikutnya" placeholder="Yang harus dikerjakan berikutnya" bind:value={wish} /><button class="main" disabled={!!working} onclick={handoff}>{working === 'lanjut' ? 'Memindahkan' : 'Pindahkan'}</button></div>
      {:else if sheet === 'tautan'}
        <div class="sheet links">{#each shelf.links as l (l.id)}<button onclick={() => { sheet = ''; void ask('account/visit', { id, url: l.url }) }}>{l.title}</button>{/each}
          <input id="tautan-baru" type="url" aria-label="Tautan baru" placeholder="https://muse.ai/... untuk disimpan" bind:value={link} onkeydown={(e) => { if (e.key === 'Enter') void keep() }} /><button disabled={!link} onclick={keep}>Simpan</button></div>
      {/if}
      {#if shelf.prompts.length && !current.window}
        <div class="prompts"><span class="soft">Prompt</span>{#each shelf.prompts.slice(0, 12) as p (p.id)}<button title="Ditaruh di kotak pesan, belum dikirim" disabled={!!working} onclick={() => run('prompt', 'account/compose', { id, text: p.text })}>{p.name}</button>{/each}</div>
      {/if}
      {#if current.window}
        <div class="empty"><h2>{current.name} sedang terbuka di jendela Chrome</h2><p class="soft">Satu akun hanya bisa tampil di satu tempat.</p>
          <div class="pair"><button class="main" onclick={() => ask('account/close', { id })}>Pindahkan ke sini</button><button onclick={() => ask('account/open', { id })}>Tampilkan jendelanya</button></div></div>
      {:else}{#key id}{#if app}<Native account={current} />{:else}<Screen account={current} />{/if}{/key}{/if}
    {:else}
      <div class="empty">{#if data.accounts.length}<h2>Pilih akun di kiri</h2><p class="soft">Layar Muse-nya tampil di sini. Alt+1 sampai Alt+9 berpindah ke sembilan akun pertama.</p>
        {:else}<h2>Belum ada akun</h2><p class="soft">Impor cookie dari KKCM, lalu semua akun muncul di kiri.</p><button class="main" onclick={onimport}>Impor cookie dari KKCM</button>{/if}</div>
    {/if}
  </section>
</div>

<style>
  .work { display: grid; grid-template-columns: 264px minmax(0, 1fr); height: 100% } .work.narrow { grid-template-columns: 60px minmax(0, 1fr) }
  aside { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--line); background: var(--side) }
  aside > input { width: auto !important; margin: 12px 12px 8px }
  .filters { display: flex; flex-wrap: wrap; padding: 0 6px 6px } .filters button { min-height: 28px; padding: 0 7px; font-size: 13px; color: var(--soft) } .filters button[aria-pressed='true'] { color: var(--ink); background: var(--hover) }
  .asking { justify-content: space-between; margin: 0 12px 8px; border-color: transparent; background: var(--wait-bg); color: var(--wait) }
  nav { flex: 1; overflow-y: auto; padding: 2px 8px; scrollbar-width: thin }
  nav a { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 4px 8px; border-radius: 7px; color: inherit; text-decoration: none }
  nav a:hover { background: var(--hover) } nav a[aria-current] { background: var(--bg); box-shadow: inset 0 0 0 1px var(--edge) }
  nav a.held { opacity: .45 } nav a.above { box-shadow: inset 0 2px var(--ink) } nav a.below { box-shadow: inset 0 -2px var(--ink) }
  .tick { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 4px 8px; border-radius: 7px; cursor: pointer } .tick:hover { background: var(--hover) }
  .team { display: flex; align-items: center; margin-top: 8px; border-radius: 7px } .team.over { box-shadow: inset 0 0 0 2px var(--ink) } .fold { flex: 1; justify-content: flex-start; min-height: 32px; padding: 0 8px } .fold i { width: 12px; font-style: normal; color: var(--soft) } .fold b { font-weight: 650; overflow: hidden; text-overflow: ellipsis } .change { min-height: 28px; font-size: 13px; color: var(--soft) }
  .narrow .fold { justify-content: center; padding: 0 } .narrow .fold i, .narrow .fold span { display: none } .narrow .fold b { font-size: 11px }
  .draft { display: grid; gap: 8px; padding: 4px 12px 12px; border-bottom: 1px solid var(--line) } .draft div { display: flex; gap: 6px } .draft span { font-size: 13px }
  .narrow nav { padding: 8px 6px } .narrow nav a { justify-content: center }
  .mark { position: relative; flex: none; display: grid; place-content: center; min-width: 28px; height: 28px; padding: 0 4px; border-radius: 6px; color: #fff; font-weight: 650; font-size: 13px }
  .mark > i { position: absolute; right: -3px; bottom: -3px; width: 10px; height: 10px; border: 2px solid var(--side); border-radius: 50%; background: var(--soft) } .mark > i.off, .mark > i.calm { display: none } .mark > i.live { background: var(--live) } .mark > i.wait { background: var(--wait) } .mark > i.bad { background: var(--bad) }
  .who { flex: 1 } .who b { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap } small { display: block; font-size: 12.5px; color: var(--soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap } small.wait { color: var(--wait) } small.bad { color: var(--bad) } small.live { color: var(--live) }
  .quota { flex: none; width: 40px; font-size: 12.5px; color: var(--soft); text-align: right } .quota > i { display: block; height: 4px; margin-bottom: 3px; border-radius: 2px; background: var(--line); overflow: hidden } .quota i i { display: block; height: 100% } .quota .live { background: var(--live) } .quota .wait { background: var(--wait) } .quota .bad { background: var(--bad) }
  footer { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px 6px 6px; border-top: 1px solid var(--line); font-size: 13px } .none { padding: 14px 8px }
  section { display: flex; flex-direction: column; min-height: 0 }
  .bar { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 6px 12px; border-bottom: 1px solid var(--line); flex-wrap: wrap } .bar > * { flex: none } .bar button { min-height: 32px; padding: 0 11px } .gap { flex: 1 !important }
  .bar h1 { font-size: 16px; padding: 0 4px } .icon { width: 32px; padding: 0 !important; font-size: 17px } .auto { display: flex; align-items: center; gap: 9px; min-height: 36px; padding: 0 10px; border-radius: 6px; color: var(--soft); cursor: pointer; user-select: none } .auto:hover { background: var(--hover); color: var(--ink) } .pair { display: flex; gap: 8px } .bar .pair { gap: 0 }
  .bar button[aria-expanded='true'] { background: var(--hover) }
  .sheet, .prompts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--line) } .sheet { background: var(--side) } .sheet select { width: 220px } .sheet input { flex: 1 1 220px; width: auto }
  .prompts { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-block: 6px } .prompts button { flex: none; min-height: 28px; padding: 0 10px; font-size: 13px }
  .empty { margin: auto; padding: 32px; justify-items: center; text-align: center } .empty h2 { font-size: 20px }
  @media (max-width: 760px) { .work, .work.narrow { grid-template-columns: 56px minmax(0, 1fr) } aside > input, .filters, .asking, .who, .quota, footer { display: none } nav { padding: 6px 4px } nav a { justify-content: center } }
</style>
