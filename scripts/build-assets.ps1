# Turns the raw Poly Haven downloads (assets-src/polyhaven, see fetch-polyhaven.ps1) into the
# files the game loads (public/models, public/textures): glTF and bin copied as they are,
# JPEG textures resized for phones and re-encoded.
# Usage: pwsh scripts/build-assets.ps1
param(
  [string]$Src = (Join-Path $PSScriptRoot '..\assets-src\polyhaven'),
  [string]$Out = (Join-Path $PSScriptRoot '..\public')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

# small floating props are never seen up close for long: 512 px is plenty
$models = @{ plastic_crate_03 = 512; plastic_jerrycan = 512; plastic_bottle_gallon = 512; Barrel_02 = 512; wooden_crate_02 = 512; lifebuoy = 512; fish_knife = 1024 }
$textures = @{ weathered_planks = 1024; bark_willow = 1024; rusty_metal = 1024 }

$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }

function Convert-Jpeg([string]$from, [string]$to, [int]$size) {
  $img = [System.Drawing.Image]::FromFile($from)
  try {
    $w = [math]::Min($size, $img.Width); $h = [math]::Round($img.Height * $w / $img.Width)
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $attr = New-Object System.Drawing.Imaging.ImageAttributes
    $attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)   # no dark seams at the edges
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $w, $h), 0, 0, $img.Width, $img.Height, [System.Drawing.GraphicsUnit]::Pixel, $attr)
    $g.Dispose()
    $q = if ($from -match '_nor_') { 90 } else { 82 }   # normal maps band easily
    $p = New-Object System.Drawing.Imaging.EncoderParameters 1
    $p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$q)
    New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
    $bmp.Save($to, $jpeg, $p)
    $bmp.Dispose()
  } finally { $img.Dispose() }
}

foreach ($id in $models.Keys) {
  $dir = (Resolve-Path (Join-Path $Src $id)).Path; $dst = Join-Path $Out "models\$id"
  Get-ChildItem $dir -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($dir.Length + 1)
    $to = Join-Path $dst $rel
    if ($_.Extension -eq '.jpg') { Convert-Jpeg $_.FullName $to $models[$id] }
    else { New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null; Copy-Item $_.FullName $to -Force }
  }
}
foreach ($id in $textures.Keys) {
  Get-ChildItem (Join-Path $Src $id) -Filter *.jpg | ForEach-Object { Convert-Jpeg $_.FullName (Join-Path $Out "textures\$id\$($_.Name)") $textures[$id] }
}
# the shark (Sketchfab, CC-BY 4.0): downloaded by hand as a glTF zip and unpacked into
# assets-src/shark/raw; its 4096 px skin is plenty at 2048 on a phone
$shark = Join-Path $PSScriptRoot '..\assets-src\shark\raw'
if (Test-Path $shark) {
  $shark = (Resolve-Path $shark).Path; $dst = Join-Path $Out 'models\shark'
  Get-ChildItem $shark -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($shark.Length + 1)
    if ($rel -eq 'license.txt') { Copy-Item $_.FullName (Join-Path $Out 'licenses\shark-LICENSE.txt') -Force; return }
    $to = Join-Path $dst $rel
    if ($_.Extension -in '.jpg', '.jpeg') { Convert-Jpeg $_.FullName $to 2048 }
    else { New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null; Copy-Item $_.FullName $to -Force }
  }
}
$files = Get-ChildItem (Join-Path $Out 'models'), (Join-Path $Out 'textures') -Recurse -File
"{0} files, {1:N1} MB" -f $files.Count, (($files | Measure-Object Length -Sum).Sum / 1MB)
