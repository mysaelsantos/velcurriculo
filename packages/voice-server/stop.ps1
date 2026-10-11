$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskArtifacts=Join-Path $taskRoot 'artifacts/voice-server'
$taskIds=[System.Collections.Generic.HashSet[int]]::new()
$taskPorts=[System.Collections.Generic.HashSet[int]]::new()
foreach($taskPort in @(3000,8765,8766,8767)){[void]$taskPorts.Add($taskPort)}
foreach($taskFile in @('processes.json','share-processes.json','engine-share-processes.json')){
  $taskPath=Join-Path $taskArtifacts $taskFile
  if(Test-Path -LiteralPath $taskPath){
    $taskState=Get-Content -LiteralPath $taskPath -Raw | ConvertFrom-Json
    foreach($taskName in @('voicePid','sitePid','gatewayPid','tunnelPid')){if($taskState.$taskName){[void]$taskIds.Add([int]$taskState.$taskName)}}
    foreach($taskName in @('voicePort','webPort')){if($taskState.$taskName){[void]$taskPorts.Add([int]$taskState.$taskName)}}
  }
}
foreach($taskPort in $taskPorts){
  Get-NetTCPConnection -LocalPort $taskPort -State Listen -ErrorAction SilentlyContinue | ForEach-Object {[void]$taskIds.Add([int]$_.OwningProcess)}
}
$taskAllowed=@((Join-Path $PSScriptRoot 'server.py'),(Join-Path $PSScriptRoot 'gateway.py'),(Join-Path $taskRoot 'node_modules/vite/bin/vite.js'),(Join-Path $taskArtifacts 'cloudflared.exe'))
foreach($taskId in $taskIds){
  $taskProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$taskId" -ErrorAction SilentlyContinue
  if(-not $taskProcess){continue}
  $taskOwned=$false
  foreach($taskAllowedPath in $taskAllowed){
    if($taskProcess.CommandLine -and $taskProcess.CommandLine.IndexOf($taskAllowedPath,[StringComparison]::OrdinalIgnoreCase) -ge 0){$taskOwned=$true}
  }
  if($taskOwned){Stop-Process -Id $taskId -Force -ErrorAction SilentlyContinue; Write-Output ('Teste encerrado: processo '+$taskId)}
}
