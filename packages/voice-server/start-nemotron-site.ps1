param([int]$Port=3020)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskAssets=Join-Path $taskRoot 'artifacts/voice-nemotron'
if(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){throw 'Porta do site ocupada.'}
$taskToken=[IO.File]::ReadAllText((Join-Path $taskAssets 'server-token.txt')).Trim()
$taskEnv=@{VEL_NEMOTRON_LAB='1';VITE_VEL_NEMOTRON_LAB='1';VEL_NEMOTRON_TOKEN=$taskToken;VEL_STT_PROVIDER='groq';VITE_VEL_VOICE_SERVER='groq'}
$taskPrevious=@{}
foreach($taskKey in $taskEnv.Keys){$taskPrevious[$taskKey]=[Environment]::GetEnvironmentVariable($taskKey,'Process');[Environment]::SetEnvironmentVariable($taskKey,$taskEnv[$taskKey],'Process')}
try {
  $taskNode=(Get-Command node -ErrorAction Stop).Source
  $taskSite=Start-Process -FilePath $taskNode -ArgumentList @(('"'+(Join-Path $taskRoot 'node_modules/vite/bin/vite.js')+'"'),'--host','127.0.0.1','--port',"$Port",'--strictPort') -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskAssets 'site.log') -RedirectStandardError (Join-Path $taskAssets 'site-error.log')
  @{pid=$taskSite.Id;port=$Port;executable=$taskNode;started=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json | Set-Content (Join-Path $taskAssets 'site-process.json') -Encoding utf8
  Write-Output "Teste: http://localhost:$Port/?ui=vel"
} finally {foreach($taskKey in $taskPrevious.Keys){[Environment]::SetEnvironmentVariable($taskKey,$taskPrevious[$taskKey],'Process')}}
