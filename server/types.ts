export type Cookie = {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
  hostOnly: boolean
  sameSite?: 'Strict' | 'Lax' | 'None'
  /** Seconds since 1970; absent for a cookie that ends with the session. */
  expires?: number
}

export type Usage = { at: number; plan?: string; weekly?: number; reset?: string; extra?: string; extraUsed?: number }

/** What is kept on disk for an account. Its cookies are not here: they live in its own Chrome profile. */
export type Account = {
  id: string
  name: string
  color: string
  autoApprove: boolean
  createdAt: number
  openedAt?: number
  login: 'unknown' | 'in' | 'out' | 'blocked'
  usage?: Usage
  /** The page to return to after a rest. */
  lastUrl?: string
  pinned?: boolean
  tags?: string[]
  /** How its proxy is shown; the full address is kept locked away. */
  proxy?: string
  proxyPort?: number
  timezone?: string
  /** Cookies set by the last import (value as a fingerprint only), to clear up doubles the site makes. */
  imported?: { name: string; domain: string; mark: string }[]
}

export type Pace = 'fast' | 'balanced' | 'light'
export type Settings = {
  /** How often resting accounts with auto approve are looked at. */
  pace: Pace
  /** Minutes a minimised account stays loaded; 0 never puts it to rest. */
  sleepAfter: number
  theme: 'system' | 'light' | 'dark'
  /** Hours between quota checks nobody asked for; 0 never. */
  usageEvery: number
  /** Bring back the auto approve accounts when the program starts. */
  resume: boolean
}

export type Phase = 'closed' | 'opening' | 'awake' | 'resting'
export type LogKind = 'approve' | 'broadcast' | 'cookie' | 'login' | 'error' | 'info'
export type LogEntry = { at: number; account?: string; kind: LogKind; text: string; detail?: string }

/** The account that runs the others; `taught` is the one that has been told how, `spot` where its small window was. */
export type Assistant = { account: string; taught: string; open: boolean; spot?: { left: number; top: number; width: number; height: number } }

/** How far an account's extension is from being able to use the browser. */
export interface ExtensionState { window: boolean; side: boolean; browse: boolean | null; says: string }

export type AccountView = Omit<Account, 'imported' | 'lastUrl' | 'proxyPort'> & {
  phase: Phase
  minimized: boolean
  busy: boolean
  waiting: boolean
  extension: boolean
  pendingImport: boolean
  checkedAt?: number
  measuring: boolean
  /** Being looked at without a window. */
  hidden: boolean
  /** Open in a Chrome window of its own instead of the panel. */
  window: boolean
  /** Its pages, when there is more than one. */
  tabs?: { id: string; title: string; main: boolean }[]
  /** Its approvals are being looked after. */
  watched: boolean
  lookedAt?: number
}

export type SendState = 'queued' | 'sending' | 'sent' | 'failed' | 'unsure' | 'cancelled'
export type Broadcast = { id: number; text: string; file?: string; running: boolean; items: { id: string; state: SendState; reason?: string }[] }

export type GroupMessage = { at: number; from: string; text: string; stage?: string; state: 'thinking' | 'done' | 'failed'; reason?: string }
export type Group = {
  id: string; name: string; mode: 'parallel' | 'rounds' | 'commander' | 'review'; rounds: number; context: string
  members: { id: string; role: string }[]; running: boolean; messages: GroupMessage[]
}
export type Batch = {
  running: boolean; strategy: 'quota' | 'turns'
  items: { prompt: string; state: 'queued' | 'working' | 'done' | 'failed' | 'cancelled'; account?: string; reply?: string; reason?: string; at?: number }[]
}
export type Library = { prompts: { id: string; name: string; description: string; text: string }[]; links: { id: string; title: string; url: string }[] }

export type Snapshot = {
  /** Logins being copied out of Chrome at the start. */
  collecting: { done: number; of: number } | null
  /** Raised when one of these changed; the panel then asks for it, as they can be long. */
  revs: { groups: number; batch: number; library: number }
  accounts: AccountView[]
  assistant: Assistant
  settings: Settings
  log: LogEntry[]
  broadcast: Broadcast | null
  /** The round of auto approve over accounts without a window, and about how long one takes. */
  watch: { on: boolean; count: number; minutes: number }
  chrome: { running: boolean; name: string; version: string }
  memory: { chromeMb: number; processes: number; freeMb: number; totalMb: number } | null
}
