# audit/suites/auth/checks-ratelimit.ps1 : the rate limits as a real client sees them (AUTH-Q1 to AUTH-Q6).
#
# The main AUTH backend skips the limiter for localhost, otherwise the suite would throttle itself. These checks start their own
# copies of the same build on ports 8082 to 8084 with that exemption off and talk to them with curl.

function Invoke-QHttp {
    param([string]$Base, [string]$Method, [string]$Path, [string]$Body = '', [hashtable]$Headers = @{}, [string]$Jar = '')
    $id = [guid]::NewGuid().ToString('N').Substring(0, 8)
    $outFile = Join-Path $Tmp "q-$id.out"
    $bodyFile = Join-Path $Tmp "q-$id.body"
    $curlArgs = @('-s', '-S', '--max-time', '20', '-o', $outFile, '-w', '%{http_code}', '-X', $Method)
    foreach ($k in $Headers.Keys) { $curlArgs += @('-H', ($k + ': ' + $Headers[$k])) }
    if ($Jar) { $curlArgs += @('-b', $Jar, '-c', $Jar) }
    if ($Body) {
        [IO.File]::WriteAllText($bodyFile, $Body, (New-Object Text.UTF8Encoding $false))
        $curlArgs += @('-H', 'Content-Type: application/json', '--data-binary', "@$bodyFile")
    }
    $curlArgs += ($Base + $Path)
    $code = (& curl.exe @curlArgs 2>$null | Out-String).Trim()
    $text = ''
    if (Test-Path -LiteralPath $outFile) { $text = [IO.File]::ReadAllText($outFile) }
    Remove-Item -LiteralPath $outFile, $bodyFile -Force -ErrorAction SilentlyContinue
    $json = $null
    try { $json = $text | ConvertFrom-Json -ErrorAction Stop } catch { $json = $null }
    $status = 0
    [void][int]::TryParse($code, [ref]$status)
    [pscustomobject]@{ Status = $status; Body = $text; Json = $json }
}

function Start-QBackend([int]$Port, [string]$ClientIpHeader = '', [string]$ProxySecret = '') {
    $exe = Join-Path $Tmp 'eventify-backend.exe'
    if (-not (Test-Path -LiteralPath $exe)) { return [pscustomobject]@{ Ok = $false; Why = 'the backend build was not found where the suite puts it'; Proc = $null } }
    if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { return [pscustomobject]@{ Ok = $false; Why = "port $Port is busy"; Proc = $null } }
    $workDir = $BackendDir
    if (-not $workDir) { $workDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\backend')).Path }
    $names = 'PORT', 'GIN_MODE', 'SKIP_LOCALHOST_RATE_LIMIT', 'RATE_LIMIT_EXEMPT_CIDRS', 'CLIENT_IP_HEADER', 'PROXY_SHARED_SECRET'
    $saved = @{}
    foreach ($n in $names) { $saved[$n] = [Environment]::GetEnvironmentVariable($n) }
    $p = $null
    try {
        [Environment]::SetEnvironmentVariable('PORT', "$Port")
        [Environment]::SetEnvironmentVariable('GIN_MODE', 'release')   # not debug: a .env that says debug would exempt localhost once the .env is honoured (F431)
        [Environment]::SetEnvironmentVariable('SKIP_LOCALHOST_RATE_LIMIT', 'false')
        [Environment]::SetEnvironmentVariable('RATE_LIMIT_EXEMPT_CIDRS', $null)
        if ($ClientIpHeader) { [Environment]::SetEnvironmentVariable('CLIENT_IP_HEADER', $ClientIpHeader) } else { [Environment]::SetEnvironmentVariable('CLIENT_IP_HEADER', $null) }
        if ($ProxySecret) { [Environment]::SetEnvironmentVariable('PROXY_SHARED_SECRET', $ProxySecret) } else { [Environment]::SetEnvironmentVariable('PROXY_SHARED_SECRET', $null) }
        $p = Start-Process -FilePath $exe -WorkingDirectory $workDir -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $Tmp "q-backend-$Port.out.log") -RedirectStandardError (Join-Path $Tmp "q-backend-$Port.err.log")
    }
    finally { foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $saved[$n]) } }
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if ($p.HasExited) { return [pscustomobject]@{ Ok = $false; Why = "the copy on port $Port exited early; see $Tmp\q-backend-$Port.err.log"; Proc = $null } }
        if ((Invoke-QHttp -Base "http://localhost:$Port" -Method GET -Path '/health').Status -eq 200) { return [pscustomobject]@{ Ok = $true; Why = ''; Proc = $p } }
    }
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
    [pscustomobject]@{ Ok = $false; Why = "the copy on port $Port did not answer /health within 30 seconds"; Proc = $null }
}

function Stop-QBackend($Instance) {
    if ($Instance -and $Instance.Proc) { Stop-Process -Id $Instance.Proc.Id -Force -ErrorAction SilentlyContinue }
}

function Skip-Q([string[]]$Ids, [string]$Why) {
    foreach ($id in $Ids) { Add-Result $id 'a rate limit check' 'a second backend to test against' 'not available' 'SKIP' $Why }
}

function Test-AuthRateLimits {
    $login = { @{ email = ('audit_auth_rl_' + [guid]::NewGuid().ToString('N').Substring(0, 10) + '@example.com'); password = 'Wrong-Password-1' } | ConvertTo-Json -Compress }

    # AUTH-Q0: the main test backend must not throttle the suite's own calls (it exempts localhost). If this is red, the 429 answers
    # elsewhere in the report are explained by it: the backend was started without SKIP_LOCALHOST_RATE_LIMIT=true.
    $q0 = @(1..14 | ForEach-Object { (Invoke-AuthHttp -Method POST -Path '/auth/login' -Body (& $login)).Status })
    Check 'AUTH-Q0' 'the main test backend does not throttle the suite (localhost is exempt there)' 'no 429 in 14 login attempts' ('statuses: ' + ($q0 -join ' ')) (@($q0 | Where-Object { $_ -eq 429 }).Count -eq 0)

    # copy A: no client-address header is trusted (a fresh limiter, so the first 10 attempts get through)
    $a = Start-QBackend 8082 ''
    if (-not $a.Ok) { Skip-Q @('AUTH-Q1', 'AUTH-Q2', 'AUTH-Q3', 'AUTH-Q4') $a.Why }
    else {
        try {
            $base = 'http://localhost:8082'
            $codes = @(); $first = 0; $blocked = $null
            for ($i = 1; $i -le 16; $i++) {
                $r = Invoke-QHttp -Base $base -Method POST -Path '/auth/login' -Body (& $login)
                $codes += $r.Status
                if (($r.Status -eq 429) -and ($first -eq 0)) { $first = $i; $blocked = $r }
            }
            Check 'AUTH-Q1' 'the login route stops a burst of wrong passwords from one address' 'about 10 answered 401, then 429' ('statuses: ' + ($codes -join ' ') + $(if ($first -eq 0) { ' (never refused: is localhost exempt in this copy? check GIN_MODE and SKIP_LOCALHOST_RATE_LIMIT)' } else { '' })) (($first -ge 10) -and ($first -le 13))

            $q2 = $null
            if ($blocked) { $q2 = Get-Prop $blocked.Json 'code' }
            Check 'AUTH-Q2' 'the refusal carries the code RATE_LIMITED' '429 RATE_LIMITED' ("first refusal at attempt $first, code: [$q2]") (($first -gt 0) -and ($q2 -eq 'RATE_LIMITED'))

            # the address is already out of allowance: a token may refill every 10 seconds, so one request may slip through
            $spoofed = @(1..6 | ForEach-Object { (Invoke-QHttp -Base $base -Method POST -Path '/auth/login' -Body (& $login) -Headers @{ 'X-Forwarded-For' = "203.0.113.$_"; 'X-Real-IP' = "198.51.100.$_" }).Status })
            $through = @($spoofed | Where-Object { $_ -ne 429 }).Count
            Check 'AUTH-Q3' 'made-up X-Forwarded-For and X-Real-IP headers give no fresh allowance' 'at most 1 of 6 gets through' ("$through of 6 got through (" + ($spoofed -join ' ') + ')') ($through -le 1)

            $claims = @(@{ 'X-Forwarded-For' = '127.0.0.1' }, @{ 'X-Real-IP' = '127.0.0.1' }, @{ 'Forwarded' = 'for=127.0.0.1' }, @{ 'X-Client-IP' = '127.0.0.1' })
            $claimed = @($claims | ForEach-Object { (Invoke-QHttp -Base $base -Method POST -Path '/auth/login' -Body (& $login) -Headers $_).Status })
            $slipped = @($claimed | Where-Object { $_ -ne 429 }).Count
            Check 'AUTH-Q4' 'claiming to be localhost in a header does not switch the limiter off' 'at most 1 of 4 gets through' ("$slipped of 4 got through (" + ($claimed -join ' ') + ')') ($slipped -le 1)
        }
        finally { Stop-QBackend $a }
    }

    # copy B: a fresh limiter for the session calls
    $b = Start-QBackend 8083 ''
    if (-not $b.Ok) { Skip-Q @('AUTH-Q5') $b.Why }
    else {
        try {
            $u = New-AuthUser -Tag 'ratelimit'
            $baseB = 'http://localhost:8083'
            $jar = Join-Path $Tmp ('q-jar-' + [guid]::NewGuid().ToString('N').Substring(0, 6) + '.txt')
            $li = Invoke-QHttp -Base $baseB -Method POST -Path '/auth/login' -Body (@{ email = $u.Email; password = $u.Password } | ConvertTo-Json -Compress) -Jar $jar
            $me = @(1..30 | ForEach-Object { (Invoke-QHttp -Base $baseB -Method GET -Path '/auth/me' -Jar $jar).Status })
            $ok200 = @($me | Where-Object { $_ -eq 200 }).Count
            $limited = @($me | Where-Object { $_ -eq 429 }).Count
            Check 'AUTH-Q5' 'the calls the app makes all the time (/auth/me) are not throttled like password attempts' '30 of 30 answered 200' ("login $($li.Status); /auth/me: $ok200 answered 200, $limited answered 429") (($li.Status -eq 200) -and ($ok200 -eq 30))
        }
        finally { Stop-QBackend $b }
    }

    # copy D: behind the site proxy. The client address is believed only together with the shared secret (GuardClientIPHeader).
    $proxySecret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $d = Start-QBackend 8085 'X-Bandhit-Client-IP' $proxySecret
    if (-not $d.Ok) { Skip-Q @('AUTH-Q7', 'AUTH-Q8') $d.Why }
    else {
        try {
            $baseD = 'http://localhost:8085'
            $claimed = @(1..13 | ForEach-Object { (Invoke-QHttp -Base $baseD -Method POST -Path '/auth/login' -Body (& $login) -Headers @{ 'X-Bandhit-Client-IP' = "198.51.100.$_" }).Status })
            $refusedD = @($claimed | Where-Object { $_ -eq 429 }).Count
            Check 'AUTH-Q7' 'a request that claims a client address without the shared secret gets no allowance of its own' 'the claims share one allowance: at least 1 of 13 is refused' ('statuses: ' + ($claimed -join ' ')) ($refusedD -ge 1)

            $signed = @{ 'X-Proxy-Secret' = $proxySecret; 'X-Bandhit-Client-IP' = '203.0.113.50' }
            $burst = @(1..13 | ForEach-Object { (Invoke-QHttp -Base $baseD -Method POST -Path '/auth/login' -Body (& $login) -Headers $signed).Status })
            $other = (Invoke-QHttp -Base $baseD -Method POST -Path '/auth/login' -Body (& $login) -Headers @{ 'X-Proxy-Secret' = $proxySecret; 'X-Bandhit-Client-IP' = '203.0.113.51' }).Status
            $again = (Invoke-QHttp -Base $baseD -Method POST -Path '/auth/login' -Body (& $login) -Headers $signed).Status
            Check 'AUTH-Q8' 'with the shared secret each forwarded client has its own allowance' 'client .50 is refused after its burst, client .51 is not' ('client .50: ' + ($burst -join ' ') + "; client .51: $other; client .50 again: $again") ((@($burst | Where-Object { $_ -eq 429 }).Count -ge 1) -and ($other -ne 429) -and ($again -eq 429))
        }
        finally { Stop-QBackend $d }
    }

    # copy C: production setting, the client address comes from the header the edge sets
    $c = Start-QBackend 8084 'X-Real-IP'
    if (-not $c.Ok) { Skip-Q @('AUTH-Q6') $c.Why }
    else {
        try {
            $baseC = 'http://localhost:8084'
            $one = @(1..13 | ForEach-Object { (Invoke-QHttp -Base $baseC -Method POST -Path '/auth/login' -Body (& $login) -Headers @{ 'X-Real-IP' = '198.51.100.7' }).Status })
            $other = (Invoke-QHttp -Base $baseC -Method POST -Path '/auth/login' -Body (& $login) -Headers @{ 'X-Real-IP' = '198.51.100.8' }).Status
            $again = (Invoke-QHttp -Base $baseC -Method POST -Path '/auth/login' -Body (& $login) -Headers @{ 'X-Real-IP' = '198.51.100.7' }).Status
            Check 'AUTH-Q6' 'with CLIENT_IP_HEADER=X-Real-IP every client has its own allowance' 'client .7 is refused after its burst, client .8 is not' ('client .7: ' + ($one -join ' ') + "; client .8: $other; client .7 again: $again") ((@($one | Where-Object { $_ -eq 429 }).Count -ge 1) -and ($other -ne 429) -and ($again -eq 429))
        }
        finally { Stop-QBackend $c }
    }
}
