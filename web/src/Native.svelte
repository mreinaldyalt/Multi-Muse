<script lang="ts">
  import { ask, reveal, type AccountView } from './panel.svelte.ts'

  /** Keeps a place free; the program lays the account's own Chrome window over it, or the browser's for 'web'. */
  let { account: a, id = a?.id ?? '' }: { account?: AccountView; id?: string } = $props()
  let box: HTMLDivElement
  let there = $state(false), problem = $state('')

  $effect(() => {
    let over = false, last = '', covered = false, busy = false, again = false, first = true
    async function lay() {
      if (over) return
      if (busy) { again = true; return }
      const open = !!document.querySelector('dialog[open]')
      if (open) {
        // Nothing of the page can be drawn above that window.
        if (!covered) { covered = true; last = ''; there = false; void ask('screen/leave', { id }) }
        return
      }
      covered = false
      const r = box.getBoundingClientRect()
      const spot = { x: r.left, y: r.top, w: r.width, h: r.height, scale: devicePixelRatio, innerW: innerWidth, innerH: innerHeight }
      if (JSON.stringify(spot) === last || r.width < 50 || r.height < 50) return
      busy = true
      try {
        const reply = await fetch('/api/screen/place', { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify({ id, ...spot, focus: first && document.hasFocus() }) })
        problem = reply.ok ? '' : (await reply.json()).error
        there = reply.ok
        if (reply.ok) reveal(true)
        if (reply.ok) { last = JSON.stringify(spot); first = false }
      } catch { there = false }
      busy = false
      if (again) { again = false; void lay() }
    }
    void lay()
    const shape = new ResizeObserver(() => void lay())
    shape.observe(box)
    const dialogs = new MutationObserver(() => void lay())
    dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    addEventListener('resize', lay)
    // Closed meanwhile, by memory saving or by hand: asked for again.
    const check = setInterval(() => { if (problem || (there && a?.phase === 'closed')) last = ''; void lay() }, 1500)
    return () => {
      over = true
      shape.disconnect(); dialogs.disconnect(); clearInterval(check); removeEventListener('resize', lay)
      // The next account covers this one at once, so nothing flashes in between.
      if (id === 'web' || (!location.hash.startsWith('#muse') && location.hash)) void ask('screen/leave', { id })
    }
  })
</script>

{#if a?.tabs}
  <div class="tabs" role="tablist">{#each a.tabs as t (t.id)}<span><button role="tab" onclick={() => ask('screen/tab', { id, tab: t.id })}>{t.main ? 'Muse' : t.title}</button>{#if !t.main}<button aria-label="Tutup {t.title}" onclick={() => ask('screen/tab', { id, tab: t.id, close: true })}>×</button>{/if}</span>{/each}</div>
{/if}
<div class="place" bind:this={box}>{#if !there}<p role="status">{problem || (!a ? 'Membuka halaman' : a.phase === 'opening' || a.measuring ? 'Menyiapkan akun' : 'Membuka Muse')}</p>{/if}</div>

<style>
  .place { flex: 1; min-height: 0; display: grid; place-content: center; background: var(--side); color: var(--soft) }
  .tabs { display: flex; gap: 4px; padding: 6px 10px; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none }
  .tabs span { display: flex; flex: none; border-radius: 6px; background: var(--hover) } .tabs button { min-height: 28px; max-width: 220px; padding: 0 9px; border: 0; background: none; overflow: hidden; text-overflow: ellipsis; justify-content: start }
</style>
