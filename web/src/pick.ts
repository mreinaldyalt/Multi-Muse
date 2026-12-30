type Named = { id: string; name: string }

/** The accounts whose name fits what is typed: one letter means names that start with it; the ones that start with it come first. */
export function find<T extends Named>(accounts: T[], typed: string): T[] {
  const want = typed.trim().toLowerCase()
  if (!want) return accounts
  const starts = accounts.filter((a) => a.name.toLowerCase().startsWith(want))
  return want.length < 2 ? starts : [...starts, ...accounts.filter((a) => !starts.includes(a) && a.name.toLowerCase().includes(want))]
}

/** Adds the accounts shown, as many as there is room for; `elsewhere` are the ones another assistant reads, which cost no room. */
export function addAll(picked: string[], shown: Named[], elsewhere: string[], most: number): { picked: string[]; left: number } {
  const next = [...picked], used = new Set([...elsewhere, ...picked])
  let left = 0
  for (const { id } of shown) {
    if (next.includes(id)) continue
    if (!used.has(id) && used.size >= most) { left++; continue }
    used.add(id)
    next.push(id)
  }
  return { picked: next, left }
}
