#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DIRECT_API_META_SUBCMDS,
  LOCAL_LLM_CLI_SCRIPTS,
  LOCAL_LLM_META_SUBCMDS,
  NON_LOCAL_KNOWN_SCRIPTS,
  splitCommandSegmentsOutsideQuotes,
  isHelpOrDryRunInvocation,
  stripPowerShellHereStrings,
  extractAssignedLiteral,
  expandPowerShellVars,
  findScriptInvocationSegments,
  isActualScriptInvocation,
  hasSymlinkInChain,
  safeReadScriptHead,
  tokenizeSegmentArgs,
  stripCodeStringLiterals,
  unwrapCommandInvocation,
  isSelfParserPath
} from '../lib/command-detect.mjs';

const SUBAGENT_SENDER_RE = /\[Message\]\s+timestamp=[^\s]+\s+sender=[a-zA-Z0-9_-]+/;
const HEAD_SCAN_BYTES = 32 * 1024;
const TAIL_CHUNK_BYTES = 64 * 1024;
const MAX_BRANCH_SCAN_BYTES = 1024 * 1024;
const MAX_NUDGE_ATTEMPTS = 2;
const MAX_EXEC_RETRY_ATTEMPTS = 1;
const MAX_CARD_YIELD_ATTEMPTS = 1;
const SUCCESS_GENERIC_STATUSES = new Set(['DONE', 'COMPLETED', 'OK', 'SUCCEEDED', 'SUCCESS']);
const FAILED_GENERIC_STATUSES = new Set(['ERROR', 'FAILED', 'CANCELLED', 'CANCELED']);
const SYNC_TRI_REVIEW_TOOLS = new Set([
  'tri_review_status', 'tri_review_ping', 'tri_review_list_outputs', 'tri_review_consult_legal', 'tri_review_job_status'
]);

const LOCK_RE =
  /(?:暂停(?:开工|执行|修改|改稿|动手)|先停一下|先别(?:开工|动手|执行|改|动文件|动代码|落盘)|别(?:开工|动手|改文件|动文件|改代码|动代码|直接改)|不要(?:开工|动手|改文件|动文件|改代码|动代码|直接改)|不想(?:现在)?(?:开工|动手|执行)|不打算(?:现在)?(?:开工|动手|执行)|暂不(?:开工|执行|动手)|先不(?:开工|执行|动手|动文件|动代码|改文件|改代码|落盘)|切回(?:方案|规划|讨论)|仅(?:讨论|方案|规划)|只(?:讨论|聊方案|看方案|做方案|做预处理)|先(?:将上述选择|把上述选择)?(?:整合|整理|汇总)?(?:形成|更新为|生成|成)[^\n，,。；;]{0,12}方案|先出方案|先定方案|仅更新方案|这个对话不开工|不在本对话开工|(?:本轮|首轮)?(?:仅做|严格)?只读预热|严禁(?:首轮)?抢跑|严禁在?收到[\s*「『"“'【]*开工[\s*」』"”'】]*前)/i;

const MASK_NON_GO_RE =
  /(?:(?:不|别|勿|莫|未|尚未|还没|暂不|先不|先别|不要|不想|不打算|不准备|切勿|严禁|禁止|再|后再|之后再|确认后再|定稿后再|完后再|才|是否|要不要|能不能|什么时候|何时|计划|打算|准备|未必|等下再|稍后再|以后再|下个对话再|新对话再)[\s，,、现在就先]*?(?:开工|动手|开始执行|启动执行|落地执行|立即执行|直接执行|按方案执行|按此执行|开始改稿|开始修改|开始生成|开始处理|批准执行|确认开工|同意开工|可以开工|可以落地|直接落地|直接改|执行吧|改吧|跑吧|执行|改稿|修改|落地)|(?:请(?:明确)?回复|(?:等待|待|等)[^\n，,。；;]{0,14}(?:回复|确认|下达|输入)|在?收到)[\s*「『"“'【]*(?:开工|开始执行|动手|直接改)[\s*」』"”'】]*(?:后再|后|前)?|[\s*「『"“'【]*(?:开工|动手|执行|改稿|落地)[\s*」』"”'】]*前|在[\s*「『"“'【]*(?:开工|动手|开始执行|执行)[\s*」』"”'】]*[^\n，,。；;]{0,16}(?:的?时候|阶段|时|前后|之际|期间)|(?:如果|假如|假设|若是|要是|比如|例如|譬如|像|关于|针对|围绕|讨论|探讨|分析|排查|复盘|对比|比较|判断|识别|检测|命中|触发|误触|误判)[\s：:"“'「『【]*[^\n，,。；;]{0,10}?(?:开工|动手|开始执行|直接执行|直接改)|(?:开工|动手|开始执行)[\s*」』"”'】]*(?:或者|或是|还是|与|和|跟|或)[^\n，,。；;]{0,12}(?:时候|阶段|之前|开始|对话|触发|情况|场景|机制|逻辑)|(?:写着|写了|大大的|回复了?|发了?|说了?|输入了?|敲了?|点了?|提到|聊到)[^\n，,。；;]{0,6}开工|按(?:下|了)(?:按钮)?[^\n，,。；;]{0,4}开工|开工(?:的字|两个字|二字|没反应|没弹|没有|按钮|指令|提示|口令|的时候|阶段|触发|判定|判断|逻辑|机制|场景)|开工(?:之后|以后|后)[^\n，,。；;]{0,8}(?:也?没|还?没|依然没|仍没|没弹|没反应|还是没)|(?:明确|已经|明明|刚才|刚刚|前面|上面|之前|这里|这边|这个对话)?(?:开工|动手|开始执行|按方案执行|直接执行|直接改)(?:了|后|之后|以后)?[，,\s]*(?:咋|怎么|为啥|为什么|为何)[^\n。；;！？!?]{0,16}(?:没弹|没拉起|没反应|没触发|没动静|没出来|没生效|没打开|没有弹|没有拉起|没有反应|没有触发|未弹|未拉起|未触发|未生效|不起作用|不弹|不触发|拉不起来)|(?:(?:已经|明明|刚才|刚刚|明确|之前)(?:开工|动手|开始执行|按方案执行|直接执行|直接改)(?:了|后|之后|以后)?|(?:开工|动手|开始执行|按方案执行|直接执行|直接改)(?:了|后|之后|以后))[，,\s]*(?:却|但是|但|结果|还是|依然|仍然|也)[^\n。；;！？!?]{0,12}(?:没弹|没拉起|没反应|没触发|没动静|没出来|没生效|没打开|没有弹|没有拉起|没有反应|没有触发|未弹|未拉起|未触发|未生效|不起作用|不弹|不触发|拉不起来))/gi;

const QUESTION_GO_RE = /(?:开工|动手|执行|直接改)\s*(?:吗|呢)?\s*[？?]$/;

const POSITIVE_GO_RE =
  /(?:开工|开始执行|动手(?:吧)?|启动执行|落地执行|立即执行|按方案执行|按此执行|按定稿(?:执行|改|修改)|开始改稿|开始修改|开始生成|开始处理|批准执行|确认开工|同意开工|可以开工|可以落地|直接落地|直接改(?:吧)?|直接执行|开始落地|执行吧|改吧|跑吧|\bgo\s+ahead\b|\bproceed\b|\bstart\s+execution\b)/i;

function readStdin(timeoutMs = 1200) {
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const onData = (chunk) => {
      data += chunk;
    };
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.off('data', onData);
      process.stdin.off('end', done);
      process.stdin.off('error', done);
      try {
        process.stdin.pause();
        process.stdin.unref?.();
      } catch {}
      resolve(data);
    };
    const timer = setTimeout(done, timeoutMs);
    timer.unref?.();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', onData);
    process.stdin.on('end', done);
    process.stdin.on('error', done);
    process.stdin.resume();
  });
}

function getPluginBaseDir() {
  return process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()
    ? process.env.PLUGIN_DATA.trim()
    : path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-timeline');
}

function getStatePaths(conversationId) {
  const raw = String(conversationId || '').trim();
  if (!raw) return null;
  const baseDir = getPluginBaseDir();
  const statesDir = path.join(baseDir, 'nudge-state');
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeConvId =
    cleaned.length > 80
      ? `${cleaned.slice(0, 64)}_${crypto.createHash('sha1').update(raw, 'utf8').digest('hex').slice(0, 12)}`
      : cleaned;
  return {
    baseDir,
    statesDir,
    stateFile: path.join(statesDir, `${safeConvId}.json`)
  };
}

function recordActiveConversation(baseDir, convId, source = 'user_input') {
  let tmpFile = '';
  try {
    const id = String(convId || '').trim();
    if (!id || !/^[a-zA-Z0-9_-]{8,64}$/.test(id)) return;
    fs.mkdirSync(baseDir, { recursive: true });
    const target = path.join(baseDir, 'active-conv.json');
    tmpFile = path.join(
      baseDir,
      `active-conv.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`
    );
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({ conversationId: id, updatedAt: Date.now(), source }),
      'utf8'
    );
    fs.renameSync(tmpFile, target);
  } catch {
    if (tmpFile) {
      try { fs.unlinkSync(tmpFile); } catch {}
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

async function withNudgeLock(statesDir, stateFile, fn) {
  fs.mkdirSync(statesDir, { recursive: true });
  const lockPath = `${stateFile}.lock`;
  const token = crypto.randomUUID();
  const deadline = Date.now() + 900;
  let acquired = false;
  let attempt = 0;

  while (Date.now() <= deadline) {
    try {
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ token, pid: process.pid, createdAt: Date.now() }),
        { encoding: 'utf8', flag: 'wx' }
      );
      acquired = true;
      break;
    } catch (err) {
      if (err?.code === 'EEXIST' || err?.code === 'EPERM' || err?.code === 'EACCES') {
        try {
          const st = fs.statSync(lockPath);
          const ageMs = Date.now() - st.mtimeMs;
          if (ageMs > 3000) {
            const holder = readNudgeState(lockPath);
            const holderAlive = holder && Number.isInteger(holder.pid) ? isPidAlive(holder.pid) : false;
            if ((holder && !holderAlive) || (!holder && ageMs > 30000)) {
              fs.unlinkSync(lockPath);
            }
          }
        } catch {}
        attempt += 1;
        await sleep(10 + (attempt % 3) * 5);
        continue;
      }
      return null;
    }
  }

  if (!acquired) return null;
  try {
    return await fn();
  } finally {
    try {
      const current = readNudgeState(lockPath);
      if (current && current.token === token) {
        fs.unlinkSync(lockPath);
      }
    } catch {}
  }
}

function readNudgeState(stateFile) {
  try {
    if (!fs.existsSync(stateFile)) return null;
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeNudgeStateAtomic(statesDir, stateFile, data) {
  let tmpFile = '';
  try {
    fs.mkdirSync(statesDir, { recursive: true });
    const rand = Math.random().toString(36).slice(2, 8);
    tmpFile = `${stateFile}.${process.pid}.${rand}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data), 'utf8');
    fs.renameSync(tmpFile, stateFile);
    return true;
  } catch {
    if (tmpFile) {
      try { fs.unlinkSync(tmpFile); } catch {}
    }
    return false;
  }
}

function isStateSettled(st) {
  if (!st || typeof st !== 'object') return false;
  if (Number(st.openedAt) > 0) return true;
  if (Number(st.attempts || 0) >= MAX_NUDGE_ATTEMPTS) return true;
  return false;
}

function isConvVisibleInBridge(baseDir, convId) {
  const target = String(convId || '').trim();
  if (!baseDir || !target) return false;
  try {
    const hbPath = path.join(baseDir, 'bridge', 'heartbeat.json');
    if (!fs.existsSync(hbPath)) return false;
    const raw = JSON.parse(fs.readFileSync(hbPath, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const entries = raw.clients && typeof raw.clients === 'object' && !Array.isArray(raw.clients)
      ? Object.values(raw.clients)
      : [raw];
    const now = Date.now();
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.visible !== true) continue;
      if (String(entry.activeConvId || '').trim() !== target) continue;
      const ts = Number(entry.updatedAt);
      const age = now - ts;
      if (!Number.isFinite(ts) || age < -5000 || age > 10000) continue;
      const pid = Number.isInteger(entry.pid) ? entry.pid : 0;
      if (pid > 0 && !isPidAlive(pid)) continue;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isBackgroundAutoPrompt(lastUserInput) {
  let raw = String(lastUserInput || '').trim();
  const reqMatch = /^<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i.exec(raw);
  if (reqMatch) {
    raw = reqMatch[1].trim();
  }
  if (!raw) return true;

  // ask_card user responses always represent real human interaction
  if (raw.startsWith('【回答 · ') || /^Attached context:\s*@\[MCP App:\s*ask_card\b/i.test(raw)) {
    return false;
  }

  const directGoPrefix = /^\s*(?:开工|开始执行|动手|按方案执行|按此执行)\s*[：:，,]/i.test(raw);

  const firstLine = raw.split(/\r?\n/)[0].trim();

  // 热切 / 工单只读预热提示（明确以「开工：」等直通指令开头的不拦截）
  if (
    !directGoPrefix &&
    /请(?:先)?(?:只读)?读取(?:交接文档|交接单|工单|方案)/.test(raw) &&
    /(?:本轮暂不修改任何文件|仅做只读预热|严格只读预热|等待(?:我的|我切入窗口|用户)?(?:下一步指令|指示|回复)|暂不落盘|确认已接手|确认断点|接手(?:的核心上下文|上下文|断点)|原样输出以下溯源链接|原样附上以下来源窗口直达链接|暂不(?:修改|动文件|落盘))/.test(raw)
  ) {
    return true;
  }
  if (!directGoPrefix && !/[？?]\s*$/.test(firstLine) && /^\s*请(?:先)?(?:只读)?读取(?:交接单|交接文档)/.test(raw) && !isGoCommand(raw)) {
    return true;
  }
  if (/(?:本轮|首轮)(?:仅做|严格)只读预热/.test(raw) && !/^\s*开工\b/i.test(raw)) {
    return true;
  }
  if (
    /并在首轮回复最开头原样输出以下溯源链接|请在首轮回复最开头原样附上以下来源窗口直达链接/.test(raw) &&
    !directGoPrefix
  ) {
    return true;
  }

  // 定时自动化 / 无人值守 / 微信外勤后台任务提示
  if (/^\s*\[(?:自动化|定时任务|定时巡检|无人值守|Scheduled|Cron|Heartbeat|Automation)\]/i.test(raw)) {
    return true;
  }
  if (
    /^\s*【[^】\r\n]{1,40}(?:定时|自动|每晚|每日|每天|每周|巡检|查账|晚报|早报|晨报|日报|周报|备课|汇总|推送|播报|无人值守|后台|课表提醒|外勤|微信外勤|cc-connect|Cron|Scheduled|Heartbeat|Automation)[^】\r\n]{0,30}】/i.test(raw)
  ) {
    return true;
  }
  if (/^\s*(?:\[|【)\s*(?:微信外勤|微信消息|WeChat|cc-connect)[^\]】\r\n]{0,30}(?:\]|】)/i.test(raw)) {
    return true;
  }
  if (/^\s*(?:来自微信外勤|微信外勤(?:转发|代发|同步|指令|消息)[：:])/.test(raw)) {
    return true;
  }

  if (
    !/[？?]\s*$/.test(firstLine) &&
    /^(?:本轮为定时自动化(?:巡检|汇总|任务)(?:[：:，,。]|$)|定时自动化(?:巡检|汇总|任务)[：:]|自动触发的定时任务(?:[：:\s，,。]|$))/.test(firstLine)
  ) {
    return true;
  }

  return false;
}

function resolveCompactTranscriptPath(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return '';
  const trimmed = transcriptPath.trim();
  if (!trimmed) return '';
  if (path.basename(trimmed).toLowerCase() === 'transcript_full.jsonl') {
    const compact = path.join(path.dirname(trimmed), 'transcript.jsonl');
    try {
      if (fs.existsSync(compact)) {
        const st = fs.statSync(compact);
        if (st.isFile() && st.size > 0) return compact;
      }
    } catch {
      // Fallback to transcript_full.jsonl
    }
  }
  return trimmed;
}

function detectSubagentSession(rawTranscriptPath) {
  const transcriptPath = resolveCompactTranscriptPath(rawTranscriptPath);
  if (!transcriptPath) {
    return { isSubagent: false, malformed: true };
  }
  try {
    if (!fs.existsSync(transcriptPath)) return { isSubagent: false, malformed: false };
    const stat = fs.statSync(transcriptPath);
    if (!stat.isFile() || stat.size <= 0) return { isSubagent: false, malformed: false };

    const readSize = Math.min(stat.size, HEAD_SCAN_BYTES);
    const fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.allocUnsafe(readSize);
    try {
      fs.readSync(fd, buf, 0, readSize, 0);
    } finally {
      fs.closeSync(fd);
    }

    const lines = buf.toString('utf8').split(/\r?\n/);
    const limit = stat.size > HEAD_SCAN_BYTES ? Math.max(0, lines.length - 1) : lines.length;
    let validCount = 0;
    let sawUserInput = false;
    let sawSubagentSender = false;

    for (let i = 0; i < limit && validCount < 30; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        return { isSubagent: false, malformed: true };
      }
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return { isSubagent: false, malformed: true };
      }
      validCount++;
      if (entry.type === 'USER_INPUT') {
        sawUserInput = true;
      } else if (!sawUserInput && entry.type === 'SYSTEM_MESSAGE' && SUBAGENT_SENDER_RE.test(String(entry.content || ''))) {
        sawSubagentSender = true;
      }
    }
    return { isSubagent: sawSubagentSender && !sawUserInput, malformed: false };
  } catch {
    return { isSubagent: false, malformed: true };
  }
}

function extractAskCardAnswers(text) {
  const raw = String(text || '').trim();
  if (!raw.startsWith('【回答 · ')) {
    return raw;
  }
  const lines = raw.split(/\r?\n/);
  const collected = [];
  let inAnswer = false;

  for (const line of lines) {
    if (inAnswer) {
      const cont = /^ {5}(.*)$/.exec(line);
      if (cont) {
        const body = cont[1].trim();
        if (body) collected.push(body);
        continue;
      }
    }
    const ans = /^\s*→\s*(.*)$/.exec(line);
    if (ans) {
      const body = ans[1].trim();
      if (body === '（跳过）' || body === '（仅附带文件）') {
        inAnswer = false;
        continue;
      }
      inAnswer = true;
      if (body) collected.push(body);
      continue;
    }
    inAnswer = false;
  }
  return collected.join('\n').trim();
}

function extractAttachedAskCardPayload(rawText) {
  const raw = String(rawText || '');
  if (!raw.trim()) {
    return { hasAskCard: false, userRequestRaw: '', userNote: '', cardAnswersText: '' };
  }
  const reqMatch = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i.exec(raw);
  const userRequestRaw = reqMatch
    ? reqMatch[1].trim()
    : raw.split(/<ADDITIONAL_METADATA>/i)[0].trim();

  const userNote = userRequestRaw
    .replace(/^\s*Attached context:\s*@\[MCP App:[^\]]*ask_card[^\]]*\]\s*/gmi, '')
    .trim();

  const metaMatch = /<ADDITIONAL_METADATA>\s*([\s\S]*?)\s*<\/ADDITIONAL_METADATA>/i.exec(raw);
  const metaBody = metaMatch ? metaMatch[1] : raw;
  const answerBlocks = [];
  const blockRe = /【回答 · [^\n]*[\s\S]*?(?=\n@\[|<\/ADDITIONAL_METADATA>|$)/g;
  let m;
  while ((m = blockRe.exec(metaBody)) !== null) {
    const extracted = extractAskCardAnswers(m[0]);
    if (extracted) answerBlocks.push(extracted);
  }

  return {
    hasAskCard: answerBlocks.length > 0,
    userRequestRaw,
    userNote,
    cardAnswersText: answerBlocks.join('\n').trim()
  };
}

function isGoCommand(lastUserInput) {
  const normalized = extractAskCardAnswers(lastUserInput);
  if (!normalized) return false;

  const clauses = normalized
    .split(/(?<=[。！？!?；;\r\n]+)/)
    .map((c) => c.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  for (const clause of clauses) {
    if (LOCK_RE.test(clause)) return false;
  }

  for (const clause of clauses) {
    if (QUESTION_GO_RE.test(clause)) continue;
    const cleaned = clause.replace(MASK_NON_GO_RE, '');
    if (POSITIVE_GO_RE.test(cleaned)) return true;
  }
  return false;
}

function readFullUserContentIfTruncated(rawTranscriptPath, stepIndex) {
  if (!rawTranscriptPath || !Number.isInteger(stepIndex)) return '';
  let fd;
  try {
    if (!fs.existsSync(rawTranscriptPath)) return '';
    const stat = fs.statSync(rawTranscriptPath);
    if (!stat.isFile() || stat.size <= 0) return '';
    fd = fs.openSync(rawTranscriptPath, 'r');
    let offset = stat.size;
    let totalRead = 0;
    let carry = Buffer.alloc(0);

    while (offset > 0 && totalRead < MAX_BRANCH_SCAN_BYTES) {
      const chunkSize = Math.min(TAIL_CHUNK_BYTES, offset, MAX_BRANCH_SCAN_BYTES - totalRead);
      const start = offset - chunkSize;
      const buf = Buffer.allocUnsafe(chunkSize);
      fs.readSync(fd, buf, 0, chunkSize, start);
      totalRead += chunkSize;
      offset = start;

      const combined = carry.length > 0 ? Buffer.concat([buf, carry]) : buf;
      let lineEnd = combined.length;

      for (let i = combined.length - 1; i >= 0; i--) {
        if (combined[i] === 0x0a) {
          const lineStr = combined.subarray(i + 1, lineEnd).toString('utf8').replace(/\r$/, '').trim();
          lineEnd = i;
          if (!lineStr) continue;
          try {
            const parsed = JSON.parse(lineStr);
            if (parsed?.type === 'USER_INPUT' && parsed.step_index === stepIndex) {
              return typeof parsed.content === 'string' ? parsed.content : '';
            }
          } catch {}
        }
      }
      if (offset === 0) {
        const lineStr = combined.subarray(0, lineEnd).toString('utf8').replace(/\r$/, '').trim();
        if (lineStr) {
          try {
            const parsed = JSON.parse(lineStr);
            if (parsed?.type === 'USER_INPUT' && parsed.step_index === stepIndex) {
              return typeof parsed.content === 'string' ? parsed.content : '';
            }
          } catch {}
        }
        carry = Buffer.alloc(0);
      } else {
        carry = Buffer.from(combined.subarray(0, lineEnd));
      }
    }
    return '';
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function isGoCommandWithContext(lastUserInput, turnInfo, rawTranscriptPath, requireFreshTurn = false) {
  const hasAskCardInInput = /@\[MCP App:\s*ask_card\b/i.test(String(lastUserInput || ''));
  const hasAskCardInTurn = /@\[MCP App:\s*ask_card\b/i.test(String(turnInfo?.lastUserContent || ''));
  if (!hasAskCardInInput && !hasAskCardInTurn) {
    return isGoCommand(lastUserInput);
  }
  if (!turnInfo || !turnInfo.lastUserContent) return false;
  if (requireFreshTurn && turnInfo.hasPlannerResponse) return false;

  let fullContent = turnInfo.lastUserContent;
  if (turnInfo.lastUserTruncated && rawTranscriptPath) {
    const recovered = readFullUserContentIfTruncated(rawTranscriptPath, turnInfo.lastUserStepIndex);
    if (recovered) fullContent = recovered;
  }

  const parsed = extractAttachedAskCardPayload(fullContent);
  if (!parsed.hasAskCard) {
    return !hasAskCardInInput && isGoCommand(lastUserInput);
  }

  // Verify the transcript USER_INPUT actually belongs to the current user turn
  if (hasAskCardInInput) {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const inputNote = norm(extractAttachedAskCardPayload(lastUserInput).userNote);
    const transcriptNote = norm(parsed.userNote);
    if (inputNote !== transcriptNote) {
      return false;
    }
  }

  const combined = [parsed.userNote, parsed.cardAnswersText].filter(Boolean).join('\n').trim();
  return isGoCommand(combined);
}

function isNonMetaDirectApiInvocation(cmd, scriptName, defaultSubcmd = 'ask') {
  const segs = findScriptInvocationSegments(cmd, scriptName);
  if (segs.length === 0) return false;
  const escaped = scriptName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const subcmdRe = new RegExp(`(?:${escaped})["']?\\s+["']?([a-zA-Z][a-zA-Z0-9_-]*)["']?`, 'i');
  for (const seg of segs) {
    const m = subcmdRe.exec(seg);
    const subcmd = (m ? m[1] : defaultSubcmd).toLowerCase();
    if (!DIRECT_API_META_SUBCMDS.has(subcmd)) {
      return true;
    }
  }
  return false;
}

function extractNudgeExecutedScriptPaths(cmd, defaultCwd = '') {
  if (!cmd) return [];
  const cleaned = stripPowerShellHereStrings(cmd);
  const inspectCmdRe = /^\s*(?:Select-String|Get-Content|Get-ChildItem|Test-Path|Get-Process|rg|grep|findstr|echo|Write-Host|Write-Output|cat|type|dir|ls|pwd)\b/i;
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
      let prevFlag = '';
      for (let k = idx + 1; k < tokens.length; k++) {
        const tok = tokens[k];
        if (tok === '-c' || tok === '-e' || tok === '--eval' || /^-c(?:ommand)?$/i.test(tok)) {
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
    const resolved = path.isAbsolute(candidate)
      ? candidate
      : (currentCwd ? path.resolve(currentCwd, candidate) : '');
    if (resolved && !paths.includes(resolved)) {
      paths.push(resolved);
    }
  }
  return paths;
}

function isScriptLocalLlmNudge(scriptPath, allowSiblingDepth = 1) {
  if (isSelfParserPath(scriptPath)) return false;
  const text = safeReadScriptHead(scriptPath);
  if (!text) return false;

  const codeSkeleton = stripCodeStringLiterals(text);
  const hasHttpClient = /\b(?:urllib\.request\.(?:urlopen|Request)|requests\.(?:post|get|Session)|httpx\.|aiohttp|fetch|OpenAI|Invoke-RestMethod|Invoke-WebRequest|ollama\.(?:chat|generate))\b/i.test(codeSkeleton);
  const hasInferEndpoint = /\/v1\/(?:chat\/)?completions\b|\/api\/(?:chat|generate)\b/i.test(text);
  const hasDirectLocalInferUrl = /https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0)(?::(?:\d{2,5}|\{[^}\r\n]+\}))?\/(?:v1\/(?:chat\/)?completions|api\/(?:chat|generate))\b/i.test(text);
  const hasLocalHostBinding = /(?:^|[\s=:(,"'])https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0)\b|\b(?:HOST|LOCAL_HOST|SERVER_HOST|BASE_URL|API_BASE)\s*=\s*f?["'][^"'\r\n]*(?:127\.0\.0\.1|localhost|0\.0\.0\.0)\b/im.test(text);
  const hasOllamaSdkCall = /\bollama\.(?:chat|generate)\s*\(/i.test(codeSkeleton);
  if (hasOllamaSdkCall || (hasHttpClient && (hasDirectLocalInferUrl || (hasInferEndpoint && hasLocalHostBinding)))) {
    return true;
  }

  const hasProcLaunch = /\b(?:subprocess\.(?:Popen|run|check_output|call)|spawn|execFile|Start-Process)\b/i.test(codeSkeleton);
  const hasCliRunner = /\b(?:llama-cli|llama-completion|llama-mtmd-cli)(?:\.exe)?\b|\bollama(?:\.exe)?["']?\s*,\s*["']run["']|\bollama\s+run\b/i.test(text);
  if (hasProcLaunch && hasCliRunner) return true;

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
      if (isScriptLocalLlmNudge(siblingPath, allowSiblingDepth - 1)) return true;
    }
  }
  return false;
}

function isLocalModelCommand(cmd, defaultCwd = '') {
  if (!cmd) return false;
  const cleaned = stripPowerShellHereStrings(cmd);
  const inspectCmdRe = /^\s*(?:Select-String|Get-Content|Get-ChildItem|Test-Path|Get-Process|rg|grep|findstr|echo|Write-Host|Write-Output|cat|type|dir|ls|pwd)\b/i;

  const varMap = new Map();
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

    const inv = unwrapCommandInvocation(expanded);
    if (inv) {
      const { exe, exeBase, args } = inv;
      if ((exeBase === 'ollama' || exeBase === 'ollama.exe') && String(args[0] || '').toLowerCase() === 'run' && args[1]) {
        return true;
      }
      if (['llama-cli', 'llama-cli.exe', 'llama-completion', 'llama-completion.exe', 'llama-mtmd-cli', 'llama-mtmd-cli.exe'].includes(exeBase)) {
        return true;
      }
      if ((exeBase === 'llama-server' || exeBase === 'llama-server.exe') && args.some((a) => a === '-m' || a === '--model' || /^--?model=/.test(a))) {
        return true;
      }
      if (/^启动-.*\.bat$/i.test(exeBase) && /(?:Qwen|Gemma|GLM|本地部署)/i.test(exe)) {
        return true;
      }

      const cliSegs = findScriptInvocationSegments(expanded, LOCAL_LLM_CLI_SCRIPTS);
      if (cliSegs.length > 0) {
        const matchedScript = LOCAL_LLM_CLI_SCRIPTS.find((sc) => expanded.toLowerCase().includes(sc)) || LOCAL_LLM_CLI_SCRIPTS[0];
        const escaped = matchedScript.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const subRe = new RegExp(`(?:${escaped})["']?\\s+["']?([a-zA-Z][a-zA-Z0-9_-]*)["']?`, 'i');
        const m = subRe.exec(cliSegs[0]);
        const sub = (m ? m[1] : 'ask').toLowerCase();
        if (!LOCAL_LLM_META_SUBCMDS.has(sub)) return true;
        continue;
      }

      const localUrlRe = /https?:\/\/(?:127\.0\.0\.1|localhost):(?:18080|18089|11434|1234)\/(?:v1\/(?:chat\/)?completions|api\/(?:chat|generate))\b/i;
      if (['curl', 'curl.exe', 'invoke-restmethod', 'invoke-webrequest', 'irm', 'iwr', 'http', 'xh'].includes(exeBase)) {
        if (localUrlRe.test(expanded)) return true;
      } else if (/^(?:python(?:\d+(?:\.\d+)*)?|py|node|pwsh|powershell)(?:\.exe)?$/i.test(exeBase)) {
        const inlineFlagIdx = args.findIndex((a) => /^(?:-c|-e|--eval|-command)$/i.test(a));
        if (inlineFlagIdx !== -1 && inlineFlagIdx + 1 < args.length) {
          const inlineCode = args[inlineFlagIdx + 1];
          const inlineSkeleton = stripCodeStringLiterals(inlineCode);
          const hasClientCall = /\b(?:urllib\.request\.(?:urlopen|Request)|requests\.(?:post|get|Session)|httpx\.|aiohttp|fetch|OpenAI|Invoke-RestMethod|Invoke-WebRequest|ollama\.(?:chat|generate))\b/i.test(inlineSkeleton);
          if (localUrlRe.test(inlineCode) && hasClientCall) return true;
        }
      }
    }
  }

  for (const sp of extractNudgeExecutedScriptPaths(cmd, defaultCwd)) {
    if (isScriptLocalLlmNudge(sp, 1)) return true;
  }
  return false;
}

function classifyBranchTool(tc) {
  if (!tc || typeof tc !== 'object') return '';
  const name = String(tc.name || '');
  const args = tc.args && typeof tc.args === 'object' ? tc.args : {};

  if (name === 'invoke_subagent' || name === 'run_workflow') {
    return '并发子代理';
  }
  if (name === 'swarm') {
    const swarmAction = String(args.action || '').trim().toLowerCase();
    return (swarmAction === 'add' || swarmAction === 'model') ? 'Swarm 内置池' : '';
  }
  if (name === 'call_mcp_tool' && String(args.ServerName || '').includes('tri-review')) {
    return '三方联审';
  }
  const mcpServerLower = name === 'call_mcp_tool' ? String(args.ServerName || '').toLowerCase() : '';
  const isLegalMcp =
    mcpServerLower.includes('yuandian') ||
    mcpServerLower.includes('deli-legal') ||
    /^mcp_(?:yuandian|deli)[-_]legal_/i.test(name);
  if (isLegalMcp) {
    const mcpTool = name === 'call_mcp_tool'
      ? String(args.ToolName || '').trim()
      : name.replace(/^mcp_(?:yuandian|deli)[-_]legal_/i, '');
    if (!/list_tools|tools\/list|get_user_balance|balance/i.test(mcpTool)) {
      return '法律库检索';
    }
    return '';
  }
  if (name === 'run_command') {
    if (args.IsDaemon === true || args.IsDaemon === 'true') return '';
    const cmd = String(args.CommandLine || '');
    if (isActualScriptInvocation(cmd, 'relay_coder.py')) return '外部编程';
    if (isActualScriptInvocation(cmd, 'astra_peer_review.py')) return '异构复审';
    if (isActualScriptInvocation(cmd, 'gemini_offload.py')) return 'Gemini 分流';
    if (isNonMetaDirectApiInvocation(cmd, 'claude_relay_client.py')) return 'Claude 中转 API';
    if (isNonMetaDirectApiInvocation(cmd, 'chem_public_review.py')) return '化学教研二审';
    if (isNonMetaDirectApiInvocation(cmd, 'legal_astra_consult.py')) return '法律脱敏外脑';
    if (isNonMetaDirectApiInvocation(cmd, 'gpt_relay_client.py')) return 'GPT 直连 API';
    if (isNonMetaDirectApiInvocation(cmd, 'deepseek_client.py')) return 'DeepSeek 直连 API';
    if (isNonMetaDirectApiInvocation(cmd, 'glm_client.py')) return 'GLM 直连 API';
    if (isNonMetaDirectApiInvocation(cmd, 'minimax_client.py')) return 'MiniMax 直连 API';
    if (isNonMetaDirectApiInvocation(cmd, 'bailian_client.py')) return '百炼 Qwen API';
    if (isNonMetaDirectApiInvocation(cmd, 'legal_db_client.py', 'status')) return '法律库检索';
    const legalLauncherSegs = findScriptInvocationSegments(cmd, ['yuandian_mcp_launcher.py', 'deli_mcp_launcher.py']);
    if (legalLauncherSegs.some((seg) => !/--(?:check|probe)\b/i.test(seg))) {
      return '法律库检索';
    }
    if (isActualScriptInvocation(cmd, ['handoff.py', 'conv_handoff.py', 'spawn_conv.py'])) return '跨窗接力';
    if (isActualScriptInvocation(cmd, 'gate3_blind_review.py')) return '试卷多模型质检';
    if (isActualScriptInvocation(cmd, 'run_paper_qa.py')) {
      const isFormatOnlyNoVision = /--mode(?:=|\s+)format-only\b/i.test(cmd) && !/--vision-review\b/i.test(cmd);
      if (!isFormatOnlyNoVision) return '试卷多模型质检';
    }
    if (isActualScriptInvocation(cmd, 'gate2_render_pages.py') && /--vision-review\b/i.test(cmd)) {
      return '试卷视觉审版';
    }
    if (isLocalModelCommand(cmd, String(args.Cwd || ''))) {
      return '本地模型';
    }
  }
  return '';
}

function isBlockedOrFailedGeneric(genericStep) {
  if (!genericStep || typeof genericStep !== 'object') return false;
  const rawStatus = String(genericStep.status || '').trim().toUpperCase();
  if (FAILED_GENERIC_STATUSES.has(rawStatus) || Boolean(genericStep.error)) return true;
  const content = String(genericStep.content || '');
  return /(?:denied|blocked|rejected|explicit-go-guard|Encountered error in tool execution)/i.test(content);
}

function isBackgroundRunningGeneric(genericStep) {
  if (!genericStep || typeof genericStep !== 'object' || isBlockedOrFailedGeneric(genericStep)) return false;
  const rawStatus = String(genericStep.status || '').trim().toUpperCase();
  if (rawStatus === 'RUNNING') return true;
  return /Tool is running as a background task with task id:/i.test(String(genericStep.content || ''));
}

function isTimelineToolName(toolName) {
  const name = String(toolName || '');
  return name.includes('open_timeline') || name.includes('show_timeline_card');
}

function isNoToolPlannerResponse(entry) {
  return Boolean(entry && entry.type === 'PLANNER_RESPONSE' && (!Array.isArray(entry.tool_calls) || entry.tool_calls.length === 0));
}

function isHookInjectedSystemMessage(entry) {
  if (!entry || entry.type !== 'SYSTEM_MESSAGE') return false;
  const content = String(entry.content || '');
  const withoutPreamble = content.replace(/^\s*The following is a <SYSTEM_MESSAGE>[^\r\n]*\r?\n+/i, '').trimStart();
  const body = withoutPreamble.replace(/^<SYSTEM_MESSAGE>\s*/i, '').trimStart();
  return /^The following system message was injected by a\s+[A-Za-z0-9_]+\s+hook:/i.test(body);
}

function classifyAsyncYieldTool(tc, genericStep) {
  if (!tc || typeof tc !== 'object') return '';
  if (!genericStep || isBlockedOrFailedGeneric(genericStep)) return '';
  const name = String(tc.name || '');
  const args = tc.args && typeof tc.args === 'object' ? tc.args : {};

  if (name === 'invoke_subagent') {
    if (!isCompletedSuccessGeneric(genericStep) && !isBackgroundRunningGeneric(genericStep)) return '';
    return classifyBranchTool(tc) || '并发子代理';
  }
  if (name === 'swarm') {
    const swarmAction = String(args.action || '').trim().toLowerCase();
    if (swarmAction !== 'add' && swarmAction !== 'model') return '';
    if (!isCompletedSuccessGeneric(genericStep) && !isBackgroundRunningGeneric(genericStep)) return '';
    return classifyBranchTool(tc) || 'Swarm 内置池';
  }
  if (name === 'run_workflow') {
    return isBackgroundRunningGeneric(genericStep) ? (classifyBranchTool(tc) || '并发子代理') : '';
  }
  if (name === 'call_mcp_tool' && String(args.ServerName || '').includes('tri-review')) {
    const mcpTool = String(args.ToolName || '').trim();
    if (mcpTool && SYNC_TRI_REVIEW_TOOLS.has(mcpTool)) return '';
    if (!isCompletedSuccessGeneric(genericStep) && !isBackgroundRunningGeneric(genericStep)) return '';
    return classifyBranchTool(tc) || '三方联审';
  }
  if (name === 'run_command') {
    if (args.IsDaemon === true || args.IsDaemon === 'true') return '';
    if (isBackgroundRunningGeneric(genericStep)) {
      return classifyBranchTool(tc) || '后台任务';
    }
    return '';
  }
  return '';
}

function isCompletedSuccessGeneric(genericStep) {
  if (!genericStep || typeof genericStep !== 'object') return false;
  if (isBlockedOrFailedGeneric(genericStep)) return false;
  const content = String(genericStep.content || '');
  if (/Tool is running as a background task with task id:/i.test(content)) return false;
  const rawStatus = String(genericStep.status || '').trim();
  if (rawStatus) {
    return SUCCESS_GENERIC_STATUSES.has(rawStatus.toUpperCase());
  }
  return /^Completed At:/m.test(content) || /\bPlan mode is off\b/i.test(content);
}

function classifyExecTool(tc, genericStep) {
  if (!tc || typeof tc !== 'object') return '';
  if (!genericStep || isBlockedOrFailedGeneric(genericStep)) return '';
  const name = String(tc.name || '');
  const args = tc.args && typeof tc.args === 'object' ? tc.args : {};

  if (name === 'write_file' || name === 'edit_file') {
    return isCompletedSuccessGeneric(genericStep) ? '文件落盘' : '';
  }
  if (name === 'call_mcp_tool' && String(args.ToolName || '') === 'apply_edits') {
    return isCompletedSuccessGeneric(genericStep) ? '文件落盘' : '';
  }
  if (name === 'exit_plan_mode') {
    return isCompletedSuccessGeneric(genericStep) ? '进入执行' : '';
  }
  if (name === 'run_command') {
    if (args.IsDaemon === true || args.IsDaemon === 'true') return '';
    if (isBackgroundRunningGeneric(genericStep)) {
      return '后台任务';
    }
  }
  return '';
}

function detectTurnBranchInfo(rawTranscriptPath) {
  const empty = {
    branchLabel: '',
    execLabel: '',
    latestStepAsyncYieldLabel: '',
    hasVisibleCardInTurn: false,
    hasSwallowedCardInTurn: false,
    lastUserStepIndex: null,
    lastUserContent: '',
    lastUserTruncated: false,
    hasPlannerResponse: false,
    hasExitedPlanMode: false,
    openTimelineAfterPlanExit: false
  };
  const transcriptPath = resolveCompactTranscriptPath(rawTranscriptPath);
  if (!transcriptPath) return empty;

  let fd;
  try {
    if (!fs.existsSync(transcriptPath)) return empty;
    const stat = fs.statSync(transcriptPath);
    if (!stat.isFile() || stat.size <= 0) return empty;

    fd = fs.openSync(transcriptPath, 'r');
    let offset = stat.size;
    let totalRead = 0;
    let carry = Buffer.alloc(0);
    let foundUserInput = false;
    let lastUserStepIndex = null;
    let lastUserContent = '';
    let lastUserTruncated = false;
    const turnEntriesReversed = [];

    while (offset > 0 && totalRead < MAX_BRANCH_SCAN_BYTES && !foundUserInput) {
      const chunkSize = Math.min(TAIL_CHUNK_BYTES, offset, MAX_BRANCH_SCAN_BYTES - totalRead);
      const start = offset - chunkSize;
      const buf = Buffer.allocUnsafe(chunkSize);
      fs.readSync(fd, buf, 0, chunkSize, start);
      totalRead += chunkSize;
      offset = start;

      const combined = carry.length > 0 ? Buffer.concat([buf, carry]) : buf;
      let lineEnd = combined.length;

      for (let i = combined.length - 1; i >= 0; i--) {
        if (combined[i] === 0x0a) {
          const lineSlice = combined.subarray(i + 1, lineEnd);
          lineEnd = i;
          const lineStr = lineSlice.toString('utf8').replace(/\r$/, '').trim();
          if (!lineStr) continue;
          let parsed;
          try {
            parsed = JSON.parse(lineStr);
          } catch {
            return empty;
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return empty;
          }
          if (parsed.type === 'USER_INPUT') {
            foundUserInput = true;
            lastUserStepIndex = Number.isInteger(parsed.step_index) ? parsed.step_index : null;
            lastUserContent = typeof parsed.content === 'string' ? parsed.content : '';
            lastUserTruncated = Array.isArray(parsed.truncated_fields) && parsed.truncated_fields.includes('content');
            break;
          }
          turnEntriesReversed.push(parsed);
        }
      }

      if (foundUserInput) break;

      if (offset === 0) {
        const firstSlice = combined.subarray(0, lineEnd);
        const lineStr = firstSlice.toString('utf8').replace(/\r$/, '').trim();
        if (lineStr) {
          let parsed;
          try {
            parsed = JSON.parse(lineStr);
          } catch {
            return empty;
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return empty;
          }
          if (parsed.type === 'USER_INPUT') {
            foundUserInput = true;
            lastUserStepIndex = Number.isInteger(parsed.step_index) ? parsed.step_index : null;
            lastUserContent = typeof parsed.content === 'string' ? parsed.content : '';
            lastUserTruncated = Array.isArray(parsed.truncated_fields) && parsed.truncated_fields.includes('content');
          } else {
            turnEntriesReversed.push(parsed);
          }
        }
        carry = Buffer.alloc(0);
      } else {
        carry = Buffer.from(combined.subarray(0, lineEnd));
      }
    }

    if (!foundUserInput) return empty;

    const turnEntries = turnEntriesReversed.reverse();
    let lastPlannerIdx = -1;
    for (let i = turnEntries.length - 1; i >= 0; i--) {
      if (turnEntries[i].type === 'PLANNER_RESPONSE') {
        lastPlannerIdx = i;
        break;
      }
    }
    let hasNonHookSysMsgAfterLastPlanner = false;
    if (lastPlannerIdx >= 0) {
      for (let j = lastPlannerIdx + 1; j < turnEntries.length; j++) {
        if (turnEntries[j].type === 'SYSTEM_MESSAGE' && !isHookInjectedSystemMessage(turnEntries[j])) {
          hasNonHookSysMsgAfterLastPlanner = true;
          break;
        }
      }
    }

    let branchLabel = '';
    let execLabel = '';
    let latestStepAsyncYieldLabel = '';
    let hasVisibleCardInTurn = false;
    let hasSwallowedCardInTurn = false;
    let hasPlannerResponse = false;
    let hasExitedPlanMode = false;
    let openTimelineAfterPlanExit = false;

    for (let i = 0; i < turnEntries.length; i++) {
      const entry = turnEntries[i];
      if (entry.type !== 'PLANNER_RESPONSE') continue;
      hasPlannerResponse = true;
      if (!Array.isArray(entry.tool_calls) || entry.tool_calls.length === 0) continue;

      const generics = [];
      let k = i + 1;
      while (k < turnEntries.length && generics.length < entry.tool_calls.length) {
        const nextEntry = turnEntries[k];
        if (nextEntry.type === 'GENERIC') {
          generics.push(nextEntry);
          k++;
          continue;
        }
        if (isHookInjectedSystemMessage(nextEntry)) {
          k++;
          continue;
        }
        break;
      }
      generics.sort((a, b) => (a.step_index ?? 0) - (b.step_index ?? 0));
      const allGenericsPresent = generics.length === entry.tool_calls.length;

      let hasSuccessShowCardInStep = false;
      for (let t = 0; t < entry.tool_calls.length; t++) {
        const tc = entry.tool_calls[t];
        const tcName = String(tc?.name || '');
        if (!branchLabel && !isBlockedOrFailedGeneric(generics[t])) {
          const bLabel = classifyBranchTool(tc);
          if (bLabel) branchLabel = bLabel;
        }
        if (!execLabel) {
          const eLabel = classifyExecTool(tc, generics[t]);
          if (eLabel) execLabel = eLabel;
        }
        if (i === lastPlannerIdx && !hasNonHookSysMsgAfterLastPlanner && allGenericsPresent) {
          const aLabel = classifyAsyncYieldTool(tc, generics[t]);
          if (aLabel) {
            if (!latestStepAsyncYieldLabel || (latestStepAsyncYieldLabel === '后台任务' && aLabel !== '后台任务')) {
              latestStepAsyncYieldLabel = aLabel;
            }
          }
        }
        if (tcName.includes('show_timeline_card') && isCompletedSuccessGeneric(generics[t])) {
          hasSuccessShowCardInStep = true;
        }
        if (tcName === 'exit_plan_mode' && isCompletedSuccessGeneric(generics[t])) {
          hasExitedPlanMode = true;
        } else if (
          hasExitedPlanMode &&
          tcName.includes('open_timeline') &&
          isCompletedSuccessGeneric(generics[t])
        ) {
          openTimelineAfterPlanExit = true;
        }
      }

      if (hasSuccessShowCardInStep) {
        const onlyTimelineTools = entry.tool_calls.every((tc) => isTimelineToolName(tc?.name));
        let nextPlanner = null;
        for (let j = i + 1; j < turnEntries.length; j++) {
          if (turnEntries[j].type === 'PLANNER_RESPONSE') {
            nextPlanner = turnEntries[j];
            break;
          }
        }
        if (onlyTimelineTools && (!nextPlanner || isNoToolPlannerResponse(nextPlanner))) {
          hasVisibleCardInTurn = true;
        } else {
          hasSwallowedCardInTurn = true;
        }
      }
    }

    return {
      branchLabel,
      execLabel,
      latestStepAsyncYieldLabel,
      hasVisibleCardInTurn,
      hasSwallowedCardInTurn,
      lastUserStepIndex,
      lastUserContent,
      lastUserTruncated,
      hasPlannerResponse,
      hasExitedPlanMode,
      openTimelineAfterPlanExit
    };
  } catch {
    return empty;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function buildGoPrompt(convId, panelVisible = false) {
  if (panelVisible) {
    return `[agy-timeline] 本会话已收到开工指令进入执行态。请在本轮首步立即并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "go_command"}）刷新右侧「协作时间线」分屏面板，无需向用户询问，也不必再输出旧版文本胶囊链接。`;
  }
  return `[agy-timeline] 本会话已收到开工指令进入执行态。请在本轮首步立即并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "go_command"}）打开右侧「协作时间线」分屏面板并写入交接队列（本步仅开右侧面板，暂不发送聊天区进度卡），无需向用户询问，也不必再输出旧版文本胶囊链接。`;
}

function buildBranchPrompt(convId, label, panelVisible = false) {
  if (panelVisible) {
    return `[agy-timeline] 本轮已派出多路协作（${label}）。请在本步立即并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "branch:${label}"}）刷新右侧「协作时间线」分屏面板，无需向用户询问，也不必再输出旧版文本胶囊链接。`;
  }
  return `[agy-timeline] 本轮已派出多路协作（${label}）。请在本步立即并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "branch:${label}"}）打开右侧「协作时间线」分屏面板并写入交接队列（本步仅开右侧面板，暂不发送聊天区进度卡），无需向用户询问，也不必再输出旧版文本胶囊链接。`;
}

function buildExecPrompt(convId, label, panelVisible = false) {
  if (panelVisible) {
    return `[agy-timeline] 本轮已进入实质执行（${label}）。请在本步立即并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "exec:${label}"}）刷新右侧「协作时间线」分屏面板，无需向用户询问，也不必再输出旧版文本胶囊链接。`;
  }
  return `[agy-timeline] 本轮已进入实质执行（${label}）。请在本步立即并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "exec:${label}"}）打开右侧「协作时间线」分屏面板并写入交接队列（本步仅开右侧面板，暂不发送聊天区进度卡），无需向用户询问，也不必再输出旧版文本胶囊链接。`;
}

function buildExecRetryPrompt(convId, label) {
  return `[agy-timeline] 本会话已切入执行态（${label}），检测到右侧「协作时间线」面板尚未锁定展示本对话。请在本步立即并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "exec_retry:${label}"}）补拉右侧分屏面板（无需重复渲染聊天区进度卡，也无需向用户询问或输出旧版文本胶囊链接）。`;
}

function buildAsyncYieldCardPrompt(convId, label, includeOpenTimeline = false) {
  if (includeOpenTimeline) {
    return `[agy-timeline] 本轮已派出异步任务（${label}）并进入等待停顿点，检测到右侧「协作时间线」尚未展示本对话。请在本步先输出 1 句简短中文播报正文，再仅并行调用 MCP 工具 open_timeline（参数：{"conversationId": "${convId}", "reason": "async_yield:${label}"}）与 show_timeline_card（参数：{"conversationId": "${convId}", "reason": "async_yield:${label}"}），严禁同批夹带其他工具；工具返回后用 1 句简短中文说明正在等待后台唤醒并立即停止调用工具（不要继续发起工具调用，防止进度卡被客户端折进折叠条），也无需向用户询问或输出旧版文本胶囊链接。`;
  }
  return `[agy-timeline] 本轮已派出异步任务（${label}）并进入等待停顿点，检测到右侧「协作时间线」尚未展示本对话。请在本步先输出 1 句简短中文播报正文，再仅单独调用 MCP 工具 show_timeline_card（参数：{"conversationId": "${convId}", "reason": "async_yield:${label}"}），严禁同批夹带其他工具；工具返回后用 1 句简短中文说明正在等待后台唤醒并立即停止调用工具（不要继续发起工具调用，防止进度卡被客户端折进折叠条），也无需向用户询问或输出旧版文本胶囊链接。`;
}

function canTriggerAsyncYieldCard(st, turnInfo, panelVisible) {
  if (panelVisible) return false;
  if (!turnInfo || !turnInfo.latestStepAsyncYieldLabel) return false;
  if (turnInfo.hasVisibleCardInTurn) return false;
  if (Number(st?.cardYieldAttempts || 0) >= MAX_CARD_YIELD_ATTEMPTS) return false;
  if (Number(st?.cardShownAt) > 0 && !turnInfo.hasSwallowedCardInTurn) return false;
  return true;
}

function canRetryOpenInExecMode(st, turnInfo, panelVisible) {
  if (!st || typeof st !== 'object') return false;
  if (panelVisible) return false;
  if (st.openedInPlanMode !== true) return false;
  if (st.openedInExecMode === true || Number(st.execRetrySettledAt) > 0) return false;
  if (Number(st.execRetryAttempts || 0) >= MAX_EXEC_RETRY_ATTEMPTS) return false;
  if (!turnInfo || !turnInfo.hasExitedPlanMode || turnInfo.openTimelineAfterPlanExit) return false;
  return true;
}

function buildInjectResult(prompt) {
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: prompt
        }
      }
    ]
  };
}

function hasToolError(payload) {
  if (payload?.toolResult?.isError === true) return true;
  const errVal = payload?.error;
  if (!errVal) return false;
  const errStr = typeof errVal === 'string' ? errVal.trim() : JSON.stringify(errVal);
  if (!errStr) return false;
  return /(?:denied|rejected|declined|canceled|cancelled|permission|blocked|aborted|error|failed)/i.test(errStr) || errStr.length > 0;
}

async function main() {
  const raw = await readStdin();
  if (!raw || !raw.trim()) {
    process.stdout.write('{}\n');
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    process.stdout.write('{}\n');
    return;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    process.stdout.write('{}\n');
    return;
  }

  const autoNudgeEnabled = String(process.env.AGY_TIMELINE_ENABLE_AUTO_NUDGE || '').trim() === '1';
  const convId = String(payload.conversationId ?? payload.conversation_id ?? '').trim();
  const statePaths = getStatePaths(convId);
  if (!statePaths) {
    process.stdout.write('{}\n');
    return;
  }

  const hookEvent = String(payload.hookEventName ?? payload.hook_event_name ?? '');
  const transcriptPath = payload.transcriptPath ?? payload.transcript_path ?? '';

  if (hookEvent === 'PostToolUse') {
    if (!autoNudgeEnabled) {
      process.stdout.write('{}\n');
      return;
    }
    if (typeof transcriptPath === 'string' && transcriptPath.trim()) {
      const sessionCheck = detectSubagentSession(transcriptPath);
      if (sessionCheck.isSubagent || sessionCheck.malformed) {
        process.stdout.write('{}\n');
        return;
      }
    }
    const toolName = String(
      payload?.toolCall?.name ?? payload?.toolName ?? payload?.tool_name ?? ''
    ).trim();
    const isOpenTimeline = toolName.includes('open_timeline');
    const isShowCard = toolName.includes('show_timeline_card');
    if ((!isOpenTimeline && !isShowCard) || hasToolError(payload)) {
      process.stdout.write('{}\n');
      return;
    }
    const postTurnInfo =
      typeof transcriptPath === 'string' && transcriptPath.trim()
        ? detectTurnBranchInfo(transcriptPath)
        : null;
    await withNudgeLock(statePaths.statesDir, statePaths.stateFile, () => {
      const existing = readNudgeState(statePaths.stateFile) || {};
      const now = Date.now();
      const next = {
        ...existing,
        lastUpdatedAt: now
      };
      const inExecNow = Boolean(postTurnInfo?.hasExitedPlanMode) || Number(existing.execRetryAttempts || 0) > 0;
      if (isOpenTimeline) {
        const hasOpenedAt = Number(existing.openedAt) > 0;
        next.openedAt = hasOpenedAt ? existing.openedAt : now;
        next.openedTool = hasOpenedAt && existing.openedTool ? existing.openedTool : toolName;
        if (inExecNow) {
          next.openedInPlanMode = false;
          next.openedInExecMode = true;
          next.execRetrySettledAt = Number(existing.execRetrySettledAt) > 0 ? existing.execRetrySettledAt : now;
        } else if (!existing.openedInExecMode && !existing.execRetrySettledAt) {
          next.openedInPlanMode = true;
        }
      }
      if (isShowCard) {
        const hasCardShownAt = Number(existing.cardShownAt) > 0;
        next.cardShownAt = hasCardShownAt ? existing.cardShownAt : now;
        next.cardTool = hasCardShownAt && existing.cardTool ? existing.cardTool : toolName;
      }
      writeNudgeStateAtomic(statePaths.statesDir, statePaths.stateFile, next);
    });
    process.stdout.write('{}\n');
    return;
  }

  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) {
    process.stdout.write('{}\n');
    return;
  }
  const sessionCheck = detectSubagentSession(transcriptPath);
  if (sessionCheck.isSubagent || sessionCheck.malformed) {
    process.stdout.write('{}\n');
    return;
  }
  if (hookEvent !== 'PreInvocation') {
    process.stdout.write('{}\n');
    return;
  }

  const rawInvNum = payload.invocationNum ?? payload.invocation_num;
  let invocationNum = NaN;
  if (rawInvNum === undefined || rawInvNum === null) {
    invocationNum = 0;
  } else if (typeof rawInvNum === 'number') {
    invocationNum = Number.isInteger(rawInvNum) && rawInvNum >= 0 ? rawInvNum : NaN;
  } else if (typeof rawInvNum === 'string') {
    const trimmedInvNum = rawInvNum.trim();
    if (/^\d+$/.test(trimmedInvNum)) {
      const parsedInvNum = Number(trimmedInvNum);
      invocationNum = Number.isSafeInteger(parsedInvNum) ? parsedInvNum : NaN;
    }
  }
  if (!Number.isInteger(invocationNum) || invocationNum < 0) {
    process.stdout.write('{}\n');
    return;
  }

  const rawLastUserInput = payload.lastUserInput ?? payload.last_user_input;
  const lastUserInput = typeof rawLastUserInput === 'string' ? rawLastUserInput : '';

  if (invocationNum === 0) {
    const isBg = isBackgroundAutoPrompt(lastUserInput);
    if (isBg) {
      process.stdout.write('{}\n');
      return;
    }
    if (lastUserInput.trim().length > 0) {
      recordActiveConversation(statePaths.baseDir, convId, 'user_input');
    }
    if (!autoNudgeEnabled) {
      process.stdout.write('{}\n');
      return;
    }
    const hasAskCardAttach = /@\[MCP App:\s*ask_card\b/i.test(lastUserInput);
    let turnInfo = null;
    let goMatched = false;
    if (hasAskCardAttach) {
      turnInfo = detectTurnBranchInfo(transcriptPath);
      goMatched = isGoCommandWithContext(lastUserInput, turnInfo, transcriptPath, true);
    } else {
      goMatched = isGoCommand(lastUserInput);
    }
    if (!goMatched) {
      process.stdout.write('{}\n');
      return;
    }
    if (!turnInfo) {
      turnInfo = detectTurnBranchInfo(transcriptPath);
    }
    const panelVisible = isConvVisibleInBridge(statePaths.baseDir, convId);
    const claimedPrompt = await withNudgeLock(statePaths.statesDir, statePaths.stateFile, () => {
      const fresh = readNudgeState(statePaths.stateFile);
      if (isStateSettled(fresh)) {
        if (canRetryOpenInExecMode(fresh, turnInfo, panelVisible)) {
          const retryLabel = turnInfo.branchLabel || turnInfo.execLabel || '进入执行';
          const promptText = buildExecRetryPrompt(convId, retryLabel);
          const wrote = writeNudgeStateAtomic(statePaths.statesDir, statePaths.stateFile, {
            ...fresh,
            execRetryAttempts: Number(fresh.execRetryAttempts || 0) + 1,
            reason: `exec_retry:${retryLabel}`,
            lastExecRetryAt: Date.now(),
            lastUserStepIndex: turnInfo.lastUserStepIndex,
            lastNudgedAt: Date.now()
          });
          return wrote ? promptText : null;
        }
        return null;
      }
      const nextAttempts = Number(fresh?.attempts || 0) + 1;
      const promptText = buildGoPrompt(convId, panelVisible);
      const wrote = writeNudgeStateAtomic(statePaths.statesDir, statePaths.stateFile, {
        ...(fresh || {}),
        attempts: nextAttempts,
        reason: 'go_command',
        lastUserStepIndex: turnInfo.lastUserStepIndex,
        lastNudgedAt: Date.now()
      });
      return wrote ? promptText : null;
    });
    process.stdout.write(
      claimedPrompt ? `${JSON.stringify(buildInjectResult(claimedPrompt))}\n` : '{}\n'
    );
    return;
  }

  if (!autoNudgeEnabled) {
    process.stdout.write('{}\n');
    return;
  }

  const turnInfo = detectTurnBranchInfo(transcriptPath);
  const effectiveUserInput = lastUserInput.trim() ? lastUserInput : turnInfo.lastUserContent;
  if (isBackgroundAutoPrompt(effectiveUserInput)) {
    process.stdout.write('{}\n');
    return;
  }

  const panelVisible = isConvVisibleInBridge(statePaths.baseDir, convId);
  const claimedPrompt = await withNudgeLock(statePaths.statesDir, statePaths.stateFile, () => {
    const fresh = readNudgeState(statePaths.stateFile);
    const needsExecRetry = canRetryOpenInExecMode(fresh, turnInfo, panelVisible);
    if (canTriggerAsyncYieldCard(fresh, turnInfo, panelVisible)) {
      const label = turnInfo.latestStepAsyncYieldLabel;
      const track1NeedsOpen = !(
        Number(fresh?.openedAt) > 0 ||
        Number(fresh?.attempts || 0) >= MAX_NUDGE_ATTEMPTS
      );
      const includeOpenTimeline = track1NeedsOpen || needsExecRetry;
      const promptText = buildAsyncYieldCardPrompt(convId, label, includeOpenTimeline);
      const now = Date.now();
      const nextState = {
        ...(fresh || {}),
        cardYieldAttempts: Number(fresh?.cardYieldAttempts || 0) + 1,
        reason: `async_yield:${label}`,
        lastCardYieldAt: now,
        lastUserStepIndex: turnInfo.lastUserStepIndex,
        lastNudgedAt: now
      };
      if (track1NeedsOpen) {
        nextState.attempts = Number(fresh?.attempts || 0) + 1;
      }
      if (needsExecRetry) {
        nextState.execRetryAttempts = Number(fresh?.execRetryAttempts || 0) + 1;
        nextState.lastExecRetryAt = now;
      }
      const wrote = writeNudgeStateAtomic(statePaths.statesDir, statePaths.stateFile, nextState);
      return wrote ? promptText : null;
    }
    if (needsExecRetry) {
      const retryLabel = turnInfo.branchLabel || turnInfo.execLabel || '进入执行';
      const promptText = buildExecRetryPrompt(convId, retryLabel);
      const wrote = writeNudgeStateAtomic(statePaths.statesDir, statePaths.stateFile, {
        ...fresh,
        execRetryAttempts: Number(fresh.execRetryAttempts || 0) + 1,
        reason: `exec_retry:${retryLabel}`,
        lastExecRetryAt: Date.now(),
        lastUserStepIndex: turnInfo.lastUserStepIndex,
        lastNudgedAt: Date.now()
      });
      return wrote ? promptText : null;
    }
    if (isStateSettled(fresh)) return null;
    let reason = '';
    let promptText = '';
    if (turnInfo.branchLabel) {
      reason = `branch:${turnInfo.branchLabel}`;
      promptText = buildBranchPrompt(convId, turnInfo.branchLabel, panelVisible);
    } else if (
      fresh &&
      fresh.attempts === 1 &&
      !fresh.openedAt &&
      fresh.reason === 'go_command' &&
      turnInfo.lastUserStepIndex !== null &&
      fresh.lastUserStepIndex === turnInfo.lastUserStepIndex
    ) {
      reason = 'go_command';
      promptText = buildGoPrompt(convId, panelVisible);
    } else if (
      /@\[MCP App:\s*ask_card\b/i.test(effectiveUserInput) &&
      isGoCommandWithContext(effectiveUserInput, turnInfo, transcriptPath, false)
    ) {
      reason = 'go_command';
      promptText = buildGoPrompt(convId, panelVisible);
    } else if (turnInfo.execLabel) {
      reason = `exec:${turnInfo.execLabel}`;
      promptText = buildExecPrompt(convId, turnInfo.execLabel, panelVisible);
    }
    if (!promptText) return null;
    const nextAttempts = Number(fresh?.attempts || 0) + 1;
    const wrote = writeNudgeStateAtomic(statePaths.statesDir, statePaths.stateFile, {
      ...(fresh || {}),
      attempts: nextAttempts,
      reason,
      lastUserStepIndex: turnInfo.lastUserStepIndex,
      lastNudgedAt: Date.now()
    });
    return wrote ? promptText : null;
  });

  process.stdout.write(
    claimedPrompt ? `${JSON.stringify(buildInjectResult(claimedPrompt))}\n` : '{}\n'
  );
}

function isMainEntry() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  if (!process.argv[1]) return false;
  try {
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
    const argReal = fs.realpathSync(path.resolve(process.argv[1])).toLowerCase();
    return selfReal === argReal;
  } catch {
    return path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase();
  }
}

export {
  classifyBranchTool,
  classifyAsyncYieldTool,
  isLocalModelCommand,
  NON_LOCAL_KNOWN_SCRIPTS,
  DIRECT_API_META_SUBCMDS
};

if (isMainEntry()) {
  main().catch(() => {
    process.stdout.write('{}\n');
  });
}
