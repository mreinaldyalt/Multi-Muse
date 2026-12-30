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
[assembly: AssemblyVersion("1.0.0.0")]

static class Launcher {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);

  const string Home = "http://localhost:7788";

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

  static string Node() {
    foreach (var folder in (Environment.GetEnvironmentVariable("PATH") + ";" + Environment.ExpandEnvironmentVariables(@"%ProgramW6432%\nodejs")).Split(';')) {
      try { var file = Path.Combine(folder.Trim().Trim('"'), "node.exe"); if (Path.IsPathRooted(file) && File.Exists(file)) return file; } catch (ArgumentException) { }
    }
    return null;
  }

  [STAThread]
  static void Main() {
    bool first;
    using (new Mutex(true, "MultiMuseLauncher", out first)) {
      if (!first) return; // a second click while the first is still starting
      if (Call("/api/ping", false)) { Call("/api/show", true); Front(); return; }

      var root = AppDomain.CurrentDomain.BaseDirectory;
      if (!File.Exists(Path.Combine(root, @"server\main.ts"))) { Tell("Berkas program tidak ditemukan. Multi Muse.exe harus tetap berada di folder Multi Muse. Untuk membukanya dari Desktop, buat pintasan (shortcut)."); return; }
      var node = Node();
      if (node == null) { Tell("Node.js belum terpasang. Pasang versi LTS dari https://nodejs.org lalu buka lagi Multi Muse."); return; }
      var log = Path.Combine(root, @"data\program.log");
      Directory.CreateDirectory(Path.GetDirectoryName(log));
      var start = new ProcessStartInfo("cmd.exe", "/d /s /c \"\"" + node + "\" --disable-warning=ExperimentalWarning server\\main.ts > data\\program.log 2>&1\"") { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true };
      using (var program = Process.Start(start)) {
        for (int i = 0; i < 150; i++) {
          if (program.WaitForExit(200)) {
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
