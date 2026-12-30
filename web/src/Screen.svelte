<script module lang="ts">
  /** The last picture of each account, shown at once when coming back to it. */
  const last = new Map<string, ImageBitmap>()
</script>

<script lang="ts">
  import { ask, say, type AccountView } from './panel.svelte.ts'

  type Tab = { id: string; title: string; main: boolean }
  let { account: a }: { account: AccountView } = $props()
  const id = a.id

  let box: HTMLDivElement, canvas: HTMLCanvasElement, keys: HTMLTextAreaElement, picker: HTMLInputElement
  let fresh = $state(false), problem = $state(''), cursor = $state('default'), words = $state(''), dropping = $state(false)
  let tabs = $state<Tab[]>([]), tab = $state('')
  let dialog = $state<{ kind: string; text: string; value?: string } | null>(null)
  let reply = $state('')
  let stop = new AbortController()
  let over = false

  // --- pictures in ---------------------------------------------------------------

  const FILM = { codec: 'avc1.640032', optimizeForLatency: true, hardwareAcceleration: 'no-preference' } as const
  const films = 'VideoDecoder' in window ? VideoDecoder.isConfigSupported(FILM).then((r) => r.supported === true, () => false) : Promise.resolve(false)
  let film: VideoDecoder | null = null, filmed = 0, broken = 0
  /** Every piece builds on the one before, so all of them go through, in order. */
  function play(whole: boolean, data: Uint8Array) {
    if (whole && film?.state !== 'configured') {
      film = new VideoDecoder({
        error: () => { film = null; broken++; stop.abort() },
        output: (frame) => {
          if (!over) {
            if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) { canvas.width = frame.displayWidth; canvas.height = frame.displayHeight }
            pen().drawImage(frame, 0, 0)
            fresh = true
          }
          frame.close()
        },
      })
      film.configure(FILM)
    }
    if (film?.state === 'configured') film.decode(new EncodedVideoChunk({ type: whole ? 'key' : 'delta', timestamp: ++filmed * 1000, data }))
  }
  const pen = () => canvas.getContext('2d', { alpha: false, desynchronized: true })!
  const view = () => ({ w: Math.round(box.clientWidth), h: Math.round(box.clientHeight), s: Math.min(2, devicePixelRatio) })
  function draw(picture: ImageBitmap) {
    if (canvas.width !== picture.width || canvas.height !== picture.height) { canvas.width = picture.width; canvas.height = picture.height }
    pen().drawImage(picture, 0, 0)
  }
  async function news(n: { tabs?: Tab[]; tab?: string; words?: string; cursor?: string; choose?: string; dialog?: typeof dialog }) {
    if (n.tabs) { tabs = n.tabs; tab = n.tab! }
    if (n.cursor) cursor = n.cursor
    if (n.words !== undefined) words = n.words
    if (n.dialog) { dialog = n.dialog; reply = n.dialog.value ?? '' }
    if (n.choose) {
      picker.multiple = n.choose === 'many'
      picker.click()
    }
  }
  async function watch() {
    while (!over) {
      stop = new AbortController()
      try {
        const v = view()
        const r = await fetch(`/api/screen?id=${id}&w=${v.w}&h=${v.h}&s=${v.s}&v=${await films && broken < 2 ? 1 : 0}`, { headers: { 'x-multi-muse': '1' }, signal: stop.signal })
        if (!r.ok) throw new Error((await r.json()).error)
        problem = ''
        const reader = r.body!.getReader()
        let have = new Uint8Array(0)
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          const joined = new Uint8Array(have.length + value.length)
          joined.set(have); joined.set(value, have.length)
          have = joined
          let picture: Uint8Array | null = null
          while (have.length >= 5) {
            const size = new DataView(have.buffer, have.byteOffset).getUint32(1, true)
            if (have.length < 5 + size) break
            const body = have.slice(5, 5 + size)
            if (have[0] === 1) picture = body // an older one still waiting is not worth drawing
            else if (have[0] >= 3) { picture = null; play(have[0] === 3, body) }
            else void news(JSON.parse(new TextDecoder().decode(body)))
            have = have.subarray(5 + size)
          }
          if (!picture || over) continue
          const drawn = await createImageBitmap(new Blob([picture as BlobPart], { type: 'image/jpeg' }))
          if (over) break
          draw(drawn)
          drawn.close()
          fresh = true
        }
      } catch (e) {
        if (over) return
        if (!(e instanceof TypeError)) problem = (e as Error).message
      }
      fresh = false
      if (film?.state === 'configured') film.close()
      film = null
      await new Promise((r) => setTimeout(r, 1200))
    }
  }

  // --- the user's hands out --------------------------------------------------------

  let queue: object[] = [], sending: Promise<void> | null = null
  const flush = () => (sending ??= send().finally(() => { sending = null }))
  async function send() {
    while (queue.length && !over) {
      const events = queue
      queue = []
      try {
        await fetch('/api/screen/input', { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify({ id, events }) })
      } catch { /* the picture stream says so when the program is gone */ }
    }
  }
  function push(e: { t: string; k?: string; [x: string]: unknown }) {
    const before = queue.at(-1) as typeof e | undefined
    // Only where the mouse is now matters, and turns of the wheel add up.
    if (e.k === 'mouseMoved' && before?.k === 'mouseMoved' && before.down === e.down) queue.pop()
    else if (e.k === 'mouseWheel' && before?.k === 'mouseWheel') { e.dx = Number(e.dx) + Number(before.dx); e.dy = Number(e.dy) + Number(before.dy); queue.pop() }
    queue.push(e)
    void flush()
  }
  const mods = (e: MouseEvent | KeyboardEvent) => (e.altKey ? 1 : 0) + (e.ctrlKey ? 2 : 0) + (e.metaKey ? 4 : 0) + (e.shiftKey ? 8 : 0)
  function mouse(k: string, e: PointerEvent | WheelEvent, extra: object = {}) {
    const r = box.getBoundingClientRect()
    push({ t: 'mouse', k, x: e.clientX - r.left, y: e.clientY - r.top, mod: mods(e), down: (e.buttons & 1) === 1, ...extra })
  }
  let clicks = { n: 0, at: 0, x: 0, y: 0 }
  function press(e: PointerEvent) {
    keys.focus({ preventScroll: true })
    e.preventDefault()
    if (e.button !== 0) return
    const again = e.timeStamp - clicks.at < 450 && Math.hypot(e.clientX - clicks.x, e.clientY - clicks.y) < 5
    clicks = { n: again ? (clicks.n % 3) + 1 : 1, at: e.timeStamp, x: e.clientX, y: e.clientY }
    try { keys.setPointerCapture(e.pointerId) } catch { /* made by a program, not a real pointer */ }
    mouse('mousePressed', e, { down: true, n: clicks.n })
  }
  function wheel(e: WheelEvent) {
    if (e.ctrlKey) return // the browser's own zoom
    e.preventDefault()
    const step = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? box.clientHeight : 1
    mouse('mouseWheel', e, { dx: e.deltaX * step, dy: e.deltaY * step })
  }

  const EDIT = new Set(['a', 'z', 'y', 'b', 'i', 'u', 'k', 'enter', 'backspace', 'delete', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'home', 'end'])
  const passes = (e: KeyboardEvent) => !e.isComposing && e.key !== 'Process' && e.key !== 'Dead' && e.key !== 'Unidentified' && !/^F\d+$/.test(e.key) && !(e.altKey && !e.ctrlKey) &&
    (!(e.ctrlKey || e.metaKey) || (e.getModifierState('AltGraph') && e.key.length === 1) || EDIT.has(e.key.toLowerCase()))
  async function key(e: KeyboardEvent) {
    const command = (e.ctrlKey || e.metaKey) && !e.altKey ? e.key.toLowerCase() : ''
    if ((command === 'c' || command === 'x') && !e.shiftKey) {
      e.preventDefault()
      await flush() // the click that made the selection may still be on its way
      const r = await ask<{ text: string }>('screen/copy', { id })
      if (!r?.text) return
      await navigator.clipboard.writeText(r.text).catch(() => say('Browser menolak menyalin teks', true))
      if (command === 'x') push({ t: 'key', k: 'rawKeyDown', key: 'Delete', code: 'Delete', vk: 46 })
      return
    }
    if (!passes(e)) return
    e.preventDefault()
    const typed = e.key.length === 1 && (!(e.ctrlKey || e.metaKey) || e.getModifierState('AltGraph'))
    const text = typed ? e.key : e.key === 'Enter' ? '\r' : ''
    push({ t: 'key', k: text ? 'keyDown' : 'rawKeyDown', key: e.key, code: e.code, vk: e.keyCode, mod: typed ? mods(e) & 8 : mods(e), text, rep: e.repeat })
  }
  function keyup(e: KeyboardEvent) {
    if (passes(e)) push({ t: 'key', k: 'keyUp', key: e.key, code: e.code, vk: e.keyCode, mod: mods(e) })
  }
  /** Text that did not come from single keys: composed letters, dictation, or another program typing. */
  function typed(e: Event) {
    if ((e as InputEvent).isComposing || !keys.value) return
    push({ t: 'text', text: keys.value })
    keys.value = ''
  }
  function paste(e: ClipboardEvent) {
    e.preventDefault()
    const files = [...(e.clipboardData?.files ?? [])]
    if (files.length) return void give(files, false)
    const text = e.clipboardData?.getData('text/plain')
    if (text) push({ t: 'text', text })
  }
  async function give(files: File[], asked: boolean) {
    if (files.reduce((n, f) => n + f.size, 0) > 20 * 1048576) return say('Berkas paling besar 20 MB', true)
    const packed = await Promise.all(files.map((f) => new Promise<object>((done) => {
      const r = new FileReader()
      r.onload = () => done({ name: f.name, type: f.type, data: String(r.result).split(',')[1] ?? '' })
      r.readAsDataURL(f)
    })))
    if (files.length) say('Berkas sedang dimasukkan')
    if (await ask('screen/files', { id, files: packed, asked }) && files.length) say(files.length > 1 ? `${files.length} berkas dimasukkan` : `${files[0].name} dimasukkan`)
  }
  async function answer(accept: boolean) {
    const text = dialog?.kind === 'prompt' ? reply : undefined
    dialog = null
    await ask('screen/answer', { id, accept, text })
    keys.focus()
  }

  $effect(() => {
    const kept = last.get(id)
    if (kept) draw(kept)
    void watch()
    keys.focus({ preventScroll: true })
    let wait: ReturnType<typeof setTimeout> | undefined, was = JSON.stringify(view())
    const shape = new ResizeObserver(() => {
      clearTimeout(wait)
      wait = setTimeout(() => {
        const now = view()
        if (JSON.stringify(now) === was || !now.w || !now.h) return
        was = JSON.stringify(now)
        if (fresh) void ask('screen/size', { id, ...now })
      }, 180)
    })
    shape.observe(box)
    const covered = () => { if (fresh) void fetch('/api/screen/away', { method: 'POST', headers: { 'x-multi-muse': '1' }, body: JSON.stringify({ id, away: document.hidden }) }).catch(() => {}) }
    document.addEventListener('visibilitychange', covered)
    keys.addEventListener('wheel', wheel, { passive: false })
    return () => {
      over = true
      document.removeEventListener('visibilitychange', covered)
      if (fresh) void createImageBitmap(canvas).then((kept) => {
        last.get(id)?.close()
        last.delete(id)
        last.set(id, kept)
        if (last.size > 8) { const [old] = last.keys(); last.get(old)?.close(); last.delete(old) }
      }, () => {})
      if (film?.state === 'configured') film.close()
      stop.abort(); shape.disconnect(); clearTimeout(wait) }
  })
</script>

{#if tabs.length > 1}
  <div class="tabs" role="tablist">{#each tabs as t (t.id)}<span class={{ on: t.id === tab }}><button role="tab" aria-selected={t.id === tab} onclick={() => ask('screen/tab', { id, tab: t.id })}>{t.main ? 'Muse' : t.title}</button>{#if !t.main}<button aria-label="Tutup {t.title}" onclick={() => ask('screen/tab', { id, tab: t.id, close: true })}>×</button>{/if}</span>{/each}</div>
{/if}
<div class="screen" bind:this={box}>
  <canvas bind:this={canvas} class={{ stale: !fresh }} aria-hidden="true"></canvas>
  <textarea bind:this={keys} aria-label="Layar Muse {a.name}. Klik dan ketik di sini diteruskan ke akun" spellcheck="false" autocomplete="off" autocapitalize="off" style:cursor
    onpointerdown={press} onpointermove={(e) => mouse('mouseMoved', e)} onpointerup={(e) => { if (e.button === 0) mouse('mouseReleased', e, { down: false, n: clicks.n }) }}
    oncontextmenu={(e) => e.preventDefault()} onkeydown={key} onkeyup={keyup} oninput={typed} oncompositionend={typed} onpaste={paste}
    ondragover={(e) => { e.preventDefault(); e.stopPropagation(); dropping = true }} ondragleave={() => (dropping = false)}
    ondrop={(e) => { e.preventDefault(); e.stopPropagation(); dropping = false; if (e.dataTransfer?.files.length) void give([...e.dataTransfer.files], false) }}></textarea>
  <div class="words" role="document" aria-label="Teks di layar Muse {a.name}">{words}</div>
  {#if !fresh}<p class="wait" role="status">{problem || (a.phase === 'opening' || a.measuring ? 'Menyiapkan akun' : 'Membuka Muse')}</p>{/if}
  {#if dropping}<p class="wait">Lepas untuk melampirkan</p>{/if}
  {#if dialog}<form class="dialog" onsubmit={(e) => { e.preventDefault(); void answer(true) }}><p>{dialog.text}</p>
    {#if dialog.kind === 'prompt'}<input id="jawaban" aria-label="Jawaban" bind:value={reply} />{/if}
    <div><button class="main">Oke</button>{#if dialog.kind !== 'alert'}<button type="button" onclick={() => answer(false)}>Batal</button>{/if}</div></form>{/if}
</div>
<input bind:this={picker} type="file" hidden onchange={() => { void give([...(picker.files ?? [])], true); picker.value = '' }} oncancel={() => ask('screen/files', { id, files: [], asked: true })} />

<style>
  .screen { position: relative; flex: 1; min-height: 0; overflow: hidden; background: var(--side) }
  canvas { position: absolute; inset: 0; width: 100%; height: 100% } canvas.stale { opacity: .45 }
  textarea { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; border: 0; border-radius: 0; opacity: 0; resize: none; font-size: 16px; touch-action: none }
  .screen:has(textarea:focus-visible)::after { content: ''; position: absolute; inset: 0; box-shadow: inset 0 0 0 1px var(--edge); pointer-events: none }
  /* Read by screen readers and by assistants that read pages, while the eye sees the picture. */
  .words { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: pre-wrap }
  .wait { position: absolute; left: 50%; top: 50%; translate: -50% -50%; padding: 9px 15px; border-radius: 7px; background: var(--ink); color: var(--bg); pointer-events: none; text-align: center }
  .dialog { position: absolute; left: 50%; top: 24px; translate: -50%; display: grid; gap: 12px; width: min(420px, calc(100% - 32px)); padding: 16px; border: 1px solid var(--edge); border-radius: 9px; background: var(--bg); box-shadow: 0 12px 40px rgb(0 0 0 / .25) } .dialog p { white-space: pre-wrap; overflow-wrap: anywhere } .dialog div { display: flex; gap: 8px }
  .tabs { display: flex; gap: 4px; padding: 6px 10px; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none }
  .tabs span { display: flex; flex: none; border-radius: 6px } .tabs .on { background: var(--hover) } .tabs button { min-height: 28px; max-width: 220px; padding: 0 9px; border: 0; background: none; overflow: hidden; text-overflow: ellipsis; justify-content: start }
</style>
