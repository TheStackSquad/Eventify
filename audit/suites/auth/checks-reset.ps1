# audit/suites/auth/checks-reset.ps1 : password reset by an emailed link (AUTH-R1 to AUTH-R15).
# The raw token reaches a person only by email, so the checks read it from the email outbox. While the flow is not built the token only
# exists in users.reset_token, so a helper falls back to that column and the checks that need a token can still run.

function Get-ResetEmailRows([string]$Email) {
    $lit = Get-SqlLiteral $Email.ToLower()
    [pscustomobject]@{
        Count = [int](Invoke-Sql "SELECT count(*) FROM email_outbox WHERE template_type = 'PASSWORD_RESET' AND lower(recipient_email) = $lit")
        Token = (Invoke-Sql "SELECT coalesce((SELECT payload->>'token' FROM email_outbox WHERE template_type = 'PASSWORD_RESET' AND lower(recipient_email) = $lit ORDER BY created_at DESC LIMIT 1), '')")
    }
}
function Get-TestResetToken([string]$Email) {
    $rows = Get-ResetEmailRows $Email
    if ($rows.Token) { return [pscustomobject]@{ Token = $rows.Token; From = 'the queued email' } }
    $db = Invoke-Sql ("SELECT coalesce(reset_token, '') FROM users WHERE lower(email) = {0}" -f (Get-SqlLiteral $Email.ToLower()))
    if ($db) { return [pscustomobject]@{ Token = $db; From = 'the users.reset_token column' } }
    return [pscustomobject]@{ Token = ''; From = 'nowhere' }
}
function Invoke-AuthForgot([string]$Email) { Invoke-AuthHttp -Method POST -Path '/auth/forgot-password' -Body (@{ email = $Email } | ConvertTo-Json -Compress) }
function Invoke-AuthReset([string]$Token, [string]$NewPassword) { Invoke-AuthHttp -Method POST -Path '/auth/reset-password' -Body (@{ token = $Token; newPassword = $NewPassword } | ConvertTo-Json -Compress) }
function Get-LoginStatus([string]$Email, [string]$Password) { (Invoke-AuthHttp -Method POST -Path '/auth/login' -Body (@{ email = $Email; password = $Password } | ConvertTo-Json -Compress)).Status }
function New-ResetPassword { 'Reset-' + [guid]::NewGuid().ToString('N').Substring(0, 10) + '-Aa1' }
function New-ResetCase([string]$Tag) {
    $u = New-AuthUser -Tag $Tag
    $null = Invoke-AuthForgot $u.Email
    $t = Get-TestResetToken $u.Email
    [pscustomobject]@{ User = $u; Token = $t.Token; From = $t.From }
}
function Skip-Reset([string]$Id, [string]$Name) { Add-Result $Id $Name 'a reset token to work with' 'none available' 'SKIP' 'no token could be obtained for this account' }
function Read-AuthBackendLog {
    $text = ''
    foreach ($n in 'backend.out.log', 'backend.err.log') {
        $p = Join-Path $Tmp $n
        if (Test-Path -LiteralPath $p) {
            try {
                $fs = [IO.File]::Open($p, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
                try { $sr = New-Object IO.StreamReader($fs); $text += $sr.ReadToEnd() } finally { $fs.Dispose() }
            } catch { }
        }
    }
    return $text
}

function Test-AuthReset {
    # R1, R2: the request
    $a = New-AuthUser -Tag 'reqknown'
    $known = Invoke-AuthForgot $a.Email
    $rows = Get-ResetEmailRows $a.Email
    Check 'AUTH-R1' 'a reset request for a known email queues exactly one reset email with a token' '200 and 1 email with a 64 character token' ("HTTP $($known.Status), $($rows.Count) email(s), token in the email: " + [bool]$rows.Token) (($known.Status -eq 200) -and ($rows.Count -eq 1) -and ($rows.Token -match '^[0-9a-f]{64}$'))

    $ghost = 'audit_auth_ghost_' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '@example.com'
    $before = [int](Invoke-Sql "SELECT count(*) FROM email_outbox WHERE template_type = 'PASSWORD_RESET'")
    $unk = Invoke-AuthForgot $ghost
    $after = [int](Invoke-Sql "SELECT count(*) FROM email_outbox WHERE template_type = 'PASSWORD_RESET'")
    $same = ($unk.Status -eq $known.Status) -and ($unk.Body -eq $known.Body)
    Check 'AUTH-R2' 'a reset request for an unknown email looks the same and sends nothing' 'same status and body, no email' "status $($unk.Status) and $($known.Status), identical body: $($unk.Body -eq $known.Body), emails added: $($after - $before)" ($same -and ($after -eq $before))

    # R3: only a hash is stored
    $c3 = New-ResetCase 'plain'
    $stored = Invoke-Sql ("SELECT coalesce(reset_token, '') FROM users WHERE lower(email) = {0}" -f (Get-SqlLiteral $c3.User.Email.ToLower()))
    if (-not $stored) { Skip-Reset 'AUTH-R3' 'the value stored in the database is not itself a usable reset token' }
    else {
        $r3 = Invoke-AuthReset $stored (New-ResetPassword)
        Check 'AUTH-R3' 'the value stored in the database is not itself a usable reset token' '401 (only a hash is stored)' "HTTP $($r3.Status)" ($r3.Status -eq 401)
    }

    # R4, R5, R13: the happy path, single use, the "password changed" email
    $c4 = New-ResetCase 'happy'
    if (-not $c4.Token) { Skip-Reset 'AUTH-R4' 'a reset link works'; Skip-Reset 'AUTH-R5' 'a reset token works once'; Skip-Reset 'AUTH-R13' 'a successful reset queues a password-changed email' }
    else {
        $ver = Invoke-AuthHttp -Method POST -Path '/auth/verify-reset-token' -Body (@{ token = $c4.Token } | ConvertTo-Json -Compress)
        $pw1 = New-ResetPassword
        $res = Invoke-AuthReset $c4.Token $pw1
        $newLogin = Get-LoginStatus $c4.User.Email $pw1
        $oldLogin = Get-LoginStatus $c4.User.Email $c4.User.Password
        Check 'AUTH-R4' 'a reset link works: verify, reset, then only the new password logs in' 'verify 200, reset 200, new login 200, old login 401' "verify $($ver.Status), reset $($res.Status), new password $newLogin, old password $oldLogin" (($ver.Status -eq 200) -and ($res.Status -eq 200) -and ($newLogin -eq 200) -and ($oldLogin -eq 401))
        $again = Invoke-AuthReset $c4.Token (New-ResetPassword)
        $stillNew = Get-LoginStatus $c4.User.Email $pw1
        Check 'AUTH-R5' 'a reset token works once' 'the second use is refused (401) and the password is unchanged' "second use $($again.Status), the password from the first reset still logs in: $stillNew" (($res.Status -eq 200) -and ($again.Status -eq 401) -and ($stillNew -eq 200))
        $changed = [int](Invoke-Sql ("SELECT count(*) FROM email_outbox WHERE template_type = 'PASSWORD_CHANGED' AND lower(recipient_email) = {0}" -f (Get-SqlLiteral $c4.User.Email.ToLower())))
        Check 'AUTH-R13' 'a successful reset queues a "your password was changed" email' '1 email' "$changed email(s)" ($changed -eq 1)
    }

    # R6: two simultaneous resets with one token (3 rounds, because a race can be missed)
    $notes = @(); $raceOk = $true
    for ($round = 1; $round -le 3; $round++) {
        $c6 = New-ResetCase "race$round"
        if (-not $c6.Token) { $notes += "round ${round}: no token"; $raceOk = $false; continue }
        $tokenValue = $c6.Token
        $race = @(@((New-ResetPassword), (New-ResetPassword)) | ForEach-Object -Parallel {
            $id = [guid]::NewGuid().ToString('N')
            $bodyFile = Join-Path $using:Tmp "race-$id.body"
            $outFile = Join-Path $using:Tmp "race-$id.out"
            [IO.File]::WriteAllText($bodyFile, (@{ token = $using:tokenValue; newPassword = $_ } | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
            $code = & curl.exe -s -S --max-time 30 -o $outFile -w '%{http_code}' -X POST -H 'Content-Type: application/json' --data-binary "@$bodyFile" ($using:BaseUrl + '/auth/reset-password')
            [pscustomobject]@{ Status = [int]$code }
        } -ThrottleLimit 2)
        $wins = @($race | Where-Object { $_.Status -eq 200 }).Count
        $notes += "round ${round}: $wins of 2 succeeded"
        if ($wins -ne 1) { $raceOk = $false }
    }
    Check 'AUTH-R6' 'two simultaneous resets with one token: exactly one succeeds' 'one success in each of 3 rounds' ($notes -join '; ') $raceOk

    # R7: sessions that existed before the reset
    $c7 = New-ResetCase 'oldsession'
    if (-not $c7.Token) { Skip-Reset 'AUTH-R7' 'after a reset the sessions that existed before it are dead' }
    else {
        $s7 = New-AuthSessionFor $c7.User 'oldsession'
        $access7 = Get-CookieValue $s7.Jar 'access_token'
        $refresh7 = Get-CookieValue $s7.Jar 'refresh_token'
        $before7 = Invoke-AuthHttp -Method GET -Path '/auth/me' -Headers @{ Authorization = "Bearer $access7" }
        Start-Sleep -Seconds 2     # access tokens carry their issue time in whole seconds
        $res7 = Invoke-AuthReset $c7.Token (New-ResetPassword)
        $after7 = Invoke-AuthHttp -Method GET -Path '/auth/me' -Headers @{ Authorization = "Bearer $access7" }
        $ref7 = Invoke-AuthHttp -Method POST -Path '/auth/refresh' -Headers @{ Cookie = "refresh_token=$refresh7" }
        Check 'AUTH-R7' 'after a reset the sessions that existed before it are dead' 'old access token 401 and old refresh token 401' "before the reset $($before7.Status); reset $($res7.Status); old access token now $($after7.Status); old refresh token now $($ref7.Status)" (($before7.Status -eq 200) -and ($res7.Status -eq 200) -and ($after7.Status -eq 401) -and ($ref7.Status -eq 401))
    }

    # R8: tokens in the backend log
    $marker = 'RSTMARK' + [guid]::NewGuid().ToString('N')
    $null = Invoke-AuthHttp -Method GET -Path ('/auth/verify-reset-token?token=' + $marker)
    $null = Invoke-AuthHttp -Method POST -Path ('/auth/verify-reset-token?token=' + $marker) -Body '{"token":"x"}'
    Start-Sleep -Milliseconds 1000
    $log = Read-AuthBackendLog
    $realSeen = $false
    if ($c4.Token) { $realSeen = $log.Contains($c4.Token) }
    Check 'AUTH-R8' 'a reset token never appears in the backend log' 'neither a token in a URL nor a real token' "token in a URL logged: $($log.Contains($marker)); real token logged: $realSeen; log size: $($log.Length) characters" ((-not $log.Contains($marker)) -and (-not $realSeen) -and ($log.Length -gt 0))

    # R9: expiry
    $c9 = New-ResetCase 'expired'
    if (-not $c9.Token) { Skip-Reset 'AUTH-R9' 'an expired reset token is refused' }
    else {
        $null = Invoke-Sql ("UPDATE users SET reset_token_expiry = now() - interval '1 minute' WHERE lower(email) = {0}" -f (Get-SqlLiteral $c9.User.Email.ToLower()))
        $r9 = Invoke-AuthReset $c9.Token (New-ResetPassword)
        Check 'AUTH-R9' 'an expired reset token is refused' '401' "HTTP $($r9.Status)" ($r9.Status -eq 401)
    }

    # R10: the latest request wins
    $c10 = New-ResetCase 'second'
    if (-not $c10.Token) { Skip-Reset 'AUTH-R10' 'a new reset request replaces the previous token' }
    else {
        $null = Invoke-AuthForgot $c10.User.Email
        $second = (Get-TestResetToken $c10.User.Email).Token
        $old10 = Invoke-AuthReset $c10.Token (New-ResetPassword)
        $new10 = Invoke-AuthReset $second (New-ResetPassword)
        Check 'AUTH-R10' 'a new reset request replaces the previous token' 'first token 401, second token 200' "first $($old10.Status), second $($new10.Status), tokens differ: $($second -ne $c10.Token)" (($second -ne $c10.Token) -and ($old10.Status -eq 401) -and ($new10.Status -eq 200))
    }

    # R11: at most 3 emails per hour
    $c11 = New-AuthUser -Tag 'throttle'
    1..5 | ForEach-Object { $null = Invoke-AuthForgot $c11.Email }
    $cnt = (Get-ResetEmailRows $c11.Email).Count
    Check 'AUTH-R11' 'at most 3 reset emails per address per hour' 'exactly 3 emails after 5 requests' "$cnt email(s)" ($cnt -eq 3)

    # R12: a password bcrypt cannot use, and the token must not be burned by the refusal
    $c12 = New-ResetCase 'long'
    if (-not $c12.Token) { Skip-Reset 'AUTH-R12' 'an over-long password is refused without using up the token' }
    else {
        $long = Invoke-AuthReset $c12.Token ('Aa1-' + ('x' * 76))
        $ok12 = Invoke-AuthReset $c12.Token (New-ResetPassword)
        Check 'AUTH-R12' 'an over-long password is refused without using up the token' '400, then the same token still works (200)' "over-long password $($long.Status), normal password with the same token $($ok12.Status)" (($long.Status -eq 400) -and ($ok12.Status -eq 200))
    }

    # R14: the token leaves the outbox once the email is sent (a send is simulated the way the worker records it)
    $c14 = New-ResetCase 'scrub'
    $l14 = Get-SqlLiteral $c14.User.Email.ToLower()
    $total = [int](Invoke-Sql "SELECT count(*) FROM email_outbox WHERE template_type = 'PASSWORD_RESET' AND lower(recipient_email) = $l14")
    $null = Invoke-Sql "UPDATE email_outbox SET status = 'sent', sent_at = now(), processed_at = now() WHERE template_type = 'PASSWORD_RESET' AND lower(recipient_email) = $l14"
    $left = [int](Invoke-Sql "SELECT count(*) FROM email_outbox WHERE template_type = 'PASSWORD_RESET' AND lower(recipient_email) = $l14 AND payload ? 'token'")
    Check 'AUTH-R14' 'once a reset email is sent, the token is removed from the outbox' '1 email row and no token left in it' "$total row(s), $left still holding a token" (($total -ge 1) -and ($left -eq 0))

    # R15: the token does not travel in a URL
    $g = Invoke-AuthHttp -Method GET -Path '/auth/verify-reset-token?token=0'
    Check 'AUTH-R15' 'the token cannot be sent in a URL: the verify route accepts only a request body' 'GET answers 404 or 405' "GET answered $($g.Status)" (@(404, 405) -contains $g.Status)
}
