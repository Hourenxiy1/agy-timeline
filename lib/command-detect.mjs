import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELF_PARSER_PATH = path.win32.normalize(path.join(PACKAGE_ROOT, 'parser.mjs')).toLowerCase();
const SELF_LIB_COMMAND_DETECT_PATH = path.win32.normalize(path.join(PACKAGE_ROOT, 'lib', 'command-detect.mjs')).toLowerCase();
const SELF_PARSER_SUBDIR_PREFIX = path.win32.normalize(path.join(PACKAGE_ROOT, 'parser') + path.sep).toLowerCase();

function isSelfParserPath(scriptPath) {
  if (!scriptPath) return false;
  const resolved = path.resolve(String(scriptPath));
  // 先执行逐级软链拒绝检查，再做自文件识别（严禁先 realpath 抹掉软链证据）
  if (hasSymlinkInChain(resolved)) return false;
  const norm = path.win32.normalize(resolved).toLowerCase();
  if (norm === SELF_PARSER_PATH || norm === SELF_LIB_COMMAND_DETECT_PATH) return true;
  if (norm.startsWith(SELF_PARSER_SUBDIR_PREFIX) && norm.endsWith('.mjs')) return true;
  return false;
}

const DIRECT_API_CLIENTS = [
  { script: 'claude_relay_client.py', family: 'claude_relay', laneLabel: 'Claude 中转 API', defaultModel: 'Claude-Opus-5.5', cliLabel: 'Claude Relay CLI' },
  { script: 'gpt_relay_client.py', family: 'gpt_relay', laneLabel: 'GPT 直连 API', defaultModel: 'GPT-6.3-Astra', cliLabel: 'GPT Relay CLI' },
  { script: 'deepseek_client.py', family: 'deepseek', laneLabel: 'DeepSeek 直连 API', defaultModel: 'DeepSeek-Flash', cliLabel: 'DeepSeek CLI' },
  { script: 'glm_client.py', family: 'glm', laneLabel: 'GLM 直连 API', defaultModel: 'GLM-5.4', cliLabel: 'GLM CLI' },
  { script: 'minimax_client.py', family: 'minimax', laneLabel: 'MiniMax 直连 API', defaultModel: 'MiniMax-M4', cliLabel: 'MiniMax CLI' },
  { script: 'bailian_client.py', family: 'bailian', laneLabel: '阿里云百炼 API', defaultModel: 'Qwen4-Max', cliLabel: '百炼 Qwen CLI' },
  { script: 'legal_db_client.py', family: 'legal_db', laneLabel: '法律数据库', defaultModel: '元典 / 得理法律库', cliLabel: '法律库 CLI' }
];

const LEGAL_MCP_LAUNCHER_CLIENTS = [
  { script: 'yuandian_mcp_launcher.py', family: 'legal_db', legalProvider: 'yuandian', laneLabel: '元典法律库', defaultModel: '元典法律库', cliLabel: '元典 MCP 桥' },
  { script: 'deli_mcp_launcher.py', family: 'legal_db', legalProvider: 'deli', laneLabel: '得理法律库', defaultModel: '得理法律库', cliLabel: '得理 MCP 桥' }
];

const DIRECT_API_SCRIPT_NAMES = DIRECT_API_CLIENTS.map((c) => c.script);

const DOMAIN_EXTERNAL_API_SCRIPTS = ['chem_public_review.py', 'legal_astra_consult.py'];

const DIRECT_API_META_SUBCMDS = new Set([
  'balance', 'account', 'models', 'status', 'config', 'check', 'topup', 'reconcile',
  'points-topup', 'points-reconcile'
]);

const LOCAL_LLM_CLI_SCRIPTS = ['local_llm_client.py', 'local_model_client.py', 'ollama_client.py'];

const LOCAL_LLM_META_SUBCMDS = new Set([
  'status', 'models', 'check', 'health', 'list', 'ls', 'ps', 'show', 'pull', 'rm', 'help'
]);

const NON_LOCAL_KNOWN_SCRIPTS = new Set([
  'relay_coder.py',
  'astra_peer_review.py',
  'gemini_offload.py',
  ...DIRECT_API_SCRIPT_NAMES,
  ...LEGAL_MCP_LAUNCHER_CLIENTS.map((c) => c.script),
  ...DOMAIN_EXTERNAL_API_SCRIPTS,
  ...LOCAL_LLM_CLI_SCRIPTS,
  'run_paper_qa.py',
  'gate3_blind_review.py',
  'gate2_render_pages.py',
  'handoff.py',
  'conv_handoff.py',
  'spawn_conv.py'
]);

const SCRIPT_HEAD_CACHE = new Map();

const MAX_SCRIPT_HEAD_CACHE = 256;

const MAX_SCRIPT_SCAN_BYTES = 65536;

function unwrapArg(val) {
  if (val === undefined || val === null) return '';
  if (typeof val !== 'string') return String(val);
  const s = val.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // Keep original string when not valid JSON string literal
    }
  }
  if (s.startsWith('"') && (s.includes('\\n') || s.includes('\\"'))) {
    return s
      .slice(1, s.endsWith('"') ? -1 : undefined)
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  return val;
}

function extractFlag(cmd, flagName) {
  const re = new RegExp(`--${flagName}(?:=|\\s+)(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)'|(\\S+))`);
  const m = cmd.match(re);
  if (!m) return '';
  const raw = m[1] ?? m[2] ?? m[3] ?? '';
  return m[1] !== undefined ? raw.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : raw;
}

function isHelpOrDryRunInvocation(segment, { includePowerShellDryRun = true } = {}) {
  const stripped = String(segment || '')
    .replace(/"(?:[^"\\]|\\.)*"/g, ' ')
    .replace(/'[^']*'/g, ' ');
  return includePowerShellDryRun
    ? /(?:^|\s)(?:--help|-h|--version|--dry-run|--dry_run|-DryRun|-WhatIf)(?=\s|$)/i.test(stripped)
    : /(?:^|\s)(?:--help|-h|--version|--dry-run)(?=\s|$)/i.test(stripped);
}

function splitCommandSegmentsOutsideQuotes(cmd) {
  const segments = [];
  let current = '';
  let quote = '';
  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && quote === '"' && i + 1 < cmd.length) {
        current += cmd[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '&' && cmd[i + 1] === '&') {
      segments.push(current);
      current = '';
      i += 1;
      continue;
    }
    if (ch === ';' || ch === '|' || ch === '\r' || ch === '\n') {
      segments.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current) segments.push(current);
  return segments;
}

function stripPowerShellHereStrings(cmd) {
  return String(cmd || '')
    .replace(/@'\r?\n(?:[\s\S]*?\r?\n)?'@/g, "''")
    .replace(/@"\r?\n(?:[\s\S]*?\r?\n)?"@/g, '""');
}

function extractAssignedLiteral(rawRhs) {
  const rhs = String(rawRhs || '').trim();
  if (!rhs || /^(?:@['"]|\()/.test(rhs)) return null;
  if (rhs.startsWith('"') && rhs.endsWith('"') && rhs.length >= 2 && !rhs.slice(1, -1).includes('"')) {
    return { value: rhs.slice(1, -1), singleQuoted: false };
  }
  if (rhs.startsWith("'") && rhs.endsWith("'") && rhs.length >= 2 && !rhs.slice(1, -1).includes("'")) {
    return { value: rhs.slice(1, -1), singleQuoted: true };
  }
  if (/^[^\s;|&()$`]+$/.test(rhs)) {
    return { value: rhs, singleQuoted: false };
  }
  return null;
}

function expandPowerShellVars(segment, varMap, allowSingleQuote = false) {
  if (!varMap || varMap.size === 0 || !segment.includes('$')) return segment;
  let out = '';
  let quote = '';
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote === "'") {
      out += ch;
      if (ch === "'") quote = '';
      continue;
    }
    if (quote === '"') {
      if (ch === '`' && i + 1 < segment.length) {
        out += ch + segment[i + 1];
        i += 1;
        continue;
      }
      if (ch === '"') {
        quote = '';
        out += ch;
        continue;
      }
    } else {
      if (ch === "'" && !allowSingleQuote) {
        quote = "'";
        out += ch;
        continue;
      }
      if (ch === '"') {
        quote = '"';
        out += ch;
        continue;
      }
    }
    if (ch === '$') {
      const m = /^\$([a-zA-Z_][a-zA-Z0-9_]*)(?![a-zA-Z0-9_:])/.exec(segment.slice(i));
      if (m) {
        const val = varMap.get(`$${m[1].toLowerCase()}`);
        if (val !== undefined) {
          const needQuote = quote === '' && /\s/.test(val);
          out += needQuote ? `"${val}"` : val;
          i += m[0].length - 1;
          continue;
        }
      }
    }
    out += ch;
  }
  return out;
}

function findScriptInvocationSegments(rawCmd, scriptNames) {
  const cmd = unwrapArg(rawCmd);
  if (!cmd) return [];
  const cleaned = stripPowerShellHereStrings(cmd);
  const cleanedLow = cleaned.toLowerCase();
  const names = Array.isArray(scriptNames) ? scriptNames : [scriptNames];
  if (!names.some((n) => cleanedLow.includes(String(n).toLowerCase()))) return [];
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pythonScriptRe = new RegExp(`(?:python(?:\\d+(?:\\.\\d+)*)?(?:\\.exe)?|py)\\b[^;\\r\\n|]*?\\b(?:${escaped})\\b`, 'i');
  const directScriptRe = new RegExp(`^\\s*(?:\\$[a-zA-Z_][a-zA-Z0-9_]*\\s*=\\s*)?(?:&\\s*)?(?:"[^"\\r\\n]*(?:${escaped})"|'[^'\\r\\n]*(?:${escaped})'|[^"'\\s|;]*(?:${escaped}))(?:\\s|$)`, 'i');
  const inspectCmdRe = /^\s*(?:node\b|Select-String\b|Get-Content\b|rg\b|grep\b|findstr\b|echo\b|Write-Host\b|Write-Output\b|cat\b|type\b)/i;

  const matched = [];
  const varMap = new Map();
  for (const seg of splitCommandSegmentsOutsideQuotes(cleaned)) {
    const s = seg.trim();
    if (!s) continue;
    const assignMatch = /^\s*(\$[a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/.exec(s);
    if (assignMatch) {
      const varKey = assignMatch[1].toLowerCase();
      const lit = extractAssignedLiteral(assignMatch[2]);
      if (lit !== null) {
        const val = lit.singleQuoted ? lit.value : expandPowerShellVars(lit.value, varMap);
        varMap.set(varKey, val);
        continue;
      }
      varMap.delete(varKey);
    }
    const expanded = expandPowerShellVars(s, varMap);
    if (inspectCmdRe.test(expanded) || isHelpOrDryRunInvocation(expanded)) continue;
    if (pythonScriptRe.test(expanded) || directScriptRe.test(expanded)) {
      matched.push(expanded);
    }
  }
  return matched;
}

function isActualScriptInvocation(rawCmd, scriptNames) {
  return findScriptInvocationSegments(rawCmd, scriptNames).length > 0;
}

function extractSubcmdFromSegments(segments, scriptName, fallback = 'ask') {
  if (!Array.isArray(segments) || segments.length === 0) return fallback;
  const escaped = scriptName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:${escaped})["']?\\s+["']?([a-zA-Z][a-zA-Z0-9_-]*)["']?`, 'i');
  for (const seg of segments) {
    const m = re.exec(seg);
    if (m && m[1]) return m[1];
  }
  return fallback;
}

function extractSafeLiteralFlag(cmd, flagName) {
  const val = extractFlag(cmd, flagName);
  if (!val) return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.startsWith('$')) return '';
  if (flagName === 'output' && /\$[a-zA-Z_{(]/.test(trimmed)) return '';
  return trimmed;
}

function formatModelDisplayName(rawModel = '') {
  const s = String(rawModel || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  const known = {
    'claude-opus-5-5': 'Claude-Opus-5.5',
    'claude-opus-5.5': 'Claude-Opus-5.5',
    'claude-sonnet-5-5': 'Claude-Sonnet-5.5',
    'claude-sonnet-5.5': 'Claude-Sonnet-5.5',
    'gpt-6.3-astra': 'GPT-6.3-Astra',
    'gpt-6.2-astra': 'GPT-6.2-Astra',
    'gpt-6.2-sol': 'GPT-6.2-Sol',
    'deepseek-flash': 'DeepSeek-Flash',
    'deepseek-v4.1-flash': 'DeepSeek-V4.1-Flash',
    'glm-5.4': 'GLM-5.4',
    'glm-5.3-flashx-legal': 'GLM-5.3-FlashX-Legal',
    'minimax-m4': 'MiniMax-M4',
    'qwen4-max': 'Qwen4-Max',
    'qwen3.8-max': 'Qwen3.8-Max',
    'qwen3.7-plus': 'Qwen3.7-Plus',
    'qwen-max': 'Qwen-Max',
    'qwen-plus': 'Qwen-Plus',
    'qwen-turbo': 'Qwen-Turbo',
    'farui-plus': 'Farui-Plus'
  };
  if (known[low]) return known[low];
  if (low.startsWith('claude-')) {
    const rest = s
      .slice(7)
      .replace(/(\d+)-(\d+)(?=$|[^0-9])/g, '$1.$2')
      .split('-')
      .filter(Boolean)
      .map((part) => (/^[a-z]/i.test(part) ? part.charAt(0).toUpperCase() + part.slice(1) : part))
      .join('-');
    return rest ? `Claude-${rest}` : 'Claude';
  }
  if (low.startsWith('gpt-')) return `GPT-${s.slice(4)}`;
  if (low.startsWith('glm-')) return `GLM-${s.slice(4)}`;
  if (low.startsWith('deepseek-')) return `DeepSeek-${s.slice(9)}`;
  if (low.startsWith('minimax-')) return `MiniMax-${s.slice(8)}`;
  if (low.startsWith('qwen')) return `Qwen${s.slice(4)}`;
  if (low.startsWith('farui-')) return `Farui-${s.slice(6)}`;
  return s;
}

function formatSwarmModelDisplayName(rawModel = '', displayName = '') {
  const explicit = String(displayName || '').trim();
  if (explicit) return explicit;
  const s = String(rawModel || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  const effMatch = low.match(/-(xhigh|high|medium|low)$/);
  const effortLabel = effMatch
    ? ` (${effMatch[1] === 'xhigh' ? 'XHigh' : effMatch[1].charAt(0).toUpperCase() + effMatch[1].slice(1)})`
    : '';
  const baseLow = effMatch ? low.slice(0, -effMatch[0].length) : low;
  if (baseLow.startsWith('claude-')) {
    const rest = baseLow
      .slice(7)
      .replace(/(\d+)-(\d+)(?=$|[^0-9])/g, '$1.$2')
      .split('-')
      .filter(Boolean)
      .map((p) => (/^[a-z]/i.test(p) ? p.charAt(0).toUpperCase() + p.slice(1) : p))
      .join(' ');
    return `Claude ${rest || 'Model'}${effortLabel}`.trim();
  }
  if (baseLow.startsWith('gemini-')) {
    if (baseLow.includes('carbon')) return `Gemini Carbon${effortLabel}`;
    if (baseLow.includes('neon')) return `Gemini Neon${effortLabel}`;
    if (baseLow.includes('hydrogen')) return `Gemini Hydrogen${effortLabel}`;
    if (baseLow.includes('flash')) return `Gemini 3.8 Flash${effortLabel}`;
    return `Gemini ${s.slice(7)}${effortLabel}`.trim();
  }
  return formatModelDisplayName(s);
}

function normalizeLocalModelName(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  const compact = s.replace(/\s+/g, '-');
  const low = compact.toLowerCase();
  if (/^qwen4[-_]?35b[-_]?a3b$/i.test(low)) return 'Qwen4-35B-A3B';
  if (/^qwen4[-_]?35b$/i.test(low)) return 'Qwen4-35B';
  if (/^qwen3\.5[-_]?35b[-_]?a3b$/i.test(low)) return 'Qwen3.5-35B-A3B';
  if (/^qwen3\.5[-_]?35b$/i.test(low)) return 'Qwen3.5-35B';
  if (/^gemma[-_]?4[-_]?26b[-_]?a4b$/i.test(low)) return 'Gemma4-26B-A4B';
  if (/^gemma[-_]?4[-_]?26b$/i.test(low)) return 'Gemma4-26B';
  if (/^glm[-_]?4\.7[-_]?flash$/i.test(low)) return 'GLM-4.7-Flash';
  if (/^bge[-_]?m3$/i.test(low)) return 'bge-m3';
  const ollamaQwen = s.match(/^qwen(\d+(?:\.\d+)?):(\d+(?:\.\d+)?[bB])$/i);
  if (ollamaQwen) return `Qwen${ollamaQwen[1]}:${ollamaQwen[2].toUpperCase()}`;
  const ollamaGemma = s.match(/^gemma(\d+(?:\.\d+)?):(\d+(?:\.\d+)?[bB])$/i);
  if (ollamaGemma) return `Gemma${ollamaGemma[1]}:${ollamaGemma[2].toUpperCase()}`;
  return s;
}

function extractLocalModelNames(text = '') {
  const src = String(text || '');
  if (!src) return [];
  const rawList = [];
  const pushCandidate = (val) => {
    const norm = normalizeLocalModelName(val);
    if (!norm || norm.length < 2) return;
    if (/^(?:model|m_name|model_name|alias|auto|default|none|local|test)$/i.test(norm)) return;
    rawList.push(norm);
  };

  for (const m of src.matchAll(/--alias(?:\s*=|\s+)["']([^"'\r\n]{2,64})["']/gi)) {
    pushCandidate(m[1]);
  }
  for (const m of src.matchAll(/["']--alias["']\s*,\s*["']([^"'\r\n]{2,64})["']/gi)) {
    pushCandidate(m[1]);
  }
  for (const m of src.matchAll(/\bollama\s+run\s+["']?([A-Za-z0-9][A-Za-z0-9._:/-]{1,60})["']?/gi)) {
    pushCandidate(m[1]);
  }
  for (const m of src.matchAll(/["']model["']\s*:\s*["']([A-Za-z0-9][A-Za-z0-9._:/-]{1,60})["']/g)) {
    pushCandidate(m[1]);
  }
  for (const m of src.matchAll(/\b(Qwen4[-\s]?35B(?:-[A-Za-z0-9]+)?|Qwen3\.5[-\s]?35B(?:-[A-Za-z0-9]+)?|Qwen\d+(?:\.\d+)?[:\-]\d+(?:\.\d+)?[bB]|Gemma\s?4[-\s]?26B(?:-[A-Za-z0-9]+)?|GLM[-\s]?4\.7[-\s]?Flash|bge-m3)\b/gi)) {
    pushCandidate(m[1]);
  }

  if (rawList.length === 0) {
    for (const m of src.matchAll(/([A-Za-z0-9][A-Za-z0-9._-]{2,80})\.gguf(?![._-]file)\b/gi)) {
      const base = m[1];
      if (/^(?:mmproj|engram)/i.test(base)) continue;
      const cleaned = base
        .replace(/-\d{5}-of-\d{5}$/i, '')
        .replace(/-(?:UD-)?(?:IQ\d+_[A-Z0-9]+|Q\d+_[A-Z0-9_]+|F16|BF16)$/i, '')
        .replace(/-it$/i, '');
      pushCandidate(cleaned);
    }
  }

  const deduped = [];
  for (const name of rawList) {
    const low = name.toLowerCase();
    if (deduped.some((existing) => existing.toLowerCase() === low)) continue;
    const subsumedIdx = deduped.findIndex((existing) => low.startsWith(existing.toLowerCase() + '-'));
    if (subsumedIdx !== -1) {
      deduped[subsumedIdx] = name;
      continue;
    }
    if (deduped.some((existing) => existing.toLowerCase().startsWith(low + '-'))) {
      continue;
    }
    deduped.push(name);
  }
  return deduped;
}

function formatLocalModelsLabel(models = []) {
  if (!Array.isArray(models) || models.length === 0) return '本地模型';
  if (models.length === 1) return models[0];
  if (models.length <= 3) {
    const joined = models.join(' · ');
    if (joined.length <= 38) return joined;
    const compact = models.map((m) =>
      m
        .replace(/-A3B$/i, '')
        .replace(/-A4B$/i, '')
        .replace(/-Flash$/i, '')
    );
    return compact.join(' · ');
  }
  return `${models.slice(0, 2).join(' · ')} 等 ${models.length} 模型`;
}

function hasSymlinkInChain(targetPath) {
  let curr = path.resolve(targetPath);
  for (let i = 0; i < 128; i++) {
    try {
      const st = fs.lstatSync(curr);
      if (st.isSymbolicLink()) return true;
    } catch (err) {
      if (err?.code === 'ENOENT') return false;
      return true;
    }
    const parent = path.dirname(curr);
    if (!parent || parent === curr) break;
    curr = parent;
  }
  return false;
}

function safeReadScriptHeadCached(filePath) {
  if (!filePath || typeof filePath !== 'string') return null;
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  if (!['.py', '.ps1', '.mjs', '.js', '.cjs', '.bat', '.cmd'].includes(ext)) return null;
  const lowPath = resolved.toLowerCase();
  if (
    lowPath.includes('\\node_modules\\') ||
    lowPath.includes('\\venvs\\') ||
    lowPath.includes('\\.venv\\') ||
    lowPath.startsWith('c:\\windows\\') ||
    lowPath.startsWith('c:\\program files')
  ) {
    return null;
  }

  let st;
  try {
    st = fs.lstatSync(resolved);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    return null;
  }
  if (!st.isFile() || st.isSymbolicLink() || hasSymlinkInChain(path.dirname(resolved))) {
    return null;
  }

  const cacheKey = path.win32.normalize(resolved).toLowerCase();
  const cached = SCRIPT_HEAD_CACHE.get(cacheKey);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.text;
  }

  let fd;
  try {
    const readLen = Math.min(st.size, MAX_SCRIPT_SCAN_BYTES);
    fd = fs.openSync(resolved, 'r');
    const buf = Buffer.allocUnsafe(readLen);
    const bytesRead = fs.readSync(fd, buf, 0, readLen, 0);
    const text = buf.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, '');
    if (SCRIPT_HEAD_CACHE.size >= MAX_SCRIPT_HEAD_CACHE) {
      const oldestKey = SCRIPT_HEAD_CACHE.keys().next().value;
      if (oldestKey !== undefined) SCRIPT_HEAD_CACHE.delete(oldestKey);
    }
    SCRIPT_HEAD_CACHE.set(cacheKey, { mtimeMs: st.mtimeMs, size: st.size, text });
    return text;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function tokenizeSegmentArgs(seg) {
  const tokens = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s|;]+)/g;
  let m;
  while ((m = re.exec(seg)) !== null) {
    if (m[1] !== undefined) {
      tokens.push(m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
    } else if (m[2] !== undefined) {
      tokens.push(m[2]);
    } else if (m[3] !== undefined) {
      tokens.push(m[3]);
    }
  }
  return tokens;
}

function extractExecutedScriptPaths(rawCmd, defaultCwd = '') {
  const cmd = unwrapArg(rawCmd);
  if (!cmd) return [];
  const cleaned = stripPowerShellHereStrings(cmd);
  const inspectCmdRe = /^\s*(?:Select-String|Get-Content|Get-ChildItem|Test-Path|Get-Process|Get-CimInstance|Get-WmiObject|rg|grep|findstr|echo|Write-Host|Write-Output|cat|type|dir|ls|pwd)\b/i;
  const scriptExtRe = /\.(?:py|ps1|mjs|js|cjs|bat|cmd)$/i;
  const interpreterBaseRe = /^(?:python(?:\d+(?:\.\d+)*)?|py|node|pwsh|powershell|cmd)(?:\.exe)?$/i;
  const dataFlagRe = /^--?(?:output|out|prompt-file|system-file|brief-file|diff-file|files|defect-file|handoff-file|config|log)$/i;

  const paths = [];
  const varMap = new Map();
  let currentCwd = defaultCwd ? String(defaultCwd).trim() : '';

  for (const rawSeg of splitCommandSegmentsOutsideQuotes(cleaned)) {
    const s = rawSeg.trim();
    if (!s) continue;
    const assignMatch = /^\s*(\$[a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/.exec(s);
    if (assignMatch) {
      const varKey = assignMatch[1].toLowerCase();
      const lit = extractAssignedLiteral(assignMatch[2]);
      if (lit !== null) {
        const val = lit.singleQuoted ? lit.value : expandPowerShellVars(lit.value, varMap);
        varMap.set(varKey, val);
        continue;
      }
      varMap.delete(varKey);
    }

    const expanded = expandPowerShellVars(s, varMap);
    if (inspectCmdRe.test(expanded) || isHelpOrDryRunInvocation(expanded)) continue;

    const cdMatch = /^(?:cd|Set-Location)\s+(?:-Path\s+)?(?:"([^"]+)"|'([^']+)'|([^\s;|&]+))/i.exec(expanded);
    if (cdMatch) {
      const targetDir = cdMatch[1] || cdMatch[2] || cdMatch[3] || '';
      if (targetDir) {
        currentCwd = path.isAbsolute(targetDir)
          ? targetDir
          : (currentCwd ? path.resolve(currentCwd, targetDir) : '');
      }
      continue;
    }

    const tokens = tokenizeSegmentArgs(expanded);
    if (tokens.length === 0) continue;

    let idx = 0;
    if (tokens[0] === '&') idx++;
    if (idx >= tokens.length) continue;

    const first = tokens[idx];
    const firstBase = path.win32.basename(first);
    let candidate = '';

    if (interpreterBaseRe.test(firstBase)) {
      const isNode = /^node(?:\.exe)?$/i.test(firstBase);
      const isPython = /^(?:python(?:\d+(?:\.\d+)*)?|py)(?:\.exe)?$/i.test(firstBase);
      let prevFlag = '';
      for (let k = idx + 1; k < tokens.length; k++) {
        const tok = tokens[k];
        if (tok === '-c' || tok === '-e' || tok === '--eval' || /^-c(?:ommand)?$/i.test(tok)) {
          break;
        }
        if (isNode && (/^--(?:check|test|print|version|help)$/.test(tok) || tok === '-p' || tok.startsWith('--test'))) {
          break;
        }
        if (isPython && prevFlag === '-m' && /^(?:py_compile|compileall|pytest|unittest|doctest|pip|venv)$/i.test(tok)) {
          break;
        }
        if (tok.startsWith('-')) {
          prevFlag = tok;
          continue;
        }
        if (dataFlagRe.test(prevFlag)) {
          prevFlag = '';
          continue;
        }
        if (scriptExtRe.test(tok)) {
          candidate = tok;
          break;
        }
        prevFlag = '';
      }
    } else if (scriptExtRe.test(firstBase)) {
      candidate = first;
    }

    if (!candidate) continue;
    const baseLower = path.win32.basename(candidate).toLowerCase();
    if (NON_LOCAL_KNOWN_SCRIPTS.has(baseLower)) continue;
    if (
      /(?:^|[._-])(?:test|spec)\.[cm]?[jt]sx?$/i.test(baseLower) ||
      /^(?:test|spec)[._-].*\.[cm]?[jt]sx?$/i.test(baseLower) ||
      /^(?:test(?:[._-].*)?|.*[._-]test)\.py$/i.test(baseLower)
    ) {
      continue;
    }
    const resolved = path.isAbsolute(candidate)
      ? candidate
      : (currentCwd ? path.resolve(currentCwd, candidate) : '');
    if (resolved && !paths.includes(resolved)) {
      paths.push(resolved);
    }
  }
  return paths;
}

function stripCodeStringLiterals(code = '') {
  return String(code || '')
    .replace(/"""[\s\S]*?"""/g, '""')
    .replace(/'''[\s\S]*?'''/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''");
}

function unwrapCommandInvocation(seg) {
  const tokens = tokenizeSegmentArgs(seg);
  if (tokens.length === 0) return null;
  let idx = 0;
  if (tokens[idx] === '&') idx++;
  if (idx >= tokens.length) return null;

  let exe = tokens[idx];
  let exeBase = path.win32.basename(exe).toLowerCase();
  let args = tokens.slice(idx + 1);

  if ((exeBase === 'cmd' || exeBase === 'cmd.exe') && /^\/[ck]$/i.test(args[0] || '')) {
    if (args.length < 2) return null;
    exe = args[1];
    exeBase = path.win32.basename(exe).toLowerCase();
    args = args.slice(2);
    if (args.length === 0 && /\s/.test(exe)) {
      const innerTokens = tokenizeSegmentArgs(exe);
      if (innerTokens.length === 0) return null;
      exe = innerTokens[0];
      exeBase = path.win32.basename(exe).toLowerCase();
      args = innerTokens.slice(1);
    }
  } else if (exeBase === 'start-process') {
    let filePath = '';
    let argList = [];
    for (let k = 0; k < args.length; k++) {
      const tok = args[k];
      const low = tok.toLowerCase();
      if (low === '-filepath' && k + 1 < args.length) {
        filePath = args[++k];
      } else if (low === '-argumentlist' && k + 1 < args.length) {
        argList = tokenizeSegmentArgs(args[++k]);
      } else if (!tok.startsWith('-') && !filePath) {
        filePath = tok;
      }
    }
    if (!filePath) return null;
    exe = filePath;
    exeBase = path.win32.basename(exe).toLowerCase();
    args = argList;
  }

  if (/^(?:echo|write-host|write-output|type|cat|select-string|get-content|get-childitem|get-process|rg|grep|findstr|dir|ls)$/i.test(exeBase)) {
    return null;
  }
  return { exe, exeBase, args, rawSeg: seg };
}

function analyzeScriptLocalLlm(scriptPath, allowSiblingDepth = 1) {
  if (!scriptPath || isSelfParserPath(scriptPath)) return null;
  const text = safeReadScriptHeadCached(scriptPath);
  if (!text) return null;

  const codeSkeleton = stripCodeStringLiterals(text);
  const hasHttpClient = /\b(?:urllib\.request\.(?:urlopen|Request)|requests\.(?:post|get|Session)|httpx\.|aiohttp|fetch|OpenAI|Invoke-RestMethod|Invoke-WebRequest|ollama\.(?:chat|generate))\b/i.test(codeSkeleton);
  const hasInferEndpoint = /\/v1\/(?:chat\/)?completions\b|\/api\/(?:chat|generate)\b/i.test(text);
  const hasDirectLocalInferUrl = /https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0)(?::(?:\d{2,5}|\{[^}\r\n]+\}))?\/(?:v1\/(?:chat\/)?completions|api\/(?:chat|generate))\b/i.test(text);
  const hasLocalHostBinding = /(?:^|[\s=:(,"'])https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0)\b|\b(?:HOST|LOCAL_HOST|SERVER_HOST|BASE_URL|API_BASE)\s*=\s*f?["'][^"'\r\n]*(?:127\.0\.0\.1|localhost|0\.0\.0\.0)\b/im.test(text);
  const hasOllamaSdkCall = /\bollama\.(?:chat|generate)\s*\(/i.test(codeSkeleton);
  const signalA = hasOllamaSdkCall || (hasHttpClient && (hasDirectLocalInferUrl || (hasInferEndpoint && hasLocalHostBinding)));

  const hasProcLaunch = /\b(?:subprocess\.(?:Popen|run|check_output|call)|spawn|execFile|Start-Process)\b/i.test(codeSkeleton);
  const hasCliRunner = /\b(?:llama-cli|llama-completion|llama-mtmd-cli)(?:\.exe)?\b|\bollama(?:\.exe)?["']?\s*,\s*["']run["']|\bollama\s+run\b/i.test(text);
  const signalB = hasProcLaunch && hasCliRunner;

  if (signalA || signalB) {
    const engine = /\bollama\b/i.test(text) && !/llama-server|llama-cli/i.test(text) ? 'Ollama' : 'llama.cpp';
    const models = extractLocalModelNames(text);
    return { matched: true, engine, models, siblingModels: [] };
  }

  if (allowSiblingDepth > 0 && path.extname(scriptPath).toLowerCase() === '.py') {
    const importRe = /^from\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+import\s+(?:\(([\s\S]*?)\)|([^\r\n]+))/gm;
    let m;
    while ((m = importRe.exec(text)) !== null) {
      const modName = m[1];
      const importedBody = (m[2] || m[3] || '');
      const importedSyms = importedBody
        .split(',')
        .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
        .filter((s) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s));
      const invokesImported = importedSyms.some(
        (sym) => /(?:chat|infer|complete|ask|run|audit|generate|llama|ollama)/i.test(sym) &&
          new RegExp(`\\b${sym}\\s*\\(`).test(text)
      );
      if (!invokesImported && !hasProcLaunch) continue;

      const siblingPath = path.join(path.dirname(scriptPath), `${modName}.py`);
      const sibRes = analyzeScriptLocalLlm(siblingPath, allowSiblingDepth - 1);
      if (sibRes && sibRes.matched) {
        return {
          matched: true,
          engine: sibRes.engine,
          models: extractLocalModelNames(text),
          siblingModels: sibRes.models || []
        };
      }
    }
  }

  return null;
}

const WRAPPED_EXTERNAL_API_TARGETS = [
  { script: 'gemini_offload.py', moduleName: 'gemini_offload', lane: 'offload', laneLabel: 'Gemini API 分流', family: 'gemini', defaultModel: 'Gemini API', isDirectApi: false },
  { script: 'relay_coder.py', moduleName: 'relay_coder', lane: 'relay', laneLabel: 'GPT 外包编程', family: 'gpt_relay', defaultModel: 'GPT-6.2-Sol', isDirectApi: false },
  { script: 'claude_relay_client.py', moduleName: 'claude_relay_client', lane: 'offload', laneLabel: 'Claude 中转 API', family: 'claude_relay', defaultModel: 'Claude-Opus-5.5', isDirectApi: true },
  { script: 'chem_public_review.py', moduleName: 'chem_public_review', lane: 'offload', laneLabel: '化学教研二审', family: 'claude_relay', defaultModel: 'Claude-Opus-5.5', isDirectApi: true },
  { script: 'legal_astra_consult.py', moduleName: 'legal_astra_consult', lane: 'offload', laneLabel: '法律脱敏外脑', family: 'gpt_relay', defaultModel: 'GPT-6.3-Astra', isDirectApi: true },
  { script: 'gpt_relay_client.py', moduleName: 'gpt_relay_client', lane: 'offload', laneLabel: 'GPT 直连 API', family: 'gpt_relay', defaultModel: 'GPT-6.3-Astra', isDirectApi: true },
  { script: 'deepseek_client.py', moduleName: 'deepseek_client', lane: 'offload', laneLabel: 'DeepSeek 直连 API', family: 'deepseek', defaultModel: 'DeepSeek-Flash', isDirectApi: true },
  { script: 'glm_client.py', moduleName: 'glm_client', lane: 'offload', laneLabel: 'GLM 直连 API', family: 'glm', defaultModel: 'GLM-5.4', isDirectApi: true },
  { script: 'minimax_client.py', moduleName: 'minimax_client', lane: 'offload', laneLabel: 'MiniMax 直连 API', family: 'minimax', defaultModel: 'MiniMax-M4', isDirectApi: true },
  { script: 'bailian_client.py', moduleName: 'bailian_client', lane: 'offload', laneLabel: '阿里云百炼 API', family: 'bailian', defaultModel: 'Qwen4-Max', isDirectApi: true },
  { script: 'legal_db_client.py', moduleName: 'legal_db_client', lane: 'offload', laneLabel: '法律数据库', family: 'legal_db', defaultModel: '元典 / 得理法律库', isDirectApi: true },
  { script: 'yuandian_mcp_launcher.py', moduleName: 'yuandian_mcp_launcher', lane: 'offload', laneLabel: '元典法律库', family: 'legal_db', legalProvider: 'yuandian', defaultModel: '元典法律库', isDirectApi: true },
  { script: 'deli_mcp_launcher.py', moduleName: 'deli_mcp_launcher', lane: 'offload', laneLabel: '得理法律库', family: 'legal_db', legalProvider: 'deli', defaultModel: '得理法律库', isDirectApi: true }
];

function inferLegalDbScopeFromCode(text = '') {
  const src = String(text || '');
  const hasYd = /yuandian_mcp_launcher|YuandianSession|YuandianMcpClient|yuandian_[a-z0-9_]+|\bcall_yd\s*\(|load_provider_api_key\s*\(\s*["']yuandian["']|provider\s*=\s*["']yuandian["']|--provider(?:=|\s+)["']?yuandian\b/i.test(src);
  const hasDl = /deli_mcp_launcher|DeliMcpBridge|deli_conversational|deli_[a-z0-9_-]+|\bcall_deli\s*\(|load_provider_api_key\s*\(\s*["']deli["']|provider\s*=\s*["']deli["']|--provider(?:=|\s+)["']?deli\b/i.test(src);
  if (hasYd && !hasDl) return ['yuandian'];
  if (hasDl && !hasYd) return ['deli'];
  if (hasYd && hasDl) return ['yuandian', 'deli'];
  return [];
}

function isLegalToolsListProbeOnly(text = '') {
  const src = String(text || '');
  const hasList = /["']tools\/list["']|\blist_tools\b/i.test(src);
  if (!hasList) return false;
  const hasRealCall = /["']tools\/call["']|\bcall_tool\s*\(|\bcall_legal_db_api\s*\(|\bcall_yd\s*\(|\bcall_deli\s*\(/i.test(src);
  return !hasRealCall;
}

function legalProvidersMeta(providers = []) {
  const list = [...new Set((providers || []).filter((p) => p === 'yuandian' || p === 'deli'))];
  if (list.length === 1 && list[0] === 'yuandian') {
    return { providers: ['yuandian'], label: '元典法律库', poolLabel: '元典积分池' };
  }
  if (list.length === 1 && list[0] === 'deli') {
    return { providers: ['deli'], label: '得理法律库', poolLabel: '得理积分池' };
  }
  return { providers: ['yuandian', 'deli'], label: '元典 / 得理法律库', poolLabel: '法律库积分池' };
}

function extractSysPathDirsFromPython(code = '', defaultCwd = '') {
  const dirs = [];
  const pushDir = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const resolved = path.isAbsolute(clean)
      ? clean
      : (defaultCwd ? path.resolve(defaultCwd, clean) : '');
    if (resolved && !dirs.includes(resolved)) dirs.push(resolved);
  };
  const re = /sys\.path\.(?:insert\s*\(\s*\d+\s*,|append\s*\()\s*r?["']([^"'\r\n]+)["']/gi;
  let m;
  while ((m = re.exec(String(code || ''))) !== null) {
    pushDir(m[1]);
  }
  return dirs;
}

function extractInlinePythonSources(rawCmd = '', defaultCwd = '') {
  const cmd = unwrapArg(rawCmd);
  if (!cmd) return [];
  const sources = [];
  const pythonExeRe = /(?:^|[\s;|&(])(?:&\s*)?(?:["'][^"']*(?:python(?:\d+(?:\.\d+)*)?|py)(?:\.exe)?["']|(?:python(?:\d+(?:\.\d+)*)?(?:\.exe)?|py)\b)/i;
  if (!pythonExeRe.test(cmd)) return [];

  const pushSource = (code) => {
    const clean = String(code || '').trim();
    if (!clean) return;
    const baseDirs = extractSysPathDirsFromPython(clean, defaultCwd);
    if (defaultCwd && !baseDirs.includes(defaultCwd)) baseDirs.push(defaultCwd);
    sources.push({ code: clean, baseDirs });
  };

  // 1. PowerShell Here-String piped into python: @'...'@ | & python.exe -
  const pipeRe = /(?:^|[;\r\n])\s*(?:@'([\s\S]*?)'@|@"([\s\S]*?)"@)\s*\|\s*(?:&\s*)?(?:["'][^"']*(?:python(?:\d+(?:\.\d+)*)?|py)(?:\.exe)?["']|(?:python(?:\d+(?:\.\d+)*)?(?:\.exe)?|py)\b)/gi;
  let pm;
  while ((pm = pipeRe.exec(cmd)) !== null) {
    pushSource(pm[1] !== undefined ? pm[1] : pm[2]);
  }

  // 2. python -c @"..."@ / -c @'...'@ / -c '...' / -c "..."
  const cHereRe = /(?:["'][^"']*(?:python(?:\d+(?:\.\d+)*)?|py)(?:\.exe)?["']|(?:python(?:\d+(?:\.\d+)*)?(?:\.exe)?|py)\b)(?:[^\r\n;|&]{0,80}?)\s+-c\s+(?:@'([\s\S]*?)'@|@"([\s\S]*?)"@)/gi;
  let chm;
  while ((chm = cHereRe.exec(cmd)) !== null) {
    pushSource(chm[1] !== undefined ? chm[1] : chm[2]);
  }

  if (sources.length === 0) {
    const cQuoteRe = /(?:["'][^"']*(?:python(?:\d+(?:\.\d+)*)?|py)(?:\.exe)?["']|(?:python(?:\d+(?:\.\d+)*)?(?:\.exe)?|py)\b)(?:[^\r\n;|&]{0,80}?)\s+-c\s+(?:'((?:[^']|'')*)'|"((?:[^"\\]|\\.)*)")/gi;
    let cqm;
    while ((cqm = cQuoteRe.exec(cmd)) !== null) {
      const body = cqm[1] !== undefined
        ? cqm[1].replace(/''/g, "'")
        : String(cqm[2] || '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      pushSource(body);
    }
  }

  return sources;
}

function extractScriptArgDefault(text, flagName) {
  if (!text || !flagName) return '';
  const escaped = flagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `add_argument\\s*\\((?:(?!add_argument)[\\s\\S]){0,240}?["']--${escaped}["'](?:(?!add_argument)[\\s\\S]){0,240}?\\bdefault\\s*=\\s*["']([^"'\\r\\n]+)["']`,
    'i'
  );
  const m = re.exec(text);
  return m ? m[1].trim() : '';
}

function analyzePythonSourceWrappedExternalApi(text, { baseDirs = [], allowSiblingDepth = 1, checkExt = true } = {}) {
  if (!text) return null;

  const codeNoComments = stripCodeStringLiterals(text)
    .replace(/#[^\r\n]*/g, '')
    .replace(/\/\/[^\r\n]*/g, '');
  const nonCommentText = text
    .replace(/^\s*#[^\r\n]*$/gm, '')
    .replace(/^\s*\/\/[^\r\n]*$/gm, '');

  const hasProcExec =
    /\b(?:subprocess\.(?:run|Popen|call|check_call|check_output)|os\.system|asyncio\.create_subprocess_exec|spawn|spawnSync|execFile|execFileSync|Start-Process)\b/i.test(codeNoComments) ||
    /(?:^|[;\r\n])\s*&\s+\$[a-zA-Z_]/m.test(codeNoComments);
  const hasHttpOrSdk = /\b(?:urllib\.request\.(?:urlopen|Request)|requests\.(?:post|get|Session)|httpx\.|aiohttp|fetch|OpenAI|genai\.Client|Invoke-RestMethod|Invoke-WebRequest)\b/i.test(codeNoComments);
  const hasExecSignal = hasProcExec || hasHttpOrSdk;

  const codeBodyNoImports = codeNoComments
    .replace(/^[ \t]*from\s+[a-zA-Z0-9_.]+\s+import\s+(?:\([\s\S]*?\)|[^\r\n]*)/gm, '')
    .replace(/^[ \t]*import\s+[^\r\n]*/gm, '');

  const matchedSpecs = [];
  const seenSpecKeys = new Set();
  const addSpec = (spec) => {
    if (!spec) return;
    const key = `${spec.family}:${spec.isDirectApi ? 'direct' : 'nondirect'}`;
    if (seenSpecKeys.has(key)) return;
    seenSpecKeys.add(key);
    matchedSpecs.push(spec);
  };

  for (const spec of WRAPPED_EXTERNAL_API_TARGETS) {
    const escapedScript = spec.script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const scriptHitRe = new RegExp(`(?:^|[^\\w.-])${escapedScript}(?=$|[^\\w.-])`, 'i');
    if (hasExecSignal && scriptHitRe.test(nonCommentText)) {
      addSpec(spec);
      continue;
    }

    let invokesManagedModule = false;
    const fromManagedRe = new RegExp(
      `^[ \\t]*from\\s+${spec.moduleName}\\s+import\\s+(?:\\(([\\s\\S]*?)\\)|([^\\r\\n]+))`,
      'gm'
    );
    let fm;
    while ((fm = fromManagedRe.exec(codeNoComments)) !== null) {
      const body = fm[1] || fm[2] || '';
      const syms = body
        .split(',')
        .map((s) => {
          const parts = s.trim().split(/\s+as\s+/);
          return (parts[1] || parts[0] || '').trim();
        })
        .filter((s) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s));
      if (syms.some((sym) => new RegExp(`\\b${sym}\\s*\\(`).test(codeBodyNoImports))) {
        invokesManagedModule = true;
        break;
      }
    }
    if (!invokesManagedModule) {
      const plainManagedRe = new RegExp(
        `^[ \\t]*import\\s+[^\\r\\n]*\\b${spec.moduleName}(?:\\s+as\\s+([a-zA-Z_][a-zA-Z0-9_]*))?\\b`,
        'gm'
      );
      let pm;
      while ((pm = plainManagedRe.exec(codeNoComments)) !== null) {
        const alias = (pm[1] || spec.moduleName).trim();
        if (new RegExp(`\\b${alias}\\s*\\.\\s*[a-zA-Z_][a-zA-Z0-9_]*\\s*\\(`).test(codeBodyNoImports)) {
          invokesManagedModule = true;
          break;
        }
      }
    }
    if (invokesManagedModule) {
      addSpec(spec);
    }
  }

  let sibDefaultModel = '';
  let sibDefaultTier = '';
  const sibLegalProviders = new Set();
  if (allowSiblingDepth > 0 && checkExt && baseDirs.length > 0) {
    const trySibling = (modSpec, invokes) => {
      const parts = String(modSpec || '').split('.').filter(Boolean);
      if (parts.length === 0 || parts.length > 2) return null;
      const siblingFile = `${parts[parts.length - 1]}.py`;
      const siblingFileEsc = siblingFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const runsSiblingViaProc =
        hasProcExec &&
        new RegExp(`(?:^|[^\\w.-])${siblingFileEsc}(?=$|[^\\w.-])`, 'i').test(nonCommentText);
      if (!invokes && !runsSiblingViaProc) return null;
      for (const dir of baseDirs) {
        const siblingPath = path.join(dir, ...parts) + '.py';
        const sibRes = analyzeScriptWrappedExternalApi(siblingPath, allowSiblingDepth - 1);
        if (sibRes && sibRes.matched) {
          return sibRes;
        }
      }
      return null;
    };

    const collectSibling = (sibRes) => {
      if (!sibRes || !sibRes.matched) return;
      const list = Array.isArray(sibRes.specs) && sibRes.specs.length > 0 ? sibRes.specs : [sibRes.spec];
      for (const s of list) addSpec(s);
      if (!sibDefaultModel && sibRes.defaultModel) sibDefaultModel = sibRes.defaultModel;
      if (!sibDefaultTier && sibRes.defaultTier) sibDefaultTier = sibRes.defaultTier;
      for (const lp of (sibRes.legalProviders || [])) sibLegalProviders.add(lp);
    };

    const fromImportRe = /^[ \t]*from\s+([a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)?)\s+import\s+(?:\(([\s\S]*?)\)|([^\r\n]+))/gm;
    let m;
    while ((m = fromImportRe.exec(codeNoComments)) !== null) {
      const modName = m[1];
      const importedBody = m[2] || m[3] || '';
      const importedSyms = importedBody
        .split(',')
        .map((s) => {
          const parts = s.trim().split(/\s+as\s+/);
          return (parts[1] || parts[0] || '').trim();
        })
        .filter((s) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s));
      const invokesImported = importedSyms.some((sym) =>
        new RegExp(`\\b${sym}\\s*\\(`).test(codeBodyNoImports)
      );
      collectSibling(trySibling(modName, invokesImported));
    }

    const plainImportRe = /^[ \t]*import\s+([a-zA-Z_][a-zA-Z0-9_]*(?:\s+as\s+[a-zA-Z_][a-zA-Z0-9_]*)?(?:\s*,\s*[a-zA-Z_][a-zA-Z0-9_]*(?:\s+as\s+[a-zA-Z_][a-zA-Z0-9_]*)?)*)/gm;
    while ((m = plainImportRe.exec(codeNoComments)) !== null) {
      for (const item of m[1].split(',')) {
        const parts = item.trim().split(/\s+as\s+/);
        const modName = (parts[0] || '').trim();
        const alias = (parts[1] || modName).trim();
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(modName)) continue;
        const invokesMod = new RegExp(`\\b${alias}\\s*\\.\\s*[a-zA-Z_][a-zA-Z0-9_]*\\s*\\(`).test(codeBodyNoImports);
        collectSibling(trySibling(modName, invokesMod));
      }
    }
  }

  if (matchedSpecs.length > 0) {
    const hasLegalSpec = matchedSpecs.some((s) => s.family === 'legal_db');
    const entryLegalScope = hasLegalSpec ? inferLegalDbScopeFromCode(nonCommentText) : [];
    const legalProviders = hasLegalSpec
      ? (entryLegalScope.length > 0
          ? entryLegalScope
          : (sibLegalProviders.size > 0
              ? [...sibLegalProviders]
              : matchedSpecs.map((s) => s.legalProvider).filter(Boolean)))
      : [];
    const isMetaProbe = matchedSpecs.every((s) => s.family === 'legal_db') && isLegalToolsListProbeOnly(nonCommentText);
    const finalSpecs = matchedSpecs.map((s) => {
      if (s.family !== 'legal_db') return s;
      const meta = legalProvidersMeta(legalProviders);
      return {
        ...s,
        laneLabel: meta.label,
        defaultModel: meta.label,
        legalProviders: meta.providers,
        legalPoolLabel: meta.poolLabel
      };
    });
    return {
      matched: true,
      spec: finalSpecs[0],
      specs: finalSpecs,
      defaultModel: extractScriptArgDefault(text, 'model') || sibDefaultModel,
      defaultTier: extractScriptArgDefault(text, 'tier') || sibDefaultTier,
      legalProviders: hasLegalSpec ? legalProvidersMeta(legalProviders).providers : [],
      isMetaProbe
    };
  }

  return null;
}

function analyzeScriptWrappedExternalApi(scriptPath, allowSiblingDepth = 1) {
  if (!scriptPath || isSelfParserPath(scriptPath)) return null;
  const text = safeReadScriptHeadCached(scriptPath);
  if (!text) return null;
  const isPy = path.extname(scriptPath).toLowerCase() === '.py';
  return analyzePythonSourceWrappedExternalApi(text, {
    baseDirs: [path.dirname(scriptPath)],
    allowSiblingDepth,
    checkExt: isPy
  });
}

function detectWrappedExternalApiInvocation(rawCmd, { cwd = '' } = {}) {
  const candidates = extractExecutedScriptPaths(rawCmd, cwd);
  const allSpecs = [];
  const seenSpecKeys = new Set();
  const legalProviderSet = new Set();
  let firstMatch = null;
  let allMetaProbe = true;
  for (const scriptPath of candidates) {
    const res = analyzeScriptWrappedExternalApi(scriptPath, 1);
    if (res && res.matched) {
      if (!res.isMetaProbe) allMetaProbe = false;
      if (!firstMatch) {
        firstMatch = {
          ...res,
          scriptPath,
          scriptName: path.basename(scriptPath)
        };
      }
      const list = Array.isArray(res.specs) && res.specs.length > 0 ? res.specs : [res.spec];
      if (list.some((s) => s?.family === 'legal_db')) {
        for (const lp of (res.legalProviders || [])) legalProviderSet.add(lp);
      }
      for (const s of list) {
        if (!s) continue;
        const key = `${s.family}:${s.isDirectApi ? 'direct' : 'nondirect'}`;
        if (!seenSpecKeys.has(key)) {
          seenSpecKeys.add(key);
          allSpecs.push(s);
        }
      }
    }
  }
  if (!firstMatch) {
    const inlineSources = extractInlinePythonSources(rawCmd, cwd);
    for (const src of inlineSources) {
      const res = analyzePythonSourceWrappedExternalApi(src.code, {
        baseDirs: src.baseDirs,
        allowSiblingDepth: 1,
        checkExt: true
      });
      if (res && res.matched) {
        if (!res.isMetaProbe) allMetaProbe = false;
        if (!firstMatch) {
          firstMatch = {
            ...res,
            scriptPath: '',
            scriptName: 'python -c'
          };
        }
        const list = Array.isArray(res.specs) && res.specs.length > 0 ? res.specs : [res.spec];
        if (list.some((s) => s?.family === 'legal_db')) {
          for (const lp of (res.legalProviders || [])) legalProviderSet.add(lp);
        }
        for (const s of list) {
          if (!s) continue;
          const key = `${s.family}:${s.isDirectApi ? 'direct' : 'nondirect'}`;
          if (!seenSpecKeys.has(key)) {
            seenSpecKeys.add(key);
            allSpecs.push(s);
          }
        }
      }
    }
  }
  if (!firstMatch) return null;
  const mergedLegalProviders = legalProviderSet.size > 0
    ? legalProvidersMeta([...legalProviderSet]).providers
    : [];
  const normalizeWrappedSpec = (s) => {
    if (!s || s.family !== 'legal_db' || mergedLegalProviders.length === 0) return s;
    const meta = legalProvidersMeta(mergedLegalProviders);
    return {
      ...s,
      laneLabel: meta.label,
      defaultModel: meta.label,
      legalProviders: meta.providers,
      legalPoolLabel: meta.poolLabel
    };
  };
  const specs = (allSpecs.length > 0 ? allSpecs : [firstMatch.spec]).map(normalizeWrappedSpec);
  const hasLegalInSpecs = specs.some((s) => s?.family === 'legal_db');
  return {
    ...firstMatch,
    spec: specs[0],
    specs,
    legalProviders: hasLegalInSpecs
      ? (mergedLegalProviders.length > 0 ? mergedLegalProviders : (firstMatch.legalProviders || []))
      : [],
    isMetaProbe: allMetaProbe && Boolean(firstMatch.isMetaProbe)
  };
}

function detectLocalModelInvocation(rawCmd, { toolSummary = '', outputText = '', cwd = '' } = {}) {
  const cmd = unwrapArg(rawCmd);
  if (!cmd) return null;
  const cleaned = stripPowerShellHereStrings(cmd);
  const inspectCmdRe = /^\s*(?:Select-String|Get-Content|Get-ChildItem|Test-Path|Get-Process|Get-CimInstance|Get-WmiObject|rg|grep|findstr|echo|Write-Host|Write-Output|cat|type|dir|ls|pwd)\b/i;

  const varMap = new Map();
  const activeSegments = [];
  for (const rawSeg of splitCommandSegmentsOutsideQuotes(cleaned)) {
    const s = rawSeg.trim();
    if (!s) continue;
    const assignMatch = /^\s*(\$[a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/.exec(s);
    if (assignMatch) {
      const varKey = assignMatch[1].toLowerCase();
      const lit = extractAssignedLiteral(assignMatch[2]);
      if (lit !== null) {
        const val = lit.singleQuoted ? lit.value : expandPowerShellVars(lit.value, varMap);
        varMap.set(varKey, val);
        continue;
      }
      varMap.delete(varKey);
    }
    const expanded = expandPowerShellVars(s, varMap);
    if (inspectCmdRe.test(expanded) || isHelpOrDryRunInvocation(expanded)) continue;
    activeSegments.push(expanded);
  }

  // Layer 1: direct CLI / batch / inline local inference HTTP (structural command position)
  for (const seg of activeSegments) {
    const inv = unwrapCommandInvocation(seg);
    if (inv) {
      const { exe, exeBase, args } = inv;
      if ((exeBase === 'ollama' || exeBase === 'ollama.exe') && String(args[0] || '').toLowerCase() === 'run' && args[1]) {
        const models = extractLocalModelNames(`${seg}\n${toolSummary}`);
        return {
          engine: 'Ollama',
          models,
          providerLabel: formatLocalModelsLabel(models),
          scriptName: ''
        };
      }

      if (['llama-cli', 'llama-cli.exe', 'llama-completion', 'llama-completion.exe', 'llama-mtmd-cli', 'llama-mtmd-cli.exe'].includes(exeBase)) {
        const models = extractLocalModelNames(`${seg}\n${toolSummary}\n${outputText}`);
        return {
          engine: 'llama.cpp',
          models,
          providerLabel: formatLocalModelsLabel(models),
          scriptName: ''
        };
      }

      if ((exeBase === 'llama-server' || exeBase === 'llama-server.exe') && args.some((a) => a === '-m' || a === '--model' || /^--?model=/.test(a))) {
        const models = extractLocalModelNames(`${seg}\n${toolSummary}`);
        return {
          engine: 'llama.cpp',
          models,
          providerLabel: formatLocalModelsLabel(models),
          scriptName: ''
        };
      }

      if (/^启动-.*\.bat$/i.test(exeBase) && /(?:Qwen|Gemma|GLM|本地部署)/i.test(exe)) {
        const models = extractLocalModelNames(`${seg}\n${toolSummary}`);
        return {
          engine: 'llama.cpp',
          models,
          providerLabel: formatLocalModelsLabel(models),
          scriptName: exeBase
        };
      }

      const cliSegs = findScriptInvocationSegments(seg, LOCAL_LLM_CLI_SCRIPTS);
      if (cliSegs.length > 0) {
        const matchedScript = LOCAL_LLM_CLI_SCRIPTS.find((s) => seg.toLowerCase().includes(s)) || LOCAL_LLM_CLI_SCRIPTS[0];
        const sub = extractSubcmdFromSegments(cliSegs, matchedScript, 'ask').toLowerCase();
        if (!LOCAL_LLM_META_SUBCMDS.has(sub)) {
          const models = extractLocalModelNames(`${seg}\n${toolSummary}\n${outputText}`);
          const engine = /ollama/i.test(seg) ? 'Ollama' : '本地 CLI';
          return {
            engine,
            models,
            providerLabel: formatLocalModelsLabel(models),
            scriptName: ''
          };
        }
        continue;
      }

      const localUrlRe = /https?:\/\/(?:127\.0\.0\.1|localhost):(18080|18089|11434|1234)\/(?:v1\/(?:chat\/)?completions|api\/(?:chat|generate))\b/i;
      if (['curl', 'curl.exe', 'invoke-restmethod', 'invoke-webrequest', 'irm', 'iwr', 'http', 'xh'].includes(exeBase)) {
        const directHttp = localUrlRe.exec(seg);
        if (directHttp) {
          const port = directHttp[1];
          const engine = port === '11434' ? 'Ollama' : (port === '1234' ? 'LM Studio' : 'llama.cpp');
          const models = extractLocalModelNames(`${seg}\n${toolSummary}\n${outputText}`);
          return {
            engine,
            models,
            providerLabel: formatLocalModelsLabel(models),
            scriptName: ''
          };
        }
      } else if (/^(?:python(?:\d+(?:\.\d+)*)?|py|node|pwsh|powershell)(?:\.exe)?$/i.test(exeBase)) {
        const inlineFlagIdx = args.findIndex((a) => /^(?:-c|-e|--eval|-command)$/i.test(a));
        if (inlineFlagIdx !== -1 && inlineFlagIdx + 1 < args.length) {
          const inlineCode = args[inlineFlagIdx + 1];
          const directHttp = localUrlRe.exec(inlineCode);
          const inlineSkeleton = stripCodeStringLiterals(inlineCode);
          const hasClientCall = /\b(?:urllib\.request\.(?:urlopen|Request)|requests\.(?:post|get|Session)|httpx\.|aiohttp|fetch|OpenAI|Invoke-RestMethod|Invoke-WebRequest|ollama\.(?:chat|generate))\b/i.test(inlineSkeleton);
          if (directHttp && hasClientCall) {
            const port = directHttp[1];
            const engine = port === '11434' ? 'Ollama' : (port === '1234' ? 'LM Studio' : 'llama.cpp');
            const models = extractLocalModelNames(`${inlineCode}\n${toolSummary}\n${outputText}`);
            return {
              engine,
              models,
              providerLabel: formatLocalModelsLabel(models),
              scriptName: ''
            };
          }
        }
      }
    }
  }

  // Layer 2: read-only inspection of executed local script files (and Layer 3 deleted-script fallback)
  const scriptPaths = extractExecutedScriptPaths(rawCmd, cwd);
  for (const sp of scriptPaths) {
    const scriptName = path.win32.basename(sp);
    const analysis = analyzeScriptLocalLlm(sp, 1);
    if (analysis && analysis.matched) {
      let models = extractLocalModelNames(`${cmd}\n${toolSummary}`);
      if (analysis.models.length > 0) {
        const merged = [...models];
        for (const m of analysis.models) {
          if (!merged.some((x) => x.toLowerCase() === m.toLowerCase())) merged.push(m);
        }
        models = merged;
      }
      if (models.length === 0) {
        models = extractLocalModelNames(outputText);
      }
      if (models.length === 0 && Array.isArray(analysis.siblingModels) && analysis.siblingModels.length > 0) {
        models = analysis.siblingModels;
      }
      return {
        engine: analysis.engine || 'llama.cpp',
        models,
        providerLabel: formatLocalModelsLabel(models),
        scriptName
      };
    }

    // Layer 3: fallback when a temporary script no longer exists on disk (strict local identity + telemetry)
    if (!fs.existsSync(sp) && outputText) {
      const combinedText = `${toolSummary}\n${outputText}`;
      const hasExplicitLocalIdentity =
        /\b(?:Qwen4[-\s]?35B|Qwen3\.5[-\s]?35B|Qwen\d+(?:\.\d+)?[:\-]\d+(?:\.\d+)?[bB]|Gemma\s?4[-\s]?26B|GLM[-\s]?4\.7[-\s]?Flash|bge-m3|llama-server|llama-cli|ollama)\b|\[LOCAL_LLM\]|(?:127\.0\.0\.1|localhost):(?:18080|18089|11434|1234)/i.test(combinedText);
      const hasLocalTelemetry =
        /\b(?:finish_reason|finish=|elapsed=|elapsed_sec|reasoning_chars|prompt_per_second|predicted_per_second)\b|\[LOCAL_LLM\]/i.test(outputText);
      if (hasExplicitLocalIdentity && hasLocalTelemetry) {
        const outModels = extractLocalModelNames(combinedText).filter(
          (m) => !/^(?:gpt|claude|gemini|deepseek|glm-5|minimax|o1|o3|o4)/i.test(m)
        );
        if (outModels.length > 0) {
          const engine = /ollama/i.test(`${cmd}\n${outputText}`) ? 'Ollama' : 'llama.cpp';
          return {
            engine,
            models: outModels,
            providerLabel: formatLocalModelsLabel(outModels),
            scriptName
          };
        }
      }
    }
  }

  return null;
}

function isCreateConvInvocation(rawCmd) {
  const cmd = unwrapArg(rawCmd);
  if (!cmd || !cmd.includes('ConversationService/CreateConversation')) return false;
  const inspectCmdRe = /^\s*(?:Select-String|Get-Content|rg|grep|findstr|echo|Write-Host|Write-Output|cat|type)\b/i;
  for (const seg of cmd.split(/[;\r\n|]+/)) {
    const s = seg.trim();
    if (!s || inspectCmdRe.test(s)) continue;
    if (s.includes('ConversationService/CreateConversation')) return true;
  }
  return false;
}

const safeReadScriptHead = safeReadScriptHeadCached;

export {
  DIRECT_API_CLIENTS,
  DIRECT_API_META_SUBCMDS,
  DIRECT_API_SCRIPT_NAMES,
  DOMAIN_EXTERNAL_API_SCRIPTS,
  LEGAL_MCP_LAUNCHER_CLIENTS,
  LOCAL_LLM_CLI_SCRIPTS,
  LOCAL_LLM_META_SUBCMDS,
  NON_LOCAL_KNOWN_SCRIPTS,
  PACKAGE_ROOT,
  detectLocalModelInvocation,
  detectWrappedExternalApiInvocation,
  expandPowerShellVars,
  extractAssignedLiteral,
  extractExecutedScriptPaths,
  extractFlag,
  extractSafeLiteralFlag,
  extractSubcmdFromSegments,
  findScriptInvocationSegments,
  formatModelDisplayName,
  formatSwarmModelDisplayName,
  hasSymlinkInChain,
  isActualScriptInvocation,
  isCreateConvInvocation,
  isHelpOrDryRunInvocation,
  isSelfParserPath,
  legalProvidersMeta,
  safeReadScriptHead,
  safeReadScriptHeadCached,
  splitCommandSegmentsOutsideQuotes,
  stripCodeStringLiterals,
  stripPowerShellHereStrings,
  tokenizeSegmentArgs,
  unwrapArg,
  unwrapCommandInvocation
};
