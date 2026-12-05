<#
  Generate extension icons.

  Two modes:
   1) From the game icon (.exe): extract the "W + stripes" logo, recolor green->gold,
      place it on a rounded square (with a transparent margin) and write the master
      color file plus all sizes.
   2) From an edited master (-Master path): take a square PNG (the color icon) and
      just produce all sizes + the grey variant.

  Outputs (into public/icons):
    icon-16/32/48/128.png  - color (enabled)
    off-16/32/48/128.png   - grey (disabled)
  Master color file (for hand-editing): design/icon-master-color.png

  Usage:
    powershell -ExecutionPolicy Bypass -File scripts/make-icons.ps1
    powershell -ExecutionPolicy Bypass -File scripts/make-icons.ps1 -Master design/icon-master-color.png
#>
param(
  [string]$ExePath = 'C:\Games\WEX\WEX.exe',
  [string]$OutDir = (Join-Path $PSScriptRoot '..\public\icons'),
  [string]$Master = '',
  [string]$MasterOut = (Join-Path $PSScriptRoot '..\design\icon-master-color.png'),
  # Master square size (px) when building from the game icon.
  [int]$MasterSize = 256,
  # Target gold hue in HSV degrees (0..360). ~42-48 is gold.
  [double]$GoldHue = 45,
  # Transparent margin around the square, as a fraction of the side (prevents toolbar clipping).
  [double]$Margin = 0.09,
  # How much of the inner square the logo fills (0..1).
  [double]$LogoScale = 0.72,
  # Radius (fraction of icon side) from which the logo is taken; drops the ring.
  [double]$LogoRadius = 0.34,
  # Corner radius as a fraction of the inner square side.
  [double]$CornerRadius = 0.22
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

# --- extract icon from exe (user32!PrivateExtractIcons) ---
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class WexIconExtract {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern uint PrivateExtractIcons(string szFileName, int nIconIndex, int cxIcon, int cyIcon, IntPtr[] phicon, IntPtr[] piconid, uint nIcons, uint flags);
  [DllImport("user32.dll")]
  public static extern bool DestroyIcon(IntPtr hIcon);
}
'@

# --- pixel helpers ---
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class WexIcons
{
    public static double GoldHueDeg = 45.0;

    // Keep only the logo inside the central area (drops the dark badge AND the ring).
    public static Bitmap LogoLayer(Bitmap src, double maxRadiusFrac)
    {
        double targetH = GoldHueDeg / 360.0;
        int w = src.Width, hgt = src.Height;
        double cx = w / 2.0, cy = hgt / 2.0;
        double maxR2 = (maxRadiusFrac * w) * (maxRadiusFrac * w);
        var dst = new Bitmap(w, hgt, PixelFormat.Format32bppArgb);
        var rect = new Rectangle(0, 0, w, hgt);
        var sd = src.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var dd = dst.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        int stride = sd.Stride;
        int bytes = Math.Abs(stride) * hgt;
        byte[] sbuf = new byte[bytes];
        byte[] dbuf = new byte[bytes];
        Marshal.Copy(sd.Scan0, sbuf, 0, bytes);

        for (int y = 0; y < hgt; y++)
        {
            double dy = y - cy;
            for (int x = 0; x < w; x++)
            {
                int i = y * stride + x * 4;
                double dx = x - cx;
                byte b = sbuf[i], g = sbuf[i + 1], r = sbuf[i + 2], a = sbuf[i + 3];
                bool inRadius = (dx * dx + dy * dy) <= maxR2;
                double rr = r / 255.0, gg = g / 255.0, bb = b / 255.0;
                double max = Math.Max(rr, Math.Max(gg, bb));
                double min = Math.Min(rr, Math.Min(gg, bb));
                double v = max;
                double s = (max <= 0) ? 0.0 : (max - min) / max;
                double h = 0.0;
                if (max != min)
                {
                    double d = max - min;
                    if (max == rr) h = (gg - bb) / d + (gg < bb ? 6.0 : 0.0);
                    else if (max == gg) h = (bb - rr) / d + 2.0;
                    else h = (rr - gg) / d + 4.0;
                    h /= 6.0;
                }
                bool foreground = inRadius && ((s > 0.20) || (v > 0.72));
                if (!foreground || a < 10)
                {
                    dbuf[i] = 0; dbuf[i + 1] = 0; dbuf[i + 2] = 0; dbuf[i + 3] = 0;
                    continue;
                }
                if (s > 0.15) { h = targetH; v = Math.Min(1.0, v * 1.05); }
                byte ro, go, bo;
                HsvToRgb(h, s, v, out ro, out go, out bo);
                dbuf[i] = bo; dbuf[i + 1] = go; dbuf[i + 2] = ro; dbuf[i + 3] = a;
            }
        }

        Marshal.Copy(dbuf, 0, dd.Scan0, bytes);
        src.UnlockBits(sd);
        dst.UnlockBits(dd);
        return dst;
    }

    public static Rectangle ForegroundBounds(Bitmap b)
    {
        var rect = new Rectangle(0, 0, b.Width, b.Height);
        var d = b.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        int bytes = Math.Abs(d.Stride) * b.Height;
        byte[] buf = new byte[bytes];
        Marshal.Copy(d.Scan0, buf, 0, bytes);
        int minX = b.Width, minY = b.Height, maxX = -1, maxY = -1;
        for (int y = 0; y < b.Height; y++)
            for (int x = 0; x < b.Width; x++)
            {
                int i = y * d.Stride + x * 4;
                if (buf[i + 3] > 20)
                {
                    if (x < minX) minX = x; if (x > maxX) maxX = x;
                    if (y < minY) minY = y; if (y > maxY) maxY = y;
                }
            }
        b.UnlockBits(d);
        if (maxX < 0) return new Rectangle(0, 0, b.Width, b.Height);
        return Rectangle.FromLTRB(minX, minY, maxX + 1, maxY + 1);
    }

    // Grey "disabled" version from the composed color icon:
    // background (dark) -> medium grey; logo (colored/bright) -> light grey.
    public static Bitmap ToGreyFromComposed(Bitmap src)
    {
        var dst = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppArgb);
        var rect = new Rectangle(0, 0, src.Width, src.Height);
        var sd = src.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var dd = dst.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        int stride = sd.Stride;
        int bytes = Math.Abs(stride) * src.Height;
        byte[] sbuf = new byte[bytes];
        byte[] dbuf = new byte[bytes];
        Marshal.Copy(sd.Scan0, sbuf, 0, bytes);

        for (int y = 0; y < src.Height; y++)
        {
            for (int x = 0; x < src.Width; x++)
            {
                int i = y * stride + x * 4;
                byte b = sbuf[i], g = sbuf[i + 1], r = sbuf[i + 2], a = sbuf[i + 3];
                if (a < 10) { dbuf[i] = 0; dbuf[i + 1] = 0; dbuf[i + 2] = 0; dbuf[i + 3] = 0; continue; }
                double rr = r / 255.0, gg = g / 255.0, bb = b / 255.0;
                double max = Math.Max(rr, Math.Max(gg, bb));
                double min = Math.Min(rr, Math.Min(gg, bb));
                double v = max;
                double s = (max <= 0) ? 0.0 : (max - min) / max;
                bool logo = (s > 0.20) || (v > 0.55);
                double v2 = logo ? (0.80 + 0.16 * v) : (0.48 + 0.25 * v);
                byte o = (byte)Math.Round(Math.Min(1, Math.Max(0, v2)) * 255);
                dbuf[i] = o; dbuf[i + 1] = o; dbuf[i + 2] = o; dbuf[i + 3] = a;
            }
        }

        Marshal.Copy(dbuf, 0, dd.Scan0, bytes);
        src.UnlockBits(sd);
        dst.UnlockBits(dd);
        return dst;
    }

    static void HsvToRgb(double h, double s, double v, out byte R, out byte G, out byte B)
    {
        double r, g, b;
        if (s <= 0) { r = g = b = v; }
        else
        {
            double hh = (h % 1.0) * 6.0;
            int i = (int)Math.Floor(hh);
            double f = hh - i;
            double p = v * (1 - s);
            double q = v * (1 - s * f);
            double t = v * (1 - s * (1 - f));
            switch (((i % 6) + 6) % 6)
            {
                case 0: r = v; g = t; b = p; break;
                case 1: r = q; g = v; b = p; break;
                case 2: r = p; g = v; b = t; break;
                case 3: r = p; g = q; b = v; break;
                case 4: r = t; g = p; b = v; break;
                default: r = v; g = p; b = q; break;
            }
        }
        R = (byte)Math.Round(Math.Min(1, Math.Max(0, r)) * 255);
        G = (byte)Math.Round(Math.Min(1, Math.Max(0, g)) * 255);
        B = (byte)Math.Round(Math.Min(1, Math.Max(0, b)) * 255);
    }
}
'@

[WexIcons]::GoldHueDeg = $GoldHue
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function New-RoundedRectPath([System.Drawing.RectangleF]$rect, [double]$radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $radius
  $path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
  $path.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
  $path.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
  $path.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Compose-Master([int]$size, [System.Drawing.Bitmap]$logo, [System.Drawing.Rectangle]$bounds, [System.Drawing.Color]$bg) {
  $canvas = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gr = [System.Drawing.Graphics]::FromImage($canvas)
  $gr.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gr.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gr.Clear([System.Drawing.Color]::Transparent)

  $m = [double]($size * $Margin)
  $inner = $size - 2 * $m
  $square = New-Object System.Drawing.RectangleF($m, $m, $inner, $inner)
  $path = New-RoundedRectPath $square ([double]($inner * $CornerRadius))
  $brush = New-Object System.Drawing.SolidBrush($bg)
  $gr.FillPath($brush, $path)

  $box = $inner * $LogoScale
  $scale = [Math]::Min($box / $bounds.Width, $box / $bounds.Height)
  $dw = [double]($bounds.Width * $scale)
  $dh = [double]($bounds.Height * $scale)
  $dx = ($size - $dw) / 2
  $dy = ($size - $dh) / 2
  $dest = New-Object System.Drawing.RectangleF($dx, $dy, $dw, $dh)
  $logoCrop = $logo.Clone($bounds, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gr.DrawImage($logoCrop, $dest)
  $logoCrop.Dispose()

  $brush.Dispose(); $path.Dispose(); $gr.Dispose()
  return $canvas
}

function Resize([System.Drawing.Bitmap]$src, [int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gr = [System.Drawing.Graphics]::FromImage($bmp)
  $gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gr.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gr.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $gr.DrawImage($src, 0, 0, $size, $size)
  $gr.Dispose()
  return $bmp
}

# ---------------------------------------------------------------- color source
if ($Master -ne '') {
  $resolved = (Resolve-Path -LiteralPath $Master).Path
  if (-not (Test-Path -LiteralPath $resolved)) { throw "Master not found: $Master" }
  $loaded = [System.Drawing.Bitmap]::FromFile($resolved)
  $colorSrc = New-Object System.Drawing.Bitmap($loaded.Width, $loaded.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($colorSrc)
  $g.DrawImage($loaded, 0, 0)
  $g.Dispose()
  $loaded.Dispose()
  Write-Output "Master: $resolved ($($colorSrc.Width)x$($colorSrc.Height))"
}
else {
  if (-not (Test-Path -LiteralPath $ExePath)) { throw "File not found: $ExePath" }
  $h = New-Object IntPtr[] 1
  $id = New-Object IntPtr[] 1
  $n = [WexIconExtract]::PrivateExtractIcons($ExePath, 0, 256, 256, $h, $id, 1, 0)
  if ($n -eq 0 -or $h[0] -eq [IntPtr]::Zero) { throw "Failed to extract icon from $ExePath" }
  $hicon = [System.Drawing.Icon]::FromHandle($h[0])
  $srcBmp = $hicon.ToBitmap()
  [WexIconExtract]::DestroyIcon($h[0]) | Out-Null

  $src = New-Object System.Drawing.Bitmap($srcBmp.Width, $srcBmp.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($src)
  $g.DrawImage($srcBmp, 0, 0)
  $g.Dispose()

  $logo = [WexIcons]::LogoLayer($src, $LogoRadius)
  $bounds = [WexIcons]::ForegroundBounds($logo)
  $black = [System.Drawing.Color]::FromArgb(255, 14, 14, 16)
  $colorSrc = Compose-Master $MasterSize $logo $bounds $black
  Write-Output "Source: $ExePath, logo bbox $($bounds.Width)x$($bounds.Height)"

  $masterDir = Split-Path $MasterOut -Parent
  New-Item -ItemType Directory -Force -Path $masterDir | Out-Null
  $colorSrc.Save($MasterOut, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output "Master written: $MasterOut"
}

# ---------------------------------------------------------------- outputs
$greySrc = [WexIcons]::ToGreyFromComposed($colorSrc)

Write-Output "Colored (enabled):"
foreach ($s in 16, 32, 48, 128) { $b = Resize $colorSrc $s; $b.Save((Join-Path $OutDir "icon-$s.png"), [System.Drawing.Imaging.ImageFormat]::Png); Write-Output "  icon-$s.png"; $b.Dispose() }
Write-Output "Grey (disabled):"
foreach ($s in 16, 32, 48, 128) { $b = Resize $greySrc $s; $b.Save((Join-Path $OutDir "off-$s.png"), [System.Drawing.Imaging.ImageFormat]::Png); Write-Output "  off-$s.png"; $b.Dispose() }
Write-Output "Done."
