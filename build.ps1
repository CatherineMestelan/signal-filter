# Builds docs/signal-filter.zip: the extension plus INSTALL.txt, nothing else.
# (docs/ is the website that GitHub Pages publishes.)
# Tests, the README and this script stay out of the download.
# Usage (from this folder):  powershell -ExecutionPolicy Bypass -File build.ps1
#
# Entries are written with "/" separators so the zip unpacks correctly on
# macOS too (Compress-Archive in Windows PowerShell 5.1 writes "\").

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = $PSScriptRoot
$out  = Join-Path $root 'docs\signal-filter.zip'
$include = @('manifest.json', 'INSTALL.txt', 'src', 'popup')

New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
if (Test-Path $out) { Remove-Item $out -Force }

$zip = [System.IO.Compression.ZipFile]::Open($out, 'Create')
try {
  foreach ($item in $include) {
    $path = Join-Path $root $item
    $files = if (Test-Path $path -PathType Container) { Get-ChildItem $path -Recurse -File } else { Get-Item $path }
    foreach ($f in $files) {
      $rel = $f.FullName.Substring($root.Length + 1).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, "signal-filter/$rel") | Out-Null
    }
  }
} finally {
  $zip.Dispose()
}

$version = (Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json).version
Write-Output "Built $out (version $version)"
