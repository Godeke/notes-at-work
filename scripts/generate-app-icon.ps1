Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $projectRoot 'build'
New-Item -ItemType Directory -Force -Path $buildDir | Out-Null

$svgPath = Join-Path $buildDir 'icon.svg'
$pngPath = Join-Path $buildDir 'icon.png'
$icoPath = Join-Path $buildDir 'icon.ico'

$svg = @'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#123a5f"/>
      <stop offset="100%" stop-color="#0a1f36"/>
    </linearGradient>
    <linearGradient id="paper" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#f9fafb"/>
      <stop offset="100%" stop-color="#dde7ef"/>
    </linearGradient>
  </defs>
  <rect x="12" y="12" width="232" height="232" rx="52" fill="url(#bg)"/>
  <rect x="56" y="48" width="104" height="138" rx="18" fill="#c9d6e4" opacity="0.75"/>
  <rect x="82" y="66" width="118" height="146" rx="20" fill="url(#paper)"/>
  <rect x="104" y="102" width="74" height="10" rx="5" fill="#123a5f" opacity="0.9"/>
  <rect x="104" y="126" width="60" height="10" rx="5" fill="#123a5f" opacity="0.7"/>
  <rect x="104" y="150" width="68" height="10" rx="5" fill="#123a5f" opacity="0.5"/>
  <circle cx="178" cy="178" r="38" fill="#f97316"/>
  <path d="M161 178l12 12 23-29" fill="none" stroke="#fff7ed" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
'@

Set-Content -Path $svgPath -Value $svg -Encoding UTF8

function New-AppBitmap {
  param(
    [int]$Size
  )

  $bitmap = [System.Drawing.Bitmap]::new($Size, $Size)
  $bitmap.SetResolution(96, 96)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $scale = $Size / 256.0

  $backgroundRect = [System.Drawing.RectangleF]::new(12 * $scale, 12 * $scale, 232 * $scale, 232 * $scale)
  $backgroundPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $radius = 52 * $scale
  $diameter = $radius * 2
  $backgroundPath.AddArc($backgroundRect.X, $backgroundRect.Y, $diameter, $diameter, 180, 90)
  $backgroundPath.AddArc($backgroundRect.Right - $diameter, $backgroundRect.Y, $diameter, $diameter, 270, 90)
  $backgroundPath.AddArc($backgroundRect.Right - $diameter, $backgroundRect.Bottom - $diameter, $diameter, $diameter, 0, 90)
  $backgroundPath.AddArc($backgroundRect.X, $backgroundRect.Bottom - $diameter, $diameter, $diameter, 90, 90)
  $backgroundPath.CloseFigure()

  $backgroundBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    [System.Drawing.PointF]::new(12 * $scale, 12 * $scale),
    [System.Drawing.PointF]::new(244 * $scale, 244 * $scale),
    [System.Drawing.Color]::FromArgb(255, 18, 58, 95),
    [System.Drawing.Color]::FromArgb(255, 10, 31, 54)
  )
  $graphics.FillPath($backgroundBrush, $backgroundPath)

  $shadowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(96, 201, 214, 228))
  $shadowRect = [System.Drawing.RectangleF]::new(56 * $scale, 48 * $scale, 104 * $scale, 138 * $scale)
  $graphics.FillRoundedRectangle($shadowBrush, $shadowRect, 18 * $scale)

  $paperBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    [System.Drawing.PointF]::new(82 * $scale, 66 * $scale),
    [System.Drawing.PointF]::new(82 * $scale, 212 * $scale),
    [System.Drawing.Color]::FromArgb(255, 249, 250, 251),
    [System.Drawing.Color]::FromArgb(255, 221, 231, 239)
  )
  $paperRect = [System.Drawing.RectangleF]::new(82 * $scale, 66 * $scale, 118 * $scale, 146 * $scale)
  $graphics.FillRoundedRectangle($paperBrush, $paperRect, 20 * $scale)

  $lineBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(230, 18, 58, 95))
  $subtleLineBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(160, 18, 58, 95))
  $softLineBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(112, 18, 58, 95))
  $graphics.FillRoundedRectangle($lineBrush, [System.Drawing.RectangleF]::new(104 * $scale, 102 * $scale, 74 * $scale, 10 * $scale), 5 * $scale)
  $graphics.FillRoundedRectangle($subtleLineBrush, [System.Drawing.RectangleF]::new(104 * $scale, 126 * $scale, 60 * $scale, 10 * $scale), 5 * $scale)
  $graphics.FillRoundedRectangle($softLineBrush, [System.Drawing.RectangleF]::new(104 * $scale, 150 * $scale, 68 * $scale, 10 * $scale), 5 * $scale)

  $accentBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 249, 115, 22))
  $graphics.FillEllipse($accentBrush, 140 * $scale, 140 * $scale, 76 * $scale, 76 * $scale)

  $checkPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 255, 247, 237), 12 * $scale)
  $checkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawLines($checkPen, @(
      [System.Drawing.PointF]::new(161 * $scale, 178 * $scale),
      [System.Drawing.PointF]::new(173 * $scale, 190 * $scale),
      [System.Drawing.PointF]::new(196 * $scale, 161 * $scale)
    ))

  $graphics.Dispose()
  $backgroundBrush.Dispose()
  $shadowBrush.Dispose()
  $paperBrush.Dispose()
  $lineBrush.Dispose()
  $subtleLineBrush.Dispose()
  $softLineBrush.Dispose()
  $accentBrush.Dispose()
  $checkPen.Dispose()
  $backgroundPath.Dispose()

  return $bitmap
}

Update-TypeData -TypeName System.Drawing.Graphics -MemberType ScriptMethod -MemberName FillRoundedRectangle -Value {
  param(
    [System.Drawing.Brush]$Brush,
    [System.Drawing.RectangleF]$Rect,
    [float]$Radius
  )

  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $diameter = $Radius * 2
  $path.AddArc($Rect.X, $Rect.Y, $diameter, $diameter, 180, 90)
  $path.AddArc($Rect.Right - $diameter, $Rect.Y, $diameter, $diameter, 270, 90)
  $path.AddArc($Rect.Right - $diameter, $Rect.Bottom - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($Rect.X, $Rect.Bottom - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  $this.FillPath($Brush, $path)
  $path.Dispose()
} -Force

$mainBitmap = New-AppBitmap -Size 256
$mainBitmap.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$mainBitmap.Dispose()

$iconSizes = @(256, 128, 64, 32, 16)
$iconStreams = @()
foreach ($size in $iconSizes) {
  $bitmap = New-AppBitmap -Size $size
  $memoryStream = [System.IO.MemoryStream]::new()
  $bitmap.Save($memoryStream, [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
  $iconStreams += [PSCustomObject]@{
    Size = $size
    Data = $memoryStream.ToArray()
  }
  $memoryStream.Dispose()
}

$fileStream = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
$writer = [System.IO.BinaryWriter]::new($fileStream)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$iconStreams.Count)

$offset = 6 + ($iconStreams.Count * 16)
foreach ($icon in $iconStreams) {
  $dimension = if ($icon.Size -ge 256) { 0 } else { [byte]$icon.Size }
  $writer.Write([byte]$dimension)
  $writer.Write([byte]$dimension)
  $writer.Write([byte]0)
  $writer.Write([byte]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]32)
  $writer.Write([UInt32]$icon.Data.Length)
  $writer.Write([UInt32]$offset)
  $offset += $icon.Data.Length
}

foreach ($icon in $iconStreams) {
  $writer.Write($icon.Data)
}

$writer.Dispose()
$fileStream.Dispose()

Write-Output "Generated $svgPath"
Write-Output "Generated $pngPath"
Write-Output "Generated $icoPath"
