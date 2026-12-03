# audit/suites/auth/checks-vendor-guard.ps1 : a signed-in customer without a vendor profile on vendor-only routes (AUTH-P6, AUTH-P7).

function Test-AuthVendorGuard {
    $u = New-AuthUser -Tag 'novendor'
    $s = New-AuthSessionFor $u 'novendor'
    $h = @{}; $h[$CsrfHeader] = $s.Csrf
    $r = Invoke-AuthHttp -Method POST -Path '/api/v1/subscription/initiate' -Jar $s.Jar -Headers $h -Body '{"tier":"basic"}'
    Check 'AUTH-P6' 'a customer without a vendor profile is refused a vendor-only action with 403, not a server error' '403' "$($r.Status)" ($r.Status -eq 403)
    $m = Invoke-AuthHttp -Method GET -Path '/api/v1/subscription/me' -Jar $s.Jar
    Check 'AUTH-P7' 'a customer without a vendor profile is refused /subscription/me with 403' '403' "$($m.Status)" ($m.Status -eq 403)
}
