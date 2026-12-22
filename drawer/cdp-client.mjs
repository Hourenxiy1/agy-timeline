import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LOOPBACK_WS_RE = /^ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?(?:\/.*)?$/i;
const MAX_PORT_FILE_BYTES = 2048;

export function resolvePortFileCandidates(env = process.env, platform = process.platform) {
  const candidates = [];
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    candidates.push(path.join(appData, 'Antigravity', 'DevToolsActivePort'));
  } else if (platform === 'darwin') {
    candidates.push(path.join(os.homedir(), 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort'));
  } else {
    const xdg = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    candidates.push(path.join(xdg, 'Antigravity', 'DevToolsActivePort'));
  }
  return candidates;
}

function parsePortNumber(raw) {
  const s = String(raw ?? '').trim();
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number.parseInt(s, 10);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
}

function hasSymlinkChain(targetPath) {
  const resolved = path.resolve(targetPath);
  const { root } = path.parse(resolved);
  const rel = resolved.slice(root.length);
  const parts = rel.split(path.sep).filter(Boolean);
  let curr = root || path.sep;
  for (const part of parts) {
    curr = path.join(curr, part);
    let st;
    try {
      st = fs.lstatSync(curr);
    } catch (err) {
      if (err && err.code === 'ENOENT') return false;
      return true;
    }
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

function readPortFromFile(file) {
  if (!file || hasSymlinkChain(file)) return null;
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_PORT_FILE_BYTES) {
      return null;
    }
    const buf = Buffer.alloc(MAX_PORT_FILE_BYTES + 1);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    if (bytesRead <= 0 || bytesRead > MAX_PORT_FILE_BYTES) {
      return null;
    }
    const text = buf.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, '');
    if (text.length > MAX_PORT_FILE_BYTES) return null;
    const firstLine = text.split(/\r?\n/)[0];
    return parsePortNumber(firstLine);
  } catch {
    return null;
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

export function discoverCandidatePorts(overridePort = null, customPortFile = null, env = process.env, platform = process.platform) {
  const ordered = [];
  const seen = new Set();
  const push = (port) => {
    if (port && !seen.has(port)) {
      seen.add(port);
      ordered.push(port);
    }
  };

  push(parsePortNumber(overridePort));

  const files = customPortFile ? [customPortFile] : resolvePortFileCandidates(env, platform);
  for (const file of files) {
    push(readPortFromFile(file));
  }

  push(parsePortNumber(env?.AG_CDP_PORT));
  return ordered;
}

export function discoverActivePort(overridePort = null, customPortFile = null, env = process.env, platform = process.platform) {
  const candidates = discoverCandidatePorts(overridePort, customPortFile, env, platform);
  return candidates.length > 0 ? candidates[0] : null;
}

export function isLoopbackWsUrl(wsUrl) {
  return typeof wsUrl === 'string' && LOOPBACK_WS_RE.test(wsUrl.trim());
}

export function isEligibleTarget(target) {
  if (!target || target.type !== 'page' || !isLoopbackWsUrl(target.webSocketDebuggerUrl)) {
    return false;
  }
  const url = String(target.url || '').trim();
  const title = String(target.title || '').trim();
  if (!url) return false;
  const lowUrl = url.toLowerCase();

  if (
    lowUrl.startsWith('devtools://') ||
    lowUrl.startsWith('data:') ||
    lowUrl.startsWith('about:') ||
    lowUrl.startsWith('chrome:') ||
    lowUrl.startsWith('chrome-extension:') ||
    lowUrl.startsWith('edge:') ||
    lowUrl.startsWith('blob:') ||
    lowUrl.startsWith('plugin:')
  ) {
    return false;
  }

  if (/^(?:untitled|launchpad)$/i.test(title) || /\/launchpad(?:\.html)?(?:[?#]|$)/i.test(lowUrl)) {
    return false;
  }

  if (lowUrl.startsWith('vscode-file://') || lowUrl.startsWith('app://')) {
    return true;
  }
  if (lowUrl.startsWith('file://')) {
    return /workbench|antigravity/i.test(lowUrl) || /\bantigravity\b/i.test(title);
  }

  const m = /^(https?):\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/[^?#]*)?(?:[?#]|$)/i.exec(url);
  if (!m) return false;
  const pathname = (m[3] || '/').toLowerCase();
  if (/^\/(?:viewer(?:\/|$)|sandbox(?:\/|$)|stream(?:\/|$)|api(?:\/|$))/.test(pathname)) {
    return false;
  }
  if (/\bantigravity\b/i.test(title)) return true;
  if (m[1].toLowerCase() === 'https' && (!title || /^127\.0\.0\.1(?::\d+)?/.test(title))) {
    return true;
  }
  return false;
}

export async function listEligibleTargets(port, fetchImpl = globalThis.fetch) {
  const validPort = parsePortNumber(port);
  if (!validPort || typeof fetchImpl !== 'function') return [];
  const res = await fetchImpl(`http://127.0.0.1:${validPort}/json/list`, {
    signal: AbortSignal.timeout(2500)
  });
  if (!res.ok) {
    throw new Error(`CDP /json/list failed: HTTP ${res.status}`);
  }
  const targets = await res.json();
  if (!Array.isArray(targets)) return [];
  return targets.filter(isEligibleTarget);
}

export class CdpConnection {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    this.onClose = null;

    const handleMessage = (evt) => {
      let msg;
      try {
        const raw = typeof evt.data === 'string' ? evt.data : String(evt.data || '');
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.method) {
        for (const cb of this.listeners.get(msg.method) || []) {
          try {
            cb(msg.params);
          } catch {
            // Keep dispatch resilient
          }
        }
        return;
      }
      if (!msg.id) return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        entry.resolve(msg.result);
      }
    };

    const markClosed = (reason) => {
      if (this.closed) return;
      this.closed = true;
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason || 'CDP connection closed'));
      }
      this.pending.clear();
      this.listeners.clear();
      if (typeof this.onClose === 'function') {
        try {
          this.onClose();
        } catch {
          // Ignore onClose failure
        }
      }
    };

    ws.addEventListener('message', handleMessage);
    ws.addEventListener('close', () => markClosed('CDP connection closed'));
    ws.addEventListener('error', () => markClosed('CDP socket error'));
  }

  static connect(wsUrl, timeoutMs = 3000) {
    if (!isLoopbackWsUrl(wsUrl)) {
      return Promise.reject(new Error('Refusing non-loopback CDP WebSocket URL'));
    }
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        reject(new Error('CDP connect timeout'));
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();

      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new CdpConnection(ws));
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('CDP connect failed'));
        },
        { once: true }
      );
    });
  }

  send(method, params = {}, timeoutMs = 5000) {
    if (this.closed) {
      return Promise.reject(new Error('CDP connection closed'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timeout`));
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  on(method, callback) {
    if (!method || typeof callback !== 'function') return () => {};
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    const list = this.listeners.get(method);
    list.push(callback);
    return () => {
      const idx = list.indexOf(callback);
      if (idx !== -1) list.splice(idx, 1);
    };
  }

  close() {
    if (this.closed) return;
    try {
      this.ws.close();
    } catch {
      // Ignore close errors
    }
  }
}
