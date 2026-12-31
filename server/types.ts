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
  /** The groups it belongs to, by name; as many as wanted. */
  teams?: string[]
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
  /** Hours after which an account's quota is read again by itself; 0 never. */
  quotaEvery: number
  /** Accounts worked on at once out of sight; 0 goes by free memory. */
  atOnce: number
  /** Bring back the auto approve accounts when the program starts. */
  resume: boolean
  /** Accounts that are added begin with their requests approved. */
  approveNew: boolean
  /** Fetch new versions by themselves; start again by itself to use one; say so when one is ready. */
  updateDownload: boolean
  updateRestart: boolean
  updateNotify: boolean
  /** Assistants do what they were asked without asking back, whatever it is. */
  free: boolean
  /** The groups accounts can belong to, in the order they are shown. */
  teams: string[]
}

export type Phase = 'closed' | 'opening' | 'awake' | 'resting'
export type LogKind = 'approve' | 'broadcast' | 'cookie' | 'login' | 'error' | 'info'
export type LogEntry = { at: number; account?: string; kind: LogKind; text: string; detail?: string; /** A download, to be shown in its folder. */ file?: string }

/** An account that runs others: what the user has it for, the group it is kept to ('' for every account), and where its small window was. */
export type Assistant = { account: string; job: string; team: string; open: boolean; spot?: { left: number; top: number; width: number; height: number } }

/** The inbox online: what is being done to set it up, why that failed, whose answers each assistant gets, and which of them are connected. */
/** `fresh`: chosen, but not looked at yet; `read`: when each account was last read; `renew`: the inbox cannot do all this program asks of it yet. */
export type InboxView = { fresh: string[]; read: Record<string, number>; renew: boolean; hands: boolean; old: boolean; on: boolean; step: string; reason: string; reads: Record<string, string[]>; linked: string[] }

/** The tabs of the browser in the panel; `by` is the account of the assistant that works in one. */
export type WebState = { active: string; tabs: { id: string; url: string; title: string; by?: string }[] }

export type UpdateState = {
  version: string; phase: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'failed'; progress: number
  next?: string; notes?: string; reason?: string; checkedAt?: number
}

/** `queued` waits for another room, `stalled` has shown no life for a while, `unsure` may or may not have arrived. */
export type LetterState = 'queued' | 'sending' | 'sent' | 'working' | 'stalled' | 'replied' | 'failed' | 'unsure' | 'cancelled'
/** A message of an assistant to an account. `last`: the last sign of life; `got`: what came back. */
export type Letter = {
  id: string; by: string; room: string; key: string; account: string; title: string; size: number
  state: LetterState; why?: string; doing?: string; at: number; changed: number; last: number
  log: [LetterState, number][]; got?: { chars: number; files: string[] }
}

/** A file kept for sending along. `from`: the account it came from, when it was not the user who put it here. */
export type StoredFile = { id: string; name: string; type: string; size: number; at: number; from?: string; sha256?: string }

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
export type Broadcast = { id: number; text: string; files: string[]; by?: string; running: boolean; items: { id: string; state: SendState; reason?: string }[] }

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
  assistants: Assistant[]
  inbox: InboxView
  /** The latest messages between assistants and accounts. */
  letters: Letter[]
  update: UpdateState
  web: WebState
  files: StoredFile[]
  settings: Settings
  log: LogEntry[]
  broadcast: Broadcast | null
  /** Broadcasts that start after this one. */
  waiting: number
  /** The round of auto approve over accounts without a window, and about how long one takes. */
  watch: { on: boolean; count: number; minutes: number }
  chrome: { running: boolean; name: string; version: string }
  memory: { chromeMb: number; processes: number; freeMb: number; totalMb: number } | null
}
