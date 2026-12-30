<script lang="ts">
  import { ask, say, type AccountView, type Snapshot } from './panel.svelte.ts'
  import { addAll, find } from './pick.ts'

  let { boss, accounts, box, onclose }: { boss: { id: string; name: string }; accounts: AccountView[]; box: Snapshot['inbox']; onclose: () => void } = $props()
  // Kept apart until it is saved, so the assistant is not connected halfway through.
  // svelte-ignore state_referenced_locally
  let picked = $state([...(box.reads[boss.id] ?? [])])
  let typed = $state(''), saving = $state(false)
  const shown = $derived(find(accounts, typed)), able = $derived(shown.filter((a) => !box.mining.includes(a.id)))
  const elsewhere = $derived(Object.entries(box.reads).flatMap(([id, ids]) => (id === boss.id ? [] : ids)))
  const used = $derived(new Set([...elsewhere, ...picked]).size)

  function all() {
    const r = addAll(picked, able, elsewhere, box.most)
    picked = r.picked
    if (r.left) say(`Paling banyak ${box.most} akun. ${r.left} akun tidak ikut dipilih`, true)
  }
  const none = () => { picked = picked.filter((id) => !shown.some((a) => a.id === id)) }
  function toggle(a: AccountView, box: HTMLInputElement) {
    if (box.checked) one(a)
    else picked = picked.filter((id) => id !== a.id)
    box.checked = picked.includes(a.id)
  }
  function one(a: AccountView) {
    const r = addAll(picked, [a], elsewhere, box.most)
    picked = r.picked
    if (r.left) say(`Paling banyak ${box.most} akun. Lepas salah satu dulu`, true)
  }
  async function keep() {
    saving = true
    if (await ask('inbox/assign', { id: boss.id, ids: picked })) onclose()
    saving = false
  }
</script>

<div class="pick" role="group" aria-label="Akun yang dibaca {boss.name}">
  <!-- svelte-ignore a11y_autofocus -->
  <input type="search" autofocus aria-label="Cari akun" placeholder="Cari nama akun" bind:value={typed} onkeydown={(e) => { if (e.key === 'Escape') onclose() }} />
  <div class="bar"><button disabled={able.every((a) => picked.includes(a.id))} onclick={all}>Pilih semua{typed.trim() ? ' yang muncul' : ''}</button><button disabled={!shown.some((a) => picked.includes(a.id))} onclick={none}>Lepas semua{typed.trim() ? ' yang muncul' : ''}</button>
    <span role="status">{shown.length} akun muncul, terpakai {used} dari {box.most}</span></div>
  <ul>
    {#each shown as a (a.id)}
      {@const mining = box.mining.includes(a.id)}
      <li><label class:off={mining}><input type="checkbox" checked={picked.includes(a.id)} disabled={mining && !picked.includes(a.id)} onchange={(e) => toggle(a, e.currentTarget)} /><i style:background={a.color}></i>{a.name}{#if mining}<small>dipakai menambang, tidak bisa dipilih</small>{/if}</label></li>
    {:else}<li class="soft">Tidak ada akun yang cocok.</li>{/each}
  </ul>
  <div class="bar"><button class="main" disabled={saving} onclick={keep}>Simpan</button><button onclick={onclose}>Batal</button></div>
</div>

<style>
  .pick { display: grid; gap: 10px; margin-bottom: 16px; padding: 14px; border: 1px solid var(--line); border-radius: 8px }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px } .bar span { margin-left: auto; font-size: 13px; color: var(--soft) }
  ul { list-style: none; margin: 0; padding: 0; max-height: 264px; overflow: auto }
  label { display: flex; align-items: center; gap: 10px; padding: 7px 4px; cursor: pointer } label.off { color: var(--soft); cursor: default }
  i { flex: none; width: 12px; height: 12px; border-radius: 3px } small { margin-left: auto; color: var(--soft) }
</style>
