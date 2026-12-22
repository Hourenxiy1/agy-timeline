import fs from 'node:fs';
import path from 'node:path';
import { unwrapArg } from '../lib/command-detect.mjs';
import { MAX_SUBAGENT_NESTED_BYTES, SYS_MESSAGE_RE, isValidConvId, normalizeRewoundSteps, parseDurationTextSec, parseGenericTiming, parseJsonArgObject, safeReadJsonl, tryParseEmbeddedJson } from './sources.mjs';
import { formatClock } from './text.mjs';

function isSubstantiveRunCommand(rawCmd, genericStep, timing) {
  const content = String(genericStep?.content || '');
  if (
    genericStep?.status === 'RUNNING' ||
    /Tool is running as a background task with task id:/i.test(content)
  ) {
    return true;
  }
  if (timing && Number.isFinite(timing.durationSec) && timing.durationSec >= 8) {
    return true;
  }
  const cmd = unwrapArg(rawCmd);
  if (!cmd) return false;
  const inspectOnlyRe = /^\s*(?:Select-String|Get-Content|Get-ChildItem|Test-Path|rg|grep|findstr|echo|Write-Host|Write-Output|cat|type|dir|ls|pwd|which|where(?:\.exe)?|git\s+(?:status|diff|log|show|branch|rev-parse|ls-files|blame))\b/i;
  const inlineCheckRe = /^\s*(?:node\s+(?:-e|--eval|-p|--print|-c|--check)\b|python(?:\d+(?:\.\d+)*)?(?:\.exe)?\s+-c\b)/i;
  const interpreterScriptRe = /^\s*(?:&\s*)?(?:["'][^"']*(?:python(?:\d+(?:\.\d+)*)?|py|pwsh|powershell|node|bash|sh|cmd)(?:\.exe)?["']|python(?:\d+(?:\.\d+)*)?(?:\.exe)?|py|pwsh|powershell|node|bash|sh|cmd)\b[^;\r\n|]*?(?:^|[\s"'`\\\/])[^\s"'`|;]+\.(?:py|ps1|mjs|js|bat|cmd|sh)(?:["'\s]|$)/i;
  const directScriptRe = /^\s*(?:&\s*)?["']?[^\s"'`|;]+\.(?:py|ps1|mjs|js|bat|cmd|sh)(?:["'\s]|$)/i;
  const deployOrBatchRe = /^\s*(?:&\s*)?(?:["'][^"']*(?:python|py|pwsh|powershell|node)[^"']*["']|python(?:\d+(?:\.\d+)*)?(?:\.exe)?|py|pwsh|powershell|node|npm|pnpm|yarn|pytest|pip|uv)\b/i;

  for (const seg of cmd.split(/[;\r\n|]+/)) {
    const s = seg.trim();
    if (!s || inspectOnlyRe.test(s) || inlineCheckRe.test(s)) continue;
    if (interpreterScriptRe.test(s) || directScriptRe.test(s)) return true;
    if (deployOrBatchRe.test(s) && /\b(?:run|build|test|deploy|exec|start|install)\b|-File\b/i.test(s)) return true;
  }
  return false;
}

function parseSystemLifecycleMessage(rawContent) {
  const raw = String(rawContent || '');
  const m = raw.match(SYS_MESSAGE_RE);
  if (!m) return null;
  const timestamp = m[1];
  const sender = m[2];
  const content = m[3].replace(/\s*<\/SYSTEM_MESSAGE>\s*$/i, '').trim();

  if (
    sender.includes('/task-') ||
    (sender === 'system' && /^Task id\s+"[^"]+"\s+(?:finished with result:|was cancel(?:ed|led)\b)/i.test(content))
  ) {
    if (/^Background command is still running\b/i.test(content)) {
      return null;
    }
    const finishMatch = content.match(/^Task id\s+"([^"]+)"\s+finished with result:/i);
    if (finishMatch) {
      const taskId = finishMatch[1] || sender;
      const durMatch = content.match(/^Duration:\s*([^\r\n]+)/m);
      const exitMatch = content.match(/^Command exited with code\s+(\d+)\.?/m);
      const outMatch = content.match(/Command output:\s*([\s\S]*?)(?:\r?\nLog:\s*file:\/\/\/\S+\s*$|$)/i);
      const logMatch = content.match(/\nLog:\s*(file:\/\/\/\S+)/i);
      return {
        type: 'task',
        canceled: false,
        taskId,
        sender,
        timestamp,
        durationSec: durMatch ? parseDurationTextSec(durMatch[1]) : null,
        exitCode: exitMatch ? Number(exitMatch[1]) : null,
        output: outMatch ? outMatch[1].trim() : content,
        logUri: logMatch ? logMatch[1] : ''
      };
    }
    const cancelMatch = content.match(/^Task id\s+"([^"]+)"\s+was\s+cancel(?:ed|led)\b/i);
    if (cancelMatch) {
      const taskId = cancelMatch[1] || sender;
      const logMatch = content.match(/\nLog:\s*(file:\/\/\/\S+)/i);
      return {
        type: 'task',
        canceled: true,
        taskId,
        sender,
        timestamp,
        durationSec: null,
        exitCode: null,
        output: content,
        logUri: logMatch ? logMatch[1] : ''
      };
    }
    return null;
  }

  if (sender !== 'system' && isValidConvId(sender)) {
    return {
      type: 'subagent',
      kind: 'message',
      subId: sender,
      timestamp,
      content
    };
  }

  if (sender === 'system') {
    const mIdle = content.match(
      /^Subagent\s+"?([a-zA-Z0-9_-]{8,64})"?\s+has\s+gone\s+idle\.(?:\s*This\s+was\s+the\s+subagent's\s+most\s+recent\s+response:\s*([\s\S]*))?$/i
    );
    if (mIdle && isValidConvId(mIdle[1])) {
      return {
        type: 'subagent',
        kind: 'idle',
        subId: mIdle[1],
        timestamp,
        content: (mIdle[2] || '').trim() || '(子代理已结束本轮执行)'
      };
    }

    const mErr = content.match(
      /^The\s+subagent\s+.+?\s+with\s+id\s+"([a-zA-Z0-9_-]{8,64})"\s+encountered\s+an\s+error\b[^\r\n:]*:?\s*([\s\S]*)$/i
    );
    if (mErr && isValidConvId(mErr[1])) {
      return {
        type: 'subagent',
        kind: 'error',
        subId: mErr[1],
        timestamp,
        content: (mErr[2] || content).trim()
      };
    }

    const mCancel = content.match(
      /^Subagent\s+"?([a-zA-Z0-9_-]{8,64})"?\s+has\s+been\s+explicitly\s+cancel(?:ed|led)\b/i
    );
    if (mCancel && isValidConvId(mCancel[1])) {
      return {
        type: 'subagent',
        kind: 'canceled',
        subId: mCancel[1],
        timestamp,
        content
      };
    }

    const mRestart = content.match(
      /^\[Notice\]\s+All\s+your\s+(subagents\s+and\s+)?background\s+tasks\s+have\s+been\s+stopped\s+due\s+to\s+server\s+restart\b/i
    );
    if (mRestart) {
      return {
        type: 'server_restart',
        stopsSubagents: Boolean(mRestart[1]),
        stopsBgTasks: true,
        timestamp,
        content
      };
    }
  }

  return null;
}

function parseKillConversationIds(rawVal) {
  let curr = rawVal;
  for (let i = 0; i < 2; i++) {
    if (typeof curr !== 'string') break;
    const trimmed = curr.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') || trimmed.startsWith('"')) {
      try {
        curr = JSON.parse(trimmed);
      } catch {
        break;
      }
    } else {
      break;
    }
  }
  if (Array.isArray(curr)) {
    return curr.map((x) => unwrapArg(x).trim()).filter((id) => isValidConvId(id));
  }
  if (typeof curr === 'string') {
    const cleaned = unwrapArg(curr).trim();
    return isValidConvId(cleaned) ? [cleaned] : [];
  }
  return [];
}

function collectSubagentKills(steps, getFullStep) {
  const kills = [];
  for (let i = 0; i < steps.length; i++) {
    let step = steps[i];
    if (step.type !== 'PLANNER_RESPONSE') continue;
    if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes('tool_calls')) {
      const full = getFullStep(step.step_index);
      if (full) step = full;
    }
    const tcs = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    if (!tcs.some((tc) => tc?.name === 'manage_subagents')) continue;

    const generics = [];
    let la = i + 1;
    while (la < steps.length && generics.length < tcs.length) {
      if (steps[la].type === 'GENERIC') {
        generics.push(steps[la]);
        la++;
      } else {
        break;
      }
    }

    const safeStepIndex = Number.isSafeInteger(step.step_index) ? step.step_index : null;
    const timestamp = step.created_at || '';
    const tsMs = Date.parse(timestamp);

    for (let t = 0; t < tcs.length; t++) {
      const tc = tcs[t];
      if (tc?.name !== 'manage_subagents') continue;
      const g = generics[t];
      if (!g || g.status !== 'DONE' || g.error) continue;
      const rawArgs = tc?.args || tc?.arguments || {};
      const action = unwrapArg(rawArgs.Action ?? rawArgs.action).trim().toLowerCase();
      if (action === 'kill_all') {
        kills.push({
          arrayIdx: i,
          stepIndex: safeStepIndex,
          timestamp,
          tsMs,
          killAll: true,
          ids: null
        });
      } else if (action === 'kill') {
        const ids = parseKillConversationIds(rawArgs.ConversationIds ?? rawArgs.conversationIds);
        if (ids.length > 0) {
          kills.push({
            arrayIdx: i,
            stepIndex: safeStepIndex,
            timestamp,
            tsMs,
            killAll: false,
            ids: new Set(ids)
          });
        }
      }
    }
  }
  return kills;
}

function findEarliestSubagentTermination(subUuid, afterIdx, ctx) {
  if (!subUuid) return null;
  let best = null;
  for (const r of ctx?.serverRestarts || []) {
    if (!r.stopsSubagents || r.arrayIdx <= afterIdx) continue;
    if (!best || r.arrayIdx < best.arrayIdx) {
      best = {
        kind: 'server_restart',
        arrayIdx: r.arrayIdx,
        stepIndex: r.stepIndex ?? null,
        timestamp: r.timestamp || '',
        tsMs: r.tsMs,
        content: r.content || ''
      };
    }
  }
  for (const k of ctx?.subagentKills || []) {
    if (k.arrayIdx <= afterIdx) continue;
    if (!k.killAll && !k.ids?.has(subUuid)) continue;
    if (!best || k.arrayIdx < best.arrayIdx) {
      best = {
        kind: 'killed',
        arrayIdx: k.arrayIdx,
        stepIndex: k.stepIndex ?? null,
        timestamp: k.timestamp || '',
        tsMs: k.tsMs,
        content: ''
      };
    }
  }
  return best;
}

function findEarliestBgRestart(afterIdx, serverRestarts) {
  for (const r of serverRestarts || []) {
    if (r.stopsBgTasks && r.arrayIdx > afterIdx) return r;
  }
  return null;
}

function resolveSubagentRoundOutcome({ subUuid, roundNum, plannerArrayIdx, fallbackResult, ctx }) {
  if (!subUuid) return { settled: false };
  const callbacks = ctx.subagentCallbacks?.get(subUuid) || [];
  const cb = callbacks.find((c) => !c.consumed && c.arrayIdx > plannerArrayIdx);
  const term = findEarliestSubagentTermination(subUuid, plannerArrayIdx, ctx);

  if (term && (!cb || term.arrayIdx < cb.arrayIdx)) {
    return {
      settled: true,
      status: 'blocked',
      statusLabel: term.kind === 'killed' ? '已手动终止' : '服务重启中断',
      cbArrayIdx: term.arrayIdx,
      tsMs: term.tsMs,
      stepIndex: term.stepIndex,
      timestamp: term.timestamp,
      resultText: term.content || (term.kind === 'killed' ? '(子代理已被主动终止)' : '(服务重启导致子代理中断)')
    };
  }

  if (cb) {
    cb.consumed = true;
    const text = cb.content || fallbackResult;
    let status;
    let statusLabel;
    if (cb.kind === 'error') {
      status = 'blocked';
      statusLabel = `第 ${roundNum} 轮受阻`;
    } else if (cb.kind === 'canceled') {
      status = 'blocked';
      statusLabel = `第 ${roundNum} 轮已取消`;
    } else if (/^\s*(?:BLOCKED|FAILED|ERROR)\b/i.test(text)) {
      status = 'blocked';
      statusLabel = `第 ${roundNum} 轮受阻`;
    } else if (/^\s*(?:PAUSED|NEED_|PAYMENT_REQUIRED)\b/i.test(text)) {
      status = 'warn';
      statusLabel = `第 ${roundNum} 轮待确认`;
    } else {
      status = 'ok';
      statusLabel = `第 ${roundNum} 轮完成`;
    }
    return {
      settled: true,
      status,
      statusLabel,
      cbArrayIdx: cb.arrayIdx,
      tsMs: cb.tsMs,
      stepIndex: cb.stepIndex,
      timestamp: cb.timestamp,
      resultText: text
    };
  }

  return { settled: false };
}

function collectSwarmLifecycle(steps, getFullStep) {
  const boardNotifyBySeq = new Map();
  const boardPosts = [];
  const seenPostSeq = new Set();
  const swarmKillsByName = new Map();
  const dispatchIndicesByName = new Map();

  for (let i = 0; i < steps.length; i++) {
    let step = steps[i];
    if (step.type === 'SYSTEM_MESSAGE') {
      if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes('content')) {
        const full = getFullStep(step.step_index);
        if (full) step = full;
      }
      const raw = String(step.content || '');
      const mBoard = raw.match(/\[board\][^\r\n]*?\bthe\s+latest\s+message\s+is\s+#(\d+)/i);
      if (mBoard) {
        const seq = Number(mBoard[1]);
        const parsedSys = raw.match(SYS_MESSAGE_RE);
        const mBoardTs = raw.match(/\[board\]\s+timestamp=([^\s]+)/i);
        const timestamp = (parsedSys && parsedSys[1]) || (mBoardTs && mBoardTs[1]) || (step.created_at || '');
        const tsMs = Date.parse(timestamp) || Date.parse(step.created_at || '');
        if (Number.isFinite(seq) && !boardNotifyBySeq.has(seq)) {
          boardNotifyBySeq.set(seq, {
            seq,
            arrayIdx: i,
            stepIndex: Number.isSafeInteger(step.step_index) ? step.step_index : null,
            timestamp,
            tsMs
          });
        }
      }
      continue;
    }

    if (step.type !== 'PLANNER_RESPONSE') continue;
    if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes('tool_calls')) {
      const full = getFullStep(step.step_index);
      if (full) step = full;
    }
    const tcs = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    const hasInteresting = tcs.some((tc) => tc?.name === 'read_board' || tc?.name === 'swarm');
    if (!hasInteresting) continue;

    const generics = [];
    let la = i + 1;
    while (la < steps.length && generics.length < tcs.length) {
      if (steps[la].type === 'GENERIC') {
        let gStep = steps[la];
        if (Array.isArray(gStep.truncated_fields) && gStep.truncated_fields.includes('content')) {
          const full = getFullStep(gStep.step_index);
          if (full) gStep = full;
        }
        generics.push(gStep);
        la++;
      } else {
        break;
      }
    }

    const safeStepIndex = Number.isSafeInteger(step.step_index) ? step.step_index : null;
    const timestamp = step.created_at || '';
    const tsMs = Date.parse(timestamp);

    for (let t = 0; t < tcs.length; t++) {
      const tc = tcs[t];
      const g = generics[t];
      const rawArgs = tc?.args || tc?.arguments || {};

      if (tc?.name === 'read_board') {
        if (!g || g.error) continue;
        const parsed = tryParseEmbeddedJson(parseGenericTiming(g.content || '').body || g.content || '');
        const msgs = Array.isArray(parsed?.messages) ? parsed.messages : [];
        const gTiming = parseGenericTiming(g.content || '');
        const readTsMs = Number.isFinite(gTiming.completedMs) ? gTiming.completedMs : tsMs;
        const readTimestamp = Number.isFinite(readTsMs) ? new Date(readTsMs).toISOString() : timestamp;
        for (const msg of msgs) {
          if (!msg || typeof msg !== 'object') continue;
          const agent = String(msg.agent || '').trim();
          const seq = Number(msg.seq);
          const text = String(msg.text || '').trim();
          if (!agent || agent === 'coordinator' || !text) continue;
          const dedupKey = Number.isFinite(seq) ? `seq:${seq}` : `${agent}:${text.slice(0, 80)}`;
          if (seenPostSeq.has(dedupKey)) continue;
          seenPostSeq.add(dedupKey);
          boardPosts.push({
            seq: Number.isFinite(seq) ? seq : null,
            agent,
            text,
            readArrayIdx: i,
            readStepIndex: Number.isSafeInteger(g.step_index) ? g.step_index : safeStepIndex,
            readTimestamp,
            readTsMs
          });
        }
      } else if (tc?.name === 'swarm') {
        const action = unwrapArg(rawArgs.action).trim().toLowerCase();
        const workerName = unwrapArg(rawArgs.name).trim();
        if (action === 'kill' && workerName && g && !g.error && g.status !== 'ERROR') {
          if (!swarmKillsByName.has(workerName)) swarmKillsByName.set(workerName, []);
          const gTiming = parseGenericTiming(g.content || '');
          const killTsMs = Number.isFinite(gTiming.completedMs) ? gTiming.completedMs : tsMs;
          swarmKillsByName.get(workerName).push({
            name: workerName,
            arrayIdx: i,
            stepIndex: Number.isSafeInteger(g.step_index) ? g.step_index : safeStepIndex,
            timestamp: Number.isFinite(killTsMs) ? new Date(killTsMs).toISOString() : timestamp,
            tsMs: killTsMs
          });
        } else if ((action === 'add' || action === 'model') && workerName) {
          if (!dispatchIndicesByName.has(workerName)) dispatchIndicesByName.set(workerName, []);
          dispatchIndicesByName.get(workerName).push(i);
        }
      }
    }
  }

  return { boardNotifyBySeq, boardPosts, swarmKillsByName, dispatchIndicesByName };
}

function readSwarmWorkerTranscriptMeta(subUuid, brainDir) {
  if (!isValidConvId(subUuid) || !brainDir) return null;
  const tp = path.join(brainDir, subUuid, '.system_generated', 'logs', 'transcript.jsonl');
  try {
    const st = fs.statSync(tp);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_SUBAGENT_NESTED_BYTES) return null;
  } catch {
    return null;
  }
  const steps = normalizeRewoundSteps(safeReadJsonl(tp));
  if (steps.length === 0) return null;
  let lastPlanner = null;
  let lastModel = '';
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (!lastModel && typeof s.model === 'string' && s.model.trim()) {
      lastModel = s.model.trim();
    }
    if (!lastPlanner && s.type === 'PLANNER_RESPONSE' && String(s.content || '').trim()) {
      lastPlanner = s;
    }
    if (lastPlanner && lastModel) break;
  }
  const lastStep = steps[steps.length - 1];
  const lastTsMs = Date.parse(lastPlanner?.created_at || lastStep?.created_at || '');
  return {
    model: lastModel,
    lastContent: String(lastPlanner?.content || '').trim(),
    lastTimestamp: lastPlanner?.created_at || lastStep?.created_at || '',
    lastTsMs: Number.isFinite(lastTsMs) ? lastTsMs : null
  };
}

function resolveSwarmWorkerOutcome({
  workerNames = [],
  subConvId = '',
  plannerArrayIdx,
  dispatchMs,
  fallbackResult = '',
  isSwitchAction = false,
  ctx
}) {
  const lifecycle = ctx?.swarmLifecycle;
  const names = (workerNames || []).filter(Boolean);
  let nextSameNameIdx = Infinity;
  if (lifecycle?.dispatchIndicesByName) {
    for (const nm of names) {
      const list = lifecycle.dispatchIndicesByName.get(nm) || [];
      for (const idx of list) {
        if (idx > plannerArrayIdx && idx < nextSameNameIdx) {
          nextSameNameIdx = idx;
        }
      }
    }
  }

  const workerMeta = subConvId ? readSwarmWorkerTranscriptMeta(subConvId, ctx?.brainDir) : null;

  // 1. Match terminal/actionable board post from worker within [plannerArrayIdx, nextSameNameIdx)
  const matchingPosts = (lifecycle?.boardPosts || []).filter(
    (p) =>
      p.readArrayIdx > plannerArrayIdx &&
      p.readArrayIdx < nextSameNameIdx &&
      names.includes(p.agent)
  );
  const terminalPosts = matchingPosts.filter((p) =>
    /\[(?:done|blocked|need|wait|pause)\b|^\s*(?:BLOCKED|FAILED|ERROR)\b/i.test(p.text)
  );
  if (terminalPosts.length > 0) {
    const donePosts = terminalPosts.filter((p) => /\[(?:done|blocked)\]|^\s*(?:BLOCKED|FAILED|ERROR)\b/i.test(p.text));
    const post = donePosts.length > 0 ? donePosts[donePosts.length - 1] : terminalPosts[terminalPosts.length - 1];
    const notify = post.seq !== null ? lifecycle?.boardNotifyBySeq?.get(post.seq) : null;
    const candidateMs = [
      notify?.tsMs,
      workerMeta?.lastTsMs,
      post.readTsMs
    ].find((t) => Number.isFinite(t) && (!Number.isFinite(dispatchMs) || t >= dispatchMs));
    const completedMs = Number.isFinite(candidateMs) ? candidateMs : post.readTsMs;
    const completedTimestamp = Number.isFinite(completedMs)
      ? formatClock(new Date(completedMs).toISOString())
      : formatClock(notify?.timestamp || post.readTimestamp);
    const durationSec =
      Number.isFinite(completedMs) && Number.isFinite(dispatchMs) && completedMs >= dispatchMs
        ? Math.round(((completedMs - dispatchMs) / 1000) * 10) / 10
        : null;

    let status = 'ok';
    let statusLabel = isSwitchAction ? '切模型完成' : 'Swarm 完成';
    if (/\[blocked\]|^\s*(?:BLOCKED|FAILED|ERROR)\b/i.test(post.text)) {
      status = 'blocked';
      statusLabel = 'Swarm 受阻';
    } else if (/\[(?:need|wait|pause)\b/i.test(post.text)) {
      status = 'warn';
      statusLabel = 'Swarm 待确认';
    }
    return {
      settled: true,
      status,
      statusLabel,
      cbArrayIdx: post.readArrayIdx,
      stepIndex: notify?.stepIndex ?? post.readStepIndex ?? null,
      tsMs: completedMs,
      timestamp: completedTimestamp,
      durationSec,
      resultText: post.text,
      workerMeta
    };
  }

  // 2. Check kill or server restart within [plannerArrayIdx, nextSameNameIdx)
  let earliestTerm = null;
  for (const nm of names) {
    const kills = lifecycle?.swarmKillsByName?.get(nm) || [];
    for (const k of kills) {
      if (k.arrayIdx > plannerArrayIdx && k.arrayIdx < nextSameNameIdx) {
        if (!earliestTerm || k.arrayIdx < earliestTerm.arrayIdx) {
          earliestTerm = { kind: 'killed', ...k };
        }
      }
    }
  }
  for (const r of ctx?.serverRestarts || []) {
    if (r.stopsSubagents && r.arrayIdx > plannerArrayIdx && r.arrayIdx < nextSameNameIdx) {
      if (!earliestTerm || r.arrayIdx < earliestTerm.arrayIdx) {
        earliestTerm = { kind: 'server_restart', ...r };
      }
    }
  }
  if (earliestTerm) {
    const termMs = Number.isFinite(earliestTerm.tsMs) ? earliestTerm.tsMs : null;
    const completedMs =
      Number.isFinite(workerMeta?.lastTsMs) && (!Number.isFinite(dispatchMs) || workerMeta.lastTsMs >= dispatchMs) && (!termMs || workerMeta.lastTsMs <= termMs + 5000)
        ? workerMeta.lastTsMs
        : termMs;
    const durationSec =
      Number.isFinite(completedMs) && Number.isFinite(dispatchMs) && completedMs >= dispatchMs
        ? Math.round(((completedMs - dispatchMs) / 1000) * 10) / 10
        : null;
    const hasWorkerReply = earliestTerm.kind === 'killed' && Boolean(workerMeta?.lastContent);
    return {
      settled: true,
      status: hasWorkerReply ? 'ok' : 'blocked',
      statusLabel: hasWorkerReply
        ? 'Swarm 完成并释放'
        : (earliestTerm.kind === 'killed' ? 'Swarm 已终止' : '服务重启中断'),
      cbArrayIdx: earliestTerm.arrayIdx,
      stepIndex: earliestTerm.stepIndex ?? null,
      tsMs: completedMs,
      timestamp: completedMs ? formatClock(new Date(completedMs).toISOString()) : formatClock(earliestTerm.timestamp),
      durationSec,
      resultText: hasWorkerReply
        ? workerMeta.lastContent
        : (earliestTerm.content || (earliestTerm.kind === 'killed' ? '(Swarm 节点已被释放)' : '(服务重启导致 Swarm 中断)')),
      workerMeta
    };
  }

  // 3. Check if superseded by a later model switch or if host summary already marked idle with reply
  if (nextSameNameIdx < Infinity) {
    return {
      settled: true,
      status: 'ok',
      statusLabel: '已切换模型',
      cbArrayIdx: null,
      stepIndex: null,
      tsMs: null,
      timestamp: '',
      durationSec: null,
      resultText: workerMeta?.lastContent || fallbackResult || '(后续已切换模型继续执行)',
      workerMeta
    };
  }

  const hostSummary = subConvId ? ctx?.summariesMap?.get(subConvId) : null;
  if (hostSummary && !hostSummary.isHostRunning && workerMeta?.lastContent) {
    const completedMs = workerMeta.lastTsMs;
    const durationSec =
      Number.isFinite(completedMs) && Number.isFinite(dispatchMs) && completedMs >= dispatchMs
        ? Math.round(((completedMs - dispatchMs) / 1000) * 10) / 10
        : null;
    return {
      settled: true,
      status: 'ok',
      statusLabel: isSwitchAction ? '切模型完成' : 'Swarm 完成',
      cbArrayIdx: null,
      stepIndex: null,
      tsMs: completedMs,
      timestamp: completedMs ? formatClock(new Date(completedMs).toISOString()) : '',
      durationSec,
      resultText: workerMeta.lastContent,
      workerMeta
    };
  }

  return { settled: false, workerMeta };
}

function parseSystemMessages(steps, getFullStep) {
  const taskCompletions = new Map();
  const subagentCallbacks = new Map();
  const serverRestarts = [];
  const callbackIndices = [];

  for (let i = 0; i < steps.length; i++) {
    let step = steps[i];
    if (step.type !== 'SYSTEM_MESSAGE') continue;
    if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes('content')) {
      const full = getFullStep(step.step_index);
      if (full) step = full;
    }
    const parsed = parseSystemLifecycleMessage(step.content);
    if (!parsed) continue;
    const tsMs = Date.parse(parsed.timestamp) || Date.parse(step.created_at || '');
    const safeStepIndex = Number.isSafeInteger(step.step_index) ? step.step_index : null;
    callbackIndices.push(i);

    if (parsed.type === 'task') {
      const record = {
        taskId: parsed.taskId,
        sender: parsed.sender,
        canceled: parsed.canceled,
        timestamp: parsed.timestamp,
        tsMs,
        durationSec: parsed.durationSec,
        exitCode: parsed.exitCode,
        output: parsed.output,
        logUri: parsed.logUri,
        stepIndex: safeStepIndex,
        arrayIdx: i
      };
      taskCompletions.set(parsed.sender, record);
      if (parsed.taskId && parsed.taskId !== parsed.sender) {
        taskCompletions.set(parsed.taskId, record);
      }
    } else if (parsed.type === 'subagent') {
      if (!subagentCallbacks.has(parsed.subId)) subagentCallbacks.set(parsed.subId, []);
      subagentCallbacks.get(parsed.subId).push({
        sender: parsed.subId,
        kind: parsed.kind,
        timestamp: parsed.timestamp,
        tsMs,
        content: parsed.content,
        stepIndex: safeStepIndex,
        arrayIdx: i
      });
    } else if (parsed.type === 'server_restart') {
      serverRestarts.push({
        stopsSubagents: parsed.stopsSubagents,
        stopsBgTasks: parsed.stopsBgTasks,
        timestamp: parsed.timestamp,
        tsMs,
        content: parsed.content,
        stepIndex: safeStepIndex,
        arrayIdx: i
      });
    }
  }

  const subagentKills = collectSubagentKills(steps, getFullStep);
  return { taskCompletions, subagentCallbacks, serverRestarts, subagentKills, callbackIndices };
}

function collectTriReviewUpdates(steps, getFullStep) {
  const updates = [];
  const dispatchIndices = [];
  for (let i = 0; i < steps.length; i++) {
    let step = steps[i];
    if (step.type !== 'PLANNER_RESPONSE') continue;
    if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes('tool_calls')) {
      const full = getFullStep(step.step_index);
      if (full) step = full;
    }
    if (!Array.isArray(step.tool_calls)) continue;
    const tcs = step.tool_calls;
    const generics = [];
    let la = i + 1;
    while (la < steps.length && generics.length < tcs.length) {
      if (steps[la].type === 'GENERIC') {
        let g = steps[la];
        if (Array.isArray(g.truncated_fields) && g.truncated_fields.includes('content')) {
          const full = getFullStep(g.step_index);
          if (full) g = full;
        }
        generics.push(g);
        la++;
      } else {
        break;
      }
    }
    for (let t = 0; t < tcs.length; t++) {
      const tc = tcs[t];
      if (tc?.name !== 'call_mcp_tool') continue;
      const srv = unwrapArg(tc?.args?.ServerName);
      const tool = unwrapArg(tc?.args?.ToolName);
      if (!srv.includes('tri-review')) continue;
      if (tool.includes('dispatch')) {
        dispatchIndices.push({ plannerArrayIdx: i, toolIndex: t });
        continue;
      }
      if (tool !== 'tri_review_job_status' && tool !== 'tri_review_list_outputs') continue;
      const g = generics[t];
      const timing = parseGenericTiming(g?.content || '');
      const parsedArgs = parseJsonArgObject(tc?.args?.Arguments);
      const json = tryParseEmbeddedJson(timing.body);
      const jobId = String(parsedArgs.job_id || json?.job_id || timing.body.match(/job[_-][a-zA-Z0-9_-]+/)?.[0] || '');
      updates.push({
        plannerArrayIdx: i,
        stepIndex: Number.isSafeInteger(step.step_index) ? step.step_index : null,
        toolIndex: t,
        toolName: tool,
        jobId,
        timing,
        json,
        body: timing.body,
        hasError: Boolean(g?.error) || g?.status === 'ERROR',
        consumed: false
      });
    }
  }
  updates.dispatchIndices = dispatchIndices;
  return updates;
}

export {
  collectSubagentKills,
  collectSwarmLifecycle,
  collectTriReviewUpdates,
  findEarliestBgRestart,
  findEarliestSubagentTermination,
  isSubstantiveRunCommand,
  parseSystemLifecycleMessage,
  parseSystemMessages,
  resolveSubagentRoundOutcome,
  resolveSwarmWorkerOutcome
};
