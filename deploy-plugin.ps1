# 将当前 agy-timeline 仓库同步部署为 Antigravity 独立只读 MCP App 插件
# 严禁修改 config.json 或任何现有插件，启用操作由用户在 Plugins 面板手动勾选完成。
$ErrorActionPreference = "Stop"

function Assert-NoReparsePoint {
    param([Parameter(Mandatory = $true)][string]$PathToCheck)
    if (Test-Path -LiteralPath $PathToCheck) {
        $item = Get-Item -LiteralPath $PathToCheck -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "拒绝写入重解析点/软链接路径：$PathToCheck"
        }
    }
}

function Assert-SafeDirectoryChain {
    param(
        [Parameter(Mandatory = $true)][string]$BaseDir,
        [Parameter(Mandatory = $true)][string[]]$Segments
    )
    $curr = $BaseDir
    Assert-NoReparsePoint $curr
    foreach ($seg in $Segments) {
        $curr = Join-Path $curr $seg
        Assert-NoReparsePoint $curr
        if (-not (Test-Path -LiteralPath $curr)) {
            New-Item -ItemType Directory -Force -Path $curr | Out-Null
            Assert-NoReparsePoint $curr
        }
    }
    return $curr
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
    throw "未检测到 Node.js 可执行文件，无法构建 MCP App 单页产物。"
}

$SourceRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$UserRoot = $env:USERPROFILE
Assert-NoReparsePoint $UserRoot

# 1. 自动构建单页产物 dist/app.html 与 dist/inline.html
$NodeExe = Resolve-NodeExecutable
$BuildScript = Join-Path $SourceRoot "scripts\build-mcp-ui.mjs"
Write-Host "[agy-timeline] 正在构建 MCP App 产物 dist\app.html 与 dist\inline.html ..."
& $NodeExe $BuildScript
if ($LASTEXITCODE -ne 0) {
    throw "build-mcp-ui.mjs 执行失败（退出码 $LASTEXITCODE）。"
}

# 2. 从受信任用户目录逐级校验 .gemini\config\plugins\agy-timeline
$PluginRoot = Assert-SafeDirectoryChain -BaseDir $UserRoot -Segments @(".gemini", "config", "plugins", "agy-timeline")

$ExistingManifest = Join-Path $PluginRoot "plugin.json"
if (Test-Path -LiteralPath $ExistingManifest) {
    Assert-NoReparsePoint $ExistingManifest
    $manifestObj = Get-Content -LiteralPath $ExistingManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not ($manifestObj.name -is [string]) -or ($manifestObj.name -cne "agy-timeline")) {
        throw "目标目录已存在其他插件（name=$($manifestObj.name)），已中止覆盖。"
    }
}

$AssetsDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("assets")
$LibDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("lib")
$ParserDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("parser")
$HooksDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("hooks")
$McpDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("mcp")
$DistDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("dist")
$TlSkillDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("skills", "tl")
$DrawerDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("drawer")
$DiagDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("diag")
$DiagFixturesDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("diag", "fixtures")
$SidecarDrawerDir = Assert-SafeDirectoryChain -BaseDir $PluginRoot -Segments @("sidecars", "drawer")

# 3. 同步 MCP App 与 Sidecar 常驻抽屉插件文件（依赖先于入口部署）
$CopyPairs = @(
    @{ Src = (Join-Path $SourceRoot "plugin-manifest\plugin.json"); Dst = (Join-Path $PluginRoot "plugin.json") },
    @{ Src = (Join-Path $SourceRoot "plugin-manifest\mcp_config.json"); Dst = (Join-Path $PluginRoot "mcp_config.json") },
    @{ Src = (Join-Path $SourceRoot "plugin-manifest\hooks.json"); Dst = (Join-Path $PluginRoot "hooks.json") },
    @{ Src = (Join-Path $SourceRoot "lib\command-detect.mjs"); Dst = (Join-Path $LibDir "command-detect.mjs") },
    @{ Src = (Join-Path $SourceRoot "hooks\timeline-nudge.mjs"); Dst = (Join-Path $HooksDir "timeline-nudge.mjs") },
    @{ Src = (Join-Path $SourceRoot "assets\logo.svg"); Dst = (Join-Path $AssetsDir "logo.svg") },
    @{ Src = (Join-Path $SourceRoot "skills\tl\SKILL.md"); Dst = (Join-Path $TlSkillDir "SKILL.md") },
    @{ Src = (Join-Path $SourceRoot "diag\tape.mjs"); Dst = (Join-Path $DiagDir "tape.mjs") },
    @{ Src = (Join-Path $SourceRoot "diag\diag-client.js"); Dst = (Join-Path $DiagDir "diag-client.js") },
    @{ Src = (Join-Path $SourceRoot "diag\fixtures\stress-3lane-classic.json"); Dst = (Join-Path $DiagFixturesDir "stress-3lane-classic.json") },
    @{ Src = (Join-Path $SourceRoot "diag\fixtures\stress-5lane-overflow.json"); Dst = (Join-Path $DiagFixturesDir "stress-5lane-overflow.json") },
    @{ Src = (Join-Path $SourceRoot "diag\fixtures\stress-6lane-waves.json"); Dst = (Join-Path $DiagFixturesDir "stress-6lane-waves.json") },
    @{ Src = (Join-Path $SourceRoot "diag\fixtures\stress-fast-burst.json"); Dst = (Join-Path $DiagFixturesDir "stress-fast-burst.json") },
    @{ Src = (Join-Path $SourceRoot "diag\fixtures\stress-scroll-incoming.json"); Dst = (Join-Path $DiagFixturesDir "stress-scroll-incoming.json") },
    @{ Src = (Join-Path $SourceRoot "parser\sources.mjs"); Dst = (Join-Path $ParserDir "sources.mjs") },
    @{ Src = (Join-Path $SourceRoot "parser\text.mjs"); Dst = (Join-Path $ParserDir "text.mjs") },
    @{ Src = (Join-Path $SourceRoot "parser\subagents.mjs"); Dst = (Join-Path $ParserDir "subagents.mjs") },
    @{ Src = (Join-Path $SourceRoot "parser\branches.mjs"); Dst = (Join-Path $ParserDir "branches.mjs") },
    @{ Src = (Join-Path $SourceRoot "parser.mjs"); Dst = (Join-Path $PluginRoot "parser.mjs") },
    @{ Src = (Join-Path $SourceRoot "summarizer.mjs"); Dst = (Join-Path $PluginRoot "summarizer.mjs") },
    @{ Src = (Join-Path $SourceRoot "server.mjs"); Dst = (Join-Path $PluginRoot "server.mjs") },
    @{ Src = (Join-Path $SourceRoot "index.html"); Dst = (Join-Path $PluginRoot "index.html") },
    @{ Src = (Join-Path $SourceRoot "styles.css"); Dst = (Join-Path $PluginRoot "styles.css") },
    @{ Src = (Join-Path $SourceRoot "app.js"); Dst = (Join-Path $PluginRoot "app.js") },
    @{ Src = (Join-Path $SourceRoot "mock-data.js"); Dst = (Join-Path $PluginRoot "mock-data.js") },
    @{ Src = (Join-Path $SourceRoot "mcp\server.mjs"); Dst = (Join-Path $McpDir "server.mjs") },
    @{ Src = (Join-Path $SourceRoot "mcp\bridge.mjs"); Dst = (Join-Path $McpDir "bridge.mjs") },
    @{ Src = (Join-Path $SourceRoot "dist\app.html"); Dst = (Join-Path $DistDir "app.html") },
    @{ Src = (Join-Path $SourceRoot "dist\inline.html"); Dst = (Join-Path $DistDir "inline.html") },
    @{ Src = (Join-Path $SourceRoot "drawer\daemon.mjs"); Dst = (Join-Path $DrawerDir "daemon.mjs") },
    @{ Src = (Join-Path $SourceRoot "drawer\cdp-client.mjs"); Dst = (Join-Path $DrawerDir "cdp-client.mjs") },
    @{ Src = (Join-Path $SourceRoot "drawer\host-drawer.js"); Dst = (Join-Path $DrawerDir "host-drawer.js") },
    @{ Src = (Join-Path $SourceRoot "drawer\start-drawer.ps1"); Dst = (Join-Path $DrawerDir "start-drawer.ps1") },
    @{ Src = (Join-Path $SourceRoot "drawer\stop-drawer.ps1"); Dst = (Join-Path $DrawerDir "stop-drawer.ps1") },
    @{ Src = (Join-Path $SourceRoot "plugin-manifest\sidecar.json"); Dst = (Join-Path $SidecarDrawerDir "sidecar.json") }
)

# 3.1 写入前全量预检（所有源文件存在、为普通文件且源/目标链均非重解析点）
foreach ($pair in $CopyPairs) {
    if (-not (Test-Path -LiteralPath $pair.Src -PathType Leaf)) {
        throw "部署预检失败，缺少源文件：$($pair.Src)"
    }
    Assert-NoReparsePoint $pair.Src
    Assert-NoReparsePoint $pair.Dst
    if ((Test-Path -LiteralPath $pair.Dst) -and -not (Test-Path -LiteralPath $pair.Dst -PathType Leaf)) {
        throw "部署预检失败，目标路径已存在且非普通文件：$($pair.Dst)"
    }
}

# 3.2 事务化备份与复制（任一步异常立即反向回滚已覆盖/新建文件）
$BackupRoot = Join-Path ([IO.Path]::GetTempPath()) ("agy-timeline-deploy-bak-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $BackupRoot | Out-Null
$BackedUp = New-Object System.Collections.ArrayList
$CreatedFiles = New-Object System.Collections.ArrayList
$CopySucceeded = $false
$RollbackSucceeded = $false
$bakIndex = 0
try {
    foreach ($pair in $CopyPairs) {
        if (Test-Path -LiteralPath $pair.Dst -PathType Leaf) {
            $bakIndex++
            $bakFile = Join-Path $BackupRoot ("bak_" + $bakIndex + "_" + [IO.Path]::GetFileName($pair.Dst))
            Copy-Item -Force -LiteralPath $pair.Dst -Destination $bakFile
            [void]$BackedUp.Add([PSCustomObject]@{ Dst = $pair.Dst; Bak = $bakFile })
        } else {
            [void]$CreatedFiles.Add($pair.Dst)
        }
        Copy-Item -Force -LiteralPath $pair.Src -Destination $pair.Dst
    }
    $CopySucceeded = $true
} catch {
    $origErr = $_
    $rollbackErrors = 0
    Write-Warning "[agy-timeline] 部署复制失败，正在回滚本次改动：$($origErr.Exception.Message)"
    for ($i = $BackedUp.Count - 1; $i -ge 0; $i--) {
        $entry = $BackedUp[$i]
        try {
            Copy-Item -Force -LiteralPath $entry.Bak -Destination $entry.Dst
        } catch {
            $rollbackErrors++
            Write-Warning "[agy-timeline] 回滚旧文件失败（$($entry.Dst)）：$($_.Exception.Message)"
        }
    }
    for ($j = $CreatedFiles.Count - 1; $j -ge 0; $j--) {
        $created = $CreatedFiles[$j]
        if (Test-Path -LiteralPath $created) {
            try {
                Remove-Item -Force -LiteralPath $created
            } catch {
                $rollbackErrors++
                Write-Warning "[agy-timeline] 清理新建文件失败（$created）：$($_.Exception.Message)"
            }
        }
    }
    if ($rollbackErrors -eq 0) {
        $RollbackSucceeded = $true
    } else {
        Write-Warning "[agy-timeline] 回滚存在 $rollbackErrors 项失败，已保留备份目录以便手动恢复：$BackupRoot"
    }
    throw $origErr
} finally {
    if (Test-Path -LiteralPath $BackupRoot) {
        if ($CopySucceeded -or $RollbackSucceeded) {
            try { Remove-Item -Recurse -Force -LiteralPath $BackupRoot } catch {}
        } else {
            Write-Warning "[agy-timeline] 部署未完成或回滚不完整，已保留备份目录：$BackupRoot"
        }
    }
}

# 4. 清理旧版 sidecars\timeline（保留唯一 MCP App「协作时间线」入口）
$LegacySidecarsParent = Join-Path $PluginRoot "sidecars"
$LegacySidecarDir = Join-Path $LegacySidecarsParent "timeline"
Assert-NoReparsePoint $LegacySidecarsParent
Assert-NoReparsePoint $LegacySidecarDir

if (Test-Path -LiteralPath $LegacySidecarDir) {
    $LegacyManifest = Join-Path $LegacySidecarDir "sidecar.json"
    if (Test-Path -LiteralPath $LegacyManifest) {
        Assert-NoReparsePoint $LegacyManifest
        try {
            Remove-Item -Force -LiteralPath $LegacyManifest
        } catch {
            Write-Warning "[agy-timeline] 清理旧 sidecar.json 失败：$($_.Exception.Message)"
        }
    }
    try {
        Remove-Item -Recurse -Force -LiteralPath $LegacySidecarDir
        Write-Host "[agy-timeline] 已清理旧版 sidecars\timeline 目录。"
    } catch {
        Write-Warning "[agy-timeline] 旧版 sidecars\timeline 部分文件可能被旧进程占用：$($_.Exception.Message)"
    }
}

if (Test-Path -LiteralPath $LegacySidecarsParent) {
    $remaining = @(Get-ChildItem -LiteralPath $LegacySidecarsParent -Force -ErrorAction SilentlyContinue)
    if ($remaining.Count -eq 0) {
        try {
            Remove-Item -Force -LiteralPath $LegacySidecarsParent
        } catch {
            # Non-fatal cleanup
        }
    }
}

Write-Host "[agy-timeline] 已完成 MCP App 与 Sidecar 常驻抽屉（sidecars\drawer\sidecar.json）部署：$PluginRoot"

# 5. 若在 Antigravity 环境内执行，尝试触发 MCP 热刷新
if ($env:ANTIGRAVITY_CSRF_TOKEN) {
    $lsAddr = if ($env:ANTIGRAVITY_LS_ADDRESS) { $env:ANTIGRAVITY_LS_ADDRESS } else { "localhost:5387" }
    $refreshUrl = "http://$lsAddr/exa.language_server_pb.LanguageServerService/RefreshMcpServers"
    try {
        $resp = Invoke-RestMethod -Uri $refreshUrl -Method Post `
            -Headers @{ "Content-Type" = "application/json"; "x-codeium-csrf-token" = $env:ANTIGRAVITY_CSRF_TOKEN } `
            -Body '{"serverName":"agy-timeline_timeline"}' `
            -TimeoutSec 3
        Write-Host "[agy-timeline] 已请求 Antigravity 刷新 MCP 服务：agy-timeline_timeline"
    } catch {
        Write-Host "[agy-timeline] 跳过实时 MCP 刷新（可由用户在 MCP Settings 手动重载）：$($_.Exception.Message)"
    }
} else {
    Write-Host "[agy-timeline] 未检测到 ANTIGRAVITY_CSRF_TOKEN，跳过实时 MCP 刷新；请按需重载或新开窗口。"
}

Write-Host "[agy-timeline] 请在 Antigravity -> Plugins 面板确认 AGY Timeline 已启用（本脚本不会改写 config.json）。"
