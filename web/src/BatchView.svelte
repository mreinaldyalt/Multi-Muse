<script lang="ts">
  import { ask, csv, save, when, type Batch, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const WORDS = { queued: 'Menunggu', working: 'Dikerjakan', done: 'Selesai', failed: 'Gagal', cancelled: 'Dibatalkan' }
  const TONES = { queued: 'calm', working: 'live', done: 'live', failed: 'bad', cancelled: 'off' }
  let job = $state<Batch | null>(null)
  let text = $state(''), split = $state('lines'), times = $state(5), strategy = $state('quota'), gap = $state(10)
  let off = $state<string[]>([])
  const rev = $derived(data.revs.batch)
  const able = $derived(data.accounts.filter((a) => a.login !== 'out' && a.login !== 'blocked'))
  const picked = $derived(able.filter((a) => !off.includes(a.id)))
  const count = $derived(!text.trim() ? 0 : split === 'repeat' ? times : text.split(split === 'lines' ? /\n/ : /\n\s*\n/).filter((x) => x.trim()).length)
  const done = $derived(job?.items.filter((i) => i.state === 'done').length ?? 0)
  const failed = $derived(job?.items.filter((i) => i.state === 'failed' || i.state === 'cancelled') ?? [])
  const name = (id?: string) => data.accounts.find((a) => a.id === id)?.name ?? ''
  $effect(() => { void rev; void ask<{ job: Batch | null }>('batch/get').then((r) => { if (r) job = r.job }) })

  const start = () => ask('batch/start', { text, split, times, ids: picked.map((a) => a.id), strategy, gap })
  const table = () => save('hasil-antrean.csv', csv([['No', 'Prompt', 'Akun', 'Hasil', 'Balasan'], ...job!.items.map((i, n) => [n + 1, i.prompt, name(i.account), WORDS[i.state], i.reply ?? i.reason ?? ''])]))
</script>

<section class="view">
  <h1>Bagikan banyak prompt ke beberapa akun</h1>
  <div class="columns">
    <div class="write">
      <textarea id="daftar" rows="9" aria-label="Daftar prompt" placeholder="Satu prompt per baris" bind:value={text}></textarea>
      <div class="options">
        <label for="pisah">Pisahkan<select id="pisah" bind:value={split}><option value="lines">Per baris</option><option value="paragraphs">Per paragraf</option><option value="repeat">Ulangi satu prompt</option></select></label>
        {#if split === 'repeat'}<label for="kali">Berapa kali<input id="kali" type="number" min="1" max="200" bind:value={times} /></label>{/if}
        <label for="pilih">Akun berikutnya<select id="pilih" bind:value={strategy}><option value="quota">Kuota paling longgar</option><option value="turns">Bergiliran</option></select></label>
        <label for="jeda">Jeda per akun (detik)<input id="jeda" type="number" min="0" max="600" bind:value={gap} /></label>
      </div>
      <div class="buttons">
        {#if job?.running}<button class="main" onclick={() => ask('batch/stop')}>Hentikan</button><span class="soft">{done} dari {job.items.length} selesai</span>
        {:else}<button class="main" disabled={!count || !picked.length || count > 200} onclick={start}>Jalankan {count} prompt</button>{/if}
      </div>
      <p class="soft">Setiap prompt dikerjakan satu akun sampai balasannya selesai, di latar. Akun yang kuotanya habis dilewati dan promptnya pindah ke akun lain.</p>
    </div>
    <details open={data.accounts.length <= 12}><summary>{picked.length} akun dipakai</summary>
      <label class="line"><input type="checkbox" checked={picked.length === able.length && able.length > 0} onchange={(e) => (off = e.currentTarget.checked ? [] : able.map((a) => a.id))} />Semua akun</label>
      <div class="accounts">{#each able as a (a.id)}<label class="line"><input type="checkbox" checked={!off.includes(a.id)} onchange={(e) => (off = e.currentTarget.checked ? off.filter((x) => x !== a.id) : [...off, a.id])} /><i style:background={a.color}></i><span>{a.name}</span>{#if a.usage?.weekly !== undefined}<small>{a.usage.weekly}%</small>{/if}</label>{/each}</div>
    </details>
  </div>
  {#if job}
    <div class="top"><h2>Hasil</h2><div class="buttons">
      {#if failed.length && !job.running}<button onclick={() => { text = failed.map((i) => i.prompt).join('\n\n'); split = 'paragraphs' }}>Isi ulang {failed.length} yang belum selesai</button>{/if}
      <button disabled={!done} onclick={table}>Simpan CSV</button></div></div>
    <ol>{#each job.items as i, n}
      <li><span class="soft">{n + 1}</span><div><p class="prompt">{i.prompt}</p>
        {#if i.reply}<details><summary>Lihat balasan</summary><p class="reply">{i.reply}</p></details>{/if}{#if i.reason}<small>{i.reason}</small>{/if}</div>
        <div class="end"><span class="state {TONES[i.state]}">{WORDS[i.state]}</span><small>{[name(i.account), i.at && when(i.at)].filter(Boolean).join(', ')}</small></div></li>
    {/each}</ol>
  {/if}
</section>

<style>
  section { max-width: 1160px }
  .columns { display: grid; grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr); gap: 36px; margin-top: 20px } .write { display: grid; gap: 14px; align-content: start }
  textarea { padding: 12px 14px; font-size: 15px }
  .options { display: flex; flex-wrap: wrap; gap: 14px } .options label { display: grid; gap: 5px; font-weight: 600; flex: 1 1 150px; max-width: 220px } .options select, .options input { font-weight: 400 }
  .buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 10px } summary { cursor: pointer; font-weight: 600 }
  .line { display: flex; align-items: center; gap: 10px; min-height: 34px; cursor: pointer } .accounts { max-height: 300px; overflow: auto } .line small { margin-left: auto; padding-right: 8px }
  i { width: 10px; height: 10px; border-radius: 3px; flex: none } small { display: block; color: var(--soft); font-size: 13px }
  .top { display: flex; align-items: center; justify-content: space-between; margin: 30px 0 8px }
  ol { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line) }
  li { display: grid; grid-template-columns: 30px minmax(0, 1fr) 170px; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--line) }
  .prompt, .reply { white-space: pre-wrap; overflow-wrap: anywhere; max-width: 78ch } .prompt { display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden }
  li summary { font-weight: 500; color: var(--soft); padding: 4px 0 } .reply { padding: 8px 12px; background: var(--side); border-radius: 6px }
  @media (max-width: 760px) { .columns { grid-template-columns: minmax(0, 1fr); gap: 20px } li { grid-template-columns: 24px minmax(0, 1fr) } .end { grid-column: 2 } }
</style>
