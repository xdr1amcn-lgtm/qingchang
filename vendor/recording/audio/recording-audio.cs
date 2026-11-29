using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace QingchangRecordingAudio
{
    internal enum EDataFlow
    {
        Render = 0,
        Capture = 1,
        All = 2
    }

    internal enum ERole
    {
        Console = 0,
        Multimedia = 1,
        Communications = 2
    }

    [Flags]
    internal enum AudioClientStreamFlags : uint
    {
        None = 0,
        Loopback = 0x00020000
    }

    [Flags]
    internal enum AudioClientBufferFlags : uint
    {
        None = 0,
        DataDiscontinuity = 0x1,
        Silent = 0x2,
        TimestampError = 0x4
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    internal struct WaveFormatEx
    {
        public ushort FormatTag;
        public ushort Channels;
        public uint SamplesPerSecond;
        public uint AverageBytesPerSecond;
        public ushort BlockAlign;
        public ushort BitsPerSample;
        public ushort ExtraSize;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    internal struct WaveFormatExtensible
    {
        public WaveFormatEx Format;
        public ushort ValidBitsPerSample;
        public uint ChannelMask;
        public Guid SubFormat;
    }

    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MmDeviceEnumeratorComObject
    {
    }

    [ComImport]
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig]
        int EnumAudioEndpoints(EDataFlow dataFlow, uint stateMask, out IMMDeviceCollection devices);
        [PreserveSig]
        int GetDefaultAudioEndpoint(EDataFlow dataFlow, ERole role, out IMMDevice endpoint);
        [PreserveSig]
        int GetDevice(string id, out IMMDevice device);
        [PreserveSig]
        int RegisterEndpointNotificationCallback(IntPtr client);
        [PreserveSig]
        int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [ComImport]
    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceCollection
    {
        [PreserveSig]
        int GetCount(out uint count);
        [PreserveSig]
        int Item(uint index, out IMMDevice device);
    }

    [ComImport]
    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, uint clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
        [PreserveSig]
        int OpenPropertyStore(uint access, out IntPtr properties);
        [PreserveSig]
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig]
        int GetState(out uint state);
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct PropertyKey
    {
        public Guid formatId;
        public uint propertyId;
    }

    [ComImport]
    [Guid("7991EEC9-7E89-4D85-8390-6C703CEC60C0")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMNotificationClient
    {
        void OnDeviceStateChanged([MarshalAs(UnmanagedType.LPWStr)] string deviceId, uint newState);
        void OnDeviceAdded([MarshalAs(UnmanagedType.LPWStr)] string deviceId);
        void OnDeviceRemoved([MarshalAs(UnmanagedType.LPWStr)] string deviceId);
        void OnDefaultDeviceChanged(EDataFlow flow, ERole role, [MarshalAs(UnmanagedType.LPWStr)] string defaultDeviceId);
        void OnPropertyValueChanged([MarshalAs(UnmanagedType.LPWStr)] string deviceId, PropertyKey key);
    }

    [ComImport]
    [Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioClient
    {
        [PreserveSig]
        int Initialize(uint shareMode, AudioClientStreamFlags streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
        [PreserveSig]
        int GetBufferSize(out uint frames);
        [PreserveSig]
        int GetStreamLatency(out long latency);
        [PreserveSig]
        int GetCurrentPadding(out uint frames);
        [PreserveSig]
        int IsFormatSupported(uint shareMode, IntPtr format, out IntPtr closestMatch);
        [PreserveSig]
        int GetMixFormat(out IntPtr format);
        [PreserveSig]
        int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig]
        int Start();
        [PreserveSig]
        int Stop();
        [PreserveSig]
        int Reset();
        [PreserveSig]
        int SetEventHandle(IntPtr handle);
        [PreserveSig]
        int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport]
    [Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioCaptureClient
    {
        [PreserveSig]
        int GetBuffer(out IntPtr data, out uint frames, out AudioClientBufferFlags flags, out long devicePosition, out long qpcPosition);
        [PreserveSig]
        int ReleaseBuffer(uint frames);
        [PreserveSig]
        int GetNextPacketSize(out uint frames);
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct JobObjectBasicLimitInformation
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct IoCounters
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct JobObjectExtendedLimitInformation
    {
        public JobObjectBasicLimitInformation BasicLimitInformation;
        public IoCounters IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    internal sealed class ChildProcessJob : IDisposable
    {
        private const uint KillOnJobClose = 0x00002000;
        private const int ExtendedLimitInformation = 9;
        private IntPtr handle;

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateJobObject(IntPtr securityAttributes, string name);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr handle);

        public ChildProcessJob()
        {
            handle = CreateJobObject(IntPtr.Zero, null);
            if (handle == IntPtr.Zero)
                return;
            JobObjectExtendedLimitInformation limits = new JobObjectExtendedLimitInformation();
            limits.BasicLimitInformation.LimitFlags = KillOnJobClose;
            int size = Marshal.SizeOf(typeof(JobObjectExtendedLimitInformation));
            IntPtr pointer = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(limits, pointer, false);
                if (!SetInformationJobObject(handle, ExtendedLimitInformation, pointer, (uint)size))
                {
                    CloseHandle(handle);
                    handle = IntPtr.Zero;
                }
            }
            finally
            {
                Marshal.FreeHGlobal(pointer);
            }
        }

        public void Assign(Process process)
        {
            if (handle == IntPtr.Zero || process == null || process.HasExited)
                return;
            AssignProcessToJobObject(handle, process.Handle);
        }

        public void Dispose()
        {
            if (handle != IntPtr.Zero)
            {
                CloseHandle(handle);
                handle = IntPtr.Zero;
            }
        }
    }

    internal sealed class AacWriter : IDisposable
    {
        private readonly Process process;
        private readonly BinaryWriter writer;
        private readonly StringBuilder stderr = new StringBuilder();
        private readonly string outputPath;
        private readonly ushort channels;
        private const uint SampleRate = 48000;
        private readonly object gate = new object();
        private long writtenFrames;
        private bool completed;

        public AacWriter(string ffmpegPath, string path, ushort outputChannels, ChildProcessJob childJob)
        {
            if (string.IsNullOrWhiteSpace(ffmpegPath) || !File.Exists(ffmpegPath))
                throw new FileNotFoundException("没有找到随轻场提供的音频编码组件");
            outputPath = System.IO.Path.GetFullPath(path);
            channels = outputChannels;
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(outputPath));
            if (File.Exists(outputPath))
                File.Delete(outputPath);
            ProcessStartInfo info = new ProcessStartInfo
            {
                FileName = ffmpegPath,
                Arguments = "-hide_banner -loglevel error -y -f s16le -ac 2 -ar 48000 -i pipe:0 -c:a aac -profile:a aac_low -b:a 192k -ar 48000 -ac 2 -f adts " + QuoteArgument(outputPath),
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            process = Process.Start(info);
            if (process == null)
                throw new InvalidOperationException("音频编码组件没有启动");
            if (childJob != null)
                childJob.Assign(process);
            process.ErrorDataReceived += (sender, args) =>
            {
                if (!string.IsNullOrWhiteSpace(args.Data))
                    lock (gate) stderr.AppendLine(args.Data);
            };
            process.BeginErrorReadLine();
            process.BeginOutputReadLine();
            writer = new BinaryWriter(process.StandardInput.BaseStream, new UTF8Encoding(false));
        }

        public string Path
        {
            get { return outputPath; }
        }

        public long WrittenFrames
        {
            get { lock (gate) return writtenFrames; }
        }

        public void WriteSamples(float[] samples, int sourceChannels, uint sourceRate, int sourceFrames)
        {
            if (sourceFrames <= 0)
                return;
            int outputFrames = sourceRate == SampleRate
                ? sourceFrames
                : Math.Max(1, (int)Math.Round(sourceFrames * (double)SampleRate / sourceRate));
            short[] output = new short[outputFrames * channels];
            for (int frame = 0; frame < outputFrames; frame++)
            {
                int sourceFrame = Math.Min(sourceFrames - 1, (int)((long)frame * sourceRate / SampleRate));
                float left = Sample(samples, sourceChannels, sourceFrame, 0);
                float right = sourceChannels > 1 ? Sample(samples, sourceChannels, sourceFrame, 1) : left;
                output[frame * channels] = ToPcm16(left);
                output[frame * channels + 1] = ToPcm16(right);
            }
            Write(output, outputFrames);
        }

        public void WriteSilence(int frames)
        {
            if (frames <= 0)
                return;
            Write(new short[frames * channels], frames);
        }

        public void WriteSourceSilence(int frames, uint sourceRate)
        {
            if (frames <= 0)
                return;
            int outputFrames = sourceRate == SampleRate
                ? frames
                : Math.Max(1, (int)Math.Round(frames * (double)SampleRate / sourceRate));
            WriteSilence(outputFrames);
        }

        private void Write(short[] samples, int frames)
        {
            lock (gate)
            {
                if (completed || process.HasExited)
                    throw new IOException("音频编码组件意外停止");
                byte[] bytes = new byte[samples.Length * 2];
                Buffer.BlockCopy(samples, 0, bytes, 0, bytes.Length);
                writer.Write(bytes);
                writer.Flush();
                writtenFrames += frames;
            }
        }

        private static float Sample(float[] samples, int sourceChannels, int frame, int channel)
        {
            int index = frame * sourceChannels + channel;
            return index >= 0 && index < samples.Length ? samples[index] : 0f;
        }

        private static short ToPcm16(float value)
        {
            if (value > 1f)
                value = 1f;
            else if (value < -1f)
                value = -1f;
            return (short)Math.Round(value * 32767f);
        }

        public void Complete()
        {
            lock (gate)
            {
                if (completed)
                    return;
                completed = true;
                try
                {
                    writer.Flush();
                    process.StandardInput.Close();
                }
                catch
                {
                }
            }
            if (!process.WaitForExit(60000))
            {
                try { process.Kill(); }
                catch { }
                throw new IOException("音频编码组件没有及时完成");
            }
            if (process.ExitCode != 0)
            {
                string detail;
                lock (gate) detail = stderr.ToString().Trim();
                throw new IOException("音频编码失败" + (detail.Length > 0 ? "：" + detail : ""));
            }
            if (!File.Exists(outputPath) || new FileInfo(outputPath).Length < 7)
            {
                throw new IOException("音频编码没有生成有效文件");
            }
        }

        public void Dispose()
        {
            try
            {
                if (!completed)
                {
                    try { process.Kill(); }
                    catch { }
                }
            }
            catch
            {
            }
            try { writer.Dispose(); }
            catch { }
            try { process.Dispose(); }
            catch { }
        }

        private static string QuoteArgument(string value)
        {
            return "\"" + (value ?? string.Empty).Replace("\"", "\\\"") + "\"";
        }
    }

    internal sealed class CaptureSource : IDisposable
    {
        private static readonly Guid IidAudioClient = new Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2");
        private static readonly Guid IidAudioCaptureClient = new Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317");
        private static readonly Guid IeeeFloatSubFormat = new Guid("00000003-0000-0010-8000-00AA00389B71");

        private sealed class CaptureBinding : IDisposable
        {
            public IMMDevice Device;
            public IAudioClient Client;
            public IAudioCaptureClient Capture;
            public uint Channels;
            public uint SampleRate;
            public ushort BitsPerSample;
            public bool IsFloat;
            public long StreamLatency100ns;

            public void Dispose()
            {
                if (Capture != null)
                    Marshal.ReleaseComObject(Capture);
                if (Client != null)
                    Marshal.ReleaseComObject(Client);
                if (Device != null)
                    Marshal.ReleaseComObject(Device);
            }
        }

        private readonly string name;
        private readonly EDataFlow flow;
        private readonly AudioClientStreamFlags flags;
        private readonly string outputPath;
        private readonly string preferredDeviceId;
        private readonly string ffmpegPath;
        private readonly ChildProcessJob childJob;
        private readonly Action<string> eventSink;
        private readonly MmDeviceEnumeratorComObject enumerator;
        private readonly IMMDeviceEnumerator deviceEnumerator;
        private readonly AacWriter writer;
        private readonly Thread thread;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly ManualResetEvent firstDataEvent = new ManualResetEvent(false);
        private readonly Stopwatch clock = new Stopwatch();
        private readonly object reconnectGate = new object();
        private CaptureBinding binding;
        private string pendingDeviceId;
        private volatile bool reconnectRequested;
        private volatile bool running;
        private volatile bool failureReported;
        private Exception failure;
        private long firstDataAt;

        public CaptureSource(
            string sourceName,
            EDataFlow sourceFlow,
            AudioClientStreamFlags sourceFlags,
            string path,
            string ffmpeg,
            ChildProcessJob processJob,
            Action<string> onEvent,
            string deviceId = null,
            IMMDevice existingEndpoint = null)
        {
            name = sourceName;
            flow = sourceFlow;
            flags = sourceFlags;
            outputPath = path;
            preferredDeviceId = deviceId;
            ffmpegPath = ffmpeg;
            childJob = processJob;
            eventSink = onEvent;
            enumerator = new MmDeviceEnumeratorComObject();
            deviceEnumerator = (IMMDeviceEnumerator)enumerator;
            binding = OpenBinding(preferredDeviceId, existingEndpoint);
            writer = new AacWriter(ffmpegPath, outputPath, 2, childJob);
            thread = new Thread(Run);
            thread.IsBackground = true;
            thread.Name = "Qingchang " + sourceName;
        }

        public string Name
        {
            get { return name; }
        }

        public EDataFlow Flow
        {
            get { return flow; }
        }

        public string Path
        {
            get { return writer.Path; }
        }

        public long FirstDataAt
        {
            get { return Interlocked.Read(ref firstDataAt); }
        }

        public long StreamLatency100ns
        {
            get
            {
                CaptureBinding current = binding;
                return current != null ? current.StreamLatency100ns : 0;
            }
        }

        private CaptureBinding OpenBinding(string deviceId, IMMDevice existingEndpoint)
        {
            CaptureBinding result = new CaptureBinding();
            string stage = "选择设备";
            try
            {
                IMMDevice endpoint;
                if (existingEndpoint != null)
                    endpoint = existingEndpoint;
                else if (string.IsNullOrWhiteSpace(deviceId))
                    Marshal.ThrowExceptionForHR(deviceEnumerator.GetDefaultAudioEndpoint(flow, ERole.Multimedia, out endpoint));
                else
                    Marshal.ThrowExceptionForHR(deviceEnumerator.GetDevice(deviceId, out endpoint));
                result.Device = endpoint;

                stage = "启用音频接口";
                object instance;
                Guid iid = IidAudioClient;
                Marshal.ThrowExceptionForHR(result.Device.Activate(ref iid, 23, IntPtr.Zero, out instance));
                result.Client = (IAudioClient)instance;

                stage = "读取设备格式";
                IntPtr format;
                Marshal.ThrowExceptionForHR(result.Client.GetMixFormat(out format));
                try
                {
                    WaveFormatEx basic = (WaveFormatEx)Marshal.PtrToStructure(format, typeof(WaveFormatEx));
                    result.Channels = basic.Channels;
                    result.SampleRate = basic.SamplesPerSecond;
                    result.BitsPerSample = basic.BitsPerSample;
                    result.IsFloat = basic.FormatTag == 3;
                    if (basic.FormatTag == 0xFFFE)
                    {
                        WaveFormatExtensible extensible = (WaveFormatExtensible)Marshal.PtrToStructure(format, typeof(WaveFormatExtensible));
                        result.IsFloat = extensible.SubFormat == IeeeFloatSubFormat;
                    }
                    if (result.Channels < 1 || result.Channels > 8 || result.SampleRate < 8000 || result.SampleRate > 192000)
                        throw new InvalidOperationException("不支持的音频格式");
                    stage = "初始化共享采集";
                    // Keep the shared-mode ring small so loopback audio reaches
                    // the AAC stream close to the moment it was played.
                    Marshal.ThrowExceptionForHR(result.Client.Initialize(0, flags, 100000, 0, format, IntPtr.Zero));
                    stage = "读取流延迟";
                    Marshal.ThrowExceptionForHR(result.Client.GetStreamLatency(out result.StreamLatency100ns));
                }
                finally
                {
                    Marshal.FreeCoTaskMem(format);
                }

                object captureInstance;
                Guid captureIid = IidAudioCaptureClient;
                stage = "获取采集接口";
                Marshal.ThrowExceptionForHR(result.Client.GetService(ref captureIid, out captureInstance));
                result.Capture = (IAudioCaptureClient)captureInstance;
                return result;
            }
            catch (Exception error)
            {
                result.Dispose();
                throw new InvalidOperationException(stage + "失败：" + error.Message, error);
            }
        }

        public void Start()
        {
            Marshal.ThrowExceptionForHR(binding.Client.Start());
            clock.Start();
            running = true;
            thread.Start();
            firstDataEvent.WaitOne(2000);
        }

        public void NotifyDefaultDeviceChanged(EDataFlow changedFlow, ERole role, string deviceId)
        {
            if (!running || changedFlow != flow || role != ERole.Multimedia)
                return;
            lock (reconnectGate)
            {
                pendingDeviceId = deviceId;
                reconnectRequested = true;
            }
        }

        private void Reconnect()
        {
            string deviceId;
            lock (reconnectGate)
            {
                deviceId = pendingDeviceId;
                pendingDeviceId = null;
                reconnectRequested = false;
            }
            try
            {
                try
                {
                    if (binding != null)
                        binding.Client.Stop();
                }
                catch { }
                CaptureBinding next = OpenBinding(deviceId, null);
                try
                {
                    Marshal.ThrowExceptionForHR(next.Client.Start());
                    CaptureBinding previous = binding;
                    binding = next;
                    if (previous != null)
                        previous.Dispose();
                    failureReported = false;
                }
                catch
                {
                    next.Dispose();
                    throw;
                }
            }
            catch (Exception error)
            {
                ReportFailure(error);
            }
        }

        private void ReportFailure(Exception error)
        {
            failure = error;
            if (failureReported)
                return;
            failureReported = true;
            try
            {
                if (eventSink != null)
                    eventSink(flow == EDataFlow.Render
                        ? "耳机换了，游戏声音没录上，请重新开始录制。"
                        : "麦克风换了，新麦克风接不上，请重新开始录制。");
            }
            catch
            {
            }
        }

        private void Run()
        {
            try
            {
                while (running)
                {
                    if (reconnectRequested)
                        Reconnect();
                    if (stopEvent.WaitOne(8))
                        break;
                    CaptureBinding current = binding;
                    if (current == null)
                    {
                        FillMissingTime();
                        continue;
                    }
                    uint packetSize;
                    Marshal.ThrowExceptionForHR(current.Capture.GetNextPacketSize(out packetSize));
                    while (packetSize > 0 && running)
                    {
                        IntPtr data;
                        uint frames;
                        AudioClientBufferFlags packetFlags;
                        long devicePosition;
                        long qpcPosition;
                        Marshal.ThrowExceptionForHR(current.Capture.GetBuffer(out data, out frames, out packetFlags, out devicePosition, out qpcPosition));
                        try
                        {
                            long expected = Interlocked.Read(ref firstDataAt);
                            if (expected == 0)
                            {
                                long nowQpc = Stopwatch.GetTimestamp();
                                long nowMilliseconds = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                                long capturedAt = nowQpc > qpcPosition && qpcPosition > 0
                                    ? nowMilliseconds - (long)Math.Round((nowQpc - qpcPosition) * 1000.0 / Stopwatch.Frequency)
                                    : nowMilliseconds;
                                Interlocked.CompareExchange(ref firstDataAt, capturedAt, 0);
                                firstDataEvent.Set();
                            }
                            if ((packetFlags & AudioClientBufferFlags.Silent) != 0 || frames == 0)
                                writer.WriteSourceSilence((int)frames, current.SampleRate);
                            else
                                writer.WriteSamples(ReadSamples(current, data, frames), (int)current.Channels, current.SampleRate, (int)frames);
                        }
                        finally
                        {
                            Marshal.ThrowExceptionForHR(current.Capture.ReleaseBuffer(frames));
                        }
                        Marshal.ThrowExceptionForHR(current.Capture.GetNextPacketSize(out packetSize));
                    }
                    FillMissingTime();
                }
            }
            catch (Exception error)
            {
                ReportFailure(error);
            }
        }

        private void FillMissingTime()
        {
            long target = (long)(clock.Elapsed.TotalSeconds * 48000);
            long missing = target - writer.WrittenFrames;
            if (missing > 0)
                writer.WriteSilence((int)Math.Min(missing, 480));
        }

        private float[] ReadSamples(CaptureBinding current, IntPtr data, uint frames)
        {
            int count = checked((int)frames * (int)current.Channels);
            float[] result = new float[count];
            if (current.IsFloat && current.BitsPerSample == 32)
            {
                Marshal.Copy(data, result, 0, count);
                return result;
            }
            if (current.BitsPerSample == 16)
            {
                short[] samples = new short[count];
                Marshal.Copy(data, samples, 0, count);
                for (int i = 0; i < count; i++)
                    result[i] = samples[i] / 32768f;
                return result;
            }
            if (current.BitsPerSample == 32)
            {
                int[] samples = new int[count];
                Marshal.Copy(data, samples, 0, count);
                for (int i = 0; i < count; i++)
                    result[i] = samples[i] / 2147483648f;
                return result;
            }
            if (current.BitsPerSample == 24)
            {
                for (int i = 0; i < count; i++)
                {
                    int offset = i * 3;
                    int value = Marshal.ReadByte(data, offset)
                        | (Marshal.ReadByte(data, offset + 1) << 8)
                        | (Marshal.ReadByte(data, offset + 2) << 16);
                    if ((value & 0x800000) != 0)
                        value |= unchecked((int)0xFF000000);
                    result[i] = value / 8388608f;
                }
                return result;
            }
            if (current.BitsPerSample == 8)
            {
                for (int i = 0; i < count; i++)
                    result[i] = (Marshal.ReadByte(data, i) - 128) / 128f;
                return result;
            }
            throw new InvalidOperationException("不支持的采样位深：" + current.BitsPerSample);
        }

        public void Stop()
        {
            running = false;
            stopEvent.Set();
            try
            {
                if (binding != null)
                    binding.Client.Stop();
            }
            catch
            {
            }
            if (thread.ThreadState != System.Threading.ThreadState.Unstarted)
                thread.Join(5000);
            clock.Stop();
            long finalTarget = (long)(clock.Elapsed.TotalSeconds * 48000);
            long finalMissing = finalTarget - writer.WrittenFrames;
            if (finalMissing > 0)
                writer.WriteSilence((int)finalMissing);
            writer.Complete();
            if (failure != null)
                throw new InvalidOperationException(name + "录音失败：" + failure.Message, failure);
        }

        public void Dispose()
        {
            stopEvent.Dispose();
            writer.Dispose();
            if (binding != null)
                binding.Dispose();
            if (deviceEnumerator != null)
                Marshal.ReleaseComObject(deviceEnumerator);
            if (enumerator != null)
                Marshal.FinalReleaseComObject(enumerator);
        }
    }

    internal sealed class DeviceNotificationClient : IMMNotificationClient
    {
        private readonly Action<EDataFlow, ERole, string> callback;

        public DeviceNotificationClient(Action<EDataFlow, ERole, string> onChange)
        {
            callback = onChange;
        }

        public void OnDeviceStateChanged(string deviceId, uint newState)
        {
        }

        public void OnDeviceAdded(string deviceId)
        {
        }

        public void OnDeviceRemoved(string deviceId)
        {
        }

        public void OnDefaultDeviceChanged(EDataFlow flow, ERole role, string defaultDeviceId)
        {
            try
            {
                if (callback != null)
                    callback(flow, role, defaultDeviceId);
            }
            catch { }
        }

        public void OnPropertyValueChanged(string deviceId, PropertyKey key)
        {
        }
    }

    internal static class Program
    {
        private static string JsonEscape(string value)
        {
            return (value ?? string.Empty).Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n");
        }

        [STAThread]
        private static int Main(string[] args)
        {
            UTF8Encoding utf8 = new UTF8Encoding(false);
            Console.InputEncoding = utf8;
            Console.OutputEncoding = utf8;
            string systemPath = null;
            string micPath = null;
            string ffmpegPath = null;
            for (int i = 0; i + 1 < args.Length; i++)
            {
                if (args[i] == "--system")
                    systemPath = args[++i];
                else if (args[i] == "--mic")
                    micPath = args[++i];
                else if (args[i] == "--ffmpeg")
                    ffmpegPath = args[++i];
            }

            List<CaptureSource> sources = new List<CaptureSource>();
            List<string> errors = new List<string>();
            ChildProcessJob childJob = null;
            MmDeviceEnumeratorComObject notificationEnumeratorObject = null;
            IMMDeviceEnumerator notificationEnumerator = null;
            DeviceNotificationClient notificationClient = null;
            IntPtr notificationPointer = IntPtr.Zero;
            Action<string> emitEvent = message =>
            {
                lock (sources)
                {
                    Console.Out.WriteLine("EVENT {\"code\":\"audio-device-changed\",\"message\":\"" + JsonEscape(message) + "\"}");
                    Console.Out.Flush();
                }
            };
            if (!string.IsNullOrWhiteSpace(systemPath))
            {
                try
                {
                    if (string.IsNullOrWhiteSpace(ffmpegPath))
                        throw new InvalidOperationException("没有找到随轻场提供的音频编码组件");
                    if (childJob == null)
                        childJob = new ChildProcessJob();
                    CaptureSource source = new CaptureSource("系统声音", EDataFlow.Render, AudioClientStreamFlags.Loopback, systemPath, ffmpegPath, childJob, emitEvent);
                    sources.Add(source);
                }
                catch (Exception error)
                {
                    errors.Add("系统声音：" + error.Message);
                }
            }
            if (!string.IsNullOrWhiteSpace(micPath))
            {
                List<string> micErrors = new List<string>();
                try
                {
                    if (string.IsNullOrWhiteSpace(ffmpegPath))
                        throw new InvalidOperationException("没有找到随轻场提供的音频编码组件");
                    if (childJob == null)
                        childJob = new ChildProcessJob();
                    CaptureSource source = new CaptureSource("麦克风", EDataFlow.Capture, AudioClientStreamFlags.None, micPath, ffmpegPath, childJob, emitEvent);
                    sources.Add(source);
                }
                catch (Exception error)
                {
                    micErrors.Add(error.Message);
                    try
                    {
                        MmDeviceEnumeratorComObject captureEnumeratorObject = new MmDeviceEnumeratorComObject();
                        IMMDeviceEnumerator captureEnumerator = (IMMDeviceEnumerator)captureEnumeratorObject;
                        IMMDeviceCollection collection;
                        Marshal.ThrowExceptionForHR(captureEnumerator.EnumAudioEndpoints(EDataFlow.Capture, 1, out collection));
                        try
                        {
                            uint count;
                            Marshal.ThrowExceptionForHR(collection.GetCount(out count));
                            for (uint index = 0; index < count; index++)
                            {
                                IMMDevice candidate;
                                try
                                {
                                    Marshal.ThrowExceptionForHR(collection.Item(index, out candidate));
                                    // Passing the endpoint directly avoids a second GetId call
                                    // and works with drivers that expose input endpoints without
                                    // allowing their string id to be marshal-copied.
                                    CaptureSource source = new CaptureSource("麦克风", EDataFlow.Capture, AudioClientStreamFlags.None, micPath, ffmpegPath, childJob, emitEvent, null, candidate);
                                    sources.Add(source);
                                    break;
                                }
                                catch (Exception candidateError)
                                {
                                    micErrors.Add(candidateError.Message);
                                }
                            }
                        }
                        finally
                        {
                            Marshal.ReleaseComObject(collection);
                        }
                        Marshal.ReleaseComObject(captureEnumerator);
                        Marshal.FinalReleaseComObject(captureEnumeratorObject);
                    }
                    catch (Exception enumerationError)
                    {
                        micErrors.Add(enumerationError.Message);
                    }
                    bool micReady = false;
                    foreach (CaptureSource source in sources)
                        if (source.Name == "麦克风")
                            micReady = true;
                    if (!micReady)
                        errors.Add("麦克风：没有可用输入设备（" + string.Join("；", micErrors.FindAll(value => !string.IsNullOrWhiteSpace(value)).ToArray()) + "）");
                }
            }

            try
            {
                notificationEnumeratorObject = new MmDeviceEnumeratorComObject();
                notificationEnumerator = (IMMDeviceEnumerator)notificationEnumeratorObject;
                notificationClient = new DeviceNotificationClient((flow, role, deviceId) =>
                {
                    foreach (CaptureSource source in sources.ToArray())
                        source.NotifyDefaultDeviceChanged(flow, role, deviceId);
                });
                notificationPointer = Marshal.GetComInterfaceForObject(notificationClient, typeof(IMMNotificationClient));
                Marshal.ThrowExceptionForHR(notificationEnumerator.RegisterEndpointNotificationCallback(notificationPointer));
            }
            catch (Exception error)
            {
                errors.Add("监听默认声音设备失败：" + error.Message);
            }

            if (sources.Count == 0)
            {
                Console.Error.WriteLine(errors.Count == 0 ? "没有选择录音来源" : string.Join("；", errors));
                return 2;
            }

            try
            {
                Console.Out.WriteLine("READY {\"sources\":[" + string.Join(",", sources.ConvertAll(source =>
                    "{\"name\":\"" + JsonEscape(source.Name) + "\",\"path\":\"" + JsonEscape(source.Path) + "\"}")) + "],\"errors\":[\"" + string.Join("\",\"", errors.ConvertAll(JsonEscape)) + "\"]}");
                Console.Out.Flush();
                string command = Console.ReadLine();
                if (string.Equals(command, "start", StringComparison.OrdinalIgnoreCase))
                {
                    foreach (CaptureSource source in sources)
                    {
                        Console.Out.WriteLine("STARTING " + source.Name);
                        Console.Out.Flush();
                        source.Start();
                        Console.Out.WriteLine("SOURCE_STARTED " + source.Name);
                        Console.Out.Flush();
                    }
                    string startedSources = string.Join(",", sources.ConvertAll(source =>
                        "\"" + JsonEscape(source.Name) + "\":" + source.FirstDataAt).ToArray());
                    string sourceLatencies = string.Join(",", sources.ConvertAll(source =>
                        "\"" + JsonEscape(source.Name) + "\":" + source.StreamLatency100ns).ToArray());
                    Console.Out.WriteLine("STARTED {\"sources\":{" + startedSources + "},\"latency\":{" + sourceLatencies + "}}");
                    Console.Out.Flush();
                    Console.ReadLine();
                }
            }
            catch (Exception error)
            {
                errors.Add(error.Message);
            }
            finally
            {
                List<string> stopErrors = new List<string>();
                foreach (CaptureSource source in sources)
                {
                    try
                    {
                        source.Stop();
                    }
                    catch (Exception error)
                    {
                        stopErrors.Add(error.Message);
                    }
                }
                foreach (CaptureSource source in sources)
                    source.Dispose();
                if (notificationEnumerator != null)
                {
                    try { notificationEnumerator.UnregisterEndpointNotificationCallback(notificationPointer); }
                    catch { }
                    Marshal.ReleaseComObject(notificationEnumerator);
                }
                if (notificationEnumeratorObject != null)
                    Marshal.FinalReleaseComObject(notificationEnumeratorObject);
                if (childJob != null)
                    childJob.Dispose();
                if (errors.Count > 0)
                    Console.Error.WriteLine(string.Join("；", errors));
                if (stopErrors.Count > 0)
                    Console.Error.WriteLine(string.Join("；", stopErrors));
            }
            return 0;
        }
    }
}
