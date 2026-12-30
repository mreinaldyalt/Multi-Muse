<script lang="ts">
  import { ask, say, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const WORDS = { queued: 'Menunggu', sending: 'Mengirim', sent: 'Terkirim', failed: 'Gagal', unsure: 'Belum pasti', cancelled: 'Dibatalkan' }
  const TONES = { queued: 'calm', sending: 'calm', sent: 'live', failed: 'bad', unsure: 'wait', cancelled: 'off' }

  let text = $state(localStorage.getItem('draf') ?? '')
  let off = $state<string[]>([])
  const able = $derived(data.accounts.filter((a) => (a.login !== 'out' && a.login !== 'blocked') || a.pendingImport))
  const picked = $derived(able.filter((a) => !off.includes(a.id)))
  const job = $derived(data.broadcast)
  const failed = $derived(job && !job.running ? job.items.filter((i) => i.state === 'failed') : [])
  $effect(() => localStorage.setItem('draf', text))

  let file = $state<File | null>(null)
  let sentFile: File | null = null
  const LIMIT = 20 * 1048576
  async function start(ids: string[], message: string, f: File | null) {
    if (f && f.size > LIMIT) return say('Lampiran paling besar 20 MB', true)
    const packed = f && await new Promise<{ name: string; type: string; data: string }>((done, fail) => {
      const r = new FileReader()
      r.onload = () => done({ name: f.name, type: f.type, data: String(r.result).split(',')[1] ?? '' })
      r.onerror = () => fail(r.error)
      r.readAsDataURL(f)
    }).catch(() => { say('Lampirannya tidak bisa dibaca', true); return undefined })
    if (packed === undefined) return
    sentFile = f
    await ask('broadcast/start', { ids, text: message, file: packed ?? undefined })
  }
  const result = (id: string) => job?.items.find((i) => i.id === id)
</script>

<section class="view">
  <h1>Kirim satu pesan ke banyak akun</h1>
  <div class="columns">
    <div class="write">
      <textarea id="pesan" rows="9" placeholder="Tulis pesan untuk Muse" aria-label="Pesan" bind:value={text}></textarea>
      <div class="send">{#if file}<span class="file">{file.name}</span><button class="bare" onclick={() => (file = null)}>Lepas</button>
        {:else}<label class="attach"><input id="lampiran" type="file" onchange={(e) => (file = e.currentTarget.files?.[0] ?? null)} />Lampirkan berkas</label>{/if}</div>
      <div class="send">
        {#if job?.running}<button onclick={() => ask('broadcast/cancel')}>Hentikan</button><span class="soft">{job.items.filter((i) => i.state === 'sent').length} dari {job.items.length} terkirim</span>
        {:else}
          <button class="main" disabled={!text.trim() || !picked.length} onclick={() => start(picked.map((a) => a.id), text, file)}>Kirim ke {picked.length} akun</button>
          {#if failed.length && (!job!.file || sentFile?.name === job!.file)}<button onclick={() => start(failed.map((i) => i.id), job!.text, job!.file ? sentFile : null)}>Ulangi {failed.length} yang gagal</button>{/if}
        {/if}
      </div>
      <p class="soft">Akun yang tertutup dikirimi di latar tanpa membuka jendelanya. Yang berstatus Belum pasti tidak diulang otomatis supaya pesannya tidak dobel.</p>
    </div>
    <div>
      <label class="all"><input type="checkbox" checked={picked.length === able.length && able.length > 0} indeterminate={picked.length > 0 && picked.length < able.length}
        onchange={(e) => (off = e.currentTarget.checked ? [] : able.map((a) => a.id))} />Semua akun</label>
      <ul>
        {#each data.accounts as a (a.id)}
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
  .file { font-weight: 550; overflow-wrap: anywhere } .attach { color: var(--soft); text-decoration: underline; text-underline-offset: 3px } .attach:focus-within { outline: 2px solid var(--ink) } .attach input { position: absolute; width: 1px; height: 1px; opacity: 0 }
  ul { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line) }
  li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 12px; min-height: 44px; padding: 6px 0; border-bottom: 1px solid var(--line) }
  label { display: flex; align-items: center; gap: 11px; font-weight: 550; cursor: pointer }
  .all { min-height: 40px }
  i { width: 10px; height: 10px; border-radius: 3px }
  small { width: 100%; padding-left: 48px; color: var(--soft); font-size: 13px }
  @media (max-width: 760px) { .columns { grid-template-columns: minmax(0, 1fr); gap: 24px } }
</style>
