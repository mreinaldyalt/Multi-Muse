// Runs the Chrome that works out of sight on a Windows desktop of its own, so none of its windows can ever come up over what
// the user is doing, not even for a moment. Ends that Chrome when the program that asked for it is gone.
using System;
using System.Runtime.InteropServices;
using System.Threading;

static class Latar {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Start { public int cb; public string a, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, b; public IntPtr c, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct Made { public IntPtr process, thread; public int pid, tid; }
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr a, IntPtr b, int flags, uint access, IntPtr c);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, string line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string dir, ref Start start, out Made made);
  [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32")] static extern bool TerminateProcess(IntPtr h, uint code);

  static int Main(string[] args) {
    string name = "multi-muse-" + System.Diagnostics.Process.GetCurrentProcess().Id;
    if (CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) == IntPtr.Zero) return 97;
    var start = new Start { desktop = name };
    start.cb = Marshal.SizeOf(start);
    Made made;
    if (!CreateProcess(null, "\"" + string.Join("\" \"", args) + "\"", IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref start, out made)) return 98;
    new Thread(() => {
      try { while (Console.In.ReadLine() != null) { } } catch { }
      // Closed the proper way it is gone by now.
      if (WaitForSingleObject(made.process, 4000) != 0) TerminateProcess(made.process, 0);
    }) { IsBackground = true }.Start();
    WaitForSingleObject(made.process, 0xFFFFFFFF);
    return 0;
  }
}
