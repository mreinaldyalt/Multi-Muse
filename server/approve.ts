type Card = { id: string; text: string; detail: string }
type Scan = { cards: Card[] }
type Click = { ok: boolean; how?: 'expand' | 'always' | 'once' }

export type Page = {
  run: (step: 'scan' | 'click', args: object) => Promise<unknown>
  active: () => boolean
  note: (text: string, detail: string) => void
}

const STABLE_MS = 2000
const WINDOW_MS = 600_000
const MAX_PER_WINDOW = 20
const EXPAND_PAUSE_MS = 30_000

/**
 * Approves permission cards. A card is only acted on once two looks showed the same text, because a
 * reply still being written may not say everything yet; and a runaway loop of cards is cut off.
 */
export class Approver {
  private pending = new Map<string, { content: string; at: number }>()
  private done = new Set<string>()
  private clicks: number[] = []
  private expandedAt = 0

  reset() { this.pending.clear() }

  /** Looks once, approves what is due, and says whether a card is still waiting for the user. */
  async scan(page: Page): Promise<boolean> {
    const result = await page.run('scan', {}) as Scan | null
    const cards = result?.cards ?? []
    if (!page.active()) { this.pending.clear(); return cards.length > 0 }
    const now = Date.now()
    let waiting = false
    for (const card of cards) {
      const content = card.text + '\n' + card.detail
      const seen = this.pending.get(card.id)
      if (seen?.content !== content) this.pending.set(card.id, { content, at: now })
      else if (now - seen.at >= STABLE_MS) { if (!await this.decide(page, card, now)) waiting = true; continue }
      waiting = true
    }
    const present = new Set(cards.map((c) => c.id))
    for (const id of this.pending.keys()) if (!present.has(id)) this.pending.delete(id)
    return waiting
  }

  private async decide(page: Page, card: Card, now: number): Promise<boolean> {
    const key = card.id + card.text
    if (this.done.has(key)) return false
    this.clicks = this.clicks.filter((at) => now - at < WINDOW_MS)
    if (this.clicks.length >= MAX_PER_WINDOW) {
      this.done.add(key)
      page.note('Dilewati: sudah 20 izin dalam 10 menit', card.text.slice(0, 600))
      return false
    }
    // "Always allow" hides behind a small arrow; it is opened once, then "Allow once" is enough.
    const expand = now - this.expandedAt > EXPAND_PAUSE_MS
    const result = await page.run('click', { ...card, always: true, expand }) as Click | null
    if (result?.how === 'expand') {
      this.expandedAt = now
      this.pending.delete(card.id)
      return false
    }
    if (!result?.ok) return false
    this.done.add(key)
    this.clicks.push(now)
    page.note(result.how === 'always' ? 'Disetujui untuk seterusnya' : 'Disetujui', card.text.slice(0, 600))
    return true
  }
}
