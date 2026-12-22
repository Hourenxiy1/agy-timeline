# 启动 agy-timeline 第一阶段本机只读预览服务（仅监听 127.0.0.1:4188）
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Error "未检测到 Node.js，请先确认 node 已在 PATH 中，或直接双击打开 index.html 查看纯合成示例。"
}

Write-Host "[agy-timeline] 启动只读本地服务 http://127.0.0.1:4188 ..."
Start-Process "http://127.0.0.1:4188"
& $node.Source (Join-Path $Root "server.mjs")
