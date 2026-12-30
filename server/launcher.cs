// Multi Muse.exe: starts the program without a console window, or brings it forward when it already runs.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Multi Muse")]
[assembly: AssemblyProduct("Multi Muse")]
[assembly: AssemblyCompany("@reinaldyalaratte")]
[assembly: AssemblyCopyright("Hak cipta (c) 2026 @reinaldyalaratte. Lisensi CC BY-NC-SA 4.0, nonkomersial.")]
[assembly: AssemblyVersion("1.1.0.0")]

static class Launcher {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);

  static readonly string Port = Environment.GetEnvironmentVariable("MM_PORT") ?? "7788", Home = "http://localhost:" + Port;

  static bool Call(string path, bool post) {
    try {
      var ask = (HttpWebRequest)WebRequest.Create(Home + path);
      ask.Proxy = null; ask.Timeout = 1500;
      if (post) { ask.Method = "POST"; ask.ContentLength = 0; ask.Headers["x-multi-muse"] = "1"; }
      using (var reply = ask.GetResponse()) using (var text = new StreamReader(reply.GetResponseStream()))
        return post || text.ReadToEnd().Contains("multi-muse");
    } catch (WebException) { return false; }
  }

  static void Front() {
    // By class too: an Explorer window of this folder carries the same title.
    for (int i = 0; i < 150; i++) {
      var window = FindWindow("Chrome_WidgetWin_1", "Multi Muse");
      if (window != IntPtr.Zero) { if (IsIconic(window)) ShowWindow(window, 9); SetForegroundWindow(window); return; }
      Thread.Sleep(200);
    }
  }

  static void Tell(string text) { MessageBox.Show(text, "Multi Muse", MessageBoxButtons.OK, MessageBoxIcon.Warning); }

  static string Node(string root) {
    // The one that came with the download, else what is installed.
    var own = Path.Combine(root, @"node\node.exe");
    if (File.Exists(own)) return own;
    foreach (var folder in (Environment.GetEnvironmentVariable("PATH") + ";" + Environment.ExpandEnvironmentVariables(@"%ProgramW6432%\nodejs")).Split(';')) {
      try { var file = Path.Combine(folder.Trim().Trim('"'), "node.exe"); if (Path.IsPathRooted(file) && File.Exists(file)) return file; } catch (ArgumentException) { }
    }
    return null;
  }

  /** Puts back the version from before the last update, which data\pembaruan\lama holds until the new one has proved itself. */
  static bool Undo(string root, string updates) {
    var old = Path.Combine(updates, "lama");
    if (!File.Exists(Path.Combine(old, @"server\main.ts"))) return false;
    try {
      var text = File.Exists(Path.Combine(root, "package.json")) ? File.ReadAllText(Path.Combine(root, "package.json")) : "";
      var version = System.Text.RegularExpressions.Regex.Match(text, "\"version\":\\s*\"([0-9.]+)\"").Groups[1].Value;
      foreach (var part in new[] { "server", @"web\dist", "package.json", "README.md", "LICENSE", "CHANGELOG.md" }) {
        string from = Path.Combine(old, part), to = Path.Combine(root, part);
        if (!Directory.Exists(from) && !File.Exists(from)) continue;
        if (Directory.Exists(to)) Directory.Delete(to, true); else if (File.Exists(to)) File.Delete(to);
        Directory.Move(from, to); // moves a file as well
      }
      Directory.Delete(old, true);
      File.WriteAllText(Path.Combine(updates, "gagal.txt"), version);
      return true;
    } catch (IOException) { return false; } catch (UnauthorizedAccessException) { return false; }
  }

  [STAThread]
  static void Main(string[] args) {
    bool first, after = args.Length == 2 && args[0] == "--after";
    if (after) {
      // The program that asked for this is still on its way out.
      try { using (var before = Process.GetProcessById(int.Parse(args[1]))) before.WaitForExit(20000); } catch (ArgumentException) { }
      for (int i = 0; i < 50 && Call("/api/ping", false); i++) Thread.Sleep(200);
    }
    using (var only = new Mutex(true, "MultiMuseLauncher" + (Port == "7788" ? "" : Port), out first)) {
      if (!first) {
        if (!after) return; // a second click while the first is still starting
        // The one that started the program before may still be bringing its window forward.
        try { if (!only.WaitOne(60000)) return; } catch (AbandonedMutexException) { }
      }
      if (Call("/api/ping", false)) { Call("/api/show", true); Front(); return; }

      var root = AppDomain.CurrentDomain.BaseDirectory;
      var updates = Path.Combine(Environment.GetEnvironmentVariable("MM_DATA") ?? Path.Combine(root, "data"), "pembaruan");
      if (!File.Exists(Path.Combine(root, @"server\main.ts"))) Undo(root, updates); // cut off in the middle of an update
      if (!File.Exists(Path.Combine(root, @"server\main.ts"))) { Tell("Berkas program tidak ditemukan. Multi Muse.exe harus tetap berada di folder Multi Muse. Untuk membukanya dari Desktop, buat pintasan (shortcut)."); return; }
      var node = Node(root);
      if (node == null) { Tell("Node.js tidak ditemukan. Unduh lagi Multi Muse dari halaman rilisnya di GitHub, atau pasang Node.js versi LTS dari https://nodejs.org."); return; }
      var log = Path.Combine(root, @"data\program.log");
      Directory.CreateDirectory(Path.GetDirectoryName(log));
      var start = new ProcessStartInfo("cmd.exe", "/d /s /c \"\"" + node + "\" --disable-warning=ExperimentalWarning server\\main.ts > data\\program.log 2>&1\"") { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true };
      for (bool again = true; again;) using (var program = Process.Start(start)) {
        again = false;
        for (int i = 0; i < 150; i++) {
          if (program.WaitForExit(200)) {
            if (Undo(root, updates)) { again = true; break; }
            var said = File.Exists(log) ? File.ReadAllText(log).Trim() : "";
            Tell("Multi Muse gagal dijalankan.\n\n" + (said.Length > 700 ? said.Substring(said.Length - 700) : said));
            return;
          }
          if (Call("/api/ping", false)) { Front(); return; }
        }
      }
    }
  }
}
