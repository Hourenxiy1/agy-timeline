# `agy-timeline` · Antigravity 主控 × 多路协作时间线

> 纯本地只读协作时间线（面向「Antigravity 主控 + 多路外接 API / 并发子代理 / Swarm 内置池」工作流），当前为 **V5.7** 架构，零 `node_modules` 依赖。

## Windows 朋友 3 步开箱上手指南

1. **环境前提**：Windows 10/11 + **Node.js >= 20**（无需 `npm install`，零 `node_modules`）+ Antigravity 客户端。
2. **一键同步部署插件**：克隆或下载本仓库后，在仓库根目录的 PowerShell 中执行：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File ".\deploy-plugin.ps1"
   ```
   脚本会自动构建 `dist/` 单页产物并同步至 `%USERPROFILE%\.gemini\config\plugins\agy-timeline\`，**不会改写**你的 `config.json` 或其他插件。
3. **启用并查看**：打开 Antigravity 的 **Plugins（插件）** 面板，确认启用 **AGY Timeline**，然后在任意对话中输入 `/tl` 或从右侧辅助栏打开面板。

- **左侧常驻抽屉说明**：依赖 Antigravity 本机调试端口（`DevToolsActivePort` 或 `AG_CDP_PORT`）；未开启调试端口时守护进程会自动静默待命，完全不影响右侧栏面板、聊天区进度卡与独立浏览器预览。
- **AI 摘要（可选）**：设置环境变量 `GEMINI_API_KEY` 即可启用 AI 摘要与互动润色；未配置时自动回退纯本地规则摘要，零费用正常使用。
- **自定义目录（可选）**：如需关联外部账本目录或临时录带目录，可通过环境变量（`AGY_TIMELINE_API_DATA_DIR` / `AGY_TIMELINE_SCRATCH_DIR` / `AGY_TIMELINE_CAPTURES_DIR`）或本地不入 Git 的 `%USERPROFILE%\.gemini\antigravity\plugin_data\agy-timeline\settings.json`（支持 `apiDataDir`、`scratchDir`、`offloadPython`、`offloadScript` 与可选 `privacyTerms` 字符串数组；Windows 路径请写成双反斜杠 `\\` 或正斜杠 `/`）配置；未配置时自动使用通用默认路径。

## 核心形态与使用方式

### 1. 左侧常驻时间线抽屉（Spec 6 · 主力入口）
- 由 `drawer/daemon.mjs` 与 `drawer/cdp-client.mjs` 通过本机 CDP 将 `drawer/host-drawer.js` 幂等注入 Antigravity 宿主左侧边栏，提供可拖拽调宽、折叠/展开与跨窗切换的常驻时间线视图。
- 随插件部署至 `sidecars\drawer\sidecar.json`，日常通过 `drawer/start-drawer.ps1` / `drawer/stop-drawer.ps1` 启停守护进程。

### 2. MCP App 右侧辅助栏与聊天区轻量进度卡
- `mcp/server.mjs` + `mcp/bridge.mjs` 暴露纯只读 MCP 工具（右侧大屏面板与聊天区实时进度卡），前端单页产物由 `scripts/build-mcp-ui.mjs` 打包至 `dist/app.html` 与 `dist/inline.html`（`.gitignore` 已忽略，部署前自动重建）。
- 配套快捷技能位于 `skills/tl/SKILL.md`（输入 `/tl` 或口头要求打开时间线时调用）。

### 3. 独立本地预览与服务
- **纯合成示例直开**：双击 [`index.html`](./index.html)，无需后台服务即可浏览浅/深双主题、多泳道时间线、跨窗接力脉络与节点卡片。
- **独立本地服务（`127.0.0.1:4188`）**：运行 [`start.ps1`](./start.ps1) 或 `node server.mjs`（支持 `X-Sidecar-Token` 鉴权与 `If-None-Match` 增量跟随）。

### 4. 插件部署（不改动宿主 `config.json`）
1. 在 PowerShell 中运行 [`deploy-plugin.ps1`](./deploy-plugin.ps1)，将核心运行文件与自动构建的 `dist/` 同步至 `%USERPROFILE%\.gemini\config\plugins\agy-timeline\`（仅写独立插件目录，绝不修改 `config.json` 或其他插件）。
2. 在 Antigravity 客户端打开 **Plugins（插件）** 面板，确认 **AGY Timeline** 已手动启用。

## 黑匣子时光机与动画体检室

- `diag/tape.mjs` + `scripts/extract-tape.mjs`：录制/提取本地对话事件带（含 `diag/fixtures/` 下 5 份压力场景夹具）。
- `diag/diag-client.js`：前端黑匣子回放与状态诊断客户端。
- `scripts/anim-audit.mjs`：离屏动画与过渡帧率体检脚本。

## 目录结构

- `index.html` / `styles.css` / `app.js` / `mock-data.js`：原生经典前端界面、样式（浅/深双主题 + 抽屉窄栏模式）、主模块（顶部含纯注释分区目录）与脱敏示例数据
- `lib/command-detect.mjs`：共享命令拆解、脚本/本地模型/干跑参数识别与包根自解析保护模块（Layer 0a）
- `parser/`：`sources.mjs`、`text.mjs`、`subagents.mjs`、`branches.mjs`（严格 0 环分层解析内核）
- `parser.mjs`：纯本地只读对话与账本解析器兼容门面（精确维持 15 个导出，读取 `transcript.jsonl`、`lineage.json` 与 `*_ledger.jsonl`，支持轻量 ETag 签名）
- `summarizer.mjs`：摘要生成与本地缓存辅助
- `server.mjs`：仅监听 `127.0.0.1` 的零依赖本地只读 HTTP 服务
- `drawer/`：左侧常驻抽屉守护进程、CDP 客户端、宿主注入脚本、启停脚本与抽屉/守护测试（`drawer/drawer.test.mjs`）
- `tests/`：共享测试夹具 `helpers.mjs` 与拆分后的回归套件（`app-ui.test.mjs`、`parser-regression.test.mjs`、`hooks-nudge.test.mjs`）
- `mcp/`：MCP Server、桥接器、聊天区卡片源码与打包前端桥（`ui-bridge.js`）
- `hooks/timeline-nudge.mjs`：`PreInvocation` 静默记录当前活跃对话并控制提醒门禁的钩子脚本
- `diag/`：黑匣子时光机与压力夹具（含 `diag/diag.test.mjs`）
- `scripts/`：`build-mcp-ui.mjs`、`test-all.mjs`、`privacy-scan.mjs`、`extract-tape.mjs`、`anim-audit.mjs`
- `LICENSE` / `plugin-manifest/` / `assets/logo.svg` / `skills/tl/` / `deploy-plugin.ps1` / `start.ps1`：MIT 协议、插件清单、图标、技能说明与部署/启动脚本

> 说明：`data/`、`收件箱/`、`_交接/`、`dist/` 等本地运行缓存、录屏、交接档案与构建产物均已列入 `.gitignore`，不会进入 Git 仓库。

## 验证与测试

```powershell
# 一键串行运行全部 6 套测试（74 项，含 66 项基线名称 100% 核验）并串联 UI 打包一致性校验
node scripts/test-all.mjs

# 发前只读隐私与密钥自检门禁（0 命中退出码 0）
node scripts/privacy-scan.mjs

# 单独调试某一套测试或校验打包产物（改动 index.html / styles.css / app.js / mcp/ 后先执行无参数构建）
node scripts/build-mcp-ui.mjs --check
node --test --test-concurrency=1 parser-swarm-new-api.test.mjs
node --test --test-concurrency=1 diag/diag.test.mjs
node --test --test-concurrency=1 drawer/drawer.test.mjs
node --test --test-concurrency=1 tests/app-ui.test.mjs
node --test --test-concurrency=1 tests/parser-regression.test.mjs
node --test --test-concurrency=1 tests/hooks-nudge.test.mjs
```
