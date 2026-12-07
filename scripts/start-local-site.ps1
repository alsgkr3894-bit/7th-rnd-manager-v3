[CmdletBinding()]
param(
  [switch]$OpenBrowser,
  [switch]$ShowStatus,
  # 사내 LAN의 다른 PC가 접속할 수 있도록 0.0.0.0 에 바인딩하고 API의 LAN 허용을 켠다.
  # 방화벽 TCP 3000 인바운드 규칙은 관리자 권한이 필요하므로 별도로 한 번 등록해야 한다.
  [switch]$Lan,
  [int]$TimeoutSeconds = 180
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $scriptDir '..')).Path
Set-Location -LiteralPath $root
$dbStartScript = Join-Path $scriptDir 'start-local-postgres.ps1'
$siteUrl = 'http://localhost:3000/login'
# Public liveness endpoint: /api/db/health requires login (401), so it always warned.
$healthUrl = 'http://localhost:3000/api/ping'
$stdoutLog = Join-Path $root '.local-site.out.log'
$stderrLog = Join-Path $root '.local-site.err.log'
$prepareLog = Join-Path $root '.local-site.prepare.log'
# 부팅 때 자동 시작은 창이 숨겨져 있어 실패해도 흔적이 없었다 — 단계별로 여기에 남긴다(2026-12-04)
$startLog = Join-Path $root '.local-site.start.log'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source

function Write-Log {
  param([string]$Message)

  try {
    if ((Test-Path $startLog) -and ((Get-Item $startLog).Length -gt 200KB)) {
      Remove-Item $startLog -Force
    }
    Add-Content -Path $startLog -Encoding UTF8 -Value ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message)
  } catch {}
}

function Write-Status {
  param([string]$Message)

  Write-Log $Message
  if ($ShowStatus) {
    Write-Host $Message
  }
}

function Normalize-ProcessPathEnvironment {
  $environment = [Environment]::GetEnvironmentVariables('Process')
  $pathKeys = @($environment.Keys | Where-Object {
      [string]::Equals($_, 'Path', [StringComparison]::OrdinalIgnoreCase)
    })

  if ($pathKeys.Count -le 1) {
    return
  }

  $preferredKey = @($pathKeys | Where-Object { $_ -ceq 'Path' } | Select-Object -First 1)[0]
  if ([string]::IsNullOrWhiteSpace($preferredKey)) {
    $preferredKey = $pathKeys[0]
  }

  $pathValue = [string]$environment[$preferredKey]
  foreach ($pathKey in $pathKeys) {
    [Environment]::SetEnvironmentVariable($pathKey, $null, 'Process')
  }
  [Environment]::SetEnvironmentVariable('Path', $pathValue, 'Process')
}

function Test-UrlReady {
  param([string]$Url)

  try {
    $response = Invoke-WebRequest -UseBasicParsing $Url -TimeoutSec 8
    return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500
  } catch {
    return $false
  }
}

function Wait-ForUrl {
  param(
    [string]$Url,
    [int]$Seconds,
    [System.Diagnostics.Process]$Process = $null,
    [string]$ErrorLog = $null
  )

  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    if ($Process -and $Process.HasExited) {
      $tail = ''
      if ($ErrorLog -and (Test-Path $ErrorLog)) {
        $tail = (Get-Content $ErrorLog -Tail 20 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
      }
      throw "Local site process exited before readiness with code $($Process.ExitCode).$([Environment]::NewLine)$tail"
    }

    if (Test-UrlReady $Url) {
      return $true
    }
    Start-Sleep -Seconds 3
  }

  return $false
}

function Get-PortListener {
  param([int]$Port)

  try {
    $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop |
      Select-Object -First 1

    if ($listener) {
      return [pscustomobject]@{
        OwningProcess = $listener.OwningProcess
        Source = 'Get-NetTCPConnection'
      }
    }
  } catch {}

  try {
    $wantedPort = ":$Port"
    $lines = netstat -ano -p tcp
    foreach ($line in $lines) {
      $parts = $line.Trim() -split '\s+'
      if ($parts.Count -lt 5 -or $parts[0] -ne 'TCP') {
        continue
      }

      $localAddress = $parts[1]
      $state = $parts[3]
      $pid = $parts[4]
      if ($state -eq 'LISTENING' -and $localAddress.EndsWith($wantedPort) -and $pid -match '^\d+$') {
        return [pscustomobject]@{
          OwningProcess = [int]$pid
          Source = 'netstat'
        }
      }
    }
  } catch {}

  return $null
}

trap {
  Write-Log ('FAILED: ' + $_.Exception.Message)
  break
}

Write-Log ('start-local-site begin (OpenBrowser=' + $OpenBrowser + ', Lan=' + $Lan + ')')

if (!(Test-Path $dbStartScript)) {
  throw "DB start script was not found: $dbStartScript"
}

Write-Status 'Starting local PostgreSQL if needed...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $dbStartScript
if ($LASTEXITCODE -ne 0) {
  throw "Local PostgreSQL startup failed with exit code $LASTEXITCODE."
}

if (Test-UrlReady $siteUrl) {
  Write-Status 'Local site is already running on http://localhost:3000.'
} else {
  $siteProcess = $null
  $portOwner = Get-PortListener 3000

  if ($portOwner) {
    Write-Status "Port 3000 is already listening by process $($portOwner.OwningProcess). Waiting for the site..."
  } else {
    if ($Lan) {
      # Start-Process는 부모 프로세스 환경을 상속하므로 여기서 설정하면 dev 서버에 전달된다.
      $env:RND_SITE_HOST = '0.0.0.0'
      $env:RND_ALLOW_LAN = '1'
      Write-Status 'Starting local site server on 0.0.0.0:3000 (LAN enabled)...'
    } else {
      Write-Status 'Starting local site server on http://localhost:3000...'
    }
    Normalize-ProcessPathEnvironment
    $prepare = Start-Process `
      -NoNewWindow `
      -Wait `
      -FilePath $node `
      -ArgumentList @('scripts/prepare-dev.mjs', '--kill') `
      -RedirectStandardError $prepareLog `
      -PassThru
    if ($prepare.ExitCode -ne 0) {
      $detail = (Get-Content $prepareLog -Encoding UTF8 -TotalCount 20) -join [Environment]::NewLine
      throw "Local site prepare-dev failed with exit code $($prepare.ExitCode).$([Environment]::NewLine)$detail"
    }

    $siteProcess = Start-Process `
      -WindowStyle Hidden `
      -FilePath $node `
      -ArgumentList @('scripts/start-next-dev-server.mjs') `
      -WorkingDirectory $root `
      -RedirectStandardOutput $stdoutLog `
      -RedirectStandardError $stderrLog `
      -PassThru
  }

  if (!(Wait-ForUrl $siteUrl $TimeoutSeconds $siteProcess $stderrLog)) {
    # 아직 컴파일 중일 수 있다 — 서버는 계속 떠 있으니 창은 열어 두고(로딩 후 표시) 실패로 기록한다
    Write-Log 'Timeout waiting for the site; opening the browser anyway.'
    if ($OpenBrowser) { Start-Process $siteUrl | Out-Null }
    throw "Local site did not become ready within $TimeoutSeconds seconds: $siteUrl"
  }

  Start-Sleep -Seconds 2
  if (!(Test-UrlReady $siteUrl)) {
    # 서버는 떠 있다 — 확인 한 번 실패로 브라우저 열기까지 막지 않는다
    Write-Status "Warning: follow-up health check failed: $siteUrl"
  }

  $listener = Get-PortListener 3000
  if (!$listener) {
    Write-Status 'Warning: port 3000 is not listening after readiness.'
  }

  if ($siteProcess -and $siteProcess.HasExited) {
    throw "Local site process exited after readiness with code $($siteProcess.ExitCode)."
  }

  Write-Status 'Local site is ready on http://localhost:3000.'
}

if (Test-UrlReady $healthUrl) {
  Write-Status 'Site ping is responding.'
} else {
  Write-Status 'Warning: site is open, but the ping endpoint did not respond yet.'
}

if ($OpenBrowser) {
  Write-Status "Opening $siteUrl"
  Start-Process $siteUrl | Out-Null
}
