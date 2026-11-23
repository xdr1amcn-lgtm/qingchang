param()
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[System.Text.Encoding]::UTF8
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

public static class QingchangShortcutHost {
 public delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
 const int WH_KEYBOARD_LL=13, WH_MOUSE_LL=14, HC_ACTION=0;
 const int WM_KEYDOWN=0x0100, WM_KEYUP=0x0101, WM_SYSKEYDOWN=0x0104, WM_SYSKEYUP=0x0105;
 const int WM_LBUTTONDOWN=0x0201, WM_LBUTTONUP=0x0202, WM_RBUTTONDOWN=0x0204, WM_RBUTTONUP=0x0205;
 const int WM_MBUTTONDOWN=0x0207, WM_MBUTTONUP=0x0208, WM_XBUTTONDOWN=0x020B, WM_XBUTTONUP=0x020C;
 [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
 [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; }
 [StructLayout(LayoutKind.Sequential)] struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }
 [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr dwExtraInfo; }
 [DllImport("user32.dll", SetLastError=true)] static extern IntPtr SetWindowsHookExW(int idHook, HookProc callback, IntPtr module, uint threadId);
 [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
 [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int nCode, IntPtr wParam, IntPtr lParam);
 [DllImport("user32.dll")] static extern int GetMessage(out MSG message, IntPtr window, uint min, uint max);
 [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG message);
 [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG message);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string module);
 [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr window, StringBuilder text, int count);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

 sealed class Binding {
  public string Key;
  public string Action;
  public string Scope;
 }

 static readonly object sync=new object();
 static readonly object outputSync=new object();
 static readonly HashSet<uint> keyboardDown=new HashSet<uint>();
 static readonly HashSet<int> mouseDown=new HashSet<int>();
 static Binding[] bindings=new Binding[0];
 static HookProc keyboardCallback=KeyboardProc;
 static HookProc mouseCallback=MouseProc;
 static IntPtr keyboardHook=IntPtr.Zero;
 static IntPtr mouseHook=IntPtr.Zero;
 static Thread hookThread=null;
 static readonly ManualResetEventSlim ready=new ManualResetEventSlim(false);
 static volatile bool captureMode=false;
 static volatile bool paused=false;
 static Exception startupError=null;

 public static void Start() {
  if(hookThread!=null)return;
  hookThread=new Thread(Run);
  hookThread.IsBackground=true;
  hookThread.Name="QingchangShortcutHook";
  hookThread.Start();
  if(!ready.Wait(6000))throw new InvalidOperationException("输入监听启动超时");
  if(startupError!=null)throw new InvalidOperationException(startupError.Message);
 }

 static void Run() {
  try {
   IntPtr module=GetModuleHandle(null);
   keyboardHook=SetWindowsHookExW(WH_KEYBOARD_LL,keyboardCallback,module,0);
   if(keyboardHook==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"无法安装键盘监听");
   mouseHook=SetWindowsHookExW(WH_MOUSE_LL,mouseCallback,module,0);
   if(mouseHook==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"无法安装鼠标监听");
   ready.Set();
   MSG message;
   int value;
   while((value=GetMessage(out message,IntPtr.Zero,0,0))>0){
    TranslateMessage(ref message);
    DispatchMessage(ref message);
   }
  } catch(Exception error) {
   startupError=error;
   ready.Set();
  } finally {
   if(keyboardHook!=IntPtr.Zero){UnhookWindowsHookEx(keyboardHook);keyboardHook=IntPtr.Zero;}
   if(mouseHook!=IntPtr.Zero){UnhookWindowsHookEx(mouseHook);mouseHook=IntPtr.Zero;}
  }
 }

 public static void Configure(string text) {
  var next=new List<Binding>();
  foreach(string line in String.IsNullOrWhiteSpace(text)?new string[0]:text.Replace("\r","").Split('\n')) {
   if(String.IsNullOrWhiteSpace(line))continue;
   string[] parts=line.Split('\t');
   if(parts.Length<3)continue;
   string key=KeyId(parts[1]);
   if(key.Length==0)continue;
   next.Add(new Binding{Action=parts[0],Key=key,Scope=parts[2]=="game"?"game":"global"});
  }
  lock(sync){bindings=next.ToArray();}
 }
 public static void SetCapture(bool enabled){captureMode=enabled;}
 public static void SetPaused(bool value){paused=value;}
 public static void Stop(){
  if(keyboardHook!=IntPtr.Zero)UnhookWindowsHookEx(keyboardHook);
  if(mouseHook!=IntPtr.Zero)UnhookWindowsHookEx(mouseHook);
  keyboardHook=IntPtr.Zero;
  mouseHook=IntPtr.Zero;
 }

 static IntPtr KeyboardProc(int nCode, IntPtr wParam, IntPtr lParam) {
  if(nCode>=HC_ACTION) {
   int message=wParam.ToInt32();
   uint key=Marshal.PtrToStructure<KBDLLHOOKSTRUCT>(lParam).vkCode;
   bool down=message==WM_KEYDOWN||message==WM_SYSKEYDOWN;
   bool up=message==WM_KEYUP||message==WM_SYSKEYUP;
   if(down) {
    bool first;
    lock(keyboardDown){first=keyboardDown.Add(key);}
    if(first)HandleKeyboardDown(key);
   } else if(up) {
    lock(keyboardDown){keyboardDown.Remove(key);}
   }
  }
  return CallNextHookEx(keyboardHook,nCode,wParam,lParam);
 }
 static IntPtr MouseProc(int nCode, IntPtr wParam, IntPtr lParam) {
  if(nCode>=HC_ACTION) {
   int message=wParam.ToInt32();
   MSLLHOOKSTRUCT data=Marshal.PtrToStructure<MSLLHOOKSTRUCT>(lParam);
   int button=0;
   bool down=message==WM_LBUTTONDOWN||message==WM_RBUTTONDOWN||message==WM_MBUTTONDOWN||message==WM_XBUTTONDOWN;
   bool up=message==WM_LBUTTONUP||message==WM_RBUTTONUP||message==WM_MBUTTONUP||message==WM_XBUTTONUP;
   if(message==WM_LBUTTONDOWN||message==WM_LBUTTONUP)button=1;
   else if(message==WM_RBUTTONDOWN||message==WM_RBUTTONUP)button=2;
   else if(message==WM_MBUTTONDOWN||message==WM_MBUTTONUP)button=3;
   else if(message==WM_XBUTTONDOWN||message==WM_XBUTTONUP)button=((data.mouseData>>16)&0xFFFF)==1?4:5;
   if(button>0) {
    if(down) {
     bool first;
     lock(mouseDown){first=mouseDown.Add(button);}
     if(first)HandleMouseDown(button);
    } else if(up) {
     lock(mouseDown){mouseDown.Remove(button);}
    }
   }
  }
  return CallNextHookEx(mouseHook,nCode,wParam,lParam);
 }
 static void HandleKeyboardDown(uint virtualKey) {
  if(IsModifier(virtualKey))return;
  string main=KeyToken(virtualKey);
  if(main.Length==0)return;
  string key=BuildCombo(main);
  if(captureMode) {
   if(main=="Escape")Emit("CANCEL");
   else Emit("CAPTURE\t"+key+"\t"+DateTimeOffset.Now.ToUnixTimeMilliseconds());
   return;
  }
  Dispatch(key);
 }
 static void HandleMouseDown(int button) {
  string main=button==1?"MouseLeft":button==2?"MouseRight":button==3?"MouseMiddle":button==4?"Mouse4":"Mouse5";
  string key=BuildCombo(main);
  if(captureMode)Emit("CAPTURE\t"+key+"\t"+DateTimeOffset.Now.ToUnixTimeMilliseconds());
  else Dispatch(key);
 }
 static void Dispatch(string key) {
  if(paused||captureMode)return;
  string id=KeyId(key);
  Binding[] snapshot;
  lock(sync){snapshot=bindings;}
  foreach(Binding binding in snapshot) {
   if(binding.Key!=id)continue;
   if(binding.Scope=="game"&&!IsGameForeground())continue;
   Emit("TRIGGER\t"+binding.Action+"\t"+key+"\t"+DateTimeOffset.Now.ToUnixTimeMilliseconds());
   return;
  }
 }
 static string BuildCombo(string main) {
  var parts=new List<string>();
  if(IsDown(0x11)||IsDown(0xA2)||IsDown(0xA3))parts.Add("Control");
  if(IsDown(0x12)||IsDown(0xA4)||IsDown(0xA5))parts.Add("Alt");
  if(IsDown(0x10)||IsDown(0xA0)||IsDown(0xA1))parts.Add("Shift");
  if(IsDown(0x5B)||IsDown(0x5C))parts.Add("Win");
  parts.Add(main);
  return String.Join("+",parts);
 }
 static bool IsDown(int key){return (GetAsyncKeyState(key)&0x8000)!=0;}
 static bool IsModifier(uint key){
  return key==0x10||key==0x11||key==0x12||key==0x5B||key==0x5C||
   key==0xA0||key==0xA1||key==0xA2||key==0xA3||key==0xA4||key==0xA5;
 }
 static string KeyId(string value){return String.IsNullOrWhiteSpace(value)?"":value.Trim().ToLowerInvariant();}
 static string KeyToken(uint key) {
  if(key>=0x70&&key<=0x87)return "F"+(key-0x6F);
  if(key>=0x41&&key<=0x5A)return ((char)key).ToString();
  if(key>=0x30&&key<=0x39)return ((char)key).ToString();
  if(key>=0x60&&key<=0x69)return "Numpad"+(key-0x60);
  switch(key) {
   case 0x08:return "Backspace";
   case 0x09:return "Tab";
   case 0x0D:return "Enter";
   case 0x1B:return "Escape";
   case 0x20:return "Space";
   case 0x21:return "PageUp";
   case 0x22:return "PageDown";
   case 0x23:return "End";
   case 0x24:return "Home";
   case 0x25:return "Left";
   case 0x26:return "Up";
   case 0x27:return "Right";
   case 0x28:return "Down";
   case 0x2D:return "Insert";
   case 0x2E:return "Delete";
   case 0x6A:return "*";
   case 0x6B:return "+";
   case 0x6D:return "-";
   case 0x6E:return ".";
   case 0x6F:return "/";
   case 0xBA:return "Semicolon";
   case 0xBB:return "Equal";
   case 0xBC:return "Comma";
   case 0xBD:return "Minus";
   case 0xBE:return "Period";
   case 0xBF:return "Slash";
   case 0xC0:return "Backquote";
   case 0xDB:return "BracketLeft";
   case 0xDC:return "Backslash";
   case 0xDD:return "BracketRight";
   case 0xDE:return "Quote";
   default:return "";
  }
 }
 static bool IsGameForeground() {
  try {
   IntPtr window=GetForegroundWindow();
   if(window==IntPtr.Zero)return false;
   var titleBuilder=new StringBuilder(1024);
   GetWindowTextW(window,titleBuilder,titleBuilder.Capacity);
   string title=titleBuilder.ToString();
   uint processId;
   GetWindowThreadProcessId(window,out processId);
   string process="";
   try {
    using(var item=Process.GetProcessById((int)processId))process=item.ProcessName+".exe";
   } catch {}
   string testPattern=Environment.GetEnvironmentVariable("QINGCHANG_SHORTCUT_GAME_PATTERN");
   if(!String.IsNullOrWhiteSpace(testPattern)) {
    try{return Regex.IsMatch(process+"\n"+title,testPattern,RegexOptions.IgnoreCase);}catch{}
   }
   if(Regex.IsMatch(process,@"^DeltaForceClient.*Shipping",RegexOptions.IgnoreCase))return true;
   if(Regex.IsMatch(title,@"三角洲|Delta\s*Force",RegexOptions.IgnoreCase)&&
      !Regex.IsMatch(title+process,@"启动器|登录器|launcher|assistant|error|crash",RegexOptions.IgnoreCase))return true;
   return false;
  } catch {return false;}
 }
 static void Emit(string line) {
  lock(outputSync) {
   Console.Out.WriteLine("EVENT\t"+line);
   Console.Out.Flush();
  }
 }
}
'@

try {
  [QingchangShortcutHost]::Start()
  [Console]::Out.WriteLine("EVENT`tREADY")
  [Console]::Out.Flush()
  while($null -ne ($line=[Console]::In.ReadLine())) {
    if($line -eq 'quit'){break}
    $parts=$line.Split([char]9,3)
    switch($parts[0]) {
      'configure' {
        if($parts.Count -gt 1){
          $text=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[1]))
          [QingchangShortcutHost]::Configure($text)
        }
      }
      'capture' { [QingchangShortcutHost]::SetCapture($true) }
      'cancel-capture' { [QingchangShortcutHost]::SetCapture($false) }
      'pause' { [QingchangShortcutHost]::SetPaused($parts.Count -gt 1 -and $parts[1] -eq 'on') }
    }
  }
} catch {
  $message=($_.Exception.Message -replace "`r|`n",' ')
  [Console]::Out.WriteLine("EVENT`tERROR`t$message")
  [Console]::Out.Flush()
  exit 1
} finally {
  try { [QingchangShortcutHost]::Stop() } catch {}
}
