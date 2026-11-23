const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const PROBE_SCRIPT = String.raw`
param([int]$AppPid)
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class QcProbe {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
 [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
 [DllImport("advapi32.dll", SetLastError=true)] public static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
 [DllImport("advapi32.dll", SetLastError=true)] public static extern bool GetTokenInformation(IntPtr token, int infoClass, IntPtr info, uint length, out uint returnLength);
 [DllImport("advapi32.dll", SetLastError=true)] public static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
 [DllImport("advapi32.dll", SetLastError=true)] public static extern IntPtr GetSidSubAuthority(IntPtr sid, uint index);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
 public static int Integrity(IntPtr processHandle) {
   try {
     IntPtr token;
     if (!OpenProcessToken(processHandle, 0x0008, out token)) return -1;
     try {
       uint len = 0;
       GetTokenInformation(token, 25, IntPtr.Zero, 0, out len);
       if (len == 0) return -1;
       IntPtr buffer = Marshal.AllocHGlobal((int)len);
       try {
         if (!GetTokenInformation(token, 25, buffer, len, out len)) return -1;
         IntPtr sid = Marshal.ReadIntPtr(buffer);
         if (sid == IntPtr.Zero) return -1;
         IntPtr countPtr = GetSidSubAuthorityCount(sid);
         if (countPtr == IntPtr.Zero) return -1;
         byte count = Marshal.ReadByte(countPtr);
         if (count == 0) return -1;
         IntPtr sub = GetSidSubAuthority(sid, (uint)(count - 1));
         return sub == IntPtr.Zero ? -1 : Marshal.ReadInt32(sub);
       } finally { Marshal.FreeHGlobal(buffer); }
     } finally { CloseHandle(token); }
   } catch {
     return -1;
   }
 }
}
"@
$h = [QcProbe]::GetForegroundWindow()
$fgPid = 0
[QcProbe]::GetWindowThreadProcessId($h, [ref]$fgPid) | Out-Null
$sb = New-Object System.Text.StringBuilder 512
[QcProbe]::GetWindowText($h, $sb, $sb.Capacity) | Out-Null
$fg = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
$appHandle = [QcProbe]::OpenProcess(0x1000, $false, [uint32]$AppPid)
$fgHandle = [QcProbe]::OpenProcess(0x1000, $false, [uint32]$fgPid)
$appLevel = if ($appHandle -ne [IntPtr]::Zero) { [QcProbe]::Integrity($appHandle) } else { -1 }
$fgLevel = if ($fgHandle -ne [IntPtr]::Zero) { [QcProbe]::Integrity($fgHandle) } else { -1 }
if ($appHandle -ne [IntPtr]::Zero) { [QcProbe]::CloseHandle($appHandle) | Out-Null }
if ($fgHandle -ne [IntPtr]::Zero) { [QcProbe]::CloseHandle($fgHandle) | Out-Null }
[pscustomobject]@{
  foregroundPid = $fgPid
  foregroundProcess = if ($fg) { $fg.ProcessName } else { '' }
  foregroundTitle = $sb.ToString()
  appIntegrity = $appLevel
  foregroundIntegrity = $fgLevel
  appElevated = if ($appLevel -ge 0) { $appLevel -ge 0x3000 } else { $null }
  foregroundElevated = if ($fgLevel -ge 0) { $fgLevel -ge 0x3000 } else { $null }
} | ConvertTo-Json -Compress
`;

function createQuickTrace(getUserDataPath) {
  let initializedPath = '';
  let scriptPath = '';
  function tracePath() {
    const dir = getUserDataPath();
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, 'quick-event-chain.jsonl');
  }
  function append(record = {}) {
    try {
      const file = tracePath();
      fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`, 'utf8');
      return true;
    } catch (error) {
      console.error('快速记账事件记录失败：', error.message);
      return false;
    }
  }
  function ensureScript() {
    const dir = getUserDataPath();
    fs.mkdirSync(dir, { recursive: true });
    const next = path.join(dir, 'quick-foreground-probe.ps1');
    if (initializedPath !== next || !fs.existsSync(next)) {
      fs.writeFileSync(next, PROBE_SCRIPT, 'utf8');
      initializedPath = next;
    }
    scriptPath = next;
    return scriptPath;
  }
  function probeForeground(requestId) {
    if (process.platform !== 'win32' || !requestId) return;
    let file;
    try { file = ensureScript(); } catch (error) {
      append({ event: 'foreground-probe-error', requestId, error: error.message });
      return;
    }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, String(process.pid)], { windowsHide: true, timeout: 6000 }, (error, stdout, stderr) => {
      if (error) {
        append({ event: 'foreground-probe-error', requestId, error: error.message, stderr: String(stderr || '').slice(0, 400) });
        return;
      }
      try {
        const value = JSON.parse(String(stdout || '').trim());
        append({ event: 'foreground-probe', requestId, ...value });
      } catch (parseError) {
        append({ event: 'foreground-probe-error', requestId, error: `无法解析前台探测结果：${parseError.message}` });
      }
    });
  }
  return { append, probeForeground, tracePath };
}

module.exports = { createQuickTrace };
