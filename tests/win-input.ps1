# 윈도우 UI 점검용 진짜 마우스·키보드 입력 (tests/win-ui.mjs가 불러요)
#   click x y | dbl x y | move x y | drag x1 y1 x2 y2 | key VK | text 문자열 | shot 파일 | iconic 제목
param([string]$cmd, [string]$a, [string]$b, [string]$c, [string]$d)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class In {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, int e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, int f, int e);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint c, uint t);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static uint At(int x, int y) { P p; p.X = x; p.Y = y; return Pid(WindowFromPoint(p)); }
  public static void Combo(byte k, bool ctrl, bool alt) { if (ctrl) keybd_event(17, 29, 0, 0); if (alt) keybd_event(18, 56, 0, 0); System.Threading.Thread.Sleep(40); Key(k); System.Threading.Thread.Sleep(40); if (alt) keybd_event(18, 56, 2, 0); if (ctrl) keybd_event(17, 29, 2, 0); }
  public static void Down() { mouse_event(2, 0, 0, 0, 0); } public static void Up() { mouse_event(4, 0, 0, 0, 0); }
  public static void Key(byte k) { byte sc = (byte)MapVirtualKey(k, 0); keybd_event(k, sc, 0, 0); System.Threading.Thread.Sleep(30); keybd_event(k, sc, 2, 0); }
}
"@
switch ($cmd) {
  "click" { [In]::SetCursorPos([int]$a, [int]$b); Start-Sleep -m 80; [In]::Down(); Start-Sleep -m 60; [In]::Up() }
  "dbl"   { [In]::SetCursorPos([int]$a, [int]$b); Start-Sleep -m 80; [In]::Down(); [In]::Up(); Start-Sleep -m 70; [In]::Down(); [In]::Up() }
  "move"  { [In]::SetCursorPos([int]$a, [int]$b) }
  "drag"  {
    [In]::SetCursorPos([int]$a, [int]$b); Start-Sleep -m 80; [In]::Down()
    for ($i = 1; $i -le 20; $i++) { [In]::SetCursorPos([int]$a + ([int]$c - [int]$a) * $i / 20, [int]$b + ([int]$d - [int]$b) * $i / 20); Start-Sleep -m 25 }
    Start-Sleep -m 100; [In]::Up()
  }
  "key"   { [In]::Key([byte][int]$a) }
  "shot"  {
    $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bmp = New-Object System.Drawing.Bitmap $s.Width, $s.Height; $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($s.Location, [System.Drawing.Point]::Empty, $s.Size); $bmp.Save($a); $g.Dispose(); $bmp.Dispose()
  }
  "iconic" { $p = Get-Process Timer -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1; if ($p) { [In]::IsIconic($p.MainWindowHandle) } else { "none" } }
  "hold"   { [In]::SetCursorPos([int]$a, [int]$b); Start-Sleep -m 80; [In]::Down(); Start-Sleep -m ([int]$c); [In]::Up() }
  "rapid"  { [In]::SetCursorPos([int]$a, [int]$b); Start-Sleep -m 80; for ($i = 0; $i -lt [int]$c; $i++) { [In]::Down(); Start-Sleep -m 15; [In]::Up(); Start-Sleep -m 45 } }
  "rclick" { [In]::SetCursorPos([int]$a, [int]$b); Start-Sleep -m 80; [In]::mouse_event(8, 0, 0, 0, 0); [In]::mouse_event(16, 0, 0, 0, 0) }
  "combo"  { [In]::Combo([byte][int]$a, $b -match "ctrl", $b -match "alt") }
  "fg"     { (Get-Process -Id ([In]::Pid([In]::GetForegroundWindow()))).ProcessName }
  "under"  { (Get-Process -Id ([In]::At([int]$a, [int]$b))).ProcessName }
  "clear"  { (New-Object -ComObject Shell.Application).MinimizeAll() }
}
