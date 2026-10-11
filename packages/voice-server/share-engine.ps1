param([int]$VoicePort=8765)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskArtifacts=Join-Path $taskRoot 'artifacts/voice-server'
$taskTunnel=Join-Path $taskArtifacts 'cloudflared.exe'
if(-not (Test-Path -LiteralPath $taskTunnel)){throw 'Instale cloudflared oficial em artifacts/voice-server/cloudflared.exe.'}
if(-not (Get-NetTCPConnection -LocalPort $VoicePort -State Listen -ErrorAction SilentlyContinue)){throw 'Inicie primeiro o motor do notebook.'}
# Only the private, authenticated ASR service is exposed. Vite and other local services are excluded.
$taskShare=Start-Process -FilePath $taskTunnel -ArgumentList @('tunnel','--url',"http://127.0.0.1:$VoicePort",'--protocol','http2','--no-autoupdate') -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskArtifacts 'engine-tunnel.log') -RedirectStandardError (Join-Path $taskArtifacts 'engine-tunnel-error.log')
@{tunnelPid=$taskShare.Id;voicePort=$VoicePort} | ConvertTo-Json | Set-Content (Join-Path $taskArtifacts 'engine-share-processes.json') -Encoding utf8
$taskDeadline=[DateTime]::UtcNow.AddSeconds(60)
do {
  Start-Sleep -Milliseconds 500
  if($taskShare.HasExited){throw 'Falha ao compartilhar o motor. Consulte engine-tunnel-error.log.'}
  $taskLog=Get-Content (Join-Path $taskArtifacts 'engine-tunnel-error.log') -Raw -ErrorAction SilentlyContinue
  $taskMatch=[regex]::Match([string]$taskLog,'https://[a-z0-9-]+\.trycloudflare\.com')
} while(-not $taskMatch.Success -and [DateTime]::UtcNow -lt $taskDeadline)
if(-not $taskMatch.Success){throw 'O tunel ainda nao retornou URL. Consulte engine-tunnel-error.log.'}
[IO.File]::WriteAllText((Join-Path $taskArtifacts 'engine-url.txt'),$taskMatch.Value)
Write-Output ('Ponte HTTPS privada: '+$taskMatch.Value)
