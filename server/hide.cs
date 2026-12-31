// Looks after the windows Multi Muse works in: keeps them off the taskbar and out of Alt+Tab, and lays the one being used
// over its place in the panel, without tabs and address bar. Orders come in as lines: show, bare, hide.
// Those start out minimised with an empty page, or are the one that keeps Chrome alive. A window the user asks for never
// does, as it opens with a page of ours, so it is left alone.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Hide {
  delegate void Seen(IntPtr hook, uint what, IntPtr window, int obj, int child, uint thread, uint time);
  delegate bool Each(IntPtr window, IntPtr more);
  [DllImport("user32")] static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, Seen seen, uint process, uint thread, uint flags);
  [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr more);
  [DllImport("user32")] static extern bool ShowWindowAsync(IntPtr window, int how);
  [DllImport("user32")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32")] static extern bool IsZoomed(IntPtr window);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr window, out Rect r);
  [DllImport("user32")] static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32")] static extern int SetWindowRgn(IntPtr window, IntPtr region, bool draw);
  [DllImport("gdi32")] static extern IntPtr CreateRectRgn(int l, int t, int r, int b);
  [DllImport("gdi32")] static extern IntPtr CreateRoundRectRgn(int l, int t, int r, int b, int w, int h);
  [DllImport("gdi32")] static extern int CombineRgn(IntPtr to, IntPtr a, IntPtr b, int how);
  [DllImport("user32")] static extern int GetWindowRgn(IntPtr window, IntPtr into);
  [DllImport("gdi32")] static extern bool EqualRgn(IntPtr a, IntPtr b);
  [DllImport("gdi32")] static extern bool DeleteObject(IntPtr what);
  [DllImport("user32", EntryPoint = "SetWindowLongPtrW")] static extern IntPtr SetLong(IntPtr window, int what, IntPtr value);
  [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetLong(IntPtr window, int what);
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32")] static extern bool RegisterHotKey(IntPtr window, int id, uint with, uint key);
  [DllImport("user32")] static extern bool UnregisterHotKey(IntPtr window, int id);
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32")] static extern IntPtr GetWindow(IntPtr window, uint which);
  [DllImport("user32")] static extern bool IsHungAppWindow(IntPtr window);
  [DllImport("user32")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32")] static extern bool AttachThreadInput(uint from, uint to, bool on);
  struct Rect { public int l, t, r, b; }
  [DllImport("dwmapi")] static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
  /** Windows would draw a frame with a close button around the part that was cut out, over the panel, and shift the holes in it. */
  static void Frameless(IntPtr window) { int off = 1; DwmSetWindowAttribute(window, 2, ref off, 4); }
  [DllImport("user32")] static extern int GetMessage(out Message m, IntPtr window, uint from, uint to);
  [DllImport("user32")] static extern IntPtr SetTimer(IntPtr window, IntPtr id, uint ms, IntPtr call);
  [DllImport("user32")] static extern bool KillTimer(IntPtr window, IntPtr id);
  [DllImport("user32")] static extern bool PostThreadMessage(uint thread, uint what, IntPtr a, IntPtr b);
  [DllImport("kernel32")] static extern uint GetCurrentThreadId();
  [StructLayout(LayoutKind.Sequential)] struct Message { public IntPtr window; public uint what; public IntPtr a, b; public uint time; public int x, y; }

  static uint chrome;
  static bool joining; // that Chrome was already running: windows there now may be the user's
  static readonly Dictionary<IntPtr, int> born = new Dictionary<IntPtr, int>();
  static readonly HashSet<IntPtr> ours = new HashSet<IntPtr>();

  /** Windows by the name the program gave them while they were still empty. */
  static readonly Dictionary<string, IntPtr> named = new Dictionary<string, IntPtr>();
  static readonly Queue<string> orders = new Queue<string>();
  static IntPtr panel, shown, typing, before; // the last two are where the user is, and was
  static IntPtr leaving; // still in view until the one shown has drawn itself
  static int openW, openH; // how much of the shown one may be seen so far
  static int changed, stolen = Environment.TickCount - 10000;
  static bool byUser = true;
  static int[] place; // in the panel's page: left, top, width, height; size of that page; then of Muse's own window the border and what is above its page
  static bool keys;

  /** How many windows for work are about to come and until when, and those treated so without being known yet. */
  static int expected = Environment.TickCount - 1, coming, openly;
  static bool Awaited() { if (expected - Environment.TickCount < 0) coming = 0; return coming > 0; }
  static readonly HashSet<IntPtr> guessed = new HashSet<IntPtr>();
  [StructLayout(LayoutKind.Sequential)] struct Input { public int size; public uint at; }
  [DllImport("user32")] static extern bool GetLastInputInfo(ref Input last);
  [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr window, uint which);

  /** Just made and not in view yet. Hidden only once it shows, it would flash on the taskbar each time. */
  static void Made(IntPtr window) {
    if (!Awaited() || GetAncestor(window, 2) != window) return;
    var name = new StringBuilder(64);
    GetClassName(window, name, 64);
    if (!name.ToString().StartsWith("Chrome_WidgetWin_")) return;
    guessed.Add(window);
    SetLong(window, -20, new IntPtr((GetLong(window, -20).ToInt64() | 0x80) & ~0x40000L));
    SetWindowRgn(window, CreateRectRgn(0, 0, 0, 0), false);
  }
  /** It was something else after all, such as a menu or a window the user opened. */
  static void Unmade(IntPtr window) {
    if (!guessed.Remove(window)) return;
    SetLong(window, -20, new IntPtr(GetLong(window, -20).ToInt64() & ~0x80L));
    SetWindowRgn(window, IntPtr.Zero, true);
  }

  static void Say(string text) { try { Console.Out.WriteLine(text); Console.Out.Flush(); } catch { } }

  /** Where the shown one goes among the others: right above the panel, so that whatever the user has over it stays over it. */
  static IntPtr Under(IntPtr window) {
    var front = GetForegroundWindow();
    if (front == panel || front == window) return IntPtr.Zero;
    var above = GetWindow(panel, 3);
    while (above != IntPtr.Zero && (above == window || above == leaving || !IsWindowVisible(above))) above = GetWindow(above, 3);
    // Right behind one that is always on top, it would become such a one too.
    return above == IntPtr.Zero || (GetLong(above, -20).ToInt64() & 8) != 0 ? IntPtr.Zero : above;
  }

  static void Lay(bool raise = false) {
    Rect p;
    if (shown == IntPtr.Zero || !GetWindowRect(panel, out p) || IsIconic(panel)) return;
    // Measured here: a page is sometimes told an old size of its own window. The border is as wide on three sides.
    int side = Math.Max(0, (p.r - p.l - place[4]) / 2), left = p.l + side, top = p.b - side - place[5];
    if (IsZoomed(shown)) ShowWindow(shown, 4); // by Win+Up while typing in it
    SetWindowPos(shown, raise ? Under(shown) : IntPtr.Zero, left + place[0] - place[6], top + place[1] - place[7], place[2] + 2 * place[6], place[3] + place[7] + place[6], raise ? 0x10u : 0x14u);
  }

  /** Where the panel shows through, five numbers each: left, top, width, height and corner in its page. Clicks go there too. */
  static int[] holes = new int[0];

  /** A window that was hidden or has just grown is black until Chrome draws it, so that part is cut off until then. */
  static void Cut(int w, int h) {
    openW = w; openH = h;
    var seen = CreateRectRgn(place[6], place[7], place[6] + w, place[7] + h);
    for (int i = 0; i + 4 < holes.Length; i += 5) {
      int x = holes[i] - place[0] + place[6], y = holes[i + 1] - place[1] + place[7];
      var hole = CreateRoundRectRgn(x, y, x + holes[i + 2] + 1, y + holes[i + 3] + 1, 2 * holes[i + 4], 2 * holes[i + 4]);
      CombineRgn(seen, seen, hole, 4);
      DeleteObject(hole);
    }
    // The same again would only make it draw itself once more. Asked of the window: Chrome puts a shape of its own there at times.
    var has = CreateRectRgn(0, 0, 0, 0);
    bool same = GetWindowRgn(shown, has) != 0 && EqualRgn(has, seen);
    DeleteObject(has);
    if (same) DeleteObject(seen); else SetWindowRgn(shown, seen, true);
  }

  static void Away(IntPtr window) {
    ShowWindow(window, 0);
    SetLong(window, -8, IntPtr.Zero); // or it would go together with the panel
  }

  static void Obey(string order) {
    var w = order.Split(' ');
    IntPtr window;
    if (w[0] == "expect") { if (!Awaited()) openly = 0; coming++; if (w.Length > 2) openly++; expected = Environment.TickCount + 8000; Say("expecting " + w[1]); return; }
    if (w[0] == "holes") {
      holes = w.Length > 1 && w[1] != "" ? Array.ConvertAll(w[1].Split(','), int.Parse) : new int[0];
      if (shown != IntPtr.Zero) Cut(openW, openH);
      return;
    }
    if (w[0] == "idle") {
      var last = new Input(); last.size = Marshal.SizeOf(last);
      Say("idle " + w[1] + " " + (GetLastInputInfo(ref last) ? (uint)Environment.TickCount - last.at : 0));
      return;
    }
    if (w[0] == "show" && named.TryGetValue(w[1], out window)) {
      IntPtr old = shown;
      if (panel == IntPtr.Zero) EnumWindows((h, more) => { Look(h); return true; }, IntPtr.Zero);
      if (panel == IntPtr.Zero) { Say("nopanel"); return; }
      place = Array.ConvertAll(w[2].Split(','), int.Parse);
      if (old != window) {
        // Passed over before it was ever seen: the one before it is still what the user sees.
        if (old != IntPtr.Zero && openW == 0) Away(old);
        else if (old != IntPtr.Zero) { if (leaving != IntPtr.Zero) Away(leaving); leaving = old; }
        if (leaving == window) leaving = IntPtr.Zero;
        openW = openH = 0;
        SetLong(window, -8, panel);
        SetLong(window, -20, new IntPtr((GetLong(window, -20).ToInt64() | 0x80) & ~0x40000L));
      }
      shown = window;
      Cut(Math.Min(openW, place[2]), Math.Min(openH, place[3]));
      Lay(true);
      Cut(openW, openH); // a new size makes Chrome take the cut away
      if (IsIconic(window)) ShowWindow(window, 4);
      else SetWindowPos(window, Under(window), 0, 0, 0, 0, 0x53);
      Rect now;
      GetWindowRect(window, out now);
      Say("shown " + w[1] + " " + (now.r - now.l) + " " + (now.b - now.t));
    } else if (w[0] == "bare" && named.TryGetValue(w[1], out window) && window == shown) {
      Cut(place[2], place[3]);
      if (leaving != IntPtr.Zero) { window = leaving; leaving = IntPtr.Zero; Away(window); }
    } else if (w[0] == "hide") {
      if (leaving != IntPtr.Zero) { window = leaving; leaving = IntPtr.Zero; Away(window); }
      if (shown != IntPtr.Zero) { window = shown; shown = IntPtr.Zero; Away(window); }
    }
    Keys(GetForegroundWindow());
  }

  static readonly HashSet<IntPtr> floats = new HashSet<IntPtr>();
  /**
   * The chat of an assistant comes up once, when the user opens it. From then on it is a window like any other and lies where
   * the user leaves it: lifted again each time the panel came to the front, it flickered and turned up by itself. On top of
   * everything is only the way to lift a window without giving it the typing, and is taken back at once.
   */
  static void Float(IntPtr window) {
    var front = GetForegroundWindow();
    if (IsIconic(window) || (front != panel && front != shown)) return;
    SetWindowPos(window, new IntPtr(-1), 0, 0, 0, 0, 0x4013);
    SetWindowPos(window, new IntPtr(-2), 0, 0, 0, 0, 0x4013);
  }

  /** Alt+1 to Alt+9 change accounts, also while the typing goes to Muse; only as long as one of the two is in front. */
  static void Keys(IntPtr front) {
    bool want = front != IntPtr.Zero && (front == panel || front == shown);
    if (want == keys) return;
    keys = want;
    for (int i = 1; i < 10; i++) if (want) RegisterHotKey(IntPtr.Zero, i, 1, (uint)(0x30 + i)); else UnregisterHotKey(IntPtr.Zero, i);
  }

  /**
   * Chrome brings a window forward when it makes or wakes it, and Windows picks another once that is put away. Neither is the
   * user's doing, so their typing goes back to where it was.
   */
  static void Front(IntPtr window) {
    uint process;
    GetWindowThreadProcessId(window, out process);
    int now = Environment.TickCount;
    bool chosen = Down(1) || Down(2) || Down(0x12) || Down(0x5B);
    if (process == chrome && window != typing && !floats.Contains(window)) {
      bool work = window != shown && window != leaving && (ours.Contains(window) || IsIconic(window));
      if (work) stolen = now;
      if (work || (now - stolen < 700 && !chosen && !(window == shown && typing == panel))) { Back(); return; }
    }
    if (window == typing) return;
    before = typing; typing = window; changed = now; byUser = chosen;
  }
  static bool Down(int key) { return (GetAsyncKeyState(key) & 0x8001) != 0; }
  static void Back() {
    // In the middle of a click it would be lost, so that is waited for.
    if ((GetAsyncKeyState(1) & 0x8000) != 0) { SetTimer(IntPtr.Zero, IntPtr.Zero, 60, IntPtr.Zero); return; }
    if (typing == IntPtr.Zero || !IsWindowVisible(typing) || IsIconic(typing)) return;
    // Tied to one that does not answer, neither would take any typing until it does.
    if (IsHungAppWindow(typing) || IsHungAppWindow(GetForegroundWindow())) return;
    uint process, me = GetCurrentThreadId(), front = GetWindowThreadProcessId(GetForegroundWindow(), out process);
    if (process != chrome) return; // the user is in another program by now
    AttachThreadInput(me, front, true);
    SetForegroundWindow(typing);
    AttachThreadInput(me, front, false);
  }
  /** A new working window: whatever came forward just before it was known came because of it. */
  static void Born() {
    int now = Environment.TickCount;
    stolen = now;
    if (now - changed < 500 && !byUser && before != IntPtr.Zero) typing = before;
    if (GetForegroundWindow() != typing) Back();
  }

  static bool Starts(string text, params string[] with) { foreach (var w in with) if (text.StartsWith(w)) return true; return false; }

  static void Look(IntPtr window) {
    uint process;
    GetWindowThreadProcessId(window, out process);
    if (process != chrome) return;
    if (window == panel) { Lay(); return; }
    if (window == shown) { if (place != null) { if (IsZoomed(window)) Lay(); Cut(openW, openH); } return; }
    if (window == leaving || floats.Contains(window)) return;
    // Whatever it was taken for while it had no name yet.
    if (ours.Contains(window) || guessed.Contains(window)) {
      var called = new StringBuilder(8);
      GetWindowText(window, called, 8);
      if (called.ToString().StartsWith("mf:")) { ours.Remove(window); Unmade(window); SetLong(window, -20, new IntPtr(GetLong(window, -20).ToInt64() & ~0x80L)); SetWindowRgn(window, IntPtr.Zero, true); ShowWindowAsync(window, 4); }
    }
    if (!ours.Contains(window)) {
      if (!IsWindowVisible(window)) return;
      // One that comes up in full, and is still wanted out of sight.
      bool full = !IsIconic(window) && openly > 0 && Awaited() && guessed.Contains(window) && (GetLong(window, -16).ToInt64() & 0xC00000L) != 0;
      if (!IsIconic(window) && !full) Unmade(window);
      var text = new StringBuilder(256);
      GetClassName(window, text, 256);
      if (!text.ToString().StartsWith("Chrome_WidgetWin_")) return;
      if (!born.ContainsKey(window)) born[window] = Environment.TickCount - (joining ? 60000 : 0);
      GetWindowText(window, text, 256);
      string title = text.ToString();
      if (Starts(title, "mf:")) {
        floats.Add(window);
        Float(window);
        Say("floated " + title.Substring(3).Split(' ')[0]);
        return;
      }
      if (title == "Multi Muse") { panel = window; return; }
      // Named by the program: ours, however late it is noticed.
      bool called = Starts(title, "mm:");
      if (!called && !IsIconic(window) && !full) return;
      // Shown before it could be kept off the taskbar: put away at once, its name comes later.
      bool awaited = Awaited() && Environment.TickCount - born[window] < 3000;
      bool work = called || awaited || Starts(title, "Penjaga Multi Muse") || (Starts(title, "localhost:") && title.Contains("/guard"))
        || (Environment.TickCount - born[window] < 3000 && Starts(title, "about:blank"));
      if (!work) return;
      ours.Add(window);
      if (coming > 0) coming--;
      if (full) openly--;
      guessed.Remove(window);
      Born();
    }
    if (IsWindowVisible(window)) ShowWindowAsync(window, 0);
    var name = new StringBuilder(128);
    GetWindowText(window, name, 128);
    var given = name.ToString();
    if (given.StartsWith("mm:")) {
      given = given.Substring(3).Split(' ')[0];
      if (!named.ContainsKey(given)) { Frameless(window); named[given] = window; Say("named " + given); }
    }
  }

  static int Main(string[] args) {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    chrome = uint.Parse(args[0]);
    // A few moments of work now and then, and each one late is a flash the user sees.
    try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.High; } catch (System.ComponentModel.Win32Exception) { }
    bool first;
    var only = new Mutex(true, "MultiMuse-" + chrome, out first);
    if (!first) try { if (!only.WaitOne(4000)) return 0; } catch (AbandonedMutexException) { }
    joining = args.Length > 1;
    Seen seen = (hook, what, window, obj, child, thread, time) => {
      if (obj != 0 || child != 0) return;
      if (what == 0x8000) Made(window);
      else if (what == 0x8001) {
        guessed.Remove(window);
        born.Remove(window); ours.Remove(window); floats.Remove(window);
        if (window == panel) { panel = IntPtr.Zero; shown = IntPtr.Zero; leaving = IntPtr.Zero; }
        if (window == shown) shown = IntPtr.Zero;
        if (window == leaving) leaving = IntPtr.Zero;
        foreach (var n in new List<string>(named.Keys)) if (named[n] == window) named.Remove(n);
      } else if (what == 3) { Front(window); Keys(window); }
      else Look(window);
    };
    SetWinEventHook(0x8000, 0x8002, IntPtr.Zero, seen, chrome, 0, 0);
    SetWinEventHook(0x0016, 0x0016, IntPtr.Zero, seen, chrome, 0, 0);
    SetWinEventHook(0x800B, 0x800C, IntPtr.Zero, seen, chrome, 0, 0); // moved, which minimising is, or renamed
    SetWinEventHook(3, 3, IntPtr.Zero, seen, 0, 0, 0);
    EnumWindows((window, more) => { Look(window); return true; }, IntPtr.Zero);
    joining = false;
    typing = GetForegroundWindow();
    uint main = GetCurrentThreadId();
    var browser = Process.GetProcessById((int)chrome);
    browser.EnableRaisingEvents = true;
    browser.Exited += (a, b) => PostThreadMessage(main, 0x12, IntPtr.Zero, IntPtr.Zero);
    if (browser.HasExited) return 0;
    Message m;
    new Thread(() => {
      string line;
      try { while ((line = Console.In.ReadLine()) != null) { lock (orders) orders.Enqueue(line); PostThreadMessage(main, 0x8000, IntPtr.Zero, IntPtr.Zero); } } catch { }
      PostThreadMessage(main, 0x12, IntPtr.Zero, IntPtr.Zero);
    }) { IsBackground = true }.Start();
    while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) {
      if (m.what == 0x113) {
        KillTimer(IntPtr.Zero, m.a);
        var front = GetForegroundWindow();
        if (front != typing && front != shown && ours.Contains(front)) Back();
      }
      if (m.what == 0x312) Say("key " + m.a.ToInt64());
      while (true) {
        string order;
        lock (orders) { if (orders.Count == 0) break; order = orders.Dequeue(); }
        try { Obey(order); } catch (Exception e) { Say("error " + e.Message); }
      }
    }
    // Without the program nobody would put this window away any more.
    if (leaving != IntPtr.Zero) Away(leaving);
    if (shown != IntPtr.Zero) Away(shown);
    GC.KeepAlive(seen);
    GC.KeepAlive(only);
    return 0;
  }
}
