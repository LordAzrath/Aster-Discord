[CmdletBinding()]
param(
  [string]$InstallDirectory = (Join-Path $env:LOCALAPPDATA "Programs\\Aster"),
  [switch]$NoDesktopShortcut
)
$ErrorActionPreference = "Stop"
$repo = "LordAzrath/Aster-Discord"
$release = Invoke-RestMethod -Headers @{ "User-Agent" = "Aster-Windows-Installer" } -Uri "https://api.github.com/repos/$repo/releases/latest"
$asset = $release.assets | Where-Object { $_.name -eq "Aster-Windows-x64.zip" } | Select-Object -First 1
if (!$asset) { throw "The latest GitHub Release does not contain Aster-Windows-x64.zip. Try again after the Windows release workflow finishes." }
$temp = Join-Path ([IO.Path]::GetTempPath()) ("aster-install-" + [guid]::NewGuid().ToString("N"))
$zip = Join-Path $temp "Aster-Windows-x64.zip"
$stage = Join-Path $temp "package"
New-Item -ItemType Directory -Force -Path $stage | Out-Null
try {
  Invoke-WebRequest -Headers @{ "User-Agent" = "Aster-Windows-Installer" } -Uri $asset.browser_download_url -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $stage -Force
  if (!(Test-Path (Join-Path $stage "Aster.exe")) -or !(Test-Path (Join-Path $stage "Aster.cmd"))) { throw "The downloaded package is incomplete." }
  New-Item -ItemType Directory -Force -Path $InstallDirectory | Out-Null
  Get-ChildItem -Force $stage | Where-Object { $_.Name -notin @(".env","data","logs","Memory") } | ForEach-Object {
    $destination = Join-Path $InstallDirectory $_.Name
    if ($_.PSIsContainer) { Copy-Item -LiteralPath $_.FullName -Destination $destination -Recurse -Force }
    else { Copy-Item -LiteralPath $_.FullName -Destination $destination -Force }
  }
  $userPath = [Environment]::GetEnvironmentVariable("Path","User")
  $entries = @($userPath -split ";" | Where-Object { $_ })
  if ($InstallDirectory -notin $entries) { [Environment]::SetEnvironmentVariable("Path", (($entries + $InstallDirectory) -join ";"), "User") }
  $shell = New-Object -ComObject WScript.Shell
  $startMenu = Join-Path ([Environment]::GetFolderPath("Programs")) "Aster"
  New-Item -ItemType Directory -Force -Path $startMenu | Out-Null
  $shortcut = $shell.CreateShortcut((Join-Path $startMenu "Aster Companion.lnk"))
  $shortcut.TargetPath = Join-Path $InstallDirectory "Aster.exe"
  $shortcut.WorkingDirectory = $InstallDirectory
  $shortcut.Description = "Aster Windows Companion"
  $shortcut.Save()
  if (!$NoDesktopShortcut) {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $shortcut = $shell.CreateShortcut((Join-Path $desktop "Aster Companion.lnk"))
    $shortcut.TargetPath = Join-Path $InstallDirectory "Aster.exe"
    $shortcut.WorkingDirectory = $InstallDirectory
    $shortcut.Description = "Aster Windows Companion"
    $shortcut.Save()
  }
  Write-Host "Aster $($release.tag_name) installed to $InstallDirectory" -ForegroundColor Green
  Write-Host "Open a new terminal, then run: Aster.cmd setup"
  Write-Host "Launch from Start Menu: Aster Companion"
} finally {
  Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
