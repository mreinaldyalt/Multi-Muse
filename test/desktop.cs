// Runs a command on a desktop of its own, so the windows it opens never show on the user's screen. Gives its exit code.
using System;
using System.Runtime.InteropServices;

static class Desktop {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Start { public int cb; public string a, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, b; public IntPtr c, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct Made { public IntPtr process, thread; public int pid, tid; }
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr a, IntPtr b, int flags, uint access, IntPtr c);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, string line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string dir, ref Start start, out Made made);
  [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  [DllImport("kernel32")] static extern IntPtr GetStdHandle(int n);
  static int Main(string[] args) {
    string name = "mm-tes-" + System.Diagnostics.Process.GetCurrentProcess().Id;
    if (CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) == IntPtr.Zero) return 97;
    var start = new Start { desktop = name, flags = 0x100, i = GetStdHandle(-10), o = GetStdHandle(-11), e = GetStdHandle(-12) };
    start.cb = Marshal.SizeOf(start);
    Made made;
    if (!CreateProcess(null, "\"" + string.Join("\" \"", args) + "\"", IntPtr.Zero, IntPtr.Zero, true, 0x08000000, IntPtr.Zero, null, ref start, out made)) return 98;
    WaitForSingleObject(made.process, 0xFFFFFFFF);
    int code;
    GetExitCodeProcess(made.process, out code);
    return code;
  }
}
