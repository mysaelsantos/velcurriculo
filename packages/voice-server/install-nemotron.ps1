param([ValidateSet('cpu','vulkan','both')][string]$Backend='both')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskAssets=Join-Path $taskRoot 'artifacts/voice-nemotron'
New-Item -ItemType Directory -Force $taskAssets | Out-Null
$taskVersion='0.2.0'
$taskRevision='ea30d66debe3740a08b573244286791d423d6b3e'
$taskModel='nemotron-3.5-asr-streaming-0.6b.q8_0.gguf'
$taskModelHash='3fc991d3badad7277c11030a7519832cddaf2057aafed6d4b25147e953a070b1'
function Get-VerifiedAsset([string]$Url,[string]$Path,[string]$Hash) {
  if((Test-Path -LiteralPath $Path) -and (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -eq $Hash.ToLowerInvariant()){return}
  $taskPartial=$Path+'.partial'
  & curl.exe --fail --location --retry 3 --connect-timeout 20 --continue-at - --output $taskPartial $Url
  if($LASTEXITCODE -ne 0){throw 'Falha no download. A parte recebida foi preservada para retomar.'}
  if((Get-FileHash -LiteralPath $taskPartial -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Hash.ToLowerInvariant()){throw 'Hash do arquivo recebido nao confere.'}
  Move-Item -LiteralPath $taskPartial -Destination $Path -Force
}
foreach($taskBackend in $(if($Backend -eq 'both'){@('cpu','vulkan')}else{@($Backend)})) {
  $taskArchive="nemo-speech-$taskVersion-windows-x86_64-$taskBackend.zip"
  $taskUrl="https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v$taskVersion/$taskArchive"
  $taskChecksumResponse=(Invoke-WebRequest -UseBasicParsing ($taskUrl+'.sha256')).Content
  $taskChecksumText=if($taskChecksumResponse -is [byte[]]){[Text.Encoding]::UTF8.GetString($taskChecksumResponse)}else{[string]$taskChecksumResponse}
  $taskChecksum=$taskChecksumText.Trim().Split(' ')[0]
  if($taskChecksum -notmatch '^[a-fA-F0-9]{64}$'){throw 'Manifesto de checksum invalido.'}
  Get-VerifiedAsset $taskUrl (Join-Path $taskAssets $taskArchive) $taskChecksum
  $taskDestination=Join-Path $taskAssets $taskBackend
  Expand-Archive -LiteralPath (Join-Path $taskAssets $taskArchive) -DestinationPath $taskDestination -Force
  Write-Output "Runtime $taskBackend verificado."
}
Get-VerifiedAsset "https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b/resolve/$taskRevision/$taskModel" (Join-Path $taskAssets $taskModel) $taskModelHash
@{runtimeVersion=$taskVersion; modelRepository='nvidia/nemotron-3.5-asr-streaming-0.6b'; modelRevision=$taskRevision; modelFile=$taskModel; modelSha256=$taskModelHash; language='pt-BR'; license='OpenMDW-1.1'; runtimeLicense='Apache-2.0'} | ConvertTo-Json | Set-Content (Join-Path $taskAssets 'manifest.json') -Encoding utf8
Write-Output 'Nemotron instalado em artifacts/voice-nemotron. Groq e Whisper preservados.'
