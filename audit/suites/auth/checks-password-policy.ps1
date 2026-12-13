# audit/suites/auth/checks-password-policy.ps1 : password rules at sign-up and at reset, and the lock after a reset
# (AUTH-A8 to AUTH-A11, AUTH-R16, AUTH-R17).

function Get-SignupPath {
    $top = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
    if (-not $top) { return $null }
    $router = Join-Path $top 'backend\pkg\routes\router.go'
    if (-not (Test-Path -LiteralPath $router)) { return $null }
    $m = [regex]::Match([IO.File]::ReadAllText($router), '\.POST\("((?:/auth)?/(?:signup|sign-up|register))"')
    if (-not $m.Success) { return $null }
    $p = $m.Groups[1].Value
    if ($p.StartsWith('/auth')) { return $p }
    return '/auth' + $p
}

function Invoke-AuthSignupRaw([string]$Path, [string]$Password) {
    $mail = 'audit_auth_pol_' + [guid]::NewGuid().ToString('N').Substring(0, 10) + '@example.com'
    Invoke-AuthHttp -Method POST -Path $Path -Body (@{ name = 'Audit Policy'; email = $mail; password = $Password } | ConvertTo-Json -Compress)
}

function Test-AuthPasswordPolicy {
    $sp = Get-SignupPath
    if (-not $sp) {
        foreach ($id in 'AUTH-A8', 'AUTH-A9', 'AUTH-A10', 'AUTH-A11') { Add-Result $id 'password rules at sign-up' 'the sign-up route found in router.go' 'not found' 'SKIP' }
    }
    else {
        $r8 = Invoke-AuthSignupRaw $sp 'Ab1!xyz'
        Check 'AUTH-A8' 'a password shorter than 8 characters is refused at sign-up' '400' "$($r8.Status)" ($r8.Status -eq 400)
        $r9 = Invoke-AuthSignupRaw $sp 'password123'
        Check 'AUTH-A9' 'a very common password is refused at sign-up' '400' "$($r9.Status)" ($r9.Status -eq 400)
        $r10 = Invoke-AuthSignupRaw $sp '.$AuditPwordHard123'
        Check 'AUTH-A10' 'a good password with symbols such as . and $ is accepted' '201' "$($r10.Status)" ($r10.Status -eq 201)
        $r11 = Invoke-AuthSignupRaw $sp ('Aa1!' + ('x' * 68))
        Check 'AUTH-A11' 'a password of exactly 72 bytes is accepted' '201' "$($r11.Status)" ($r11.Status -eq 201)
    }

    # R16: a refused password must not use up the reset token
    $c16 = New-ResetCase 'policy'
    if (-not $c16.Token) { Add-Result 'AUTH-R16' 'a reset refuses a short and a common password without using up the token' 'a reset token to work with' 'none available' 'SKIP' }
    else {
        $short = Invoke-AuthReset $c16.Token 'Ab1!xyz'
        $common = Invoke-AuthReset $c16.Token 'password123'
        $good = Invoke-AuthReset $c16.Token (New-ResetPassword)
        Check 'AUTH-R16' 'a reset refuses a short and a common password without using up the token' '400, 400, then the same token works (200)' "7 characters $($short.Status); common password $($common.Status); a good password with the same token $($good.Status)" (($short.Status -eq 400) -and ($common.Status -eq 400) -and ($good.Status -eq 200))
    }

    # R17 (F425): a successful reset lifts the account lock
    $c17 = New-ResetCase 'locked'
    if (-not $c17.Token) { Add-Result 'AUTH-R17' 'a successful reset lifts the account lock' 'a reset token to work with' 'none available' 'SKIP' }
    else {
        $wrong = @{ email = $c17.User.Email; password = 'Wrong-Password-1' } | ConvertTo-Json -Compress
        $codes = @(1..5 | ForEach-Object { (Invoke-AuthHttp -Method POST -Path '/auth/login' -Body $wrong).Status })
        $whileLocked = Get-LoginStatus $c17.User.Email $c17.User.Password
        $newPw = New-ResetPassword
        $res = Invoke-AuthReset $c17.Token $newPw
        $after = Get-LoginStatus $c17.User.Email $newPw
        Check 'AUTH-R17' 'a successful reset lifts the account lock' 'locked (403) before the reset, the new password logs in (200) after' "5 wrong passwords: $($codes -join ' '); right password while locked: $whileLocked; reset $($res.Status); new password after the reset: $after" (($whileLocked -eq 403) -and ($res.Status -eq 200) -and ($after -eq 200))
    }
}
