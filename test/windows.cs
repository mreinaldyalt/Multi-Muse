// Stands in for another program on the same desktop, and tells how the windows there lie. Orders come in as lines:
// list, front lain, top ya, top tidak, front HANDLE, min HANDLE, restore HANDLE, close HANDLE.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Windows {
  delegate bool Each(IntPtr window, IntPtr more);
  [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr more);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32")] static extern bool IsIconic(IntPtr w);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder t, int n);
  [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetLong(IntPtr w, int what);
  [DllImport("user32")] static extern IntPtr SendMessageTimeout(IntPtr w, uint m, IntPtr a, IntPtr b, uint how, uint ms, out IntPtr r);
  [DllImport("user32")] static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int cx, int cy, uint how);
  [DllImport("user32")] static extern void NotifyWinEvent(uint what, IntPtr w, int obj, int child);
  static IntPtr front;
  static Form form;
  /** A desktop nobody sees has no window in front, so what Windows does for one is done here: raised, and told to who listens. */
  static void Front(IntPtr w) { front = w; if (!form.TopMost || w != form.Handle) foreach (int at in new[] { -1, -2 }) SetWindowPos(w, new IntPtr(at), 0, 0, 0, 0, 0x13); NotifyWinEvent(3, w, 0, 0); }
  [STAThread] static void Main() {
    form = new Form { Text = "Program Lain", StartPosition = FormStartPosition.Manual, Location = new Point(0, 0), Size = new Size(1300, 900) };
    form.Shown += (a, b) => new Thread(() => {
      string line;
      while ((line = Console.In.ReadLine()) != null) form.Invoke((Action)(() => Do(line.Split(' '))));
      form.Invoke((Action)form.Close);
    }) { IsBackground = true }.Start();
    Application.Run(form);
  }
  static void Do(string[] w) {
    IntPtr at = w.Length < 2 ? IntPtr.Zero : w[1] == "lain" ? form.Handle : w[0] == "top" ? IntPtr.Zero : new IntPtr(long.Parse(w[1])), r;
    if (w[0] == "front") Front(at);
    if (w[0] == "top") form.TopMost = w[1] == "ya";
    if (w[0] == "min") PostMessage(at, 0x112, new IntPtr(0xF020), IntPtr.Zero);
    if (w[0] == "restore") PostMessage(at, 0x112, new IntPtr(0xF120), IntPtr.Zero);
    if (w[0] == "close") PostMessage(at, 0x112, new IntPtr(0xF060), IntPtr.Zero);
    if (w[0] == "list") {
      var all = new StringBuilder("[");
      EnumWindows((h, m) => {
        if (!IsWindowVisible(h)) return true;
        var t = new StringBuilder(200); GetWindowText(h, t, 200);
        if (t.Length == 0) return true;
        long ex = GetLong(h, -20).ToInt64();
        bool answers = SendMessageTimeout(h, 0, IntPtr.Zero, IntPtr.Zero, 2, 1500, out r) != IntPtr.Zero;
        all.Append((all.Length > 1 ? "," : "") + "{\"h\":" + h + ",\"title\":\"" + t.ToString().Replace("\\", "").Replace("\"", "'") + "\",\"top\":" + ((ex & 8) != 0 ? "true" : "false") + ",\"tool\":" + ((ex & 0x80) != 0 ? "true" : "false") + ",\"min\":" + (IsIconic(h) ? "true" : "false") + ",\"front\":" + (h == front ? "true" : "false") + ",\"answers\":" + (answers ? "true" : "false") + "}");
        return true;
      }, IntPtr.Zero);
      Console.WriteLine(all + "]");
    }
    Console.Out.Flush();
  }
}
