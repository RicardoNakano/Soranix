// Soranix clipboard helper (Settings > Links > Ask to play music links I copy).
// Windows tells it when the clipboard changes (no polling); it then reads the text and, if it
// is a Spotify / YouTube Music / SoundCloud link, writes it to stdout (base64 UTF-8, one line).
// It runs apart from Soranix because reading the clipboard waits on whichever app put something
// there: a stuck app can only stall this helper, never Soranix. It quits when its stdin closes
// (Soranix quit or turned the setting off).
// Build: C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /o /out:clip.exe clip.cs
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class Clip {
  [DllImport("user32.dll", SetLastError = true)] static extern bool AddClipboardFormatListener(IntPtr hwnd);
  const int WM_CLIPBOARDUPDATE = 0x031D;
  static readonly Regex Music = new Regex(@"(open\.spotify\.com/|spotify\.link/|music\.youtube\.com/|youtube\.com/watch|youtu\.be/|soundcloud\.com/|^\s*spotify:)", RegexOptions.IgnoreCase);
  static readonly System.IO.Stream Out = Console.OpenStandardOutput();
  static string last = ""; static DateTime lastAt = DateTime.MinValue;

  class Listener : NativeWindow {
    public Listener() {
      var cp = new CreateParams { Parent = new IntPtr(-3) };   // HWND_MESSAGE: a window that's never shown
      CreateHandle(cp);
      AddClipboardFormatListener(Handle);
    }
    // read a moment after the change, so the app that copied has finished writing (and one copy
    // that sends several change messages is read once)
    readonly System.Windows.Forms.Timer later = new System.Windows.Forms.Timer { Interval = 150 };
    public bool Ready() { later.Tick += (s, e) => { later.Stop(); Check(); }; return true; }
    protected override void WndProc(ref Message m) {
      if (m.Msg == WM_CLIPBOARDUPDATE) { later.Stop(); later.Start(); }
      base.WndProc(ref m);
    }
  }

  static void Check() {
    string t = null;
    for (int i = 0; i < 3 && t == null; i++) {   // (the app that copied may still hold it a moment)
      try { t = Clipboard.ContainsText() ? Clipboard.GetText() : ""; } catch { Thread.Sleep(60); }
    }
    if (string.IsNullOrEmpty(t) || t.Length > 500 || !Music.IsMatch(t)) return;
    if (t == last && (DateTime.Now - lastAt).TotalSeconds < 3) return;   // (the same copy again)
    last = t; lastAt = DateTime.Now;
    var b = Encoding.ASCII.GetBytes(Convert.ToBase64String(Encoding.UTF8.GetBytes(t.Trim())) + "\n");
    try { Out.Write(b, 0, b.Length); Out.Flush(); } catch { Environment.Exit(0); }
  }

  [STAThread]
  static void Main() {
    // stdin closes when Soranix goes away: quit with it
    new Thread(() => { try { var s = Console.OpenStandardInput(); var buf = new byte[64]; while (s.Read(buf, 0, buf.Length) > 0) { } } catch { } Environment.Exit(0); }) { IsBackground = true }.Start();
    new Listener().Ready();
    Application.Run();
  }
}
