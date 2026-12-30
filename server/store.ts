import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Sealed, Vault } from './vault.ts'
import type { Account, Cookie, LogEntry, Settings, Usage } from './types.ts'

const DEFAULTS: Settings = { pace: 'balanced', sleepAfter: 10, theme: 'system', quotaEvery: 6, atOnce: 0, resume: true, updateDownload: true, updateRestart: false, updateNotify: true, teams: [] }
const KEPT = 300

/** Everything the program remembers, as plain files in the data folder. */
export class Store {
  readonly dir: string
  accounts: Account[]
  settings: Settings
  log: LogEntry[]
  private vault: Vault | null = null

  constructor(dir: string) {
    this.dir = dir
    for (const folder of ['import', 'jar', 'proxy', 'sampah']) mkdirSync(join(dir, folder), { recursive: true })
    const saved = this.read<{ accounts?: Account[]; settings?: Partial<Settings> }>('accounts.json') ?? {}
    this.accounts = saved.accounts ?? []
    this.settings = { ...DEFAULTS, ...saved.settings }
    this.log = this.readLog()
    this.settle()
  }

  private file(name: string) { return join(this.dir, name) }

  read<T>(name: string): T | null {
    const file = this.file(name)
    if (!existsSync(file)) return null
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as T
    } catch {
      // Never write over a file that could not be read: set it aside.
      renameSync(file, `${file}.rusak-${Date.now()}`)
      return null
    }
  }

  /** Written beside and moved into place, so a power cut cannot leave half a file. */
  write(name: string, value: unknown) {
    const file = this.file(name)
    writeFileSync(file + '.tmp', JSON.stringify(value, null, 2))
    renameSync(file + '.tmp', file)
  }

  /** Accounts from an earlier version, a backup or the bin: one group each back then, and perhaps one not known here. */
  private settle() {
    for (const a of this.accounts as (Account & { team?: string })[]) {
      if (a.team && !a.teams) a.teams = [a.team]
      delete a.team
      for (const t of a.teams ?? []) if (!this.settings.teams.includes(t)) this.settings.teams = [...this.settings.teams, t]
    }
  }

  /** A file of its own that is locked with the user's key. */
  locked<T extends object>(name: string): T | null {
    const value = this.read<T | Sealed>(name)
    if (!value || !('sealed' in value)) return value
    try { return this.vault?.unseal<T>(value) ?? null } catch { return null }
  }
  lock(name: string, value: object) { this.write(name, this.vault ? this.vault.seal(value) : value) }

  drop(name: string) { rmSync(this.file(name), { force: true }) }

  save() {
    this.settle()
    this.write('accounts.json', { accounts: this.accounts, settings: this.settings })
  }

  account(id: string) { return this.accounts.find((a) => a.id === id) }

  // An account's login is kept in two places. "import" is newer than its Chrome profile and is put in when a
  // window opens; "jar" is a copy of what the profile holds, for looking at the account without a window.
  private secret<T extends object>(folder: 'import' | 'jar' | 'proxy' | 'sampah', id: string): T | null {
    const value = this.read<T | Sealed>(join(folder, id + '.json'))
    if (!value || !('sealed' in value)) return value
    try { return this.vault?.unseal<T>(value) ?? null } catch { return null }
  }
  private keep(folder: 'import' | 'jar' | 'proxy' | 'sampah', id: string, value: object) {
    this.write(join(folder, id + '.json'), this.vault ? this.vault.seal(value) : value)
  }
  pending(id: string) { return this.secret<Cookie[]>('import', id) }
  hasPending(id: string) { return existsSync(this.file(join('import', id + '.json'))) }
  setPending(id: string, cookies: Cookie[]) { this.keep('import', id, cookies) }
  dropPending(id: string) { rmSync(this.file(join('import', id + '.json')), { force: true }) }
  setJar(id: string, cookies: Cookie[]) { this.keep('jar', id, cookies) }
  dropJar(id: string) { rmSync(this.file(join('jar', id + '.json')), { force: true }) }
  /** The newest login known without opening the profile. */
  session(id: string): Cookie[] | null { return this.pending(id) ?? this.secret<Cookie[]>('jar', id) }
  proxy(id: string) { return this.secret<{ address: string }>('proxy', id)?.address ?? null }
  setProxy(id: string, address: string | null) {
    if (address) this.keep('proxy', id, { address })
    else rmSync(this.file(join('proxy', id + '.json')), { force: true })
  }

  /** An account taken away on someone else's word can be brought back with its login. */
  bin(a: Account) { this.keep('sampah', a.id, { account: a, cookies: this.session(a.id) ?? [], proxy: this.proxy(a.id) }) }
  unbin(name: string) {
    for (const file of readdirSync(this.file('sampah'))) {
      const id = file.replace(/\.json$/, ''), kept = this.secret<{ account: Account; cookies: Cookie[]; proxy: string | null }>('sampah', id)
      if (kept?.account.name.toLowerCase() !== name.toLowerCase()) continue
      return { ...kept, forget: () => rmSync(this.file(join('sampah', file)), { force: true }) }
    }
    return null
  }

  addUsage(id: string, u: Usage) { appendFileSync(this.file('kuota.jsonl'), JSON.stringify({ id, at: u.at, weekly: u.weekly, extraUsed: u.extraUsed }) + '\n') }
  usageHistory(): { id: string; at: number; weekly?: number; extraUsed?: number }[] {
    const file = this.file('kuota.jsonl')
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8').split('\n').flatMap((line) => { try { return line ? [JSON.parse(line)] : [] } catch { return [] } })
  }

  /** Locks what was written before there was a key. */
  lockUp(vault: Vault) {
    this.vault = vault
    for (const a of this.accounts) {
      const raw = this.read<Cookie[] | Sealed>(join('import', a.id + '.json'))
      if (Array.isArray(raw)) this.setPending(a.id, raw)
    }
  }

  private readLog(): LogEntry[] {
    const file = this.file('aktivitas.jsonl')
    if (!existsSync(file)) return []
    const entries = readFileSync(file, 'utf8').split('\n').flatMap((line) => {
      try { return line ? [JSON.parse(line) as LogEntry] : [] } catch { return [] }
    }).slice(-KEPT)
    if (statSync(file).size > 1_000_000) writeFileSync(file, entries.map((e) => JSON.stringify(e)).join('\n') + '\n')
    return entries
  }

  /** All that is still written down, further back than the list that is shown. */
  history(): LogEntry[] {
    const file = this.file('aktivitas.jsonl')
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8').split('\n').flatMap((line) => { try { return line ? [JSON.parse(line) as LogEntry] : [] } catch { return [] } })
  }

  note(entry: Omit<LogEntry, 'at'>) {
    const full = { at: Date.now(), ...entry }
    this.log = [...this.log.slice(-(KEPT - 1)), full]
    appendFileSync(this.file('aktivitas.jsonl'), JSON.stringify(full) + '\n')
  }

  clearLog() {
    this.log = []
    rmSync(this.file('aktivitas.jsonl'), { force: true })
  }
}
