# 停止 agy-timeline 左侧伴生抽屉守护进程（兼容 node.exe 与 Sidecar Antigravity.exe）并清理宿主 DOM 注入层
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$DrawerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $DrawerDir
$DaemonScript = [IO.Path]::GetFullPath((Join-Path $DrawerDir "daemon.mjs"))
if (-not [string]::IsNullOrWhiteSpace($env:AGY_TIMELINE_DRAWER_RUNTIME_PATH)) {
    $rawRuntime = $env:AGY_TIMELINE_DRAWER_RUNTIME_PATH.Trim()
    if ([IO.Path]::IsPathRooted($rawRuntime) -and $rawRuntime -match '^(?:[A-Za-z]:[\\/]|\\\\)') {
        $RuntimePath = [IO.Path]::GetFullPath($rawRuntime)
    } else {
        $RuntimePath = [IO.Path]::GetFullPath((Join-Path $RepoRoot $rawRuntime))
    }
} else {
    $RuntimePath = Join-Path $env:LOCALAPPDATA "agy-timeline-drawer\runtime.json"
}

function Resolve-NodeExecutable {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
        return $cmd.Source
    }
    $fallback = "C:\Program Files\nodejs\node.exe"
    if (Test-Path -LiteralPath $fallback) {
        return $fallback
    }
    return $null
}

function Get-CmdLineTokens {
    param([string]$CmdLine)
    if ([string]::IsNullOrWhiteSpace($CmdLine)) { return @() }
    $list = @()
    foreach ($m in [regex]::Matches($CmdLine, '(?:"([^"]*)"|(\S+))')) {
        if ($m.Groups[1].Success) { $list += $m.Groups[1].Value } else { $list += $m.Groups[2].Value }
    }
    return $list
}

function Get-DrawerEntryToken {
    param([string[]]$Tokens)
    if (-not $Tokens -or $Tokens.Count -lt 2) { return $null }
    $flagsWithVal = @('-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '-C', '--conditions')
    $evalFlags = @('-e', '--eval', '-p', '--print', '-c', '--check')
    $expectVal = $false
    $afterDashDash = $false
    for ($i = 1; $i -lt $Tokens.Count; $i++) {
        $tok = [string]$Tokens[$i]
        if ($expectVal) {
            $expectVal = $false
            continue
        }
        if (-not $afterDashDash) {
            if ($tok -eq '--') {
                $afterDashDash = $true
                continue
            }
            if ($evalFlags -contains $tok) {
                return $null
            }
            if ($flagsWithVal -contains $tok) {
                $expectVal = $true
                continue
            }
            if ($tok.StartsWith('-')) {
                continue
            }
        }
        return @{ Token = $tok; Index = $i }
    }
    return $null
}

function Test-IsDrawerDaemonProcess {
    param(
        [Parameter(Mandatory = $true)][string]$ProcessName,
        [AllowEmptyString()][string]$CommandLine,
        [int]$ProcessId = 0,
        [int]$VerifiedRuntimePid = 0,
        [string]$ExpectedScriptPath = $DaemonScript,
        [string]$DeployedPluginRoot = (Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-timeline")
    )
    $nameLower = $ProcessName.ToLowerInvariant()
    if ($nameLower -ne "node.exe" -and $nameLower -ne "antigravity.exe") {
        return $false
    }
    $tokens = @(Get-CmdLineTokens -CmdLine $CommandLine)
    if ($tokens.Count -lt 2) { return $false }

    # 严禁匹配 Antigravity 主界面、renderer、GPU 或 utility 子进程
    foreach ($t in $tokens) {
        if ($t -match '^--type=') { return $false }
    }

    $entry = Get-DrawerEntryToken -Tokens $tokens
    if (-not $entry) { return $false }

    $entryIdx = [int]$entry.Index
    for ($j = $entryIdx + 1; $j -lt $tokens.Count; $j++) {
        if ($tokens[$j] -eq '--remove') { return $false }
    }

    $entryRaw = [string]$entry.Token
    $entryNorm = $entryRaw.Replace('\', '/').Trim()
    if ($entryNorm -notmatch '(?:^|/)drawer/daemon\.mjs$') {
        return $false
    }

    $pidMatches = ($VerifiedRuntimePid -gt 0 -and $ProcessId -eq $VerifiedRuntimePid)
    $isRooted = [IO.Path]::IsPathRooted($entryRaw) -and ($entryRaw -match '^(?:[A-Za-z]:[\\/]|\\\\)')

    if ($isRooted) {
        try {
            $entryFull = [IO.Path]::GetFullPath($entryRaw)
            if ($ExpectedScriptPath -and [string]::Equals($entryFull, [IO.Path]::GetFullPath($ExpectedScriptPath), [StringComparison]::OrdinalIgnoreCase)) {
                return $true
            }
            if ($DeployedPluginRoot) {
                $deployedScript = [IO.Path]::GetFullPath((Join-Path $DeployedPluginRoot "drawer\daemon.mjs"))
                if ([string]::Equals($entryFull, $deployedScript, [StringComparison]::OrdinalIgnoreCase)) {
                    return $true
                }
            }
        } catch {
            return $false
        }
        # 跨目录的同名 drawer/daemon.mjs 必须结合经 /health 验真的运行态 PID 才能识别，严禁误杀其他项目进程
        return $pidMatches
    }

    # 相对路径（如 Sidecar 的 ../../drawer/daemon.mjs）必须结合经 /health 验真的运行态 PID
    return $pidMatches
}

function Get-VerifiedRuntimePid {
    param([string]$RtPath)
    if (-not (Test-Path -LiteralPath $RtPath)) { return 0 }
    try {
        $raw = (Get-Content -LiteralPath $RtPath -Raw -Encoding UTF8).TrimStart([char]0xFEFF)
        if ([string]::IsNullOrWhiteSpace($raw)) { return 0 }
        $rt = $raw | ConvertFrom-Json
        if (-not $rt -or [int]$rt.port -le 0 -or [int]$rt.pid -le 0) { return 0 }
        $healthUrl = "http://127.0.0.1:$([int]$rt.port)/health"
        $health = Invoke-RestMethod -Uri $healthUrl -Method Get -TimeoutSec 2
        if ($health -and $health.ok -eq $true -and $health.service -eq "agy-timeline-drawer") {
            $healthPid = 0
            if ($null -ne $health.pid -and [int]::TryParse([string]$health.pid, [ref]$healthPid) -and $healthPid -gt 0 -and $healthPid -eq [int]$rt.pid) {
                return [int]$rt.pid
            }
        }
    } catch {
        return 0
    }
    return 0
}

if ($env:AGY_TIMELINE_DRAWER_TEST_LOAD_ONLY -eq '1') {
    return
}

$verifiedPid = Get-VerifiedRuntimePid -RtPath $RuntimePath
$procs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'Antigravity.exe'" -ErrorAction SilentlyContinue
$stoppedCount = 0
$stoppedSidecar = $false
foreach ($p in $procs) {
    if (Test-IsDrawerDaemonProcess -ProcessName ([string]$p.Name) -CommandLine ([string]$p.CommandLine) -ProcessId ([int]$p.ProcessId) -VerifiedRuntimePid $verifiedPid) {
        if ([string]$p.CommandLine -match '(?:^|\s)--sidecar(?:\s|$)') {
            $stoppedSidecar = $true
        }
        Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
        $stoppedCount++
    }
}

$NodeExe = Resolve-NodeExecutable
if ($NodeExe) {
    & $NodeExe $DaemonScript --remove
    if ($LASTEXITCODE -ne 0) {
        throw "清理宿主页面注入层失败（退出码 $LASTEXITCODE）。"
    }
}

Write-Host "[agy-timeline-drawer] 已停止守护进程（$stoppedCount 个）并清理全部注入界面。"
if ($stoppedSidecar) {
    Write-Host "[agy-timeline-drawer] 提示：检测到 Sidecar 托管进程；若需永久停用自动拉起，请在 Plugins 面板关闭 AGY Timeline。"
}
