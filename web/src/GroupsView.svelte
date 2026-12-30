<script lang="ts">
  import { ask, save, say, when, type Group, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const MODES: [Group['mode'], string, string][] = [
    ['parallel', 'Jawab bersamaan', 'Semua akun menjawab pertanyaan yang sama sendiri-sendiri'],
    ['rounds', 'Diskusi beberapa putaran', 'Tiap putaran, akun membaca dan menanggapi jawaban yang lain'],
    ['commander', 'Satu akun memimpin', 'Akun pertama membagi tugas, yang lain mengerjakan, lalu akun pertama menyimpulkan'],
    ['review', 'Draf lalu diperiksa', 'Akun pertama menulis, yang lain memeriksa, lalu akun pertama membuat versi akhir'],
  ]
  const TEAMS: [string, Group['mode'], string[]][] = [
    ['Tim produk', 'commander', ['Manajer produk: tujuan, prioritas, dan keputusan akhir', 'Perancang antarmuka: alur dan kemudahan pakai', 'Programmer: cara membuat, risiko teknis, dan perkiraan kerja']],
    ['Riset', 'rounds', ['Pengumpul fakta: data dan sumbernya', 'Pemeriksa: cari kelemahan dan bukti yang bertentangan', 'Perangkum: hubungkan temuan menjadi kesimpulan']],
    ['Tulisan', 'review', ['Penulis utama', 'Editor: susunan dan kejelasan', 'Pembaca kritis: hal yang keliru atau meragukan']],
  ]
  let groups = $state<Group[]>([])
  let open = $state<string | null>(null)
  let text = $state('')
  let draft = $state<{ id?: string; name: string; mode: Group['mode']; rounds: number; context: string; members: { id: string; role: string }[] } | null>(null)
  let end = $state<HTMLElement>()
  const rev = $derived(data.revs.groups)
  const group = $derived(groups.find((g) => g.id === open) ?? groups[0] ?? null)
  const account = (id: string) => data.accounts.find((a) => a.id === id)

  $effect(() => { void rev; void ask<{ groups: Group[] }>('groups/list').then((r) => { if (r) groups = r.groups }) })
  $effect(() => { void group?.messages.length; end?.scrollIntoView({ block: 'nearest' }) })

  const fresh = () => { draft = { name: '', mode: 'parallel', rounds: 2, context: '', members: [] } }
  const edit = (g: Group) => { draft = { id: g.id, name: g.name, mode: g.mode, rounds: g.rounds, context: g.context, members: g.members.map((m) => ({ ...m })) } }
  function team([name, mode, roles]: (typeof TEAMS)[number]) {
    if (!draft) return
    const ready = data.accounts.filter((a) => a.login === 'in')
    Object.assign(draft, { name: draft.name || name, mode, members: roles.map((role, i) => ({ id: draft!.members[i]?.id ?? ready[i]?.id, role })).filter((m) => m.id) })
  }
  function toggle(id: string, on: boolean) {
    if (draft) draft.members = on ? [...draft.members, { id, role: '' }] : draft.members.filter((m) => m.id !== id)
  }
  async function store() {
    const made = await ask<{ id: string }>('groups/save', draft!)
    if (made) { open = made.id; draft = null }
  }
  async function send() {
    if (await ask('groups/send', { id: group!.id, text })) text = ''
  }
  function transcript(g: Group) {
    save(`${g.name}.md`, `# ${g.name}\n\n` + g.messages.map((m) => `## ${m.from === 'user' ? 'Saya' : account(m.from)?.name ?? 'Akun terhapus'}${m.stage ? ` (${m.stage})` : ''}\n\n${m.text || m.reason || ''}`).join('\n\n') + '\n')
  }
</script>

<section class="view">
  {#if draft}
    <h1>{draft.id ? 'Ubah diskusi' : 'Diskusi baru'}</h1>
    <div class="form">
      <label for="grup-nama">Nama<input id="grup-nama" bind:value={draft.name} maxlength="60" /></label>
      <div class="presets"><span class="soft">Mulai dari contoh:</span>{#each TEAMS as t}<button onclick={() => team(t)}>{t[0]}</button>{/each}</div>
      <fieldset><legend>Cara kerja</legend>
        {#each MODES as [key, label, hint]}<label class="choice"><input type="radio" name="cara" value={key} bind:group={draft.mode} /><span>{label}<small>{hint}</small></span></label>{/each}
        {#if draft.mode === 'rounds'}<label class="short" for="putaran">Jumlah putaran<select id="putaran" bind:value={draft.rounds}>{#each [2, 3, 4, 5] as n}<option value={n}>{n}</option>{/each}</select></label>{/if}
      </fieldset>
      <fieldset><legend>Anggota{draft.mode === 'commander' || draft.mode === 'review' ? '. Yang dipilih pertama memimpin' : ''}</legend>
        <ul class="pick">{#each data.accounts as a (a.id)}
          {@const at = draft.members.findIndex((m) => m.id === a.id)}
          <li><label><input type="checkbox" checked={at >= 0} disabled={at < 0 && (draft.members.length >= 12 || a.login === 'out' || a.login === 'blocked')} onchange={(e) => toggle(a.id, e.currentTarget.checked)} /><i style:background={a.color}></i>{a.name}{#if at >= 0}<small>{at + 1}</small>{/if}</label>
            {#if at >= 0}<input id="peran-{a.id}" aria-label="Peran {a.name}" placeholder="Peran, boleh kosong" bind:value={draft.members[at].role} />{/if}</li>
        {/each}</ul>
      </fieldset>
      <label for="grup-latar">Latar belakang untuk semua anggota<textarea id="grup-latar" rows="4" bind:value={draft.context} placeholder="Boleh kosong"></textarea></label>
      <div class="buttons"><button class="main" disabled={!draft.members.length} onclick={store}>Simpan</button><button onclick={() => (draft = null)}>Batal</button></div>
    </div>
  {:else if !group}
    <div class="empty"><h1>Belum ada diskusi</h1>
      <p class="soft">Beri satu pertanyaan ke beberapa akun sekaligus. Mereka bisa menjawab sendiri-sendiri, berdiskusi, bekerja di bawah satu pemimpin, atau saling memeriksa.</p>
      <button class="main" disabled={!data.accounts.length} onclick={fresh}>Buat diskusi</button></div>
  {:else}
    <div class="top"><h1>{group.name}</h1><div class="buttons">
      {#if groups.length > 1}<select aria-label="Pilih grup" value={group.id} onchange={(e) => (open = e.currentTarget.value)}>{#each groups as g}<option value={g.id}>{g.name}{g.running ? ' (bekerja)' : ''}</option>{/each}</select>{/if}
      <button onclick={fresh}>Grup baru</button></div></div>
    <p class="soft">{MODES.find(([k]) => k === group.mode)![1]}: {group.members.map((m) => account(m.id)?.name).filter(Boolean).join(', ')}</p>
    <div class="log" role="log">
      {#each group.messages as m}
        {@const a = account(m.from)}
        <article class={{ mine: m.from === 'user' }}>
          <header><i style:background={a?.color ?? 'var(--ink)'}></i><b>{m.from === 'user' ? 'Anda' : a?.name ?? 'Akun terhapus'}</b><span class="soft">{[m.stage, when(m.at)].filter(Boolean).join(', ')}</span></header>
          {#if m.text}<div class="text">{m.text}</div>{/if}
          {#if m.state === 'thinking'}<span class="state live">Menunggu jawaban</span>{:else if m.state === 'failed'}<span class="state bad">{m.reason}</span>{/if}
        </article>
      {:else}<p class="soft none">Tulis pertanyaan pertama di bawah.</p>{/each}
      <span bind:this={end}></span>
    </div>
    <div class="write">
      <textarea id="grup-pesan" rows="3" aria-label="Pesan untuk grup" placeholder="Tulis pertanyaan. Sebut @nama akun untuk bertanya ke akun itu saja" bind:value={text}
        onkeydown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim() && !group.running) void send() }}></textarea>
      <div class="buttons">
        {#if group.running}<button class="main" onclick={() => ask('groups/stop', { id: group.id })}>Hentikan</button>{:else}<button class="main" disabled={!text.trim()} onclick={send}>Kirim</button>{/if}
        <span class="gap"></span>
        <button class="bare" disabled={!group.messages.length} onclick={() => transcript(group)}>Simpan catatan</button>
        <button class="bare" disabled={group.running} onclick={() => edit(group)}>Ubah</button>
        <button class="bare" disabled={group.running || !group.messages.length} onclick={() => ask('groups/clear', { id: group.id })}>Kosongkan</button>
        <button class="bare danger" disabled={group.running} onclick={() => { if (confirm(`Hapus grup ${group.name}?`)) void ask('groups/remove', { id: group.id }).then((r) => { if (r) say('Grup dihapus') }) }}>Hapus</button>
      </div>
    </div>
  {/if}
</section>

<style>
  section { max-width: 940px }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 4px } .top select { width: 200px }
  .buttons, .presets { display: flex; flex-wrap: wrap; align-items: center; gap: 8px } .gap { flex: 1 }
  .form { display: grid; gap: 20px; margin-top: 18px } .form > label, .short { display: grid; gap: 6px; font-weight: 600 } .form textarea, .form input { font-weight: 400 }
  fieldset { margin: 0; padding: 0; border: 0 } legend { padding: 0 0 6px; font-weight: 600 }
  .choice { display: flex; gap: 12px; padding: 8px 0; cursor: pointer } .choice input { flex: none; margin-top: 2px } .short { max-width: 160px; margin-top: 6px }
  small { display: block; font-size: 13px; color: var(--soft); font-weight: 400 }
  .pick { list-style: none; margin: 0; padding: 0; max-height: 340px; overflow: auto; border-block: 1px solid var(--line) }
  .pick li { display: grid; grid-template-columns: minmax(150px, 1fr) minmax(0, 2fr); align-items: center; gap: 12px; min-height: 42px; padding: 3px 2px } .pick li + li { border-top: 1px solid var(--line) }
  .pick label { display: flex; align-items: center; gap: 10px; cursor: pointer }
  i { flex: none; width: 10px; height: 10px; border-radius: 3px }
  .log { margin: 18px 0; border-top: 1px solid var(--line) } .none { padding: 24px 0 }
  article { padding: 14px 0; border-bottom: 1px solid var(--line) } article.mine { padding-inline: 14px; margin-inline: -14px; background: var(--side) }
  article header { display: flex; align-items: center; gap: 9px; margin-bottom: 6px } .text { white-space: pre-wrap; overflow-wrap: anywhere; max-width: 78ch; line-height: 1.55 }
  .write { position: sticky; bottom: 0; display: grid; gap: 10px; padding: 12px 0; background: var(--bg) }
</style>
