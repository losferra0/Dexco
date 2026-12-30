// Small native helper for the launcher, built with the .NET Framework compiler that ships with Windows:
//   build/make-helper.cmd  ->  src/main/native/glhelper.exe
// Commands (the game is identified by its install folder, every process running from it counts, or by the path of its exe):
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
//   glhelper audio <dir> <gdm> streams what the game (g), Discord (d) and the microphone (m) sound like, each on
//                             its own track, until stdin closes: see class Tracks
//   glhelper video <hwnd> <pid> hands the pictures of a window to process <pid>, until stdin closes: see class Video
//   glhelper share            prints "share" each time a controller's Share button is pressed, until stdin closes: see class SharePad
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
    if (a.Length == 1 && a[0] == "share") { SharePad.Run(); return 0; }
    if (a.Length < 2) return 2;
    if (a[0] == "key") { try { return Keys.Press(a[1]) ? 0 : 1; } catch { return 1; } }
    // fghwnd <hwnd>: put one of our own windows (the overlay) in the foreground, so input stops going to the game.
    if (a[0] == "fghwnd") { try { Console.Write(Win.FocusHwnd(new IntPtr(long.Parse(a[1]))) ? 1 : 0); return 0; } catch { return 1; } }
    if (a[0] == "audio") { try { Tracks.Run(a[1], a.Length > 2 ? a[2] : "gdm"); return 0; } catch (Exception e) { Console.Error.Write(e.Message); return 1; } }
    if (a[0] == "video" && a.Length > 2) { try { return Video.Run(new IntPtr(long.Parse(a[1])), int.Parse(a[2])); } catch (Exception e) { Console.Error.Write(e.Message + " 0x" + Marshal.GetHRForException(e).ToString("x")); return 1; } }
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
      var all = System.IO.SearchOption.AllDirectories;
      if (System.IO.File.Exists(dir)) { dir = System.IO.Path.GetDirectoryName(dir); all = System.IO.SearchOption.TopDirectoryOnly; }
      foreach (var d in System.IO.Directory.EnumerateDirectories(dir, "*", all)) {
        var n = System.IO.Path.GetFileName(d).ToLowerInvariant();
        if (n == "easyanticheat" || n == "battleye" || n == "eac" || n == "vanguard" || n.StartsWith("easyanticheat")) return true;
      }
      foreach (var f in System.IO.Directory.EnumerateFiles(dir, "*", all)) {
        var n = System.IO.Path.GetFileName(f).ToLowerInvariant();
        if (n.StartsWith("easyanticheat") || n.StartsWith("beservice") || n.StartsWith("battleye") || n == "eac_launcher.exe" || n.Contains("anticheat")) return true;
      }
    } catch { return true; } // not readable to the end: better never paused than a player kicked
    return false;
  }

  public static HashSet<int> GamePids(string dir) {
    bool one = System.IO.File.Exists(dir); // a game in a folder shared with other programs: its exe alone
    if (!one) dir = dir.TrimEnd('\\', '/') + "\\";
    var set = new HashSet<int>();
    foreach (var p in Process.GetProcesses()) {
      var h = OpenProcess(0x1000, false, p.Id);
      if (h == IntPtr.Zero) continue;
      var sb = new StringBuilder(1024); int n = sb.Capacity;
      if (QueryFullProcessImageName(h, 0, sb, ref n) && (one ? sb.ToString().Equals(dir, StringComparison.OrdinalIgnoreCase) : sb.ToString().StartsWith(dir, StringComparison.OrdinalIgnoreCase))) set.Add(p.Id);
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
    return Arrived(h);
  }
  // SetForegroundWindow's return value is not proof (Windows may only flash the taskbar button): look at who is in front.
  static bool Arrived(IntPtr h) {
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
    if (InFront(h)) return true;
    keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, 2, IntPtr.Zero);
    SetForegroundWindow(h);
    return Arrived(h);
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

// The Share button (Create on a DualSense). XInput doesn't report it, so: Xbox controllers through GameInput, part of
// Windows, on any connection; PlayStation ones, and the Xbox one on Bluetooth, from the reports they send (raw input).
// Both also see it while a game is in front, and leave the game its input.
class SharePad : System.Windows.Forms.NativeWindow {
  [StructLayout(LayoutKind.Sequential)] struct RAWINPUTDEVICE { public ushort Page, Usage; public int Flags; public IntPtr Window; }
  [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] d, int n, int size);
  [DllImport("user32.dll")] static extern int GetRawInputData(IntPtr h, int cmd, byte[] data, ref int size, int header);
  [DllImport("user32.dll")] static extern int GetRawInputDeviceInfo(IntPtr h, int cmd, byte[] data, ref int size);
  [DllImport("gameinput.dll")] static extern int GameInputCreate(out IntPtr input);

  // GameInput v0, the version in Windows: its methods are called by their place in the table.
  delegate void SystemButton(ulong token, IntPtr ctx, IntPtr device, ulong time, int now, int before);
  delegate int RegisterSystemButton(IntPtr me, IntPtr device, int buttons, IntPtr ctx, SystemButton f, out ulong token);
  delegate void SetFocusPolicy(IntPtr me, int policy);
  static readonly SystemButton OnSystemButton = (token, ctx, device, time, now, before) => { if ((now & ~before & 2) != 0) Say(); };
  static T Method<T>(IntPtr o, int slot) { return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(o), slot * IntPtr.Size), typeof(T)); }
  static void Listen() {
    try {
      IntPtr input; ulong token;
      Marshal.ThrowExceptionForHR(GameInputCreate(out input));
      Method<SetFocusPolicy>(input, 21)(input, 0x100); // GameInputEnableBackgroundShareButton
      Marshal.ThrowExceptionForHR(Method<RegisterSystemButton>(input, 10)(input, IntPtr.Zero, 2, IntPtr.Zero, OnSystemButton, out token)); // GameInputSystemButtonShare
    } catch (Exception e) { Console.Error.WriteLine("GameInput: " + e.Message); } // not in this Windows: raw input alone
  }

  static readonly object one = new object();
  static int last = Environment.TickCount - 1000;
  static void Say() { // the same press can come from both
    lock (one) {
      if (Environment.TickCount - last < 1000) return;
      last = Environment.TickCount;
      Console.WriteLine("share");
    }
  }

  public static void Run() {
    var w = new SharePad();
    w.CreateHandle(new System.Windows.Forms.CreateParams { Parent = new IntPtr(-3) }); // HWND_MESSAGE
    var d = new[] { 4, 5 }; // joystick, gamepad
    if (!RegisterRawInputDevices(Array.ConvertAll(d, u => new RAWINPUTDEVICE { Page = 1, Usage = (ushort)u, Flags = 0x100, Window = w.Handle }), 2, Marshal.SizeOf(typeof(RAWINPUTDEVICE)))) // RIDEV_INPUTSINK
      Console.Error.WriteLine("raw input: " + Marshal.GetLastWin32Error());
    Listen();
    new System.Threading.Thread(() => { Console.OpenStandardInput().Read(new byte[1], 0, 1); Environment.Exit(0); }) { IsBackground = true }.Start();
    System.Windows.Forms.Application.Run();
  }

  readonly Dictionary<IntPtr, int> held = new Dictionary<IntPtr, int>(); // device -> buttons pressed since Share went down
  protected override void WndProc(ref System.Windows.Forms.Message m) {
    if (m.Msg == 0x00FF) Report(m.LParam); // WM_INPUT
    base.WndProc(ref m);
  }
  void Report(IntPtr raw) {
    int head = 8 + 2 * IntPtr.Size, size = 0, n = 32; // RAWINPUTHEADER; then the size of a report, how many, the reports
    GetRawInputData(raw, 0x10000003, null, ref size, head); // RID_INPUT
    var b = new byte[size];
    if (size < head + 8 || GetRawInputData(raw, 0x10000003, b, ref size, head) != size || BitConverter.ToInt32(b, 0) != 2) return; // RIM_TYPEHID
    var device = IntPtr.Size == 8 ? new IntPtr(BitConverter.ToInt64(b, 8)) : new IntPtr(BitConverter.ToInt32(b, 8));
    var info = new byte[32]; info[0] = 32;
    if (GetRawInputDeviceInfo(device, 0x2000000b, info, ref n) <= 0) return; // RIDI_DEVICEINFO: size, type, vendor, product
    int vendor = BitConverter.ToInt32(info, 8), product = BitConverter.ToInt32(info, 12), len = BitConverter.ToInt32(b, head), count = BitConverter.ToInt32(b, head + 4);
    for (int i = 0; i < count; i++) {
      var r = new byte[len];
      Array.Copy(b, head + 8 + i * len, r, 0, len);
      int now = Buttons(vendor, product, r), was;
      if (now < 0) continue;
      held.TryGetValue(device, out was);
      if ((now & 1) != 0) {
        if (vendor == 0x045E && was == 0) Say();
        held[device] = was | now;
      } else if (was != 0) {
        held.Remove(device);
        // On release, and not with Options: the two together open the in-game menu.
        if (vendor == 0x054C && was == 1) Say();
      }
    }
  }
  // 1: Share, 2: Options; -1: a report that doesn't say.
  public static int Buttons(int vendor, int product, byte[] r) {
    int at = -1;
    if (vendor == 0x045E && product == 0x0B13 && r.Length == 16) return (r[12] & 8) >> 3; // Xbox Series on Bluetooth
    if (vendor != 0x054C || r.Length < 10) return -1;
    if (product == 0x05C4 || product == 0x09CC || product == 0x0BA0) at = r[0] == 0x01 ? 6 : r[0] == 0x11 ? 8 : -1; // DualShock 4, its USB adapter
    else if (product == 0x0CE6 || product == 0x0DF2) // DualSense, DualSense Edge; on Bluetooth the short report until a program asks for the full one
      at = r[0] == 0x31 ? 10 : r[0] != 0x01 ? -1 : r.Length == 10 || r.Length == 78 ? 6 : 9;
    return at < 0 || at >= r.Length ? -1 : (r[at] >> 4) & 3;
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

// Three audio tracks recorded apart, for the clips. Output on stdout: a double (Unix time in ms of the first
// sample), then blocks of 20 ms: game, Discord, microphone, each 960 stereo frames, 16 bit, 48 kHz.
// A track with nothing to say is silence, so the position in the stream is always the time.
static class Tracks {
  const int Rate = 48000, Block = 960, Size = Rate * 4; // frames; the ring holds 4 s
  const int Delay = Rate / 5;                           // written out 200 ms late: every packet has arrived by then

  [StructLayout(LayoutKind.Sequential, Pack = 2)] struct WAVEFORMATEX { public ushort tag, ch; public uint rate, bytes; public ushort align, bits, extra; }
  [StructLayout(LayoutKind.Sequential)] struct ACTIVATION { public int type, pid, mode; }
  [StructLayout(LayoutKind.Explicit, Size = 24)] struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public int size; [FieldOffset(16)] public IntPtr data; }

  [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioClient {
    [PreserveSig] int Initialize(int mode, uint flags, long duration, long period, ref WAVEFORMATEX f, IntPtr session);
    void _1(); void _2(); void _3(); void _4(); void _5(); void _6();
    [PreserveSig] int Start(); [PreserveSig] int Stop(); void _7(); void _8();
    [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  }
  [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioCaptureClient {
    [PreserveSig] int GetBuffer(out IntPtr data, out int frames, out int flags, out long pos, out long qpc);
    [PreserveSig] int ReleaseBuffer(int frames);
    [PreserveSig] int GetNextPacketSize(out int frames);
  }
  [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IActivateOperation { [PreserveSig] int GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IActivateHandler { void ActivateCompleted(IActivateOperation op); }
  [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAgileObject { }
  class Handler : IActivateHandler, IAgileObject {
    public System.Threading.ManualResetEvent Done = new System.Threading.ManualResetEvent(false);
    public void ActivateCompleted(IActivateOperation op) { Done.Set(); }
  }
  [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
  static extern void ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid iid, ref PROPVARIANT p, IActivateHandler h, out IActivateOperation op);

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevices { void _1(); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice d); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice {
    [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    void _1(); [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PROCESSENTRY32 {
    public int size, usage, pid; public IntPtr heap; public int module, threads, parent, pri, flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe;
  }
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(int flags, int pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PROCESSENTRY32 e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PROCESSENTRY32 e);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  // One thing being listened to: a process with its children, or the microphone.
  class Source {
    public int Track; public string Key; public IAudioClient Client; public IAudioCaptureClient Cap; public long Next = -1;
  }
  static readonly int[][] ring = { new int[Size * 2], new int[Size * 2], new int[Size * 2] };
  static readonly List<Source> sources = new List<Source>();
  static readonly Stopwatch clock = new Stopwatch();
  static long startQpc; // in 100 ns, as the packets' times
  static long written;  // frames sent out

  static Source Open(object client, int track, string key, uint flags) {
    var c = (IAudioClient)client;
    var f = new WAVEFORMATEX { tag = 1, ch = 2, rate = Rate, bytes = Rate * 4, align = 4, bits = 16 };
    int hr = c.Initialize(0, flags | 0x80000000 | 0x08000000, 2000000, 0, ref f, IntPtr.Zero); // shared; AUTOCONVERTPCM, SRC_DEFAULT_QUALITY; 200 ms
    if (hr != 0) throw new COMException("Initialize " + key, hr);
    var iid = typeof(IAudioCaptureClient).GUID; object cap;
    hr = c.GetService(ref iid, out cap);
    if (hr == 0) hr = c.Start();
    if (hr != 0) throw new COMException("Start " + key, hr);
    return new Source { Track = track, Key = key, Client = c, Cap = (IAudioCaptureClient)cap };
  }
  // What a process and its children play, whatever device it goes to (Windows 10 2004 or later).
  static Source Process_(int pid, int track, string key) {
    var a = new ACTIVATION { type = 1, pid = pid, mode = 0 }; // PROCESS_LOOPBACK, INCLUDE_TARGET_PROCESS_TREE
    var mem = Marshal.AllocHGlobal(12);
    try {
      Marshal.StructureToPtr(a, mem, false);
      var p = new PROPVARIANT { vt = 65, size = 12, data = mem }; // VT_BLOB
      var iid = typeof(IAudioClient).GUID; var h = new Handler(); IActivateOperation op;
      ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref iid, ref p, h, out op);
      if (!h.Done.WaitOne(3000)) throw new Exception("Activate timeout " + key);
      int hr; object o; op.GetActivateResult(out hr, out o);
      if (hr != 0) throw new COMException("Activate " + key, hr);
      return Open(o, track, key, 0x00020000); // LOOPBACK
    } finally { Marshal.FreeHGlobal(mem); }
  }

  // Keeps `sources` in step with what is running. Children are covered by their parent's capture.
  static void Look(string dir, string want) {
    var parent = new Dictionary<int, int>(); var discord = new HashSet<int>();
    var snap = CreateToolhelp32Snapshot(2, 0); // TH32CS_SNAPPROCESS
    var e = new PROCESSENTRY32(); e.size = Marshal.SizeOf(typeof(PROCESSENTRY32));
    for (bool ok = Process32FirstW(snap, ref e); ok; ok = Process32NextW(snap, ref e)) {
      parent[e.pid] = e.parent;
      var n = e.exe.ToLowerInvariant();
      if (n == "discord.exe" || n == "discordptb.exe" || n == "discordcanary.exe") discord.Add(e.pid);
    }
    CloseHandle(snap);
    var keys = new Dictionary<string, Func<Source>>();
    Action<HashSet<int>, int> add = (pids, track) => {
      foreach (var pid in pids) {
        int up; if (parent.TryGetValue(pid, out up) && pids.Contains(up)) continue;
        int id = pid; var key = track + ":" + pid;
        keys[key] = () => Process_(id, track, key);
      }
    };
    if (want.Contains("g")) add(Program.GamePids(dir), 0);
    if (want.Contains("d")) add(discord, 1);
    if (want.Contains("m")) {
      IDevice dev; string id;
      if (((IDevices)new MMDeviceEnumerator()).GetDefaultAudioEndpoint(1, 0, out dev) == 0 && dev.GetId(out id) == 0) { // eCapture, eConsole
        var key = "2:" + id;
        keys[key] = () => {
          var iid = typeof(IAudioClient).GUID; object o; int hr = dev.Activate(ref iid, 23, IntPtr.Zero, out o);
          if (hr != 0) throw new COMException("Activate " + key, hr);
          return Open(o, 2, key, 0);
        };
      }
    }
    lock (sources) {
      for (int i = sources.Count - 1; i >= 0; i--) if (!keys.Remove(sources[i].Key)) { sources[i].Client.Stop(); sources.RemoveAt(i); }
    }
    foreach (var k in keys) {
      try { var s = k.Value(); lock (sources) sources.Add(s); }
      catch (Exception x) { if (failed.Add(k.Key)) Console.Error.WriteLine(x.Message + " 0x" + Marshal.GetHRForException(x).ToString("x")); }
    }
  }
  static readonly HashSet<string> failed = new HashSet<string>(); // each reported once, tried again at every look

  static long NowFrames() { return clock.ElapsedTicks * Rate / Stopwatch.Frequency; }

  // Moves what a source has into its track, at the time it was heard. False: the source is gone.
  static bool Read(Source s) {
    int n;
    while (true) {
      int hr = s.Cap.GetNextPacketSize(out n);
      if (hr != 0) return false;
      if (n == 0) return true;
      IntPtr data; int flags; long pos, qpc;
      hr = s.Cap.GetBuffer(out data, out n, out flags, out pos, out qpc);
      if (hr < 0) return false;
      long now = NowFrames(), at = (qpc - startQpc) * Rate / 10000000;
      if (at < now - Rate || at > now) at = now - n; // no usable time in the packet
      if (s.Next >= 0 && Math.Abs(at - s.Next) < Rate * 3 / 100) at = s.Next; // the packets of one sound stay joined
      s.Next = at + n;
      if ((flags & 2) == 0) { // AUDCLNT_BUFFERFLAGS_SILENT
        var pcm = new short[n * 2]; Marshal.Copy(data, pcm, 0, pcm.Length);
        var to = ring[s.Track];
        for (int i = 0; i < n; i++) {
          long f = at + i;
          if (f < written || f >= written + Size) continue;
          int k = (int)(f % Size) * 2;
          to[k] += pcm[i * 2]; to[k + 1] += pcm[i * 2 + 1];
        }
      }
      s.Cap.ReleaseBuffer(n);
    }
  }

  public static void Run(string dir, string want) {
    var end = new System.Threading.Thread(() => { try { Console.OpenStandardInput().Read(new byte[1], 0, 1); } catch { } Environment.Exit(0); });
    end.IsBackground = true; end.Start();
    clock.Start();
    startQpc = (long)(Stopwatch.GetTimestamp() * (10000000.0 / Stopwatch.Frequency));
    double t0 = (DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
    var look = new System.Threading.Thread(() => {
      while (true) { try { Look(dir, want); } catch (Exception e) { Console.Error.WriteLine(e.Message); } System.Threading.Thread.Sleep(3000); }
    });
    look.IsBackground = true; look.Start();
    var o = Console.OpenStandardOutput();
    o.Write(BitConverter.GetBytes(t0), 0, 8);
    var block = new byte[Block * 4 * 3];
    while (true) {
      System.Threading.Thread.Sleep(10);
      lock (sources) for (int i = sources.Count - 1; i >= 0; i--) if (!Read(sources[i])) sources.RemoveAt(i); // opened again at the next look
      while (NowFrames() - Delay >= written + Block) {
        int b = 0;
        foreach (var r in ring) for (int i = 0; i < Block * 2; i++) {
          int k = (int)(written % Size) * 2 + i; // Size is a multiple of Block: a block never wraps
          int v = Math.Max(-32768, Math.Min(32767, r[k])); r[k] = 0;
          block[b++] = (byte)v; block[b++] = (byte)(v >> 8);
        }
        o.Write(block, 0, block.Length); // throws when Dexco is gone: the process ends
        written += Block;
      }
      o.Flush();
    }
  }
}

// The pictures of a window, for the clips. Chromium captures windows the same way (Windows.Graphics.Capture) but
// leaves MinUpdateInterval as it is: since Windows 11 24H2 that means one picture every 16 ms at most, so a 75 Hz
// screen (13.3 ms) gives one refresh out of two, 37 fps. Here it is lowered, and 60 pictures a second are kept.
// Each one is copied into one of a few textures shared with process <pid>. Lines on stdout:
//   tex <i> <handle> <w> <h>   texture i, as a handle of that process (a new size makes new ones)
//   f <i> <us>                 a picture is in texture i; it is not touched until a line "<i>" comes on stdin
// Exit code 3: this Windows has no such setting, and no such limit.
static class Video {
  const int Textures = 4;
  const long Tick = 10000000 / 60;  // 60 fps, in 100 ns
  const long Shortest = 80000;      // 8 ms: at least 60 fps at any refresh rate, and not 240 on a 240 Hz screen

  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int W, H; }
  [StructLayout(LayoutKind.Sequential)] struct DESC { public int W, H, Mips, Array, Format, Samples, Quality, Usage, Bind, Cpu, Misc; }
  [StructLayout(LayoutKind.Sequential)] struct BOX { public int L, T, Front, R, B, Back; }

  [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IItemInterop { IItem CreateForWindow(IntPtr hwnd, ref Guid iid); }
  [ComImport, Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface IItem { void _1(); SIZE Size(); }
  [ComImport, Guid("589B103F-6BBC-5DF5-A991-02E28B3B66D5"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface IPoolStatics2 { IPool CreateFreeThreaded(IntPtr device, int format, int count, SIZE size); }
  [ComImport, Guid("24EB6D22-1975-422E-82E7-780DBD8DDF24"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface IPool { void Recreate(IntPtr device, int format, int count, SIZE size); IFrame TryGetNextFrame(); void _1(); void _2(); ISession CreateCaptureSession(IItem item); }
  [ComImport, Guid("FA50C623-38DA-4B32-ACF3-FA9734AD800E"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface IFrame { [return: MarshalAs(UnmanagedType.IUnknown)] object Surface(); long SystemRelativeTime(); SIZE ContentSize(); }
  [ComImport, Guid("814E42A9-F70F-4AD7-939B-FDDCC6EB880D"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface ISession { void StartCapture(); }
  [ComImport, Guid("F2CDD966-22AE-5EA1-9596-3A289344C3BE"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface ISession3 { byte IsBorderRequired(); [PreserveSig] int SetIsBorderRequired(byte on); }
  [ComImport, Guid("67C0EA62-1F85-5061-925A-239BE0AC09CB"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface ISession5 { long MinUpdateInterval(); void SetMinUpdateInterval(long t); }
  [ComImport, Guid("30D5A829-7FA4-4026-83BB-D75BAE4EA99E"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  interface IClosable { void Close(); }
  [ComImport, Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDxgiAccess { IntPtr GetInterface(ref Guid iid); }
  [ComImport, Guid("30961379-4609-4A41-998E-54FE567EE0C1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDXGIResource1 { void _1(); void _2(); void _3(); void _4(); void _5(); void _6(); void _7(); void _8(); void _9(); void _10(); IntPtr CreateSharedHandle(IntPtr sec, uint access, IntPtr name); }

  // Direct3D's own interfaces are long: the few methods used are called by their place in the table.
  delegate int CreateTexture(IntPtr me, ref DESC d, IntPtr data, out IntPtr tex);
  delegate void CopyRegion(IntPtr me, IntPtr to, int sub, int x, int y, int z, IntPtr from, int fromSub, ref BOX box);
  delegate void Plain(IntPtr me);
  static T Method<T>(IntPtr o, int slot) { return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(o), slot * IntPtr.Size), typeof(T)); }

  [DllImport("d3d11.dll", PreserveSig = false)] static extern void D3D11CreateDevice(IntPtr adapter, int type, IntPtr sw, uint flags, IntPtr levels, int n, uint sdk, out IntPtr dev, IntPtr level, out IntPtr ctx);
  [DllImport("d3d11.dll", PreserveSig = false)] static extern void CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, out IntPtr dev);
  [DllImport("combase.dll", PreserveSig = false)] static extern void RoGetActivationFactory(IntPtr cls, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  [DllImport("combase.dll", PreserveSig = false, CharSet = CharSet.Unicode)] static extern void WindowsCreateString(string s, int n, out IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool DuplicateHandle(IntPtr from, IntPtr h, IntPtr to, out IntPtr copy, int access, bool inherit, int options);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("winmm.dll")] static extern int timeBeginPeriod(int ms);

  static object Factory(string cls, Guid iid) { IntPtr h; object o; WindowsCreateString(cls, cls.Length, out h); RoGetActivationFactory(h, ref iid, out o); return o; }
  static void Free(object o) { if (o == null) return; var c = o as IClosable; if (c != null) c.Close(); Marshal.ReleaseComObject(o); }

  static IntPtr dev, ctx, them; // the device, its context, the process that gets the pictures
  static readonly IntPtr[] tex = new IntPtr[Textures], theirs = new IntPtr[Textures];
  static readonly bool[] busy = new bool[Textures];

  static void Forget() {
    for (int i = 0; i < Textures; i++) {
      if (tex[i] == IntPtr.Zero) continue;
      IntPtr no; DuplicateHandle(them, theirs[i], IntPtr.Zero, out no, 0, false, 1); // DUPLICATE_CLOSE_SOURCE: closes theirs
      Marshal.Release(tex[i]); tex[i] = IntPtr.Zero;
    }
  }
  static void Share(SIZE s) {
    Forget();
    var d = new DESC { W = s.W, H = s.H, Mips = 1, Array = 1, Format = 87, Samples = 1, Bind = 0x28, Misc = 0x802 }; // B8G8R8A8; SHADER_RESOURCE, RENDER_TARGET; SHARED_NTHANDLE, SHARED
    for (int i = 0; i < Textures; i++) {
      Marshal.ThrowExceptionForHR(Method<CreateTexture>(dev, 5)(dev, ref d, IntPtr.Zero, out tex[i]));
      var r = (IDXGIResource1)Marshal.GetObjectForIUnknown(tex[i]);
      var h = r.CreateSharedHandle(IntPtr.Zero, 0x80000001, IntPtr.Zero); // DXGI_SHARED_RESOURCE_READ | WRITE
      if (!DuplicateHandle(GetCurrentProcess(), h, them, out theirs[i], 0, false, 3)) throw new Exception("DuplicateHandle " + Marshal.GetLastWin32Error()); // SAME_ACCESS, and closes ours
      Console.WriteLine("tex " + i + " " + theirs[i].ToInt64() + " " + s.W + " " + s.H);
      lock (busy) busy[i] = false;
    }
  }

  public static int Run(IntPtr hwnd, int pid) {
    SetProcessDpiAwarenessContext(new IntPtr(-4)); // PER_MONITOR_AWARE_V2: true sizes
    them = OpenProcess(0x0040, false, pid); // PROCESS_DUP_HANDLE
    if (them == IntPtr.Zero) throw new Exception("no process " + pid);
    // shortcut: the first graphics card, as Chromium; if the person assigns Dexco another one in Windows, the pictures cannot be shared.
    D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out dev, IntPtr.Zero, out ctx); // HARDWARE, BGRA_SUPPORT
    IntPtr dxgi, device; var iid = new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C"); // IDXGIDevice
    Marshal.ThrowExceptionForHR(Marshal.QueryInterface(dev, ref iid, out dxgi));
    CreateDirect3D11DeviceFromDXGIDevice(dxgi, out device);

    iid = typeof(IItem).GUID;
    var item = ((IItemInterop)Factory("Windows.Graphics.Capture.GraphicsCaptureItem", typeof(IItemInterop).GUID)).CreateForWindow(hwnd, ref iid);
    var size = item.Size();
    var pool = ((IPoolStatics2)Factory("Windows.Graphics.Capture.Direct3D11CaptureFramePool", typeof(IPoolStatics2).GUID)).CreateFreeThreaded(device, 87, 2, size);
    var session = pool.CreateCaptureSession(item);
    var s5 = session as ISession5;
    if (s5 == null) return 3;
    s5.SetMinUpdateInterval(Shortest);
    var s3 = session as ISession3;
    if (s3 != null) s3.SetIsBorderRequired(0); // no yellow frame around the game

    bool stop = false;
    new System.Threading.Thread(() => {
      string l; int i;
      while ((l = Console.In.ReadLine()) != null) if (int.TryParse(l, out i) && i >= 0 && i < Textures) lock (busy) busy[i] = false;
      stop = true;
    }) { IsBackground = true }.Start();

    var copy = Method<CopyRegion>(ctx, 46); var flush = Method<Plain>(ctx, 111);
    var texture = new Guid("6F15AAF2-D208-4E89-9AB4-489535D34F9C"); // ID3D11Texture2D
    var made = new SIZE(); long next = 0;
    timeBeginPeriod(1);
    session.StartCapture();
    while (!System.Threading.Volatile.Read(ref stop) && IsWindow(hwnd)) {
      var f = pool.TryGetNextFrame();
      if (f == null) { System.Threading.Thread.Sleep(2); continue; }
      try {
        var now = f.ContentSize(); long t = f.SystemRelativeTime();
        if (now.W != size.W || now.H != size.H) { // a new size: from the next picture
          if (now.W > 0 && now.H > 0 && !IsIconic(hwnd)) { size = now; Free(f); f = null; pool.Recreate(device, 87, 2, size); }
          continue;
        }
        if (IsIconic(hwnd) || t + 40000 < next) continue; // 4 ms early is on time
        if (made.W != size.W || made.H != size.H) { Share(size); made = size; }
        int i = 0;
        lock (busy) { while (i < Textures && busy[i]) i++; if (i < Textures) busy[i] = true; }
        if (i == Textures) continue; // the page is behind
        next = Math.Max(next + Tick, t);
        var surface = f.Surface();
        var from = ((IDxgiAccess)surface).GetInterface(ref texture);
        var box = new BOX { R = size.W, B = size.H, Back = 1 };
        copy(ctx, tex[i], 0, 0, 0, 0, from, 0, ref box);
        flush(ctx);
        Marshal.Release(from); Free(surface);
        Console.WriteLine("f " + i + " " + t / 10);
      } finally { Free(f); }
    }
    Free(session); Free(pool);
    Forget();
    return 0;
  }
}
