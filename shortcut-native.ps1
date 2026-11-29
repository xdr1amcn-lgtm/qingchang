param([switch]$SmokeTest)
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[System.Text.Encoding]::UTF8
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

public static class QingchangShortcutHost {
 public delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);

 const int WH_KEYBOARD_LL=13, WH_MOUSE_LL=14, HC_ACTION=0;
 const int WM_KEYDOWN=0x0100, WM_KEYUP=0x0101, WM_SYSKEYDOWN=0x0104, WM_SYSKEYUP=0x0105;
 const int WM_MOUSEMOVE=0x0200;
 const int WM_LBUTTONDOWN=0x0201, WM_LBUTTONUP=0x0202, WM_RBUTTONDOWN=0x0204, WM_RBUTTONUP=0x0205;
 const int WM_MBUTTONDOWN=0x0207, WM_MBUTTONUP=0x0208, WM_XBUTTONDOWN=0x020B, WM_XBUTTONUP=0x020C;
 const int WM_QINGCHANG_STOP=0x8000, WM_QINGCHANG_REHOOK=0x8001;
 static readonly long STUCK_INPUT_TICKS=5L*Stopwatch.Frequency;
 const long SYSTEM_ACTIVE_MS=5000;
 const long NO_HOOK_INPUT_MS=15000;
 const long GAME_NO_INPUT_MS=30000;

 [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
 [StructLayout(LayoutKind.Sequential)] struct MSG {
  public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public POINT pt;
 }
 [StructLayout(LayoutKind.Sequential)] struct KBDLLHOOKSTRUCT {
  public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo;
 }
 [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT {
  public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr dwExtraInfo;
 }
 [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO {
  public uint cbSize; public uint dwTime;
 }

 [DllImport("user32.dll", SetLastError=true)] static extern IntPtr SetWindowsHookExW(int idHook, HookProc callback, IntPtr module, uint threadId);
 [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
 [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int nCode, IntPtr wParam, IntPtr lParam);
 [DllImport("user32.dll")] static extern int GetMessage(out MSG message, IntPtr window, uint min, uint max);
 [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG message);
 [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG message);
 [DllImport("user32.dll", SetLastError=true)] static extern bool PostThreadMessageW(uint threadId, uint message, IntPtr wParam, IntPtr lParam);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string module);
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr window, StringBuilder text, int count);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
 [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO info);

 sealed class Binding {
  public string Key;
  public string Action;
  public string Scope;
 }
 sealed class InputEvent {
  public string Main;
  public string[] Modifiers;
  public long At;
  public bool Capture;
  public bool Paused;
 }
 sealed class HealthEvent {
  public string State;
  public string Message;
  public long At;
 }

 static readonly object bindingSync=new object();
 static readonly object inputStateSync=new object();
 static readonly object outputSync=new object();
 static readonly Dictionary<uint,long> keyboardDown=new Dictionary<uint,long>();
 static readonly Dictionary<int,long> mouseDown=new Dictionary<int,long>();
 static readonly HashSet<uint> modifierChordUsed=new HashSet<uint>();
 static readonly BlockingCollection<InputEvent> inputQueue=new BlockingCollection<InputEvent>(1024);
 static readonly BlockingCollection<HealthEvent> healthQueue=new BlockingCollection<HealthEvent>(64);
 static Binding[] bindings=new Binding[0];
 static HookProc keyboardCallback=KeyboardProc;
 static HookProc mouseCallback=MouseProc;
 static IntPtr keyboardHook=IntPtr.Zero;
 static IntPtr mouseHook=IntPtr.Zero;
 static Thread hookThread=null;
 static Thread dispatchThread=null;
 static Thread monitorThread=null;
 static uint hookThreadId=0;
 static IntPtr lastForeground=IntPtr.Zero;
 static long lastHookInputTicks=Stopwatch.GetTimestamp();
 static long lastStuckSweepTicks=0;
 static long gameForegroundSinceTicks=0;
 static long gameNoInputTriggeredTicks=0;
 static bool gameNoInputWarning=false;
 static readonly ManualResetEventSlim ready=new ManualResetEventSlim(false);
 static volatile bool captureMode=false;
 static volatile bool paused=false;
 static volatile bool stopping=false;
 static Exception startupError=null;

 public static void Start() {
  if(hookThread!=null)return;
  stopping=false;
  hookThread=new Thread(Run);
  hookThread.IsBackground=true;
  hookThread.Name="QingchangShortcutHook";
  hookThread.Start();
  if(!ready.Wait(6000))throw new InvalidOperationException("输入监听启动超时");
  if(startupError!=null)throw new InvalidOperationException(startupError.Message);
 }

 static void Run() {
  try {
   hookThreadId=GetCurrentThreadId();
   InstallHooks();
   dispatchThread=new Thread(DispatchLoop);
   dispatchThread.IsBackground=true;
   dispatchThread.Name="QingchangShortcutDispatch";
   dispatchThread.Start();
   monitorThread=new Thread(MonitorLoop);
   monitorThread.IsBackground=true;
   monitorThread.Name="QingchangShortcutMonitor";
   monitorThread.Start();
   ready.Set();

   MSG message;
   int value;
   while((value=GetMessage(out message,IntPtr.Zero,0,0))>0){
    if(message.message==WM_QINGCHANG_STOP)break;
    if(message.message==WM_QINGCHANG_REHOOK){
     ReinstallHooks();
     continue;
    }
    TranslateMessage(ref message);
    DispatchMessage(ref message);
   }
  } catch(Exception error) {
   startupError=error;
   ready.Set();
  } finally {
   stopping=true;
   UninstallHooks();
   try{if(!inputQueue.IsAddingCompleted)inputQueue.CompleteAdding();}catch{}
   try{if(!healthQueue.IsAddingCompleted)healthQueue.CompleteAdding();}catch{}
   if(dispatchThread!=null&&Thread.CurrentThread!=dispatchThread)dispatchThread.Join(1500);
   if(monitorThread!=null&&Thread.CurrentThread!=monitorThread)monitorThread.Join(1500);
   hookThreadId=0;
  }
 }

 static void InstallHooks() {
  UninstallHooks();
  IntPtr module=GetModuleHandle(null);
  keyboardHook=SetWindowsHookExW(WH_KEYBOARD_LL,keyboardCallback,module,0);
  if(keyboardHook==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"无法安装键盘监听");
  mouseHook=SetWindowsHookExW(WH_MOUSE_LL,mouseCallback,module,0);
  if(mouseHook==IntPtr.Zero){
   UninstallHooks();
   throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"无法安装鼠标监听");
  }
 }

 static void UninstallHooks() {
  if(keyboardHook!=IntPtr.Zero){UnhookWindowsHookEx(keyboardHook);keyboardHook=IntPtr.Zero;}
  if(mouseHook!=IntPtr.Zero){UnhookWindowsHookEx(mouseHook);mouseHook=IntPtr.Zero;}
 }

 static void ReinstallHooks() {
  try {
   InstallHooks();
   QueueHealth("hook-reinstalled","快捷键监听已重新启用。");
  } catch(Exception error) {
   QueueHealth("hook-reinstall-failed",error.Message);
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
  lock(bindingSync){bindings=next.ToArray();}
  bool changed=ClearInputState();
  if(changed)QueueHealth("input-state-reset","快捷键配置变化后已清空按键状态。");
 }
 public static void SetCapture(bool enabled){captureMode=enabled;}
 public static void SetPaused(bool value){paused=value;if(value)ClearInputState();}
 public static void Stop(){
  if(stopping)return;
  stopping=true;
  if(hookThreadId!=0)PostThreadMessageW(hookThreadId,WM_QINGCHANG_STOP,IntPtr.Zero,IntPtr.Zero);
 }

 static IntPtr KeyboardProc(int nCode, IntPtr wParam, IntPtr lParam) {
  if(nCode>=HC_ACTION&&!stopping) {
   try {
    int message=wParam.ToInt32();
    uint key=Marshal.PtrToStructure<KBDLLHOOKSTRUCT>(lParam).vkCode;
    bool down=message==WM_KEYDOWN||message==WM_SYSKEYDOWN;
    bool up=message==WM_KEYUP||message==WM_SYSKEYUP;
    if(down||up)RecordKeyboard(key,down);
   } catch {}
  }
  return CallNextHookEx(keyboardHook,nCode,wParam,lParam);
 }

 static void RecordKeyboard(uint key,bool down) {
  long now=Stopwatch.GetTimestamp();
  bool first=false;
  bool modifier=IsModifier(key);
  uint modifierKey=NormalizeModifierVk(key);
  string main=modifier?ModifierToken(modifierKey):KeyToken(key);
  string[] modifiers=new string[0];
  bool capture=false;
  bool pauseSnapshot=false;
  long pressTicks=0;

  lock(inputStateSync) {
   bool cleared=SweepStuckLocked(now);
   lastHookInputTicks=now;
   if(modifier) {
    if(down) {
     if(!keyboardDown.ContainsKey(key))keyboardDown[key]=now;
    } else {
     long downAt;
     if(keyboardDown.TryGetValue(key,out downAt))pressTicks=now-downAt;
     keyboardDown.Remove(key);
     bool used=modifierChordUsed.Remove(modifierKey);
     capture=captureMode&&!used&&pressTicks>0&&pressTicks<Stopwatch.Frequency*8/10;
    }
   } else if(down&&main.Length>0) {
    first=!keyboardDown.ContainsKey(key);
    if(first)keyboardDown[key]=now;
    modifiers=ModifierSnapshotLocked();
    foreach(uint active in keyboardDown.Keys.Where(IsModifier))modifierChordUsed.Add(NormalizeModifierVk(active));
    capture=captureMode;
   } else if(!down) {
    keyboardDown.Remove(key);
   }
   pauseSnapshot=paused;
   if(cleared)QueueHealthLocked("stuck-keys-cleared","超过 5 秒没有松开的按键已自动释放。");
  }

  if(capture&&modifier&&main.Length>0) {
   inputQueue.TryAdd(new InputEvent{Main=main,Modifiers=new string[0],At=NowMs(),Capture=true,Paused=pauseSnapshot});
   return;
  }
  if(!first||modifier||main.Length==0)return;
  inputQueue.TryAdd(new InputEvent{Main=main,Modifiers=modifiers,At=NowMs(),Capture=capture,Paused=pauseSnapshot});
 }

 static IntPtr MouseProc(int nCode, IntPtr wParam, IntPtr lParam) {
  if(nCode>=HC_ACTION&&!stopping) {
   try {
    int message=wParam.ToInt32();
    MSLLHOOKSTRUCT data=Marshal.PtrToStructure<MSLLHOOKSTRUCT>(lParam);
    long now=Stopwatch.GetTimestamp();
    lock(inputStateSync){lastHookInputTicks=now;}
    if(message==WM_MOUSEMOVE)return CallNextHookEx(mouseHook,nCode,wParam,lParam);
    int button=0;
    bool down=message==WM_LBUTTONDOWN||message==WM_RBUTTONDOWN||message==WM_MBUTTONDOWN||message==WM_XBUTTONDOWN;
    bool up=message==WM_LBUTTONUP||message==WM_RBUTTONUP||message==WM_MBUTTONUP||message==WM_XBUTTONUP;
    if(message==WM_LBUTTONDOWN||message==WM_LBUTTONUP)button=1;
    else if(message==WM_RBUTTONDOWN||message==WM_RBUTTONUP)button=2;
    else if(message==WM_MBUTTONDOWN||message==WM_MBUTTONUP)button=3;
    else if(message==WM_XBUTTONDOWN||message==WM_XBUTTONUP)button=((data.mouseData>>16)&0xFFFF)==1?4:5;
    if(button>0)RecordMouse(button,down);
   } catch {}
  }
  return CallNextHookEx(mouseHook,nCode,wParam,lParam);
 }

 static void RecordMouse(int button,bool down) {
  long now=Stopwatch.GetTimestamp();
  bool first=false;
  string[] modifiers=new string[0];
  bool capture=false;
  bool pauseSnapshot=false;
  lock(inputStateSync) {
   bool cleared=SweepStuckLocked(now);
   lastHookInputTicks=now;
   if(down) {
    first=!mouseDown.ContainsKey(button);
    if(first)mouseDown[button]=now;
    modifiers=ModifierSnapshotLocked();
    capture=captureMode;
   } else {
    mouseDown.Remove(button);
   }
   pauseSnapshot=paused;
   if(cleared)QueueHealthLocked("stuck-keys-cleared","超过 5 秒没有松开的按键已自动释放。");
  }
  if(!first)return;
  string main=button==1?"MouseLeft":button==2?"MouseRight":button==3?"MouseMiddle":button==4?"Mouse4":"Mouse5";
  inputQueue.TryAdd(new InputEvent{Main=main,Modifiers=modifiers,At=NowMs(),Capture=capture,Paused=pauseSnapshot});
 }

 static bool SweepStuckLocked(long now) {
  bool changed=false;
  var staleKeys=keyboardDown.Where(item=>now-item.Value>STUCK_INPUT_TICKS).Select(item=>item.Key).ToArray();
  foreach(uint key in staleKeys){keyboardDown.Remove(key);changed=true;}
  var staleMouse=mouseDown.Where(item=>now-item.Value>STUCK_INPUT_TICKS).Select(item=>item.Key).ToArray();
  foreach(int button in staleMouse){mouseDown.Remove(button);changed=true;}
  if(changed)modifierChordUsed.Clear();
  lastStuckSweepTicks=now;
  return changed;
 }

 static bool SweepStuckInputs() {
  lock(inputStateSync) {
   long now=Stopwatch.GetTimestamp();
   if(now-lastStuckSweepTicks<Stopwatch.Frequency/2)return false;
   bool changed=SweepStuckLocked(now);
   if(changed)QueueHealthLocked("stuck-keys-cleared","超过 5 秒没有松开的按键已自动释放。");
   return changed;
  }
 }

 static bool ClearInputState() {
  lock(inputStateSync) {
   bool changed=keyboardDown.Count>0||mouseDown.Count>0||modifierChordUsed.Count>0;
   keyboardDown.Clear();
   mouseDown.Clear();
   modifierChordUsed.Clear();
   return changed;
  }
 }

 static void DispatchLoop() {
  try {
   foreach(InputEvent next in inputQueue.GetConsumingEnumerable()) {
    IntPtr foreground=GetForegroundWindow();
    if(foreground!=lastForeground) {
     bool hadForeground=lastForeground!=IntPtr.Zero;
     lastForeground=foreground;
     if(hadForeground&&ClearInputState())QueueHealth("input-state-reset","前台窗口切换后已清空按键状态。");
    }
    if(next.Capture)DispatchCapture(next);
    else if(!next.Paused)Dispatch(next);
   }
  } catch {}
 }

 static void DispatchCapture(InputEvent next) {
  if(next.Main=="Escape") {
   Emit("CANCEL");
   return;
  }
  Emit("CAPTURE\t"+BuildCombo(next.Main,next.Modifiers)+"\t"+next.At);
 }

 static void Dispatch(InputEvent next) {
  if(paused||captureMode)return;
  string key=BuildCombo(next.Main,next.Modifiers);
  string id=KeyId(key);
  Binding[] snapshot;
  lock(bindingSync){snapshot=bindings;}
  foreach(Binding binding in snapshot) {
   if(binding.Key!=id)continue;
   if(binding.Scope=="game"&&!IsGameForeground())continue;
   Emit("TRIGGER\t"+binding.Action+"\t"+key+"\t"+next.At);
   return;
  }
 }

 static string BuildCombo(string main,string[] modifiers) {
  var parts=new List<string>();
  foreach(string modifier in new[]{"Control","Alt","Shift","Win"}){
   if(modifiers!=null&&modifiers.Contains(modifier))parts.Add(modifier);
  }
  if(!parts.Contains(main))parts.Add(main);
  return String.Join("+",parts);
 }

 static string[] ModifierSnapshotLocked() {
  var modifiers=new List<string>();
  foreach(uint key in keyboardDown.Keys.Where(IsModifier)) {
   string token=ModifierToken(NormalizeModifierVk(key));
   if(token.Length>0&&!modifiers.Contains(token))modifiers.Add(token);
  }
  return modifiers.ToArray();
 }

 static void MonitorLoop() {
  try {
   while(!stopping) {
    SweepStuckInputs();
    HealthEvent queued;
    while(healthQueue.TryTake(out queued,0))EmitHealth(queued);

    IntPtr foreground=GetForegroundWindow();
    if(foreground!=lastForeground) {
     bool hadForeground=lastForeground!=IntPtr.Zero;
     lastForeground=foreground;
     if(hadForeground&&ClearInputState())QueueHealth("input-state-reset","前台窗口切换后已清空按键状态。");
    }

    long now=Stopwatch.GetTimestamp();
    long systemIdle=GetSystemIdleMs();
    bool gameForeground=IsGameForeground(foreground);
    long gameActiveMs=gameForegroundSinceTicks==0?0:TicksToMs(now-gameForegroundSinceTicks);
    long hookInputTicks;
    lock(inputStateSync){hookInputTicks=lastHookInputTicks;}
    long hookInputIdleMs=TicksToMs(now-hookInputTicks);

    if(!gameForeground) {
     gameForegroundSinceTicks=0;
     gameNoInputTriggeredTicks=0;
     gameNoInputWarning=false;
    } else {
     if(gameForegroundSinceTicks==0)gameForegroundSinceTicks=now;
     gameActiveMs=TicksToMs(now-gameForegroundSinceTicks);
     bool systemReceivingInput=systemIdle<SYSTEM_ACTIVE_MS;
      bool hookReceivingNothing=hookInputIdleMs>=NO_HOOK_INPUT_MS;
      bool hasFreshHookInput=hookInputTicks>gameNoInputTriggeredTicks&&hookInputIdleMs<3000;
     if(!gameNoInputWarning&&gameActiveMs>=GAME_NO_INPUT_MS&&systemReceivingInput&&hookReceivingNothing) {
      gameNoInputWarning=true;
       gameNoInputTriggeredTicks=now;
      QueueHealth("game-no-input","游戏在前台时系统一直收到输入，但轻场一次都没有收到。");
      } else if(gameNoInputWarning&&hasFreshHookInput) {
      gameNoInputWarning=false;
      QueueHealth("game-input-ok","快捷键监听已经重新收到游戏中的输入。");
     }
    }

    while(healthQueue.TryTake(out queued,0))EmitHealth(queued);
    Thread.Sleep(2000);
   }
  } catch {}
 }

 static long GetSystemIdleMs() {
  var info=new LASTINPUTINFO{cbSize=(uint)Marshal.SizeOf(typeof(LASTINPUTINFO))};
  if(!GetLastInputInfo(ref info))return 0;
  return unchecked((uint)Environment.TickCount-info.dwTime);
 }

 static long TicksToMs(long ticks){return ticks<=0?long.MaxValue:(ticks*1000L)/Stopwatch.Frequency;}
 static long NowMs(){return DateTimeOffset.Now.ToUnixTimeMilliseconds();}
 static string KeyId(string value){return String.IsNullOrWhiteSpace(value)?"":value.Trim().ToLowerInvariant();}
 static bool IsModifier(uint key){
  return key==0x10||key==0x11||key==0x12||key==0x5B||key==0x5C||
   key==0xA0||key==0xA1||key==0xA2||key==0xA3||key==0xA4||key==0xA5;
 }
 static uint NormalizeModifierVk(uint key) {
  if(key==0xA0||key==0xA1)return 0x10;
  if(key==0xA2||key==0xA3)return 0x11;
  if(key==0xA4||key==0xA5)return 0x12;
  if(key==0x5C)return 0x5B;
  return key;
 }
 static string ModifierToken(uint key) {
  switch(key) {
   case 0x10:return "Shift";
   case 0x11:return "Control";
   case 0x12:return "Alt";
   case 0x5B:return "Win";
   default:return "";
  }
 }
 static string KeyToken(uint key) {
  if(key>=0x70&&key<=0x87)return "F"+(key-0x6F);
  if(key>=0x41&&key<=0x5A)return ((char)key).ToString();
  if(key>=0x30&&key<=0x39)return ((char)key).ToString();
  if(key>=0x60&&key<=0x69)return "Numpad"+(key-0x60);
  switch(key) {
   case 0x08:return "Backspace";
   case 0x09:return "Tab";
   case 0x0D:return "Enter";
   case 0x14:return "CapsLock";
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
 static bool IsGameForeground(){return IsGameForeground(GetForegroundWindow());}
 static bool IsGameForeground(IntPtr window) {
  try {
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

 static void QueueHealth(string state,string message){QueueHealth(new HealthEvent{State=state,Message=message,At=NowMs()});}
 static void QueueHealth(HealthEvent next){try{healthQueue.TryAdd(next);}catch{}}
 static void QueueHealthLocked(string state,string message){try{healthQueue.TryAdd(new HealthEvent{State=state,Message=message,At=NowMs()});}catch{}}
 static void EmitHealth(HealthEvent next){Emit("HEALTH\t"+next.State+"\t"+(next.Message??"").Replace("\r"," ").Replace("\n"," ")+"\t"+next.At);}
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
  if($SmokeTest){
    [QingchangShortcutHost]::Stop()
    exit 0
  }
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
