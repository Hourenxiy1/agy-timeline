import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readPluginSettings } from './parser/sources.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveHomeDir(env = process.env) {
  const fromEnv = process.platform === 'win32' ? String(env?.USERPROFILE || '') : String(env?.HOME || '');
  return fromEnv.trim() || os.homedir();
}

function resolveDefaultOffloadPython(env = process.env) {
  const fromEnv = String(env?.AGY_TIMELINE_OFFLOAD_PYTHON || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  const fromSettings = readPluginSettings(env).offloadPython;
  if (fromSettings) return fromSettings;
  const home = resolveHomeDir(env);
  return process.platform === 'win32'
    ? path.join(home, '.gemini', 'config', 'venvs', 'gemini-api', 'Scripts', 'python.exe')
    : path.join(home, '.gemini', 'config', 'venvs', 'gemini-api', 'bin', 'python');
}

function resolveDefaultOffloadScript(env = process.env) {
  const fromEnv = String(env?.AGY_TIMELINE_OFFLOAD_SCRIPT || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  const fromSettings = readPluginSettings(env).offloadScript;
  if (fromSettings) return fromSettings;
  return path.join(resolveHomeDir(env), '.gemini', 'config', 'scripts', 'gemini_offload.py');
}
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_MAX_CACHE_ENTRIES = 2000;
const DEFAULT_MAX_CONCURRENT = 2;
const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_MAX_ENQUEUE_PER_PASS = 6;
const DEFAULT_TIMEOUT_MS = 45000;

const SECRET_PATTERNS = [
  /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{8,}/,
  /\bAIza[0-9A-Za-z_-]{12,}/,
  /\bAQ\.[0-9A-Za-z_-]{8,}/,
  /\bghp_[0-9A-Za-z]{12,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/,
  /-----BEGIN\s+(?:[A-Z0-9]+\s+)*PRIVATE KEY-----/,
  /\bSESSDATA\s*=/i,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i
];

export function resolveDefaultCachePath() {
  const pluginData = String(process.env.PLUGIN_DATA || '').trim();
  if (pluginData) {
    return path.join(pluginData, 'summary-cache.json');
  }
  if (path.basename(path.dirname(__dirname)) === 'sidecars') {
    return path.resolve(__dirname, '..', '..', 'data', 'summary-cache.json');
  }
  return path.join(__dirname, 'data', 'summary-cache.json');
}

export function computeSummaryHash(kind, normalizedText) {
  return crypto
    .createHash('sha256')
    .update(`v1|${String(kind || '')}|${String(normalizedText || '')}`, 'utf8')
    .digest('hex');
}

export function hasPlaintextSecret(text = '') {
  const s = String(text || '');
  if (!s) return false;
  return SECRET_PATTERNS.some((re) => re.test(s));
}

export function redactSensitiveText(text = '') {
  return String(text || '')
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[手机号]')
    .replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, '[身份证号]')
    .replace(/[A-Za-z]:\\(?:[^\s"'`<>|)\\]+\\)*[^\s"'`<>|)\\]*/g, '[本地路径]')
    .replace(/(^|\s)\/(?:Users|home|etc|var|opt|tmp|mnt|root)\/[^\s"'`<>|]+/g, '$1[本地路径]');
}

function buildPrompts(kind, redactedText) {
  const bounded = String(redactedText || '').slice(0, 4200);
  if (kind === 'dialogue_group') {
    return {
      systemPrompt:
        '你是协作时间线摘要助手。请用极简、平实的大白话总结用户与主控的多轮讨论。' +
        '严格只输出一行合法 JSON（不要 Markdown 代码块、不要多余说明），格式为：' +
        '{"topic":"18字以内议题标题","flow":"55字以内因果脉络（如：提出X → 主控给出Y → 确认Z）","decision":"20字以内最终拍板结论，无拍板则填空字符串"}',
      userPrompt: `请凝练以下讨论回合：\n\n${bounded}`
    };
  }
  if (kind === 'branch_interaction_v3') {
    return {
      systemPrompt:
        '你是协作时间线交互语润色助手。请按输入中的「主控」与「外援」人设，生成熟络研发搭档的轻度微醺对话（有角色辨识度与活人感；严禁叫“主人”、严禁刷屏“喵”、严禁油腻尬演）。\n' +
        '四段分工与防棒读铁律：\n' +
        '1. 严禁把“谢啦/辛苦啦/靠谱/漂亮/干得不错”当固定贴纸硬粘在句尾；\n' +
        '2. dispatch（主控派发，<=22字）：派活前交代任务，严禁提前夸“靠谱/漂亮”；\n' +
        '3. ack（外援接单，8-16字）：严禁千篇一律写“收到，马上开干/开搞/开整”，必须贴合该外援人设腔调（如小白龙沉稳、大肥鱼念叨干饭、小C温润重边界、阔耳狐竖耳朵查依据、海螺导演喊Action、掌柜盘账、小跟班欢快摸底）；\n' +
        '4. deliver（外援交卷，<=22字）：结合真实结果简短汇报，严禁外援自己说“谢啦/辛苦啦”或自夸“靠谱”；\n' +
        '5. praise（主控收卷夸夸，<=24字）：先点出真实结果里的一个具体亮点或动作，再自然给出温暖鼓励（Gemini主控可偶带“太救命了/极其省心/这波真顶”；遇warn真心感谢对方帮忙排雷；遇超时则温和安抚并说明自己接手）。\n' +
        '正例1（Gemini×GPT小白龙揪出隐患）：{"dispatch":"刚动了核心切块逻辑，帮我过一眼有没有漏网的坑","ack":"交给我吧，马上替你把把关","deliver":"揪出4处边界硬伤，按清单修完再合吧","praise":"幸亏你眼神毒揪出这4处隐患，太救命了！"}\n' +
        '正例2（Gemini×DeepSeek大肥鱼核查通过）：{"dispatch":"这批改动的边界和异常路径烦请帮忙把把关","ack":"行，先把这趟硬骨头啃完再去干饭","deliver":"全过完了没毛病，这下能收工讨碗白饭不","praise":"连边界都核得这么干净，直接放心合进去，极其省心～"}\n' +
        '反例禁写：ack="收到，马上开干！"、deliver="已修复，请验收谢啦"、praise="高效靠谱，辛苦啦！"\n' +
        '严格只输出一行合法 JSON（不要 Markdown 代码块、不要多余说明）：' +
        '{"dispatch":"<=22字","ack":"8-16字","deliver":"<=22字","praise":"<=24字"}',
      userPrompt: `请为以下协作分支生成角色对齐、自然不棒读的四段交互语：\n\n${bounded}`
    };
  }
  return {
    systemPrompt:
      '你是协作时间线摘要助手。请用1到2句平实大白话提炼这段内容的核心诉求或交付结论（60字以内，去掉客套与文件路径）。' +
      '严格只输出一行合法 JSON（不要 Markdown 代码块、不要多余说明），格式为：' +
      '{"brief":"60字以内核心要点"}',
    userPrompt: `请凝练以下内容：\n\n${bounded}`
  };
}

function parseModelJsonResponse(kind, rawText = '') {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  let obj;
  try {
    obj = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;

  if (kind === 'dialogue_group') {
    const topic = String(obj.topic || '').replace(/\s+/g, ' ').trim();
    const flow = String(obj.flow || '').replace(/\s+/g, ' ').trim();
    const decision = String(obj.decision || '').replace(/\s+/g, ' ').trim();
    if (!topic || !flow) return null;
    if (hasPlaintextSecret(`${topic} ${flow} ${decision}`)) return null;
    return {
      topic: topic.slice(0, 40),
      flow: flow.slice(0, 120),
      decision: decision.slice(0, 50),
      model: DEFAULT_MODEL
    };
  }

  if (kind === 'branch_interaction_v3') {
    const dispatch = String(obj.dispatch || '').replace(/\s+/g, ' ').trim();
    const ack = String(obj.ack || '').replace(/\s+/g, ' ').trim();
    const deliver = String(obj.deliver || '').replace(/\s+/g, ' ').trim();
    const praise = String(obj.praise || '').replace(/\s+/g, ' ').trim();
    if (!dispatch || !ack || !deliver || !praise) return null;
    if (hasPlaintextSecret(`${dispatch} ${ack} ${deliver} ${praise}`)) return null;
    return {
      dispatch: dispatch.slice(0, 34),
      ack: ack.slice(0, 24),
      deliver: deliver.slice(0, 34),
      praise: praise.slice(0, 36),
      model: DEFAULT_MODEL
    };
  }

  const brief = String(obj.brief || '').replace(/\s+/g, ' ').trim();
  if (!brief || hasPlaintextSecret(brief)) return null;
  return {
    brief: brief.slice(0, 110),
    model: DEFAULT_MODEL
  };
}

function execFileAsync(bin, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, opts, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function loadCacheFromDisk(cachePath) {
  try {
    if (!fs.existsSync(cachePath)) {
      return { version: 1, entries: {} };
    }
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (raw && typeof raw === 'object' && raw.entries && typeof raw.entries === 'object' && !Array.isArray(raw.entries)) {
      return { version: 1, entries: raw.entries };
    }
  } catch {
    // Corrupted cache falls back cleanly to empty store
  }
  return { version: 1, entries: {} };
}

function pruneCacheLru(entries, maxEntries) {
  const keys = Object.keys(entries);
  if (keys.length <= maxEntries) return entries;
  keys.sort((a, b) => Number(entries[a]?.lastAccessAt || entries[a]?.updatedAt || 0) - Number(entries[b]?.lastAccessAt || entries[b]?.updatedAt || 0));
  const dropCount = keys.length - maxEntries;
  for (let i = 0; i < dropCount; i++) {
    delete entries[keys[i]];
  }
  return entries;
}

function writeCacheAtomic(cachePath, cacheObj) {
  const dir = path.dirname(cachePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(cacheObj, null, 2), 'utf8');
    fs.renameSync(tmpPath, cachePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup errors
    }
    throw err;
  }
}

export function createSummarizer(options = {}) {
  const env = options.env || process.env;
  const cachePath = options.cachePath || resolveDefaultCachePath();
  const offloadPython = (typeof options.offloadPython === 'string' && options.offloadPython.trim())
    ? options.offloadPython.trim()
    : resolveDefaultOffloadPython(env);
  const offloadScript = (typeof options.offloadScript === 'string' && options.offloadScript.trim())
    ? options.offloadScript.trim()
    : resolveDefaultOffloadScript(env);
  const maxCacheEntries = Number.isInteger(options.maxCacheEntries) ? options.maxCacheEntries : DEFAULT_MAX_CACHE_ENTRIES;
  const maxConcurrent = Number.isInteger(options.maxConcurrent) ? options.maxConcurrent : DEFAULT_MAX_CONCURRENT;
  const cooldownMs = Number.isFinite(options.cooldownMs) ? options.cooldownMs : DEFAULT_COOLDOWN_MS;
  const maxEnqueuePerPass = Number.isInteger(options.maxEnqueuePerPass) ? options.maxEnqueuePerPass : DEFAULT_MAX_ENQUEUE_PER_PASS;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const execFn = options.execFileFn || execFileAsync;
  const fetchFn = options.fetchFn || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  let cacheData = loadCacheFromDisk(cachePath);
  const inFlight = new Map();
  const cooldownUntil = new Map();
  const convCacheRev = new Map();
  const queue = [];
  let activeWorkers = 0;
  let drainScheduled = false;
  const idleWaiters = [];

  function resolveApiKey() {
    if (typeof options.apiKey === 'string') return options.apiKey.trim();
    return String(env?.GEMINI_API_KEY || '').trim();
  }

  function hasLocalOffload() {
    return fs.existsSync(offloadPython) && fs.existsSync(offloadScript);
  }

  function isAvailable() {
    if (options.customProvider) return true;
    return hasLocalOffload() || Boolean(resolveApiKey());
  }

  function getConvCacheRev(convId) {
    return convCacheRev.get(convId) || 0;
  }

  function bumpConvRev(convId) {
    if (!convId) return;
    convCacheRev.set(convId, (convCacheRev.get(convId) || 0) + 1);
  }

  function persistEntry(hash, kind, value) {
    const now = Date.now();
    cacheData.entries[hash] = {
      kind,
      value,
      updatedAt: now,
      lastAccessAt: now
    };
    pruneCacheLru(cacheData.entries, maxCacheEntries);
    writeCacheAtomic(cachePath, cacheData);
  }

  async function callOffloadBackend(systemPrompt, userPrompt) {
    const uid = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const tmpDir = os.tmpdir();
    const promptFile = path.join(tmpDir, `agy-tl-prompt-${uid}.txt`);
    const sysFile = path.join(tmpDir, `agy-tl-sys-${uid}.txt`);
    fs.writeFileSync(promptFile, userPrompt, 'utf8');
    fs.writeFileSync(sysFile, systemPrompt, 'utf8');
    try {
      const args = [
        '-X', 'utf8',
        offloadScript,
        'ask',
        '--model', DEFAULT_MODEL,
        '--thinking', 'minimal',
        '--tier', 'standard',
        '--prompt-file', promptFile,
        '--system-file', sysFile,
        '--note', '[agy-timeline-summary]',
        '--json'
      ];
      const { stdout } = await execFn(offloadPython, args, {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        windowsHide: true
      });
      const parsed = JSON.parse(stdout);
      return String(parsed?.text || '');
    } finally {
      try { if (fs.existsSync(promptFile)) fs.unlinkSync(promptFile); } catch {}
      try { if (fs.existsSync(sysFile)) fs.unlinkSync(sysFile); } catch {}
    }
  }

  async function callDirectGeminiApi(systemPrompt, userPrompt, apiKey) {
    if (!fetchFn) {
      throw new Error('fetch unavailable');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          model: DEFAULT_MODEL,
          input: userPrompt,
          system_instruction: systemPrompt,
          store: false,
          generation_config: { thinking_level: 'minimal' }
        }),
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`Gemini API HTTP ${res.status}`);
      }
      const data = await res.json();
      const outputs = Array.isArray(data?.outputs) ? data.outputs : [];
      const textParts = outputs
        .filter((o) => o && o.type === 'text' && typeof o.text === 'string')
        .map((o) => o.text);
      return textParts.join('\n').trim();
    } finally {
      clearTimeout(timer);
    }
  }

  async function summarizeItem(item) {
    const { kind, contentHash, aiTargetText, convId } = item || {};
    if (!contentHash || !aiTargetText) {
      return { skipped: 'invalid_input' };
    }

    const existing = cacheData.entries[contentHash];
    if (existing?.value) {
      existing.lastAccessAt = Date.now();
      return { ok: true, cached: true, value: existing.value };
    }

    if (hasPlaintextSecret(aiTargetText)) {
      cooldownUntil.set(contentHash, Date.now() + cooldownMs);
      return { skipped: 'privacy_blocked' };
    }

    if (!isAvailable()) {
      return { skipped: 'no_provider' };
    }

    const redacted = redactSensitiveText(aiTargetText);
    const { systemPrompt, userPrompt } = buildPrompts(kind, redacted);

    let rawResponseText = '';
    if (typeof options.customProvider === 'function') {
      rawResponseText = await options.customProvider({ kind, systemPrompt, userPrompt, redacted });
    } else if (hasLocalOffload()) {
      rawResponseText = await callOffloadBackend(systemPrompt, userPrompt);
    } else {
      const apiKey = resolveApiKey();
      if (!apiKey) return { skipped: 'no_provider' };
      rawResponseText = await callDirectGeminiApi(systemPrompt, userPrompt, apiKey);
    }

    const parsedValue = parseModelJsonResponse(kind, rawResponseText);
    if (!parsedValue) {
      cooldownUntil.set(contentHash, Date.now() + cooldownMs);
      return { skipped: 'invalid_model_output' };
    }

    persistEntry(contentHash, kind, parsedValue);
    bumpConvRev(convId);
    return { ok: true, cached: false, value: parsedValue };
  }

  function resolveIdleIfDone() {
    if (activeWorkers === 0 && queue.length === 0 && !drainScheduled) {
      while (idleWaiters.length > 0) {
        const res = idleWaiters.shift();
        res();
      }
    }
  }

  function pumpQueue() {
    drainScheduled = false;
    while (activeWorkers < maxConcurrent && queue.length > 0) {
      const task = queue.shift();
      activeWorkers++;
      Promise.resolve()
        .then(() => summarizeItem(task))
        .catch(() => {
          cooldownUntil.set(task.contentHash, Date.now() + cooldownMs);
        })
        .finally(() => {
          const entry = inFlight.get(task.contentHash);
          inFlight.delete(task.contentHash);
          if (entry && entry.convIds) {
            // If cached result arrived, bump revision for every waiting conversation
            if (cacheData.entries[task.contentHash]?.value) {
              for (const cid of entry.convIds) {
                if (cid && cid !== task.convId) bumpConvRev(cid);
              }
            }
          }
          activeWorkers--;
          if (queue.length > 0) {
            pumpQueue();
          } else {
            resolveIdleIfDone();
          }
        });
    }
    resolveIdleIfDone();
  }

  function scheduleDrain() {
    if (drainScheduled) return;
    drainScheduled = true;
    setImmediate(pumpQueue);
  }

  function enqueueItem(item) {
    const hash = item.contentHash;
    if (!hash || !item.aiTargetText) return false;
    if (cacheData.entries[hash]?.value) return false;
    const blockedUntil = cooldownUntil.get(hash) || 0;
    if (blockedUntil > Date.now()) return false;
    if (inFlight.has(hash)) {
      const info = inFlight.get(hash);
      if (item.convId) info.convIds.add(item.convId);
      return false;
    }
    inFlight.set(hash, { convIds: new Set(item.convId ? [item.convId] : []) });
    queue.push(item);
    return true;
  }

  function applyAndEnqueue(convId, timeline, { enableAi = true } = {}) {
    if (!timeline || !Array.isArray(timeline.nodes)) return { hits: 0, enqueued: 0 };
    let hits = 0;
    let enqueued = 0;
    const providerReady = enableAi && isAvailable();

    // Pass 1: apply & enqueue core node summaries (dialogue_group / user / planner) first
    for (const node of timeline.nodes) {
      if (!node || typeof node !== 'object') continue;
      if (node.kind === 'dialogue_group' || node.kind === 'user' || node.kind === 'planner') {
        const hash = node.contentHash || '';
        const targetText = node.aiTargetText || '';
        if (enableAi && hash) {
          const cached = cacheData.entries[hash];
          if (cached?.value) {
            cached.lastAccessAt = Date.now();
            if (node.kind === 'dialogue_group') {
              node.aiSummary = cached.value;
            } else {
              node.aiBrief = String(cached.value.brief || '');
            }
            hits++;
          } else if (providerReady && targetText && enqueued < maxEnqueuePerPass) {
            if (enqueueItem({ kind: node.kind, contentHash: hash, aiTargetText: targetText, convId })) {
              enqueued++;
            }
          }
        }
        if ('aiTargetText' in node) {
          delete node.aiTargetText;
        }
      }
    }

    // Pass 2: apply & enqueue branch warm interactions with remaining pass budget
    for (const node of timeline.nodes) {
      if (!node || typeof node !== 'object' || !Array.isArray(node.branches)) continue;
      for (const br of node.branches) {
        if (!br || typeof br !== 'object') continue;
        const bHash = br.interactionHash || '';
        const bText = br.interactionTargetText || '';
        if (enableAi && bHash) {
          const cached = cacheData.entries[bHash];
          if (
            cached?.value &&
            cached.value.dispatch &&
            cached.value.ack &&
            cached.value.deliver &&
            cached.value.praise
          ) {
            cached.lastAccessAt = Date.now();
            br.aiInteraction = {
              dispatch: String(cached.value.dispatch),
              ack: String(cached.value.ack),
              deliver: String(cached.value.deliver),
              praise: String(cached.value.praise)
            };
            hits++;
          } else if (providerReady && bText && enqueued < maxEnqueuePerPass) {
            if (enqueueItem({ kind: 'branch_interaction_v3', contentHash: bHash, aiTargetText: bText, convId })) {
              enqueued++;
            }
          }
        }
        if ('interactionTargetText' in br) {
          delete br.interactionTargetText;
        }
      }
    }

    if (enqueued > 0) {
      scheduleDrain();
    }
    return { hits, enqueued };
  }

  function waitForIdle() {
    if (activeWorkers === 0 && queue.length === 0 && !drainScheduled) {
      return Promise.resolve();
    }
    return new Promise((resolve) => idleWaiters.push(resolve));
  }

  function getStats() {
    return {
      cachePath,
      cacheCount: Object.keys(cacheData.entries).length,
      queueLength: queue.length,
      activeWorkers,
      inFlightCount: inFlight.size,
      available: isAvailable()
    };
  }

  return {
    isAvailable,
    hasSecret: hasPlaintextSecret,
    redactSensitive: redactSensitiveText,
    computeContentHash: computeSummaryHash,
    getConvCacheRev,
    applyAndEnqueue,
    summarizeItem,
    waitForIdle,
    getStats
  };
}

export const defaultSummarizer = createSummarizer();
