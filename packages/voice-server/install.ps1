param([string]$Python='')
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskArtifacts=Join-Path $taskRoot 'artifacts/voice-server'
New-Item -ItemType Directory -Path (Join-Path $taskArtifacts 'tmp') -Force | Out-Null
if(-not $Python){
  $taskBundled=Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
  $Python=if(Test-Path -LiteralPath $taskBundled){$taskBundled}else{(Get-Command python -ErrorAction Stop).Source}
}
$taskVenv=Join-Path $taskArtifacts 'venv/Scripts/python.exe'
if(-not (Test-Path -LiteralPath $taskVenv)){& $Python -m venv (Join-Path $taskArtifacts 'venv'); if($LASTEXITCODE){throw 'Falha ao criar ambiente Python.'}}
$taskPreviousTemp=$env:TEMP; $taskPreviousTmp=$env:TMP; $taskPreviousHf=$env:HF_HOME; $taskPreviousXet=$env:HF_HUB_DISABLE_XET
try {
  $env:TEMP=Join-Path $taskArtifacts 'tmp'; $env:TMP=$env:TEMP; $env:HF_HOME=Join-Path $taskArtifacts 'hf-cache'; $env:HF_HUB_DISABLE_XET='1'
  & $taskVenv -m pip install --no-cache-dir --disable-pip-version-check -r (Join-Path $PSScriptRoot 'requirements.txt')
  if($LASTEXITCODE){throw 'Falha ao instalar dependencias.'}
  & $taskVenv -u (Join-Path $PSScriptRoot 'download_weights.py')
  if($LASTEXITCODE){throw 'Falha ao baixar pesos. Execute novamente para retomar.'}
  & $taskVenv -u (Join-Path $PSScriptRoot 'prepare.py')
  if($LASTEXITCODE){throw 'Falha ao preparar modelo.'}
  & $taskVenv -m pip freeze | Set-Content (Join-Path $taskArtifacts 'requirements-lock.txt') -Encoding utf8
} finally {$env:TEMP=$taskPreviousTemp; $env:TMP=$taskPreviousTmp; $env:HF_HOME=$taskPreviousHf; $env:HF_HUB_DISABLE_XET=$taskPreviousXet}
