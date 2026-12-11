[CmdletBinding()]
param([Parameter(Position=0)][string]$Command="help")
$ErrorActionPreference="Stop"
$Root=(Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Data=Join-Path $Root "data"; $Logs=Join-Path $Root "logs"; $State=Join-Path $env:LOCALAPPDATA "Aster"
$PidFile=Join-Path $State "aster.pid"; $OutLog=Join-Path $Logs "aster.out.log"; $ErrLog=Join-Path $Logs "aster.err.log"
$Node=Join-Path $Root "runtime\node.exe"
if (Test-Path (Join-Path $Root "runtime")) { $env:PATH=(Join-Path $Root "runtime")+";"+$env:PATH }
if (!(Test-Path $Node)) { $nodeCommand=Get-Command node -ErrorAction SilentlyContinue; if($nodeCommand){$Node=$nodeCommand.Source}else{$Node=$null} }
function Assert-Node {
  if (!$Node -or !(Test-Path $Node)) { throw "Node.js 22.13+ is required. Install Node.js LTS or use the packaged Windows build." }
  $version=(& $Node --version).Trim().TrimStart("v")
  if ([version]$version -lt [version]"22.13") { throw "Node.js 22.13+ is required; found $version." }
}
function Get-AsterProcess {
  if (!(Test-Path $PidFile)) { return $null }
  $raw=(Get-Content $PidFile -Raw -ErrorAction SilentlyContinue).Trim(); $processId=0
  if (![int]::TryParse($raw,[ref]$processId)) { Remove-Item $PidFile -Force -ErrorAction SilentlyContinue; return $null }
  $p=Get-CimInstance Win32_Process -Filter "ProcessId = $processId" -ErrorAction SilentlyContinue
  if (!$p -or !$p.CommandLine -or $p.CommandLine -notmatch [regex]::Escape((Join-Path $Root "src\index.js"))) { Remove-Item $PidFile -Force -ErrorAction SilentlyContinue; return $null }
  return $p
}
function Set-PrivateDirectory([string]$Path) {
  $acl=Get-Acl $Path
  $acl.SetAccessRuleProtection($true,$false)
  foreach($entry in @($acl.Access)){[void]$acl.RemoveAccessRuleSpecific($entry)}
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name
  $rule=New-Object Security.AccessControl.FileSystemAccessRule($identity,"FullControl","ContainerInherit,ObjectInherit","None","Allow")
  $acl.SetAccessRule($rule)
  Set-Acl -Path $Path -AclObject $acl
}
function Set-PrivateFile([string]$Path) {
  $acl=Get-Acl $Path
  $acl.SetAccessRuleProtection($true,$false)
  foreach($entry in @($acl.Access)){[void]$acl.RemoveAccessRuleSpecific($entry)}
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name
  $rule=New-Object Security.AccessControl.FileSystemAccessRule($identity,"FullControl","Allow")
  $acl.SetAccessRule($rule)
  Set-Acl -Path $Path -AclObject $acl
}
function Setup-Aster {
  Assert-Node
  Write-Host "Aster Windows setup" -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $Data,$Logs,$State | Out-Null
  Set-PrivateDirectory $Data
  Set-PrivateDirectory $Logs
  $envPath=Join-Path $Root ".env"
  $writeConfig=$true
  if (Test-Path $envPath) {
    if ((Read-Host ".env already exists. Replace it? (y/N)") -notmatch '^(y|yes)$') {
      $writeConfig=$false
      Write-Host "Existing .env preserved."
    }
  }
  if ($writeConfig) {
    $appId=Read-Host "Discord Application ID"
    if ($appId -notmatch '^\d{17,20}$') { throw "Application ID must be a 17–20 digit Discord ID." }
    $secure=Read-Host "Discord bot token (hidden input)" -AsSecureString
    $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {$token=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
    if ([string]::IsNullOrWhiteSpace($token)) {throw "A bot token is required."}
    @("DISCORD_APPLICATION_ID=$appId","DISCORD_TOKEN=$token","LOG_LEVEL=info") | Set-Content -Path $envPath -Encoding UTF8
    $token=$null
  }
  Set-PrivateFile $envPath
  if (!(Test-Path (Join-Path $Root "node_modules"))) {
    if (!(Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw "npm is not available. Install Node.js LTS or use the complete packaged build." }
    Push-Location $Root
    try {npm.cmd install; if($LASTEXITCODE -ne 0){throw "npm install failed."}} finally {Pop-Location}
  } else { Write-Host "Production dependencies are already present; skipping installation." }
  Write-Host "Setup complete. Run Aster.cmd start."
}
function Start-Aster {
  if (Get-AsterProcess) {Write-Host "Aster is already running."; return}
  if (!(Test-Path (Join-Path $Root ".env"))) {throw "Missing .env. Run Aster.cmd setup first."}
  if (!(Test-Path (Join-Path $Root "node_modules"))) {throw "Dependencies missing. Run Aster.cmd update first."}
  Assert-Node; New-Item -ItemType Directory -Force -Path $Logs,$State,(Join-Path $Root 'Memory') | Out-Null
  Set-PrivateDirectory (Join-Path $Root 'Memory')
  $p=Start-Process -FilePath $Node -ArgumentList @('"' + (Join-Path $Root "src\index.js") + '"' ) -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
  Set-Content -Path $PidFile -Value $p.Id -NoNewline
  Start-Sleep -Seconds 2
  if ($p.HasExited) {Remove-Item $PidFile -Force -ErrorAction SilentlyContinue; Get-Content $ErrLog -Tail 30 -ErrorAction SilentlyContinue; throw "Aster exited during startup. See logs."}
  Write-Host "Aster started (PID $($p.Id)). Dashboard: http://127.0.0.1:8787"
}
function Stop-Aster {
  $p=Get-AsterProcess
  if (!$p) {Write-Host "Aster is not running."; return}
  Stop-Process -Id $p.ProcessId
  $deadline=(Get-Date).AddSeconds(15)
  do {Start-Sleep -Milliseconds 300; $still=Get-CimInstance Win32_Process -Filter "ProcessId = $($p.ProcessId)" -ErrorAction SilentlyContinue} while($still -and (Get-Date) -lt $deadline)
  if($still){throw "Aster did not stop within 15 seconds; no forced termination was attempted."}
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue; Write-Host "Aster stopped."
}
function Update-Aster {
  if (!(Get-Command git -ErrorAction SilentlyContinue)) {throw "Git for Windows is required for source updates."}
  $wasRunning=[bool](Get-AsterProcess); if($wasRunning){Stop-Aster}
  Push-Location $Root
  try {
    git pull --ff-only origin main; if($LASTEXITCODE -ne 0){throw "Git update failed. Resolve local changes before retrying."}
    Assert-Node; npm.cmd install; if($LASTEXITCODE -ne 0){throw "npm install failed."}
    npm.cmd test; if($LASTEXITCODE -ne 0){throw "Tests failed; Aster remains stopped."}
  } finally {Pop-Location}
  if($wasRunning){Start-Aster}; Write-Host "Update complete."
}
function Backup-Aster {
  $dest=Join-Path ([Environment]::GetFolderPath("MyDocuments")) "Aster-Backups"
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  $archive=Join-Path $dest ("Aster-backup-"+(Get-Date -Format "yyyyMMdd-HHmmss")+".zip")
  $temp=$archive -replace "\.zip$",".tmp.zip"
  $items=Get-ChildItem -Force $Root | Where-Object {$_.Name -notin @(".git","node_modules","logs","runtime","artifacts")}
  Compress-Archive -Path $items.FullName -DestinationPath $temp -CompressionLevel Optimal
  if(!(Test-Path $temp) -or (Get-Item $temp).Length -lt 1024){Remove-Item $temp -Force -ErrorAction SilentlyContinue;throw "Backup verification failed."}
  Move-Item $temp $archive
  Write-Warning "Backup includes Memory, message transcripts, .env and API credentials. Keep it private."
  Write-Host "Verified backup: $archive"
}
function Show-Help {
  Write-Host "Aster Windows commands:"
  Write-Host "  Aster.cmd setup | update | run | start | stop | restart | status"
  Write-Host "  Aster.cmd deploy | api-docs | dashboard | memory-workspace | logs | backup | memory | doctor | check | shortcuts | mcp | companion | install"
  Write-Host "PowerShell: .\windows\aster.ps1 <command>"
}
try {
  switch($Command.ToLowerInvariant()) {
    {$_ -in @("help","-h","--help")} {Show-Help}
    "setup" {Setup-Aster}
    "install" { & (Join-Path $Root "scripts\install-windows.ps1") }
    "check" { Assert-Node; Push-Location $Root; try { & $Node "scripts/check.js"; if($LASTEXITCODE -ne 0){throw "Syntax checks failed."}; & $Node "--test"; if($LASTEXITCODE -ne 0){throw "Automated tests failed."} } finally { Pop-Location } }
    "shortcuts" { Show-Help; Write-Host "  Ctrl+1 Dashboard | Ctrl+2 Memory Workspace | Ctrl+3 Status | Ctrl+4 Logs | Ctrl+5 Pending approvals" }
    "update" {Update-Aster}
    "deploy" {Assert-Node;Push-Location $Root;try{& $Node "src/deploy-commands.js";if($LASTEXITCODE -ne 0){throw "Discord slash-command deployment failed."}}finally{Pop-Location}}
    "api-docs" {Start-Process "http://127.0.0.1:8788/docs"}
    "start" {Start-Aster}
    "run" {Start-Aster}
    "stop" {Stop-Aster}
    "restart" {Stop-Aster;Start-Aster}
    "status" {$p=Get-AsterProcess;if($p){Write-Host "Aster running (PID $($p.ProcessId))." -ForegroundColor Green}else{Write-Host "Aster stopped."};Write-Host "Dashboard http://127.0.0.1:8787 | REST API http://127.0.0.1:8788"}
    "dashboard" {Start-Process "http://127.0.0.1:8787"}
    "memory-workspace" {Start-Process "http://127.0.0.1:8787/#memory"}
    "logs" {if(Test-Path $OutLog){Get-Content $OutLog -Wait}else{Write-Host "No logs yet."}}
    "backup" {Backup-Aster}
    "memory" {Assert-Node;Push-Location $Root;try{& $Node "scripts/aster-memory.js" @args;if($LASTEXITCODE -ne 0){throw "Memory command failed."}}finally{Pop-Location}}
    {$_ -in @("doctor","diagnose")} {try{Assert-Node;Write-Host "Node OK ($(& $Node --version))"}catch{Write-Warning $_};Write-Host "Project: $Root";Write-Host ".env: $(if(Test-Path (Join-Path $Root '.env')){'present'}else{'missing'})";Write-Host "Dependencies: $(if(Test-Path (Join-Path $Root 'node_modules')){'present'}else{'missing'})";Write-Host "API/dashboard are loopback-only."}
    "mcp" {Assert-Node;if(!(Test-Path (Join-Path $Data "api-credentials.json"))){throw "Start Aster once to initialise MCP credentials."};Push-Location $Root;try{& $Node "src/mcp-server.js"}finally{Pop-Location}}
    "companion" {$exe=Join-Path $Root "Aster.exe";if(Test-Path $exe){Start-Process $exe}else{Start-Process "http://127.0.0.1:8787"}}
    default {throw "Unknown command '$Command'. Run Aster.cmd help."}
  }
} catch {Write-Error $_;exit 1}
