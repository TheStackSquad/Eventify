# audit/suites/evt/report-evt.ps1 : evidence report audit\results\evt-matrix-<UTC timestamp>.md and .json.
function ConvertTo-EvtMdCell([string]$Text) { (($Text -replace '\|', '\|') -replace "`r?`n", ' ') }

function Get-EvtGitInfo {
    $commit = 'unknown'; $branch = 'unknown'; $dirty = 0
    try {
        $commit = [string](& git -C $RepoRoot rev-parse --short HEAD 2>$null)
        $branch = [string](& git -C $RepoRoot rev-parse --abbrev-ref HEAD 2>$null)
        $dirty = @(& git -C $RepoRoot status --porcelain 2>$null).Count
    } catch { }
    [pscustomobject]@{ Commit = $commit; Branch = $branch; Dirty = $dirty }
}
function Get-EvtMigrationVersion {
    try { Invoke-Sql "SELECT coalesce(max(version)::text, 'none') || CASE WHEN coalesce(bool_or(dirty), false) THEN ' (DIRTY)' ELSE '' END FROM schema_migrations" } catch { 'unknown' }
}

function Write-EvtReport {
    if (-not (Test-Path -LiteralPath $ResultsDir)) { New-Item -ItemType Directory -Path $ResultsDir | Out-Null }
    $stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
    $base = Join-Path $ResultsDir "evt-matrix-$stamp"
    $git = Get-EvtGitInfo
    $waived = @($Results | Where-Object { $_.Outcome -eq 'WAIVED' })
    $planned = @($Results | Where-Object { ([string]$_.Note) -like 'planned for*' })
    $plannedByM = @($planned | Group-Object { ([regex]::Match([string]$_.Note, 'planned for (M\d)')).Groups[1].Value } | Sort-Object Name | ForEach-Object { "{0}: {1}" -f $_.Name, $_.Count })

    $run = [ordered]@{
        suite = 'EVT'; mode = $Mode; generated = (Get-Date).ToUniversalTime().ToString('o')
        milestone = $script:EvtMilestone; commit = $git.Commit; branch = $git.Branch; uncommittedPaths = $git.Dirty
        migrationVersion = (Get-EvtMigrationVersion)
        waived = $(if ($waived.Count) { ($waived | ForEach-Object { $_.Id }) -join ', ' } else { 'none' })
        planned = $(if ($plannedByM.Count) { $plannedByM -join '; ' } else { 'none' })
    }
    $counts = [ordered]@{}
    foreach ($g in ($Results | Group-Object Outcome | Sort-Object Name)) { $counts[$g.Name] = $g.Count }

    $md = New-Object System.Collections.Generic.List[string]
    $md.Add('# EVT evidence report'); $md.Add('')
    foreach ($k in $run.Keys) { $md.Add(('- **{0}**: {1}' -f $k, $run[$k])) }
    $md.Add(''); $md.Add('## Summary'); $md.Add('')
    $md.Add((($counts.Keys | ForEach-Object { '{0} {1}' -f $_, $counts[$_] }) -join '   '))
    $md.Add(''); $md.Add('Checks marked "planned" report what the code does today for work that is due at a later milestone; they become hard gates when `Milestone` in suite.psd1 is raised.')
    $md.Add(''); $md.Add('## Results'); $md.Add('')
    $md.Add('| Id | Outcome | Check | Expected | Actual | Note |'); $md.Add('|---|---|---|---|---|---|')
    foreach ($r in $Results) {
        $md.Add(('| {0} | {1} | {2} | {3} | {4} | {5} |' -f $r.Id, $r.Outcome, (ConvertTo-EvtMdCell $r.Name), (ConvertTo-EvtMdCell $r.Expected), (ConvertTo-EvtMdCell $r.Actual), (ConvertTo-EvtMdCell $r.Note)))
    }
    $fails = @($Results | Where-Object { $_.Outcome -eq 'FAIL' })
    $md.Add(''); $md.Add('## Next steps'); $md.Add('')
    if ($fails.Count -eq 0) { $md.Add('No failed checks.') }
    foreach ($f in $fails) { $md.Add(('- **{0}** {1}: {2}' -f $f.Id, $f.Name, (Get-EvtHint $f.Id))) }
    if ($waived.Count) {
        $md.Add(''); $md.Add('## Waived on purpose (does not fail the run)'); $md.Add('')
        foreach ($w in $waived) { $md.Add(('- **{0}** {1}: {2}' -f $w.Id, $w.Name, $w.Note)) }
    }
    Set-Content -LiteralPath "$base.md" -Value ($md -join "`n") -Encoding utf8NoBOM
    $doc = [ordered]@{}; $doc['run'] = $run; $doc['counts'] = $counts; $doc['results'] = $Results.ToArray()
    Set-Content -LiteralPath "$base.json" -Value ($doc | ConvertTo-Json -Depth 5) -Encoding utf8NoBOM
    Write-Host "`nEvidence written to:" -ForegroundColor Cyan
    Write-Host "  $base.md"; Write-Host "  $base.json"
}
