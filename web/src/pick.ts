type Named = { id: string; name: string }

/** The accounts whose name fits what is typed: one letter means names that start with it; the ones that start with it come first. */
export function find<T extends Named>(accounts: T[], typed: string): T[] {
  const want = typed.trim().toLowerCase()
  if (!want) return accounts
  const starts = accounts.filter((a) => a.name.toLowerCase().startsWith(want))
  return want.length < 2 ? starts : [...starts, ...accounts.filter((a) => !starts.includes(a) && a.name.toLowerCase().includes(want))]
}

/** Those picked and all that show, each once. */
export const addAll = (picked: string[], shown: Named[]): string[] => [...new Set([...picked, ...shown.map((a) => a.id)])]
