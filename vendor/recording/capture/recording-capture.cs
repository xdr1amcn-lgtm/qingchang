using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class RecordingCapture
{
    private const uint PW_CLIENTONLY = 0x00000001;
    private const uint PW_RENDERFULLCONTENT = 0x00000002;
    private const uint SRCCOPY = 0x00CC0020;
    private const int HALFTONE = 4;

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public uint Size;
        public int Width;
        public int Height;
        public ushort Planes;
        public ushort BitCount;
        public uint Compression;
        public uint SizeImage;
        public int XPelsPerMeter;
        public int YPelsPerMeter;
        public uint ClrUsed;
        public uint ClrImportant;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFO
    {
        public BITMAPINFOHEADER Header;
        public uint Colors;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPFILEHEADER
    {
        public ushort Type;
        public uint Size;
        public ushort Reserved1;
        public ushort Reserved2;
        public uint OffBits;
    }

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr window, out RECT rect);

    [DllImport("user32.dll")]
    private static extern bool GetClientRect(IntPtr window, out RECT rect);

    [DllImport("user32.dll")]
    private static extern bool ClientToScreen(IntPtr window, ref POINT point);

    [DllImport("user32.dll")]
    private static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindowDC(IntPtr window);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr window, IntPtr dc);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateCompatibleDC(IntPtr dc);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateDIBSection(
        IntPtr dc,
        ref BITMAPINFO info,
        uint usage,
        out IntPtr bits,
        IntPtr section,
        uint offset);

    [DllImport("gdi32.dll")]
    private static extern IntPtr SelectObject(IntPtr dc, IntPtr value);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr value);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteDC(IntPtr dc);

    [DllImport("gdi32.dll")]
    private static extern bool StretchBlt(
        IntPtr destination,
        int destinationX,
        int destinationY,
        int destinationWidth,
        int destinationHeight,
        IntPtr source,
        int sourceX,
        int sourceY,
        int sourceWidth,
        int sourceHeight,
        uint operation);

    [DllImport("gdi32.dll")]
    private static extern int SetStretchBltMode(IntPtr dc, int mode);

    [DllImport("gdi32.dll")]
    private static extern bool SetBrushOrgEx(IntPtr dc, int x, int y, out POINT previous);

    [DllImport("winmm.dll")]
    private static extern uint timeBeginPeriod(uint period);

    [DllImport("winmm.dll")]
    private static extern uint timeEndPeriod(uint period);

    private sealed class Options
    {
        public long Handle;
        public int Fps = 30;
        public int Width;
        public int Height;
        public string Snapshot;
    }

    private sealed class Surface : IDisposable
    {
        public readonly int Width;
        public readonly int Height;
        public readonly IntPtr Dc;
        public readonly IntPtr Bitmap;
        public readonly IntPtr Bits;
        private readonly IntPtr previous;

        public Surface(IntPtr referenceDc, int width, int height)
        {
            Width = width;
            Height = height;
            var info = new BITMAPINFO();
            info.Header.Size = (uint)Marshal.SizeOf(typeof(BITMAPINFOHEADER));
            info.Header.Width = width;
            info.Header.Height = -height;
            info.Header.Planes = 1;
            info.Header.BitCount = 32;
            info.Header.Compression = 0;
            Dc = CreateCompatibleDC(referenceDc);
            if (Dc == IntPtr.Zero)
            {
                throw new InvalidOperationException("无法创建窗口捕获画布");
            }
            Bitmap = CreateDIBSection(Dc, ref info, 0, out Bits, IntPtr.Zero, 0);
            if (Bitmap == IntPtr.Zero)
            {
                DeleteDC(Dc);
                throw new InvalidOperationException("无法创建窗口捕获位图");
            }
            previous = SelectObject(Dc, Bitmap);
        }

        public void Dispose()
        {
            SelectObject(Dc, previous);
            DeleteObject(Bitmap);
            DeleteDC(Dc);
        }
    }

    private static int Main(string[] args)
    {
        try
        {
            SetProcessDpiAwarenessContext(new IntPtr(-4));
        }
        catch
        {
        }

        try
        {
            var options = Parse(args);
            if (options.Handle == 0)
            {
                throw new ArgumentException("缺少游戏窗口句柄");
            }
            timeBeginPeriod(1);
            try
            {
                if (!string.IsNullOrEmpty(options.Snapshot))
                {
                    return CaptureSnapshot(options);
                }
                return CaptureFrames(options);
            }
            finally
            {
                timeEndPeriod(1);
            }
        }
        catch (Exception error)
        {
            WriteError(error.Message);
            return 1;
        }
    }

    private static Options Parse(string[] args)
    {
        var result = new Options();
        for (var index = 0; index < args.Length; index++)
        {
            var key = args[index];
            if (index + 1 >= args.Length)
            {
                throw new ArgumentException("录制参数不完整");
            }
            var value = args[++index];
            switch (key)
            {
                case "--handle":
                    result.Handle = long.Parse(value, CultureInfo.InvariantCulture);
                    break;
                case "--fps":
                    result.Fps = Math.Max(1, Math.Min(120, int.Parse(value, CultureInfo.InvariantCulture)));
                    break;
                case "--width":
                    result.Width = Math.Max(0, int.Parse(value, CultureInfo.InvariantCulture));
                    break;
                case "--height":
                    result.Height = Math.Max(0, int.Parse(value, CultureInfo.InvariantCulture));
                    break;
                case "--snapshot":
                    result.Snapshot = value;
                    break;
                default:
                    throw new ArgumentException("未知录制参数：" + key);
            }
        }
        return result;
    }

    private static int CaptureSnapshot(Options options)
    {
        var window = new IntPtr(options.Handle);
        using (var capture = new WindowCapture(window))
        {
            var frame = capture.Capture();
            WriteSnapshot(options.Snapshot, capture.SourceWidth, capture.SourceHeight, frame);
            var stats = Inspect(frame, capture.SourceWidth, capture.SourceHeight);
            Console.WriteLine(
                "{\"width\":" + capture.SourceWidth +
                ",\"height\":" + capture.SourceHeight +
                ",\"mean\":" + stats.Mean.ToString("0.###", CultureInfo.InvariantCulture) +
                ",\"brightRatio\":" + stats.BrightRatio.ToString("0.######", CultureInfo.InvariantCulture) +
                ",\"hash\":" + stats.Hash +
                "}");
        }
        return 0;
    }

    private static int CaptureFrames(Options options)
    {
        var window = new IntPtr(options.Handle);
        using (var source = new WindowCapture(window))
        using (var target = new ScaledSurface(source.ReferenceDc, source.SourceWidth, source.SourceHeight, options.Width, options.Height))
        {
            var frame = source.Capture();
            var warmup = Inspect(frame, source.SourceWidth, source.SourceHeight);
            WriteReady(source.SourceWidth, source.SourceHeight, target.Width, target.Height, options.Fps, warmup);

            var stop = false;
            var stopThread = new Thread(delegate()
            {
                try
                {
                    while (Console.In.ReadLine() != null)
                    {
                    }
                }
                catch
                {
                }
                stop = true;
            });
            stopThread.IsBackground = true;
            stopThread.Start();

            var stdout = Console.OpenStandardOutput();
            var interval = Stopwatch.Frequency / (double)options.Fps;
            var next = Stopwatch.GetTimestamp();
            var frameNumber = 0;
            var lastReport = next;
            var lastStats = next;
            var captured = 0;
            var failed = 0;

            while (!stop)
            {
                var wait = next - Stopwatch.GetTimestamp();
                if (wait > 0)
                {
                    Thread.Sleep((int)Math.Max(1, wait * 1000.0 / Stopwatch.Frequency));
                }
                if (stop)
                {
                    break;
                }
                if (!IsWindow(window))
                {
                    WriteError("游戏窗口已关闭");
                    return 4;
                }
                try
                {
                    frame = source.Capture();
                    target.Draw(source, frame);
                    var bytes = target.CopyToArray();
                    stdout.Write(bytes, 0, bytes.Length);
                    stdout.Flush();
                    captured++;
                    frameNumber++;
                }
                catch (IOException)
                {
                    return 0;
                }
                catch
                {
                    failed++;
                    if (failed >= 5)
                    {
                        throw;
                    }
                }

                next += (long)interval;
                var now = Stopwatch.GetTimestamp();
                if (now - next > interval * 3)
                {
                    next = now;
                }
                if (now - lastReport >= Stopwatch.Frequency)
                {
                    var fps = captured * (double)Stopwatch.Frequency / Math.Max(1, now - lastReport);
                    WriteFrameStats(frameNumber, fps, failed);
                    captured = 0;
                    lastReport = now;
                }
                if (now - lastStats >= Stopwatch.Frequency * 6)
                {
                    target.UpdateStats();
                    WritePictureStats(frameNumber, target.LastStats);
                    lastStats = now;
                }
            }

            try
            {
                target.UpdateStats();
                WritePictureStats(frameNumber, target.LastStats);
            }
            catch
            {
            }
            return 0;
        }
    }

    private sealed class WindowCapture : IDisposable
    {
        private readonly IntPtr window;
        private readonly Surface full;
        private readonly Surface crop;
        private readonly int cropX;
        private readonly int cropY;
        private readonly IntPtr windowDc;

        public int SourceWidth { get; private set; }
        public int SourceHeight { get; private set; }
        public IntPtr ReferenceDc { get { return crop == null ? full.Dc : crop.Dc; } }

        public WindowCapture(IntPtr window)
        {
            this.window = window;
            if (!IsWindow(window))
            {
                throw new InvalidOperationException("找不到要录制的游戏窗口");
            }
            RECT bounds;
            RECT client;
            POINT origin = new POINT();
            if (!GetWindowRect(window, out bounds) || !GetClientRect(window, out client) || !ClientToScreen(window, ref origin))
            {
                throw new InvalidOperationException("无法读取游戏窗口尺寸");
            }
            var fullWidth = Math.Max(2, bounds.Right - bounds.Left);
            var fullHeight = Math.Max(2, bounds.Bottom - bounds.Top);
            var wantedWidth = Math.Max(2, client.Right - client.Left);
            var wantedHeight = Math.Max(2, client.Bottom - client.Top);
            cropX = Math.Max(0, Math.Min(fullWidth - 2, origin.X - bounds.Left));
            cropY = Math.Max(0, Math.Min(fullHeight - 2, origin.Y - bounds.Top));
            wantedWidth = Math.Min(wantedWidth, fullWidth - cropX);
            wantedHeight = Math.Min(wantedHeight, fullHeight - cropY);
            SourceWidth = wantedWidth - wantedWidth % 2;
            SourceHeight = wantedHeight - wantedHeight % 2;
            if (SourceWidth < 2 || SourceHeight < 2)
            {
                throw new InvalidOperationException("游戏窗口没有可录制的画面尺寸");
            }
            windowDc = GetWindowDC(window);
            if (windowDc == IntPtr.Zero)
            {
                throw new InvalidOperationException("Windows 拒绝读取游戏窗口");
            }
            full = new Surface(windowDc, fullWidth, fullHeight);
            crop = cropX == 0 && cropY == 0 && SourceWidth == fullWidth && SourceHeight == fullHeight
                ? null
                : new Surface(full.Dc, SourceWidth, SourceHeight);
        }

        public byte[] Capture()
        {
            if (!PrintWindow(window, full.Dc, PW_RENDERFULLCONTENT) && !PrintWindow(window, full.Dc, 0))
            {
                throw new InvalidOperationException("无法读取游戏窗口画面。请把游戏切到窗口或无边框模式后重试");
            }
            if (crop == null)
            {
                return CopyBits(full, full.Width, full.Height);
            }
            if (!StretchBlt(crop.Dc, 0, 0, crop.Width, crop.Height, full.Dc, cropX, cropY, crop.Width, crop.Height, SRCCOPY))
            {
                throw new InvalidOperationException("无法裁剪游戏窗口画面");
            }
            return CopyBits(crop, crop.Width, crop.Height);
        }

        public void Dispose()
        {
            if (crop != null)
            {
                crop.Dispose();
            }
            full.Dispose();
            if (windowDc != IntPtr.Zero)
            {
                ReleaseDC(window, windowDc);
            }
        }
    }

    private sealed class ScaledSurface : IDisposable
    {
        private readonly Surface destination;
        private readonly IntPtr sourceDc;
        private readonly int sourceWidth;
        private readonly int sourceHeight;
        private byte[] lastFrame;
        public readonly int Width;
        public readonly int Height;
        public Stats LastStats;

        public ScaledSurface(IntPtr referenceDc, int sourceWidth, int sourceHeight, int width, int height)
        {
            this.sourceWidth = sourceWidth;
            this.sourceHeight = sourceHeight;
            Width = even(Math.Max(2, width > 0 ? width : sourceWidth));
            Height = even(Math.Max(2, height > 0 ? height : sourceHeight));
            destination = new Surface(referenceDc, Width, Height);
            sourceDc = referenceDc;
            SetStretchBltMode(destination.Dc, HALFTONE);
            POINT previous;
            SetBrushOrgEx(destination.Dc, 0, 0, out previous);
        }

        public void Draw(WindowCapture source, byte[] sourceFrame)
        {
            lastFrame = sourceFrame;
            if (!StretchBlt(destination.Dc, 0, 0, Width, Height, sourceDc, 0, 0, sourceWidth, sourceHeight, SRCCOPY))
            {
                throw new InvalidOperationException("无法缩放游戏画面");
            }
        }

        public byte[] CopyToArray()
        {
            return CopyBits(destination, Width, Height);
        }

        public void UpdateStats()
        {
            LastStats = lastFrame == null ? Inspect(CopyToArray(), Width, Height) : Inspect(lastFrame, sourceWidth, sourceHeight);
        }

        public void Dispose()
        {
            destination.Dispose();
        }
    }

    private struct Stats
    {
        public double Mean;
        public double BrightRatio;
        public uint Hash;
    }

    private static byte[] CopyBits(Surface surface, int width, int height)
    {
        var bytes = new byte[width * height * 4];
        Marshal.Copy(surface.Bits, bytes, 0, bytes.Length);
        return bytes;
    }

    private static Stats Inspect(byte[] pixels, int width, int height)
    {
        var count = Math.Max(1, width * height);
        var step = Math.Max(1, count / 8192) * 4;
        var sum = 0.0;
        var sumSquared = 0.0;
        var samples = 0;
        var bright = 0;
        uint hash = 2166136261;
        for (var index = 0; index + 2 < pixels.Length; index += step)
        {
            var blue = pixels[index];
            var green = pixels[index + 1];
            var red = pixels[index + 2];
            var luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
            sum += luma;
            sumSquared += luma * luma;
            if (luma >= 24)
            {
                bright++;
            }
            var value = (uint)((red >> 4) << 8 | (green >> 4) << 4 | (blue >> 4));
            hash ^= value;
            hash *= 16777619;
            samples++;
        }
        samples = Math.Max(1, samples);
        var mean = sum / samples;
        return new Stats
        {
            Mean = mean,
            BrightRatio = bright / (double)samples,
            Hash = hash
        };
    }

    private static void WriteSnapshot(string file, int width, int height, byte[] pixels)
    {
        var directory = Path.GetDirectoryName(file);
        if (!string.IsNullOrEmpty(directory))
        {
            Directory.CreateDirectory(directory);
        }
        using (var stream = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.Read))
        using (var writer = new BinaryWriter(stream))
        {
            var offset = 14 + 40;
            writer.Write((ushort)0x4D42);
            writer.Write((uint)(offset + pixels.Length));
            writer.Write((ushort)0);
            writer.Write((ushort)0);
            writer.Write((uint)offset);
            writer.Write((uint)40);
            writer.Write(width);
            writer.Write(-height);
            writer.Write((ushort)1);
            writer.Write((ushort)32);
            writer.Write((uint)0);
            writer.Write((uint)pixels.Length);
            writer.Write(0);
            writer.Write(0);
            writer.Write((uint)0);
            writer.Write((uint)0);
            writer.Write(pixels);
        }
    }

    private static void WriteReady(int sourceWidth, int sourceHeight, int width, int height, int fps, Stats stats)
    {
        Console.Error.WriteLine(
            "READY {\"sourceWidth\":" + sourceWidth +
            ",\"sourceHeight\":" + sourceHeight +
            ",\"width\":" + width +
            ",\"height\":" + height +
            ",\"fps\":" + fps +
            ",\"mean\":" + stats.Mean.ToString("0.###", CultureInfo.InvariantCulture) +
            ",\"brightRatio\":" + stats.BrightRatio.ToString("0.######", CultureInfo.InvariantCulture) +
            ",\"hash\":" + stats.Hash +
            "}");
        Console.Error.Flush();
    }

    private static void WriteFrameStats(int frames, double fps, int failures)
    {
        Console.Error.WriteLine(
            "FRAMES {\"frames\":" + frames +
            ",\"fps\":" + fps.ToString("0.###", CultureInfo.InvariantCulture) +
            ",\"failures\":" + failures +
            "}");
        Console.Error.Flush();
    }

    private static void WritePictureStats(int frames, Stats stats)
    {
        Console.Error.WriteLine(
            "STATS {\"frames\":" + frames +
            ",\"mean\":" + stats.Mean.ToString("0.###", CultureInfo.InvariantCulture) +
            ",\"brightRatio\":" + stats.BrightRatio.ToString("0.######", CultureInfo.InvariantCulture) +
            ",\"hash\":" + stats.Hash +
            "}");
        Console.Error.Flush();
    }

    private static void WriteError(string message)
    {
        var escaped = (message ?? string.Empty)
            .Replace("\\", "\\\\")
            .Replace("\"", "\\\"")
            .Replace("\r", "\\r")
            .Replace("\n", "\\n");
        Console.Error.WriteLine("ERROR {\"message\":\"" + escaped + "\"}");
        Console.Error.Flush();
    }

    private static int even(int value)
    {
        return Math.Max(2, value - value % 2);
    }
}
