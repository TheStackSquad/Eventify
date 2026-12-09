# audit/suites/auth/checks-error-codes.ps1 : stable error codes on responses (AUTH-M1 to AUTH-M8).
# The frontend words its messages by these codes, so they must not change by accident.

function Test-AuthErrorCodes {
    $u = New-AuthUser -Tag 'codes'

    $wrong = @{ email = $u.Email; password = 'Wrong-Password-1' } | ConvertTo-Json -Compress
    $r1 = Invoke-AuthHttp -Method POST -Path '/auth/login' -Body $wrong
    $c1 = Get-Prop $r1.Json 'code'
    Check 'AUTH-M1' 'a wrong password answers with the code INVALID_CREDENTIALS' '401 INVALID_CREDENTIALS' "$($r1.Status) $c1" (($r1.Status -eq 401) -and ($c1 -eq 'INVALID_CREDENTIALS'))

    $l = New-AuthUser -Tag 'codeslock'
    $lw = @{ email = $l.Email; password = 'Wrong-Password-1' } | ConvertTo-Json -Compress
    1..5 | ForEach-Object { $null = Invoke-AuthHttp -Method POST -Path '/auth/login' -Body $lw }
    $lb = @{ email = $l.Email; password = $l.Password } | ConvertTo-Json -Compress
    $r2 = Invoke-AuthHttp -Method POST -Path '/auth/login' -Body $lb
    $c2 = Get-Prop $r2.Json 'code'
    Check 'AUTH-M2' 'a locked account answers with the code ACCOUNT_LOCKED' '403 ACCOUNT_LOCKED' "$($r2.Status) $c2" (($r2.Status -eq 403) -and ($c2 -eq 'ACCOUNT_LOCKED'))

    $sp = Get-SignupPath
    if (-not $sp) { Add-Result 'AUTH-M3' 'a duplicate sign-up answers with the code EMAIL_TAKEN' 'the sign-up route found in router.go' 'not found' 'SKIP' }
    else {
        $dupBody = @{ name = 'Audit Codes'; email = $u.Email; password = ('Aa1!' + [guid]::NewGuid().ToString('N')) } | ConvertTo-Json -Compress
        $r3 = Invoke-AuthHttp -Method POST -Path $sp -Body $dupBody
        $c3 = Get-Prop $r3.Json 'code'
        Check 'AUTH-M3' 'a duplicate sign-up answers with the code EMAIL_TAKEN' '409 EMAIL_TAKEN' "$($r3.Status) $c3" (($r3.Status -eq 409) -and ($c3 -eq 'EMAIL_TAKEN'))
    }

    $r4 = Invoke-AuthHttp -Method GET -Path '/auth/me'
    $c4 = Get-Prop $r4.Json 'code'
    Check 'AUTH-M4' 'a request without a session answers with the code AUTH_REQUIRED' '401 AUTH_REQUIRED' "$($r4.Status) $c4" (($r4.Status -eq 401) -and ($c4 -eq 'AUTH_REQUIRED'))

    $r5 = Invoke-AuthReset ('0' * 64) (New-ResetPassword)
    $c5 = Get-Prop $r5.Json 'code'
    Check 'AUTH-M5' 'an invalid reset token answers with the code RESET_LINK_INVALID' '401 RESET_LINK_INVALID' "$($r5.Status) $c5" (($r5.Status -eq 401) -and ($c5 -eq 'RESET_LINK_INVALID'))

    $cust = New-AuthUser -Tag 'codescust'
    $cs = New-AuthSessionFor $cust 'codescust'
    $r6 = Invoke-AuthHttp -Method GET -Path '/api/v1/admin/feedback' -Jar $cs.Jar
    $c6 = Get-Prop $r6.Json 'code'
    Check 'AUTH-M6' 'a customer on an admin route answers with the code ADMIN_ONLY' '403 ADMIN_ONLY' "$($r6.Status) $c6" (($r6.Status -eq 403) -and ($c6 -eq 'ADMIN_ONLY'))

    $ok = Invoke-AuthHttp -Method POST -Path '/auth/login' -Body (@{ email = $u.Email; password = $u.Password } | ConvertTo-Json -Compress)
    $c7 = Get-Prop $ok.Json 'code'
    Check 'AUTH-M7' 'a success response never gains a code' '200 and no code' "$($ok.Status), code: [$c7]" (($ok.Status -eq 200) -and ($null -eq $c7))

    $h = @{}; $h[$CsrfHeader] = $cs.Csrf
    $r8 = Invoke-AuthHttp -Method POST -Path '/api/v1/subscription/initiate' -Jar $cs.Jar -Headers $h -Body '{"tier":"basic"}'
    $c8 = Get-Prop $r8.Json 'code'
    Check 'AUTH-M8' 'a code that a handler sets itself is kept' '403 VENDOR_PROFILE_REQUIRED' "$($r8.Status) $c8" (($r8.Status -eq 403) -and ($c8 -eq 'VENDOR_PROFILE_REQUIRED'))
}
