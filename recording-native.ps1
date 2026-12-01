param(
  [ValidateSet('windows','all-windows','focus','monitor-at-cursor','wcap-state','wcap-start','wcap-stop','wcap-quit','recycle')]
  [string]$Action='windows',
  [long]$Handle=0,
  [int]$ProcessId=0,
  [string]$Path='',
  [ValidateSet('window','monitor')]
  [string]$Mode='window'
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class QingchangRecordingWin {
 public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
 [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Auto)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
 [DllImport("user32.dll")] public static extern bool EnumThreadWindows(uint threadId, EnumWindowsProc callback, IntPtr lParam);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextLengthW(IntPtr hWnd);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr hWnd, StringBuilder text, int count);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hWnd, ref POINT point);
 [DllImport("user32.dll", EntryPoint="GetWindowLongW")] public static extern int GetWindowLong(IntPtr hWnd, int index);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT point, uint flags);
 [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
 [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
 [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attribute, out int value, int size);
 [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
 [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attach, uint attachTo, bool value);
 [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr hWnd);
 [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
try {
  if (-not [QingchangRecordingWin]::SetProcessDpiAwarenessContext([IntPtr](-4))) {
    [void][QingchangRecordingWin]::SetProcessDPIAware()
  }
} catch {
  try { [void][QingchangRecordingWin]::SetProcessDPIAware() } catch {}
}

function Focus-Window([IntPtr]$Target) {
  if ($Target -eq [IntPtr]::Zero -or -not [QingchangRecordingWin]::IsWindow($Target)) {
    return [pscustomobject]@{found=$false;focused=$false;foreground=0}
  }
  if ($env:QINGCHANG_ALLOW_TEST_WINDOW -eq '1') {
    [void][QingchangRecordingWin]::SetWindowPos($Target,[IntPtr](-1),0,0,0,0,0x0003 -bor 0x0040)
    Start-Sleep -Milliseconds 180
  }
  if ([QingchangRecordingWin]::GetForegroundWindow() -eq $Target) {
    return [pscustomobject]@{found=$true;focused=$true;foreground=$Target.ToInt64()}
  }
  [uint32]$targetProcessId=0
  [uint32]$foregroundProcessId=0
  $targetThread=[QingchangRecordingWin]::GetWindowThreadProcessId($Target,[ref]$targetProcessId)
  $foregroundThread=[QingchangRecordingWin]::GetWindowThreadProcessId([QingchangRecordingWin]::GetForegroundWindow(),[ref]$foregroundProcessId)
  $currentThread=[QingchangRecordingWin]::GetCurrentThreadId()
  $attachedForeground=[QingchangRecordingWin]::AttachThreadInput($currentThread,$foregroundThread,$true)
  $attachedTarget=[QingchangRecordingWin]::AttachThreadInput($currentThread,$targetThread,$true)
  try {
    if ([QingchangRecordingWin]::IsIconic($Target)) {
      [void][QingchangRecordingWin]::ShowWindow($Target,9)
    }
    [void][QingchangRecordingWin]::BringWindowToTop($Target)
    [void][QingchangRecordingWin]::SetForegroundWindow($Target)
    [void][QingchangRecordingWin]::SetFocus($Target)
    Start-Sleep -Milliseconds 260
    $foreground=[QingchangRecordingWin]::GetForegroundWindow()
    return [pscustomobject]@{
      found=$true
      focused=($foreground -eq $Target)
      foreground=$foreground.ToInt64()
    }
  } finally {
    if ($attachedTarget) { [void][QingchangRecordingWin]::AttachThreadInput($currentThread,$targetThread,$false) }
    if ($attachedForeground) { [void][QingchangRecordingWin]::AttachThreadInput($currentThread,$foregroundThread,$false) }
  }
}

if ($Action -eq 'focus') {
  Focus-Window ([IntPtr]$Handle) | ConvertTo-Json -Compress
  exit 0
}

if ($Action -eq 'monitor-at-cursor') {
  $point=New-Object QingchangRecordingWin+POINT
  $cursorOk=[QingchangRecordingWin]::GetCursorPos([ref]$point)
  $monitor=if($cursorOk){[QingchangRecordingWin]::MonitorFromPoint($point,0)}else{[IntPtr]::Zero}
  if ($monitor -eq [IntPtr]::Zero) {
    $monitor=[QingchangRecordingWin]::MonitorFromPoint([QingchangRecordingWin+POINT]@{X=0;Y=0},2)
  }
  $info=New-Object QingchangRecordingWin+MONITORINFO
  $info.cbSize=[Runtime.InteropServices.Marshal]::SizeOf($info)
  $found=$monitor -ne [IntPtr]::Zero -and [QingchangRecordingWin]::GetMonitorInfo($monitor,[ref]$info)
  [pscustomobject]@{
    found=[bool]$found
    cursorX=if($cursorOk){$point.X}else{0}
    cursorY=if($cursorOk){$point.Y}else{0}
    x=if($found){$info.rcMonitor.Left}else{0}
    y=if($found){$info.rcMonitor.Top}else{0}
    width=if($found){$info.rcMonitor.Right-$info.rcMonitor.Left}else{0}
    height=if($found){$info.rcMonitor.Bottom-$info.rcMonitor.Top}else{0}
    primary=if($found){($info.dwFlags -band 1) -ne 0}else{$false}
  } | ConvertTo-Json -Compress
  exit 0
}

if ($Action -eq 'recycle') {
  if (-not $Path -or -not [IO.File]::Exists($Path)) {
    throw '录像文件已不存在'
  }
  Add-Type -AssemblyName Microsoft.VisualBasic
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile(
    $Path,
    [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,
    [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin
  )
  [pscustomobject]@{ok=$true;path=$Path} | ConvertTo-Json -Compress
  exit 0
}

if ($Action -like 'wcap-*') {
  function Find-WcapWindow([int]$Id) {
    if ($Id -le 0) { return [IntPtr]::Zero }
    $process=Get-Process -Id $Id -ErrorAction SilentlyContinue
    if (-not $process) { return [IntPtr]::Zero }
    foreach ($thread in $process.Threads) {
      $script:foundWcap=[IntPtr]::Zero
      $callback=[QingchangRecordingWin+EnumWindowsProc]{
        param([IntPtr]$window,[IntPtr]$unused)
        $class=New-Object System.Text.StringBuilder 256
        [void][QingchangRecordingWin]::GetClassNameW($window,$class,$class.Capacity)
        if ($class.ToString() -eq 'qingchang_cap_win' -or $class.ToString() -eq 'wcap_window_class') {
          $script:foundWcap=$window
          return $false
        }
        return $true
      }
      [void][QingchangRecordingWin]::EnumThreadWindows([uint32]$thread.Id,$callback,[IntPtr]::Zero)
      if ($script:foundWcap -ne [IntPtr]::Zero) { return $script:foundWcap }
    }
    return [IntPtr]::Zero
  }
  function Send-WcapHotkey([IntPtr]$Wcap,[int]$Hotkey=1) {
    return [QingchangRecordingWin]::PostMessageW($Wcap,0x0312,[IntPtr]$Hotkey,[IntPtr]::Zero)
  }
  $wcap=Find-WcapWindow $ProcessId
  $found=$wcap -ne [IntPtr]::Zero
  $focus=$null
  $sent=$null
  $closed=$null
  if ($Action -eq 'wcap-start' -and $found) {
    if ($Mode -eq 'monitor') {
      $sent=Send-WcapHotkey $wcap 2
    } else {
      $focus=Focus-Window ([IntPtr]$Handle)
      if ($focus.focused -or $env:QINGCHANG_ALLOW_TEST_WINDOW -eq '1') {
        $sent=Send-WcapHotkey $wcap 1
      }
    }
  } elseif ($Action -eq 'wcap-stop' -and $found) {
    $sent=Send-WcapHotkey $wcap 1
  } elseif ($Action -eq 'wcap-quit' -and $found) {
    [void][QingchangRecordingWin]::PostMessageW($wcap,0x0010,[IntPtr]::Zero,[IntPtr]::Zero)
    [void][QingchangRecordingWin]::PostMessageW($wcap,0x0002,[IntPtr]::Zero,[IntPtr]::Zero)
    Start-Sleep -Milliseconds 500
    $closed=-not [QingchangRecordingWin]::IsWindow($wcap)
  }
  [pscustomobject]@{
    found=$found
    handle=if($found){$wcap.ToInt64()}else{0}
    processId=$ProcessId
    mode=$Mode
    hotkey=if($Action -eq 'wcap-start' -and $Mode -eq 'monitor'){2}elseif($Action -eq 'wcap-start'){1}else{$null}
    focused=if($null -ne $focus){$focus.focused}else{$null}
    foreground=if($null -ne $focus){$focus.foreground}else{0}
    sent=$sent
    closed=$closed
  } | ConvertTo-Json -Compress
  exit 0
}

$rows=New-Object System.Collections.Generic.List[object]
$callback=[QingchangRecordingWin+EnumWindowsProc]{
 param([IntPtr]$handle,[IntPtr]$unused)
 try {
  if($Action -ne 'all-windows' -and -not [QingchangRecordingWin]::IsWindowVisible($handle)){return $true}
  $length=[QingchangRecordingWin]::GetWindowTextLengthW($handle)
  [uint32]$processId=0
  [void][QingchangRecordingWin]::GetWindowThreadProcessId($handle,[ref]$processId)
  $process=Get-Process -Id $processId -ErrorAction SilentlyContinue
  $processName=if($process){$process.ProcessName+'.exe'}else{''}
  $titlelessGame=$length -le 0 -and $processName -match '^deltaforceclient[^\\/]*shipping'
  if($Action -ne 'all-windows' -and $length -le 0 -and -not $titlelessGame){return $true}
  $cloaked=0
  try{[void][QingchangRecordingWin]::DwmGetWindowAttribute($handle,14,[ref]$cloaked,4)}catch{}
  if($cloaked -ne 0){return $true}
  $rect=New-Object QingchangRecordingWin+RECT
  if(-not [QingchangRecordingWin]::GetWindowRect($handle,[ref]$rect)){return $true}
  $width=$rect.Right-$rect.Left
  $height=$rect.Bottom-$rect.Top
  if($width -lt 2 -or $height -lt 2){return $true}
  $clientRect=$null
  $rawClient=New-Object QingchangRecordingWin+RECT
  if([QingchangRecordingWin]::GetClientRect($handle,[ref]$rawClient)){
   $origin=New-Object QingchangRecordingWin+POINT
   if([QingchangRecordingWin]::ClientToScreen($handle,[ref]$origin)){
    $clientWidth=$rawClient.Right-$rawClient.Left
    $clientHeight=$rawClient.Bottom-$rawClient.Top
    if($clientWidth -ge 2 -and $clientHeight -ge 2){
     $clientRect=[pscustomobject]@{x=$origin.X;y=$origin.Y;width=$clientWidth;height=$clientHeight}
    }
   }
  }
  $text=New-Object System.Text.StringBuilder ($length+1)
  [void][QingchangRecordingWin]::GetWindowTextW($handle,$text,$text.Capacity)
  $monitor=[QingchangRecordingWin]::MonitorFromWindow($handle,2)
  $monitorInfo=New-Object QingchangRecordingWin+MONITORINFO
  $monitorInfo.cbSize=[Runtime.InteropServices.Marshal]::SizeOf($monitorInfo)
  $monitorOk=[QingchangRecordingWin]::GetMonitorInfo($monitor,[ref]$monitorInfo)
  $fullscreen=$false
  if($monitorOk){
   $fullscreen=[math]::Abs($rect.Left-$monitorInfo.rcMonitor.Left) -le 2 -and [math]::Abs($rect.Top-$monitorInfo.rcMonitor.Top) -le 2 -and [math]::Abs($rect.Right-$monitorInfo.rcMonitor.Right) -le 2 -and [math]::Abs($rect.Bottom-$monitorInfo.rcMonitor.Bottom) -le 2
  }
  $path=''
  try{$path=[string]$process.Path}catch{}
  $rows.Add([pscustomobject]@{
   handle=$handle.ToInt64()
   title=$text.ToString()
   pid=[int]$processId
   processName=$processName
   path=$path
   rect=[pscustomobject]@{x=$rect.Left;y=$rect.Top;width=$width;height=$height}
   clientRect=$clientRect
   monitor=if($monitorOk){[pscustomobject]@{x=$monitorInfo.rcMonitor.Left;y=$monitorInfo.rcMonitor.Top;width=$monitorInfo.rcMonitor.Right-$monitorInfo.rcMonitor.Left;height=$monitorInfo.rcMonitor.Bottom-$monitorInfo.rcMonitor.Top}}else{$null}
   minimized=[bool][QingchangRecordingWin]::IsIconic($handle)
   fullscreen=$fullscreen
   style=[QingchangRecordingWin]::GetWindowLong($handle,-16)
   exStyle=[QingchangRecordingWin]::GetWindowLong($handle,-20)
  })
 } catch {}
 return $true
}
[void][QingchangRecordingWin]::EnumWindows($callback,[IntPtr]::Zero)
ConvertTo-Json -InputObject @($rows.ToArray()) -Depth 6 -Compress
