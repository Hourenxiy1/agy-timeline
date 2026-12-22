#!/usr/bin/env node
// 历史对话时光机磁带抽取 CLI（纯 ESM、零第三方依赖；复用 parser.mjs / diag/tape.mjs / server.mjs）
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadNormalizedTranscriptSteps, parseConversationTimeline } from '../parser.mjs';
import {
  TAPE_SCHEMA,
  detectNumericAnomalies,
  sanitizeTimelineSnapshot,
  toSafeTapeSlug,
  validateTapePayload
} from '../diag/tape.mjs';
import { assertNoSymlinkDirChain, assertNoSymlinkFileChain } from '../server.mjs';
import { resolveDefaultScratchParent } from '../parser/sources.mjs';

const __filename = fileURLToPath(import.meta.url);
const DEFAULT_MAX_FRAMES = 120;
const MAX_CAP_GAP_MS = 1800;

function parseStepMs(step) {
  const raw = step?.created_at ?? step?.createdAt;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== 'string' || !raw) return NaN;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : NaN;
}

/**
 * 分段压缩帧间长空白：
 * - < 400ms：原样保留（非负取整）
 * - 400..1500ms：线性压缩（400 + 0.7 * (raw - 400)）
 * - > 1500ms：对数压缩并硬封顶 1800ms
 * 严格保证单调不减且输出有限非负整数。
 */
export function compressGapMs(rawMs) {
  if (typeof rawMs !== 'number' || !Number.isFinite(rawMs) || rawMs <= 0) return 0;
  const v = Math.round(rawMs);
  if (v < 400) return v;
  if (v <= 1500) {
    return Math.round(400 + (v - 400) * 0.7);
  }
  const linearEnd = 1170; // 400 + 1100 * 0.7
  const extra = Math.log1p((v - 1500) / 1000) * 210;
  return Math.min(MAX_CAP_GAP_MS, Math.round(linearEnd + extra));
}

function classifyStepBoundary(step) {
  if (!step || typeof step !== 'object') return '';
  const type = String(step.type || '').toUpperCase();
  if (type === 'USER_INPUT') return 'user';
  if (type === 'SYSTEM_MESSAGE') {
    const content = String(step.content || '');
    if (/\[Message\]|background task|completed|finished/i.test(content)) return 'callback';
    return '';
  }
  if (type === 'PLANNER_RESPONSE') {
    const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    const hasDispatch = toolCalls.some((tc) => {
      const name = String(tc?.name || tc?.tool || '').toLowerCase();
      if (/invoke_subagent|swarm|run_workflow/.test(name)) return true;
      if (name === 'run_command') {
        const args = tc?.args || tc?.arguments || {};
        if (typeof args === 'object' && args !== null) {
          if (args.WaitMsBeforeAsync !== undefined && Number(args.WaitMsBeforeAsync) <= 2000) return true;
        }
      }
      return false;
    });
    return hasDispatch ? 'dispatch' : 'planner';
  }
  return '';
}

/**
 * 按 USER_INPUT / PLANNER_RESPONSE / 分支派发 / 回调 / 结束边界切片；
 * 超过 maxFrames 时均匀降采样，必保首帧与尾帧。
 */
export function findSliceBoundaries(steps, maxFrames = DEFAULT_MAX_FRAMES) {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  const cap = Number.isInteger(maxFrames) && maxFrames >= 1 ? maxFrames : DEFAULT_MAX_FRAMES;
  const raw = [];
  for (let i = 0; i < steps.length; i++) {
    const boundary = classifyStepBoundary(steps[i]);
    if (boundary) raw.push({ idx: i, boundary });
  }
  const lastIdx = steps.length - 1;
  if (raw.length === 0 || raw[raw.length - 1].idx !== lastIdx) {
    raw.push({ idx: lastIdx, boundary: 'end' });
  } else {
    raw[raw.length - 1] = { idx: lastIdx, boundary: raw[raw.length - 1].boundary || 'end' };
  }
  if (cap === 1) return [raw[raw.length - 1]];
  if (raw.length <= cap) return raw;
  const picked = [raw[0]];
  const innerCount = cap - 2;
  const span = raw.length - 2;
  for (let k = 0; k < innerCount; k++) {
    const pos = 1 + Math.round((k * (span - 1)) / Math.max(1, innerCount - 1));
    const cand = raw[Math.min(raw.length - 2, Math.max(1, pos))];
    if (cand && cand.idx !== picked[picked.length - 1].idx) {
      picked.push(cand);
    }
  }
  const tail = raw[raw.length - 1];
  if (picked[picked.length - 1].idx !== tail.idx) {
    picked.push(tail);
  }
  return picked;
}

function defaultOutputPath(convId, env = process.env) {
  const slug = toSafeTapeSlug(`extract-${String(convId || 'conv').slice(0, 12)}`, 'extract');
  const scratchParent = resolveDefaultScratchParent(env);
  if (scratchParent) {
    try {
      if (fs.statSync(scratchParent).isDirectory()) {
        return path.join(scratchParent, 'timeline-tapes', `${slug}.json`);
      }
    } catch {
      // Scratch parent missing: fall back to temp dir
    }
  }
  return path.join(os.tmpdir(), 'agy-timeline-tapes', `${slug}.json`);
}

function inferSliceRunning(boundary, isLast, finalIsRunning) {
  if (isLast) return typeof finalIsRunning === 'boolean' ? finalIsRunning : false;
  return boundary === 'user' || boundary === 'dispatch' || boundary === 'callback' || boundary === 'planner';
}

export function extractTapeFromSteps(convId, steps, opts = {}) {
  const maxFrames = Number.isInteger(opts.maxFrames) && opts.maxFrames >= 1 ? opts.maxFrames : DEFAULT_MAX_FRAMES;
  const boundaries = findSliceBoundaries(steps, maxFrames);
  const idMap = new Map();
  const baseMs = Date.now();
  const frames = [];
  let prevRawMs = null;
  let tMs = 0;

  for (let fIdx = 0; fIdx < boundaries.length; fIdx++) {
    const { idx, boundary } = boundaries[fIdx];
    const slice = steps.slice(0, idx + 1);
    const tailStep = steps[idx];
    const stepMs = parseStepMs(tailStep);
    const sliceNowMs = Number.isFinite(stepMs)
      ? stepMs
      : (prevRawMs !== null ? prevRawMs + 250 : baseMs + fIdx * 250);
    const rawGap = fIdx === 0 || prevRawMs === null ? 0 : Math.max(0, sliceNowMs - prevRawMs);
    const dtMs = fIdx === 0 ? 0 : compressGapMs(rawGap);
    tMs += dtMs;
    prevRawMs = sliceNowMs;

    const isLast = fIdx === boundaries.length - 1;
    const sliceIsRunning = inferSliceRunning(boundary, isLast, opts.finalIsRunning);

    const parsed = parseConversationTimeline(convId, {
      preloadedSteps: slice,
      nowMs: sliceNowMs,
      sliceIsRunning,
      brainDir: opts.brainDir,
      apiDataDir: opts.apiDataDir,
      ledgers: opts.ledgers,
      summaries: opts.summaries,
      lineage: opts.lineage,
      lineagePath: opts.lineagePath,
      summariesDbPath: opts.summariesDbPath
    });

    const sanitized = sanitizeTimelineSnapshot(parsed, { idMap });
    const stepIndex = Number.isInteger(tailStep?.step_index) ? tailStep.step_index : idx;
    frames.push({
      index: fIdx,
      tMs,
      dtMs,
      boundary,
      stepIndex,
      timeline: sanitized
    });
  }

  const hashedConvId = `c-${crypto.createHash('sha256').update(`${TAPE_SCHEMA}:${String(convId).toLowerCase()}`).digest('hex').slice(0, 12)}`;
  const tape = {
    schema: TAPE_SCHEMA,
    meta: {
      source: 'extract',
      convId: hashedConvId,
      frameCount: frames.length,
      sourceSteps: Array.isArray(steps) ? steps.length : 0,
      durationMs: tMs,
      extractedAt: new Date().toISOString(),
      warnings: []
    },
    env: {
      extractor: 'scripts/extract-tape.mjs',
      compressedGaps: true
    },
    flags: [],
    frames
  };

  const numericAnomalies = detectNumericAnomalies(tape, '$');
  const validation = validateTapePayload(tape);
  const warnings = [...validation.warnings];
  if (numericAnomalies.length > 0) {
    tape.meta.numericAnomalies = numericAnomalies;
  }
  if (!validation.ok) {
    warnings.push(...validation.errors);
  }
  tape.meta.warnings = warnings;
  return { tape, validation, numericAnomalies };
}

export function writeTapeAtomic(outPath, tape) {
  const resolved = path.resolve(outPath);
  const dir = path.dirname(resolved);
  assertNoSymlinkDirChain(dir);
  fs.mkdirSync(dir, { recursive: true });
  assertNoSymlinkDirChain(dir);
  assertNoSymlinkFileChain(resolved);

  const anomalies = detectNumericAnomalies(tape, '$');
  const text = `${JSON.stringify(tape, null, 2)}\n`;
  const tmpPath = `${resolved}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  let created = false;
  try {
    const fd = fs.openSync(tmpPath, 'wx');
    created = true;
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    assertNoSymlinkFileChain(resolved);
    fs.renameSync(tmpPath, resolved);
  } finally {
    if (created) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Already renamed (ENOENT) or cleanup error on self-created temp file
      }
    }
  }
  return { outPath: resolved, bytes: Buffer.byteLength(text, 'utf8'), numericAnomalies: anomalies };
}

function parseArgs(argv) {
  const opts = {
    conv: '',
    out: '',
    brainDir: undefined,
    apiDataDir: undefined,
    maxFrames: DEFAULT_MAX_FRAMES,
    json: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--conv' && argv[i + 1]) opts.conv = argv[++i];
    else if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--brain-dir' && argv[i + 1]) opts.brainDir = argv[++i];
    else if (arg === '--api-data-dir' && argv[i + 1]) opts.apiDataDir = argv[++i];
    else if (arg === '--max-frames' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isInteger(n) && n >= 1) opts.maxFrames = n;
    } else if (arg === '--json') opts.json = true;
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.conv) {
    process.stderr.write('Usage: node scripts/extract-tape.mjs --conv <convId> [--out <path>] [--brain-dir <dir>] [--api-data-dir <dir>] [--max-frames <n>] [--json]\n');
    process.exit(1);
  }
  try {
    const steps = loadNormalizedTranscriptSteps(opts.conv, { brainDir: opts.brainDir });
    const { tape, validation, numericAnomalies } = extractTapeFromSteps(opts.conv, steps, {
      brainDir: opts.brainDir,
      apiDataDir: opts.apiDataDir,
      maxFrames: opts.maxFrames
    });
    const outPath = opts.out ? path.resolve(opts.out) : defaultOutputPath(opts.conv);
    const written = writeTapeAtomic(outPath, tape);
    const summary = {
      ok: validation.ok,
      outPath: written.outPath,
      bytes: written.bytes,
      frameCount: tape.frames.length,
      sourceSteps: steps.length,
      warnings: tape.meta.warnings,
      numericAnomaliesCount: numericAnomalies.length
    };
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      process.stdout.write(`[OK] Extracted ${summary.frameCount} frames (from ${summary.sourceSteps} steps) -> ${summary.outPath} (${summary.bytes} bytes)\n`);
    }
    if (!validation.ok) process.exit(1);
  } catch (err) {
    process.stderr.write(`[ERROR] ${err?.message || err}\n`);
    process.exit(1);
  }
}
