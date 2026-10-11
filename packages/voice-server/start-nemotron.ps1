param([ValidateSet('cpu','vulkan')][string]$Backend='cpu', [int]$Port=8775)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskAssets=Join-Path $taskRoot 'artifacts/voice-nemotron'
$taskExe=Join-Path $taskAssets "$Backend/nemo-speech-0.2.0-windows-x86_64-$Backend/bin/nemo-speech.exe"
$taskModel=Join-Path $taskAssets 'nemotron-3.5-asr-streaming-0.6b.q8_0.gguf'
if(!(Test-Path -LiteralPath $taskExe) -or !(Test-Path -LiteralPath $taskModel)){throw 'Execute install-nemotron.ps1 primeiro.'}
if(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){throw 'Porta ocupada. Nao substitui o servico existente.'}
$taskTokenPath=Join-Path $taskAssets 'server-token.txt'
if(!(Test-Path -LiteralPath $taskTokenPath)) {
  $taskRandom=New-Object byte[] 32
  $taskRng=[Security.Cryptography.RandomNumberGenerator]::Create()
  try{$taskRng.GetBytes($taskRandom)}finally{$taskRng.Dispose()}
  [IO.File]::WriteAllText($taskTokenPath,([BitConverter]::ToString($taskRandom).Replace('-','').ToLowerInvariant()))
}
$taskPrevious=[Environment]::GetEnvironmentVariable('NEMO_SPEECH_HTTP_API_KEY','Process')
[Environment]::SetEnvironmentVariable('NEMO_SPEECH_HTTP_API_KEY',[IO.File]::ReadAllText($taskTokenPath).Trim(),'Process')
try {
  $taskProcess=Start-Process -FilePath $taskExe -ArgumentList @('serve','--host','127.0.0.1','--port',"$Port",'--asr-model',('"'+$taskModel+'"'),'--device',$Backend,'--asr.backend.threads','8','--asr.streaming.rnnt_right_context','3','--threads','2','--max-upload-mb','4','--read-timeout','360','--write-timeout','30','--no-ui') -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskAssets "$Backend-server.log") -RedirectStandardError (Join-Path $taskAssets "$Backend-server-error.log")
  @{pid=$taskProcess.Id;port=$Port;backend=$Backend;executable=$taskExe} | ConvertTo-Json | Set-Content (Join-Path $taskAssets "$Backend-process.json") -Encoding utf8
  Write-Output "Nemotron $Backend iniciado em 127.0.0.1:$Port (PID $($taskProcess.Id))."
} finally {[Environment]::SetEnvironmentVariable('NEMO_SPEECH_HTTP_API_KEY',$taskPrevious,'Process')}
