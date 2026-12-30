<script lang="ts">
  import { ask, say, type ExtensionState, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const TEST = 'Pakai browser Chrome saya yang tersambung lewat ekstensi: buka id.wikipedia.org lalu sebutkan judul artikel pilihannya.'

  let chosen = $state(localStorage.getItem('extension') ?? '')
  let seen = $state<ExtensionState | null>(null)
  let working = $state('')
  const ready = $derived(data.accounts.filter((a) => a.extension))
  const a = $derived(data.accounts.find((x) => x.id === chosen) ?? ready[0] ?? data.accounts[0])
  const id = $derived(a?.id)
  const stamp = $derived(`${a?.phase} ${a?.window}`)
  $effect(() => { if (id) localStorage.setItem('extension', id) })
  // The side panel is the extension's own, so it is asked now and then instead of telling us.
  $effect(() => {
    void stamp
    if (!id) return
    const look = async () => { if (!document.hidden && !working) { const of = id, r = await ask<ExtensionState>('extension/state', { id: of }); if (r && of === id) seen = r } }
    seen = null
    void look()
    const timer = setInterval(look, 4000)
    return () => clearInterval(timer)
  })

  const steps = $derived(a ? [
    { done: a.extension, text: 'Extension terpasang', hint: 'Klik Pasang, lalu di Chrome klik Add to Chrome dan Add extension.' },
    { done: !!seen?.window, text: `Jendela Chrome ${a.name} terbuka`, hint: 'Harus tetap terbuka selama extension dipakai. Boleh diminimize.' },
    { done: !!seen?.side, text: 'Obrolan extension terbuka di sisi kanan', hint: 'Kalau muncul halaman How it works, klik Start chatting di sana.' },
    { done: !!seen?.browse, text: 'Muse boleh memakai browser', hint: 'Nyalakan Let Muse browse for you di panel samping Chrome.' },
  ] : [])
  const all = $derived(steps.length > 0 && steps.every((s) => s.done))

  async function talk() {
    working = 'buka'
    const r = await ask<ExtensionState>('extension/talk', { id })
    if (r) seen = r
    working = ''
  }
  async function install() {
    working = 'pasang'
    if (await ask('account/extension', { id })) say('Klik Add to Chrome di jendela yang baru terbuka')
    working = ''
  }
  const copy = () => navigator.clipboard.writeText(TEST).then(() => say('Pesan uji disalin. Tempel di obrolan extension'), () => say('Pesan tidak bisa disalin', true))
</script>

<section class="view">
  <h1>Asisten</h1>
  <p class="soft lead">Satu akun yang bisa Anda suruh mengatur akun lain. Chatnya Muse asli di jendela kecil yang selalu di depan, bisa digeser dan diminimize. Misalnya: sapa akun pertama, lalu suruh dia buka browser.</p>
  <div class="who"><label for="asisten-akun">Akun<select id="asisten-akun" value={data.assistant.account} onchange={(e) => ask('assistant/choose', { id: e.currentTarget.value })}><option value="" disabled>Pilih akun</option>{#each data.accounts as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</select></label>
    <button class="main" disabled={!data.accounts.some((x) => x.id === data.assistant.account)} onclick={() => ask('assistant/open')}>{data.assistant.open ? 'Tampilkan chat' : 'Buka chat'}</button></div>
  <p class="soft">Pertama kali, akun itu dikirimi satu pesan aturan. Setelah itu tidak ada pesan tambahan. Balasan akun lain tidak diteruskan ke asisten, kecuali Anda menanyakannya.</p>

  <h1 class="next">Extension Muse</h1>
  <p class="soft lead">Dengan extension, Muse di satu akun bisa membuka dan memakai situs web di jendela Chrome akun itu. Extension menolak alamat lokal, jadi Multi Muse sendiri tidak bisa dibukanya. Untuk mengatur akun lain, pakai asisten di atas.</p>

  {#if a}
    <div class="who">
      <label for="ekstensi-akun">Akun<select id="ekstensi-akun" value={a.id} onchange={(e) => (chosen = e.currentTarget.value)}>
        {#if ready.length}<optgroup label="Sudah terpasang">{#each ready as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</optgroup>{/if}
        <optgroup label="Belum terpasang">{#each data.accounts.filter((x) => !x.extension) as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</optgroup>
      </select></label>
      {#if a.extension}<button class="main" disabled={!!working} onclick={talk}>{working ? 'Membuka' : 'Buka obrolan extension'}</button>
      {:else}<button class="main" disabled={!!working} onclick={install}>{working ? 'Membuka' : 'Pasang extension'}</button>{/if}
      {#if seen?.window}<button disabled={!!working} onclick={() => ask('account/close', { id })}>Tutup jendelanya</button>{/if}
    </div>

    <h2>{all ? 'Siap dipakai' : 'Yang masih kurang'}</h2>
    <ol>{#each steps as s}<li class:done={s.done}><span class="state {s.done ? 'live' : 'off'}">{s.text}</span>{#if !s.done}<p class="soft">{s.hint}</p>{/if}</li>{/each}</ol>
    {#if seen?.says}<p class="soft">Kata extension: {seen.says}</p>{/if}

    <h2>Uji extension</h2>
    <p class="soft">Tempel pesan ini di obrolan akun itu. Tab baru akan terbuka di jendela Chrome-nya.</p>
    <div class="test"><p>{TEST}</p><button onclick={copy}>Salin</button></div>

    <p class="risk">Selama jendelanya terbuka dan izinnya menyala, Muse di {a.name} bisa memakai semua situs yang sudah login di jendela itu. Tutup kalau tidak dipakai.</p>
  {:else}<p class="soft">Impor akun dulu.</p>{/if}
</section>

<style>
  section { max-width: 760px }
  .next { margin-top: 44px }
  .lead { margin-top: 8px; max-width: 64ch }
  .who { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; margin: 22px 0 } .who label { display: grid; gap: 6px; font-weight: 600 } .who select { width: 220px; font-weight: 400 }
  h2 { margin: 28px 0 8px }
  ol { list-style: none; margin: 0 0 12px; padding: 0; border-top: 1px solid var(--line) }
  li { padding: 11px 0; border-bottom: 1px solid var(--line) } li .state { color: var(--ink); white-space: normal } li.done .state::before { background: var(--live) } li p { margin: 2px 0 0 16px }
  .test { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 10px; padding: 12px 14px; border-radius: 8px; background: var(--side) } .test button { flex: none }
  .risk { margin-top: 24px; color: var(--wait) }
</style>
