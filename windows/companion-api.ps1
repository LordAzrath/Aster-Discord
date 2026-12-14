# Aster 1.3.5.0: chat waits up to 10 minutes, messages up to 48,000 characters, and passive tasks are serialized.
param(
  [Parameter(Position=0)]
  [ValidateSet("actions","approve","reject","agent-status","agent-chat","agent-conversations","agent-conversation","agent-conversation-rename","agent-conversation-fork","agent-conversation-delete","agent-chat-cancel","agent-chat-activity","identity-status","identity-mode","server-profile-get","server-profile","server-profile-clear","memory-status","memory-verify","memory-optimize","tasks","task-create","task-resume","code-files","code-read","code-propose","deliveries","delivery-propose","delivery-approve","delivery-cancel","delivery-reschedule","delivery-resolve")]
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
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$") { throw "A valid chat session ID is required." }
    if ([string]::IsNullOrWhiteSpace($Confirmation)) { throw "Enter a message for Aster." }
    $payload = ConvertFrom-Json -InputObject $Confirmation
    $message = [string]$payload.message
    $messageId = [string]$payload.messageId
    if ([string]::IsNullOrWhiteSpace($message) -or $message.Length -gt 48000 -or $messageId -notmatch "^[A-Za-z0-9_-]{1,80}$") { throw "The chat message or message ID is invalid." }
    $result = Invoke-AsterApi "POST" "/agent/chat" @{ message = $message; sessionId = $ActionId; messageId = $messageId }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "agent-chat-cancel" {
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$" -or $Confirmation -notmatch "^[A-Za-z0-9_-]{1,80}$") { throw "A valid session and message ID are required." }
    $result = Invoke-AsterApi "POST" "/agent/chat/cancel" @{ sessionId = $ActionId; messageId = $Confirmation }
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "agent-chat-activity" {
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$" -or $Confirmation -notmatch "^[A-Za-z0-9_-]{1,80}$") { throw "A valid session and message ID are required." }
    $result = Invoke-AsterApi "GET" ("/agent/chat/activity?sessionId=" + $ActionId + "&messageId=" + $Confirmation)
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "agent-conversation-delete" {
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$") { throw "Invalid conversation identifier." }
    $result = Invoke-AsterApi "DELETE" ("/agent/conversations/" + $ActionId) @{}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }

  "agent-conversations" {
    $result = Invoke-AsterApi "GET" "/agent/conversations"
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "agent-conversation" {
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$") { throw "Invalid conversation identifier." }
    $result = Invoke-AsterApi "GET" ("/agent/conversations/" + $ActionId)
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "agent-conversation-rename" {
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$" -or [string]::IsNullOrWhiteSpace($Confirmation)) { throw "A conversation ID and title are required." }
    $result = Invoke-AsterApi "PATCH" ("/agent/conversations/" + $ActionId) @{ title = $Confirmation }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "agent-conversation-fork" {
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$" -or [string]::IsNullOrWhiteSpace($Confirmation)) { throw "A source conversation and fork details are required." }
    $payload = ConvertFrom-Json -InputObject $Confirmation
    if ($payload.newSessionId -notmatch "^[A-Za-z0-9_-]{1,80}$" -or [string]::IsNullOrWhiteSpace($payload.title)) { throw "Fork details are invalid." }
    $result = Invoke-AsterApi "POST" ("/agent/conversations/" + $ActionId + "/fork") @{ newSessionId = [string]$payload.newSessionId; title = [string]$payload.title }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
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


  "tasks" {
    $result = Invoke-AsterApi "GET" "/agent/tasks?limit=50&includeSnoozed=true"
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "task-create" {
    if ([string]::IsNullOrWhiteSpace($ActionId) -or $ActionId.Length -gt 180) { throw "Task title is required (maximum 180 characters)." }
    if ([string]::IsNullOrWhiteSpace($Confirmation) -or $Confirmation.Length -gt 4000) { throw "Task goal is required (maximum 4,000 characters)." }
    $result = Invoke-AsterApi "POST" "/agent/tasks" @{ title = $ActionId; goal = $Confirmation; steps = @(@{ title = $ActionId }); source = "companion" }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "task-resume" {
    if ($ActionId -notmatch "^[A-Za-z0-9_-]{1,80}$") { throw "Invalid task identifier." }
    $result = Invoke-AsterApi "POST" ("/agent/tasks/" + $ActionId + "/resume") @{ approved = $true }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "code-files" {
    $result = Invoke-AsterApi "GET" "/code/files"
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "code-read" {
    if ([string]::IsNullOrWhiteSpace($ActionId) -or $ActionId.Length -gt 240) { throw "A valid Code file name is required." }
    $encoded = [uri]::EscapeDataString($ActionId)
    $result = Invoke-AsterApi "GET" ("/code/files/" + $encoded)
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "code-propose" {
    if ($ActionId -notin @("create","edit","delete","run")) { throw "Unsupported Code operation." }
    if ([string]::IsNullOrWhiteSpace($Confirmation) -or !(Test-Path -LiteralPath $Confirmation -PathType Leaf)) { throw "The temporary Code proposal payload is missing." }
    $payload = Get-Content -LiteralPath $Confirmation -Raw | ConvertFrom-Json
    if (!$payload.name) { throw "A Code file name is required." }
    $body = @{ operation = $ActionId; name = [string]$payload.name }
    if ($payload.PSObject.Properties.Name -contains "content") { $body.content = [string]$payload.content }
    $result = Invoke-AsterApi "POST" "/code/proposals" $body
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "deliveries" {
    $result = Invoke-AsterApi "GET" "/discord/deliveries?limit=100"
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "delivery-propose" {
    if ([string]::IsNullOrWhiteSpace($Confirmation) -or !(Test-Path -LiteralPath $Confirmation -PathType Leaf)) { throw "The temporary delivery payload is missing." }
    $payload = Get-Content -LiteralPath $Confirmation -Raw | ConvertFrom-Json
    if (!$payload.channelId) { throw "A Discord channel ID is required." }
    $result = Invoke-AsterApi "POST" "/discord/deliveries" $payload
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "delivery-approve" {
    if ($ActionId -notmatch "^[a-f0-9-]{36}$") { throw "Invalid delivery ID." }
    $result = Invoke-AsterApi "POST" ("/discord/deliveries/" + $ActionId + "/approve") @{ fireNow = ($Confirmation -eq "true") }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "delivery-cancel" {
    if ($ActionId -notmatch "^[a-f0-9-]{36}$") { throw "Invalid delivery ID." }
    $result = Invoke-AsterApi "POST" ("/discord/deliveries/" + $ActionId + "/cancel") @{}
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "delivery-reschedule" {
    if ($ActionId -notmatch "^[a-f0-9-]{36}$" -or [string]::IsNullOrWhiteSpace($Confirmation)) { throw "A delivery ID and ISO-8601 schedule time are required." }
    $result = Invoke-AsterApi "POST" ("/discord/deliveries/" + $ActionId + "/reschedule") @{ scheduledAt = $Confirmation }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "delivery-resolve" {
    if ($ActionId -notmatch "^[a-f0-9-]{36}$" -or $Confirmation -notin @("true","false")) { throw "A delivery ID and explicit sent/not-sent decision are required." }
    $result = Invoke-AsterApi "POST" ("/discord/deliveries/" + $ActionId + "/resolve") @{ sent = ($Confirmation -eq "true") }
    ConvertTo-Json -InputObject $result -Depth 16 -Compress
  }

  "server-profile-clear" {

    if ($ActionId -notmatch '^\d{17,20}$') {
      throw "A valid server ID is required."
    }
    $result = Invoke-AsterApi "POST" "/identity/server-profile/clear" @{ guildId = $ActionId }
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
}
