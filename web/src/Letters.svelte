<script lang="ts">
  import { when, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const SAYS = { queued: 'Antre', sending: 'Mengirim', sent: 'Terkirim', working: 'Dikerjakan', stalled: 'Macet', replied: 'Dibalas', failed: 'Gagal', unsure: 'Belum pasti', cancelled: 'Dihentikan' }
  const BAD = ['stalled', 'failed', 'unsure']
  const nameOf = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? 'Akun terhapus'
  const clock = (at: number) => new Date(at).toLocaleTimeString('id-ID')
</script>

{#each data.letters.toReversed() as l (l.id)}
  <details><summary><span class="what"><b>{nameOf(l.by)} ke {nameOf(l.account)}</b><small>{l.title}</small></span><span class={['is', { bad: BAD.includes(l.state) }]}>{SAYS[l.state]}<small>{when(l.changed)}</small></span></summary>
    <ol>{#each l.log as [state, at]}<li>{clock(at)} {SAYS[state]}</li>{/each}</ol>
    {#if l.doing}<p>Sedang: {l.doing}</p>{/if}
    {#if l.why}<p>{l.why}</p>{/if}
    {#if l.got}<p>Balasan {l.got.chars.toLocaleString('id-ID')} huruf{l.got.files.length ? `, berkas ${l.got.files.join(', ')}` : ''}</p>{/if}
    <p class="id">{l.id}{l.room ? `, ruang ${l.room}` : ''}</p>
  </details>
{:else}<p class="soft">Belum ada pesan. Yang dikirim asisten ke akun lain tampil di sini, lengkap dengan jalannya.</p>{/each}

<style>
  details { border-top: 1px solid var(--line) } summary { display: flex; justify-content: space-between; gap: 20px; padding: 10px 0; cursor: pointer }
  .what { min-width: 0 } .what small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap } b { font-weight: 600 }
  small { display: block; font-size: 13px; color: var(--soft); font-weight: 400 } .is { flex: none; text-align: right; font-weight: 600 } .bad { color: var(--bad) }
  ol { margin: 0 0 6px; padding: 0; list-style: none; font-size: 13px } p { margin: 0 0 6px; font-size: 13px; overflow-wrap: anywhere } .id { color: var(--soft) }
</style>
