# Aster 1.3.3.4: chat waits up to 10 minutes, messages up to 48,000 characters, and passive tasks are serialized.
param(
  [Parameter(Position=0)]
  [ValidateSet("actions","approve","reject","agent-status","agent-chat","identity-status","identity-mode","server-profile-get","server-profile","server-profile-clear","memory-status","memory-verify","memory-optimize")]
  [string]$Command = "actions",

  [Parameter(Position=1)]
  [string]$ActionId = "",

  [Parameter(Position=2)]
  [string]$Confirmation = ""
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Store = Join-Path $env:LOCALAPPDATA "Aster"
$TokenFile = Join-Path $Store "companion-token.dpapi"
$Bootstrap = Join-Path $Root "data\api-companion-windows-bootstrap"

function Get-CompanionToken {
  New-Item -ItemType Directory -Force -Path $Store | Out-Null

  if (!(Test-Path -LiteralPath $TokenFile) -and (Test-Path -LiteralPath $Bootstrap)) {
    $plain = (Get-Content -LiteralPath $Bootstrap -Raw).Trim()
    if ($plain -notmatch '^[a-f0-9]{64}$') {
      throw "Companion bootstrap credential is invalid."
    }
    $secure = ConvertTo-SecureString $plain -AsPlainText -Force
    ConvertFrom-SecureString $secure | Set-Content -LiteralPath $TokenFile -Encoding ASCII
    Remove-Item -LiteralPath $Bootstrap -Force
    $plain = $null
  }

  if (!(Test-Path -LiteralPath $TokenFile)) {
    throw "No Windows Companion credential is saved. Start Aster once, then use Connect / Actions again."
  }

  $secure = ConvertTo-SecureString (Get-Content -LiteralPath $TokenFile -Raw).Trim()
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  }

  if ($token -notmatch '^[a-f0-9]{64}$') {
    throw "Saved Companion credential is invalid."
  }
  return $token
}

$token = Get-CompanionToken
$headers = @{ Authorization = "Bearer $token"; Accept = "application/json" }
$base = "http://127.0.0.1:8788/api/v1"

function Invoke-AsterApi([string]$Method, [string]$Path, [object]$Body = $null) {
  if ($null -eq $Body) {
    return Invoke-RestMethod -Uri ($base + $Path) -Headers $headers -Method $Method -TimeoutSec 600
  }
  $json = ConvertTo-Json -InputObject $Body -Depth 12 -Compress
  return Invoke-RestMethod -Uri ($base + $Path) -Headers $headers -Method $Method -ContentType "application/json" -Body $json -TimeoutSec 600
}

switch ($Command) {
  "actions" {
    $result = Invoke-AsterApi "GET" "/actions/pending"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  { $_ -in @("approve", "reject") } {
    if ($ActionId -notmatch '^[a-f0-9-]{36}$') {
      throw "Invalid proposal ID."
    }
    $result = Invoke-AsterApi "POST" ("/actions/" + $ActionId + "/" + $Command) @{ confirmation = $Confirmation }
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "agent-status" {
    $result = Invoke-AsterApi "GET" "/agent/status"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "agent-chat" {
    if ([string]::IsNullOrWhiteSpace($ActionId)) {
      throw "Enter a message for Aster."
    }
    if ($ActionId.Length -gt 48000) {
      throw "Private chat messages are limited to 48,000 characters."
    }
    $result = Invoke-AsterApi "POST" "/agent/chat" @{
      message = $ActionId
      sessionId = "windows-companion"
      channelId = "windows-companion"
    }
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "identity-status" {
    $result = Invoke-AsterApi "GET" "/identity/status"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "identity-mode" {
    if ($ActionId -notin @("balanced", "focused", "creative", "quiet")) {
      throw "Unknown Aster activity mode."
    }
    $result = Invoke-AsterApi "POST" "/identity/mode" @{ mode = $ActionId }
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "server-profile-get" {
    if ($ActionId -notmatch '^\d{17,20}$') {
      throw "A valid server ID is required."
    }
    $escapedId = [uri]::EscapeDataString($ActionId)
    $result = Invoke-AsterApi "GET" ("/identity/server-profile?guildId=" + $escapedId)
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "server-profile" {
    if ($ActionId -notmatch '^\d{17,20}$') {
      throw "A valid server ID is required."
    }
    if ([string]::IsNullOrWhiteSpace($Confirmation)) {
      throw "A JSON server profile is required."
    }
    $profile = ConvertFrom-Json -InputObject $Confirmation
    if ($profile -isnot [System.Management.Automation.PSCustomObject]) {
      throw "Server profile must be a JSON object."
    }
    $result = Invoke-AsterApi "POST" "/identity/server-profile" @{ guildId = $ActionId; profile = $profile }
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "memory-status" {
    $result = Invoke-AsterApi "GET" "/memory/status"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "memory-verify" {
    $result = Invoke-AsterApi "GET" "/memory/verify"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "memory-optimize" {
    $result = Invoke-AsterApi "POST" "/memory/optimize" @{}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "server-profile-clear" {
    if ($ActionId -notmatch '^\d{17,20}$') {
      throw "A valid server ID is required."
    }
    $result = Invoke-AsterApi "POST" "/identity/server-profile/clear" @{ guildId = $ActionId }
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
}
