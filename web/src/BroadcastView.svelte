<script lang="ts">
  import { ask, say, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const WORDS = { queued: 'Menunggu', sending: 'Mengirim', sent: 'Terkirim', failed: 'Gagal', unsure: 'Belum pasti', cancelled: 'Dibatalkan' }
  const TONES = { queued: 'calm', sending: 'calm', sent: 'live', failed: 'bad', unsure: 'wait', cancelled: 'off' }
  const LIMIT = 20 * 1048576

  let text = $state(localStorage.getItem('draf') ?? '')
  /** The groups it goes to; none means every account. An empty name stands for accounts without a group. */
  let aim = $state<string[]>([])
  let off = $state<string[]>([])
  let picked = $state<string[]>([])
  let packing = $state(false)
  const teams = $derived(data.settings.teams.filter((t) => data.accounts.some((a) => a.teams?.includes(t))))
  const aimed = $derived(aim.filter((t) => !t || teams.includes(t)))
  const listed = $derived(aimed.length ? data.accounts.filter((a) => (a.teams ?? ['']).some((t) => aimed.includes(t))) : data.accounts)
  const able = $derived(listed.filter((a) => (a.login !== 'out' && a.login !== 'blocked') || a.pendingImport))
  const to = $derived(able.filter((a) => !off.includes(a.id)))
  const files = $derived(data.files.filter((f) => picked.includes(f.id)))
  const job = $derived(data.broadcast)
  const failed = $derived(job && !job.running ? job.items.filter((i) => i.state === 'failed') : [])
  $effect(() => localStorage.setItem('draf', text))

  function pick(team: string | null) {
    aim = team === null ? [] : aimed.includes(team) ? aimed.filter((t) => t !== team) : [...aimed, team]
    off = []
  }
  async function attach(list: FileList | null) {
    packing = true
    for (const f of list ?? []) {
      if (f.size > LIMIT) { say(`${f.name} lebih dari 20 MB`, true); continue }
      const packed = await new Promise<string>((done, fail) => {
        const r = new FileReader()
        r.onload = () => done(String(r.result).split(',')[1] ?? '')
        r.onerror = () => fail(r.error)
        r.readAsDataURL(f)
      }).catch(() => { say(`${f.name} tidak bisa dibaca`, true); return null })
      const kept = packed === null ? null : await ask<{ id: string }>('file/add', { name: f.name, type: f.type, data: packed })
      if (kept) picked = [...picked, kept.id].slice(-5)
    }
    packing = false
  }
  async function start(ids: string[], message: string, fileIds: string[]) {
    if (await ask('broadcast/start', { ids, text: message, files: fileIds }) && job?.running) say('Masuk antrean, dikirim setelah yang ini selesai')
  }
  function again() {
    const ids = job!.files.map((name) => data.files.find((f) => f.name === name)?.id)
    if (ids.some((id) => !id)) return say('Lampirannya sudah dihapus', true)
    void start(failed.map((i) => i.id), job!.text, ids as string[])
  }
  const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
  const result = (id: string) => job?.items.find((i) => i.id === id)
</script>

<section class="view">
  <h1>Broadcast</h1>
  <div class="columns">
    <div class="write">
      <textarea id="pesan" rows="9" placeholder="Tulis pesan untuk Muse" aria-label="Pesan" bind:value={text}></textarea>
      <div class="send">
        <label class="attach"><input id="lampiran" type="file" multiple disabled={packing} onchange={(e) => { void attach(e.currentTarget.files); e.currentTarget.value = '' }} />{packing ? 'Menyimpan berkas' : 'Lampirkan gambar atau berkas'}</label></div>
      {#if data.files.length}<ul class="files">{#each data.files.toReversed() as f (f.id)}
        <li><label><input type="checkbox" checked={picked.includes(f.id)} disabled={!picked.includes(f.id) && files.length >= 5} onchange={(e) => (picked = e.currentTarget.checked ? [...picked, f.id] : picked.filter((x) => x !== f.id))} /><span>{f.name}</span></label><span class="soft">{f.from ? `dari ${f.from}, ` : ''}{size(f.size)}</span>
          <button class="bare" aria-label="Simpan {f.name} ke folder unduhan" onclick={() => ask('file/save', { id: f.id })}>Simpan</button>
          <button class="bare" aria-label="Hapus {f.name}" onclick={() => ask('file/remove', { id: f.id })}>Hapus</button></li>{/each}</ul>
        <p class="soft">Asisten bisa mengirim atau mengunggah berkas ini kalau Anda minta. Berkas lain di komputer tidak bisa ia lihat.</p>{/if}
      <div class="send">
        <button class="main" disabled={!text.trim() || !to.length || packing} onclick={() => start(to.map((a) => a.id), text, files.map((f) => f.id))}>Kirim ke {to.length} akun{files.length ? `, ${files.length} lampiran` : ''}</button>
        {#if job?.running}<button onclick={() => ask('broadcast/cancel')}>Hentikan</button><span class="soft">{job.items.filter((i) => i.state === 'sent').length} dari {job.items.length} terkirim{data.waiting ? `, ${data.waiting} broadcast menunggu` : ''}</span>
        {:else if failed.length}<button onclick={again}>Ulangi {failed.length} yang gagal</button>{/if}
      </div>
    </div>
    <div>
      {#if teams.length}<div class="aim" role="group" aria-label="Kirim ke kelompok">
        <button aria-pressed={!aimed.length} onclick={() => pick(null)}>Semua</button>
        {#each teams as t}<button aria-pressed={aimed.includes(t)} onclick={() => pick(t)}>{t} <span>{data.accounts.filter((a) => a.teams?.includes(t)).length}</span></button>{/each}
        {#if data.accounts.some((a) => !a.teams)}<button aria-pressed={aimed.includes('')} onclick={() => pick('')}>Tanpa kelompok</button>{/if}</div>{/if}
      <label class="all"><input type="checkbox" checked={to.length === able.length && able.length > 0} indeterminate={to.length > 0 && to.length < able.length}
        onchange={(e) => (off = e.currentTarget.checked ? [] : able.map((a) => a.id))} />Pilih semua</label>
      <ul>
        {#each listed as a (a.id)}
          {@const r = result(a.id)}
          {@const usable = able.includes(a)}
          <li><label><input type="checkbox" disabled={!usable} checked={usable && !off.includes(a.id)}
              onchange={(e) => (off = e.currentTarget.checked ? off.filter((x) => x !== a.id) : [...off, a.id])} /><i style:background={a.color}></i><span>{a.name}</span></label>
            {#if r}<span class="state {TONES[r.state]}">{WORDS[r.state]}</span>{#if r.reason}<small>{r.reason}</small>{/if}
            {:else if !usable}<span class="state bad">{a.login === 'blocked' ? 'Dibatasi Meta' : 'Perlu login'}</span>{/if}</li>
        {:else}<li class="soft">Belum ada akun</li>{/each}
      </ul>
    </div>
  </div>
</section>

<style>
  .columns { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 36px; margin-top: 20px; max-width: 1100px }
  .write { display: grid; gap: 12px; align-content: start }
  textarea { padding: 12px 14px; font-size: 15px }
  .send { display: flex; flex-wrap: wrap; align-items: center; gap: 10px }
  .attach { color: var(--soft); text-decoration: underline; text-underline-offset: 3px } .attach:focus-within { outline: 2px solid var(--ink) } .attach input { position: absolute; width: 1px; height: 1px; opacity: 0 }
  .files { max-height: 210px; overflow: auto } .files li { min-height: 38px; padding: 2px 0; flex-wrap: nowrap } .files label { flex: 1; font-weight: 500 } .files label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .aim { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px } .aim button[aria-pressed='true'] { background: var(--ink); border-color: var(--ink); color: var(--bg) } .aim span { opacity: .65 }
  ul { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line) }
  li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 12px; min-height: 44px; padding: 6px 0; border-bottom: 1px solid var(--line) }
  label { display: flex; align-items: center; gap: 11px; font-weight: 550; cursor: pointer }
  .all { min-height: 40px }
  i { width: 10px; height: 10px; border-radius: 3px }
  small { width: 100%; padding-left: 48px; color: var(--soft); font-size: 13px }
  @media (max-width: 760px) { .columns { grid-template-columns: minmax(0, 1fr); gap: 24px } }
</style>
