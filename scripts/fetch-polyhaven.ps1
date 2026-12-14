# Downloads the CC0 Poly Haven assets the game uses (1k originals) into assets-src/polyhaven/<id>/.
# Every file is checked against the md5 the Poly Haven API publishes; existing good files are skipped.
# Usage: pwsh scripts/fetch-polyhaven.ps1 [-Root <folder>]
param([string]$Root = (Join-Path $PSScriptRoot '..\assets-src\polyhaven'))
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$h = @{ 'User-Agent' = 'asset-fetch/1.0' }

$models = 'plastic_crate_03', 'plastic_jerrycan', 'plastic_bottle_gallon', 'Barrel_02', 'wooden_crate_02', 'lifebuoy', 'fish_knife'
$textures = 'weathered_planks', 'bark_willow', 'rusty_metal'

function Save-Checked([string]$url, [string]$dir, [string]$rel, [string]$md5) {
  # names come from the API: refuse anything that could leave the asset folder
  if ($rel -match '(^|[\\/])\.\.([\\/]|$)' -or [IO.Path]::IsPathRooted($rel)) { throw "unsafe path: $rel" }
  $dest = Join-Path $dir $rel
  New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
  if ((Test-Path $dest) -and (Get-FileHash $dest -Algorithm MD5).Hash -eq $md5.ToUpper()) { return 0 }
  Invoke-WebRequest $url -OutFile $dest -Headers $h -UseBasicParsing
  if ((Get-FileHash $dest -Algorithm MD5).Hash -ne $md5.ToUpper()) { Remove-Item $dest; throw "md5 mismatch: $rel" }
  (Get-Item $dest).Length
}

$total = 0
foreach ($id in $models) {
  $g = (Invoke-RestMethod "https://api.polyhaven.com/files/$id" -Headers $h).gltf.'1k'.gltf
  $dir = Join-Path $Root $id
  $total += Save-Checked $g.url $dir ([IO.Path]::GetFileName(([uri]$g.url).AbsolutePath)) $g.md5
  foreach ($p in $g.include.PSObject.Properties) { $total += Save-Checked $p.Value.url $dir $p.Name $p.Value.md5 }
  "model   $id"
}
foreach ($id in $textures) {
  $f = Invoke-RestMethod "https://api.polyhaven.com/files/$id" -Headers $h
  $dir = Join-Path $Root $id
  foreach ($m in 'Diffuse', 'nor_gl', 'arm') {
    $j = $f.$m.'1k'.jpg
    $total += Save-Checked $j.url $dir ([IO.Path]::GetFileName(([uri]$j.url).AbsolutePath)) $j.md5
  }
  "texture $id"
}
"downloaded {0:N1} MB" -f ($total / 1MB)
