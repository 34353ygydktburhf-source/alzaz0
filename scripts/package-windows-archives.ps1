$ErrorActionPreference = "Stop"

$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$package = Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json
$builderConfig = Get-Content (Join-Path $root "electron-builder.yml") -Raw
$productNameMatch = [regex]::Match($builderConfig, "(?m)^productName:\s*(.+?)\s*$")

if (-not $productNameMatch.Success) {
  throw "Could not read productName from electron-builder.yml."
}

$productName = $productNameMatch.Groups[1].Value.Trim().Trim("'`"")
$version = $package.version
$releaseDir = Join-Path $root "release"
$installerName = "$productName Setup $version.exe"
$installer = Join-Path $releaseDir $installerName
$installerArchive = Join-Path $releaseDir "$productName Setup $version-win.zip"
$temporaryArchive = Join-Path $env:TEMP "$productName Setup $version-$([guid]::NewGuid().ToString('N')).zip"

if (-not (Test-Path -LiteralPath $installer -PathType Leaf)) {
  throw "Windows installer was not produced: $installer"
}

try {
  Compress-Archive -LiteralPath $installer -DestinationPath $temporaryArchive -CompressionLevel Optimal
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::OpenRead($temporaryArchive)
  try {
    if ($archive.Entries.Count -ne 1 -or $archive.Entries[0].Name -ne $installerName) {
      throw "Installer ZIP does not contain exactly the expected setup executable."
    }
  } finally {
    $archive.Dispose()
  }

  if (Test-Path -LiteralPath $installerArchive) {
    Remove-Item -LiteralPath $installerArchive
  }
  Move-Item -LiteralPath $temporaryArchive -Destination $installerArchive

  $finalArchivePath = [System.IO.Path]::GetFullPath($installerArchive)
  foreach ($entry in Get-ChildItem -LiteralPath $releaseDir -Force) {
    if ([System.IO.Path]::GetFullPath($entry.FullName) -eq $finalArchivePath) {
      continue
    }

    if ($entry.PSIsContainer) {
      if ($entry.Name -ne "win-unpacked") {
        throw "Unexpected directory in release output: $($entry.FullName)"
      }
      Remove-Item -LiteralPath $entry.FullName -Recurse -Force
    } else {
      Remove-Item -LiteralPath $entry.FullName -Force
    }
  }
} finally {
  if (Test-Path -LiteralPath $temporaryArchive) {
    Remove-Item -LiteralPath $temporaryArchive -Force
  }
}
