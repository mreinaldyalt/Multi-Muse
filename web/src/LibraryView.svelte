<script lang="ts">
  import { ask, save, say, show, type Library, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  let shelf = $state<Library>({ prompts: [], links: [] })
  let draft = $state<{ id?: string; name: string; description: string; text: string } | null>(null)
  let over = $state(false)
  let query = $state(''), target = $state(''), url = $state(''), title = $state('')
  let picker: HTMLInputElement
  const rev = $derived(data.revs.library)
  const able = $derived(data.accounts.filter((a) => a.login !== 'out' && a.login !== 'blocked'))
  const goal = $derived(able.find((a) => a.id === target)?.id ?? able[0]?.id)
  const prompts = $derived(shelf.prompts.filter((p) => (p.name + ' ' + p.description).toLowerCase().includes(query.trim().toLowerCase())))
  $effect(() => { void rev; void ask<Library>('library/get').then((r) => { if (r) shelf = r }) })

  async function read(files: FileList | null) {
    if (!files?.length) return
    const r = await ask<{ count: number }>('library/import', { files: await Promise.all([...files].map(async (f) => ({ name: f.name, text: await f.text() }))) })
    if (r) say(`${r.count} skill diimpor`)
    picker.value = ''
  }
  async function out(id: string, name: string) {
    const r = await ask<{ text: string }>('library/export', { id })
    if (r) save(`${name}.SKILL.md`, r.text)
  }
  const cast = (text: string) => { localStorage.setItem('draf', text); location.hash = 'broadcast' }
</script>

<section class="view">
  <div class="top"><h1>Skill</h1><span class="gap"></span>{#if shelf.prompts.length > 6}<input id="cari-prompt" type="search" aria-label="Cari skill" placeholder="Cari skill" bind:value={query} />{/if}
    {#if able.length}<label class="goal" for="tujuan">Pakai di<select id="tujuan" value={goal} onchange={(e) => (target = e.currentTarget.value)}>{#each able as a}<option value={a.id}>{a.name}</option>{/each}</select></label>{/if}</div>

  {#if draft}
    <div class="form">
      <label for="p-nama">Nama<input id="p-nama" bind:value={draft.name} maxlength="80" /></label>
      <label for="p-ket">Kapan dipakai<input id="p-ket" bind:value={draft.description} maxlength="300" /></label>
      <label for="p-isi">Isi<textarea id="p-isi" rows="10" bind:value={draft.text}></textarea></label>
      <div class="buttons"><button class="main" disabled={!draft.text.trim()} onclick={async () => { if (await ask('library/prompt', draft!)) draft = null }}>Simpan skill</button><button onclick={() => (draft = null)}>Batal</button></div>
    </div>
  {:else}
    <div class="cards">
      <div class={['drop', { over }]} role="group" aria-label="Tambah skill" ondragover={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); over = true } }} ondragleave={() => (over = false)} ondrop={(e) => { e.preventDefault(); e.stopPropagation(); over = false; void read(e.dataTransfer?.files ?? null) }}>
        <b>Letakkan SKILL.md di sini</b><div class="buttons"><button class="main" onclick={() => picker.click()}>Impor berkas</button><button onclick={() => (draft = { name: '', description: '', text: '' })}>Tulis sendiri</button></div></div>
      {#each prompts as p (p.id)}<article><h2>{p.name}</h2><p class="soft">{p.description || p.text}</p>
        <div class="buttons"><button disabled={!goal} title="Ditaruh di kotak pesan, belum dikirim" onclick={async () => { if (await ask('account/compose', { id: goal, text: p.text })) show(goal!) }}>Pakai</button><button onclick={() => cast(p.text)}>Broadcast</button></div>
        <div class="buttons small"><button class="bare" onclick={() => (draft = { ...p })}>Ubah</button><button class="bare" onclick={() => out(p.id, p.name)}>Ekspor</button><button class="bare danger" onclick={() => { if (confirm(`Hapus skill ${p.name}?`)) void ask('library/remove', { id: p.id }) }}>Hapus</button></div></article>{/each}
    </div>

    <h2 class="second">Tautan Muse</h2>
    <p class="soft">Simpan Space atau percakapan, lalu buka dengan akun mana pun yang punya akses.</p>
    <form onsubmit={async (e) => { e.preventDefault(); if (await ask('library/link', { url, title })) url = title = '' }}>
      <input id="t-alamat" type="url" required aria-label="Alamat" placeholder="https://muse.ai/..." bind:value={url} /><input id="t-judul" aria-label="Judul" placeholder="Judul" bind:value={title} /><button>Simpan</button></form>
    <ul>{#each shelf.links as l (l.id)}
      <li><div><b>{l.title}</b><p class="soft">{l.url}</p></div><div class="buttons"><button disabled={!goal} onclick={async () => { if (await ask('account/visit', { id: goal, url: l.url })) show(goal!) }}>Buka</button><button class="bare danger" onclick={() => ask('library/remove', { id: l.id })}>Hapus</button></div></li>
    {/each}</ul>
  {/if}
  <input bind:this={picker} type="file" multiple accept=".md,.txt" hidden onchange={(e) => read(e.currentTarget.files)} />
</section>

<style>
  section { max-width: 1120px } form, section > ul { max-width: 760px } .gap { flex: 1 } .top > input { width: 180px !important }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; margin-top: 20px }
  article, .drop { display: flex; flex-direction: column; gap: 10px; min-height: 172px; padding: 16px; border-radius: 10px } article { border: 1px solid var(--line); background: var(--side) } article p { flex: 1; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden }
  .drop { justify-content: center; align-items: center; text-align: center; border: 1.5px dashed var(--edge) } .drop.over { border-color: var(--ink); background: var(--hover) } .small { margin: -4px -9px -6px } .small button { min-height: 28px; font-size: 13px; font-weight: 500 }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px } .second { margin-top: 34px }
  .goal { display: flex; align-items: center; gap: 10px; white-space: nowrap } .goal select { width: 190px }
  .buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 6px }
  .form { display: grid; gap: 16px; margin-top: 18px } .form label { display: grid; gap: 6px; font-weight: 600 } .form input, .form textarea { font-weight: 400 }
  ul { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line) }
  li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--line) }
  li p { overflow: hidden; text-overflow: ellipsis; white-space: nowrap } b { font-weight: 600 }
  form { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) auto; gap: 8px; margin: 12px 0 }
  @media (max-width: 720px) { li, form { grid-template-columns: minmax(0, 1fr) } }
</style>
