# audit/suites/auth/checks-token-cleanup.ps1 : what removing an old refresh token does to the session below it (AUTH-T15).

function Test-AuthTokenCleanup {
    $s = New-AuthSession 'cleanup'
    $first = $s.Refresh
    $r1 = Invoke-AuthHttp -Method POST -Path '/auth/refresh' -Jar $s.Jar
    $second = Get-CookieValue $s.Jar 'refresh_token'
    $removed = Invoke-Sql ("WITH d AS (DELETE FROM refresh_tokens WHERE token_hash = {0} RETURNING 1) SELECT count(*) FROM d" -f (Get-SqlLiteral (Get-TokenSha $first)))
    $alive = Invoke-Sql ("SELECT count(*) FROM refresh_tokens WHERE token_hash = {0}" -f (Get-SqlLiteral (Get-TokenSha $second)))
    $r2 = Invoke-AuthHttp -Method POST -Path '/auth/refresh' -Headers @{ Cookie = "refresh_token=$second" }
    Check 'AUTH-T15' 'removing an old refresh token does not end the session below it' 'the newer token survives and still refreshes (200)' "first refresh $($r1.Status); old row removed: $removed; newer row still stored: $alive; refresh with the newer token: $($r2.Status)" (($r1.Status -eq 200) -and ($removed -eq '1') -and ($alive -eq '1') -and ($r2.Status -eq 200))
}
