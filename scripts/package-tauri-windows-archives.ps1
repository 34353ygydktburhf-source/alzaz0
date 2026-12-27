$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$package = Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json
$version = $package.version
$nsisDir = Join-Path $root "src-tauri\target\release\bundle\nsis"
$installer = Get-ChildItem -LiteralPath $nsisDir -Filter "*-setup.exe" -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $installer) {
  throw "Tauri did not produce a Windows NSIS setup executable in $nsisDir."
}

$releaseDir = Join-Path $root "release"
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
$installerCopy = Join-Path $releaseDir "LIV Cashier Setup $version.exe"
$zipPath = Join-Path $releaseDir "LIV Cashier Setup $version-win.zip"
Copy-Item -LiteralPath $installer.FullName -Destination $installerCopy -Force

$tempZip = Join-Path $env:TEMP "liv-cashier-$version-$([guid]::NewGuid().ToString('N')).zip"
try {
  Compress-Archive -LiteralPath $installerCopy -DestinationPath $tempZip -CompressionLevel Optimal
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::OpenRead($tempZip)
  try {
    if ($archive.Entries.Count -ne 1 -or $archive.Entries[0].Name -ne (Split-Path -Leaf $installerCopy)) {
      throw "The Windows ZIP archive does not contain the expected setup executable."
    }
  } finally {
    $archive.Dispose()
  }
  Move-Item -LiteralPath $tempZip -Destination $zipPath -Force
} finally {
  if (Test-Path -LiteralPath $tempZip) {
    Remove-Item -LiteralPath $tempZip -Force
  }
}

Write-Host "Prepared Windows installer: $installerCopy"
Write-Host "Prepared installer archive: $zipPath"
