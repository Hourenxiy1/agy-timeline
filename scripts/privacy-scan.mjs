#!/usr/bin/env node
// Pure read-only privacy & secret scanner for agy-timeline release gating (zero deps, ESM)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');
const SETTINGS_MAX_BYTES = 65536;

// Generic patterns only; personal names and custom folder names belong in local non-Git settings.json (privacyTerms) or AGY_TIMELINE_PRIVACY_TERMS
const GENERIC_LOCAL_PATH_RE = /Antigravity[\\/]+(?:API[\\/]+data|\.scratch)/gi;
const WIN_USER_PATH_RE = /[A-Za-z]:[\\/]+Users[\\/]+([^\s"'`\\/<>]+)/gi;
const TEST_PLACEHOLDER_USERS = new Set([
  'alice',
  'bob',
  'demo',
  'example',
  'test',
  'user',
  'x',
  'foo',
  'bar'
]);
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.svgz',
  '.pdf', '.zip', '.tar', '.gz', '.7z', '.mp4', '.mp3', '.wav', '.ogg',
  '.woff', '.woff2', '.ttf', '.otf', '.exe', '.dll', '.node', '.bin',
  '.db', '.sqlite', '.sqlite3', '.pyc'
]);
const SECRET_RULES = [
  /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{12,}/g,
  /\bAIza[0-9A-Za-z_-]{16,}/g,
  /\bgh[pousr]_[0-9A-Za-z]{16,}/g,
  /-----BEGIN\s+(?:[A-Z0-9]+\s+)*PRIVATE KEY-----/g,
  /\bSESSDATA\s*=\s*[^\s;'"`]{8,}/gi,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g
];

function isTestFile(relPath) {
  return /(?:^|\/)[^/]+\.test\.mjs$/i.test(String(relPath || '').replace(/\\/g, '/'));
}

function resolveHomeDir(env = process.env) {
  const fromEnv = process.platform === 'win32' ? String(env?.USERPROFILE || '') : String(env?.HOME || '');
  return fromEnv.trim() || os.homedir();
}

function resolveSettingsPath(env = process.env) {
  const custom = String(env?.AGY_TIMELINE_SETTINGS_PATH || '').trim();
  if (custom) return path.resolve(custom);
  const pluginData = String(env?.PLUGIN_DATA || '').trim();
  const base = pluginData
    ? path.resolve(pluginData)
    : path.join(resolveHomeDir(env), '.gemini', 'antigravity', 'plugin_data', 'agy-timeline');
  return path.join(base, 'settings.json');
}

export function loadPrivacyTerms(env = process.env) {
  const terms = [];
  const seen = new Set();
  const addTerm = (raw) => {
    const t = String(raw || '').trim();
    if (!t) return;
    const key = t.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(t);
  };

  const envTerms = String(env?.AGY_TIMELINE_PRIVACY_TERMS || '').trim();
  if (envTerms) {
    for (const part of envTerms.split(/[\r\n,]+/)) {
      addTerm(part);
    }
  }

  const settingsPath = resolveSettingsPath(env);
  try {
    const st = fs.lstatSync(settingsPath);
    if (!st.isSymbolicLink() && st.isFile() && st.size <= SETTINGS_MAX_BYTES) {
      const raw = fs.readFileSync(settingsPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray(parsed.privacyTerms)) {
        for (const item of parsed.privacyTerms) {
          if (typeof item === 'string') addTerm(item);
        }
      }
    }
  } catch (err) {
    if (!(err && err.code === 'ENOENT')) {
      process.stderr.write(`[privacy-scan] WARN: could not read local privacyTerms from settings.json (${err?.code || 'parse_error'})\n`);
    }
  }

  return terms;
}

/**
 * Decode UTF-8 (with or without BOM) or UTF-16LE/BE (with BOM).
 * Returns { kind: 'text', text } | { kind: 'binary' } | { kind: 'unreadable' }.
 */
export function decodeBufferForScan(buf, relPath) {
  if (!Buffer.isBuffer(buf)) return { kind: 'unreadable' };
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
    return { kind: 'text', text: new TextDecoder('utf-16le').decode(buf.subarray(2)) };
  }
  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) {
    return { kind: 'text', text: new TextDecoder('utf-16be').decode(buf.subarray(2)) };
  }
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) {
    return { kind: 'text', text: buf.subarray(3).toString('utf8') };
  }
  if (buf.includes(0)) {
    const ext = path.extname(String(relPath || '')).toLowerCase();
    return BINARY_EXTENSIONS.has(ext) ? { kind: 'binary' } : { kind: 'unreadable' };
  }
  return { kind: 'text', text: buf.toString('utf8') };
}

function makeViolation(file, line, column, ruleId, source) {
  // Never emit any surrounding raw line text to prevent leaking adjacent secrets, names, or paths
  return {
    file,
    line,
    column,
    ruleId,
    ...(source ? { source } : {}),
    snippet: `[REDACTED:${ruleId}]`
  };
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileCustomTermMatcher(term) {
  const raw = String(term || '').trim();
  if (!raw) return null;
  if (raw.includes('\\') || raw.includes('/')) {
    const pattern = raw.split(/[\\/]+/).map(escapeRegExp).join('[\\\\/]+');
    return new RegExp(pattern, 'gi');
  }
  return new RegExp(escapeRegExp(raw), 'gi');
}

/**
 * Scan decoded text content for generic local paths, Windows user paths, plaintext secrets,
 * and optional caller-provided custom privacyTerms.
 * Never returns raw matched text or surrounding line context.
 */
export function scanContent(relPath, text = '', options = {}) {
  const normalizedPath = String(relPath || '').replace(/\\/g, '/');
  const testFile = isTestFile(normalizedPath);
  const source = options.source || '';
  const customMatchers = Array.isArray(options.extraTerms)
    ? options.extraTerms.map(compileCustomTermMatcher).filter(Boolean)
    : [];
  const lines = String(text || '').split(/\r?\n/);
  const violations = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    let m;
    for (const re of customMatchers) {
      re.lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        violations.push(makeViolation(normalizedPath, lineNo, m.index + 1, 'custom-privacy-term', source));
        if (m[0].length === 0) re.lastIndex++;
      }
    }

    GENERIC_LOCAL_PATH_RE.lastIndex = 0;
    while ((m = GENERIC_LOCAL_PATH_RE.exec(line)) !== null) {
      violations.push(makeViolation(normalizedPath, lineNo, m.index + 1, 'personal-doc-path', source));
    }

    WIN_USER_PATH_RE.lastIndex = 0;
    while ((m = WIN_USER_PATH_RE.exec(line)) !== null) {
      const userName = String(m[1] || '').trim().toLowerCase();
      if (testFile && TEST_PLACEHOLDER_USERS.has(userName)) {
        continue;
      }
      violations.push(makeViolation(normalizedPath, lineNo, m.index + 1, 'win-user-path', source));
    }

    for (const re of SECRET_RULES) {
      re.lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        violations.push(makeViolation(normalizedPath, lineNo, m.index + 1, 'plaintext-secret', source));
      }
    }
  }

  return violations;
}

function listCandidateFiles(rootDir) {
  const out = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true
    }
  );
  const seen = new Set();
  const files = [];
  for (const item of out.split('\0')) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    files.push(item);
  }
  return files;
}

function listStagedFiles(rootDir) {
  const out = execFileSync(
    'git',
    ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'],
    {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true
    }
  );
  const seen = new Set();
  const files = [];
  for (const item of out.split('\0')) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    files.push(item);
  }
  return files;
}

function readStagedBlob(rootDir, relPath) {
  const gitPath = String(relPath || '').replace(/\\/g, '/');
  return execFileSync('git', ['show', `:${gitPath}`], {
    cwd: rootDir,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true
  });
}

function scanBuffer(relPath, buf, opts, counters, violations) {
  const decoded = decodeBufferForScan(buf, relPath);
  if (decoded.kind === 'binary') {
    counters.skippedBinary++;
    return;
  }
  if (decoded.kind === 'unreadable') {
    counters.scannedCount++;
    violations.push(makeViolation(String(relPath || '').replace(/\\/g, '/'), 1, 1, 'unreadable-encoding', opts.source));
    return;
  }
  counters.scannedCount++;
  const hits = scanContent(relPath, decoded.text, opts);
  if (hits.length > 0) {
    violations.push(...hits);
  }
}

export function runPrivacyScan(options = {}) {
  const rootDir = path.resolve(options.rootDir || DEFAULT_ROOT);
  const explicitFiles = Array.isArray(options.files);
  const files = explicitFiles ? options.files : listCandidateFiles(rootDir);
  const scanIndex = options.scanIndex !== false && !explicitFiles;
  const extraTerms = Array.isArray(options.extraTerms)
    ? options.extraTerms
    : loadPrivacyTerms(options.env || process.env);

  const counters = {
    scannedCount: 0,
    stagedScannedCount: 0,
    skippedBinary: 0,
    skippedMissing: 0
  };
  const violations = [];

  for (const relPath of files) {
    const absPath = path.join(rootDir, relPath);
    let st;
    try {
      st = fs.lstatSync(absPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        counters.skippedMissing++;
        continue;
      }
      throw err;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      continue;
    }
    const buf = fs.readFileSync(absPath);
    scanBuffer(relPath, buf, { extraTerms, source: 'worktree' }, counters, violations);
  }

  if (scanIndex) {
    const stagedFiles = listStagedFiles(rootDir);
    for (const relPath of stagedFiles) {
      const buf = readStagedBlob(rootDir, relPath);
      const before = counters.scannedCount;
      scanBuffer(relPath, buf, { extraTerms, source: 'index' }, counters, violations);
      if (counters.scannedCount > before) counters.stagedScannedCount++;
    }
  }

  const ok = counters.scannedCount > 0 && violations.length === 0;
  // Intentionally omit rootDir from report so --json never leaks local username or document paths
  return {
    ok,
    scannedCount: counters.scannedCount,
    stagedScannedCount: counters.stagedScannedCount,
    skippedBinary: counters.skippedBinary,
    skippedMissing: counters.skippedMissing,
    customTermsLoaded: extraTerms.length,
    violations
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
  const asJson = process.argv.includes('--json');
  try {
    const result = runPrivacyScan();
    if (asJson) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else if (result.ok) {
      process.stdout.write(
        `[privacy-scan] PASS: scanned ${result.scannedCount} item(s) (${result.stagedScannedCount} staged index, ${result.customTermsLoaded} local term(s); skipped ${result.skippedBinary} binary, ${result.skippedMissing} missing), 0 violation(s).\n`
      );
    } else if (result.scannedCount === 0) {
      process.stderr.write('[privacy-scan] FAIL: 0 files scanned (refusing empty PASS).\n');
    } else {
      process.stderr.write(
        `[privacy-scan] FAIL: ${result.violations.length} violation(s) across ${result.scannedCount} item(s):\n`
      );
      for (const v of result.violations) {
        const srcTag = v.source ? ` (${v.source})` : '';
        process.stderr.write(`  - ${v.file}:${v.line}:${v.column}${srcTag} [${v.ruleId}] ${v.snippet}\n`);
      }
    }
    process.exit(result.ok ? 0 : 1);
  } catch (err) {
    process.stderr.write(`[privacy-scan] ERROR: ${err?.message || err}\n`);
    process.exit(1);
  }
}
