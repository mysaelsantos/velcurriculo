param([string]$NodeExecutable = 'node', [string]$OnlySuite = '')
$ErrorActionPreference = 'Stop'
$validationDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../artifacts/security-validation'))
New-Item -ItemType Directory -Path $validationDirectory -Force | Out-Null
$previousTestDatabase = $env:SECURITY_TEST_DATABASE_URL
$results = @()
$runStatus = 'running'
$reportPath = Join-Path $validationDirectory 'postgres-concurrency.json'
@{ checkedAt = [DateTime]::UtcNow.ToString('o'); status = $runStatus; results = $results } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $reportPath
try {
    $suites = @('security-hardening-tests.ts', 'payment-reconciliation-tests.ts', 'security-schema-integration-tests.ts', 'coupon-identity-tests.ts')
    if ($OnlySuite -and $OnlySuite -notin $suites) { throw 'Suite de validação desconhecida.' }
    foreach ($suite in $suites) {
        if ($OnlySuite -and $OnlySuite -ne $suite) { continue }
        $containerName = 'vel-security-validation-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
        $databaseName = 'vel_security_test_' + [Guid]::NewGuid().ToString('N')
        $databasePassword = [Guid]::NewGuid().ToString('N')
        $started = $false
        try {
            docker run --detach --rm --name $containerName --label vel.security.validation=true -e "POSTGRES_PASSWORD=$databasePassword" -e "POSTGRES_DB=$databaseName" -p '127.0.0.1::5432' postgres:17-alpine | Out-Null
            if ($LASTEXITCODE -ne 0) { throw 'Não foi possível iniciar o PostgreSQL isolado.' }
            $started = $true
            $portMapping = docker port $containerName '5432/tcp'
            if ($LASTEXITCODE -ne 0 -or $portMapping -notmatch ':(\d+)$') { throw 'Porta do teste indisponível.' }
            $databasePort = $Matches[1]
            $ready = $false
            for ($attempt = 0; $attempt -lt 40; $attempt++) {
                docker exec $containerName pg_isready -U postgres -d $databaseName | Out-Null
                if ($LASTEXITCODE -eq 0) { $ready = $true; break }
                Start-Sleep -Milliseconds 250
            }
            if (-not $ready) { throw 'PostgreSQL isolado não ficou disponível.' }
            $env:SECURITY_TEST_DATABASE_URL = "postgresql://postgres:${databasePassword}@127.0.0.1:${databasePort}/${databaseName}"
            $logPath = Join-Path $validationDirectory ($suite + '.log')
            # Windows PowerShell wraps native stderr as ErrorRecord. Preserve the
            # complete diagnostic, then fail on the actual exit code (not its first line).
            $previousErrorPreference = $ErrorActionPreference
            try {
                $ErrorActionPreference = 'Continue'
                & $NodeExecutable --no-wasm-tier-up --import tsx (Join-Path $PSScriptRoot $suite) 2>&1 | Tee-Object -FilePath $logPath
                $suiteExitCode = $LASTEXITCODE
            } finally { $ErrorActionPreference = $previousErrorPreference }
            if ($suiteExitCode -ne 0) { throw "Falha no teste isolado: $suite" }
            $outputText = Get-Content -LiteralPath $logPath -Raw
            if ($outputText -notmatch 'independent concurrency connections: (\d+)') { throw 'Teste sem prova de conexões independentes.' }
            if ([int]$Matches[1] -lt 2) { throw 'Teste sem concorrência de conexões reais.' }
            $results += [PSCustomObject]@{ suite = $suite; independentConnections = [int]$Matches[1]; passed = $true }
        }
        finally {
            if ($started) {
                docker rm --force $containerName | Out-Null
                if ($LASTEXITCODE -ne 0) { Write-Warning "Limpeza necessária do contêiner de teste $containerName" }
            }
        }
    }
    $runStatus = 'passed'
    Write-Output 'PASS real PostgreSQL multi-connection suites; only dedicated disposable containers were used and removed'
}
catch { $runStatus = 'failed'; throw }
finally {
    $env:SECURITY_TEST_DATABASE_URL = $previousTestDatabase
    @{ checkedAt = [DateTime]::UtcNow.ToString('o'); status = $runStatus; selectedSuite = $OnlySuite; results = $results } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $reportPath
}
