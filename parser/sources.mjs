import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_BRAIN_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');

const DEFAULT_SUMMARIES_DB_PATH = path.join(os.homedir(), '.gemini', 'antigravity', 'conversation_summaries.db');

const DEFAULT_LINEAGE_PATH = path.join(
  os.homedir(),
  '.gemini',
  'config',
  'skills',
  'conversation-handoff',
  'data',
  'lineage.json'
);

const DEFAULT_PLUGIN_SETTINGS_MAX_BYTES = 65536;
const PLUGIN_SETTINGS_PATH_KEYS = ['apiDataDir', 'scratchDir', 'offloadPython', 'offloadScript'];

function resolveHomeDir(env = process.env) {
  const fromEnv = process.platform === 'win32' ? String(env?.USERPROFILE || '') : String(env?.HOME || '');
  return fromEnv.trim() || os.homedir();
}

function resolvePluginDataDir(env = process.env) {
  const fromEnv = String(env?.PLUGIN_DATA || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(resolveHomeDir(env), '.gemini', 'antigravity', 'plugin_data', 'agy-timeline');
}

function resolvePluginSettingsPath(env = process.env) {
  const fromEnv = String(env?.AGY_TIMELINE_SETTINGS_PATH || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(resolvePluginDataDir(env), 'settings.json');
}

function readPluginSettings(env = process.env) {
  const settingsPath = resolvePluginSettingsPath(env);
  try {
    const st = fs.lstatSync(settingsPath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > DEFAULT_PLUGIN_SETTINGS_MAX_BYTES) {
      return {};
    }
    const raw = fs.readFileSync(settingsPath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const baseDir = path.dirname(settingsPath);
    const out = {};
    for (const key of PLUGIN_SETTINGS_PATH_KEYS) {
      const val = typeof parsed[key] === 'string' ? parsed[key].trim() : '';
      if (val) {
        out[key] = path.resolve(baseDir, val);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function resolveDefaultApiDataDir(env = process.env) {
  const fromEnv = String(env?.AGY_TIMELINE_API_DATA_DIR || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  const fromSettings = readPluginSettings(env).apiDataDir;
  if (fromSettings) return fromSettings;
  return path.join(resolvePluginDataDir(env), 'ledgers');
}

function resolveDefaultScratchParent(env = process.env) {
  const fromEnv = String(env?.AGY_TIMELINE_SCRATCH_DIR || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  const fromSettings = readPluginSettings(env).scratchDir;
  if (fromSettings) return fromSettings;
  return '';
}

const DEFAULT_API_DATA_DIR = resolveDefaultApiDataDir();

const DEFAULT_ACTIVE_HINT_PATH = path.join(
  os.homedir(),
  '.gemini',
  'antigravity',
  'plugin_data',
  'agy-timeline',
  'active-conv.json'
);

const SUBAGENT_SENDER_RE = /\[Message\]\s+timestamp=[^\s]+\s+sender=[a-zA-Z0-9_-]+/;

const SYS_MESSAGE_RE = /\[Message\]\s+timestamp=([^\s]+)\s+sender=([^\s]+)(?:\s+priority=[^\s]+)?\s+content=([\s\S]*)$/;

const CARD_TOOL_NAMES = new Set([
  'mcp_win-explorer_explorer_show_files_inline',
  'mcp_win-explorer_explorer_ask_card',
  'show_files_inline',
  'ask_card',
  'ask_question'
]);

const LEDGER_FILES = [
  { file: 'gpt_relay_ledger.jsonl', family: 'gpt_relay' },
  { file: 'minimax_ledger.jsonl', family: 'minimax' },
  { file: 'glm_ledger.jsonl', family: 'glm' },
  { file: 'deepseek_ledger.jsonl', family: 'deepseek' },
  { file: 'bailian_ledger.jsonl', family: 'bailian' },
  { file: 'legal_db_ledger.jsonl', family: 'legal_db' },
  { file: 'usage_ledger.jsonl', family: 'gemini' }
];

const CONV_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

const MAX_SUBAGENT_NESTED_BYTES = 2 * 1024 * 1024;

function isValidConvId(convId) {
  return typeof convId === 'string' && CONV_ID_RE.test(convId);
}

function readActiveConversationHint(hintPath = DEFAULT_ACTIVE_HINT_PATH) {
  try {
    const data = safeReadJson(hintPath, null);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const id = data.conversationId;
    const updatedAt = Number(data.updatedAt);
    if (!isValidConvId(id) || !Number.isFinite(updatedAt) || updatedAt <= 0) return null;
    return { id, updatedAt };
  } catch {
    return null;
  }
}

function safeReadJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function safeReadJsonl(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const items = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          items.push(parsed);
        }
      } catch {
        // Ignore malformed trailing lines while logs are being appended
      }
    }
    return items;
  } catch {
    return [];
  }
}

function loadLineage(lineagePath = DEFAULT_LINEAGE_PATH) {
  const data = safeReadJson(lineagePath, { version: 1, entries: {} });
  const entries = data && typeof data.entries === 'object' && data.entries ? data.entries : {};
  const childrenMap = new Map();

  for (const [id, entry] of Object.entries(entries)) {
    if (!entry || !entry.prev_id) continue;
    if (!childrenMap.has(entry.prev_id)) childrenMap.set(entry.prev_id, []);
    childrenMap.get(entry.prev_id).push({ id, ...entry });
  }
  return { entries, childrenMap };
}

function buildLineageChain(convId, lineage) {
  const { entries, childrenMap } = lineage;
  const chain = [];
  const visited = new Set();

  // Walk upstream
  const upstream = [];
  let cursor = entries[convId];
  let currId = convId;
  while (cursor && cursor.prev_id && !visited.has(cursor.prev_id)) {
    visited.add(cursor.prev_id);
    const prevEntry = entries[cursor.prev_id];
    upstream.unshift({
      id: cursor.prev_id,
      title: cursor.prev_title || prevEntry?.title || `对话 ${cursor.prev_id.slice(0, 8)}`,
      createdAt: cursor.prev_created_at || prevEntry?.created_at || '',
      relation: 'upstream',
      handoffFile: cursor.handoff_file ? path.basename(cursor.handoff_file) : ''
    });
    currId = cursor.prev_id;
    cursor = prevEntry;
  }

  chain.push(...upstream);
  const selfEntry = entries[convId];
  chain.push({
    id: convId,
    title: selfEntry?.title || `当前对话 (${convId.slice(0, 8)})`,
    createdAt: selfEntry?.created_at || '',
    relation: 'current',
    handoffFile: selfEntry?.handoff_file ? path.basename(selfEntry.handoff_file) : ''
  });

  // Walk downstream (BFS up to 6 hops to keep ribbon crisp)
  const queue = [...(childrenMap.get(convId) || [])];
  let hops = 0;
  while (queue.length > 0 && hops < 12) {
    const child = queue.shift();
    if (!child || visited.has(child.id)) continue;
    visited.add(child.id);
    hops++;
    chain.push({
      id: child.id,
      title: child.title || `下游对话 ${child.id.slice(0, 8)}`,
      createdAt: child.created_at || '',
      relation: 'downstream',
      handoffFile: child.handoff_file ? path.basename(child.handoff_file) : ''
    });
    const nextKids = childrenMap.get(child.id) || [];
    for (const k of nextKids) queue.push(k);
  }

  return chain;
}

function loadLedgers(apiDataDir) {
  const resolvedDir = typeof apiDataDir === 'string' && apiDataDir.trim()
    ? apiDataDir
    : resolveDefaultApiDataDir();
  const records = [];
  for (const spec of LEDGER_FILES) {
    const fp = path.join(resolvedDir, spec.file);
    const rows = safeReadJsonl(fp);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (String(r.note || '').startsWith('[agy-timeline-summary]')) continue;
      if (spec.file === 'legal_db_ledger.jsonl') {
        if (String(r.event_type || '').trim().toLowerCase() !== 'call') continue;
      }
      const tsMs = r.ts ? Date.parse(r.ts) : NaN;
      if (!Number.isFinite(tsMs)) continue;
      const rawProvider = String(r.provider || '').trim().toLowerCase();
      const rawSource = String(r.source || '').trim().toLowerCase();
      const rawModel = String(r.model || '').trim().toLowerCase();
      const family = (
        spec.file === 'gpt_relay_ledger.jsonl' &&
        (rawProvider === 'claude_relay' || rawSource.includes('claude_relay') || /^claude-/i.test(rawModel))
      )
        ? 'claude_relay'
        : spec.family;
      const hasEventId = r.event_id !== undefined && r.event_id !== null && r.event_id !== '';
      const hasId = r.id !== undefined && r.id !== null && r.id !== '';
      let rawKey;
      if (spec.family === 'legal_db') {
        rawKey = hasEventId
          ? `${spec.family}:eid:${rawProvider || 'unknown'}:${r.event_id}`
          : (hasId ? `${spec.family}:id:${rawProvider || 'unknown'}:${r.id}` : `${spec.family}:row:${i}`);
      } else {
        rawKey = hasId
          ? `${spec.family}:id:${r.id}`
          : (hasEventId ? `${spec.family}:eid:${r.event_id}` : `${spec.family}:row:${i}`);
      }
      records.push({
        ...r,
        _family: family,
        ...(spec.family === 'legal_db' ? { _legalProvider: rawProvider } : {}),
        _tsMs: tsMs,
        _ledgerKey: rawKey
      });
    }
  }
  records.sort((a, b) => a._tsMs - b._tsMs);
  return records;
}

function loadConversationSummaries(dbPath = DEFAULT_SUMMARIES_DB_PATH) {
  const map = new Map();
  if (!dbPath || !fs.existsSync(dbPath)) return map;
  let db = null;
  try {
    const require = createRequire(import.meta.url);
    const { DatabaseSync } = require('node:sqlite');
    if (typeof DatabaseSync !== 'function') return map;
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 300;');
    const rows = db
      .prepare(
        `SELECT conversation_id, title, status, not_fully_idle
         FROM conversation_summaries
         WHERE parent_conversation_id = ''
         ORDER BY last_modified_time DESC
         LIMIT 400`
      )
      .all();
    for (const r of rows) {
      const id = typeof r?.conversation_id === 'string' ? r.conversation_id.trim() : '';
      if (!id) continue;
      const title = typeof r?.title === 'string' ? r.title.trim() : '';
      const status = typeof r?.status === 'string' ? r.status.trim() : '';
      const isHostRunning = status === 'CASCADE_RUN_STATUS_RUNNING' || Number(r?.not_fully_idle) === 1;
      map.set(id, { title, status, isHostRunning });
    }
  } catch {
    return new Map();
  } finally {
    if (db) {
      try {
        db.close();
      } catch {}
    }
  }
  return map;
}

function normalizeRewoundSteps(rawSteps = []) {
  let active = [];
  let maxStep = -Infinity;

  for (const s of rawSteps) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    const hasNum = typeof s.step_index === 'number' && Number.isFinite(s.step_index);
    if (
      s.type === 'USER_INPUT' &&
      hasNum &&
      (s.step_index <= maxStep || active.some((a) => a.step_index === s.step_index))
    ) {
      active = active.filter((a) => !(typeof a.step_index === 'number' && a.step_index >= s.step_index));
      maxStep = -Infinity;
      for (const a of active) {
        if (typeof a.step_index === 'number' && Number.isFinite(a.step_index) && a.step_index > maxStep) {
          maxStep = a.step_index;
        }
      }
    }
    active.push(s);
    if (hasNum && s.step_index > maxStep) {
      maxStep = s.step_index;
    }
  }

  for (let i = 0; i < active.length; i++) {
    if (active[i].type !== 'PLANNER_RESPONSE') continue;
    const gStart = i + 1;
    let gEnd = gStart;
    while (gEnd < active.length && active[gEnd].type === 'GENERIC') {
      gEnd++;
    }
    if (gEnd - gStart > 1) {
      const slice = active.slice(gStart, gEnd);
      const allNumeric = slice.every((g) => typeof g.step_index === 'number' && Number.isFinite(g.step_index));
      if (allNumeric) {
        let nonAscending = false;
        const seen = new Set();
        for (let k = 0; k < slice.length; k++) {
          const idxVal = slice[k].step_index;
          seen.add(idxVal);
          if (k > 0 && idxVal <= slice[k - 1].step_index) {
            nonAscending = true;
          }
        }
        if (nonAscending && seen.size === slice.length) {
          slice.sort((a, b) => a.step_index - b.step_index);
          for (let k = 0; k < slice.length; k++) {
            active[gStart + k] = slice[k];
          }
        }
      }
    }
    i = gEnd - 1;
  }

  return active;
}

function parseGenericTiming(content = '') {
  const createdMatch = content.match(/^Created At:\s*(\S+)/m);
  const completedMatch = content.match(/^Completed At:\s*(\S+)/m);
  const createdMs = createdMatch ? Date.parse(createdMatch[1]) : NaN;
  const completedMs = completedMatch ? Date.parse(completedMatch[1]) : NaN;
  let durationSec = null;
  if (Number.isFinite(createdMs) && Number.isFinite(completedMs) && completedMs >= createdMs) {
    durationSec = Math.round(((completedMs - createdMs) / 1000) * 10) / 10;
  }
  const body = content
    .replace(/^Created At:[^\r\n]*\r?\n?/m, '')
    .replace(/^Completed At:[^\r\n]*\r?\n?/m, '')
    .trim();
  return { createdMs, completedMs, durationSec, body };
}

function parseJsonArgObject(raw) {
  let curr = raw;
  for (let i = 0; i < 2; i++) {
    if (typeof curr !== 'string') break;
    const trimmed = curr.trim();
    if (!trimmed) return {};
    try {
      curr = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  return curr && typeof curr === 'object' && !Array.isArray(curr) ? curr : {};
}

function tryParseEmbeddedJson(text = '') {
  const s = String(text || '').trim();
  if (!s) return null;
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  const candidate = s.slice(firstBrace, lastBrace + 1);
  if (candidate.length > 100000) return null;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseDurationTextSec(str = '') {
  const s = String(str || '').trim();
  if (!s) return null;
  const msMatch = s.match(/^(\d+(?:\.\d+)?)\s*ms$/i);
  if (msMatch) return Math.round((Number(msMatch[1]) / 1000) * 10) / 10;
  const hmsMatch = s.match(/(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(\d+(?:\.\d+)?)\s*s/i);
  if (!hmsMatch) return null;
  const h = Number(hmsMatch[1] || 0);
  const m = Number(hmsMatch[2] || 0);
  const sec = Number(hmsMatch[3] || 0);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(sec)) return null;
  return Math.round((h * 3600 + m * 60 + sec) * 10) / 10;
}

function createFullStepLoader(logDir) {
  const fullPath = path.join(logDir, 'transcript_full.jsonl');
  let fullStepsByIndex = null;
  return (stepIndex) => {
    if (!fullStepsByIndex && fs.existsSync(fullPath)) {
      fullStepsByIndex = new Map();
      for (const s of normalizeRewoundSteps(safeReadJsonl(fullPath))) {
        if (typeof s.step_index === 'number') fullStepsByIndex.set(s.step_index, s);
      }
    }
    return fullStepsByIndex?.get(stepIndex) || null;
  };
}

function statSig(filePath) {
  try {
    const st = fs.statSync(filePath);
    return `1:${st.size}:${Math.trunc(st.mtimeMs)}`;
  } catch {
    return '0';
  }
}

function cryptoHash(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export {
  CARD_TOOL_NAMES,
  DEFAULT_API_DATA_DIR,
  DEFAULT_BRAIN_DIR,
  DEFAULT_LINEAGE_PATH,
  DEFAULT_SUMMARIES_DB_PATH,
  LEDGER_FILES,
  MAX_SUBAGENT_NESTED_BYTES,
  SUBAGENT_SENDER_RE,
  SYS_MESSAGE_RE,
  buildLineageChain,
  createFullStepLoader,
  cryptoHash,
  isValidConvId,
  loadConversationSummaries,
  loadLedgers,
  loadLineage,
  normalizeRewoundSteps,
  parseDurationTextSec,
  parseGenericTiming,
  parseJsonArgObject,
  readActiveConversationHint,
  readPluginSettings,
  resolveDefaultApiDataDir,
  resolveDefaultScratchParent,
  resolvePluginDataDir,
  resolvePluginSettingsPath,
  safeReadJsonl,
  statSig,
  tryParseEmbeddedJson
};
