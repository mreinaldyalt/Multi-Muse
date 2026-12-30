import { execFile, spawn } from 'node:child_process'

// Which browsers have a window on screen, and which one Windows opens links with.
const LOOK = `$k='HKCU:\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice'
$id=(Get-ItemProperty $k -ErrorAction SilentlyContinue).ProgId
"default|$((Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\\$id\\shell\\open\\command" -ErrorAction SilentlyContinue).'(default)')"
Get-Process msedge,chrome,brave,firefox,opera,vivaldi -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path } | Select-Object -ExpandProperty Path -Unique | ForEach-Object { "open|$_" }`

/** The default browser when it is open, else one that is, else the default. */
export function chooseBrowser(report: string, skipChrome: boolean): string | null {
  const lines = report.split(/\r?\n/).map((l) => l.trim())
  const first = /^default\|\s*"?([^"]+?\.exe)/i.exec(lines.find((l) => l.startsWith('default|')) ?? '')?.[1] ?? null
  const same = (a: string, b: string | null) => a.toLowerCase() === b?.toLowerCase()
  // While our own Chrome runs, a Chrome window says nothing about what the user has open.
  const open = lines.filter((l) => l.startsWith('open|')).map((l) => l.slice(5)).filter((p) => !(skipChrome && /\\chrome\.exe$/i.test(p)))
  return open.find((p) => same(p, first)) ?? open[0] ?? first
}

export function openInUsersBrowser(url: string, skipChrome: boolean) {
  execFile('powershell', ['-NoProfile', '-Command', LOOK], { windowsHide: true, timeout: 10_000 }, (_, out) => {
    const path = chooseBrowser(out ?? '', skipChrome)
    const [command, args] = path ? [path, [url]] : ['explorer.exe', [url]]
    spawn(command, args, { detached: true, stdio: 'ignore' }).on('error', () => console.log(`Buka ${url} di browser Anda`)).unref()
  })
}
