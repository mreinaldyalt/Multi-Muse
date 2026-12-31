<script lang="ts">
  import { ask, type LogEntry, type Snapshot } from './panel.svelte.ts'

  let { data }: { data: Snapshot } = $props()
  const KINDS = [['', 'Semua'], ['error', 'Masalah'], ['approve', 'Izin'], ['broadcast', 'Broadcast'], ['login', 'Login'], ['info', 'Lainnya']] as const
  const fits = (e: LogEntry, kind: string) => !kind || e.kind === kind || (kind === 'login' && e.kind === 'cookie')
  let kind = $state(''), who = $state('')
  const names = $derived(new Map(data.accounts.map((a) => [a.id, a])))
  const seen = $derived(data.accounts.filter((a) => data.log.some((e) => e.account === a.id)))
  const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }), date = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })
  const called = (at: number) => { const d = new Date(at).toDateString(); return d === new Date().toDateString() ? 'Hari ini' : d === new Date(Date.now() - 864e5).toDateString() ? 'Kemarin' : date.format(at) }
  // By day, and the same thing said several times in a row only once.
  const days = $derived.by(() => {
    const out: { day: string; rows: (LogEntry & { times: number })[] }[] = []
    for (const e of data.log.filter((e) => fits(e, kind) && (!who || e.account === who)).toReversed()) {
      const day = called(e.at)
      if (out.at(-1)?.day !== day) out.push({ day, rows: [] })
      const rows = out.at(-1)!.rows, last = rows.at(-1)
      if (last && last.account === e.account && last.text === e.text && last.detail === e.detail) last.times++
      else rows.push({ ...e, times: 1 })
    }
    return out
  })
</script>

<section class="view">
  <aside><h1>Aktivitas</h1>
    <div role="group" aria-label="Jenis aktivitas">{#each KINDS as [key, label]}{@const count = data.log.filter((e) => fits(e, key)).length}<button class="bare" aria-pressed={kind === key} onclick={() => (kind = key)}><i class={key}></i>{label}<span>{count}</span></button>{/each}</div>
    {#if seen.length}<select id="aktivitas-akun" aria-label="Akun" bind:value={who}><option value="">Semua akun</option>{#each seen as a}<option value={a.id}>{a.name}</option>{/each}</select>{/if}
    {#if data.log.length}<button onclick={() => ask('log/clear')}>Bersihkan</button>{/if}</aside>
  <div class="line">
    {#each days as d (d.day)}<h2>{d.day}</h2>
      <ol>{#each d.rows as e (e.at + e.text + e.account)}<li><time>{clock.format(e.at)}</time><i class={e.kind === 'cookie' ? 'login' : e.kind}></i>
        <div><p><b>{e.account ? names.get(e.account)?.name ?? 'Akun terhapus' : 'Program'}</b> <span class={{ bad: e.kind === 'error' }}>{e.text}</span>{#if e.times > 1}<span class="soft"> {e.times} kali</span>{/if}</p>
          {#if e.file}<button class="open" onclick={() => ask('download/show', { at: e.at })}>Tampilkan di folder</button>{/if}
          {#if e.detail}<details><summary>{e.detail}</summary></details>{/if}</div></li>{/each}</ol>
    {:else}<p class="soft">Belum ada catatan.</p>{/each}
  </div>
</section>

<style>
  section { display: grid; grid-template-columns: 190px minmax(0, 760px); gap: 44px; align-items: start }
  aside { position: sticky; top: 24px; display: grid; gap: 16px } aside div { display: grid } aside div button { justify-content: flex-start; color: var(--soft) } aside div span { margin-left: auto; font-weight: 400 } aside div button[aria-pressed='true'] { color: var(--ink); background: var(--hover) } aside > button { justify-self: start }
  i { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--edge) } i.approve { background: var(--live) } i.error { background: var(--bad) } i.broadcast { background: #2f6fde } i.login { background: var(--wait) }
  h2 { margin: 26px 0 10px } h2:first-child { margin-top: 4px }
  ol { list-style: none; margin: 0; padding: 0 } li { position: relative; display: grid; grid-template-columns: 44px 9px minmax(0, 1fr); gap: 14px; padding-bottom: 14px }
  li:not(:last-child)::before { content: ''; position: absolute; left: 62px; top: 14px; bottom: -7px; width: 1px; background: var(--line) }
  .open { margin-top: 6px }
  time { color: var(--soft); font-size: 13px; line-height: 20px } li > i { position: relative; margin-top: 6px } b { font-weight: 600 } .bad { color: var(--bad) }
  summary { list-style: none; cursor: pointer; color: var(--soft); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap } details[open] summary { white-space: pre-line; overflow-wrap: anywhere }
  @media (max-width: 760px) { section { grid-template-columns: minmax(0, 1fr); gap: 20px } aside { position: static } aside div { display: flex; flex-wrap: wrap } }
</style>
