#!/usr/bin/env node
// V5.7 无头动画体检室（纯 ESM、零第三方依赖；严格落实 Astra A：仅复用 CdpConnection，严禁环境端口与误杀日常浏览器）
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpConnection } from '../drawer/cdp-client.mjs';
import { createTimelineServer, assertNoSymlinkDirChain, assertNoSymlinkFileChain } from '../server.mjs';
import { resolveDefaultScratchParent } from '../parser/sources.mjs';
import { detectNumericAnomalies, validateTapePayload } from '../diag/tape.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_FIXTURES_DIR = path.join(ROOT, 'diag', 'fixtures');

const DEFAULT_FIXTURES = [
  'stress-3lane-classic.json',
  'stress-5lane-overflow.json',
  'stress-6lane-waves.json',
  'stress-fast-burst.json',
  'stress-scroll-incoming.json'
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatStamp(d = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-` +
    `${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
  );
}

function findBrowserExecutable() {
  const envCustom = String(process.env.AGY_AUDIT_BROWSER || '').trim();
  const candidates = [];
  if (envCustom) candidates.push(envCustom);
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) return cand;
  }
  return '';
}

function defaultOutDir(env = process.env) {
  const folder = `timeline-audit-${formatStamp()}`;
  const scratchParent = resolveDefaultScratchParent(env);
  if (scratchParent) {
    try {
      if (fs.statSync(scratchParent).isDirectory()) {
        return path.join(scratchParent, folder);
      }
    } catch {
      // Scratch missing: fallback to OS temp dir
    }
  }
  return path.join(os.tmpdir(), folder);
}

async function waitForDevToolsActivePort(profileDir, child, timeoutMs = 15000) {
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Headless browser exited early (code=${child.exitCode})`);
    }
    try {
      const raw = fs.readFileSync(portFile, 'utf8').replace(/^\uFEFF/, '');
      const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const port = Number(lines[0]);
      if (Number.isInteger(port) && port > 0 && port <= 65535 && lines[1]) {
        return { port, browserWsUrl: `ws://127.0.0.1:${port}${lines[1]}` };
      }
    } catch (err) {
      if (!err || (err.code !== 'ENOENT' && err.code !== 'EBUSY' && err.code !== 'EACCES')) {
        throw err;
      }
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for DevToolsActivePort in ${profileDir}`);
}

async function findPageTargetWs(port, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          const page = list.find(
            (t) => t && t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && t.webSocketDebuggerUrl.startsWith(`ws://127.0.0.1:${port}/`)
          );
          if (page) return page.webSocketDebuggerUrl;
        }
      }
    } catch {
      // Wait for DevTools HTTP listener
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for page target on 127.0.0.1:${port}`);
}

async function evalValue(cdp, expression, { awaitPromise = true, timeoutMs = 15000 } = {}) {
  const res = await cdp.send(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise },
    timeoutMs
  );
  if (res?.exceptionDetails) {
    const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed';
    throw new Error(desc);
  }
  return res?.result?.value;
}

async function saveScreenshot(cdp, filePath) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, 10000);
  if (!shot?.data) return false;
  assertNoSymlinkFileChain(filePath);
  const buf = Buffer.from(shot.data, 'base64');
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, filePath);
  return true;
}

function writeTextAtomic(filePath, content) {
  const resolved = path.resolve(filePath);
  const dir = path.dirname(resolved);
  assertNoSymlinkDirChain(dir);
  fs.mkdirSync(dir, { recursive: true });
  assertNoSymlinkFileChain(resolved);
  const tmp = `${resolved}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, resolved);
}

async function killOwnPidTree(pid) {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === 'win32') {
    await new Promise((resolve) => {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      killer.once('exit', () => resolve());
      killer.once('error', () => resolve());
    });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch (err) {
      if (!err || err.code !== 'ESRCH') {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Already exited
        }
      }
    }
  }
}

async function waitForChildExit(child, timeoutMs = 4000) {
  if (!child || child.exitCode !== null) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

async function rmDirWithRetry(dirPath, attempts = 8) {
  for (let i = 0; i < attempts; i++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return true;
    } catch {
      await sleep(200 * (i + 1));
    }
  }
  return false;
}

function buildMarkdownReport(summary) {
  const lines = [
    `# V5.7 无头动画体检报告（${summary.timestamp}）`,
    '',
    `- **浏览器**：\`${summary.browserPath}\``,
    `- **抽屉视口**：\`${summary.viewport.width}x${summary.viewport.height}\``,
    `- **磁带总数**：${summary.tapes.length}`,
    `- **总红旗数**：${summary.totalFlags}`,
    `- **输出目录**：\`${summary.outDir}\``,
    '',
    '## 各磁带实测结果',
    '',
    '| 磁带 | 帧数 | 红旗 | S1 布局跳变 | S2 滚动打架 | S3 泳道/NaN | S4 编舞打断 | S5 折叠/轨道抽搐 | 截图数 |',
    '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |'
  ];
  for (const t of summary.tapes) {
    const s = t.summaryBySentinel || {};
    lines.push(
      `| \`${t.name}\` | ${t.frameCount} | **${t.flagCount}** | ${s.S1 || 0} | ${s.S2 || 0} | ${s.S3 || 0} | ${s.S4 || 0} | ${s.S5 || 0} | ${t.screenshots.length} |`
    );
  }
  lines.push('');
  const flaggedTapes = summary.tapes.filter((t) => t.flagCount > 0);
  if (flaggedTapes.length === 0) {
    lines.push('## 详单', '', '全部压测磁带均未触发红旗。');
  } else {
    lines.push('## 红旗详单');
    for (const t of flaggedTapes) {
      lines.push('', `### ${t.name}（${t.flagCount} 条）`);
      for (const fl of t.flags) {
        lines.push(`- **[${fl.sentinel}] 帧 #${(fl.frameIndex || 0) + 1}**：${fl.summary}`);
      }
      if (t.screenshots.length > 0) {
        lines.push(`- 关键帧截图：${t.screenshots.map((p) => `\`${path.basename(p)}\``).join('、')}`);
      }
    }
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const opts = { tapes: [], outDir: '', strict: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tape' && argv[i + 1]) opts.tapes.push(path.resolve(argv[++i]));
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
    else if (a === '--strict') opts.strict = true;
    else if (a === '--json') opts.json = true;
  }
  return opts;
}

async function runAudit(opts) {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('No local Chrome/Edge executable found for headless animation audit.');
  }
  const tapePaths = opts.tapes.length > 0
    ? opts.tapes
    : DEFAULT_FIXTURES.map((n) => path.join(DEFAULT_FIXTURES_DIR, n));
  const outDir = opts.outDir || defaultOutDir();
  assertNoSymlinkDirChain(outDir);
  fs.mkdirSync(outDir, { recursive: true });

  const tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-anim-audit-prof-'));
  const tempCapturesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-anim-audit-cap-'));
  const server = createTimelineServer({
    port: 0,
    host: '127.0.0.1',
    capturesDir: tempCapturesDir,
    fixturesDir: DEFAULT_FIXTURES_DIR
  });

  let child = null;
  let browserCdp = null;
  let pageCdp = null;
  let serverStarted = false;
  let profileCleaned = false;
  let capturesCleaned = false;

  try {
    await server.start();
    serverStarted = true;
    const serverPort = server.getBoundPort();
    const token = server.getSessionToken();

    const args = [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${tempProfileDir}`,
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--window-size=340,820',
      'about:blank'
    ];
    child = spawn(browserPath, args, {
      stdio: 'ignore',
      windowsHide: true,
      detached: process.platform !== 'win32'
    });

    const { port: debugPort, browserWsUrl } = await waitForDevToolsActivePort(tempProfileDir, child);
    browserCdp = await CdpConnection.connect(browserWsUrl, 5000);
    const pageWsUrl = await findPageTargetWs(debugPort);
    pageCdp = await CdpConnection.connect(pageWsUrl, 5000);

    await pageCdp.send('Page.enable');
    await pageCdp.send('Runtime.enable');
    await pageCdp.send('Emulation.setDeviceMetricsOverride', {
      width: 340,
      height: 820,
      deviceScaleFactor: 1,
      mobile: false
    });

    const loadDone = new Promise((resolve) => {
      const off = pageCdp.on('Page.loadEventFired', () => {
        off();
        resolve();
      });
      setTimeout(() => {
        off();
        resolve();
      }, 10000);
    });
    const auditUrl = `http://127.0.0.1:${serverPort}/?drawer=1&replay=1&audit=1&token=${encodeURIComponent(token)}`;
    await pageCdp.send('Page.navigate', { url: auditUrl });
    await loadDone;

    // 等待 window.__AGY_TIMELINE_AUDIT__ 就绪
    let ready = false;
    for (let i = 0; i < 40; i++) {
      ready = await evalValue(pageCdp, 'Boolean(window.__AGY_TIMELINE_AUDIT__)');
      if (ready) break;
      await sleep(100);
    }
    if (!ready) {
      throw new Error('window.__AGY_TIMELINE_AUDIT__ did not initialize on audit page');
    }

    const tapeResults = [];
    let totalFlags = 0;

    for (const tapePath of tapePaths) {
      const raw = fs.readFileSync(tapePath, 'utf8').replace(/^\uFEFF/, '');
      const tapeObj = JSON.parse(raw);
      const name = path.basename(tapePath, '.json');
      const validation = validateTapePayload(tapeObj);
      const inputAnomalies = detectNumericAnomalies(tapeObj, '$');
      const screenshots = [];

      await evalValue(pageCdp, `window.__AGY_TIMELINE_AUDIT__.loadTape(${JSON.stringify(tapeObj)}, ${JSON.stringify(name)})`);
      const totalFrames = Array.isArray(tapeObj.frames) ? tapeObj.frames.length : 0;
      const isFiveLane = name.includes('5lane');

      // 记录首帧或 5 路初始截图
      let prevPngShot = await pageCdp.send('Page.captureScreenshot', { format: 'png' }, 10000);
      if (isFiveLane && prevPngShot?.data) {
        const initShot = path.join(outDir, `${name}_f0_init.png`);
        fs.writeFileSync(initShot, Buffer.from(prevPngShot.data, 'base64'));
        screenshots.push(initShot);
      }

      for (let fIdx = 1; fIdx < totalFrames; fIdx++) {
        const stepRes = await evalValue(pageCdp, 'window.__AGY_TIMELINE_AUDIT__.stepNext()');
        const newFlags = Array.isArray(stepRes?.newFlags) ? stepRes.newFlags : [];
        const curIdx = Number.isInteger(stepRes?.frameIndex) ? stepRes.frameIndex : fIdx;

        if (newFlags.length > 0) {
          if (prevPngShot?.data) {
            const beforePath = path.join(outDir, `${name}_f${curIdx}_before.png`);
            fs.writeFileSync(beforePath, Buffer.from(prevPngShot.data, 'base64'));
            screenshots.push(beforePath);
          }
          const afterPath = path.join(outDir, `${name}_f${curIdx}_flag.png`);
          if (await saveScreenshot(pageCdp, afterPath)) {
            screenshots.push(afterPath);
          }
        } else if (isFiveLane && (curIdx === 1 || curIdx === 3 || curIdx === totalFrames - 1)) {
          const midPath = path.join(outDir, `${name}_f${curIdx}_snap.png`);
          if (await saveScreenshot(pageCdp, midPath)) {
            screenshots.push(midPath);
          }
        }
        prevPngShot = await pageCdp.send('Page.captureScreenshot', { format: 'png' }, 10000);
      }

      const report = await evalValue(pageCdp, 'window.__AGY_TIMELINE_AUDIT__.getReport()');
      const flags = Array.isArray(report?.flags) ? report.flags : [];
      totalFlags += flags.length;
      tapeResults.push({
        name,
        tapePath,
        frameCount: totalFrames,
        schemaOk: validation.ok,
        inputAnomaliesCount: inputAnomalies.length,
        flagCount: flags.length,
        summaryBySentinel: report?.summaryBySentinel || { S1: 0, S2: 0, S3: 0, S4: 0, S5: 0 },
        flags,
        numericAnomalies: report?.numericAnomalies || [],
        ledgerTransitionCount: Array.isArray(report?.ledgerTransitions) ? report.ledgerTransitions.length : 0,
        screenshots
      });
    }

    const summary = {
      ok: true,
      timestamp: new Date().toISOString(),
      browserPath,
      viewport: { width: 340, height: 820 },
      outDir,
      totalFlags,
      tapes: tapeResults
    };
    const reportJsonPath = path.join(outDir, 'report.json');
    const reportMdPath = path.join(outDir, 'report.md');
    writeTextAtomic(reportJsonPath, `${JSON.stringify(summary, null, 2)}\n`);
    writeTextAtomic(reportMdPath, buildMarkdownReport(summary));
    return { summary, reportJsonPath, reportMdPath };
  } finally {
    if (pageCdp) {
      try { pageCdp.close(); } catch {}
    }
    if (browserCdp) {
      try {
        await browserCdp.send('Browser.close', {}, 3000);
      } catch {
        // Browser may close socket before sending ack
      }
      try { browserCdp.close(); } catch {}
    }
    if (child) {
      const exited = await waitForChildExit(child, 4000);
      if (!exited) {
        await killOwnPidTree(child.pid);
        await waitForChildExit(child, 3000);
      }
    }
    if (serverStarted) {
      try { await server.stop(); } catch {}
    }
    profileCleaned = await rmDirWithRetry(tempProfileDir, 8);
    capturesCleaned = await rmDirWithRetry(tempCapturesDir, 5);
    void profileCleaned;
    void capturesCleaned;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const opts = parseArgs(process.argv.slice(2));
  runAudit(opts)
    .then(({ summary, reportJsonPath, reportMdPath }) => {
      if (opts.json) {
        process.stdout.write(`${JSON.stringify({ ...summary, reportJsonPath, reportMdPath }, null, 2)}\n`);
      } else {
        process.stdout.write(`[OK] Audit completed: ${summary.tapes.length} tape(s), ${summary.totalFlags} flag(s)\n`);
        process.stdout.write(`     Report: ${reportMdPath}\n`);
        for (const t of summary.tapes) {
          process.stdout.write(`     - ${t.name}: ${t.frameCount} frames, ${t.flagCount} flags, ${t.screenshots.length} PNG(s)\n`);
        }
      }
      if (opts.strict && summary.totalFlags > 0) process.exit(1);
    })
    .catch((err) => {
      process.stderr.write(`[ERROR] ${err?.message || err}\n`);
      process.exit(1);
    });
}
