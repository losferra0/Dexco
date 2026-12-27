// Small native helper for the launcher, built with the .NET Framework compiler that ships with Windows:
//   build/make-helper.cmd  ->  src/main/native/glhelper.exe
// Commands (the game is identified by its install folder; every process running from it counts):
//   glhelper mute <dir> 1|0   mute / unmute the game's audio sessions on every output device; prints the count
//   glhelper focus <dir>      brings the game's main window to the front; prints 1 or 0
//   glhelper win <dir>        prints "<hwnd> <1|0>": the game's main window (0: none) and whether it is in front
//   glhelper isfg <dir>       prints 1 when the foreground window belongs to the game
//   glhelper getvol <dir>     prints the game's volume, 0-100 (-1: no audio session yet)
//   glhelper vol <dir> <0-100> sets the game's volume
//   glhelper hold <dir>       pauses the game's processes, prints how many, and resumes them when its stdin
//                             closes: a game is never left paused, not even if Dexco crashes
//   glhelper resume <dir>     resumes the game's processes; prints the count
//   glhelper desktop          shows the desktop (as Win+D), over a paused game too
//   glhelper key <name>       presses a key such as F8 or Alt+F9 (used for Medal's hotkeys)
//   glhelper haswin <dir>     prints 1 when the game shows a real window (a third of the screen or more):
//                             splash and anti-cheat pop-ups (BattlEye, EAC) are smaller than that
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

static class Program {
  static int Main(string[] a) {
    if (a.Length == 1 && a[0] == "desktop") return Win.ShowDesktop() ? 0 : 1;
    if (a.Length < 2) return 2;
    if (a[0] == "key") { try { return Keys.Press(a[1]) ? 0 : 1; } catch { return 1; } }
    // fghwnd <hwnd>: put one of our own windows (the overlay) in the foreground, so input stops going to the game.
    if (a[0] == "fghwnd") { try { Console.Write(Win.FocusHwnd(new IntPtr(long.Parse(a[1]))) ? 1 : 0); return 0; } catch { return 1; } }
    var pids = GamePids(a[1]);
    try {
      switch (a[0]) {
        case "getvol": Console.Write(Audio.GetVolume(pids)); return 0;
        case "vol": Console.Write(Audio.SetVolume(pids, int.Parse(a[2]))); return 0;
        case "mute": Console.Write(Audio.Mute(pids, a.Length > 2 && a[2] == "1")); return 0;
        case "focus": Console.Write(Win.Focus(pids) ? 1 : 0); return 0;
        case "win": Console.Write(Win.State(pids)); return 0;
        case "isfg": Console.Write(Win.IsForeground(pids) ? 1 : 0); return 0;
        case "haswin": Console.Write(Win.HasMainWindow(pids) ? 1 : 0); return 0;
        case "hold": Hold(pids); return 0;
        case "resume": Console.Write(Resume(pids)); return 0;
        case "anticheat": Console.Write(AntiCheat(a[1]) ? 1 : 0); return 0;
        case "close": Console.Write(Win.CloseAll(pids)); return 0;
        case "kill": Console.Write(Kill(pids)); return 0;
        case "count": Console.Write(pids.Count); return 0;
      }
    } catch (Exception e) { Console.Error.Write(e.Message); return 1; }
    return 2;
  }

  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);

  // Process ids whose exe lives under dir. Limited-information access works for most elevated/protected games too.
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
  // Force-stop every process of the game. Prints "stopped/total" (protected processes refuse).
  static string Kill(HashSet<int> pids) {
    int n = 0;
    foreach (var pid in pids) {
      var h = OpenProcess(0x0001, false, pid); // PROCESS_TERMINATE
      if (h == IntPtr.Zero) continue;
      if (TerminateProcess(h, 1)) n++;
      CloseHandle(h);
    }
    return n + "/" + pids.Count;
  }
  [DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr h);
  [DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr h);
  // Pauses every process of the game, like a console's home menu, until stdin closes.
  static void Hold(HashSet<int> pids) {
    var held = new List<IntPtr>(); // kept open: the same processes are resumed, even if a pid is reused
    try {
      foreach (var pid in pids) {
        var h = OpenProcess(0x0800, false, pid); // PROCESS_SUSPEND_RESUME
        if (h == IntPtr.Zero) continue; // protected (anti-cheat) or gone
        if (NtSuspendProcess(h) == 0) held.Add(h); else CloseHandle(h);
      }
      Console.Write(held.Count);
      if (held.Count > 0) Console.OpenStandardInput().Read(new byte[1], 0, 1); // returns when Dexco closes the pipe or dies
    } finally {
      foreach (var h in held) { NtResumeProcess(h); CloseHandle(h); }
    }
  }
  static int Resume(HashSet<int> pids) {
    int n = 0;
    foreach (var pid in pids) {
      var h = OpenProcess(0x0800, false, pid); // PROCESS_SUSPEND_RESUME
      if (h == IntPtr.Zero) continue;
      if (NtResumeProcess(h) == 0) n++;
      CloseHandle(h);
    }
    return n;
  }
  // Games shipping an anti-cheat: pausing them could get the player kicked, so they are never frozen.
  static bool AntiCheat(string dir) {
    try {
      foreach (var d in System.IO.Directory.EnumerateDirectories(dir, "*", System.IO.SearchOption.AllDirectories)) {
        var n = System.IO.Path.GetFileName(d).ToLowerInvariant();
        if (n == "easyanticheat" || n == "battleye" || n == "eac" || n == "vanguard" || n.StartsWith("easyanticheat")) return true;
      }
      foreach (var f in System.IO.Directory.EnumerateFiles(dir, "*", System.IO.SearchOption.AllDirectories)) {
        var n = System.IO.Path.GetFileName(f).ToLowerInvariant();
        if (n.StartsWith("easyanticheat") || n.StartsWith("beservice") || n.StartsWith("battleye") || n == "eac_launcher.exe" || n.Contains("anticheat")) return true;
      }
    } catch { return true; } // not readable to the end: better never paused than a player kicked
    return false;
  }

  static HashSet<int> GamePids(string dir) {
    dir = dir.TrimEnd('\\', '/') + "\\";
    var set = new HashSet<int>();
    foreach (var p in Process.GetProcesses()) {
      var h = OpenProcess(0x1000, false, p.Id);
      if (h == IntPtr.Zero) continue;
      var sb = new StringBuilder(1024); int n = sb.Capacity;
      if (QueryFullProcessImageName(h, 0, sb, ref n) && sb.ToString().StartsWith(dir, StringComparison.OrdinalIgnoreCase)) set.Add(p.Id);
      CloseHandle(h);
    }
    return set;
  }
}

static class Win {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, int flags);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, int flags, IntPtr extra);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  struct RECT { public int L, T, R, B; }

  static long Area(IntPtr h) { RECT r; GetWindowRect(h, out r); return (long)(r.R - r.L) * (r.B - r.T); }

  public static bool HasMainWindow(HashSet<int> pids) {
    var h = MainWindow(pids);
    return h != IntPtr.Zero && Area(h) * 3 >= (long)GetSystemMetrics(0) * GetSystemMetrics(1); // SM_CXSCREEN, SM_CYSCREEN
  }

  // The game's biggest visible top-level window.
  static IntPtr MainWindow(HashSet<int> pids) {
    IntPtr best = IntPtr.Zero; long area = -1;
    EnumWindows((h, l) => {
      int pid; GetWindowThreadProcessId(h, out pid);
      if (!pids.Contains(pid) || !IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true; // 4 = GW_OWNER
      long s = Area(h);
      if (s > area) { area = s; best = h; }
      return true;
    }, IntPtr.Zero);
    return best;
  }

  public static bool Focus(HashSet<int> pids) {
    var h = MainWindow(pids);
    if (h == IntPtr.Zero) return false;
    if (InFront(h)) return true;
    if (IsIconic(h)) ShowWindowAsync(h, 9); // SW_RESTORE; async: a paused game would block us
    keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, 2, IntPtr.Zero); // an Alt tap lets a background process take the foreground
    SetForegroundWindow(h);
    // Its return value is not proof (Windows may only flash the taskbar button): look at who is in front.
    for (int i = 0; i < 10; i++) { if (InFront(h)) return true; System.Threading.Thread.Sleep(30); }
    return false;
  }

  // The window itself or a dialog it owns (3 = GA_ROOTOWNER).
  static bool InFront(IntPtr h) { return GetAncestor(GetForegroundWindow(), 3) == h; }

  public static string State(HashSet<int> pids) {
    var h = MainWindow(pids);
    return h.ToInt64() + " " + (h != IntPtr.Zero && InFront(h) ? 1 : 0);
  }

  public static bool FocusHwnd(IntPtr h) {
    if (GetForegroundWindow() == h) return true;
    keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, 2, IntPtr.Zero);
    return SetForegroundWindow(h);
  }

  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  public static bool ShowDesktop() { return PostMessage(FindWindow("Shell_TrayWnd", null), 0x0111, new IntPtr(407), IntPtr.Zero); } // WM_COMMAND, the taskbar's "show desktop": unlike "minimize all" it also covers a window that does not answer
  // Asks every visible window of the game to close (as Alt+F4 / the X button): the game quits its own way,
  // saving if it saves on exit. Returns how many windows were asked.
  public static int CloseAll(HashSet<int> pids) {
    int n = 0;
    EnumWindows((h, l) => {
      int pid; GetWindowThreadProcessId(h, out pid);
      if (pids.Contains(pid) && IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero && PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero)) n++; // top-level (no owner), WM_CLOSE
      return true;
    }, IntPtr.Zero);
    return n;
  }

  public static bool IsForeground(HashSet<int> pids) {
    int pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    return pids.Contains(pid);
  }
}

// Windows Core Audio: per-application sessions, like the volume mixer.
static class Audio {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devices); }

  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IMMDevice d); }

  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }

  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    [PreserveSig] int GetAudioSessionControl(IntPtr g, int f, out IntPtr c);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr g, int f, out IntPtr v);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e);
  }

  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s); }

  // The first nine methods are IAudioSessionControl's; only their slots matter here.
  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    void _1(); void _2(); void _3(); void _4(); void _5(); void _6(); void _7(); void _8(); void _9();
    [PreserveSig] int GetSessionIdentifier(out IntPtr s);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr s);
    [PreserveSig] int GetProcessId(out int pid);
  }

  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    [PreserveSig] int SetMasterVolume(float v, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float v);
    [PreserveSig] int SetMute(bool mute, ref Guid ctx);
  }

  // Every audio session of the game on every active output device.
  static List<ISimpleAudioVolume> Sessions(HashSet<int> pids) {
    var list = new List<ISimpleAudioVolume>();
    var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDeviceCollection devs; en.EnumAudioEndpoints(0, 1, out devs); // eRender, DEVICE_STATE_ACTIVE
    int nd; devs.GetCount(out nd);
    var iid = typeof(IAudioSessionManager2).GUID;
    for (int d = 0; d < nd; d++) {
      IMMDevice dev; devs.Item(d, out dev);
      object o; if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) continue; // CLSCTX_ALL
      IAudioSessionEnumerator se; ((IAudioSessionManager2)o).GetSessionEnumerator(out se);
      int ns; se.GetCount(out ns);
      for (int i = 0; i < ns; i++) {
        IAudioSessionControl2 s; se.GetSession(i, out s);
        int pid; s.GetProcessId(out pid);
        if (pids.Contains(pid)) list.Add((ISimpleAudioVolume)s);
      }
    }
    return list;
  }

  public static int Mute(HashSet<int> pids, bool mute) {
    var ctx = Guid.Empty; int n = 0;
    foreach (var v in Sessions(pids)) if (v.SetMute(mute, ref ctx) == 0) n++;
    return n;
  }

  public static int GetVolume(HashSet<int> pids) {
    float v; foreach (var s in Sessions(pids)) if (s.GetMasterVolume(out v) == 0) return (int)Math.Round(v * 100);
    return -1;
  }

  public static int SetVolume(HashSet<int> pids, int pct) {
    var ctx = Guid.Empty; int n = 0;
    foreach (var v in Sessions(pids)) if (v.SetMasterVolume(Math.Max(0, Math.Min(100, pct)) / 100f, ref ctx) == 0) n++;
    return n;
  }
}

// Synthesized key presses (scan codes, which keyboard hooks such as Medal's see like real keys).
static class Keys {
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit, Size = 40)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEYBDINPUT ki; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);

  static ushort Vk(string k) {
    switch (k.ToLowerInvariant()) { case "alt": return 0x12; case "ctrl": return 0x11; case "shift": return 0x10; }
    if (k.Length > 1 && (k[0] == 'F' || k[0] == 'f')) { int n; if (int.TryParse(k.Substring(1), out n) && n >= 1 && n <= 24) return (ushort)(0x6F + n); }
    if (k.Length == 1) return (ushort)char.ToUpperInvariant(k[0]);
    throw new ArgumentException("tasto sconosciuto: " + k);
  }
  static INPUT In(ushort vk, bool up) {
    var i = new INPUT { type = 1 }; // INPUT_KEYBOARD
    i.ki.scan = (ushort)MapVirtualKey(vk, 0);
    i.ki.flags = 0x0008 | (up ? 0x0002u : 0); // KEYEVENTF_SCANCODE | KEYEVENTF_KEYUP
    return i;
  }
  public static bool Press(string combo) {
    var vks = new List<ushort>();
    foreach (var k in combo.Split('+')) vks.Add(Vk(k.Trim()));
    var seq = new List<INPUT>();
    foreach (var v in vks) seq.Add(In(v, false));
    for (int i = vks.Count - 1; i >= 0; i--) seq.Add(In(vks[i], true));
    return SendInput((uint)seq.Count, seq.ToArray(), Marshal.SizeOf(typeof(INPUT))) == seq.Count;
  }
}

