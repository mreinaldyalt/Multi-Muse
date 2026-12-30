<script lang="ts">
  import { ask, say, type AccountView } from './panel.svelte.ts'

  type Item = { name: string; cookies: number; expired: number; muse: boolean; match: string | null }
  let { accounts }: { accounts: AccountView[] } = $props()

  let box: HTMLDialogElement
  let token = $state('')
  let items = $state<(Item & { target: string })[] | null>(null)
  let paste = $state('')
  let check = $state(true)
  let working = $state(false)
  const usable = $derived(items?.filter((i) => i.cookies > 0 && i.target !== 'skip') ?? [])

  export function show() {
    items = null
    paste = ''
    if (!box.open) box.showModal()
  }
  export async function take(list: Iterable<File>) {
    show()
    await read(await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() }))))
  }
  async function read(files: { name: string; text: string }[]) {
    const answer = await ask<{ token: string; items: Item[] }>('import/preview', { files })
    if (!answer) return
    token = answer.token
    items = answer.items.map((i) => ({ ...i, target: i.cookies && i.muse ? i.match ?? 'new' : 'skip' }))
    paste = ''
  }
  async function apply() {
    working = true
    const choices = items!.map((i, index) => ({ index, target: i.target })).filter((c) => c.target !== 'skip')
    const answer = await ask<{ ids: string[] }>('import/apply', { token, choices })
    working = false
    if (!answer) return
    box.close()
    say(check ? `${answer.ids.length} akun diimpor. Login diperiksa satu per satu di latar` : `${answer.ids.length} akun diimpor. Cookie dipasang saat akun dibuka`)
    if (check) void ask('account/check', { ids: answer.ids })
  }
</script>

<dialog bind:this={box} onclick={(e) => { if (e.target === box) box.close() }}>
  <div class="body">
    <div class="head"><h2>Impor cookie login</h2><button class="bare" onclick={() => box.close()}>Tutup</button></div>
    {#if items === null}
      <label class="pick"><b>Pilih berkas</b><span class="soft">atau seret ke jendela ini. Bisa beberapa berkas sekaligus</span>
        <input id="berkas" type="file" multiple accept=".json,.txt" onchange={(e) => { if (e.currentTarget.files?.length) void take(e.currentTarget.files) }} /></label>
      <p class="soft">Bisa membaca ekspor KKCM (satu akun atau semua akun), JSON dari Cookie-Editor, dan cookies.txt.</p>
      <details><summary>Tempel teks cookie</summary>
        <textarea id="tempel" rows="5" aria-label="Teks cookie" bind:value={paste}></textarea>
        <button disabled={!paste.trim()} onclick={() => read([{ name: 'Akun tempel', text: paste }])}>Baca teks</button></details>
    {:else if items.length === 0}
      <p>Tidak ada cookie Muse yang terbaca di berkas itu.</p>
      <p class="soft">Pastikan berkasnya hasil Ekspor di KKCM, bukan tangkapan layar atau berkas lain.</p>
      <div><button onclick={() => (items = null)}>Pilih berkas lain</button></div>
    {:else}
      <ul>
        {#each items as item, i}
          <li>
            <span><b>{item.name}</b>
              <small class={{ bad: !item.muse }}>{!item.cookies ? 'Semua cookie sudah kedaluwarsa, ekspor ulang' : item.muse ? `${item.cookies} cookie` : 'Tidak ada cookie muse.ai'}{item.cookies && item.expired ? `, ${item.expired} kedaluwarsa dilewati` : ''}</small></span>
            <select id="tujuan-{i}" aria-label="Tujuan {item.name}" bind:value={item.target} disabled={!item.cookies}>
              <option value="new">Akun baru</option>
              {#each accounts as a}<option value={a.id}>Ganti login {a.name}</option>{/each}
              <option value="skip">Lewati</option>
            </select>
          </li>
        {/each}
      </ul>
      <label class="check"><input type="checkbox" bind:checked={check} />Periksa login setelah impor</label>
      <div class="end"><button class="main" disabled={!usable.length || working} onclick={apply}>Impor {usable.length} akun</button><button onclick={() => (items = null)}>Pilih berkas lain</button></div>
    {/if}
  </div>
</dialog>

<style>
  .body { display: grid; gap: 14px; padding: 18px 22px 22px }
  .head { display: flex; justify-content: space-between; align-items: center; margin-right: -9px }
  .pick { position: relative; display: grid; justify-items: center; gap: 4px; padding: 34px 16px; border: 1.5px dashed var(--edge); border-radius: 8px; text-align: center; cursor: pointer }
  .pick:hover { background: var(--hover) }
  .pick:focus-within { outline: 2px solid var(--ink); outline-offset: 2px }
  .pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer }
  summary { cursor: pointer; font-weight: 550 }
  details textarea { margin: 10px 0 }
  ul { list-style: none; margin: 0; padding: 0; max-height: 46vh; overflow: auto; border-block: 1px solid var(--line) }
  li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 210px); gap: 12px; align-items: center; padding: 10px 2px }
  li + li { border-top: 1px solid var(--line) }
  small { display: block; font-size: 13px; color: var(--soft) }
  small.bad { color: var(--bad) }
  .check { display: flex; align-items: center; gap: 9px }
  .end { display: flex; flex-wrap: wrap; gap: 8px }
</style>
