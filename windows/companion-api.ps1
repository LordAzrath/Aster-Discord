param(
  [Parameter(Position=0)][ValidateSet("actions","approve","reject","agent-status","agent-chat","identity-status","identity-mode","server-profile-get","server-profile","server-profile-clear")][string]$Command="actions",
  [Parameter(Position=1)][string]$ActionId="",
  [Parameter(Position=2)][string]$Confirmation=""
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
function Invoke-AsterApi([string]$Method,[string]$Path,[object]$Body=$null){
  if($null -eq $Body){return Invoke-RestMethod -Uri ($base+$Path) -Headers $headers -Method $Method}
  $json=ConvertTo-Json -InputObject $Body -Depth 12 -Compress
  return Invoke-RestMethod -Uri ($base+$Path) -Headers $headers -Method $Method -ContentType "application/json" -Body $json
}
switch($Command){
  "actions" {
    $result=Invoke-AsterApi "GET" "/actions/pending"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  {$_ -in @("approve","reject")} {
    if($ActionId -notmatch '^[a-f0-9-]{36}$'){throw "Invalid proposal ID."}
    $result=Invoke-AsterApi "POST" ("/actions/"+$ActionId+"/"+$Command) @{confirmation=$Confirmation}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "agent-status" {
    $result=Invoke-AsterApi "GET" "/agent/status"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "agent-chat" {
    if([string]::IsNullOrWhiteSpace($ActionId)){throw "Enter a message for Aster."}
    if($ActionId.Length -gt 12000){throw "Private chat messages are limited to 12,000 characters."}
    $result=Invoke-AsterApi "POST" "/agent/chat" @{message=$ActionId;sessionId="windows-companion";channelId="windows-companion"}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "identity-status" {
    $result=Invoke-AsterApi "GET" "/identity/status"
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "identity-mode" {
    if($ActionId -notin @("balanced","focused","creative","quiet")){throw "Unknown Aster activity mode."}
    $result=Invoke-AsterApi "POST" "/identity/mode" @{mode=$ActionId}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "server-profile-get" {
    if($ActionId -notmatch '^\d{17,20}
    if($ActionId -notmatch '^\d{17,20}$'){throw "A valid server ID is required."}
    if([string]::IsNullOrWhiteSpace($Confirmation)){throw "A JSON server profile is required."}
    $profile=ConvertFrom-Json -InputObject $Confirmation
    $result=Invoke-AsterApi "POST" "/identity/server-profile" @{guildId=$ActionId;profile=$profile}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "server-profile-clear" {
    if($ActionId -notmatch '^\d{17,20}$'){throw "A valid server ID is required."}
    $result=Invoke-AsterApi "POST" "/identity/server-profile/clear" @{guildId=$ActionId}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
}
){throw "A valid server ID is required."}
    $result=Invoke-AsterApi "GET" ("/identity/server-profile?guildId="+[uri]::EscapeDataString($ActionId))
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "server-profile" {
    if($ActionId -notmatch '^\d{17,20}$'){throw "A valid server ID is required."}
    if([string]::IsNullOrWhiteSpace($Confirmation)){throw "A JSON server profile is required."}
    $profile=ConvertFrom-Json -InputObject $Confirmation
    $result=Invoke-AsterApi "POST" "/identity/server-profile" @{guildId=$ActionId;profile=$profile}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
  "server-profile-clear" {
    if($ActionId -notmatch '^\d{17,20}$'){throw "A valid server ID is required."}
    $result=Invoke-AsterApi "POST" "/identity/server-profile/clear" @{guildId=$ActionId}
    ConvertTo-Json -InputObject $result -Depth 12 -Compress
  }
}
