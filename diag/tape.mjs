// agy-timeline 诊断磁带契约（纯 ESM、零第三方依赖；运行时与脚本共用）
import crypto from 'node:crypto';

export const TAPE_SCHEMA = 'agy-timeline-tape/v1';

export const TAPE_LIMITS = Object.freeze({
  maxFrames: 2000,
  maxDepth: 24,
  maxArrayLen: 600,
  maxObjectKeys: 400,
  maxTokenLen: 96,
  maxAnomalies: 200
});

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const UUID_TEST_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const SAFE_TOKEN_RE = /^[A-Za-z0-9_.:+#@=-]*$/;
const SAFE_KEY_RE = /^[A-Za-z0-9_$.:#@-]{1,64}$/;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]{1,120}\.json$/;
export const CAPTURE_FILENAME_RE = /^capture-\d{8}-\d{6}-[0-9a-f]{1,16}\.json$/;
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i;
const PATH_HINT_RE =
  /[A-Za-z]:[\\/]|\\\\[^\\\s]|file:\/\/|(?:^|\s)~[\\/]|(?:^|[\s"'=(])\/(?:Users|home|mnt|var|tmp|etc|opt|root|data|srv|Volumes|private)\//i;
const PLACEHOLDER_RE =
  /^(?:\[(?:text|path):\d+\]|\[(?:circular|depth|dropped)\]|(?:主控节点|子代理|用户输入|工具调用)#\d+ \(\d+字\))$/u;

// 允许保留原值的结构骨架字符串字段（仍需通过 safe-token 校验，UUID 一律哈希化）
const SAFE_STRING_KEYS = new Set([
  'id', 'convId', 'subConvId', 'parentId', 'parentConvId', 'conversationId', 'nodeId', 'branchId', 'groupId',
  'turnKey', 'kind', 'role', 'model', 'brandKey', 'lane', 'lanes', 'modeTag', 'status', 'phase', 'type',
  'family', 'provider', 'relation', 'mode', 'timestamp', 'createdAt', 'updatedAt', 'startedAt', 'completedAt',
  'endedAt', 'ts', 'code', 'sentinel', 'severity', 'ledger', 'theme', 'drawerMode', 'colorScheme', 'version',
  'frameKind', 'boundary', 'trigger', 'source', 'speed'
]);

// 路径类字段：无条件 [path:N]
const PATH_KEYS = new Set([
  'artifactPath', 'cwd', 'workspace', 'workdir', 'workDir', 'filePath', 'path', 'dir', 'directory',
  'handoffFile', 'transcriptPath', 'savedPath', 'relativePath', 'url', 'uri', 'href', 'file'
]);

// 带角色标签的自然语言字段：主控节点#4 (28字)
const LABELED_KEYS = new Set(['title', 'label', 'roleName', 'briefSummary', 'aiBrief', 'interactionText']);

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function countChars(str) {
  let n = 0;
  for (const _ of String(str)) n++;
  return n;
}

function toPosInt(v, fallback) {
  return Number.isInteger(v) && v > 0 ? v : fallback;
}

export function isSafeTapeFilename(name) {
  if (typeof name !== 'string') return false;
  if (!name || name.length > 125) return false;
  if (name.includes('\0') || name.includes('/') || name.includes('\\') || name.includes('..')) return false;
  if (!SAFE_FILENAME_RE.test(name)) return false;
  if (name.startsWith('.') || name.startsWith('-')) return false;
  const stem = name.split('.')[0];
  if (!stem || WINDOWS_RESERVED_RE.test(stem)) return false;
  return true;
}

export function isCaptureFilename(name) {
  return isSafeTapeFilename(name) && CAPTURE_FILENAME_RE.test(name);
}

export function toSafeTapeSlug(input, fallback = 'tape') {
  const base = String(input ?? '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 100)
    .replace(/[.-]+$/g, '');
  if (base && isSafeTapeFilename(`${base}.json`)) return base;
  const fb = String(fallback || 'tape').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 100) || 'tape';
  return isSafeTapeFilename(`${fb}.json`) ? fb : 'tape';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function buildCaptureFilename(nowMs = Date.now(), rand = crypto.randomBytes(3).toString('hex')) {
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  const stamp =
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-` +
    `${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  const safeRand = String(rand).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16) || '0';
  return `capture-${stamp}-${safeRand}.json`;
}

export function detectNumericAnomalies(obj, pathPrefix = '$', opts = {}) {
  const maxAnomalies = toPosInt(opts.maxAnomalies, TAPE_LIMITS.maxAnomalies);
  const maxDepth = toPosInt(opts.maxDepth, 64);
  const maxAbs = typeof opts.maxAbs === 'number' && opts.maxAbs > 0 ? opts.maxAbs : Number.MAX_SAFE_INTEGER;
  const out = [];
  const seen = new WeakSet();
  const walk = (v, p, depth) => {
    if (out.length >= maxAnomalies) return;
    if (typeof v === 'number') {
      if (Number.isNaN(v)) out.push({ path: p, value: 'NaN', kind: 'nan' });
      else if (!Number.isFinite(v)) out.push({ path: p, value: v > 0 ? 'Infinity' : '-Infinity', kind: 'infinity' });
      else if (Math.abs(v) > maxAbs) out.push({ path: p, value: String(v), kind: 'out-of-range' });
      return;
    }
    if (!v || typeof v !== 'object') return;
    if (seen.has(v)) return;
    seen.add(v);
    if (depth >= maxDepth) return;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length && out.length < maxAnomalies; i++) walk(v[i], `${p}[${i}]`, depth + 1);
      return;
    }
    for (const k of Object.keys(v)) {
      if (out.length >= maxAnomalies) break;
      const seg = /^[A-Za-z_$][\w$]*$/.test(k) ? `${p}.${k}` : `${p}[${JSON.stringify(k)}]`;
      walk(v[k], seg, depth + 1);
    }
  };
  walk(obj, String(pathPrefix || '$'), 0);
  return out;
}

function createSanitizeContext(opts = {}) {
  const salt = typeof opts.salt === 'string' ? opts.salt : TAPE_SCHEMA;
  const idMap = opts.idMap instanceof Map ? opts.idMap : null;
  const report = isPlainObject(opts.report) ? opts.report : {};
  for (const k of ['replacedStrings', 'hashedIds', 'truncatedArrays', 'truncatedKeys', 'circularRefs', 'depthCuts', 'droppedValues']) {
    if (typeof report[k] !== 'number') report[k] = 0;
  }
  return {
    maxDepth: toPosInt(opts.maxDepth, TAPE_LIMITS.maxDepth),
    maxArrayLen: toPosInt(opts.maxArrayLen, TAPE_LIMITS.maxArrayLen),
    maxObjectKeys: toPosInt(opts.maxObjectKeys, TAPE_LIMITS.maxObjectKeys),
    maxTokenLen: toPosInt(opts.maxTokenLen, TAPE_LIMITS.maxTokenLen),
    counter: 0,
    report,
    hashId(raw) {
      const key = String(raw).toLowerCase();
      report.hashedIds++;
      if (idMap) {
        if (!idMap.has(key)) idMap.set(key, `conv${idMap.size + 1}`);
        return idMap.get(key);
      }
      return `c-${crypto.createHash('sha256').update(`${salt}:${key}`).digest('hex').slice(0, 12)}`;
    }
  };
}

function roleLabelFor(parent) {
  if (!isPlainObject(parent)) return '主控节点';
  const s = `${parent.kind || ''} ${parent.role || ''} ${parent.type || ''}`.toLowerCase();
  if (/user/.test(s)) return '用户输入';
  if (/sub|branch|swarm|agent|worker|child/.test(s)) return '子代理';
  if (/tool|cmd|command|external|api|ledger/.test(s)) return '工具调用';
  return '主控节点';
}

function sanitizeString(str, key, parent, ctx) {
  if (PLACEHOLDER_RE.test(str)) return str;
  const len = countChars(str);
  if (PATH_KEYS.has(key) || PATH_HINT_RE.test(str)) {
    ctx.report.replacedStrings++;
    return `[path:${len}]`;
  }
  if (SAFE_STRING_KEYS.has(key)) {
    const hashed = str.replace(UUID_RE, (m) => ctx.hashId(m));
    if (hashed.length <= ctx.maxTokenLen && SAFE_TOKEN_RE.test(hashed)) return hashed;
  }
  ctx.report.replacedStrings++;
  if (LABELED_KEYS.has(key)) {
    const ordinal =
      isPlainObject(parent) && Number.isInteger(parent.stepIndex) && parent.stepIndex >= 0
        ? parent.stepIndex
        : ++ctx.counter;
    return `${roleLabelFor(parent)}#${ordinal} (${len}字)`;
  }
  return `[text:${len}]`;
}

function sanitizeKey(k, idx, ctx) {
  if (UUID_TEST_RE.test(k)) return k.replace(UUID_RE, (m) => ctx.hashId(m));
  if (SAFE_KEY_RE.test(k) && !PATH_HINT_RE.test(k)) return k;
  ctx.report.replacedStrings++;
  return `k#${idx}`;
}

function sanitizeValue(value, key, parent, ctx, depth, ancestors) {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'undefined') return undefined;
  if (t === 'number' || t === 'boolean') return value;
  if (t === 'string') return sanitizeString(value, key, parent, ctx);
  if (t !== 'object') {
    ctx.report.droppedValues++;
    return undefined;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (ancestors.has(value)) {
    ctx.report.circularRefs++;
    return '[circular]';
  }
  if (depth >= ctx.maxDepth) {
    ctx.report.depthCuts++;
    return '[depth]';
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const limit = Math.min(value.length, ctx.maxArrayLen);
      if (value.length > limit) ctx.report.truncatedArrays++;
      const out = [];
      for (let i = 0; i < limit; i++) {
        const v = sanitizeValue(value[i], key, parent, ctx, depth + 1, ancestors);
        out.push(v === undefined ? null : v);
      }
      return out;
    }
    const keys = Object.keys(value);
    const limit = Math.min(keys.length, ctx.maxObjectKeys);
    if (keys.length > limit) ctx.report.truncatedKeys++;
    const out = {};
    for (let i = 0; i < limit; i++) {
      const k = keys[i];
      const v = sanitizeValue(value[k], k, value, ctx, depth + 1, ancestors);
      if (v === undefined) continue;
      out[sanitizeKey(k, i, ctx)] = v;
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}

export function sanitizeTimelineSnapshot(timeline, opts = {}) {
  if (timeline === null || timeline === undefined) return null;
  const ctx = opts && opts.__ctx ? opts.__ctx : createSanitizeContext(opts || {});
  const out = sanitizeValue(timeline, '', null, ctx, 0, new Set());
  return out === undefined ? null : out;
}

export function sanitizeTapePayload(payload, opts = {}) {
  const ctx = createSanitizeContext(opts || {});
  const src = isPlainObject(payload) ? payload : {};
  const out = { schema: TAPE_SCHEMA };
  for (const k of Object.keys(src)) {
    if (k === 'schema') continue;
    if (k === 'frames') {
      const frames = Array.isArray(src.frames) ? src.frames : [];
      const max = toPosInt(opts.maxFrames, TAPE_LIMITS.maxFrames);
      out.frames = frames.slice(0, max).map((f) => {
        const v = sanitizeValue(f, 'frame', null, ctx, 0, new Set());
        return v === undefined ? null : v;
      });
      continue;
    }
    if (!SAFE_KEY_RE.test(k)) continue;
    const v = sanitizeValue(src[k], k, src, ctx, 0, new Set());
    if (v !== undefined) out[k] = v;
  }
  if (!out.frames) out.frames = [];
  return out;
}

export function validateTapePayload(payload, opts = {}) {
  const errors = [];
  const warnings = [];
  const maxFrames = toPosInt(opts.maxFrames, TAPE_LIMITS.maxFrames);
  if (!isPlainObject(payload)) {
    return { ok: false, errors: ['Tape payload must be a JSON object'], warnings, numericAnomalies: [] };
  }
  if (payload.schema !== TAPE_SCHEMA) errors.push(`Invalid "schema": expected "${TAPE_SCHEMA}"`);
  for (const k of ['meta', 'env']) {
    if (payload[k] !== undefined && !isPlainObject(payload[k])) errors.push(`Invalid "${k}": expected object`);
  }
  if (payload.flags !== undefined && !Array.isArray(payload.flags)) errors.push('Invalid "flags": expected array');
  if (!Array.isArray(payload.frames)) {
    errors.push('Invalid "frames": expected array');
  } else {
    const frames = payload.frames;
    if (frames.length === 0) {
      (opts.allowEmptyFrames === false ? errors : warnings).push('Tape contains no frames');
    }
    if (frames.length > maxFrames) errors.push(`Too many frames: ${frames.length} > ${maxFrames}`);
    const scan = Math.min(frames.length, maxFrames);
    let prevT = -Infinity;
    for (let i = 0; i < scan && errors.length < 50; i++) {
      const f = frames[i];
      if (!isPlainObject(f)) {
        errors.push(`Invalid frames[${i}]: expected object`);
        continue;
      }
      if (f.timeline !== undefined && f.timeline !== null && !isPlainObject(f.timeline)) {
        errors.push(`Invalid frames[${i}].timeline: expected object`);
      }
      for (const nk of ['index', 'tMs', 'dtMs']) {
        if (f[nk] !== undefined && typeof f[nk] !== 'number') errors.push(`Invalid frames[${i}].${nk}: expected number`);
      }
      if (typeof f.dtMs === 'number' && f.dtMs < 0) errors.push(`Invalid frames[${i}].dtMs: must be >= 0`);
      if (typeof f.tMs === 'number' && Number.isFinite(f.tMs)) {
        if (f.tMs < prevT) warnings.push(`frames[${i}].tMs is not monotonic`);
        prevT = f.tMs;
      }
    }
    if (isPlainObject(payload.meta) && typeof payload.meta.frameCount === 'number' && payload.meta.frameCount !== frames.length) {
      warnings.push(`meta.frameCount (${payload.meta.frameCount}) != frames.length (${frames.length})`);
    }
  }
  const numericAnomalies = detectNumericAnomalies(payload, '$');
  if (numericAnomalies.length > 0) {
    warnings.push(`${numericAnomalies.length} non-finite/out-of-range numeric value(s) detected before serialization`);
  }
  return { ok: errors.length === 0, errors, warnings, numericAnomalies };
}
