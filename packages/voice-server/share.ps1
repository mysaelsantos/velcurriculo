param([int]$WebPort=3000, [switch]$SkipBuild)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskArtifacts=Join-Path $taskRoot 'artifacts/voice-server'
$taskPython=Join-Path $taskArtifacts 'venv/Scripts/python.exe'
$taskTunnel=Join-Path $taskArtifacts 'cloudflared.exe'
if(-not (Test-Path -LiteralPath $taskTunnel)){throw 'Instale cloudflared oficial em artifacts/voice-server/cloudflared.exe.'}
if(-not (Get-NetTCPConnection -LocalPort $WebPort -State Listen -ErrorAction SilentlyContinue)){throw 'Inicie primeiro o site de teste.'}
$taskPreviousLabel=$env:VITE_VEL_VOICE_SERVER; $taskPreviousPort=$env:VOICE_WEB_PORT
try {
  $env:VITE_VEL_VOICE_SERVER='notebook'; $env:VOICE_WEB_PORT="$WebPort"
  if(-not $SkipBuild){
    Push-Location $taskRoot
    try {npm run build -- --outDir artifacts/voice-server/site; if($LASTEXITCODE){throw 'Falha no build de teste.'}} finally {Pop-Location}
  }
  if(Get-NetTCPConnection -LocalPort 8766 -State Listen -ErrorAction SilentlyContinue){throw 'Porta do gateway ocupada.'}
  $taskGateway=Start-Process -FilePath $taskPython -ArgumentList @('-u',('"'+(Join-Path $PSScriptRoot 'gateway.py')+'"')) -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskArtifacts 'gateway.log') -RedirectStandardError (Join-Path $taskArtifacts 'gateway-error.log')
  $taskShare=Start-Process -FilePath $taskTunnel -ArgumentList @('tunnel','--url','http://127.0.0.1:8766','--protocol','http2','--no-autoupdate') -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskArtifacts 'tunnel.log') -RedirectStandardError (Join-Path $taskArtifacts 'tunnel-error.log')
  @{gatewayPid=$taskGateway.Id; tunnelPid=$taskShare.Id} | ConvertTo-Json | Set-Content (Join-Path $taskArtifacts 'share-processes.json') -Encoding utf8
  $taskDeadline=[DateTime]::UtcNow.AddSeconds(60)
  do {
    Start-Sleep -Milliseconds 500
    if($taskShare.HasExited -or $taskGateway.HasExited){throw 'Falha ao compartilhar. Consulte os logs.'}
    $taskLog=Get-Content (Join-Path $taskArtifacts 'tunnel-error.log') -Raw -ErrorAction SilentlyContinue
    $taskMatch=[regex]::Match([string]$taskLog,'https://[a-z0-9-]+\.trycloudflare\.com')
  } while(-not $taskMatch.Success -and [DateTime]::UtcNow -lt $taskDeadline)
  if(-not $taskMatch.Success){throw 'O tunel ainda nao retornou URL. Consulte tunnel-error.log.'}
  $taskUrl=$taskMatch.Value+'/?ui=vel&voz=servidor'
  [IO.File]::WriteAllText((Join-Path $taskArtifacts 'test-url.txt'),$taskUrl)
  Write-Output ('Teste Android: '+$taskUrl)
} finally {$env:VITE_VEL_VOICE_SERVER=$taskPreviousLabel; $env:VOICE_WEB_PORT=$taskPreviousPort}
