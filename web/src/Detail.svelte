<script lang="ts">
  import { ask, save, saveCookies, say, show, status, when, type AccountView, type Snapshot } from './panel.svelte.ts'

  let { account: a, data, onclose }: { account: AccountView; data: Snapshot; onclose: () => void } = $props()

  const COLORS = ['#2f6fde', '#0e7490', '#0f8a6a', '#4d7c0f', '#b7791f', '#c2410c', '#be123c', '#a21caf', '#475569']
  const s = $derived(status(a))
  const log = $derived(data.log.filter((e) => e.account === a.id).slice(-6).reverse())
  const at = $derived(data.accounts.findIndex((x) => x.id === a.id))
  let removing: HTMLDialogElement
  let busy = $state(false)

  let proxying = $state(false), address = $state(''), working = $state(''), to = $state(''), wish = $state('')
  let history = $state<{ at: number; weekly?: number }[]>([])
  const seen = $derived(a.usage?.at)
  $effect(() => { void seen; void ask<{ rows: { id: string; at: number; weekly?: number }[] }>('usage/history').then((r) => { if (r) history = r.rows.filter((x) => x.id === a.id && x.weekly !== undefined).slice(-24) }) })
  const ZONES = Intl.supportedValuesOf('timeZone')
  const others = $derived(data.accounts.filter((x) => x.id !== a.id && x.login !== 'out' && x.login !== 'blocked').sort((x, y) => (x.usage?.weekly ?? 50) - (y.usage?.weekly ?? 50)))
  /** Runs one of the slower requests, keeping its button from being pressed twice. */
  async function run<T>(what: string, action: string, body: object) {
    working = what
    const answer = await ask<T>(action, body)
    working = ''
    return answer
  }
  async function setProxy(value: string | null) {
    if (!await run('proxy', 'account/proxy', { id: a.id, address: value })) return
    proxying = false; address = ''
    say(value ? 'Proxy dipasang. Berlaku mulai sekarang untuk akun ini' : 'Proxy dilepas')
  }
  async function testProxy() {
    const r = await run<{ ms: number }>('test', 'account/proxy-test', { id: a.id })
    if (r) say(`Proxy tersambung ke Muse dalam ${r.ms} ms`)
  }
  async function extension() {
    if (await run('extension', a.extension ? 'extension/talk' : 'account/extension', { id: a.id }) && !a.extension) say('Klik Add to Chrome di jendela yang terbuka')
  }
  async function saveChat() {
    const r = await run<{ title: string; text: string }>('chat', 'account/chat', { id: a.id })
    if (r) save(`${a.name} - ${r.title}.md`, r.text)
  }
  async function handoff() {
    const goal = others.find((x) => x.id === to) ?? others[0]
    if (await run('handoff', 'account/handoff', { from: a.id, to: goal.id, wish })) { wish = ''; say(`Sudah ditulis di kotak pesan ${goal.name}. Periksa lalu kirim`); show(goal.id) }
  }

  async function remove() {
    busy = true
    const name = a.name
    if (await ask('account/remove', { id: a.id })) { say(`${name} dihapus dari komputer ini`); onclose() }
    busy = false
    removing?.close()
  }
</script>

<aside>
  <div class="head">
    <input id="nama" aria-label="Nama akun" value={a.name} maxlength="40" onchange={(e) => ask('account/change', { id: a.id, name: e.currentTarget.value })} onkeydown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    <button class="bare" onclick={onclose}>Tutup panel</button>
  </div>
  <p><span class="state {s.tone}">{s.text}</span></p>

  <div class="pair">
    <button disabled={a.phase === 'opening'} onclick={() => ask('account/open', { id: a.id })}>Jendela Chrome</button>
    {#if a.phase === 'awake' && a.window}<button onclick={() => ask('account/rest', { id: a.id })}>Istirahatkan</button>{/if}
    {#if a.phase !== 'closed' && !a.hidden}<button onclick={() => ask('account/close', { id: a.id })}>Tutup</button>{/if}
  </div>

  <label class="row"><span><b>Auto approve</b><small>Semua izin disetujui sendiri, juga saat akunnya tertutup</small></span>
    <input class="switch" type="checkbox" role="switch" checked={a.autoApprove} onchange={(e) => ask('account/change', { id: a.id, autoApprove: e.currentTarget.checked })} /></label>

  <div class="row"><span><b>Extension Muse</b><small>{a.extension ? 'Terpasang di jendela Chrome akun ini' : 'Dipasang di jendela Chrome akun ini, bukan di panel'}</small></span>
    <button disabled={!!working} onclick={extension}>{working === 'extension' ? 'Membuka' : a.extension ? 'Buka' : 'Pasang'}</button></div>

  <div class="row"><span><b>Kuota</b>
    {#if a.usage}<small>{[a.usage.plan, a.usage.weekly !== undefined && `${a.usage.weekly}% terpakai`, a.usage.reset && `reset ${a.usage.reset}`, a.usage.extra && `${a.usage.extra} token tambahan`].filter(Boolean).join(', ')}. Dicek {when(a.usage.at)}</small>
    {:else}<small>Dibaca sendiri sebentar lagi</small>{/if}</span>
    <button disabled={a.measuring} onclick={() => ask('account/usage', { id: a.id })}>{a.measuring ? 'Membaca' : 'Perbarui'}</button></div>

  {#if history.length > 1}<div class="past" role="img" aria-label="Kuota terpakai, {history.length} pemeriksaan terakhir">{#each history as h}<i title="{when(h.at)}: {h.weekly}%" style:height="{Math.max(4, h.weekly!)}%"></i>{/each}</div>{/if}

  <div class="row"><span><b>Percakapan</b><small>Yang sedang terbuka di akun ini</small></span><button disabled={!!working} onclick={saveChat}>{working === 'chat' ? 'Membaca' : 'Simpan'}</button></div>
  {#if others.length}<details class="row block"><summary><b>Lanjutkan di akun lain</b></summary>
    <div class="stack"><select id="ke-akun" aria-label="Akun tujuan" value={others.some((x) => x.id === to) ? to : others[0].id} onchange={(e) => (to = e.currentTarget.value)}>{#each others as o}<option value={o.id}>{o.name}{o.usage?.weekly !== undefined ? `, ${o.usage.weekly}% terpakai` : ''}</option>{/each}</select>
      <input id="ke-pesan" aria-label="Permintaan berikutnya" placeholder="Yang harus dikerjakan berikutnya" bind:value={wish} />
      <button disabled={!!working} onclick={handoff}>{working === 'handoff' ? 'Memindahkan' : 'Pindahkan'}</button></div></details>{/if}

  <div class="row"><span><b>Proxy</b><small>{a.proxy ?? 'Tidak dipakai'}</small></span><span class="pair">
    {#if a.proxy}<button disabled={!!working} onclick={testProxy}>{working === 'test' ? 'Mengetes' : 'Tes'}</button>{/if}<button onclick={() => (proxying = !proxying)}>{a.proxy ? 'Ubah' : 'Isi'}</button></span></div>
  {#if proxying}<div class="stack"><input id="proxy" aria-label="Alamat proxy" autocomplete="off" placeholder="socks5://user:sandi@host:port" bind:value={address} />
    <small>http, https, atau socks5. Jendela akun ini ditutup dulu saat disimpan</small>
    <span class="pair"><button class="main" disabled={!address.trim() || !!working} onclick={() => setProxy(address)}>{working === 'proxy' ? 'Memasang' : 'Pasang'}</button>{#if a.proxy}<button disabled={!!working} onclick={() => setProxy(null)}>Lepas proxy</button>{/if}</span></div>{/if}
  <div class="row"><label for="zona"><b>Zona waktu</b></label><select id="zona" value={a.timezone ?? ''} onchange={(e) => ask('account/change', { id: a.id, timezone: e.currentTarget.value })}><option value="">Ikuti komputer</option>{#each ZONES as z}<option>{z}</option>{/each}</select></div>
  {#if data.settings.teams.length}<div class="row"><label for="kelompok"><b>Kelompok</b></label><select id="kelompok" value={a.team ?? ''} onchange={(e) => ask('account/change', { id: a.id, team: e.currentTarget.value })}><option value="">Tanpa kelompok</option>{#each data.settings.teams as t}<option>{t}</option>{/each}</select></div>{/if}
  <div class="row"><label for="label"><b>Label</b></label><input id="label" class="tags" placeholder="kerja, utama" value={(a.tags ?? []).join(', ')} onchange={(e) => ask('account/change', { id: a.id, tags: e.currentTarget.value.split(',') })} /></div>
  <label class="row"><b>Sematkan di atas</b><input class="switch" type="checkbox" role="switch" checked={!!a.pinned} onchange={(e) => ask('account/change', { id: a.id, pinned: e.currentTarget.checked })} /></label>

  <div class="row"><span><b>Cookie login</b><small>Bisa diimpor lagi ke KKCM di HP</small></span><button onclick={() => saveCookies([a.id], a.name)}>Ekspor</button></div>

  <div class="row"><b>Warna</b><span class="colors">
    {#each COLORS as c}<button aria-label="Warna {c}" aria-pressed={a.color === c} style:background={c} onclick={() => ask('account/change', { id: a.id, color: c })}></button>{/each}</span></div>

  <div class="row"><b>Urutan</b><span class="pair">
    <button disabled={at === 0} onclick={() => ask('account/move', { id: a.id, to: at - 1 })}>Naik</button>
    <button disabled={at === data.accounts.length - 1} onclick={() => ask('account/move', { id: a.id, to: at + 1 })}>Turun</button></span></div>

  {#if log.length}
    <h2>Aktivitas terakhir</h2>
    <ul>{#each log as e}<li title={e.detail}><time class="soft">{when(e.at)}</time><span class={{ bad: e.kind === 'error' }}>{e.text}{#if e.detail}<small>{e.detail}</small>{/if}</span></li>{/each}</ul>
  {/if}
  <button class="bare danger" onclick={() => removing.showModal()}>Hapus akun</button>
</aside>

<dialog bind:this={removing}>
  <div class="ask">
    <h2>Hapus {a.name}?</h2>
    <p class="soft">Login dan extension akun ini dihapus dari komputer. Akun Muse Anda sendiri dan login di HP tidak berubah.</p>
    <div class="pair"><button class="main" disabled={busy} onclick={remove}>{busy ? 'Menghapus' : 'Hapus akun'}</button><button onclick={() => removing.close()}>Batal</button></div>
  </div>
</dialog>

<style>
  aside { padding: 22px 20px 32px; border-left: 1px solid var(--line); background: var(--side) }
  .head { display: flex; gap: 6px; margin: 0 0 8px -11px }
  .head input { font-size: 18px; font-weight: 650; border-color: transparent; background: none }
  .head input:hover, .head input:focus { border-color: var(--edge) }
  .pair { display: flex; flex-wrap: wrap; gap: 8px }
  aside > .pair { margin: 16px 0 }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 0; border-top: 1px solid var(--line) }
  .row select, .tags { width: 170px !important; flex: none } .block { display: block } .block summary { cursor: pointer }
  .stack { display: grid; gap: 8px; padding: 4px 0 14px } .stack button { justify-self: start } .block .stack { padding-bottom: 2px; margin-top: 10px } .block .stack select { width: 100% !important }
  .past { display: flex; align-items: end; gap: 2px; height: 44px; margin-bottom: 12px; border-bottom: 1px solid var(--edge) } .past i { flex: 1; max-width: 14px; background: var(--soft); border-radius: 2px 2px 0 0 }
  .row b { font-weight: 600 }
  .switch, .row > button { flex: none }
  small { display: block; font-size: 13px; color: var(--soft); overflow-wrap: anywhere }
  .colors { display: flex; flex-wrap: wrap; justify-content: end; gap: 6px }
  .colors button { width: 22px; min-height: 22px; padding: 0; border: 0 }
  .colors button[aria-pressed='true'] { outline: 2px solid var(--ink); outline-offset: 2px }
  h2 { padding-top: 16px; border-top: 1px solid var(--line) }
  ul { list-style: none; margin: 8px 0 16px; padding: 0 }
  li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; padding: 5px 0 }
  li small { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden }
  .bad { color: var(--bad) }
  .danger { margin-left: -9px }
  .ask { display: grid; gap: 14px; padding: 22px }
  dialog { width: min(420px, calc(100vw - 32px)) }
  @media (max-width: 860px) { aside { position: fixed; inset: 0 0 0 auto; width: min(380px, 100vw); overflow: auto; z-index: 2; box-shadow: 0 0 40px rgb(0 0 0 / .2) } }
</style>
