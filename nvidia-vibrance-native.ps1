param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('inspect', 'set')]
  [string]$Action
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$source = @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class QingchangNvidiaDvc
{
    private const uint NvApiInitializeId = 0x0150E828;
    private const uint NvApiEnumDisplayHandleId = 0x9ABDD40D;
    private const uint NvApiGetDisplayNameId = 0x22A78B05;
    private const uint NvApiGetOutputIdId = 0xD995937E;
    private const uint NvApiGetDvcInfoExId = 0x0E45002D;
    private const uint NvApiSetDvcLevelExId = 0x4A82C2B1;

    [StructLayout(LayoutKind.Sequential)]
    public struct DvcInfo
    {
        public uint Version;
        public int CurrentLevel;
        public int MinLevel;
        public int MaxLevel;
        public int DefaultLevel;
    }

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate IntPtr QueryInterface(uint id);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int Initialize();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int EnumDisplay(uint index, out IntPtr display);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int GetDisplayName(IntPtr display, StringBuilder name);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int GetOutputId(IntPtr display, out uint outputId);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int GetDvcInfo(IntPtr display, uint outputId, ref DvcInfo info);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int SetDvcLevel(IntPtr display, uint outputId, ref DvcInfo info);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadLibrary(string fileName);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetProcAddress(IntPtr module, string procedureName);
    [DllImport("kernel32.dll")]
    private static extern bool FreeLibrary(IntPtr module);

    private static IntPtr module;
    private static QueryInterface query;
    private static Initialize initialize;
    private static EnumDisplay enumDisplay;
    private static GetDisplayName getDisplayName;
    private static GetOutputId getOutputId;
    private static GetDvcInfo getDvcInfo;
    private static SetDvcLevel setDvcLevel;

    private static T Resolve<T>(uint id) where T : class
    {
        IntPtr address = query(id);
        if (address == IntPtr.Zero) throw new NotSupportedException("NVIDIA 驱动接口不可用");
        return Marshal.GetDelegateForFunctionPointer(address, typeof(T)) as T;
    }

    public static void Open()
    {
        if (module != IntPtr.Zero) return;
        module = LoadLibrary("nvapi64.dll");
        if (module == IntPtr.Zero) throw new NotSupportedException("NVIDIA 驱动库不可用");
        IntPtr address = GetProcAddress(module, "nvapi_QueryInterface");
        if (address == IntPtr.Zero) throw new NotSupportedException("NVIDIA 驱动接口不可用");
        query = Marshal.GetDelegateForFunctionPointer(address, typeof(QueryInterface)) as QueryInterface;
        initialize = Resolve<Initialize>(NvApiInitializeId);
        enumDisplay = Resolve<EnumDisplay>(NvApiEnumDisplayHandleId);
        getDisplayName = Resolve<GetDisplayName>(NvApiGetDisplayNameId);
        getOutputId = Resolve<GetOutputId>(NvApiGetOutputIdId);
        getDvcInfo = Resolve<GetDvcInfo>(NvApiGetDvcInfoExId);
        setDvcLevel = Resolve<SetDvcLevel>(NvApiSetDvcLevelExId);
        int status = initialize();
        if (status != 0) throw new InvalidOperationException("NVIDIA 驱动初始化失败：" + status);
    }

    public static void Close()
    {
        if (module != IntPtr.Zero)
        {
            FreeLibrary(module);
            module = IntPtr.Zero;
        }
    }

    public static Dictionary<string, object>[] Inspect()
    {
        var rows = new List<Dictionary<string, object>>();
        for (uint index = 0; index < 32; index++)
        {
            IntPtr display;
            int enumStatus = enumDisplay(index, out display);
            if (enumStatus != 0) break;
            if (display == IntPtr.Zero) continue;

            uint outputId = 0;
            if (getOutputId(display, out outputId) != 0) continue;
            var name = new StringBuilder(128);
            getDisplayName(display, name);
            if (name.Length == 0) name.Append("NVIDIA 显示输出 " + (rows.Count + 1));

            var info = new DvcInfo();
            info.Version = (uint)(Marshal.SizeOf(typeof(DvcInfo)) | (1 << 16));
            int infoStatus = getDvcInfo(display, outputId, ref info);
            if (infoStatus != 0 || info.MaxLevel <= info.MinLevel) continue;
            rows.Add(new Dictionary<string, object> {
                { "key", "output:" + outputId },
                { "index", index },
                { "outputId", outputId },
                { "name", name.ToString() },
                { "currentLevel", info.CurrentLevel },
                { "defaultLevel", info.DefaultLevel },
                { "minLevel", info.MinLevel },
                { "maxLevel", info.MaxLevel }
            });
        }
        return rows.ToArray();
    }

    private static object ReadValue(object raw, string key)
    {
        IDictionary dictionary = raw as IDictionary;
        if (dictionary != null)
        {
            foreach (DictionaryEntry entry in dictionary)
            {
                if (Convert.ToString(entry.Key) == key) return entry.Value;
            }
        }
        if (raw == null) return null;
        var property = raw.GetType().GetProperty(key);
        return property == null ? null : property.GetValue(raw, null);
    }

    public static Dictionary<string, object>[] Set(object[] requested)
    {
        if (requested == null || requested.Length == 0) {
            throw new InvalidOperationException("没有可应用的 NVIDIA 显示输出");
        }
        Dictionary<string, object>[] before = Inspect();
        var expected = new List<Dictionary<string, object>>();
        foreach (object raw in requested)
        {
            uint wantedOutput = Convert.ToUInt32(ReadValue(raw, "outputId") ?? 0);
            uint wantedIndex = Convert.ToUInt32(ReadValue(raw, "index") ?? 0);
            string wantedName = Convert.ToString(ReadValue(raw, "name") ?? "");
            int wantedLevel = Convert.ToInt32(ReadValue(raw, "level") ?? 0);
            Dictionary<string, object> target = null;
            foreach (Dictionary<string, object> item in before)
            {
                if (wantedOutput != 0 && Convert.ToUInt32(item["outputId"]) == wantedOutput) { target = item; break; }
                if (wantedOutput == 0 && Convert.ToString(item["name"]) == wantedName) { target = item; break; }
                if (wantedOutput == 0 && wantedName.Length == 0 && Convert.ToUInt32(item["index"]) == wantedIndex) { target = item; break; }
            }
            if (target == null) {
                throw new InvalidOperationException("目标 NVIDIA 显示输出已变化，请重新检测");
            }
            int minLevel = Convert.ToInt32(target["minLevel"]);
            int maxLevel = Convert.ToInt32(target["maxLevel"]);
            if (wantedLevel < minLevel || wantedLevel > maxLevel) {
                throw new InvalidOperationException("色彩强度超出当前显示器支持范围");
            }
            uint index = Convert.ToUInt32(target["index"]);
            IntPtr display;
            if (enumDisplay(index, out display) != 0 || display == IntPtr.Zero) {
                throw new InvalidOperationException("目标 NVIDIA 显示输出暂时不可用");
            }
            var info = new DvcInfo {
                Version = (uint)(Marshal.SizeOf(typeof(DvcInfo)) | (1 << 16)),
                CurrentLevel = wantedLevel,
                MinLevel = minLevel,
                MaxLevel = maxLevel,
                DefaultLevel = Convert.ToInt32(target["defaultLevel"])
            };
            int status = setDvcLevel(display, wantedOutput, ref info);
            if (status != 0) throw new InvalidOperationException("NVIDIA 未接受色彩修改：" + status);
            expected.Add(new Dictionary<string, object> {
                { "outputId", wantedOutput },
                { "index", index },
                { "name", wantedName },
                { "level", wantedLevel }
            });
        }
        Dictionary<string, object>[] after = Inspect();
        foreach (Dictionary<string, object> wanted in expected)
        {
            bool confirmed = false;
            foreach (Dictionary<string, object> item in after)
            {
                bool sameOutput = Convert.ToUInt32(wanted["outputId"]) != 0
                    ? Convert.ToUInt32(item["outputId"]) == Convert.ToUInt32(wanted["outputId"])
                    : Convert.ToUInt32(item["index"]) == Convert.ToUInt32(wanted["index"]);
                if (sameOutput && Convert.ToInt32(item["currentLevel"]) == Convert.ToInt32(wanted["level"])) {
                    confirmed = true;
                    break;
                }
            }
            if (!confirmed) throw new InvalidOperationException("NVIDIA 显示输出回读结果与设定不一致");
        }
        return after;
    }
}
'@

try {
  if (-not ('QingchangNvidiaDvc' -as [type])) {
    Add-Type -TypeDefinition $source -Language CSharp
  }
} catch {
  [ordered]@{
    ok = $false
    supported = $false
    reason = '当前电脑未检测到支持色彩增强的 NVIDIA 显示输出'
  } | ConvertTo-Json -Depth 5 -Compress
  exit 0
}

try {
  $payload = @{}
  if ($Action -eq 'set') {
    $raw = [Console]::In.ReadToEnd()
    if ($raw) { $payload = $raw | ConvertFrom-Json }
  }
  [QingchangNvidiaDvc]::Open()
  if ($Action -eq 'inspect') {
    $displays = @([QingchangNvidiaDvc]::Inspect())
    [ordered]@{
      ok = $true
      supported = ($displays.Count -gt 0)
      reason = if ($displays.Count -gt 0) { '' } else { '当前电脑未检测到支持色彩增强的 NVIDIA 显示输出' }
      displays = $displays
    } | ConvertTo-Json -Depth 8 -Compress
  } else {
    $requested = @()
    foreach ($item in @($payload.displays)) {
      if ($null -eq $item) { continue }
      $itemIndex = if ($null -eq $item.index) { 0 } else { $item.index }
      $itemOutputId = if ($null -eq $item.outputId) { 0 } else { $item.outputId }
      $itemName = if ($null -eq $item.name) { '' } else { $item.name }
      $itemLevel = if ($null -eq $item.level) { 0 } else { $item.level }
      $requested += @{
        key = [string]$item.key
        index = [uint32]$itemIndex
        outputId = [uint32]$itemOutputId
        name = [string]$itemName
        level = [int32]$itemLevel
      }
    }
    $displays = @([QingchangNvidiaDvc]::Set($requested))
    [ordered]@{
      ok = $true
      supported = $true
      displays = $displays
    } | ConvertTo-Json -Depth 8 -Compress
  }
} catch {
  [ordered]@{
    ok = $false
    supported = $false
    reason = [string]$_.Exception.Message
  } | ConvertTo-Json -Depth 5 -Compress
} finally {
  try { [QingchangNvidiaDvc]::Close() } catch {}
}
