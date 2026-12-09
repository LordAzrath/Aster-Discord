param(
  [Parameter(Position=0)][ValidateSet("actions","approve","reject","agent-status","chat")][string]$Command="actions",
  [Parameter(Position=1)][string]$ActionId="",
  [Parameter(Position=2)][string]$Confirmation="",
  [Parameter(Position=3)][string]$Message="",
  [Parameter(Position=4)][string]$SessionId="windows-companion"
)
$ErrorActionPreference="Stop"
$Root=(Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Store=Join-Path $env:LOCALAPPDATA "Aster"
$TokenFile=Join-Path $Store "companion-token.dpapi"
$Bootstrap=Join-Path $Root "data\api-companion-windows-bootstrap"
function Get-CompanionToken {
  New-Item -ItemType Directory -Force -Path $Store | Out-Null
  if(!(Test-Path $TokenFile) -and (Test-Path $Bootstrap)){
    $plain=(Get-Content $Bootstrap -Raw).Trim()
    if($plain -notmatch '^[a-f0-9]{64}$'){throw "Companion bootstrap credential is invalid."}
    $secure=ConvertTo-SecureString $plain -AsPlainText -Force
    ConvertFrom-SecureString $secure | Set-Content -Path $TokenFile -Encoding ASCII
    Remove-Item $Bootstrap -Force
    $plain=$null
  }
  if(!(Test-Path $TokenFile)){throw "No Windows Companion credential is saved. Start Aster once, then use Connect / Actions again."}
  $secure=ConvertTo-SecureString (Get-Content $TokenFile -Raw).Trim()
  $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try{$token=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
  if($token -notmatch '^[a-f0-9]{64}$'){throw "Saved Companion credential is invalid."}
  return $token
}
$token=Get-CompanionToken
$headers=@{Authorization="Bearer $token";Accept="application/json"}
$base="http://127.0.0.1:8788/api/v1"
if($Command -eq "actions"){
  $result=Invoke-RestMethod -Uri "$base/actions/pending" -Headers $headers -Method Get
  ConvertTo-Json -InputObject $result -Depth 12 -Compress
}elseif($Command -in @("approve","reject")){
  if($ActionId -notmatch '^[a-f0-9-]{36}$'){throw "Invalid proposal ID."}
  $body=@{confirmation=$Confirmation} | ConvertTo-Json -Compress
  $result=Invoke-RestMethod -Uri "$base/actions/$ActionId/$Command" -Headers $headers -Method Post -ContentType "application/json" -Body $body
  ConvertTo-Json -InputObject $result -Depth 12 -Compress
}elseif($Command -eq "agent-status"){
  $result=Invoke-RestMethod -Uri "$base/agent/status" -Headers $headers -Method Get
  ConvertTo-Json -InputObject $result -Depth 12 -Compress
}elseif($Command -eq "chat"){
  if([string]::IsNullOrWhiteSpace($Message) -or $Message.Length -gt 12000){throw "Chat message must contain 1–12000 characters."}
  if($SessionId -notmatch '^[A-Za-z0-9_-]{1,80}$'){throw "Invalid private chat session ID."}
  $body=@{message=$Message;sessionId=$SessionId;channelId=$SessionId} | ConvertTo-Json -Compress
  $result=Invoke-RestMethod -Uri "$base/agent/chat" -Headers $headers -Method Post -ContentType "application/json" -Body $body
  ConvertTo-Json -InputObject $result -Depth 12 -Compress
}
