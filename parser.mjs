import fs from 'node:fs';
import path from 'node:path';
import { DIRECT_API_SCRIPT_NAMES, DOMAIN_EXTERNAL_API_SCRIPTS, LEGAL_MCP_LAUNCHER_CLIENTS, detectLocalModelInvocation, detectWrappedExternalApiInvocation, isActualScriptInvocation, isCreateConvInvocation, unwrapArg } from './lib/command-detect.mjs';
import { applyBranchLedgerAccounting, assignDirectApiLedgers, assignPaperQaLedgers, classifyToolCall, collectSubagentNestedJobs, finalizeSubagentNestedJobs, getBranchDirectApiFamilies, matchTriJobCandidates } from './parser/branches.mjs';
import { CARD_TOOL_NAMES, DEFAULT_BRAIN_DIR, DEFAULT_LINEAGE_PATH, DEFAULT_SUMMARIES_DB_PATH, LEDGER_FILES, SUBAGENT_SENDER_RE, buildLineageChain, createFullStepLoader, cryptoHash, isValidConvId, loadConversationSummaries, loadLedgers, loadLineage, normalizeRewoundSteps, parseGenericTiming, resolveDefaultApiDataDir, safeReadJsonl, statSig, tryParseEmbeddedJson } from './parser/sources.mjs';
import { collectSubagentKills, collectSwarmLifecycle, collectTriReviewUpdates, findEarliestBgRestart, findEarliestSubagentTermination, isSubstantiveRunCommand, parseSystemLifecycleMessage, parseSystemMessages } from './parser/subagents.mjs';
import { buildBranchIntent, buildPlainBrief, classifyPlannerPhaseTitle, cleanUserInputText, computeContentHash, describePersonaRole, describePlannerPersona, extractChineseSentence, formatClock, isHandoffBranch, mergeDialogueGroups, stepCreatedAtMs, stripMachineNoise, summarizeHeadline, toFiniteMs, trimBriefText } from './parser/text.mjs';

function computeLiveActivity({
  summaryMeta,
  steps,
  turns,
  lastTurnPlanners,
  finalNodes,
  runningCount,
  callbackIndices,
  serverRestarts,
  lastModel,
  getFullStep
}) {
  const model = lastModel || 'Antigravity';
  const isHostRunning = Boolean(summaryMeta?.isHostRunning);
  if (!isHostRunning || !Array.isArray(steps) || steps.length === 0) {
    return {
      active: false,
      phase: 'idle',
      label: '',
      model,
      turnKey: '',
      isHostRunning,
      waveProgress: null
    };
  }

  let lastAnchorId = 'start';
  for (let i = finalNodes.length - 1; i >= 0; i--) {
    if (finalNodes[i]?.kind !== 'noise_group' && finalNodes[i]?.id) {
      lastAnchorId = finalNodes[i].id;
      break;
    }
  }
  let settledBranchCount = 0;
  for (const node of finalNodes) {
    for (const b of (node?.branches || [])) {
      if (b?.status === 'ok' || b?.status === 'warn' || b?.status === 'blocked') {
        settledBranchCount++;
      }
    }
  }
  const turnKey = `${lastAnchorId}:done${settledBranchCount}`;

  const serverRestartIdxSet = new Set((serverRestarts || []).map((sr) => sr.arrayIdx));
  const nonRestartCallbackIndices = (callbackIndices || []).filter((ci) => !serverRestartIdxSet.has(ci));
  const nonRestartCallbackSet = new Set(nonRestartCallbackIndices);

  let tailStep = null;
  let tailIdx = -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    let st = steps[i];
    if (!st) continue;
    if (st.type === 'SYSTEM_MESSAGE') {
      if (nonRestartCallbackSet.has(i)) {
        tailStep = st;
        tailIdx = i;
        break;
      }
      if (Array.isArray(st.truncated_fields) && st.truncated_fields.includes('content')) {
        const full = getFullStep?.(st.step_index);
        if (full) st = full;
      }
      if (/\[plan review/i.test(String(st.content || ''))) {
        tailStep = st;
        tailIdx = i;
        break;
      }
      continue;
    }
    tailStep = st;
    tailIdx = i;
    break;
  }

  if (!tailStep || tailIdx < 0) {
    return {
      active: false,
      phase: 'idle',
      label: '',
      model,
      turnKey,
      isHostRunning: true,
      waveProgress: null
    };
  }

  const lastTurn = Array.isArray(turns) && turns.length > 0 ? turns[turns.length - 1] : null;
  const turnStartIdx = lastTurn ? lastTurn.startIdx : 0;
  const planners = Array.isArray(lastTurnPlanners) ? lastTurnPlanners : [];

  const isWaveAsyncBranch = (b) =>
    Boolean(b?.isAsync && b.status !== 'blocked' && !isHandoffBranch(b.modeTag, b.providerLabel));
  const wavePlanners = planners
    .map((planner) => ({
      planner,
      waveBranches: (planner.branches || []).filter(isWaveAsyncBranch)
    }))
    .filter((entry) => entry.waveBranches.length > 0);
  let waveProgress = null;
  const activeWavePlanners = wavePlanners.filter((entry) =>
    entry.waveBranches.some((b) => b.status === 'running')
  );
  if (activeWavePlanners.length > 0) {
    let doneCount = 0;
    let remainingCount = 0;
    for (const entry of activeWavePlanners) {
      for (const b of entry.waveBranches) {
        if (b.status === 'running') remainingCount++;
        else doneCount++;
      }
    }
    waveProgress = {
      doneCount,
      remainingCount,
      totalCount: doneCount + remainingCount
    };
  } else if (wavePlanners.length > 0) {
    const lastWave = wavePlanners[wavePlanners.length - 1];
    const totalCount = lastWave.waveBranches.length;
    waveProgress = {
      doneCount: totalCount,
      remainingCount: 0,
      totalCount
    };
  }

  const buildWaveThinking = (hasRemaining) => {
    if (hasRemaining) {
      const label =
        waveProgress &&
        waveProgress.totalCount >= 2 &&
        waveProgress.doneCount > 0 &&
        waveProgress.remainingCount > 0
          ? `已收回 ${waveProgress.doneCount}/${waveProgress.totalCount} 路，正在等待其余 ${waveProgress.remainingCount} 路`
          : '已收到阶段回传，正在处理并等待其余路';
      return {
        active: true,
        phase: 'integrating_partial',
        label,
        model,
        turnKey,
        isHostRunning: true,
        waveProgress
      };
    }
    const label =
      waveProgress &&
      waveProgress.totalCount >= 2 &&
      waveProgress.doneCount >= waveProgress.totalCount &&
      waveProgress.remainingCount === 0
        ? `${waveProgress.totalCount} 路已全部到齐，正在整合回传并思考`
        : '正在整合回传结果并思考';
    return {
      active: true,
      phase: 'integrating',
      label,
      model,
      turnKey,
      isHostRunning: true,
      waveProgress
    };
  };

  let lastSubstantivePlannerIdx = -1;
  let lastWaitAckIdx = -1;
  for (const p of planners) {
    if (p.role === 'keep' || p.role === 'cardTailMerge') {
      if (p.arrayIdx > lastSubstantivePlannerIdx) lastSubstantivePlannerIdx = p.arrayIdx;
    } else if (p.role === 'waitAck') {
      if (p.arrayIdx > lastWaitAckIdx) lastWaitAckIdx = p.arrayIdx;
    }
  }
  const cbCutIdx = Math.max(turnStartIdx - 1, lastSubstantivePlannerIdx, lastWaitAckIdx);
  const hasUnansweredCallback = nonRestartCallbackIndices.some(
    (ci) => ci > cbCutIdx && ci >= turnStartIdx
  );

  const PASSIVE_ACTIVITY_TOOLS = new Set([
    'update_focus',
    'update_steps',
    'manage_task',
    'manage_subagents',
    'schedule'
  ]);
  const isPureAsyncBranchWait = (plannerRec, expectedGenericCount = null) => {
    if (!plannerRec || runningCount <= 0 || hasUnansweredCallback) return false;
    if (!plannerRec.branches.some((b) => b.status === 'running')) return false;
    if (plannerRec.branches.some((b) => b.status !== 'running')) return false;
    const hasNonPassiveNoise = plannerRec.localNoise.some(
      (it) => !PASSIVE_ACTIVITY_TOOLS.has(String(it?.tool || ''))
    );
    if (hasNonPassiveNoise) return false;
    if (expectedGenericCount !== null) {
      const missingBr = Number(plannerRec.missingBranchGenerics) || 0;
      if (expectedGenericCount + missingBr !== plannerRec.toolCalls.length) {
        return false;
      }
    }
    return true;
  };

  if (tailStep.type === 'USER_INPUT') {
    return {
      active: true,
      phase: 'understanding',
      label: '正在理解需求并思考',
      model,
      turnKey,
      isHostRunning: true,
      waveProgress
    };
  }

  if (tailStep.type === 'SYSTEM_MESSAGE') {
    if (!nonRestartCallbackSet.has(tailIdx)) {
      if (hasUnansweredCallback || (runningCount > 0 && (waveProgress?.doneCount || 0) > 0)) {
        return buildWaveThinking(runningCount > 0);
      }
      return {
        active: true,
        phase: 'tool_reasoning',
        label: '正在查阅资料并推理',
        model,
        turnKey,
        isHostRunning: true,
        waveProgress
      };
    }
    return buildWaveThinking(runningCount > 0);
  }

  if (tailStep.type === 'PLANNER_RESPONSE') {
    const p = planners.find((item) => item.arrayIdx === tailIdx) || null;
    if (p?.role === 'checkinAck') {
      const hasRemaining = runningCount > 0 || Boolean(waveProgress && waveProgress.remainingCount > 0);
      return buildWaveThinking(hasRemaining);
    }
    if (!p || p.toolCalls.length === 0) {
      if (p?.role === 'waitAck' && runningCount > 0) {
        if ((waveProgress?.doneCount || 0) === 0) {
          return {
            active: false,
            phase: 'waiting_branches',
            label: '',
            model,
            turnKey,
            isHostRunning: true,
            waveProgress
          };
        }
        return buildWaveThinking(true);
      }
      if (p?.role === 'silentNoise') {
        if (hasUnansweredCallback || (runningCount > 0 && (waveProgress?.doneCount || 0) > 0)) {
          return buildWaveThinking(runningCount > 0);
        }
        if (runningCount > 0) {
          return {
            active: false,
            phase: 'waiting_branches',
            label: '',
            model,
            turnKey,
            isHostRunning: true,
            waveProgress
          };
        }
        return {
          active: true,
          phase: 'understanding',
          label: '正在理解需求并思考',
          model,
          turnKey,
          isHostRunning: true,
          waveProgress
        };
      }
      return {
        active: false,
        phase: 'idle',
        label: '',
        model,
        turnKey,
        isHostRunning: true,
        waveProgress
      };
    }
    if (isPureAsyncBranchWait(p, null)) {
      return {
        active: false,
        phase: 'waiting_branches',
        label: '',
        model,
        turnKey,
        isHostRunning: true,
        waveProgress
      };
    }
    if (hasUnansweredCallback) {
      return buildWaveThinking(runningCount > 0);
    }
    return {
      active: true,
      phase: 'tool_reasoning',
      label: '正在查阅资料并推理',
      model,
      turnKey,
      isHostRunning: true,
      waveProgress
    };
  }

  if (tailStep.type === 'GENERIC') {
    let p = null;
    for (let i = planners.length - 1; i >= 0; i--) {
      if (planners[i].arrayIdx < tailIdx) {
        p = planners[i];
        break;
      }
    }
    if (
      p &&
      tailIdx <= p.arrayIdx + (Number(p.genericCount) || 0) &&
      isPureAsyncBranchWait(p, Number(p.genericCount) || 0)
    ) {
      return {
        active: false,
        phase: 'waiting_branches',
        label: '',
        model,
        turnKey,
        isHostRunning: true,
        waveProgress
      };
    }
    if (hasUnansweredCallback || p?.role === 'checkinAck') {
      return buildWaveThinking(runningCount > 0);
    }
    return {
      active: true,
      phase: 'tool_reasoning',
      label: '正在查阅资料并推理',
      model,
      turnKey,
      isHostRunning: true,
      waveProgress
    };
  }

  return {
    active: false,
    phase: 'idle',
    label: '',
    model,
    turnKey,
    isHostRunning: true,
    waveProgress
  };
}

// 只读辅助：复用 safeReadJsonl + normalizeRewoundSteps 返回归一化步骤（保留原始 step_index）
export function loadNormalizedTranscriptSteps(convId, options = {}) {
  let transcriptPath = '';
  if (typeof options.transcriptPath === 'string' && options.transcriptPath.trim()) {
    transcriptPath = path.resolve(options.transcriptPath.trim());
  } else {
    if (!isValidConvId(convId)) {
      throw new Error('Invalid conversation ID');
    }
    const brainDir = options.brainDir || DEFAULT_BRAIN_DIR;
    transcriptPath = path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
  }
  if (!fs.existsSync(transcriptPath)) {
    if (options.allowMissing === true) return [];
    throw new Error(`Transcript not found for ${convId}`);
  }
  return normalizeRewoundSteps(safeReadJsonl(transcriptPath));
}

function flushNoise(noiseState, nodes) {
  if (noiseState.pendingNoise.length === 0) return;
  const hasNudge = noiseState.pendingNoise.some((it) => it.tool === '播报' || it.tool === '等待');
  const allNudge = noiseState.pendingNoise.every((it) => it.tool === '播报' || it.tool === '等待');
  const summary = allNudge
    ? `已折叠 ${noiseState.pendingNoise.length} 条过程播报与等待回执`
    : hasNudge
    ? `已折叠 ${noiseState.pendingNoise.length} 步内部读写与过程播报`
    : `已折叠 ${noiseState.pendingNoise.length} 步本地读写、检索与命令校验`;
  nodes.push({
    id: `noise-${noiseState.pendingNoiseStep}`,
    kind: 'noise_group',
    stepIndex: noiseState.pendingNoiseStep,
    timestamp: noiseState.pendingNoiseTime,
    timestampMs: noiseState.pendingNoiseTimeMs,
    count: noiseState.pendingNoise.length,
    summary,
    items: noiseState.pendingNoise
  });
  noiseState.pendingNoise = [];
  noiseState.pendingNoiseTimeMs = null;
}

export function parseConversationTimeline(convId, options = {}) {
  if (!isValidConvId(convId)) {
    throw new Error('Invalid conversation ID');
  }
  const brainDir = options.brainDir || DEFAULT_BRAIN_DIR;
  const logDir = path.join(brainDir, convId, '.system_generated', 'logs');
  const transcriptPath = path.join(logDir, 'transcript.jsonl');
  // 切片模式：显式区分 undefined / [] / 数组，[] 视为 0 步切片，绝不回退读盘
  const hasPreloadedSteps = options.preloadedSteps !== undefined && options.preloadedSteps !== null;
  if (hasPreloadedSteps && !Array.isArray(options.preloadedSteps)) {
    throw new Error('options.preloadedSteps must be an array');
  }
  const sliceNowMs = typeof options.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : null;
  const isSliceMode = hasPreloadedSteps || sliceNowMs !== null;
  if (!hasPreloadedSteps && !fs.existsSync(transcriptPath)) {
    throw new Error(`Transcript not found for ${convId}`);
  }

  const baseSteps = hasPreloadedSteps
    ? options.preloadedSteps.filter((s) => s && typeof s === 'object' && !Array.isArray(s))
    : normalizeRewoundSteps(safeReadJsonl(transcriptPath));
  const steps = sliceNowMs !== null
    ? baseSteps.filter((s) => {
        const ms = stepCreatedAtMs(s);
        return !(Number.isFinite(ms) && ms > sliceNowMs);
      })
    : baseSteps;
  let sliceEndMs = sliceNowMs;
  if (sliceEndMs === null && hasPreloadedSteps) {
    for (const s of steps) {
      const ms = stepCreatedAtMs(s);
      if (Number.isFinite(ms) && (sliceEndMs === null || ms > sliceEndMs)) sliceEndMs = ms;
    }
  }
  const baseGetFullStep = createFullStepLoader(logDir);
  const sliceStepIndexSet = isSliceMode
    ? new Set(steps.map((s) => s.step_index).filter((n) => typeof n === 'number'))
    : null;
  const getFullStep = sliceStepIndexSet
    ? (stepIndex) => (sliceStepIndexSet.has(stepIndex) ? baseGetFullStep(stepIndex) : null)
    : baseGetFullStep;

  const lineageData = options.lineage || loadLineage(options.lineagePath);
  const lineageChain = buildLineageChain(convId, lineageData);
  const rawLedgers = options.ledgers || loadLedgers(options.apiDataDir);
  // 切片模式按切片末端/注入时钟屏蔽未来账本记录
  const ledgers = sliceEndMs !== null && Array.isArray(rawLedgers)
    ? rawLedgers.filter((r) => !(Number.isFinite(r?._tsMs) && r._tsMs > sliceEndMs))
    : rawLedgers;
  const summariesMap = options.summaries || loadConversationSummaries(options.summariesDbPath);
  const rawSummaryMeta = summariesMap?.get(convId);
  // sliceIsRunning 为 boolean 时显式覆写（false 不落 falsy）；切片模式未指定时不沿用宿主当前运行态（属未来信息）
  const summaryMeta = typeof options.sliceIsRunning === 'boolean'
    ? { ...(rawSummaryMeta || {}), isHostRunning: options.sliceIsRunning }
    : (isSliceMode ? { ...(rawSummaryMeta || {}), isHostRunning: false } : rawSummaryMeta);
  const hostIsRunning = summaryMeta ? Boolean(summaryMeta.isHostRunning) : undefined;
  const usedLedgerIds = new Set();

  // Pre-index async callbacks and tri-review status updates
  const {
    taskCompletions,
    subagentCallbacks,
    serverRestarts,
    subagentKills,
    callbackIndices
  } = parseSystemMessages(steps, getFullStep);
  const triJobUpdates = collectTriReviewUpdates(steps, getFullStep);
  const swarmLifecycle = collectSwarmLifecycle(steps, getFullStep);
  const subagentRoundMap = new Map();
  const subagentLabelMap = new Map();

  const userInputIndices = [];
  const systemCallbackIndices = callbackIndices;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].type === 'USER_INPUT') userInputIndices.push(i);
  }
  const hasUserInputAfter = (arrayIdx) => userInputIndices.some((uIdx) => uIdx > arrayIdx);

  // Split steps into user turns: [USER_INPUT? ... next USER_INPUT)
  const turns = [];
  let currentTurn = { userStep: null, userArrayIdx: -1, startIdx: 0, endIdx: steps.length };
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].type === 'USER_INPUT') {
      if (i > currentTurn.startIdx || currentTurn.userStep) {
        currentTurn.endIdx = i;
        turns.push(currentTurn);
      }
      currentTurn = { userStep: steps[i], userArrayIdx: i, startIdx: i + 1, endIdx: steps.length };
    }
  }
  if (currentTurn.userStep || currentTurn.startIdx < steps.length) {
    currentTurn.endIdx = steps.length;
    turns.push(currentTurn);
  }

  const nodes = [];
  const pendingBranchJobs = [];
  const noiseState = {
    pendingNoise: [],
    pendingNoiseTime: '',
    pendingNoiseTimeMs: null,
    pendingNoiseStep: 0
  };

  let rounds = 0;
  let branchCount = 0;
  let totalInputTokens = 0;
  let totalCacheTokens = 0;
  let totalCostCny = 0;
  let totalCostUsd = 0;
  let lastModel = '';
  const detectedLanes = new Set();
  let firstUserTitle = '';
  let lastTurnPlanners = [];

  const pushNoiseItems = (step, arrayIdx, items) => {
    if (!items || items.length === 0) return;
    if (noiseState.pendingNoise.length === 0) {
      noiseState.pendingNoiseTime = formatClock(step.created_at);
      noiseState.pendingNoiseTimeMs = toFiniteMs(step.created_at);
      noiseState.pendingNoiseStep = Number.isSafeInteger(step.step_index) ? step.step_index : arrayIdx;
    }
    noiseState.pendingNoise.push(...items);
  };

  for (const turn of turns) {
    if (turn.userStep) {
      flushNoise(noiseState, nodes);
      let uStep = turn.userStep;
      if (Array.isArray(uStep.truncated_fields) && uStep.truncated_fields.includes('content')) {
        const full = getFullStep(uStep.step_index);
        if (full) uStep = full;
      }
      const rawText = cleanUserInputText(uStep.content || '');
      if (!firstUserTitle && rawText) {
        firstUserTitle = summarizeHeadline(rawText, 36);
      }
      nodes.push({
        id: `user-${Number.isSafeInteger(uStep.step_index) ? uStep.step_index : turn.userArrayIdx}`,
        kind: 'user',
        stepIndex: Number.isSafeInteger(uStep.step_index) ? uStep.step_index : turn.userArrayIdx,
        timestamp: formatClock(uStep.created_at),
        timestampMs: toFiniteMs(uStep.created_at),
        title: '你',
        briefSummary: buildPlainBrief('user', { content: rawText }),
        content: rawText
      });
    }

    // 1. Parse every PLANNER_RESPONSE inside this turn
    const turnPlanners = [];
    let idx = turn.startIdx;
    while (idx < turn.endIdx) {
      let step = steps[idx];
      if (step.type !== 'PLANNER_RESPONSE') {
        idx++;
        continue;
      }
      if (
        Array.isArray(step.truncated_fields) &&
        (step.truncated_fields.includes('tool_calls') || step.truncated_fields.includes('content'))
      ) {
        const full = getFullStep(step.step_index);
        if (full) step = full;
      }

      const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
      const genericOutputs = [];
      let lookAhead = idx + 1;
      while (lookAhead < turn.endIdx && genericOutputs.length < toolCalls.length) {
        if (steps[lookAhead].type === 'GENERIC') {
          let gStep = steps[lookAhead];
          if (Array.isArray(gStep.truncated_fields) && gStep.truncated_fields.includes('content')) {
            const full = getFullStep(gStep.step_index);
            if (full) gStep = full;
          }
          genericOutputs.push(gStep);
          lookAhead++;
        } else {
          break;
        }
      }

      let hasLaterStepAfterToolCalls = false;
      for (let k = lookAhead; k < steps.length; k++) {
        const kt = steps[k]?.type;
        if (kt === 'PLANNER_RESPONSE' || kt === 'USER_INPUT') {
          hasLaterStepAfterToolCalls = true;
          break;
        }
      }

      const branches = [];
      const localNoise = [];
      let missingBranchGenerics = 0;
      let hasCardTool = false;
      let hasAskCard = false;
      let hasDeliveryCard = false;
      let hasActionTool = false;
      let hasExecAction = false;

      for (let t = 0; t < toolCalls.length; t++) {
        const tc = toolCalls[t];
        const tcName = tc?.name || '';
        const mcpToolName = tcName === 'call_mcp_tool' ? unwrapArg(tc?.args?.ToolName) : '';
        if (CARD_TOOL_NAMES.has(tcName)) {
          hasCardTool = true;
          if (tcName.includes('ask')) hasAskCard = true;
          else hasDeliveryCard = true;
        }
        if (['edit_file', 'write_file', 'run_command', 'send_message', 'invoke_subagent'].includes(tcName) || CARD_TOOL_NAMES.has(tcName)) {
          hasActionTool = true;
        }

        const classified = classifyToolCall(tc, genericOutputs[t], step.created_at, {
          convId,
          plannerArrayIdx: idx,
          plannerStepIndex: Number.isSafeInteger(step.step_index) ? step.step_index : idx,
          plannerModel: step.model || lastModel || '',
          toolIndex: t,
          taskCompletions,
          subagentCallbacks,
          serverRestarts,
          subagentKills,
          subagentRoundMap,
          subagentLabelMap,
          triJobUpdates,
          swarmLifecycle,
          brainDir,
          summariesMap,
          hasUserInputAfter,
          hasLaterStepAfterToolCalls,
          isHostRunning: hostIsRunning
        });
        if (
          tcName === 'write_file' ||
          tcName === 'edit_file' ||
          (tcName === 'call_mcp_tool' && mcpToolName === 'apply_edits')
        ) {
          hasExecAction = true;
        } else if (
          tcName === 'run_command' &&
          isSubstantiveRunCommand(tc?.args?.CommandLine, genericOutputs[t], classified.timing)
        ) {
          hasExecAction = true;
        }
        if (classified.kind === 'branch') {
          const b = classified.branch;
          if (!genericOutputs[t] && !hasLaterStepAfterToolCalls && b.status === 'running') {
            missingBranchGenerics++;
          }
          const branchStepKey = Number.isSafeInteger(step.step_index) ? String(step.step_index) : `idx${idx}`;
          b.id = `br-${branchStepKey}-${t}`;
          const fallbackPlannerStep = Number.isSafeInteger(step.step_index) ? step.step_index : idx;
          b.dispatchStepIndex = Number.isSafeInteger(b.dispatchStepIndex)
            ? b.dispatchStepIndex
            : fallbackPlannerStep;
          const startMs = Number.isFinite(classified.timing.createdMs)
            ? classified.timing.createdMs
            : Date.parse(step.created_at || '');
          const endMs = classified.timing.completedMs;
          b.startMs = Number.isFinite(b.startMs)
            ? b.startMs
            : (Number.isFinite(startMs) ? startMs : null);
          if (b.status === 'running') {
            b.completedStepIndex = null;
            b.completedMs = null;
          } else {
            b.completedStepIndex = Number.isSafeInteger(b.completedStepIndex) ? b.completedStepIndex : null;
            if (b.completedStepIndex !== null && b.dispatchStepIndex !== null && b.completedStepIndex < b.dispatchStepIndex) {
              b.completedStepIndex = b.dispatchStepIndex;
            }
            b.completedMs = Number.isFinite(b.completedMs)
              ? b.completedMs
              : (Number.isFinite(endMs) ? endMs : null);
          }
          pendingBranchJobs.push({ branch: b, skipLedger: classified.skipLedger, startMs, endMs });
          if (b.lane === 'subagent' && isHandoffBranch(b.modeTag, b.providerLabel)) {
            if (b.targetConvId && !b.targetTitle) {
              b.targetTitle = lineageData.entries[b.targetConvId]?.title || '';
            } else if (!b.targetConvId && b.artifactPath) {
              const baseArt = path.basename(b.artifactPath);
              const kids = (lineageData.childrenMap.get(convId) || []).filter(
                (c) => c?.handoff_file && path.basename(c.handoff_file) === baseArt
              );
              if (kids.length === 1 && isValidConvId(kids[0].id)) {
                b.targetConvId = kids[0].id;
                if (!b.targetTitle) b.targetTitle = kids[0].title || '';
              }
            }
          }
          b.intentSummary = buildBranchIntent(b);
          b.briefSummary = buildPlainBrief('branch', b);
          b.fullBriefSummary = buildPlainBrief('branch', b, { full: true });
          b.followUpSummary = '';
          b.followUpDetail = '';
          b.checkinNote = null;
          branches.push(b);
          detectedLanes.add(b.lane);
          branchCount++;
        } else {
          localNoise.push(classified.noiseItem);
        }
      }

      const text = String(step.content || '').trim();
      if (step.model) lastModel = step.model;
      const stepCache = Number(step.cache_read_tokens || 0);
      const stepTotalIn = Number(step.input_tokens || 0) + stepCache;
      totalInputTokens += stepTotalIn;
      totalCacheTokens += stepCache;

      turnPlanners.push({
        step,
        arrayIdx: idx,
        stepIndex: Number.isSafeInteger(step.step_index) ? step.step_index : idx,
        createdAt: step.created_at,
        text,
        toolCalls,
        genericCount: genericOutputs.length,
        missingBranchGenerics,
        branches,
        localNoise,
        hasCardTool,
        hasAskCard,
        hasDeliveryCard,
        hasCardMilestone: hasCardTool && text.length > 0,
        hasActionTool,
        hasExecAction,
        stepTotalIn,
        stepCache,
        stepOutput: Number(step.output_tokens || 0),
        role: 'pending',
        mergeInto: null,
        emittedNode: null
      });

      idx = lookAhead;
    }

    // 2. Classify roles within the turn (mainline purification & in-progress protection)
    const PASSIVE_WAIT_CLAUSE_RE = /^(?:(?:好的|收到|明白|了解)[，,\s]*)?(?:(?:我)?(?:已|已经|现已|正|正在)?(?:并行|并发|同步|同时|继续|重新)?(?:派发|派出|发车|出发|发出|发起|提交|启动|投递|安排|委托|发送|通知|暂停|挂起|转入后台|转入异步|将[^，,。！？；;：…\n]{0,20}(?:派发|交由|提交|转入))[^，,。！？；;：…\n]{0,42}|(?:(?:第\s*\d+\s*路|(?:\d+|[两二三四五六七八九十]+)\s*路|各路|全部|所有|上述|这批|该批|本轮|本次|子代理|外援|后台|异步)[^，,。！？；;：…\n]{0,18})(?:现已|已经|已|均已|全部已|全都已|正|正在)(?:全部|均|并行|并发|同步|同时)?(?:发车|出发|派出|派发|发出|启动|提交|投递|安排|委托|转入后台|转入异步|在后台(?:执行|运行|处理|跑)|(?:后台)?(?:执行|运行|处理|跑)中?)[^，,。！？；;：…\n]{0,18}|(?:已|已经)?收到(?:子代理|外援|后台|任务|全部|各路|首路|第\s*\d+\s*路|异步|其)?(?:的)?(?:回执|回报|结果|回复|进展|反馈)|(?:正|正在)?(?:在)?(?:后台)?(?:执行|运行|处理|跑)中?[^，,。！？；;：…\n]{0,16}|(?:先|暂|暂时)?(?:正|正在)?(?:继续)?(?:后台)?(?:等待|静待|等候|稍候|等)[^，,。！？；;：…\n]{0,36}|(?:完成后|回传后|返回后|结果回来后|收到(?:结果|回传|回复)后)(?:我会|我将|我再|再)?(?:立即|马上)?(?:查看|核对|处理|继续|收尾|汇总|推进)[^，,。！？；;：…\n]{0,24}|(?:好的|收到|明白|了解))$/;
    const SUBSTANTIVE_RESULT_RE = /(?:已完成|已修复|已修改|已定位|已解决|已落盘|已部署|已生成|已确认[^，,。！？；;\n]{0,12}(?:无|隐患|问题|边界|方案)|全部通过|通过率|复测[^，,。！？；;\n]{0,12}通过|定位(?:到|出)?根因|根因(?:是|为|在|：|:)|结论(?:是|为|如下|：|:)|发现\s*\d+\s*(?:处|个|项)|排查出|查出|失败|报错|异常|超时|受阻|阻塞|打回|驳回|拦截|崩溃|未通过|不通过|错误|冲突|回归|余额不足|限流|无权限|无法|需要(?:你|用户)?(?:拍板|确认|决定|介入))/;
    const DIAGNOSTIC_OR_USER_ACTION_RE = /(?:\?|？|用户|请(?:你|您)?(?:确认|决定|拍板|选择|回复|授权|指示|补充|检查|处理)|待(?:你|您|用户)?(?:确认|决定|拍板|审批|处理)|等待(?:你|您|用户)|(?:HTTP\s*|状态码\s*)[45]\d\d|\b(?:exit\s*(?:code\s*)?[1-9]\d*|ERR_[A-Z0-9_]+|ENOENT|EACCES|EBUSY|EPERM|ETIMEDOUT)\b)/i;
    const isPassiveWaitText = (text = '') => {
      const cleanText = stripMachineNoise(text, 400).trim();
      if (!cleanText) return true;
      if (cleanText.length > 100) return false;
      if (SUBSTANTIVE_RESULT_RE.test(cleanText) || DIAGNOSTIC_OR_USER_ACTION_RE.test(cleanText)) return false;
      const clauses = cleanText
        .split(/[，,。！？；;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (clauses.length === 0) return true;
      return clauses.every((c) => PASSIVE_WAIT_CLAUSE_RE.test(c));
    };

    const CHECKIN_SUBSTANTIVE_BLOCK_RE =
      /(?:失败|报错|异常|超时|受阻|阻塞|打回|驳回|拦截|崩溃|未通过|不通过|错误|冲突|回归|余额不足|限流|无权限|无法|已修复|已修改|已落盘|已部署|已生成|定位(?:到|出)?根因|根因(?:是|为|在|：|:)|结论(?:是|为|如下|：|:)|发现\s*\d+\s*(?:处|个|项)|排查出|查出|改为|切换到|准备(?:直接|改为|先改))/;
    const POST_DISPATCH_SIGNAL_RE =
      /(?:已|已经|现已|正|正在|刚|刚刚)[^，,。！？；;\n]{0,12}(?:派出|派发|发车|发出|启动|分轨|并行|并发|转入后台|转入异步)/;
    const POST_DISPATCH_WAIT_SIGNAL_RE =
      /(?:等待|静待|等候|稍候|等(?:齐|到齐|回传|回来|返回|汇总|收齐|完成|结束)|待[^，,。！？；;\n]{0,14}(?:回传|回来|返回|到齐|收齐|完成|结束|汇总)|观摩|观察|盯|看[^，,。！？；;\n]{0,12}(?:动效|进度|交叉|归队|抽屉)|回传后|到齐后|收齐后|完成后)/;
    const isPostDispatchWaitAnnounce = (text = '') => {
      const cleanText = stripMachineNoise(text, 400).trim();
      if (!cleanText || cleanText.length > 100) return false;
      if (cleanText.includes('\n')) return false;
      if (/(?:^|\n)\s*(?:[-*•+]|\d+[.)、])\s+/.test(cleanText)) return false;
      if (
        SUBSTANTIVE_RESULT_RE.test(cleanText) ||
        DIAGNOSTIC_OR_USER_ACTION_RE.test(cleanText) ||
        CHECKIN_SUBSTANTIVE_BLOCK_RE.test(cleanText)
      ) {
        return false;
      }
      return POST_DISPATCH_SIGNAL_RE.test(cleanText) && POST_DISPATCH_WAIT_SIGNAL_RE.test(cleanText);
    };

    const PASSIVE_CHECKIN_SIMPLE_TOOLS = new Set(['update_focus', 'update_steps', 'schedule']);
    const isOnlyPassiveCheckinTools = (p) => {
      if (
        !p ||
        p.branches.length > 0 ||
        p.hasCardTool ||
        p.hasAskCard ||
        p.hasDeliveryCard ||
        p.hasActionTool ||
        p.hasExecAction
      ) {
        return false;
      }
      return (p.toolCalls || []).every((tc) => {
        const name = tc?.name || '';
        if (PASSIVE_CHECKIN_SIMPLE_TOOLS.has(name)) return true;
        if (name === 'manage_task') {
          const act = unwrapArg(tc?.args?.Action);
          return act === 'list' || act === 'status';
        }
        if (name === 'manage_subagents') {
          return unwrapArg(tc?.args?.Action) === 'list';
        }
        return false;
      });
    };
    const CHECKIN_WAIT_RE =
      /(?:等待|继续等|先等|静待|等候|稍候|等(?:其余|其他|剩余|另外|另一|剩下的|后续|最后(?:\s*\d+)?\s*路?|第\s*\d+\s*路|\d+\s*路|各路|全部|所有|齐|到齐|回传|回来|返回|完成|结束)|等[^，,。！？；;\n]{0,14}(?:核完|跑完|收官|回来|回传|返回|完成|结束)|待(?:其余|其他|剩余|另外|全部|所有|各路|到齐|齐|回传|完成)|其余[^，,。！？；;\n]{0,16}(?:仍在|还在|正在|尚未|未|执行中|运行中|跑中|进行中)|还有\s*\d+\s*路)/;
    const CHECKIN_ACK_SIGNAL_RE =
      /(?:收到|回传|回报|回执|回复|返回|归队|到齐|完成|结束|分支|子代理|外援|阶段|首路|第\s*\d+\s*路|\d+\s*路)/;
    const isCheckinAckText = (text = '') => {
      const cleanText = stripMachineNoise(text, 400).trim();
      if (!cleanText || cleanText.length > 100) return false;
      if (/(?:^|\n)\s*(?:[-*•+]|\d+[.)、])\s+/.test(cleanText)) return false;
      if (cleanText.split('\n').length > 2) return false;
      if (DIAGNOSTIC_OR_USER_ACTION_RE.test(cleanText) || CHECKIN_SUBSTANTIVE_BLOCK_RE.test(cleanText)) {
        return false;
      }
      if (!CHECKIN_WAIT_RE.test(cleanText)) return false;
      if (CHECKIN_ACK_SIGNAL_RE.test(cleanText)) return true;
      const clauses = cleanText
        .split(/[，,。！？；;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return clauses.length > 0 && clauses.every((c) => PASSIVE_WAIT_CLAUSE_RE.test(c));
    };

    for (let i = 0; i < turnPlanners.length; i++) {
      const p = turnPlanners[i];
      if (!isOnlyPassiveCheckinTools(p)) continue;
      if (!p.text || !isCheckinAckText(p.text)) continue;

      let prevIdx = i - 1;
      while (prevIdx >= 0) {
        const prev = turnPlanners[prevIdx];
        if (isOnlyPassiveCheckinTools(prev) && !prev.text) {
          prevIdx--;
          continue;
        }
        break;
      }
      const prevBoundary = prevIdx >= 0 ? turnPlanners[prevIdx].arrayIdx : turn.startIdx - 1;

      const inFlight = [];
      const justReturned = [];
      for (let k = 0; k < i; k++) {
        for (const b of turnPlanners[k].branches) {
          if (!b.isAsync || isHandoffBranch(b.modeTag, b.providerLabel) || b.status === 'blocked') {
            continue;
          }
          if (b.status === 'running' || (Number.isInteger(b._cbArrayIdx) && b._cbArrayIdx > p.arrayIdx)) {
            inFlight.push(b);
          } else if (
            b.status !== 'running' &&
            Number.isInteger(b._cbArrayIdx) &&
            b._cbArrayIdx > prevBoundary &&
            b._cbArrayIdx < p.arrayIdx
          ) {
            justReturned.push(b);
          }
        }
      }

      if (inFlight.length > 0 && justReturned.length > 0) {
        p.role = 'checkinAck';
        const cleanBrief = trimBriefText(stripMachineNoise(p.text, 400).trim(), 64);
        for (const b of justReturned) {
          b.checkinNote = {
            stepIndex: p.stepIndex,
            timestamp: p.createdAt || '',
            brief: cleanBrief,
            text: p.text
          };
        }
      }
    }

    let seenAsyncBranchInTurn = false;
    for (let i = 0; i < turnPlanners.length; i++) {
      const p = turnPlanners[i];
      if (p.branches.some((b) => b.isAsync)) seenAsyncBranchInTurn = true;
      if (p.role !== 'pending') continue;
      if (
        p.branches.length === 0 &&
        p.toolCalls.length === 0 &&
        !p.hasCardTool &&
        !p.hasActionTool &&
        !p.hasExecAction &&
        p.text.length > 0 &&
        seenAsyncBranchInTurn
      ) {
        const nextPlannerIdx = i + 1 < turnPlanners.length ? turnPlanners[i + 1].arrayIdx : turn.endIdx;
        const hasCallbackBetween = systemCallbackIndices.some(
          (cbIdx) => cbIdx > p.arrayIdx && cbIdx < nextPlannerIdx
        );
        const hasRunningAsyncBefore = turnPlanners
          .slice(0, i)
          .some((prev) => prev.branches.some((b) => b.isAsync && b.status === 'running'));
        if (hasCallbackBetween || hasRunningAsyncBefore) {
          if (isPassiveWaitText(p.text)) {
            p.role = 'waitAck';
          } else {
            let prevIdx = i - 1;
            while (prevIdx >= 0) {
              const prev = turnPlanners[prevIdx];
              if (isOnlyPassiveCheckinTools(prev) && !prev.text) {
                prevIdx--;
                continue;
              }
              break;
            }
            const prevP = prevIdx >= 0 ? turnPlanners[prevIdx] : null;
            const prevHasAsyncDispatch = Boolean(
              prevP &&
              prevP.branches.some((b) => b.isAsync && !isHandoffBranch(b.modeTag, b.providerLabel))
            );
            const hasCallbackBeforeP = Boolean(
              prevP && (
                systemCallbackIndices.some((cbIdx) => cbIdx > prevP.arrayIdx && cbIdx < p.arrayIdx) ||
                prevP.branches.some((b) => Number.isInteger(b._cbArrayIdx) && b._cbArrayIdx < p.arrayIdx)
              )
            );
            if (prevHasAsyncDispatch && !hasCallbackBeforeP && isPostDispatchWaitAnnounce(p.text)) {
              p.role = 'waitAck';
            }
          }
        }
      }
    }

    let lastKeptMilestone = null;
    for (let i = 0; i < turnPlanners.length; i++) {
      const p = turnPlanners[i];
      if (p.role === 'waitAck' || p.role === 'checkinAck') continue;

      if (!p.text && p.branches.length === 0 && p.localNoise.length > 0) {
        p.role = 'silentNoise';
        continue;
      }
      if (!p.text && p.branches.length === 0 && p.localNoise.length === 0) {
        p.role = 'silentNoise';
        continue;
      }

      // Card short-tail merge (<120 chars, no tools, follows a card milestone)
      if (
        p.branches.length === 0 &&
        p.toolCalls.length === 0 &&
        p.text.length > 0 &&
        p.text.length < 120 &&
        lastKeptMilestone &&
        lastKeptMilestone.hasCardTool
      ) {
        p.role = 'cardTailMerge';
        p.mergeInto = lastKeptMilestone;
        continue;
      }

      // Check whether any visible planner node follows in this turn
      let hasLaterVisible = false;
      for (let j = i + 1; j < turnPlanners.length; j++) {
        const q = turnPlanners[j];
        if (q.role === 'waitAck' || q.role === 'checkinAck') continue;
        if (q.branches.length > 0) {
          hasLaterVisible = true;
          break;
        }
        if (q.text.length > 0) {
          const isShortTailAfterP = p.hasCardTool && q.toolCalls.length === 0 && q.text.length < 120;
          if (!isShortTailAfterP) {
            hasLaterVisible = true;
            break;
          }
        }
      }

      if (p.branches.length === 0 && !p.hasCardMilestone && p.localNoise.length > 0 && hasLaterVisible) {
        p.role = 'progressNudge';
        continue;
      }

      p.role = 'keep';
      lastKeptMilestone = p;
    }

    // 3. Resolve followUpSummary and mainConcurrentDuringBranches for branches
    const PASSIVE_WAIT_TOOLS = new Set([
      'update_focus',
      'update_steps',
      'manage_task',
      'manage_subagents',
      'schedule'
    ]);
    const isSubstantiveMainStep = (q) => {
      if (!q || q.role === 'waitAck' || q.role === 'checkinAck' || q.role === 'cardTailMerge') {
        return false;
      }
      if (q.branches.length > 0 || q.hasExecAction || q.hasActionTool || q.hasCardMilestone) {
        return true;
      }
      const hasSubstantiveTool = (q.toolCalls || []).some((tc) => {
        const name = tc?.name || '';
        if (!name || PASSIVE_WAIT_TOOLS.has(name)) return false;
        if (name === 'call_mcp_tool') {
          const mcpTool = unwrapArg(tc?.args?.ToolName);
          if (mcpTool === 'tri_review_job_status' || mcpTool === 'tri_review_list_outputs') {
            return false;
          }
        }
        return true;
      });
      if (hasSubstantiveTool) return true;
      if (q.role === 'keep' && q.text && !isPassiveWaitText(q.text)) {
        return true;
      }
      return false;
    };
    const FOLLOWUP_KW_RE = /跳过|降级|兜底|回退|切换|修改|修复|返修|第\s*\d+\s*轮|继续|授权|预算|卡片|汇总|交付|汇报|确认|复测/;
    for (const p of turnPlanners) {
      if (p.role !== 'keep' || p.branches.length === 0) {
        p.mainConcurrentDuringBranches = false;
        continue;
      }
      const activeBranches = p.branches.filter((b) => b.status !== 'blocked');
      let hasConcurrentWork = false;
      if (activeBranches.length > 0) {
        for (const b of activeBranches) {
          const startIdx = Number.isInteger(b._dispatchArrayIdx) ? b._dispatchArrayIdx : p.arrayIdx;
          const endIdx = b.status === 'running'
            ? turn.endIdx
            : (Number.isInteger(b._cbArrayIdx) ? b._cbArrayIdx : -1);
          if (
            endIdx > startIdx &&
            turnPlanners.some((q) => q.arrayIdx > startIdx && q.arrayIdx < endIdx && isSubstantiveMainStep(q))
          ) {
            hasConcurrentWork = true;
            break;
          }
        }
      }
      p.mainConcurrentDuringBranches = hasConcurrentWork;
      for (const b of p.branches) {
        if (b.status !== 'running') {
          const anchorIdx = Number.isInteger(b._cbArrayIdx) ? b._cbArrayIdx : b._dispatchArrayIdx;
          const nextStep = turnPlanners.find(
            (q) =>
              q.arrayIdx > anchorIdx &&
              q.role !== 'waitAck' &&
              q.role !== 'checkinAck' &&
              q.role !== 'cardTailMerge' &&
              (q.text.length > 0 || q.branches.length > 0 || q.hasActionTool)
          );
          if (nextStep) {
            const textHit = extractChineseSentence(nextStep.text, 72, FOLLOWUP_KW_RE);
            if (textHit) {
              b.followUpSummary = textHit;
              b.followUpDetail = nextStep.text;
            } else if (nextStep.hasActionTool) {
              const tcNames = nextStep.toolCalls.map((t) => t?.name || '');
              if (tcNames.some((n) => n === 'edit_file' || n === 'write_file')) {
                b.followUpSummary = '主控已按结果修改代码并继续推进';
              } else if (nextStep.branches.some((nb) => nb.lane === 'review' || nb.lane === 'relay')) {
                b.followUpSummary = '主控已切通道或发起下一轮复核';
              } else if (nextStep.branches.some((nb) => nb.modeTag?.includes('send_message'))) {
                b.followUpSummary = '主控已向子代理发送后续指令';
              } else if (nextStep.hasAskCard) {
                b.followUpSummary = '主控已汇总结果并弹出卡片待确认';
              } else if (nextStep.hasCardTool) {
                b.followUpSummary = '主控已展示最终交付文件列表';
              }
              b.followUpDetail = nextStep.text || b.followUpSummary;
            }
          }
        }
        delete b._dispatchArrayIdx;
        delete b._cbArrayIdx;
        if ((b.status === 'ok' || b.status === 'warn') && b.lane !== 'local') {
          const plannerModel = p.step?.model || lastModel || 'Gemini';
          const payloadInteract = stripMachineNoise([
            b.modeTag ? `工种：${b.modeTag}` : '',
            `状态：${b.status}（${b.statusLabel || ''}）`,
            b.intentSummary ? `交办：${b.intentSummary}` : '',
            (b.fullBriefSummary || b.briefSummary) ? `结论：${b.fullBriefSummary || b.briefSummary}` : ''
          ].filter(Boolean).join('\n'), 760);
          const cleanedInteract = [
            `主控：${describePlannerPersona(plannerModel)}`,
            `外援：${describePersonaRole(b.providerLabel || b.laneLabel || '外援', b.lane, b.modeTag)}`,
            payloadInteract
          ].filter(Boolean).join('\n').slice(0, 900);
          if (cleanedInteract.replace(/\s+/g, '').length >= 25) {
            b.interactionHash = computeContentHash('branch_interaction_v3', cleanedInteract);
            b.interactionTargetText = cleanedInteract;
          } else {
            b.interactionHash = '';
            b.interactionTargetText = '';
          }
        } else {
          b.interactionHash = '';
          b.interactionTargetText = '';
        }
        b.aiInteraction = null;
      }
    }

    // 4. Emit purified nodes for this turn
    const turnHadMilestone = turnPlanners.some(
      (tp) => (tp.role === 'keep' && (tp.branches.length > 0 || tp.hasDeliveryCard)) || tp.hasExecAction
    );
    for (const p of turnPlanners) {
      if (p.role === 'checkinAck') continue;
      if (p.role === 'silentNoise') {
        pushNoiseItems(p.step, p.arrayIdx, p.localNoise);
        continue;
      }
      if (p.role === 'waitAck') {
        const brief = trimBriefText(stripMachineNoise(p.text), 48) || '等待异步后台任务回传';
        pushNoiseItems(p.step, p.arrayIdx, [{ tool: '等待', detail: brief, durationMs: null }]);
        continue;
      }
      if (p.role === 'progressNudge') {
        pushNoiseItems(p.step, p.arrayIdx, p.localNoise);
        if (p.text) {
          const brief = trimBriefText(stripMachineNoise(p.text), 48) || '阶段进度播报';
          pushNoiseItems(p.step, p.arrayIdx, [{ tool: '播报', detail: brief, durationMs: null }]);
        }
        continue;
      }
      if (p.role === 'cardTailMerge' && p.mergeInto?.emittedNode) {
        const targetNode = p.mergeInto.emittedNode;
        targetNode.conclusion = targetNode.conclusion
          ? `${targetNode.conclusion}\n\n${p.text}`
          : p.text;
        if (p.text) targetNode.hasRealText = true;
        continue;
      }

      pushNoiseItems(p.step, p.arrayIdx, p.localNoise);
      flushNoise(noiseState, nodes);

      rounds++;
      const emitted = {
        id: `plan-${p.stepIndex}`,
        kind: 'planner',
        stepIndex: p.stepIndex,
        timestamp: formatClock(p.createdAt),
        timestampMs: toFiniteMs(p.createdAt),
        model: p.step.model || lastModel || 'Antigravity',
        inputTokens: p.stepTotalIn,
        cacheReadTokens: p.stepCache,
        outputTokens: p.stepOutput,
        title: classifyPlannerPhaseTitle({
          text: p.text,
          branches: p.branches,
          hasCardTool: p.hasCardTool,
          hasAskCard: p.hasAskCard
        }),
        hasRealText: Boolean(p.text),
        mainConcurrentDuringBranches: Boolean(p.mainConcurrentDuringBranches),
        briefSummary: buildPlainBrief('planner', { text: p.text, branches: p.branches }),
        conclusion: p.text || `调度了 ${p.branches.length} 路并发协作`,
        branches: p.branches,
        _hasDeliveryCard: p.hasDeliveryCard,
        _turnHadMilestone: turnHadMilestone
      };
      p.emittedNode = emitted;
      nodes.push(emitted);
    }
    lastTurnPlanners = turnPlanners;
  }

  flushNoise(noiseState, nodes);

  // Phase 1.9 + Phase 2: Collect 1-layer subagent jobs first so parent & child direct-API ledgers are assigned globally
  const scannedSubUuids = new Set([convId]);
  const subagentPendingList = [];
  let runningCount = 0;
  for (const node of nodes) {
    if (node.kind !== 'planner' || !Array.isArray(node.branches)) continue;
    for (const b of node.branches) {
      if (b.status === 'running') runningCount++;
      if (b.lane === 'subagent' && b.subConvId && !scannedSubUuids.has(b.subConvId)) {
        scannedSubUuids.add(b.subConvId);
        const subSummary = summariesMap?.get(b.subConvId);
        const subIsHostRunning = typeof subSummary?.isHostRunning === 'boolean'
          ? subSummary.isHostRunning
          : (b.status === 'running' ? hostIsRunning : false);
        const collected = collectSubagentNestedJobs(b.subConvId, {
          brainDir,
          isHostRunning: subIsHostRunning
        });
        if (collected && collected.jobs.length > 0) {
          subagentPendingList.push({ parentBranch: b, jobs: collected.jobs });
        }
      }
    }
  }

  const allDirectScopeJobs = [
    ...pendingBranchJobs,
    ...subagentPendingList.flatMap((entry) => entry.jobs)
  ];
  const assignedPaperQaMap = assignPaperQaLedgers(allDirectScopeJobs, ledgers, usedLedgerIds);
  const assignedDirectMap = assignDirectApiLedgers(allDirectScopeJobs, ledgers, usedLedgerIds);

  for (const job of pendingBranchJobs) {
    const b = job.branch;
    const acct = applyBranchLedgerAccounting(
      b,
      job.skipLedger,
      job.startMs,
      job.endMs,
      ledgers,
      usedLedgerIds,
      getBranchDirectApiFamilies(b).length > 0 ? (assignedDirectMap.get(job) || []) : null,
      b._isPaperQa ? (assignedPaperQaMap.get(job) || []) : null
    );
    totalCostCny += acct.costCny;
    totalCostUsd += acct.costUsd;
    b.intentSummary = buildBranchIntent(b);
    b.briefSummary = buildPlainBrief('branch', b);
    b.fullBriefSummary = buildPlainBrief('branch', b, { full: true });
  }

  let nestedExternalCount = 0;
  for (const entry of subagentPendingList) {
    const b = entry.parentBranch;
    const nested = finalizeSubagentNestedJobs(entry.jobs, {
      ledgers,
      usedLedgerIds,
      assignedDirectMap,
      assignedPaperQaMap
    });
    if (nested && nested.items.length > 0) {
      b.nestedExternal = nested.items;
      totalCostCny += nested.costCny;
      totalCostUsd += nested.costUsd;
      nestedExternalCount += nested.items.length;
      for (const nl of nested.lanes) detectedLanes.add(nl);
      const nestedCostParts = [];
      if (nested.costCny > 0) nestedCostParts.push(`¥${nested.costCny.toFixed(2)}`);
      if (nested.costUsd > 0) nestedCostParts.push(`$${nested.costUsd.toFixed(3)}`);
      b.costText = nestedCostParts.length > 0
        ? `含外调 ${nestedCostParts.join(' + ')}`
        : `含 ${nested.items.length} 次外调`;
    }
  }

  const finalNodes = mergeDialogueGroups(nodes);

  const selfLineage = lineageData.entries[convId];
  const title = summaryMeta?.title || selfLineage?.title || firstUserTitle || `对话 ${convId.slice(0, 8)}`;
  const cacheRate = totalInputTokens > 0 ? Math.min(100, Math.round((totalCacheTokens / totalInputTokens) * 100)) : 0;
  let updatedAtIso = '';
  if (!isSliceMode) {
    updatedAtIso = fs.statSync(transcriptPath).mtime.toISOString();
  } else if (sliceEndMs !== null) {
    updatedAtIso = new Date(sliceEndMs).toISOString();
  } else {
    try {
      updatedAtIso = fs.statSync(transcriptPath).mtime.toISOString();
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
      updatedAtIso = new Date(0).toISOString();
    }
  }
  const liveActivity = computeLiveActivity({
    summaryMeta,
    steps,
    turns,
    lastTurnPlanners,
    finalNodes,
    runningCount,
    callbackIndices,
    serverRestarts,
    lastModel,
    getFullStep
  });

  return {
    id: convId,
    title,
    updatedAt: updatedAtIso,
    model: lastModel || 'Antigravity',
    lanes: [...detectedLanes],
    summary: {
      rounds,
      branches: branchCount,
      runningCount,
      nestedExternalCount,
      totalCostCny: Math.round(totalCostCny * 100) / 100,
      totalCostUsd: Math.round(totalCostUsd * 1000) / 1000,
      cacheRate
    },
    liveActivity,
    lineage: lineageChain,
    nodes: finalNodes
  };
}

function scanConversationEntry(convId, tp, mtimeMs, size, lineageData, summariesMap = null) {
  let raw = '';
  try {
    raw = fs.readFileSync(tp, 'utf8');
  } catch {
    return null;
  }
  const rawSteps = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        rawSteps.push(obj);
      }
    } catch {
      // ignore malformed lines
    }
  }
  const steps = normalizeRewoundSteps(rawSteps);
  const getFullStep = createFullStepLoader(path.dirname(tp));
  const lanes = new Set();
  const summaryMeta = summariesMap?.get(convId);
  let title = summaryMeta?.title || lineageData.entries[convId]?.title || '';
  let hasUserInput = false;
  let hasSubagentSender = false;
  let branchCount = 0;
  let runningCount = 0;
  let bgRunningCount = 0;

  const taskCompletions = new Set();
  const taskCompletionOutputs = new Map();
  const subagentCallbacks = new Map();
  const serverRestarts = [];
  const userInputIndices = [];
  const triJobUpdates = collectTriReviewUpdates(steps, () => null);

  for (let i = 0; i < steps.length; i++) {
    const obj = steps[i];
    if (obj.type === 'USER_INPUT') {
      hasUserInput = true;
      userInputIndices.push(i);
      if (!title && obj.content) {
        title = summarizeHeadline(cleanUserInputText(obj.content), 34);
      }
    } else if (obj.type === 'SYSTEM_MESSAGE') {
      let stepObj = obj;
      let rawContent = String(stepObj.content || '');
      let parsed = parseSystemLifecycleMessage(rawContent);
      if (
        !parsed &&
        Array.isArray(stepObj.truncated_fields) &&
        stepObj.truncated_fields.includes('content')
      ) {
        const full = getFullStep(stepObj.step_index);
        if (full) {
          stepObj = full;
          rawContent = String(stepObj.content || '');
          parsed = parseSystemLifecycleMessage(rawContent);
        }
      }
      if (SUBAGENT_SENDER_RE.test(rawContent)) {
        hasSubagentSender = true;
      }
      if (!parsed) continue;
      if (parsed.type === 'task') {
        if (parsed.sender) {
          taskCompletions.add(parsed.sender);
          if (!parsed.canceled && parsed.output) taskCompletionOutputs.set(parsed.sender, parsed.output);
        }
        if (parsed.taskId) {
          taskCompletions.add(parsed.taskId);
          if (!parsed.canceled && parsed.output) taskCompletionOutputs.set(parsed.taskId, parsed.output);
        }
      } else if (parsed.type === 'subagent') {
        if (!subagentCallbacks.has(parsed.subId)) subagentCallbacks.set(parsed.subId, []);
        subagentCallbacks.get(parsed.subId).push({ arrayIdx: i, consumed: false, kind: parsed.kind });
      } else if (parsed.type === 'server_restart') {
        serverRestarts.push({
          arrayIdx: i,
          stopsSubagents: parsed.stopsSubagents,
          stopsBgTasks: parsed.stopsBgTasks
        });
      }
    }
  }

  if (!hasUserInput && hasSubagentSender) return null;

  const subagentKills = collectSubagentKills(steps, getFullStep);
  const scanTermCtx = { serverRestarts, subagentKills };
  const knownSubUuids = new Set();
  let idx = 0;
  while (idx < steps.length) {
    const obj = steps[idx];
    if (obj.type !== 'PLANNER_RESPONSE' || !Array.isArray(obj.tool_calls)) {
      idx++;
      continue;
    }
    const tcs = obj.tool_calls;
    const generics = [];
    let lookAhead = idx + 1;
    while (lookAhead < steps.length && generics.length < tcs.length) {
      if (steps[lookAhead].type === 'GENERIC') {
        generics.push(steps[lookAhead]);
        lookAhead++;
      } else {
        break;
      }
    }

    for (let t = 0; t < tcs.length; t++) {
      const tc = tcs[t];
      const g = generics[t];
      const gContent = String(g?.content || '');
      const name = tc?.name || '';
      const cmd = unwrapArg(tc?.args?.CommandLine);

      const isBgTaskStep = () => {
        const taskMatch = gContent.match(/Tool is running as a background task with task id:\s*([^\s]+)/i);
        const isBg = g?.status === 'RUNNING' || Boolean(taskMatch);
        if (!isBg) return false;
        const bgId = taskMatch?.[1] || (Number.isInteger(g?.step_index) ? `${convId}/task-${g.step_index}` : '');
        if (bgId && taskCompletions.has(bgId)) return false;
        if (findEarliestBgRestart(idx, serverRestarts)) return false;
        return true;
      };

      if (name === 'run_command') {
        const bgRunning = isBgTaskStep();
        if (bgRunning) bgRunningCount++;
        if (isActualScriptInvocation(cmd, 'relay_coder.py')) {
          lanes.add('relay');
          branchCount++;
          if (bgRunning) runningCount++;
        } else if (isActualScriptInvocation(cmd, 'astra_peer_review.py')) {
          lanes.add('review');
          branchCount++;
          if (bgRunning) runningCount++;
        } else if (
          isActualScriptInvocation(cmd, 'gate3_blind_review.py') ||
          (isActualScriptInvocation(cmd, 'gate2_render_pages.py') && /--vision-review\b/i.test(cmd)) ||
          (isActualScriptInvocation(cmd, 'run_paper_qa.py') &&
            (!/--mode(?:=|\s+)format-only\b/i.test(cmd) || /--vision-review\b/i.test(cmd)))
        ) {
          lanes.add('review');
          branchCount++;
          if (bgRunning) runningCount++;
        } else if (isActualScriptInvocation(cmd, 'gemini_offload.py')) {
          lanes.add('offload');
          branchCount++;
          if (bgRunning) runningCount++;
        } else if (isActualScriptInvocation(cmd, [...DIRECT_API_SCRIPT_NAMES, ...LEGAL_MCP_LAUNCHER_CLIENTS.map((c) => c.script), ...DOMAIN_EXTERNAL_API_SCRIPTS])) {
          lanes.add('offload');
          branchCount++;
          if (bgRunning) runningCount++;
        } else if (isActualScriptInvocation(cmd, ['handoff.py', 'conv_handoff.py', 'spawn_conv.py']) || isCreateConvInvocation(cmd)) {
          lanes.add('subagent');
          branchCount++;
          if (bgRunning) runningCount++;
        } else if (
          tc?.args?.IsDaemon !== true &&
          tc?.args?.IsDaemon !== 'true' &&
          (() => {
            const wrapped = detectWrappedExternalApiInvocation(cmd, {
              cwd: unwrapArg(tc?.args?.Cwd)
            });
            if (wrapped) {
              lanes.add(wrapped.spec.lane);
              branchCount++;
              if (bgRunning) runningCount++;
              return true;
            }
            const taskMatch = gContent.match(/Tool is running as a background task with task id:\s*([^\s]+)/i);
            const isBg = g?.status === 'RUNNING' || Boolean(taskMatch);
            const bgId = taskMatch?.[1] || (isBg && Number.isInteger(g?.step_index) ? `${convId}/task-${g.step_index}` : '');
            const resolvedOutput = (bgId ? taskCompletionOutputs.get(bgId) : '') || gContent;
            if (detectLocalModelInvocation(cmd, {
              toolSummary: unwrapArg(tc?.args?.toolSummary),
              outputText: resolvedOutput,
              cwd: unwrapArg(tc?.args?.Cwd)
            })) {
              lanes.add('local');
              branchCount++;
              if (bgRunning) runningCount++;
              return true;
            }
            return false;
          })()
        ) {
          // Handled inside wrapped external API / local model check
        }
      } else if (
        (name === 'call_mcp_tool' && /yuandian|deli-legal/i.test(unwrapArg(tc?.args?.ServerName))) ||
        /^mcp_(?:yuandian|deli)[-_]legal_/i.test(name)
      ) {
        lanes.add('offload');
        branchCount++;
      } else if (name === 'call_mcp_tool' && unwrapArg(tc?.args?.ServerName).includes('tri-review')) {
        lanes.add('tri');
        const mcpTool = unwrapArg(tc?.args?.ToolName) || 'tri_review';
        const isDispatch = mcpTool.includes('dispatch');
        const isStatusOrList = mcpTool === 'tri_review_job_status' || mcpTool === 'tri_review_list_outputs';
        if (isStatusOrList) {
          const matchedConsumed = triJobUpdates.some(
            (u) => u.plannerArrayIdx === idx && u.toolIndex === t && u.consumed
          );
          if (!matchedConsumed) {
            branchCount++;
          }
        } else if (isDispatch) {
          branchCount++;
          const timingBody = parseGenericTiming(gContent).body;
          const candidates = matchTriJobCandidates(timingBody, idx, t, triJobUpdates);
          if (candidates.length > 0) {
            for (const c of candidates) c.consumed = true;
            const latest = candidates[candidates.length - 1];
            const statusStr = String(latest.json?.status || latest.body || '').toLowerCase();
            if (
              !latest.hasError &&
              !/\b(failed|error|partial|degraded)\b/.test(statusStr) &&
              /\b(running|pending|queued|in_progress)\b/.test(statusStr)
            ) {
              runningCount++;
            }
          } else {
            const dispatchStatusStr = String(tryParseEmbeddedJson(timingBody)?.status || timingBody || '').toLowerCase();
            if (
              !g?.error &&
              g?.status !== 'ERROR' &&
              !/\b(failed|error|completed|finished|done)\b/.test(dispatchStatusStr) &&
              /\b(running|pending|queued|in_progress)\b/.test(dispatchStatusStr)
            ) {
              runningCount++;
            }
          }
        } else {
          branchCount++;
        }
      } else if (name === 'invoke_subagent') {
        lanes.add('subagent');
        branchCount++;
        const invokeHasError = Boolean(g?.error) || g?.status === 'ERROR';
        const subIdMatch = gContent.match(/"conversationId"\s*:\s*"([a-zA-Z0-9_-]{8,64})"/);
        const subUuid = subIdMatch ? subIdMatch[1] : '';
        if (!invokeHasError && subUuid) {
          knownSubUuids.add(subUuid);
          const callbacks = subagentCallbacks.get(subUuid) || [];
          const cb = callbacks.find((c) => !c.consumed && c.arrayIdx > idx);
          const term = findEarliestSubagentTermination(subUuid, idx, scanTermCtx);
          if (term && (!cb || term.arrayIdx < cb.arrayIdx)) {
            // Settled by server restart or explicit kill; do not consume later callback
          } else if (cb) {
            cb.consumed = true;
          } else {
            runningCount++;
          }
        } else if (!invokeHasError && (!g || g.status === 'RUNNING')) {
          if (!findEarliestBgRestart(idx, serverRestarts)) {
            runningCount++;
          }
        }
      } else if (name === 'send_message') {
        lanes.add('subagent');
        branchCount++;
        const sendHasError = Boolean(g?.error) || g?.status === 'ERROR';
        if (!sendHasError) {
          const recipient = unwrapArg(tc?.args?.Recipient);
          const callbacks = recipient ? (subagentCallbacks.get(recipient) || []) : [];
          const cb = callbacks.find((c) => !c.consumed && c.arrayIdx > idx);
          const term = recipient ? findEarliestSubagentTermination(recipient, idx, scanTermCtx) : null;
          if (term && (!cb || term.arrayIdx < cb.arrayIdx)) {
            // Settled by server restart or explicit kill; do not consume later callback
          } else if (cb) {
            cb.consumed = true;
          } else if (knownSubUuids.has(recipient) && !userInputIndices.some((uIdx) => uIdx > idx)) {
            runningCount++;
          }
        }
      } else if (name === 'swarm') {
        const swarmAction = unwrapArg(tc?.args?.action).trim().toLowerCase();
        if (swarmAction === 'add' || swarmAction === 'model') {
          lanes.add('subagent');
          branchCount++;
        }
      } else if (name === 'run_workflow') {
        lanes.add('subagent');
        branchCount++;
        if (!g?.error && g?.status !== 'ERROR') {
          if (!g) {
            if (!findEarliestBgRestart(idx, serverRestarts)) runningCount++;
          } else if (isBgTaskStep()) {
            runningCount++;
          }
        }
      }
    }

    idx = lookAhead;
  }

  return {
    id: convId,
    title: title || `对话 ${convId.slice(0, 8)}`,
    updatedAt: new Date(mtimeMs).toISOString(),
    sizeBytes: size,
    lanes: [...lanes],
    branchCount,
    runningCount,
    bgRunningCount,
    isHostRunning: Boolean(summaryMeta?.isHostRunning),
    hasLineage: Boolean(lineageData.entries[convId] || lineageData.childrenMap.has(convId))
  };
}

export function listRecentConversations(limit = 30, options = {}) {
  const brainDir = options.brainDir || DEFAULT_BRAIN_DIR;
  if (!fs.existsSync(brainDir)) return [];

  const lineageData = options.lineage || loadLineage(options.lineagePath);
  const summariesMap = options.summaries || loadConversationSummaries(options.summariesDbPath);
  const dirs = fs.readdirSync(brainDir);
  const candidates = [];

  for (const id of dirs) {
    if (!isValidConvId(id)) continue;
    const tp = path.join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl');
    if (!fs.existsSync(tp)) continue;
    try {
      const stat = fs.statSync(tp);
      candidates.push({ id, tp, mtimeMs: stat.mtimeMs, size: stat.size });
    } catch {
      // ignore inaccessible folders
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const scanLimit = Math.min(candidates.length, Math.max(limit * 3, 60));
  const results = [];

  for (let i = 0; i < scanLimit && results.length < limit; i++) {
    const c = candidates[i];
    const entry = scanConversationEntry(c.id, c.tp, c.mtimeMs, c.size, lineageData, summariesMap);
    if (entry) results.push(entry);
  }

  const includeConvId = typeof options.includeConvId === 'string' ? options.includeConvId.trim() : '';
  if (isValidConvId(includeConvId) && !results.some((r) => r.id === includeConvId)) {
    const tp = path.join(brainDir, includeConvId, '.system_generated', 'logs', 'transcript.jsonl');
    if (fs.existsSync(tp)) {
      try {
        const stat = fs.statSync(tp);
        const entry = scanConversationEntry(includeConvId, tp, stat.mtimeMs, stat.size, lineageData, summariesMap);
        if (entry) results.unshift(entry);
      } catch {
        // ignore inaccessible folder
      }
    }
  }

  return results;
}

export function getSharedDataSignature(options = {}) {
  const lineagePath = options.lineagePath || DEFAULT_LINEAGE_PATH;
  const apiDataDir = typeof options.apiDataDir === 'string' && options.apiDataDir.trim()
    ? options.apiDataDir
    : resolveDefaultApiDataDir();
  const summariesDbPath = options.summariesDbPath !== undefined ? options.summariesDbPath : DEFAULT_SUMMARIES_DB_PATH;
  const parts = [statSig(lineagePath)];
  for (const spec of LEDGER_FILES) {
    parts.push(statSig(path.join(apiDataDir, spec.file)));
  }
  parts.push(summariesDbPath ? statSig(summariesDbPath) : '0');
  parts.push(summariesDbPath ? statSig(`${summariesDbPath}-wal`) : '0');
  return parts.join('|');
}

export function getConversationSignatureDetails(convId, options = {}) {
  if (!isValidConvId(convId)) return null;
  const brainDir = options.brainDir || DEFAULT_BRAIN_DIR;
  const logDir = path.join(brainDir, convId, '.system_generated', 'logs');
  const transcriptSig = statSig(path.join(logDir, 'transcript.jsonl'));
  if (transcriptSig === '0') return null;

  const fullSig = statSig(path.join(logDir, 'transcript_full.jsonl'));
  const sharedSig = options.sharedSig || getSharedDataSignature(options);
  const hash = cryptoHash(`${transcriptSig}|${fullSig}|${sharedSig}`);
  return {
    hash,
    etag: `W/"${hash}"`,
    sharedSig
  };
}

export function getConversationSignature(convId, options = {}) {
  return getConversationSignatureDetails(convId, options)?.etag || null;
}

export {
  isValidConvId,
  readActiveConversationHint,
  loadLineage,
  buildLineageChain,
  loadLedgers,
  loadConversationSummaries,
  normalizeRewoundSteps
} from './parser/sources.mjs';
export { isHandoffBranch, buildPlainBrief } from './parser/text.mjs';
