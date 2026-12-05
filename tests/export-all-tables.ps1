$ErrorActionPreference = "Stop"
$exporter = Join-Path $PSScriptRoot "../migration/export-all-tables.ps1"
$scratch = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid()))
function Invoke-WebRequest($Uri, $Headers, $Method, $ErrorAction) {
    if ($Uri -match 'table=processing_queue&' -or ($failReference -and $Uri -match 'table=licensors&')) {
        return @{ Headers = @{"Content-Type" = "application/json"}; Content = '{"totalCount":0,"rowsInPage":0}' }
    }
    return @{ Headers = @{"Content-Type" = "text/csv"; "X-Total-Count" = "1"; "X-Rows-In-Page" = "1"}; Content = "id`n1`n" }
}
Push-Location $scratch
try {
    $failReference = $false
    & $exporter
    $good = Get-ChildItem export -Directory
    $manifest = Get-Content (Join-Path $good.FullName 'export-complete.json') -Raw | ConvertFrom-Json
    $queue = $manifest.tables | Where-Object table -eq processing_queue
    if ($manifest.tables.Count -ne 22 -or $queue.rows -ne 0 -or $null -ne $queue.file) { throw "Incorrect manifest" }
    $failReference = $true
    & $exporter
    if ($LASTEXITCODE -ne 1) { throw "Empty licensors did not fail" }
    $failed = Get-ChildItem export -Directory -Filter '*-INCOMPLETE'
    if (!$failed -or (Test-Path (Join-Path $failed.FullName 'export-complete.json'))) { throw "Incorrect failure folder" }
    if ([IO.File]::ReadAllText((Join-Path $good.FullName 'licensors.csv')) -cne "id`n1`n") { throw "Earlier CSV changed" }
} finally {
    Pop-Location
    Remove-Item -LiteralPath $scratch.FullName -Recurse -Force
}
exit 0
