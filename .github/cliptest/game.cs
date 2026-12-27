// Fake game: a borderless window that changes at every refresh. game.exe [hz]: tries to set the screen to hz first.
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Windows.Forms;
class G : Form {
  [DllImport("dwmapi.dll")] static extern int DwmFlush();
      if (System.IO.File.Exists("cmd.txt")) { try { var c = System.IO.File.ReadAllText("cmd.txt"); System.IO.File.Delete("cmd.txt"); if (c == "min") g.WindowState = FormWindowState.Minimized; else if (c == "max") g.WindowState = FormWindowState.Normal; else { g.WindowState = FormWindowState.Normal; g.Bounds = new Rectangle(0, 0, 801, 600); } } catch { } }
  [DllImport("dwmapi.dll")] static extern int DwmGetCompositionTimingInfo(IntPtr h, byte[] t);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string d, int i, ref DM m);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DM m, int f);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct DM {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; public short sv, dv, size, extra; public int fields, x, y, o, fo; public short c, d, yr, tt, col;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string form; public short lp; public int bpp, w, h, flags, hz, a, b, c2, d2, e, f, g, i; }
  static DM Now() { var m = new DM(); m.size = (short)Marshal.SizeOf(typeof(DM)); EnumDisplaySettings(null, -1, ref m); return m; }
  int n;
  G() { FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; Bounds = Screen.PrimaryScreen.Bounds; DoubleBuffered = true; BackColor = Color.FromArgb(200, 40, 40); Text = "game"; }
  protected override void OnPaint(PaintEventArgs e) { e.Graphics.FillRectangle(Brushes.Lime, (n * 7) % Width, 100, 80, 300); }
  [STAThread] static void Main(string[] a) {
    var m = Now(); Console.WriteLine("screen " + m.w + "x" + m.h + " @" + m.hz);
    var all = new System.Collections.Generic.SortedSet<string>(); var q = m; for (int i = 0; EnumDisplaySettings(null, i, ref q); i++) if (q.w == m.w && q.h == m.h) all.Add(q.hz + "");
    Console.WriteLine("rates " + string.Join(",", all));
    if (a.Length > 0) { m.hz = int.Parse(a[0]); m.fields = 0x400000; Console.WriteLine("set " + a[0] + " -> " + ChangeDisplaySettings(ref m, 0) + ", now @" + Now().hz); }
    var g = new G(); g.Show(); var w = System.Diagnostics.Stopwatch.StartNew(); int last = 0;
    while (!g.IsDisposed) {
      Application.DoEvents(); g.n++; g.Invalidate(new Rectangle(0, 90, g.Width, 330)); g.Update(); DwmFlush();
      if (w.ElapsedMilliseconds > 2000) { Console.WriteLine("game fps " + (g.n - last) * 1000.0 / w.ElapsedMilliseconds); last = g.n; w.Restart(); }
    }
  }
}
