Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$iconDir = Join-Path $root 'assets\icons'
New-Item -ItemType Directory -Force -Path $iconDir | Out-Null

$forest = [System.Drawing.Color]::FromArgb(41, 69, 56)
$gold = [System.Drawing.Color]::FromArgb(185, 154, 101)
$cream = [System.Drawing.Color]::FromArgb(244, 240, 229)

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Draw-Icon([int]$size, [string]$outPath, [string]$style) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $radius = if ($style -eq 'rounded') { $size * 0.22 } else { 0 }
  if ($style -eq 'rounded') {
    $path = New-RoundedPath 0 0 $size $size $radius
    $bg = New-Object System.Drawing.SolidBrush($forest)
    $g.FillPath($bg, $path)
    $bg.Dispose(); $path.Dispose()
  } else {
    $g.Clear($forest)
  }

  # Inset gold keyline for the premium monogram look.
  if ($style -ne 'maskable' -or $size -ge 180) {
    $inset = [Math]::Max(2, $size * 0.055)
    $kRadius = if ($style -eq 'rounded') { $size * 0.16 } else { $size * 0.13 }
    $kp = New-RoundedPath $inset $inset ($size - $inset * 2) ($size - $inset * 2) $kRadius
    $kAlpha = if ($style -eq 'maskable') { 110 } else { 150 }
    $kPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb($kAlpha, 185, 154, 101)), ([Math]::Max(1, $size * 0.014))
    $g.DrawPath($kPen, $kp)
    $kPen.Dispose(); $kp.Dispose()
  }

  # N monogram pulled from the serif NARIUS wordmark: warm cream letter on
  # forest green, with the gold rule that sits under the wordmark in the logo.
  $contentScale = if ($style -eq 'maskable') { 0.76 } else { 1.0 }
  $fontSize = [Math]::Max(6, $size * 0.62 * $contentScale)
  $fontFamily = 'Georgia'
  try {
    $font = New-Object System.Drawing.Font($fontFamily, $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  } catch {
    $fontFamily = 'Times New Roman'
    $font = New-Object System.Drawing.Font($fontFamily, $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  }
  $creamBrush = New-Object System.Drawing.SolidBrush($cream)
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = [System.Drawing.StringAlignment]::Center
  $fmt.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textTop = $size * 0.02
  $textRect = New-Object System.Drawing.RectangleF(0, $textTop, $size, $size * 0.78)
  $g.DrawString('N', $font, $creamBrush, $textRect, $fmt)

  $barW = $size * 0.28 * $contentScale
  $barH = [Math]::Max(1.5, $size * 0.032)
  $barX = ($size - $barW) / 2.0
  $barY = $size * 0.775
  $goldBrush = New-Object System.Drawing.SolidBrush($gold)
  $g.FillRectangle($goldBrush, $barX, $barY, $barW, $barH)

  $goldBrush.Dispose(); $creamBrush.Dispose(); $fmt.Dispose(); $font.Dispose()

  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

Draw-Icon 32 (Join-Path $iconDir 'favicon-32.png') 'rounded'
Draw-Icon 180 (Join-Path $iconDir 'apple-touch-icon.png') 'maskable'
Draw-Icon 192 (Join-Path $iconDir 'icon-192.png') 'rounded'
Draw-Icon 512 (Join-Path $iconDir 'icon-512.png') 'rounded'
Draw-Icon 512 (Join-Path $iconDir 'icon-maskable-512.png') 'maskable'

# Multi-resolution favicon.ico embedding PNG frames (16, 32, 48).
$sizes = @(16, 32, 48)
$frames = @()
foreach ($sz in $sizes) {
  $tmp = Join-Path $env:TEMP ("narius-ico-$sz.png")
  Draw-Icon $sz $tmp 'rounded'
  $frames += [System.IO.File]::ReadAllBytes($tmp)
  Remove-Item $tmp -Force
}

$out = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($out)
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$sizes.Count)
$offset = 6 + (16 * $sizes.Count)
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $sz = $sizes[$i]
  $bw.Write([byte]$sz); $bw.Write([byte]$sz)
  $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32)
  $bw.Write([UInt32]$frames[$i].Length)
  $bw.Write([UInt32]$offset)
  $offset += $frames[$i].Length
}
foreach ($frame in $frames) { $bw.Write($frame) }
$bw.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $root 'favicon.ico'), $out.ToArray())
$bw.Dispose(); $out.Dispose()

Write-Output 'Icons generated.'
Get-ChildItem $iconDir | Select-Object Length, Name
Get-Item (Join-Path $root 'favicon.ico') | Select-Object Length, Name
