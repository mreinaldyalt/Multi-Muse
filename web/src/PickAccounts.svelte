<script lang="ts">
  import { ask, type AccountView, type Snapshot } from './panel.svelte.ts'
  import { addAll, find } from './pick.ts'

  let { boss, accounts, box, onclose }: { boss: { id: string; name: string }; accounts: AccountView[]; box: Snapshot['inbox']; onclose: () => void } = $props()
  // Kept apart until it is saved, so the assistant is not connected halfway through.
  // svelte-ignore state_referenced_locally
  let picked = $state([...(box.reads[boss.id] ?? [])])
  let typed = $state(''), saving = $state(false)
  const shown = $derived(find(accounts, typed))
  const all = () => { picked = addAll(picked, shown) }
  const none = () => { picked = picked.filter((id) => !shown.some((a) => a.id === id)) }
  const toggle = (id: string, on: boolean) => { picked = on ? [...picked, id] : picked.filter((x) => x !== id) }
  async function keep() {
    saving = true
    if (await ask('inbox/assign', { id: boss.id, ids: picked })) onclose()
    saving = false
  }
</script>

<div class="pick" role="group" aria-label="Akun yang dibaca {boss.name}">
  <!-- svelte-ignore a11y_autofocus -->
  <input type="search" autofocus aria-label="Cari akun" placeholder="Cari nama akun" bind:value={typed} onkeydown={(e) => { if (e.key === 'Escape') onclose() }} />
  <div class="bar"><button disabled={shown.every((a) => picked.includes(a.id))} onclick={all}>Pilih semua{typed.trim() ? ' yang muncul' : ''}</button><button disabled={!shown.some((a) => picked.includes(a.id))} onclick={none}>Lepas semua{typed.trim() ? ' yang muncul' : ''}</button>
    <span role="status">{shown.length} akun muncul, {picked.length} dipilih</span></div>
  <ul>
    {#each shown as a (a.id)}
      <li><label><input type="checkbox" checked={picked.includes(a.id)} onchange={(e) => toggle(a.id, e.currentTarget.checked)} /><i style:background={a.color}></i>{a.name}</label></li>
    {:else}<li class="soft">Tidak ada akun yang cocok.</li>{/each}
  </ul>
  <div class="bar"><button class="main" disabled={saving} onclick={keep}>Simpan</button><button onclick={onclose}>Batal</button></div>
</div>

<style>
  .pick { display: grid; gap: 10px; margin-bottom: 16px; padding: 14px; border: 1px solid var(--line); border-radius: 8px }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px } .bar span { margin-left: auto; font-size: 13px; color: var(--soft) }
  ul { list-style: none; margin: 0; padding: 0; max-height: 264px; overflow: auto }
  label { display: flex; align-items: center; gap: 10px; padding: 7px 4px; cursor: pointer }
  i { flex: none; width: 12px; height: 12px; border-radius: 3px }
</style>
