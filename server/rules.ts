import type { Pace, Usage } from './types.ts'

export type Signal = {
  found: boolean; composerPresent: boolean; composerClear: boolean; composerTextGone: boolean
  composerHasText: boolean; isLogin: boolean; sendState: string; url: string
}

/** Collects proof that a message left the box; one noisy look is never enough on its own. */
export class Proof {
  private clear = 0
  private found = 0
  private settled = 0

  add(s: Signal, startUrl: string): boolean {
    if (s.isLogin) { this.reset(); return false }
    this.clear = s.composerPresent && s.composerClear ? this.clear + 1 : 0
    this.found = s.found ? this.found + 1 : 0
    this.settled = s.composerPresent && s.composerTextGone && s.sendState !== 'enabled' ? this.settled + 1 : 0
    const moved = !!startUrl && !!s.url && s.url !== startUrl
    return (s.found && (s.composerClear || s.composerTextGone || moved)) || (s.composerClear && moved) ||
      (this.clear >= 2 && this.settled >= 2) || (this.found >= 2 && s.sendState !== 'enabled') || this.clear >= 3
  }

  reset() { this.clear = this.found = this.settled = 0 }
}

export const RESTS: Record<Pace, number> = { fast: 0, balanced: 90_000, light: 300_000 }
/** Long enough for the page to load and show a waiting card. */
export const LOOK_MS = 22_000

/** Hidden pages open at once, by how much memory is free. */
/** The user's own number counts, until so little is left that Windows itself would stall. */
export const slots = (freeMb: number, chosen = 0) => (chosen ? (freeMb < 500 ? 1 : chosen) : freeMb > 3000 ? 3 : freeMb > 1400 ? 2 : 1)
/** How many accounts may be looked at at once, next to other work out of sight. One place is always left for approving. */
export const lookersAllowed = (room: number, others: number, quiet: boolean, chosen = 0) => Math.max(1, Math.min(chosen || (quiet ? 4 : 2), room - others))
/** Enough for a waiting card to show once the chat is there. */
export const SETTLE_MS = 10_000
/** A Muse at work may ask again soon, so it is stayed with, but not for ever: others wait too. */
export const STAY_MS = 180_000
/** The same while others are due whose answers are waited for. */
export const TURN_MS = 25_000

/** `ahead`: how much longer it counts as having waited, next to others whose rest is over too. */
export type Resting = { id: string; restedAt: number; ahead?: number }
/** The account that has rested longest, if its rest is over. */
export function nextToLook(resting: Resting[], pace: Pace, now: number): string | null {
  const due = resting.filter((r) => now - r.restedAt >= RESTS[pace]).sort((a, b) => a.restedAt - (a.ahead ?? 0) - b.restedAt + (b.ahead ?? 0))
  return due[0]?.id ?? null
}

export function parseUsage(page: string, now: number): Usage | null {
  const heading = /^[ \t]*Usage[ \t]*$/m.exec(page)
  const body = page.slice(heading ? heading.index : Math.max(0, page.indexOf('Usage')))
  const extraAt = body.indexOf('Additional tokens')
  const main = extraAt < 0 ? body : body.slice(0, extraAt)
  const plan = /^[ \t]*([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,2}) plan(?![A-Za-z])/m.exec(main) ??
    /([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,2}) plan(?![A-Za-z])/.exec(main)
  const used = /(\d{1,3})\s*%\s*used/
  const weekly = used.exec(plan ? main.slice(plan.index + plan[0].length) : main) ?? used.exec(main)
  if (!plan && !weekly) return null
  const usage: Usage = { at: now }
  if (plan) usage.plan = plan[1].trim()
  if (weekly) usage.weekly = Math.min(100, Number(weekly[1]))
  const reset = /Weekly limit resets on([^\n]*)/.exec(body)?.[1].trim()
  if (reset) usage.reset = reset
  if (extraAt >= 0) {
    const block = body.slice(extraAt, extraAt + 300)
    const extraUsed = used.exec(block)
    if (extraUsed) usage.extraUsed = Math.min(100, Number(extraUsed[1]))
    const left = /\(\s*([^)]+?)\s+tokens left\s*\)/.exec(block)?.[1]
    if (left) usage.extra = left
  }
  return usage
}

/** A group's name as it is compared: "Grup Kerja" and "kerja" are the same one. */
export const teamKey = (name: string) => name.trim().replace(/^(grup|group|kelompok)\s+/i, '').toLowerCase()
