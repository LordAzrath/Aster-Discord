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
  # Install the shared command registry as native Windows command shims.
  $registryPath = Join-Path $InstallDirectory "scripts\aster-command-map.json"
  if (Test-Path $registryPath) {
    $registry = Get-Content -LiteralPath $registryPath -Raw | ConvertFrom-Json
    $names = @{}
    foreach ($entry in $registry.commands) {
      $canonical = [string]$entry.command
      foreach ($alias in @($canonical) + @($entry.synonyms)) {
        $fileName = ($alias -replace '[^A-Za-z0-9]', '')
        if (![string]::IsNullOrWhiteSpace($fileName)) { $names[$fileName] = if ($fileName -ieq "setup") { "setup" } else { $canonical } }
      }
      foreach ($orientation in $entry.orientations) {
        $firstWord = ([string]$orientation -split '\s+')[0]
        $prefixName = ($firstWord -replace '[^A-Za-z0-9]', '')
        if (![string]::IsNullOrWhiteSpace($prefixName) -and !$names.ContainsKey($prefixName)) { $names[$prefixName] = $firstWord }
      }
    }
    foreach ($name in $names.Keys) {
      $canonical = $names[$name]
      $shim = "@echo off" + "`r`n" + "call `"%~dp0Aster.cmd`" $canonical %*" + "`r`n" + "exit /b %ERRORLEVEL%" + "`r`n"
      Set-Content -LiteralPath (Join-Path $InstallDirectory ($name + ".cmd")) -Value $shim -Encoding ASCII
      Set-Content -LiteralPath (Join-Path $InstallDirectory ("Aster" + $name + ".cmd")) -Value $shim -Encoding ASCII
    }
  }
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
  $commandsFolder = Join-Path $startMenu "Commands"
  New-Item -ItemType Directory -Force -Path $commandsFolder | Out-Null
  foreach ($entry in @(
    @{Name="Open";Command="open"},@{Name="Update";Command="update"},@{Name="Update App";Command="update-app"},
    @{Name="Run";Command="run"},@{Name="Start";Command="start"},@{Name="Stop";Command="stop"},
    @{Name="Restart";Command="restart"},@{Name="Status";Command="status"},@{Name="Logs";Command="logs"},
    @{Name="Dashboard";Command="dashboard"},@{Name="Diagnose";Command="diagnose"},@{Name="Check";Command="check"},
    @{Name="Backup";Command="backup"},@{Name="Shortcuts";Command="shortcuts"},@{Name="Work";Tab="Work"},@{Name="Code";Tab="Code"}
  )) {
    $link = $shell.CreateShortcut((Join-Path $commandsFolder ($entry.Name + ".lnk")))
    $link.TargetPath = if ($entry.Tab) { Join-Path $InstallDirectory "Aster.exe" } else { Join-Path $InstallDirectory "Aster.cmd" }
    $link.Arguments = if ($entry.Tab) { "--tab " + $entry.Tab } else { $entry.Command }
    $link.WorkingDirectory = $InstallDirectory
    $link.Description = "Aster " + $entry.Name
    $link.Save()
  }
  Write-Host "Open a new terminal, then run: Aster.cmd setup"
  Write-Host "Aster command shims and Start Menu shortcuts are installed for the shared command registry."
  Write-Host "Launch from Start Menu: Aster Companion"
} finally {
  Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
