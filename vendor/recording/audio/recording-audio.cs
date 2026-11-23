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
        int EnumAudioEndpoints(EDataFlow dataFlow, uint stateMask, out IMMDeviceCollection devices);
        int GetDefaultAudioEndpoint(EDataFlow dataFlow, ERole role, out IMMDevice endpoint);
        int GetDevice(string id, out IMMDevice device);
        int RegisterEndpointNotificationCallback(IntPtr client);
        int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [ComImport]
    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceCollection
    {
        int GetCount(out uint count);
        int Item(uint index, out IMMDevice device);
    }

    [ComImport]
    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        int Activate(ref Guid iid, uint clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
        int OpenPropertyStore(uint access, out IntPtr properties);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetState(out uint state);
    }

    [ComImport]
    [Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioClient
    {
        int Initialize(uint shareMode, AudioClientStreamFlags streamFlags, long bufferDuration, long periodicity, IntPtr format, ref Guid sessionGuid);
        int GetBufferSize(out uint frames);
        int GetStreamLatency(out long latency);
        int GetCurrentPadding(out uint frames);
        int IsFormatSupported(uint shareMode, IntPtr format, out IntPtr closestMatch);
        int GetMixFormat(out IntPtr format);
        int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        int Start();
        int Stop();
        int Reset();
        int SetEventHandle(IntPtr handle);
        int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport]
    [Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioCaptureClient
    {
        int GetBuffer(out IntPtr data, out uint frames, out AudioClientBufferFlags flags, out long devicePosition, out long qpcPosition);
        int ReleaseBuffer(uint frames);
        int GetNextPacketSize(out uint frames);
    }

    internal sealed class WavWriter : IDisposable
    {
        private readonly FileStream stream;
        private readonly BinaryWriter writer;
        private readonly ushort channels;
        private readonly uint sampleRate;
        private readonly object gate = new object();
        private long writtenFrames;
        private bool completed;

        public WavWriter(string path, uint rate, ushort outputChannels)
        {
            sampleRate = rate;
            channels = outputChannels;
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path));
            stream = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.Read);
            writer = new BinaryWriter(stream, Encoding.ASCII, true);
            writer.Write(Encoding.ASCII.GetBytes("RIFF"));
            writer.Write(0);
            writer.Write(Encoding.ASCII.GetBytes("WAVE"));
            writer.Write(Encoding.ASCII.GetBytes("fmt "));
            writer.Write(16);
            writer.Write((ushort)1);
            writer.Write(channels);
            writer.Write(sampleRate);
            writer.Write(sampleRate * channels * 2u);
            writer.Write((ushort)(channels * 2));
            writer.Write((ushort)16);
            writer.Write(Encoding.ASCII.GetBytes("data"));
            writer.Write(0);
        }

        public string Path
        {
            get { return stream.Name; }
        }

        public long WrittenFrames
        {
            get { lock (gate) return writtenFrames; }
        }

        public void WriteSamples(float[] samples, int sourceChannels, uint sourceRate, int sourceFrames)
        {
            if (sourceFrames <= 0)
                return;
            int outputFrames = sourceRate == sampleRate
                ? sourceFrames
                : Math.Max(1, (int)Math.Round(sourceFrames * (double)sampleRate / sourceRate));
            short[] output = new short[outputFrames * channels];
            for (int frame = 0; frame < outputFrames; frame++)
            {
                int sourceFrame = Math.Min(sourceFrames - 1, (int)((long)frame * sourceRate / sampleRate));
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

        private void Write(short[] samples, int frames)
        {
            lock (gate)
            {
                if (completed)
                    return;
                byte[] bytes = new byte[samples.Length * 2];
                Buffer.BlockCopy(samples, 0, bytes, 0, bytes.Length);
                writer.Write(bytes);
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
                long dataBytes = writtenFrames * channels * 2;
                stream.Position = 4;
                writer.Write((uint)(36 + dataBytes));
                stream.Position = 40;
                writer.Write((uint)dataBytes);
                writer.Flush();
                stream.Flush(true);
            }
        }

        public void Dispose()
        {
            Complete();
            writer.Dispose();
            stream.Dispose();
        }
    }

    internal sealed class CaptureSource : IDisposable
    {
        private static readonly Guid IidAudioClient = new Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2");
        private static readonly Guid IidAudioCaptureClient = new Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317");
        private static readonly Guid IeeeFloatSubFormat = new Guid("00000003-0000-0010-8000-00AA00389B71");

        private readonly string name;
        private readonly MmDeviceEnumeratorComObject enumerator;
        private readonly IMMDeviceEnumerator deviceEnumerator;
        private readonly IMMDevice device;
        private readonly IAudioClient client;
        private readonly IAudioCaptureClient capture;
        private readonly WavWriter writer;
        private readonly Thread thread;
        private readonly ManualResetEvent stopEvent = new ManualResetEvent(false);
        private readonly Stopwatch clock = new Stopwatch();
        private readonly uint channels;
        private readonly uint sampleRate;
        private readonly ushort bitsPerSample;
        private readonly bool isFloat;
        private volatile bool running;
        private Exception failure;

        public CaptureSource(string sourceName, EDataFlow flow, AudioClientStreamFlags flags, string outputPath, string deviceId = null)
        {
            name = sourceName;
            enumerator = new MmDeviceEnumeratorComObject();
            deviceEnumerator = (IMMDeviceEnumerator)enumerator;
            IMMDevice endpoint;
            if (string.IsNullOrWhiteSpace(deviceId))
                Marshal.ThrowExceptionForHR(deviceEnumerator.GetDefaultAudioEndpoint(flow, ERole.Multimedia, out endpoint));
            else
                Marshal.ThrowExceptionForHR(deviceEnumerator.GetDevice(deviceId, out endpoint));
            device = endpoint;

            object instance;
            Guid iid = IidAudioClient;
            Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out instance));
            client = (IAudioClient)instance;

            IntPtr format;
            Marshal.ThrowExceptionForHR(client.GetMixFormat(out format));
            try
            {
                WaveFormatEx basic = (WaveFormatEx)Marshal.PtrToStructure(format, typeof(WaveFormatEx));
                channels = basic.Channels;
                sampleRate = basic.SamplesPerSecond;
                bitsPerSample = basic.BitsPerSample;
                isFloat = basic.FormatTag == 3;
                if (basic.FormatTag == 0xFFFE)
                {
                    WaveFormatExtensible extensible = (WaveFormatExtensible)Marshal.PtrToStructure(format, typeof(WaveFormatExtensible));
                    isFloat = extensible.SubFormat == IeeeFloatSubFormat;
                }
                if (channels < 1 || channels > 8 || sampleRate < 8000 || sampleRate > 192000)
                    throw new InvalidOperationException("不支持的音频格式");
                Guid empty = Guid.Empty;
                Marshal.ThrowExceptionForHR(client.Initialize(0, flags, 10000000, 0, format, ref empty));
            }
            finally
            {
                Marshal.FreeCoTaskMem(format);
            }

            object captureInstance;
            Guid captureIid = IidAudioCaptureClient;
            Marshal.ThrowExceptionForHR(client.GetService(ref captureIid, out captureInstance));
            capture = (IAudioCaptureClient)captureInstance;
            writer = new WavWriter(outputPath, sampleRate, 2);
            thread = new Thread(Run);
            thread.IsBackground = true;
            thread.Name = "Qingchang " + sourceName;
        }

        public string Name
        {
            get { return name; }
        }

        public string Path
        {
            get { return writer.Path; }
        }

        public void Start()
        {
            Marshal.ThrowExceptionForHR(client.Start());
            clock.Start();
            running = true;
            thread.Start();
        }

        private void Run()
        {
            try
            {
                while (running && !stopEvent.WaitOne(8))
                {
                    uint packetSize;
                    Marshal.ThrowExceptionForHR(capture.GetNextPacketSize(out packetSize));
                    while (packetSize > 0)
                    {
                        IntPtr data;
                        uint frames;
                        AudioClientBufferFlags packetFlags;
                        long devicePosition;
                        long qpcPosition;
                        Marshal.ThrowExceptionForHR(capture.GetBuffer(out data, out frames, out packetFlags, out devicePosition, out qpcPosition));
                        try
                        {
                            if ((packetFlags & AudioClientBufferFlags.Silent) != 0 || frames == 0)
                                writer.WriteSilence((int)frames);
                            else
                                writer.WriteSamples(ReadSamples(data, frames), (int)channels, sampleRate, (int)frames);
                        }
                        finally
                        {
                            Marshal.ThrowExceptionForHR(capture.ReleaseBuffer(frames));
                        }
                        Marshal.ThrowExceptionForHR(capture.GetNextPacketSize(out packetSize));
                    }

                    long target = (long)(clock.Elapsed.TotalSeconds * sampleRate);
                    long missing = target - writer.WrittenFrames;
                    if (missing > 0)
                        writer.WriteSilence((int)Math.Min(missing, Math.Max(1, sampleRate / 100)));
                }
                long finalTarget = (long)(clock.Elapsed.TotalSeconds * sampleRate);
                long finalMissing = finalTarget - writer.WrittenFrames;
                if (finalMissing > 0)
                    writer.WriteSilence((int)finalMissing);
            }
            catch (Exception error)
            {
                failure = error;
            }
        }

        private float[] ReadSamples(IntPtr data, uint frames)
        {
            int count = checked((int)frames * (int)channels);
            float[] result = new float[count];
            if (isFloat && bitsPerSample == 32)
            {
                Marshal.Copy(data, result, 0, count);
                return result;
            }
            if (bitsPerSample == 16)
            {
                short[] samples = new short[count];
                Marshal.Copy(data, samples, 0, count);
                for (int i = 0; i < count; i++)
                    result[i] = samples[i] / 32768f;
                return result;
            }
            if (bitsPerSample == 32)
            {
                int[] samples = new int[count];
                Marshal.Copy(data, samples, 0, count);
                for (int i = 0; i < count; i++)
                    result[i] = samples[i] / 2147483648f;
                return result;
            }
            if (bitsPerSample == 24)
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
            if (bitsPerSample == 8)
            {
                for (int i = 0; i < count; i++)
                    result[i] = (Marshal.ReadByte(data, i) - 128) / 128f;
                return result;
            }
            throw new InvalidOperationException("不支持的采样位深：" + bitsPerSample);
        }

        public void Stop()
        {
            running = false;
            stopEvent.Set();
            try
            {
                client.Stop();
            }
            catch
            {
            }
            if (thread.ThreadState != System.Threading.ThreadState.Unstarted)
                thread.Join(3000);
            clock.Stop();
            writer.Complete();
            if (failure != null)
                throw new InvalidOperationException(name + "录音失败：" + failure.Message, failure);
        }

        public void Dispose()
        {
            stopEvent.Dispose();
            writer.Dispose();
            if (capture != null)
                Marshal.ReleaseComObject(capture);
            if (client != null)
                Marshal.ReleaseComObject(client);
            if (device != null)
                Marshal.ReleaseComObject(device);
            if (deviceEnumerator != null)
                Marshal.ReleaseComObject(deviceEnumerator);
            if (enumerator != null)
                Marshal.FinalReleaseComObject(enumerator);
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
            for (int i = 0; i + 1 < args.Length; i++)
            {
                if (args[i] == "--system")
                    systemPath = args[++i];
                else if (args[i] == "--mic")
                    micPath = args[++i];
            }

            List<CaptureSource> sources = new List<CaptureSource>();
            List<string> errors = new List<string>();
            if (!string.IsNullOrWhiteSpace(systemPath))
            {
                try
                {
                    CaptureSource source = new CaptureSource("系统声音", EDataFlow.Render, AudioClientStreamFlags.Loopback, systemPath);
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
                    CaptureSource source = new CaptureSource("麦克风", EDataFlow.Capture, AudioClientStreamFlags.None, micPath);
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
                                    string candidateId;
                                    Marshal.ThrowExceptionForHR(candidate.GetId(out candidateId));
                                    Marshal.ReleaseComObject(candidate);
                                    CaptureSource source = new CaptureSource("麦克风", EDataFlow.Capture, AudioClientStreamFlags.None, micPath, candidateId);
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
                        source.Start();
                    Console.Out.WriteLine("STARTED");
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
                if (errors.Count > 0)
                    Console.Error.WriteLine(string.Join("；", errors));
                if (stopErrors.Count > 0)
                    Console.Error.WriteLine(string.Join("；", stopErrors));
            }
            return 0;
        }
    }
}
