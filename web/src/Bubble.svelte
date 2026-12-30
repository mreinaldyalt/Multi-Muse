<script lang="ts">
  import { ask, reveal, type Snapshot } from './panel.svelte.ts'

  /** Opens the chat of an assistant from anywhere; can be dragged out of the way. */
  let { data }: { data: Snapshot } = $props()
  const SIZE = 52, EDGE = 12
  const rows = $derived(data.assistants.flatMap((s) => { const a = data.accounts.find((x) => x.id === s.account); return a ? [{ id: a.id, name: a.name, color: a.color, job: s.job, open: s.open }] : [] }))
  // Chats that are open have their own window; the button is back once one is closed.
  const closed = $derived(rows.filter((r) => !r.open))
  let at = $state<{ right: number; bottom: number }>(JSON.parse(localStorage.getItem('gelembung') ?? '{"right":24,"bottom":120}'))
  let wide = $state(innerWidth), high = $state(innerHeight), menu = $state(false), opening = $state('')
  const right = $derived(Math.max(EDGE, Math.min(at.right, wide - SIZE - EDGE))), bottom = $derived(Math.max(EDGE, Math.min(at.bottom, high - SIZE - EDGE)))
  let from: { x: number; y: number; right: number; bottom: number } | null = null, moved = false

  function down(e: PointerEvent) {
    if (e.button) return
    from = { x: e.clientX, y: e.clientY, right, bottom }
    moved = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!from) return
    const x = e.clientX - from.x, y = e.clientY - from.y
    if (!moved && Math.hypot(x, y) < 5) return
    moved = true
    menu = false
    at = { right: from.right - x, bottom: from.bottom - y }
  }
  function up() {
    if (from && moved) { at = { right, bottom }; localStorage.setItem('gelembung', JSON.stringify(at)) }
    from = null
  }
  function click() {
    if (moved) { moved = false; return }
    if (rows.length === 1) void open(rows[0].id)
    else menu = !menu
  }
  async function open(id: string) {
    menu = false
    opening = id
    await ask('assistant/open', { id })
    opening = ''
  }
  $effect(() => { void [right, bottom, menu, closed.length, rows.length]; reveal() })
</script>

<svelte:window bind:innerWidth={wide} bind:innerHeight={high} onkeydown={(e) => { if (e.key === 'Escape') menu = false }} onpointerdown={(e) => { if (menu && !(e.target as Element).closest('.chat')) menu = false }} onblur={() => (menu = false)} />

{#if closed.length}
  <div class="chat">
    {#if menu}
      <ul data-over="10" style:right="{right}px" style={bottom > high / 2 ? `top:${high - bottom + 8}px` : `bottom:${bottom + SIZE + 8}px`}>
        {#each rows as r (r.id)}<li><button onclick={() => open(r.id)}><i style:background={r.color}></i><span><b>{r.name}</b>{#if r.job || r.open}<small>{[r.job, r.open && 'sedang terbuka'].filter(Boolean).join(', ')}</small>{/if}</span></button></li>{/each}
      </ul>
    {/if}
    <button class="ball" data-over={SIZE / 2} class:busy={!!opening} style:right="{right}px" style:bottom="{bottom}px" aria-label={rows.length === 1 ? `Chat asisten ${rows[0].name}` : 'Chat asisten'} title="Chat asisten. Geser untuk memindahkan"
      aria-expanded={rows.length > 1 ? menu : undefined} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onclick={click}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H11l-5 4v-4H4z" /></svg></button>
  </div>
{/if}

<style>
  .ball { position: fixed; z-index: 4; width: 52px; height: 52px; padding: 0; border-radius: 50%; border: 1px solid var(--edge); background: var(--ink); color: var(--bg); touch-action: none; cursor: grab }
  .ball:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 86%, var(--bg)) } .ball:active { cursor: grabbing } .busy svg { opacity: .45 }
  ul { position: fixed; z-index: 4; width: 240px; max-height: 45vh; overflow-y: auto; margin: 0; padding: 6px; list-style: none; border: 1px solid var(--edge); border-radius: 10px; background: var(--bg) }
  li button { width: 100%; min-height: 46px; justify-content: flex-start; gap: 10px; padding: 5px 10px; border: 0; text-align: left } i { flex: none; width: 10px; height: 10px; border-radius: 50% }
  b { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis } small { display: block; font-size: 12.5px; font-weight: 400; color: var(--soft); overflow: hidden; text-overflow: ellipsis }
</style>
