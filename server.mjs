import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getConversationSignatureDetails,
  getSharedDataSignature,
  isValidConvId,
  listRecentConversations,
  loadConversationSummaries,
  loadLedgers,
  loadLineage,
  parseConversationTimeline,
  readActiveConversationHint
} from './parser.mjs';
import { resolveDefaultScratchParent } from './parser/sources.mjs';
import { defaultSummarizer } from './summarizer.mjs';
import {
  buildCaptureFilename,
  detectNumericAnomalies,
  isCaptureFilename,
  isSafeTapeFilename,
  sanitizeTapePayload,
  validateTapePayload
} from './diag/tape.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_SERVICE_NAME = 'agy-timeline';

const LOOPBACK_HOST_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;
const LOOPBACK_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;
const WEBVIEW_ORIGIN_RE = /^(?:vscode-webview|vscode-file|plugin|antigravity|app):\/\/[a-zA-Z0-9._-]+(?::\d{1,5})?$/i;

export const DEFAULT_DRAWER_PREFS = Object.freeze({
  collapsed: true,
  mode: 'docked',
  dockedWidth: 320,
  floatLeft: 320,
  floatTop: 84,
  floatWidth: 360,
  floatHeight: 620
});

export const DRAWER_PREFS_LIMITS = Object.freeze({
  dockedWidth: [260, 480],
  floatLeft: [8, 4000],
  floatTop: [4, 4000],
  floatWidth: [280, 680],
  floatHeight: [360, 2400]
});

const DRAWER_PREFS_NUMERIC_KEYS = ['dockedWidth', 'floatLeft', 'floatTop', 'floatWidth', 'floatHeight'];
const PREFS_MAX_BODY_BYTES = 4096;
const TRANSIENT_FS_ERR_CODES = new Set(['EBUSY', 'EACCES', 'EPERM']);

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function assertNoSymlinkChain(targetPath) {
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
      if (err && err.code === 'ENOENT') break;
      throw err;
    }
    if (st.isSymbolicLink()) {
      const e = new Error(`Refusing symlink path component: ${curr}`);
      e.code = 'ESYMLINK';
      throw e;
    }
    if (curr === resolved && !st.isFile()) {
      const e = new Error(`Refusing non-file prefs target: ${curr}`);
      e.code = 'ENOTFILE';
      throw e;
    }
  }
}

// 目录链：逐级 lstat，任一已存在分量为软链/重解析点或非目录即拒绝；首个不存在分量起停止检查
export function assertNoSymlinkDirChain(dirPath) {
  const resolved = path.resolve(dirPath);
  const { root } = path.parse(resolved);
  const parts = resolved.slice(root.length).split(path.sep).filter(Boolean);
  let curr = root || path.sep;
  for (const part of parts) {
    curr = path.join(curr, part);
    let st;
    try {
      st = fs.lstatSync(curr);
    } catch (err) {
      if (err && err.code === 'ENOENT') return;
      throw err;
    }
    if (st.isSymbolicLink()) {
      const e = new Error(`Refusing symlink path component: ${curr}`);
      e.code = 'ESYMLINK';
      throw e;
    }
    if (!st.isDirectory()) {
      const e = new Error(`Refusing non-directory path component: ${curr}`);
      e.code = 'ENOTDIR';
      throw e;
    }
  }
}

// 文件链：父目录链走目录校验；目标文件若已存在则必须是普通文件且非软链
export function assertNoSymlinkFileChain(filePath) {
  const resolved = path.resolve(filePath);
  assertNoSymlinkDirChain(path.dirname(resolved));
  let st;
  try {
    st = fs.lstatSync(resolved);
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    throw err;
  }
  if (st.isSymbolicLink()) {
    const e = new Error(`Refusing symlink file target: ${resolved}`);
    e.code = 'ESYMLINK';
    throw e;
  }
  if (!st.isFile()) {
    const e = new Error(`Refusing non-file target: ${resolved}`);
    e.code = 'ENOTFILE';
    throw e;
  }
}

const DEBUG_CAPTURE_PATH = '/api/debug/capture';
const DEBUG_TAPES_PATH = '/api/debug/tapes';
const DEBUG_TAPE_PATH = '/api/debug/tape';
const CAPTURE_MAX_BODY_BYTES = 2 * 1024 * 1024;
const TAPE_MAX_READ_BYTES = 4 * 1024 * 1024;
const CAPTURE_KEEP_COUNT = 30;
const TAPE_SOURCES = new Set(['capture', 'fixture']);

export function sanitizeDrawerPrefs(raw, base = DEFAULT_DRAWER_PREFS, { strict = false } = {}) {
  const safeBase = {
    collapsed: typeof base?.collapsed === 'boolean' ? base.collapsed : DEFAULT_DRAWER_PREFS.collapsed,
    mode: base?.mode === 'floating' ? 'floating' : 'docked',
    dockedWidth: DEFAULT_DRAWER_PREFS.dockedWidth,
    floatLeft: DEFAULT_DRAWER_PREFS.floatLeft,
    floatTop: DEFAULT_DRAWER_PREFS.floatTop,
    floatWidth: DEFAULT_DRAWER_PREFS.floatWidth,
    floatHeight: DEFAULT_DRAWER_PREFS.floatHeight
  };
  for (const k of DRAWER_PREFS_NUMERIC_KEYS) {
    const [min, max] = DRAWER_PREFS_LIMITS[k];
    const v = base?.[k];
    safeBase[k] = typeof v === 'number' && Number.isFinite(v)
      ? Math.max(min, Math.min(max, Math.round(v)))
      : DEFAULT_DRAWER_PREFS[k];
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (strict) {
      const e = new Error('Preferences payload must be a JSON object');
      e.code = 'EINVALID_PREFS';
      throw e;
    }
    return safeBase;
  }

  const out = { ...safeBase };
  let matchedCount = 0;

  if (Object.prototype.hasOwnProperty.call(raw, 'collapsed')) {
    if (typeof raw.collapsed !== 'boolean') {
      if (strict) {
        const e = new Error('Invalid "collapsed": expected boolean');
        e.code = 'EINVALID_PREFS';
        throw e;
      }
    } else {
      out.collapsed = raw.collapsed;
      matchedCount++;
    }
  }

  if (Object.prototype.hasOwnProperty.call(raw, 'mode')) {
    if (raw.mode !== 'docked' && raw.mode !== 'floating') {
      if (strict) {
        const e = new Error('Invalid "mode": expected "docked" or "floating"');
        e.code = 'EINVALID_PREFS';
        throw e;
      }
    } else {
      out.mode = raw.mode;
      matchedCount++;
    }
  }

  for (const k of DRAWER_PREFS_NUMERIC_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, k)) continue;
    const val = raw[k];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      if (strict) {
        const e = new Error(`Invalid "${k}": expected finite number`);
        e.code = 'EINVALID_PREFS';
        throw e;
      }
    } else {
      const [min, max] = DRAWER_PREFS_LIMITS[k];
      out[k] = Math.max(min, Math.min(max, Math.round(val)));
      matchedCount++;
    }
  }

  if (strict && matchedCount === 0) {
    const e = new Error('No valid drawer preference fields supplied');
    e.code = 'EINVALID_PREFS';
    throw e;
  }

  return out;
}

export async function readDrawerPrefs(prefsPath) {
  const resolved = path.resolve(prefsPath);
  assertNoSymlinkChain(resolved);
  let raw = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      raw = await fs.promises.readFile(resolved, 'utf8');
      break;
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return { exists: false, prefs: { ...DEFAULT_DRAWER_PREFS } };
      }
      if (err && TRANSIENT_FS_ERR_CODES.has(err.code) && attempt < 3) {
        await sleepMs(20);
        continue;
      }
      throw err;
    }
  }

  const text = raw.replace(/^\uFEFF/, '');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const e = new Error(`Corrupt drawer preferences JSON: ${err?.message || err}`);
    e.code = 'EPREFS_CORRUPT';
    throw e;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const e = new Error('Corrupt drawer preferences JSON: root must be an object');
    e.code = 'EPREFS_CORRUPT';
    throw e;
  }
  return { exists: true, prefs: sanitizeDrawerPrefs(parsed) };
}

export async function writeDrawerPrefsAtomic(prefsPath, prefs) {
  const clean = sanitizeDrawerPrefs(prefs);
  const resolved = path.resolve(prefsPath);
  assertNoSymlinkChain(resolved);
  await fs.promises.mkdir(path.dirname(resolved), { recursive: true });
  assertNoSymlinkChain(resolved);

  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = `${resolved}.${process.pid}.${rand}.tmp`;
  const payload = `${JSON.stringify(clean, null, 2)}\n`;
  try {
    const fh = await fs.promises.open(tmpPath, 'wx');
    try {
      await fh.writeFile(payload, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    const verifyRaw = await fs.promises.readFile(tmpPath, 'utf8');
    const verifyParsed = JSON.parse(verifyRaw.replace(/^\uFEFF/, ''));
    if (!verifyParsed || typeof verifyParsed !== 'object' || Array.isArray(verifyParsed)) {
      throw new Error('Failed to verify staged drawer preferences file');
    }
    assertNoSymlinkChain(resolved);

    const delays = [20, 40, 80, 120, 160];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        await fs.promises.rename(tmpPath, resolved);
        break;
      } catch (err) {
        if (err && TRANSIENT_FS_ERR_CODES.has(err.code) && attempt < delays.length) {
          await sleepMs(delays[attempt]);
          continue;
        }
        throw err;
      }
    }
  } finally {
    try {
      await fs.promises.unlink(tmpPath);
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        // Ignore cleanup errors on temp file
      }
    }
  }
  return clean;
}

function readJsonBodyLimited(req, maxBytes = PREFS_MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        const e = new Error('Request body too large');
        e.code = 'EBODY_TOO_LARGE';
        settled = true;
        req.pause?.();
        reject(e);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
      try {
        const parsed = JSON.parse(text);
        resolve(parsed);
      } catch {
        const e = new Error('Invalid JSON body');
        e.code = 'EINVALID_JSON';
        reject(e);
      }
    });
    req.on('error', (err) => fail(err));
  });
}

function makeCodedError(message, code) {
  const e = new Error(message);
  e.code = code;
  return e;
}

export function resolveCapturesDir(options = {}, env = process.env) {
  const fromOpt = typeof options?.capturesDir === 'string' ? options.capturesDir.trim() : '';
  if (fromOpt) return path.resolve(fromOpt);
  const fromEnv = String(env?.AGY_TIMELINE_CAPTURES_DIR || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  const scratchParent = resolveDefaultScratchParent(env);
  if (scratchParent) {
    try {
      if (fs.statSync(scratchParent).isDirectory()) {
        return path.join(scratchParent, 'timeline-captures');
      }
    } catch {
      // Scratch parent missing: fall back to OS temp dir
    }
  }
  return path.join(os.tmpdir(), 'agy-timeline-captures');
}

export function resolveFixturesDir(options = {}) {
  const fromOpt = typeof options?.fixturesDir === 'string' ? options.fixturesDir.trim() : '';
  return fromOpt ? path.resolve(fromOpt) : path.join(__dirname, 'diag', 'fixtures');
}

function resolveTapeFilePath(dir, name) {
  if (!isSafeTapeFilename(name)) throw makeCodedError('Invalid tape name', 'EINVALID_NAME');
  const baseDir = path.resolve(dir);
  const full = path.resolve(baseDir, name);
  const rel = path.relative(baseDir, full);
  if (
    !rel ||
    rel.startsWith('..') ||
    path.isAbsolute(rel) ||
    rel.includes('/') ||
    rel.includes('\\') ||
    path.dirname(full) !== baseDir
  ) {
    throw makeCodedError('Path traversal rejected', 'EPATH_TRAVERSAL');
  }
  return full;
}

function mapTapeError(err, fallbackMessage) {
  const code = err?.code || '';
  if (code === 'EINVALID_NAME' || code === 'EINVALID_SOURCE' || code === 'EPATH_TRAVERSAL' || code === 'EINVALID_TAPE') {
    return [400, err.message];
  }
  if (code === 'ESYMLINK') return [403, 'Refusing symlink/reparse-point path'];
  if (code === 'ENOTFILE' || code === 'ENOTDIR') return [403, 'Refusing non-regular path component'];
  if (code === 'ENOENT') return [404, 'Tape not found'];
  if (code === 'ETAPE_TOO_LARGE') return [413, err.message || 'Tape file too large'];
  return [500, `${fallbackMessage}${code ? ` (${code})` : ''}`];
}

async function writeTapeFileAtomic(dir, filename, text) {
  const baseDir = path.resolve(dir);
  assertNoSymlinkDirChain(baseDir);
  await fs.promises.mkdir(baseDir, { recursive: true });
  assertNoSymlinkDirChain(baseDir);
  const target = resolveTapeFilePath(baseDir, filename);
  assertNoSymlinkFileChain(target);
  const tmpPath = `${target}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  let createdTmp = false;
  try {
    const fh = await fs.promises.open(tmpPath, 'wx');
    createdTmp = true;
    try {
      await fh.writeFile(text, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    assertNoSymlinkFileChain(target);
    const delays = [20, 40, 80, 120, 160];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        await fs.promises.rename(tmpPath, target);
        break;
      } catch (err) {
        if (err && TRANSIENT_FS_ERR_CODES.has(err.code) && attempt < delays.length) {
          await sleepMs(delays[attempt]);
          continue;
        }
        throw err;
      }
    }
  } finally {
    if (createdTmp) {
      try {
        await fs.promises.unlink(tmpPath);
      } catch {
        // Already renamed (ENOENT) or cleanup failure on own temp file
      }
    }
  }
  return target;
}

async function pruneTapeDir(dir, keep = CAPTURE_KEEP_COUNT, protectName = '') {
  const baseDir = path.resolve(dir);
  assertNoSymlinkDirChain(baseDir);
  const entries = await fs.promises.readdir(baseDir, { withFileTypes: true });
  const files = [];
  for (const ent of entries) {
    if (!ent.isFile() || !isCaptureFilename(ent.name)) continue;
    try {
      const st = await fs.promises.lstat(path.join(baseDir, ent.name));
      if (st.isFile()) files.push({ name: ent.name, mtimeMs: st.mtimeMs });
    } catch {
      // Vanished or unreadable entry: skip
    }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
  let removed = 0;
  const failedCodes = [];
  for (const f of files.slice(keep)) {
    if (f.name === protectName) continue;
    try {
      await fs.promises.unlink(path.join(baseDir, f.name));
      removed++;
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      failedCodes.push(err?.code || 'UNKNOWN');
    }
  }
  return { total: files.length, removed, failed: failedCodes.length, failedCodes };
}

async function listTapeDir(dir, source) {
  const baseDir = path.resolve(dir);
  let entries;
  try {
    assertNoSymlinkDirChain(baseDir);
    entries = await fs.promises.readdir(baseDir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw err;
  }
  const items = [];
  for (const ent of entries) {
    if (!ent.isFile() || !isSafeTapeFilename(ent.name)) continue;
    const full = path.join(baseDir, ent.name);
    let st;
    try {
      st = await fs.promises.lstat(full);
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      items.push({ name: ent.name, source, size: null, mtimeMs: null, frameCount: null, valid: false, error: err?.code || 'UNKNOWN' });
      continue;
    }
    if (!st.isFile()) continue;
    const oversize = st.size > TAPE_MAX_READ_BYTES;
    let frameCount = null;
    let valid = null;
    if (!oversize) {
      try {
        const parsed = JSON.parse((await fs.promises.readFile(full, 'utf8')).replace(/^\uFEFF/, ''));
        frameCount = Array.isArray(parsed?.frames) ? parsed.frames.length : null;
        valid = validateTapePayload(parsed).ok;
      } catch {
        valid = false;
      }
    }
    items.push({ name: ent.name, source, size: st.size, mtimeMs: Math.round(st.mtimeMs), frameCount, valid, oversize });
  }
  if (source === 'capture') {
    items.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0) || (a.name < b.name ? 1 : -1));
  } else {
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  return items;
}

async function readTapeFile(dir, name) {
  const full = resolveTapeFilePath(dir, name);
  assertNoSymlinkFileChain(full);
  let fh;
  try {
    fh = await fs.promises.open(full, 'r');
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) throw makeCodedError('Tape not found', 'ENOENT');
    throw err;
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw makeCodedError('Tape target is not a file', 'ENOTFILE');
    if (st.size > TAPE_MAX_READ_BYTES) throw makeCodedError('Tape file exceeds 4 MiB limit', 'ETAPE_TOO_LARGE');
    const raw = await fh.readFile('utf8');
    if (Buffer.byteLength(raw, 'utf8') > TAPE_MAX_READ_BYTES) {
      throw makeCodedError('Tape file exceeds 4 MiB limit', 'ETAPE_TOO_LARGE');
    }
    let tape;
    try {
      tape = JSON.parse(raw.replace(/^\uFEFF/, ''));
    } catch {
      throw makeCodedError('Corrupt tape JSON', 'EINVALID_TAPE');
    }
    return { tape, bytes: st.size, mtimeMs: Math.round(st.mtimeMs) };
  } finally {
    await fh.close();
  }
}

const STATIC_WHITELIST = new Map([
  ['/styles.css', { relPath: 'styles.css', contentType: 'text/css; charset=utf-8' }],
  ['/app.js', { relPath: 'app.js', contentType: 'application/javascript; charset=utf-8' }],
  ['/mock-data.js', { relPath: 'mock-data.js', contentType: 'application/javascript; charset=utf-8' }],
  ['/diag-client.js', { relPath: path.join('diag', 'diag-client.js'), contentType: 'application/javascript; charset=utf-8' }],
  ['/assets/logo.svg', { relPath: path.join('assets', 'logo.svg'), contentType: 'image/svg+xml; charset=utf-8' }]
]);

const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:* http://localhost:*; frame-ancestors 'self' vscode-webview: vscode-file: plugin: antigravity: app: http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*;";

export function resolvePort(env = process.env) {
  const candidates = [
    env.ANTIGRAVITY_SIDECAR_WEB_PORT,
    env.ANTIGRAVITY_SIDECAR_PORT,
    env.PORT,
    env.AGY_TIMELINE_PORT,
    '4188'
  ];
  for (const raw of candidates) {
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const n = Number.parseInt(String(raw).trim(), 10);
    if (Number.isInteger(n) && n >= 0 && n <= 65535) return n;
  }
  return 4188;
}

export function resolveSessionToken(env = process.env) {
  const hostToken = String(
    env.ANTIGRAVITY_SIDECAR_UI_TOKEN ||
      env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ||
      env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ||
      ''
  ).trim();
  return hostToken || crypto.randomBytes(32).toString('hex');
}

function isAllowedHostHeader(hostHeader) {
  if (typeof hostHeader !== 'string') return false;
  return LOOPBACK_HOST_RE.test(hostHeader.trim());
}

function isAllowedOriginHeader(originHeader) {
  if (originHeader === undefined || originHeader === null || originHeader === '') return true;
  if (typeof originHeader !== 'string') return false;
  const trimmed = originHeader.trim();
  if (trimmed === 'null') return true;
  return LOOPBACK_ORIGIN_RE.test(trimmed) || WEBVIEW_ORIGIN_RE.test(trimmed);
}

function verifyToken(provided, expected) {
  if (typeof provided !== 'string' || !provided || typeof expected !== 'string' || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractToken(req) {
  const raw = req.headers['x-drawer-token'] || req.headers['x-sidecar-token'] || req.headers['x-agy-csrf-token'];
  return typeof raw === 'string' ? raw.trim() : '';
}

function buildSecurityHeaders(req, extra = {}, { includeCors = false } = {}) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extra
  };
  if (
    includeCors &&
    typeof req.headers.origin === 'string' &&
    req.headers.origin.trim() &&
    isAllowedOriginHeader(req.headers.origin)
  ) {
    headers['Access-Control-Allow-Origin'] = req.headers.origin.trim();
    headers['Access-Control-Expose-Headers'] = 'ETag';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function escapeHtmlAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectTokenIntoHtml(rawHtml, token) {
  const safeToken = escapeHtmlAttr(token);
  const metaTag = `  <meta name="agy-sidecar-token" content="${safeToken}">\n`;
  if (/<\/head>/i.test(rawHtml)) {
    return rawHtml.replace(/<\/head>/i, () => `${metaTag}</head>`);
  }
  return `${metaTag}${rawHtml}`;
}

export function createTimelineServer(options = {}) {
  const env = options.env && typeof options.env === 'object' ? options.env : process.env;
  const host = typeof options.host === 'string' && options.host.trim() ? options.host.trim() : DEFAULT_HOST;
  const serviceName =
    typeof options.serviceName === 'string' && options.serviceName.trim()
      ? options.serviceName.trim()
      : DEFAULT_SERVICE_NAME;

  const listenPort =
    Number.isInteger(options.port) && options.port >= 0 && options.port <= 65535
      ? options.port
      : resolvePort(env);
  const sessionToken =
    typeof options.sessionToken === 'string' && options.sessionToken.trim()
      ? options.sessionToken.trim()
      : resolveSessionToken(env);
  const bootToken = typeof options.bootToken === 'string' ? options.bootToken.trim() : '';
  const prefsPath =
    typeof options.prefsPath === 'string' && options.prefsPath.trim()
      ? path.resolve(options.prefsPath.trim())
      : '';
  const prefsEnabled = Boolean(prefsPath);
  const effectivePrefsToken =
    typeof options.prefsToken === 'string' && options.prefsToken.trim()
      ? options.prefsToken.trim()
      : sessionToken;
  let prefsWriteQueue = Promise.resolve();
  const capturesDir = resolveCapturesDir(options, env);
  const fixturesDir = resolveFixturesDir(options);
  let captureWriteQueue = Promise.resolve();

  // OPTIONS 预检白名单与方法门禁共用同一判定源，保持同步
  function isPostAllowedPath(p) {
    return (prefsEnabled && p === '/api/drawer/prefs') || p === DEBUG_CAPTURE_PATH;
  }

  function allowedMethodsFor(p) {
    if (p === DEBUG_CAPTURE_PATH) return 'POST, OPTIONS';
    if (prefsEnabled && p === '/api/drawer/prefs') return 'GET, POST, OPTIONS';
    return 'GET, OPTIONS';
  }

  const brainDirOverride = String(env.AGY_TIMELINE_BRAIN_DIR || '').trim();
  const lineagePathOverride = String(env.AGY_TIMELINE_LINEAGE_PATH || '').trim();
  const apiDataDirOverride = String(env.AGY_TIMELINE_API_DATA_DIR || '').trim();
  const summariesDbPathOverride = String(env.AGY_TIMELINE_SUMMARIES_DB_PATH || '').trim();

  const parserOpts = {
    ...(brainDirOverride ? { brainDir: brainDirOverride } : {}),
    ...(lineagePathOverride ? { lineagePath: lineagePathOverride } : {}),
    ...(apiDataDirOverride ? { apiDataDir: apiDataDirOverride } : {}),
    ...(summariesDbPathOverride ? { summariesDbPath: summariesDbPathOverride } : {})
  };

  let cacheState = {
    sharedSig: '',
    lineage: null,
    ledgers: null,
    summaries: null
  };

  function getCachedSharedData(expectedSig = null) {
    const sharedSig = expectedSig || getSharedDataSignature(parserOpts);
    if (cacheState.sharedSig !== sharedSig || !cacheState.lineage || !cacheState.ledgers || !cacheState.summaries) {
      cacheState = {
        sharedSig,
        lineage: loadLineage(lineagePathOverride || undefined),
        ledgers: loadLedgers(apiDataDirOverride || undefined),
        summaries: loadConversationSummaries(summariesDbPathOverride || undefined)
      };
    }
    return cacheState;
  }

  function sendJson(req, res, statusCode, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildSecurityHeaders(req, extraHeaders, { includeCors: true })
    });
    res.end(body);
  }

  function handleCapturePost(req, res) {
    readJsonBodyLimited(req, CAPTURE_MAX_BODY_BYTES)
      .then((body) => {
        const rawValidation = validateTapePayload(body);
        if (!rawValidation.ok) {
          throw makeCodedError(`Invalid tape payload: ${rawValidation.errors.slice(0, 5).join('; ')}`, 'EINVALID_TAPE');
        }
        // 服务端二次脱敏；数值异常在脱敏后（键已清洗、数值原样保留）检测，序列化前留存现场
        const sanitizeReport = {};
        const sanitized = sanitizeTapePayload(body, { report: sanitizeReport });
        const numericAnomalies = detectNumericAnomalies(sanitized, '$');
        sanitized.serverDiag = { receivedAtMs: Date.now(), sanitizeReport, numericAnomalies };
        const cleanValidation = validateTapePayload(sanitized);
        if (!cleanValidation.ok) {
          throw makeCodedError(
            `Sanitized tape failed validation: ${cleanValidation.errors.slice(0, 5).join('; ')}`,
            'EINVALID_TAPE'
          );
        }
        const text = `${JSON.stringify(sanitized)}\n`;
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > TAPE_MAX_READ_BYTES) {
          throw makeCodedError('Sanitized tape exceeds 4 MiB read limit', 'ETAPE_TOO_LARGE');
        }
        const filename = buildCaptureFilename(Date.now());
        const frameCount = Array.isArray(sanitized.frames) ? sanitized.frames.length : 0;
        const warnings = [...cleanValidation.warnings];
        const op = captureWriteQueue.then(async () => {
          const savedPath = await writeTapeFileAtomic(capturesDir, filename, text);
          let pruneWarning = null;
          try {
            const pruned = await pruneTapeDir(capturesDir, CAPTURE_KEEP_COUNT, filename);
            if (pruned.failed > 0) {
              pruneWarning = `Failed to prune ${pruned.failed} old capture(s): ${[...new Set(pruned.failedCodes)].join(', ')}`;
            }
          } catch (err) {
            pruneWarning = `Capture rotation skipped: ${err?.code || 'UNKNOWN'}`;
          }
          return { savedPath, pruneWarning };
        });
        captureWriteQueue = op.catch(() => {});
        return op.then(({ savedPath, pruneWarning }) => ({
          ok: true,
          id: filename.replace(/\.json$/i, ''),
          filename,
          savedPath,
          relativePath: path.join(path.basename(capturesDir), filename),
          bytes,
          frameCount,
          warnings,
          numericAnomalies,
          pruneWarning
        }));
      })
      .then((result) => {
        if (!res.writableEnded) sendJson(req, res, 201, result);
      })
      .catch((err) => {
        if (res.writableEnded) return;
        if (err?.code === 'EBODY_TOO_LARGE') {
          res.once('finish', () => {
            try {
              req.destroy();
            } catch {
              // Ignore destroy errors
            }
          });
          sendJson(req, res, 413, { error: err.message }, { Connection: 'close' });
        } else if (err?.code === 'EINVALID_JSON' || err?.code === 'EINVALID_TAPE') {
          sendJson(req, res, 400, { error: err.message });
        } else {
          const [status, message] = mapTapeError(err, 'Failed to save capture');
          sendJson(req, res, status, { error: message });
        }
      });
  }

  let boundPort = listenPort;

  const server = http.createServer((req, res) => {
    const method = String(req.method || 'GET').toUpperCase();
    let url;
    try {
      url = new URL(req.url || '/', `http://${host}:${boundPort || 4188}`);
    } catch {
      sendJson(req, res, 400, { error: 'Malformed request URL' });
      return;
    }
    const pathname = url.pathname;

    if (!isAllowedHostHeader(req.headers.host)) {
      sendJson(req, res, 403, { error: 'Forbidden Host header: loopback only' });
      return;
    }

    if (method === 'OPTIONS') {
      if (!isAllowedOriginHeader(req.headers.origin)) {
        sendJson(req, res, 403, { error: 'Forbidden Origin header' });
        return;
      }
      res.writeHead(204, {
        ...buildSecurityHeaders(req, {}, { includeCors: true }),
        'Access-Control-Allow-Methods': allowedMethodsFor(pathname),
        'Access-Control-Allow-Headers':
          'Content-Type, X-Sidecar-Token, X-Drawer-Token, X-AGY-CSRF-Token, If-None-Match',
        'Access-Control-Allow-Private-Network': 'true'
      });
      res.end();
      return;
    }

    const allowPost = method === 'POST' && isPostAllowedPath(pathname);
    if (method !== 'GET' && !allowPost) {
      sendJson(req, res, 405, { error: 'Read-only service: GET only' });
      return;
    }

    const isApiRoute = pathname.startsWith('/api/');
    if (isApiRoute && !isAllowedOriginHeader(req.headers.origin)) {
      sendJson(req, res, 403, { error: 'Forbidden Origin header' });
      return;
    }

    // Public host health probe
    if (pathname === '/health') {
      sendJson(req, res, 200, {
        ok: true,
        service: serviceName,
        pid: process.pid,
        mode: 'local-readonly',
        port: boundPort
      });
      return;
    }

    // HTML entry with optional bootToken gate and injected per-session Sidecar token
    if (pathname === '/' || pathname === '/index.html') {
      if (bootToken) {
        const providedBoot = url.searchParams.get('bt') || '';
        if (!verifyToken(providedBoot, bootToken)) {
          sendJson(req, res, 403, { error: 'Forbidden: invalid boot token' });
          return;
        }
      }
      const indexPath = path.join(__dirname, 'index.html');
      if (!fs.existsSync(indexPath)) {
        sendJson(req, res, 500, { error: 'index.html missing' });
        return;
      }
      const rawHtml = fs.readFileSync(indexPath, 'utf8');
      const html = injectTokenIntoHtml(rawHtml, sessionToken);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': CSP_HEADER,
        ...buildSecurityHeaders(req)
      });
      res.end(html, 'utf8');
      return;
    }

    // Static whitelist assets
    if (STATIC_WHITELIST.has(pathname)) {
      const spec = STATIC_WHITELIST.get(pathname);
      const fullPath = path.join(__dirname, spec.relPath);
      if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
        sendJson(req, res, 404, { error: 'Asset not found' });
        return;
      }
      res.writeHead(200, {
        'Content-Type': spec.contentType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache'
      });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    // Authenticated /api/* routes
    if (isApiRoute) {
      if (prefsEnabled && pathname === '/api/drawer/prefs') {
        if (method === 'POST' && String(req.headers.origin || '').trim() === 'null') {
          sendJson(req, res, 403, { error: 'Forbidden Origin header' });
          return;
        }
        if (!verifyToken(extractToken(req), effectivePrefsToken)) {
          sendJson(req, res, 401, { error: 'Missing or invalid X-Drawer-Token' });
          return;
        }
        if (method === 'GET') {
          readDrawerPrefs(prefsPath)
            .then(({ exists, prefs }) => {
              if (!res.writableEnded) {
                sendJson(req, res, 200, { ok: true, prefs, source: exists ? 'disk' : 'default' });
              }
            })
            .catch((err) => {
              if (!res.writableEnded) {
                sendJson(req, res, 500, { error: err?.message || 'Failed to read drawer preferences' });
              }
            });
          return;
        }
        if (method === 'POST') {
          readJsonBodyLimited(req, PREFS_MAX_BODY_BYTES)
            .then((body) => {
              const op = prefsWriteQueue.then(async () => {
                const existing = await readDrawerPrefs(prefsPath);
                const nextPrefs = sanitizeDrawerPrefs(body, existing.prefs, { strict: true });
                return writeDrawerPrefsAtomic(prefsPath, nextPrefs);
              });
              prefsWriteQueue = op.catch(() => {});
              return op;
            })
            .then((saved) => {
              if (!res.writableEnded) {
                sendJson(req, res, 200, { ok: true, prefs: saved });
              }
            })
            .catch((err) => {
              if (res.writableEnded) return;
              if (err?.code === 'EBODY_TOO_LARGE') {
                res.once('finish', () => {
                  try {
                    req.destroy();
                  } catch {
                    // Ignore destroy errors
                  }
                });
                sendJson(req, res, 413, { error: err.message }, { Connection: 'close' });
              } else if (err?.code === 'EINVALID_JSON' || err?.code === 'EINVALID_PREFS') {
                sendJson(req, res, 400, { error: err.message });
              } else {
                sendJson(req, res, 500, { error: err?.message || 'Failed to save drawer preferences' });
              }
            });
          return;
        }
      }

      if (pathname === DEBUG_CAPTURE_PATH && method === 'POST') {
        if (!isAllowedHostHeader(req.headers.host)) {
          sendJson(req, res, 403, { error: 'Forbidden Host header: loopback only' });
          return;
        }
        if (String(req.headers.origin || '').trim() === 'null') {
          sendJson(req, res, 403, { error: 'Forbidden Origin header' });
          return;
        }
        if (!verifyToken(extractToken(req), sessionToken)) {
          sendJson(req, res, 401, { error: 'Missing or invalid X-Sidecar-Token' });
          return;
        }
        handleCapturePost(req, res);
        return;
      }

      if (!verifyToken(extractToken(req), sessionToken)) {
        sendJson(req, res, 401, { error: 'Missing or invalid X-Sidecar-Token' });
        return;
      }

      if (pathname === DEBUG_TAPES_PATH) {
        Promise.all([listTapeDir(fixturesDir, 'fixture'), listTapeDir(capturesDir, 'capture')])
          .then(([fixtures, captures]) => {
            if (!res.writableEnded) {
              sendJson(req, res, 200, {
                ok: true,
                fixtures,
                captures,
                limits: { maxReadBytes: TAPE_MAX_READ_BYTES, keepCaptures: CAPTURE_KEEP_COUNT }
              });
            }
          })
          .catch((err) => {
            if (res.writableEnded) return;
            const [status, message] = mapTapeError(err, 'Failed to list tapes');
            sendJson(req, res, status, { error: message });
          });
        return;
      }

      if (pathname === DEBUG_TAPE_PATH) {
        const source = String(url.searchParams.get('source') || '').trim();
        const name = String(url.searchParams.get('name') || '');
        if (!TAPE_SOURCES.has(source)) {
          sendJson(req, res, 400, { error: 'Invalid tape source: expected "capture" or "fixture"' });
          return;
        }
        if (!isSafeTapeFilename(name)) {
          sendJson(req, res, 400, { error: 'Invalid tape name' });
          return;
        }
        readTapeFile(source === 'capture' ? capturesDir : fixturesDir, name)
          .then(({ tape, bytes, mtimeMs }) => {
            if (res.writableEnded) return;
            const validation = validateTapePayload(tape);
            sendJson(req, res, 200, {
              ok: true,
              source,
              name,
              bytes,
              mtimeMs,
              validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings },
              tape
            });
          })
          .catch((err) => {
            if (res.writableEnded) return;
            const [status, message] = mapTapeError(err, 'Failed to read tape');
            sendJson(req, res, status, { error: message });
          });
        return;
      }

      if (pathname === '/api/health') {
        sendJson(req, res, 200, {
          ok: true,
          service: serviceName,
          mode: 'local-readonly',
          port: boundPort,
          aiAvailable: defaultSummarizer.isAvailable()
        });
        return;
      }

      if (pathname === '/api/conversations') {
        try {
          const rawLimit = Number.parseInt(url.searchParams.get('limit') || '35', 10);
          const limit = Number.isFinite(rawLimit) ? Math.min(80, Math.max(5, rawLimit)) : 35;
          const rawCurrent = (url.searchParams.get('current') || '').trim();
          const includeConvId = isValidConvId(rawCurrent) ? rawCurrent : '';
          const shared = getCachedSharedData();
          const items = listRecentConversations(limit, {
            ...parserOpts,
            lineage: shared.lineage,
            summaries: shared.summaries,
            includeConvId
          });
          const rawHint = readActiveConversationHint();
          let activeHint = null;
          if (rawHint) {
            const ageMs = Date.now() - rawHint.updatedAt;
            if (ageMs >= 0 && ageMs <= 30 * 60 * 1000) {
              activeHint = rawHint;
            }
          }
          sendJson(req, res, 200, { conversations: items, activeHint });
        } catch (err) {
          sendJson(req, res, 500, { error: err?.message || 'Failed to list conversations' });
        }
        return;
      }

      if (pathname === '/api/timeline') {
        const convId = url.searchParams.get('id') || '';
        if (!isValidConvId(convId)) {
          sendJson(req, res, 400, { error: 'Invalid conversation id' });
          return;
        }
        const sig = getConversationSignatureDetails(convId, parserOpts);
        if (!sig) {
          sendJson(req, res, 404, { error: 'Timeline not found' });
          return;
        }
        const aiParam = url.searchParams.get('ai');
        const enableAi = aiParam !== '0' && aiParam !== 'false';
        const cacheRev = enableAi ? defaultSummarizer.getConvCacheRev(convId) : 0;
        const etag = `W/"${sig.hash}-ai${enableAi ? 1 : 0}-r${cacheRev}"`;

        const ifNoneMatch = typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'].trim() : '';
        if (ifNoneMatch && ifNoneMatch === etag) {
          res.writeHead(304, {
            ETag: etag,
            ...buildSecurityHeaders(req, {}, { includeCors: true })
          });
          res.end();
          return;
        }
        try {
          const shared = getCachedSharedData(sig.sharedSig);
          const timeline = parseConversationTimeline(convId, {
            ...parserOpts,
            lineage: shared.lineage,
            ledgers: shared.ledgers,
            summaries: shared.summaries
          });
          defaultSummarizer.applyAndEnqueue(convId, timeline, { enableAi });
          sendJson(req, res, 200, { timeline }, { ETag: etag });
        } catch (err) {
          sendJson(req, res, 404, { error: err?.message || 'Timeline not found' });
        }
        return;
      }

      sendJson(req, res, 404, { error: 'API route not found' });
      return;
    }

    sendJson(req, res, 404, { error: 'Not Found' });
  });

  function getBoundPort() {
    return boundPort;
  }

  function getSessionToken() {
    return sessionToken;
  }

  function getCapturesDir() {
    return capturesDir;
  }

  function getFixturesDir() {
    return fixturesDir;
  }

  function getOrigin() {
    return `http://${host}:${boundPort}`;
  }

  function start() {
    if (server.listening) {
      return Promise.resolve({
        port: boundPort,
        host,
        origin: getOrigin(),
        token: sessionToken
      });
    }
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        boundPort = typeof addr === 'object' && addr ? addr.port : listenPort;
        resolve({
          port: boundPort,
          host,
          origin: getOrigin(),
          token: sessionToken
        });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(listenPort, host);
    });
  }

  function stop() {
    if (!server.listening) return Promise.resolve();
    return new Promise((resolve, reject) => {
      try {
        server.closeAllConnections?.();
      } catch {
        // Ignore if closeAllConnections is unavailable
      }
      server.close((err) => {
        if (err && err.code !== 'ERR_SERVER_NOT_RUNNING') reject(err);
        else resolve();
      });
    });
  }

  return {
    server,
    start,
    stop,
    getBoundPort,
    getSessionToken,
    getCapturesDir,
    getFixturesDir,
    getOrigin
  };
}

function isMainEntry() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(path.resolve(entry)) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(entry) === path.resolve(__filename);
  }
}

if (isMainEntry()) {
  const instance = createTimelineServer();
  instance
    .start()
    .then(({ host, port }) => {
      console.log(`[agy-timeline] Read-only sidecar listening at http://${host}:${port}`);
    })
    .catch((err) => {
      console.error(`[agy-timeline] Failed to start server: ${err?.message || err}`);
      process.exitCode = 1;
    });
}
