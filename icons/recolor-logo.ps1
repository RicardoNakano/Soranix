# Makes a gold copy of Soranix's logo (icons\logo-gold.png) from icons\logo-source.webp:
# every green turns gold, keeping its own light and shade; black, white and grey stay as they are.
# Then: powershell -ExecutionPolicy Bypass -File icons\make-icons.ps1 -Source logo-gold.png
param([double]$Hue = 46)
Add-Type -AssemblyName PresentationCore, WindowsBase
Add-Type -ReferencedAssemblies PresentationCore, WindowsBase, System.Xaml -TypeDefinition @'
using System;
using System.IO;
using System.Windows.Media;
using System.Windows.Media.Imaging;

public static class LogoRecolor {
    public static void Run(string src, string dst, double hue) {
        var dec = BitmapDecoder.Create(new Uri(src), BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
        BitmapSource bmp = new FormatConvertedBitmap(dec.Frames[0], PixelFormats.Bgra32, null, 0);
        int w = bmp.PixelWidth, h = bmp.PixelHeight, stride = w * 4;
        var px = new byte[h * stride];
        bmp.CopyPixels(px, stride, 0);
        for (int i = 0; i < px.Length; i += 4) {
            double b = px[i] / 255.0, g = px[i + 1] / 255.0, r = px[i + 2] / 255.0;
            double mx = Math.Max(r, Math.Max(g, b)), mn = Math.Min(r, Math.Min(g, b)), d = mx - mn, l = (mx + mn) / 2;
            if (d < 0.08) continue;                                    // black, white, grey: unchanged
            double s = d / (1 - Math.Abs(2 * l - 1));
            double hh = mx == r ? ((g - b) / d) % 6 : mx == g ? (b - r) / d + 2 : (r - g) / d + 4;
            hh *= 60; if (hh < 0) hh += 360;
            if (hh < 70 || hh > 175) continue;                         // only the greens
            // gold reads darker than green at the same lightness: lift it a little
            double l2 = Math.Min(0.92, l * 1.06), s2 = Math.Min(1, s * 1.05);
            double c = (1 - Math.Abs(2 * l2 - 1)) * s2, x = c * (1 - Math.Abs((hue / 60) % 2 - 1)), m = l2 - c / 2;
            double r1, g1, b1;
            if (hue < 60) { r1 = c; g1 = x; b1 = 0; } else { r1 = x; g1 = c; b1 = 0; }
            px[i] = (byte)Math.Round((b1 + m) * 255); px[i + 1] = (byte)Math.Round((g1 + m) * 255); px[i + 2] = (byte)Math.Round((r1 + m) * 255);
        }
        var outBmp = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, px, stride);
        var enc = new PngBitmapEncoder(); enc.Frames.Add(BitmapFrame.Create(outBmp));
        using (var fs = File.Create(dst)) enc.Save(fs);
    }
}
'@
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
[LogoRecolor]::Run((Join-Path $dir 'logo-source.webp'), (Join-Path $dir 'logo-gold.png'), $Hue)
Get-Item (Join-Path $dir 'logo-gold.png') | Select-Object Name, Length
