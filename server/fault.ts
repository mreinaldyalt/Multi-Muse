/** What went wrong, with a name for it that stays the same however the words change. */
export class Fault extends Error {
  readonly code: string
  constructor(code: string, message: string) { super(message); this.code = code }
}

const KNOWN: [RegExp, string][] = [
  [/belum login|perlu login|keluar dari login/i, 'ACCOUNT_NOT_LOGGED_IN'],
  [/dibatasi meta/i, 'ACCOUNT_RESTRICTED'],
  [/^(akun|kelompok|akun atau kelompok) .*tidak ada|akun tidak ditemukan/i, 'ACCOUNT_NOT_FOUND'],
  [/tidak termasuk kelompok|asisten tidak bisa menyuruh/i, 'ACCOUNT_NOT_ALLOWED'],
  [/sudah tidak ada di halaman|sudah berganti isi/i, 'BROWSER_SNAPSHOT_STALE'],
  [/harus diminta pengguna|tanyakan dulu|tidak disebut pengguna/i, 'WAITING_APPROVAL'],
  [/JANGAN diulang|kali untuk satu permintaan/i, 'TOO_MANY_TRIES'],
  [/berkas .*(belum ada|bernama mirip)|belum ada berkas/i, 'FILE_NOT_FOUND'],
  [/masih mengerjakan|masih dikerjakan/i, 'ASSISTANT_BUSY'],
  [/dihentikan/i, 'CANCELLED'],
  [/tidak ada tanda muse|tidak ada bukti/i, 'DELIVERY_UNSURE'],
  [/tidak sampai|belum terkirim|tidak siap|tidak bisa dimasukkan|gagal mengirim/i, 'DELIVERY_FAILED'],
  [/^perintah ".*" tidak ada|perintahnya kosong|kosong$/i, 'BAD_ORDER'],
]
export const codeOf = (e: unknown): string => {
  if (e instanceof Fault) return e.code
  const text = e instanceof Error ? e.message : String(e)
  return KNOWN.find(([like]) => like.test(text))?.[1] ?? 'FAILED'
}
