#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoSymlinkChain, createTimelineServer, readDrawerPrefs } from '../server.mjs';
import {
  CdpConnection,
  discoverCandidatePorts,
  listEligibleTargets,
  resolvePortFileCandidates
} from './cdp-client.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HOST_SCRIPT_PATH = path.join(__dirname, 'host-drawer.js');

const FAST_POLL_INTERVAL_MS = 500;
const SLOW_POLL_INTERVAL_MS = 3000;
const COLD_START_WINDOW_MS = 30000;
const CONFIG_POLL_INTERVAL_MS = 2000;
const DEFERRED_REINJECT_MS = 6000;
const WATCH_DEBOUNCE_MS = 150;
const SERVICE_ID = 'agy-timeline-drawer';
const TRANSIENT_FS_CODES = new Set(['EACCES', 'EBUSY', 'EPERM']);
const NODE_FLAGS_WITH_VALUE = new Set([
  '-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '-C', '--conditions'
]);
const NODE_EVAL_FLAGS = new Set(['-e', '--eval', '-p', '--print', '-c', '--check']);

function sleepSync(ms) {
  const delay = Math.max(1, Math.round(ms));
  try {
    const sab = new SharedArrayBuffer(4);
    Atomics.wait(new Int32Array(sab), 0, 0, delay);
  } catch {
    const end = Date.now() + delay;
    while (Date.now() < end) {
      // Fallback busy wait only if SharedArrayBuffer is unavailable
    }
  }
}

function sleepAsync(ms, { unref = false } = {}) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    if (unref && typeof t.unref === 'function') t.unref();
  });
}

function resolveStateDir(env = process.env, platform = process.platform) {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, SERVICE_ID);
  }
  const xdgState = env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(xdgState, SERVICE_ID);
}

export function resolveRuntimePath(env = process.env, platform = process.platform) {
  if (env.AGY_TIMELINE_DRAWER_RUNTIME_PATH) {
    return path.resolve(env.AGY_TIMELINE_DRAWER_RUNTIME_PATH);
  }
  return path.join(resolveStateDir(env, platform), 'runtime.json');
}

export function resolvePrefsPath(env = process.env, platform = process.platform) {
  if (env.AGY_TIMELINE_DRAWER_PREFS_PATH) {
    return path.resolve(env.AGY_TIMELINE_DRAWER_PREFS_PATH);
  }
  return path.join(resolveStateDir(env, platform), 'prefs.json');
}

export function resolveLockPath(env = process.env, platform = process.platform) {
  if (env.AGY_TIMELINE_DRAWER_LOCK_PATH) {
    return path.resolve(env.AGY_TIMELINE_DRAWER_LOCK_PATH);
  }
  return path.join(path.dirname(resolveRuntimePath(env, platform)), 'daemon.lock');
}

export function resolveAcquireLockPath(lockPath = resolveLockPath()) {
  return `${path.resolve(lockPath)}.acquire`;
}

export function resolveConfigPath(env = process.env) {
  if (env.AGY_TIMELINE_CONFIG_PATH) {
    return path.resolve(env.AGY_TIMELINE_CONFIG_PATH);
  }
  return path.join(os.homedir(), '.gemini', 'config', 'config.json');
}

export function writeJsonAtomic(filePath, data) {
  const resolved = path.resolve(filePath);
  const dir = path.dirname(resolved);
  assertNoSymlinkChain(resolved);
  fs.mkdirSync(dir, { recursive: true });
  assertNoSymlinkChain(resolved);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = `${resolved}.${process.pid}.${rand}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  try {
    fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', flag: 'wx' });
    let lastErr = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        assertNoSymlinkChain(resolved);
        fs.renameSync(tmpPath, resolved);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (err && TRANSIENT_FS_CODES.has(err.code) && attempt < 5) {
          sleepSync(30 + attempt * 10);
          continue;
        }
        throw err;
      }
    }
    if (lastErr) throw lastErr;
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

export function writeRuntimeAtomic(filePath, data) {
  return writeJsonAtomic(filePath, data);
}

export function readJsonFileSafe(filePath) {
  const resolved = path.resolve(filePath);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      assertNoSymlinkChain(resolved);
      const raw = fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '');
      if (!raw.trim()) {
        return { exists: true, malformed: true, data: null };
      }
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { exists: true, malformed: true, data: null };
      }
      return { exists: true, malformed: false, data: parsed };
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return { exists: false, malformed: false, data: null };
      }
      if (err && TRANSIENT_FS_CODES.has(err.code) && attempt < 3) {
        sleepSync(20 + attempt * 10);
        continue;
      }
      return { exists: true, malformed: true, error: err, data: null };
    }
  }
  return { exists: true, malformed: true, data: null };
}

export function removeRuntimeFile(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      const st = fs.lstatSync(filePath);
      if (st.isFile() && !st.isSymbolicLink()) {
        fs.unlinkSync(filePath);
      }
    }
  } catch {
    // Ignore runtime removal error
  }
}

export function removeOwnedFile(filePath, expectedOwnerToken, expectedPid = process.pid) {
  if (!expectedOwnerToken || typeof expectedOwnerToken !== 'string') return false;
  const resolved = path.resolve(filePath);
  try {
    assertNoSymlinkChain(resolved);
    const parsed = readJsonFileSafe(resolved);
    if (!parsed.exists || parsed.malformed || !parsed.data) return false;
    if (parsed.data.ownerToken !== expectedOwnerToken || parsed.data.pid !== expectedPid) {
      return false;
    }
    const st = fs.lstatSync(resolved);
    if (!st.isFile() || st.isSymbolicLink()) return false;
    fs.unlinkSync(resolved);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    return false;
  }
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function buildKernelMutexEndpoint(acquirePath) {
  const resolved = path.resolve(acquirePath);
  const norm = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const hash = crypto.createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 24);
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\agy-timeline-drawer-mutex-${hash}`;
  }
  if (process.platform === 'linux') {
    // Linux abstract namespace socket: kernel-owned, auto-destroyed on process exit/kill, zero disk residue.
    return `\0agy-timeline-drawer-mutex-${hash}`;
  }
  // Other POSIX hosts fall back to the cooperative file lock (Windows is the primary Sidecar target).
  return null;
}

function tryAcquireKernelMutex(endpoint) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        resolve(null);
        return;
      }
      reject(err);
    });
    server.listen(endpoint, () => {
      resolve(server);
    });
  });
}

function closeKernelMutexServer(server) {
  return new Promise((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    try {
      server.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

export async function acquireDaemonMutex(acquirePath, ownerToken, opts = {}) {
  const resolved = path.resolve(acquirePath);
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? Math.max(50, opts.timeoutMs) : 5000;
  const pollMs = Number.isFinite(opts.pollMs) ? Math.max(10, opts.pollMs) : 25;
  const pidAliveFn = typeof opts.isPidAliveFn === 'function' ? opts.isPidAliveFn : isPidAlive;
  const myPid = Number.isInteger(opts.pid) ? opts.pid : process.pid;
  const deadline = Date.now() + timeoutMs;
  const kernelEndpoint = buildKernelMutexEndpoint(resolved);

  assertNoSymlinkChain(resolved);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  assertNoSymlinkChain(resolved);

  let kernelServer = null;
  let acquired = false;
  while (Date.now() <= deadline) {
    // Stage 1: OS kernel-level exclusive IPC mutex serializes all competitors and dead-lock reclamation.
    // Windows named pipes & Linux abstract sockets are kernel-owned and auto-destroyed on hard kill/crash.
    if (kernelEndpoint && !kernelServer) {
      try {
        kernelServer = await tryAcquireKernelMutex(kernelEndpoint);
      } catch (err) {
        if (err && TRANSIENT_FS_CODES.has(err.code)) {
          await sleepAsync(pollMs);
          continue;
        }
        throw err;
      }
      if (!kernelServer) {
        await sleepAsync(pollMs);
        continue;
      }
    }

    // Stage 2: Cooperative file lock check/reclaim executed strictly inside the kernel mutex.
    let fd = null;
    try {
      assertNoSymlinkChain(resolved);
      fd = fs.openSync(resolved, 'wx');
      const payload = JSON.stringify({
        pid: myPid,
        ownerToken,
        acquiredAt: Date.now()
      });
      fs.writeSync(fd, payload, 0, 'utf8');
      acquired = true;
      break;
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        const holder = readJsonFileSafe(resolved);
        const holderPid = holder.exists && !holder.malformed ? holder.data?.pid : null;
        // Never steal or remove a live holder lock based on age.
        if (Number.isInteger(holderPid) && holderPid > 0 && holderPid !== myPid && !pidAliveFn(holderPid)) {
          // Safe: OS kernel mutex prevents any concurrent competitor from racing this unlink.
          try {
            fs.unlinkSync(resolved);
            continue;
          } catch (unlinkErr) {
            if (unlinkErr && unlinkErr.code === 'ENOENT') continue;
          }
        } else if (holder.exists && holder.malformed) {
          // Empty/partial file left by a holder killed between open('wx') and writeSync:
          // kernel mutex proves no live daemon is writing it; briefly wait once for non-mutex legacy writers then reclaim.
          try {
            const st = fs.lstatSync(resolved);
            if (st.isFile() && !st.isSymbolicLink() && (Date.now() - st.mtimeMs) >= 200) {
              fs.unlinkSync(resolved);
              continue;
            }
          } catch (reclaimErr) {
            if (reclaimErr && reclaimErr.code === 'ENOENT') continue;
          }
        }
        await closeKernelMutexServer(kernelServer);
        kernelServer = null;
        await sleepAsync(pollMs);
        continue;
      }
      if (err && TRANSIENT_FS_CODES.has(err.code)) {
        await closeKernelMutexServer(kernelServer);
        kernelServer = null;
        await sleepAsync(pollMs);
        continue;
      }
      await closeKernelMutexServer(kernelServer);
      kernelServer = null;
      throw err;
    } finally {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          // Ignore close error
        }
      }
    }
  }

  if (!acquired) {
    await closeKernelMutexServer(kernelServer);
    const err = new Error(`Timed out acquiring daemon mutex: ${resolved}`);
    err.code = 'ELOCKTIMEOUT';
    throw err;
  }

  let released = false;
  let releasePromise = null;
  return {
    release() {
      if (released) return releasePromise || Promise.resolve();
      released = true;
      removeOwnedFile(resolved, ownerToken, myPid);
      const srv = kernelServer;
      kernelServer = null;
      releasePromise = closeKernelMutexServer(srv);
      return releasePromise;
    }
  };
}

function tokenizeCmdLine(cmdLine) {
  const tokens = [];
  const raw = String(cmdLine || '');
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    tokens.push(m[1] !== undefined ? m[1] : m[2]);
  }
  return tokens;
}

export function isDrawerDaemonCommandLine(cmdLine) {
  if (typeof cmdLine !== 'string' || !cmdLine.trim()) return false;
  const tokens = tokenizeCmdLine(cmdLine);
  if (tokens.length < 2) return false;

  // Reject Electron renderer / gpu / utility helper processes.
  if (tokens.some((tok) => /^--type=/i.test(tok))) return false;

  let expectVal = false;
  let afterDashDash = false;
  let entryToken = null;
  let entryIndex = -1;

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (expectVal) {
      expectVal = false;
      continue;
    }
    if (!afterDashDash) {
      if (tok === '--') {
        afterDashDash = true;
        continue;
      }
      if (NODE_EVAL_FLAGS.has(tok)) {
        return false;
      }
      if (NODE_FLAGS_WITH_VALUE.has(tok)) {
        expectVal = true;
        continue;
      }
      if (tok.startsWith('-')) {
        continue;
      }
    }
    entryToken = tok;
    entryIndex = i;
    break;
  }

  if (!entryToken) return false;
  for (let j = entryIndex + 1; j < tokens.length; j++) {
    if (tokens[j] === '--remove') return false;
  }

  const normalized = entryToken.replace(/\\/g, '/').trim();
  return /(?:^|\/)drawer\/daemon\.mjs$/i.test(normalized);
}

export function verifyWindowsDaemonProcess(pid) {
  if (process.platform !== 'win32' || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    const script = `$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}" -ErrorAction SilentlyContinue; if ($p) { @{ Name = [string]$p.Name; CommandLine = [string]$p.CommandLine } | ConvertTo-Json -Compress }`;
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: 4000, windowsHide: true }
    ).replace(/^\uFEFF/, '').trim();
    if (!out) return false;
    const info = JSON.parse(out);
    const name = String(info?.Name || '').toLowerCase();
    if (name !== 'node.exe' && name !== 'antigravity.exe') return false;
    return isDrawerDaemonCommandLine(String(info?.CommandLine || ''));
  } catch {
    return false;
  }
}

export async function probeDaemonHealth(port, fetchImpl = globalThis.fetch) {
  const numPort = Number(port);
  if (!Number.isInteger(numPort) || numPort <= 0 || numPort > 65535 || typeof fetchImpl !== 'function') {
    return null;
  }
  try {
    const res = await fetchImpl(`http://127.0.0.1:${numPort}/health`, {
      signal: AbortSignal.timeout(1200)
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || json.ok !== true || json.service !== SERVICE_ID) return null;
    return {
      ok: true,
      service: json.service,
      pid: Number.isInteger(json.pid) && json.pid > 0 ? json.pid : null,
      port: Number.isInteger(json.port) ? json.port : numPort
    };
  } catch {
    return null;
  }
}

export function createConfigEnabledWatcher(configPath, opts = {}) {
  const resolved = path.resolve(configPath);
  const pluginKey = opts.pluginKey || 'agy-timeline';
  let lastSig = '';
  let lastDisabled = false;

  return {
    check() {
      let st;
      try {
        assertNoSymlinkChain(resolved);
        st = fs.statSync(resolved);
      } catch (err) {
        if (err && (err.code === 'ENOENT' || TRANSIENT_FS_CODES.has(err.code))) {
          return { disabled: false, transientError: true, changed: false };
        }
        return { disabled: false, transientError: true, changed: false };
      }
      if (!st.isFile()) {
        return { disabled: false, transientError: true, changed: false };
      }
      const sig = `${st.mtimeMs}:${st.size}`;
      if (sig === lastSig) {
        return { disabled: lastDisabled, transientError: false, changed: false, cached: true };
      }
      try {
        const raw = fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { disabled: false, transientError: true, changed: false };
        }
        const disabled = parsed?.plugins?.[pluginKey]?.enabled === false;
        lastSig = sig;
        lastDisabled = disabled;
        return { disabled, transientError: false, changed: true, cached: false };
      } catch {
        return { disabled: false, transientError: true, changed: false };
      }
    }
  };
}

export function buildInjectExpression(hostScript, config) {
  const payload = {
    serverOrigin: config.serverOrigin,
    bootToken: config.bootToken,
    prefsToken: config.prefsToken
  };
  if (config.initialPrefs && typeof config.initialPrefs === 'object') {
    payload.initialPrefs = config.initialPrefs;
  }
  const cfgJson = JSON.stringify(payload);
  return `(() => {\n  window.__AGY_TIMELINE_DRAWER_CONFIG__ = ${cfgJson};\n${hostScript}\n  const st = window.__AGY_TIMELINE_DRAWER_STATUS__;\n  if (st && typeof st === 'object') {\n    return {\n      ok: Boolean(st.ok),\n      state: String(st.state || 'unknown'),\n      mounted: Boolean(st.mounted),\n      reason: String(st.reason || '')\n    };\n  }\n  const api = window.__AGY_TIMELINE_DRAWER__;\n  if (api && typeof api.getStatus === 'function') {\n    const apiSt = api.getStatus();\n    if (apiSt && typeof apiSt === 'object') return apiSt;\n  }\n  if (api) {\n    return { ok: true, state: 'mounted', mounted: true, reason: 'legacy-instance' };\n  }\n  if (window.__AGY_TIMELINE_DRAWER_PENDING__) {\n    return { ok: true, state: 'deferred', mounted: false, reason: 'dom-not-ready' };\n  }\n  return { ok: false, state: 'failed', mounted: false, reason: 'no-install-status' };\n})();`;
}

export const CHECK_MOUNT_EXPRESSION = `(() => {\n  const hasStyle = Boolean(document.getElementById && document.getElementById('ag-tl-drawer-style'));\n  const hasOwned = Boolean(\n    document.querySelector &&\n    (document.querySelector('.ag-tl-drawer-tab[data-ag-tl-drawer-owned="1"]') ||\n     document.querySelector('.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]'))\n  );\n  const pending = Boolean(window.__AGY_TIMELINE_DRAWER_PENDING__);\n  const api = Boolean(window.__AGY_TIMELINE_DRAWER__);\n  const st = window.__AGY_TIMELINE_DRAWER_STATUS__ || null;\n  return {\n    mounted: Boolean(hasStyle && hasOwned),\n    pending,\n    api,\n    state: st && typeof st.state === 'string' ? st.state : (hasStyle && hasOwned ? 'mounted' : (pending ? 'deferred' : 'missing')),\n    reason: st && typeof st.reason === 'string' ? st.reason : ''\n  };\n})();`;

export const DESTROY_EXPRESSION = `(() => {\n  window.__AGY_TIMELINE_DRAWER_PENDING__?.cancel?.();\n  delete window.__AGY_TIMELINE_DRAWER_PENDING__;\n  window.__AGY_TIMELINE_DRAWER__?.destroy?.();\n  delete window.__AGY_TIMELINE_DRAWER_STATUS__;\n  return true;\n})();`;

export function validateInjectResult(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('Drawer inject expression returned invalid non-object status');
  }
  if (result.ok !== true) {
    throw new Error(`Drawer mount rejected: state=${result.state || 'unknown'} reason=${result.reason || 'unknown'}`);
  }
  if (result.state !== 'deferred' && result.mounted !== true) {
    throw new Error(`Drawer mount not verified in DOM: state=${result.state || 'unknown'} reason=${result.reason || 'unknown'}`);
  }
  return result;
}

async function evaluateChecked(conn, expression, timeoutMs = 4000) {
  const res = await conn.send('Runtime.evaluate', { expression, returnByValue: true }, timeoutMs);
  if (res?.exceptionDetails) {
    const msg =
      res.exceptionDetails.exception?.description ||
      res.exceptionDetails.text ||
      'Runtime.evaluate exception';
    throw new Error(msg);
  }
  return res?.result?.value;
}

function safeRealpathDir(dirPath) {
  const resolved = path.resolve(dirPath);
  if (!fs.existsSync(resolved)) return null;
  try {
    if (typeof fs.realpathSync.native === 'function') {
      return fs.realpathSync.native(resolved);
    }
    return fs.realpathSync(resolved);
  } catch {
    return null;
  }
}

function watchDirSafe(dirPath, onChange) {
  const realDir = safeRealpathDir(dirPath);
  if (!realDir) return null;
  try {
    const watcher = fs.watch(realDir, { persistent: false }, (eventType, filename) => {
      try {
        onChange(eventType, filename ? String(filename) : '');
      } catch {
        // Keep watcher resilient
      }
    });
    watcher.on('error', () => {
      try {
        watcher.close();
      } catch {
        // Ignore close errors
      }
    });
    return watcher;
  } catch {
    return null;
  }
}

function defaultTerminatePid(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

async function findEligibleTargetsAcrossCandidates(customPortFile = null, env = process.env) {
  const candidates = discoverCandidatePorts(null, customPortFile, env);
  if (candidates.length === 0) return { port: null, targets: [] };
  let lastErr = null;
  let hadReachablePort = false;
  for (const port of candidates) {
    try {
      const targets = await listEligibleTargets(port);
      hadReachablePort = true;
      if (targets.length > 0) {
        return { port, targets };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  if (!hadReachablePort && lastErr) {
    throw lastErr;
  }
  return { port: candidates[0], targets: [] };
}

export async function removeFromAllTargets(opts = {}) {
  const env = opts.env || process.env;
  const runtimePath = opts.runtimePath || resolveRuntimePath(env);
  const lockPath = opts.lockPath || resolveLockPath(env);
  let scanResult;
  try {
    scanResult = await findEligibleTargetsAcrossCandidates(opts.portFile || null, env);
  } catch (err) {
    console.warn(`[agy-timeline-drawer] 查询 CDP 目标失败：${err?.message || err}`);
    await cleanupStaleFilesIfOwnerDead(runtimePath, lockPath);
    process.exitCode = 1;
    return;
  }

  if (!scanResult.port || scanResult.targets.length === 0) {
    await cleanupStaleFilesIfOwnerDead(runtimePath, lockPath);
    console.log('[agy-timeline-drawer] 未检测到可清理的 Antigravity 页面目标，已完成收尾。');
    return;
  }

  let cleanedCount = 0;
  let failedCount = 0;
  for (const target of scanResult.targets) {
    let conn = null;
    try {
      conn = await CdpConnection.connect(target.webSocketDebuggerUrl, 2500);
      await evaluateChecked(conn, DESTROY_EXPRESSION, 3000);
      cleanedCount++;
    } catch (err) {
      failedCount++;
      console.warn(`[agy-timeline-drawer] 清理窗口失败（${target.id}）：${err?.message || err}`);
    } finally {
      conn?.close();
    }
  }
  await cleanupStaleFilesIfOwnerDead(runtimePath, lockPath);
  if (failedCount > 0) {
    console.warn(
      `[agy-timeline-drawer] 已从 ${cleanedCount}/${scanResult.targets.length} 个窗口清理注入层（${failedCount} 个失败）。`
    );
    process.exitCode = 1;
  } else {
    console.log(`[agy-timeline-drawer] 已从 ${cleanedCount}/${scanResult.targets.length} 个窗口清理注入层。`);
  }
}

export async function cleanupStaleFilesIfOwnerDead(runtimePath, lockPath, opts = {}) {
  const acquirePath = resolveAcquireLockPath(lockPath);
  const cleanupToken = `cleanup-${crypto.randomBytes(8).toString('hex')}`;
  const pidAliveFn = typeof opts.isPidAliveFn === 'function' ? opts.isPidAliveFn : isPidAlive;
  let mutex = null;
  try {
    mutex = await acquireDaemonMutex(acquirePath, cleanupToken, {
      timeoutMs: Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 1500,
      isPidAliveFn: pidAliveFn
    });
    for (const file of [lockPath, runtimePath]) {
      const info = readJsonFileSafe(file);
      if (!info.exists || info.malformed) continue;
      const ownerPid = info.data?.pid;
      if (Number.isInteger(ownerPid) && ownerPid > 0 && pidAliveFn(ownerPid)) {
        continue;
      }
      removeRuntimeFile(file);
    }
    return true;
  } catch (err) {
    console.warn(`[agy-timeline-drawer] 跳过过期文件清理（未能获取互斥锁）：${err?.message || err}`);
    return false;
  } finally {
    await mutex?.release();
  }
}

async function waitForPidExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true;
    await sleepAsync(80);
  }
  return !isPidAlive(pid);
}

export async function runDaemon(opts = {}) {
  const env = opts.env || process.env;
  const isSidecar = Boolean(opts.sidecar);
  const runtimePath = opts.runtimePath ? path.resolve(opts.runtimePath) : resolveRuntimePath(env);
  const prefsPath = opts.prefsPath ? path.resolve(opts.prefsPath) : resolvePrefsPath(env);
  const lockPath = opts.lockPath
    ? path.resolve(opts.lockPath)
    : (opts.runtimePath && !env.AGY_TIMELINE_DRAWER_LOCK_PATH
      ? path.join(path.dirname(runtimePath), 'daemon.lock')
      : resolveLockPath(env));
  const acquirePath = resolveAcquireLockPath(lockPath);
  const configPath = opts.configPath ? path.resolve(opts.configPath) : resolveConfigPath(env);
  const customPortFile = opts.portFile || null;

  const fastPollMs = Number.isFinite(opts.pollFastMs) ? Math.max(50, opts.pollFastMs) : FAST_POLL_INTERVAL_MS;
  const slowPollMs = Number.isFinite(opts.pollSlowMs) ? Math.max(100, opts.pollSlowMs) : SLOW_POLL_INTERVAL_MS;
  const coldStartMs = Number.isFinite(opts.coldStartMs) ? Math.max(0, opts.coldStartMs) : COLD_START_WINDOW_MS;
  const configPollMs = Number.isFinite(opts.configPollMs) ? Math.max(100, opts.configPollMs) : CONFIG_POLL_INTERVAL_MS;
  const verifyOldProcess = typeof opts.verifyOldProcess === 'function' ? opts.verifyOldProcess : verifyWindowsDaemonProcess;
  const terminatePid = typeof opts.terminatePid === 'function' ? opts.terminatePid : defaultTerminatePid;
  const exitFn = typeof opts.exitFn === 'function' ? opts.exitFn : (code) => process.exit(code);

  const ownerToken = crypto.randomBytes(18).toString('hex');
  const bootToken = crypto.randomBytes(24).toString('hex');
  const prefsToken = crypto.randomBytes(24).toString('hex');
  const hostScript = fs.readFileSync(HOST_SCRIPT_PATH, 'utf8');
  const startedAtMs = Date.now();

  const serverHandle = createTimelineServer({
    host: '127.0.0.1',
    port: 0,
    bootToken,
    prefsPath,
    prefsToken,
    serviceName: SERVICE_ID
  });

  let info;
  let serverOrigin;
  let prevToWait = null;

  try {
    info = await serverHandle.start();
    serverOrigin = info.origin;
  } catch (err) {
    await serverHandle.stop().catch(() => {});
    throw err;
  }

  let mutex = null;
  try {
    mutex = await acquireDaemonMutex(acquirePath, ownerToken, { timeoutMs: 5000 });
    const existingLock = readJsonFileSafe(lockPath);
    const existingRuntime = existingLock.exists && !existingLock.malformed ? existingLock : readJsonFileSafe(runtimePath);
    const prev = existingRuntime.exists && !existingRuntime.malformed ? existingRuntime.data : null;

    if (prev && Number.isInteger(prev.pid) && prev.pid > 0 && prev.pid !== process.pid && isPidAlive(prev.pid)) {
      const hasOwnerToken = typeof prev.ownerToken === 'string' && prev.ownerToken.length > 0;
      const health = prev.port ? await probeDaemonHealth(prev.port) : null;
      const healthVerifiedPid = Boolean(health && health.pid === prev.pid);
      const procVerified = healthVerifiedPid ? true : Boolean(verifyOldProcess(prev.pid));

      if (hasOwnerToken) {
        if (procVerified) {
          prevToWait = { pid: prev.pid, verified: true };
        }
      } else if (procVerified) {
        // Legacy lockless daemon lacks self-retirement: MUST confirm exit BEFORE publishing new runtime/lock files.
        terminatePid(prev.pid);
        const legacyExited = await waitForPidExit(prev.pid, 3000);
        if (!legacyExited && isPidAlive(prev.pid)) {
          throw new Error(`Refusing takeover: legacy drawer daemon PID ${prev.pid} failed to exit within 3000ms`);
        }
      } else if (health) {
        // An active drawer HTTP service responded on prev.port, but PID identity could not be verified.
        throw new Error(`Refusing takeover: active drawer service on port ${prev.port} cannot be verified against PID ${prev.pid}`);
      }
    }

    const lockRecord = {
      service: SERVICE_ID,
      pid: process.pid,
      ownerToken,
      port: info.port,
      origin: serverOrigin,
      sidecar: isSidecar,
      startedAt: new Date().toISOString()
    };
    writeJsonAtomic(lockPath, lockRecord);
    writeRuntimeAtomic(runtimePath, lockRecord);
  } catch (err) {
    await serverHandle.stop().catch(() => {});
    throw err;
  } finally {
    await mutex?.release();
    mutex = null;
  }

  if (prevToWait) {
    // Allow previous Spec 6 instance to detect ownerToken change and gracefully exit without destroying DOM.
    const exited = await waitForPidExit(prevToWait.pid, 3000);
    if (!exited && verifyOldProcess(prevToWait.pid)) {
      terminatePid(prevToWait.pid);
      await waitForPidExit(prevToWait.pid, 1000);
    }
  }

  console.log(`[agy-timeline-drawer] 本地只读服务已就绪：${serverOrigin}${isSidecar ? ' (sidecar)' : ''}`);

  const attached = new Map();
  const configWatcher = isSidecar ? createConfigEnabledWatcher(configPath) : null;
  let shuttingDown = false;
  let superseded = false;
  let scanning = false;
  let pollTimer = null;
  let configTimer = null;
  let portWatchTimer = null;
  let lockWatcher = null;
  let portWatcher = null;
  let configFsWatcher = null;

  function checkOwnership() {
    if (shuttingDown || superseded) return false;
    const cur = readJsonFileSafe(lockPath);
    if (cur.exists && !cur.malformed && cur.data) {
      if (cur.data.ownerToken !== ownerToken || cur.data.pid !== process.pid) {
        superseded = true;
        console.log(`[agy-timeline-drawer] 检测到新实例接管（PID ${cur.data.pid}），静默退出。`);
        void shutdown('superseded', { cleanDom: false });
        return false;
      }
    }
    return true;
  }

  function checkSidecarConfig() {
    if (!configWatcher || shuttingDown || superseded) return true;
    const res = configWatcher.check();
    if (res.disabled === true) {
      console.log('[agy-timeline-drawer] 检测到插件已停用，正在清理抽屉并退出...');
      void shutdown('config-disabled', { cleanDom: true });
      return false;
    }
    return true;
  }

  async function readInitialPrefsSafe() {
    try {
      const res = await readDrawerPrefs(prefsPath);
      return res?.exists ? res.prefs : null;
    } catch (err) {
      console.warn(`[agy-timeline-drawer] 读取本地偏好失败，将使用默认布局：${err?.message || err}`);
      return null;
    }
  }

  async function injectIntoConnection(conn) {
    const initialPrefs = await readInitialPrefsSafe();
    const injectExpr = buildInjectExpression(hostScript, {
      serverOrigin,
      bootToken,
      prefsToken,
      initialPrefs
    });
    const result = await evaluateChecked(conn, injectExpr, 5000);
    return validateInjectResult(result);
  }

  function detachEntry(targetId, entry) {
    if (attached.get(targetId) === entry) {
      attached.delete(targetId);
    }
    entry?.conn?.close();
  }

  async function verifyDeferredEntry(tid, entry) {
    if (shuttingDown || superseded || entry.conn.closed) return;
    try {
      const status = await evaluateChecked(entry.conn, CHECK_MOUNT_EXPRESSION, 3000);
      if (status?.mounted === true) {
        entry.state = 'mounted';
        entry.deferredSince = 0;
        console.log(`[agy-timeline-drawer] 延迟挂载已确认落位：${entry.title || tid}`);
        return;
      }
      const timedOut = entry.deferredSince > 0 && (Date.now() - entry.deferredSince) > DEFERRED_REINJECT_MS;
      if (!status?.pending || timedOut) {
        const res = await injectIntoConnection(entry.conn);
        entry.state = res.state;
        entry.deferredSince = res.state === 'deferred' ? Date.now() : 0;
      }
    } catch (err) {
      console.warn(`[agy-timeline-drawer] 校验延迟挂载失败，准备重连（${tid}）：${err?.message || err}`);
      detachEntry(tid, entry);
    }
  }

  async function attachTarget(target) {
    if (shuttingDown || superseded || attached.has(target.id)) return;
    let conn = null;
    try {
      conn = await CdpConnection.connect(target.webSocketDebuggerUrl, 2500);
      const entry = {
        id: target.id,
        title: target.title || target.id,
        wsUrl: target.webSocketDebuggerUrl,
        conn,
        state: 'connecting',
        deferredSince: 0
      };
      attached.set(target.id, entry);
      conn.onClose = () => {
        if (attached.get(target.id) === entry) {
          attached.delete(target.id);
        }
      };
      await conn.send('Runtime.enable', {}, 3000).catch(() => {});
      await conn.send('Page.enable', {}, 3000).catch(() => {});
      conn.on('Page.loadEventFired', () => {
        if (shuttingDown || superseded || conn.closed) return;
        void injectIntoConnection(conn)
          .then((res) => {
            if (attached.get(target.id) === entry) {
              entry.state = res.state;
              entry.deferredSince = res.state === 'deferred' ? Date.now() : 0;
            }
          })
          .catch((err) => {
            console.warn(
              `[agy-timeline-drawer] Page.loadEventFired 重挂失败，移除待重连（${target.id}）：${err?.message || err}`
            );
            detachEntry(target.id, entry);
          });
      });
      const res = await injectIntoConnection(conn);
      entry.state = res.state;
      entry.deferredSince = res.state === 'deferred' ? Date.now() : 0;
      console.log(`[agy-timeline-drawer] 已挂载抽屉到窗口（${entry.state}）：${entry.title}`);
    } catch (err) {
      if (conn) conn.close();
      attached.delete(target.id);
      console.warn(`[agy-timeline-drawer] 挂载窗口失败（${target.id}）：${err?.message || err}`);
    }
  }

  function nextPollDelayMs() {
    if ((Date.now() - startedAtMs) < coldStartMs) return fastPollMs;
    for (const entry of attached.values()) {
      if (entry.state === 'deferred') return fastPollMs;
    }
    return slowPollMs;
  }

  function scheduleNextTick(delayOverride = null) {
    if (shuttingDown || superseded) return;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    const delay = Number.isFinite(delayOverride) ? Math.max(20, delayOverride) : nextPollDelayMs();
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void tickScan();
    }, delay);
    if (typeof pollTimer.unref === 'function') pollTimer.unref();
  }

  async function tickScan() {
    if (shuttingDown || superseded || scanning) return;
    if (!checkOwnership()) return;
    if (!checkSidecarConfig()) return;
    scanning = true;
    try {
      const scanResult = await findEligibleTargetsAcrossCandidates(customPortFile, env);
      const targets = scanResult.targets;
      const aliveIds = new Set(targets.map((t) => t.id));
      for (const [tid, entry] of attached.entries()) {
        if (!aliveIds.has(tid) || entry.conn.closed) {
          detachEntry(tid, entry);
        } else if (entry.state === 'deferred') {
          await verifyDeferredEntry(tid, entry);
        }
      }
      for (const target of targets) {
        if (shuttingDown || superseded) break;
        if (!attached.has(target.id)) {
          await attachTarget(target);
        }
      }
    } catch {
      // Wait for next poll cycle if CDP port is temporarily unavailable
    } finally {
      scanning = false;
      scheduleNextTick();
    }
  }

  function closeWatchers() {
    if (portWatchTimer) {
      clearTimeout(portWatchTimer);
      portWatchTimer = null;
    }
    for (const w of [lockWatcher, portWatcher, configFsWatcher]) {
      if (w) {
        try {
          w.close();
        } catch {
          // Ignore close errors
        }
      }
    }
    lockWatcher = null;
    portWatcher = null;
    configFsWatcher = null;
  }

  async function shutdown(signal, { cleanDom = true } = {}) {
    if (shuttingDown) return;
    shuttingDown = true;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (configTimer) {
      clearInterval(configTimer);
      configTimer = null;
    }
    closeWatchers();

    const entries = [...attached.values()];
    attached.clear();
    if (!superseded) {
      const curLock = readJsonFileSafe(lockPath);
      if (
        curLock.exists &&
        !curLock.malformed &&
        curLock.data &&
        (curLock.data.ownerToken !== ownerToken || curLock.data.pid !== process.pid)
      ) {
        superseded = true;
      }
    }
    if (cleanDom && !superseded) {
      console.log(`[agy-timeline-drawer] 收到 ${signal}，正在清理抽屉并退出...`);
      await Promise.allSettled(
        entries.map(async (entry) => {
          try {
            if (!entry.conn.closed) {
              await entry.conn.send('Runtime.evaluate', { expression: DESTROY_EXPRESSION, returnByValue: true }, 2000);
            }
          } catch {
            // Ignore target errors during shutdown
          } finally {
            entry.conn.close();
          }
        })
      );
    } else {
      for (const entry of entries) {
        entry.conn.close();
      }
    }

    await serverHandle.stop().catch(() => {});

    if (!superseded) {
      let cleanupMutex = null;
      try {
        cleanupMutex = await acquireDaemonMutex(acquirePath, ownerToken, { timeoutMs: 1500 });
        removeOwnedFile(runtimePath, ownerToken, process.pid);
        removeOwnedFile(lockPath, ownerToken, process.pid);
      } catch (err) {
        // Never unlink runtime/lock unlocked; leave dead-PID files for safe mutex-serialized reclamation.
        console.warn(`[agy-timeline-drawer] 退出清理未拿到互斥锁，已跳过文件删除：${err?.message || err}`);
      } finally {
        await cleanupMutex?.release();
      }
    }

    exitFn(0);
  }

  if (!opts.skipSignals) {
    const signals = process.platform === 'win32'
      ? ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']
      : ['SIGINT', 'SIGTERM', 'SIGHUP'];
    for (const sig of signals) {
      try {
        process.on(sig, () => void shutdown(sig, { cleanDom: true }));
      } catch {
        // Ignore unsupported signals on host platform
      }
    }
  }

  // Watch state directory (for immediate takeover retirement)
  const lockBaseName = path.basename(lockPath).toLowerCase();
  lockWatcher = watchDirSafe(path.dirname(lockPath), (_evt, filename) => {
    if (!filename || filename.toLowerCase() === lockBaseName) {
      checkOwnership();
    }
  });

  // Watch DevToolsActivePort directory (cold-start instant wake)
  const portFileCandidates = customPortFile ? [customPortFile] : resolvePortFileCandidates(env);
  if (portFileCandidates.length > 0 && portFileCandidates[0]) {
    portWatcher = watchDirSafe(path.dirname(portFileCandidates[0]), () => {
      if (shuttingDown || superseded) return;
      if (portWatchTimer) clearTimeout(portWatchTimer);
      portWatchTimer = setTimeout(() => {
        portWatchTimer = null;
        void tickScan();
      }, WATCH_DEBOUNCE_MS);
      if (typeof portWatchTimer.unref === 'function') portWatchTimer.unref();
    });
  }

  // Sidecar mode: watch config.json directory + periodic mtime:size check
  if (isSidecar) {
    const cfgBaseName = path.basename(configPath).toLowerCase();
    configFsWatcher = watchDirSafe(path.dirname(configPath), (_evt, filename) => {
      if (!filename || filename.toLowerCase() === cfgBaseName) {
        checkSidecarConfig();
      }
    });
    configTimer = setInterval(() => {
      checkSidecarConfig();
    }, configPollMs);
    if (typeof configTimer.unref === 'function') configTimer.unref();
  }

  void tickScan();

  return {
    ownerToken,
    origin: serverOrigin,
    port: info.port,
    runtimePath,
    lockPath,
    shutdown
  };
}

function isMainEntry() {
  const entry = process.argv[1];
  if (!entry) return false;
  const resolveReal = (p) => {
    try {
      return typeof fs.realpathSync.native === 'function'
        ? fs.realpathSync.native(path.resolve(p))
        : fs.realpathSync(path.resolve(p));
    } catch {
      return path.resolve(p);
    }
  };
  const a = resolveReal(entry);
  const b = resolveReal(__filename);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMainEntry()) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--remove')) {
    removeFromAllTargets().catch((err) => {
      console.error(`[agy-timeline-drawer] 清理失败：${err?.message || err}`);
      process.exitCode = 1;
    });
  } else {
    runDaemon({ sidecar: args.has('--sidecar') }).catch((err) => {
      console.error(`[agy-timeline-drawer] 启动失败：${err?.message || err}`);
      process.exitCode = 1;
    });
  }
}
