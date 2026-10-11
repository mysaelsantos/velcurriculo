param([int]$WebPort=3000, [int]$VoicePort=8765)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskArtifacts=Join-Path $taskRoot 'artifacts/voice-server'
$taskPython=Join-Path $taskArtifacts 'venv/Scripts/python.exe'
$taskToken=[IO.File]::ReadAllText((Join-Path $taskArtifacts 'server-token.txt')).Trim()
$taskEnv=@{
  VOICE_SERVER_PORT="$VoicePort"; VEL_STT_PROVIDER='notebook'; VEL_STT_NOTEBOOK_URL="http://127.0.0.1:$VoicePort";
  VEL_STT_NOTEBOOK_TOKEN=$taskToken; VITE_VEL_VOICE_SERVER='notebook'; TRANSCRIBE_RATE_LIMIT_PER_HOUR='0'
}
$taskPrevious=@{}
foreach($taskKey in $taskEnv.Keys){$taskPrevious[$taskKey]=[Environment]::GetEnvironmentVariable($taskKey,'Process'); [Environment]::SetEnvironmentVariable($taskKey,$taskEnv[$taskKey],'Process')}
try {
  $taskHeaders=@{Authorization='Bearer '+$taskToken}
  try {$taskHealth=Invoke-RestMethod "http://127.0.0.1:$VoicePort/health" -Headers $taskHeaders -TimeoutSec 2} catch {$taskHealth=$null}
  if(-not $taskHealth){
    if(Get-NetTCPConnection -LocalPort $VoicePort -State Listen -ErrorAction SilentlyContinue){throw 'Porta de voz ocupada por outro servico.'}
    $taskVoice=Start-Process -FilePath $taskPython -ArgumentList @('-u',('"'+(Join-Path $PSScriptRoot 'server.py')+'"')) -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskArtifacts 'server.log') -RedirectStandardError (Join-Path $taskArtifacts 'server-error.log')
    $taskDeadline=[DateTime]::UtcNow.AddMinutes(3)
    do {
      Start-Sleep -Milliseconds 500
      if($taskVoice.HasExited){throw 'Motor nao iniciou. Consulte server-error.log.'}
      try {$taskHealth=Invoke-RestMethod "http://127.0.0.1:$VoicePort/health" -Headers $taskHeaders -TimeoutSec 2} catch {$taskHealth=$null}
    } while(-not $taskHealth -and [DateTime]::UtcNow -lt $taskDeadline)
    if(-not $taskHealth){throw 'Motor nao ficou pronto dentro do prazo.'}
  }
  if(Get-NetTCPConnection -LocalPort $WebPort -State Listen -ErrorAction SilentlyContinue){throw 'Porta do site ocupada. Escolha outra WebPort.'}
  $taskNode=(Get-Command node -ErrorAction Stop).Source
  $taskSite=Start-Process -FilePath $taskNode -ArgumentList @(('"'+(Join-Path $taskRoot 'node_modules/vite/bin/vite.js')+'"'),'--host','127.0.0.1','--port',"$WebPort",'--strictPort') -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskArtifacts 'site.log') -RedirectStandardError (Join-Path $taskArtifacts 'site-error.log')
  @{voicePid=if($taskVoice){$taskVoice.Id}else{$null}; sitePid=$taskSite.Id; voicePort=$VoicePort; webPort=$WebPort} | ConvertTo-Json | Set-Content (Join-Path $taskArtifacts 'processes.json') -Encoding utf8
  Write-Output ("Site: http://localhost:$WebPort/?ui=vel&voz=servidor")
  Write-Output ('Motor: '+($taskHealth | ConvertTo-Json -Compress))
} finally {foreach($taskKey in $taskPrevious.Keys){[Environment]::SetEnvironmentVariable($taskKey,$taskPrevious[$taskKey],'Process')}}
