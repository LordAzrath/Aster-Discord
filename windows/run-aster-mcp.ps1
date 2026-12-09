$ErrorActionPreference="Stop"
$Root=(Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Node=Join-Path $Root "runtime\node.exe"
if(!(Test-Path $Node)){$Node=(Get-Command node -ErrorAction Stop).Source}
if(!(Test-Path (Join-Path $Root "data\api-credentials.json"))){throw "Start Aster once to initialise MCP credentials."}
Push-Location $Root
try{& $Node "src/mcp-server.js";exit $LASTEXITCODE}finally{Pop-Location}
