import fs from 'node:fs';
import path from 'node:path';
import { DIRECT_API_CLIENTS, DIRECT_API_META_SUBCMDS, DIRECT_API_SCRIPT_NAMES, DOMAIN_EXTERNAL_API_SCRIPTS, LEGAL_MCP_LAUNCHER_CLIENTS, detectLocalModelInvocation, detectWrappedExternalApiInvocation, extractFlag, extractSafeLiteralFlag, extractSubcmdFromSegments, findScriptInvocationSegments, formatModelDisplayName, formatSwarmModelDisplayName, isActualScriptInvocation, isCreateConvInvocation, legalProvidersMeta, unwrapArg } from '../lib/command-detect.mjs';
import { MAX_SUBAGENT_NESTED_BYTES, isValidConvId, normalizeRewoundSteps, parseGenericTiming, parseJsonArgObject, safeReadJsonl, tryParseEmbeddedJson } from './sources.mjs';
import { collectTriReviewUpdates, findEarliestBgRestart, parseSystemMessages, resolveSubagentRoundOutcome, resolveSwarmWorkerOutcome } from './subagents.mjs';
import { formatClock, trimBriefText } from './text.mjs';

function extractTargetConvFromText(text = '', fallbackTitle = '') {
  const raw = String(text || '');
  const hJson = tryParseEmbeddedJson(raw);
  const candidates = [
    hJson?.new_conversation_id,
    hJson?.conversation_id,
    hJson?.conversationId,
    hJson?.conversation?.id
  ];
  let targetConvId = '';
  for (const c of candidates) {
    if (typeof c === 'string' && isValidConvId(c.trim())) {
      targetConvId = c.trim();
      break;
    }
  }
  let linkTitle = '';
  if (!targetConvId) {
    const linkMatch = raw.match(/\[([^\]\r\n]{1,120})\]\(conversation:\/\/([a-zA-Z0-9_-]{8,64})\)/);
    if (linkMatch && isValidConvId(linkMatch[2])) {
      targetConvId = linkMatch[2];
      linkTitle = linkMatch[1].trim();
    } else {
      const urlMatch = raw.match(/conversation:\/\/([a-zA-Z0-9_-]{8,64})/);
      if (urlMatch && isValidConvId(urlMatch[1])) {
        targetConvId = urlMatch[1];
      }
    }
  }
  const rawTitle =
    hJson?.title ||
    hJson?.new_title ||
    hJson?.conversation?.annotations?.title ||
    linkTitle ||
    fallbackTitle ||
    '';
  const targetTitle = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  return { targetConvId, targetTitle, hJson };
}

function matchTriJobCandidates(timingBody, plannerArrayIdx, toolIndex, triJobUpdates) {
  if (!Array.isArray(triJobUpdates) || triJobUpdates.length === 0) return [];
  const dispatchJson = tryParseEmbeddedJson(timingBody);
  const jobId = String(dispatchJson?.job_id || String(timingBody || '').match(/job[_-][a-zA-Z0-9_-]+/)?.[0] || '');
  const curToolIdx = Number.isInteger(toolIndex) ? toolIndex : 0;
  const afterCurrDispatch = (u) =>
    u.plannerArrayIdx > plannerArrayIdx || (u.plannerArrayIdx === plannerArrayIdx && u.toolIndex > curToolIdx);
  if (jobId) {
    return triJobUpdates.filter((u) => !u.consumed && afterCurrDispatch(u) && u.jobId === jobId);
  }
  const nextDispatch = (triJobUpdates.dispatchIndices || []).find(
    (d) => d.plannerArrayIdx > plannerArrayIdx || (d.plannerArrayIdx === plannerArrayIdx && d.toolIndex > curToolIdx)
  );
  const beforeNextDispatch = (u) => {
    if (!nextDispatch) return true;
    return (
      u.plannerArrayIdx < nextDispatch.plannerArrayIdx ||
      (u.plannerArrayIdx === nextDispatch.plannerArrayIdx && u.toolIndex < nextDispatch.toolIndex)
    );
  };
  const firstUnassigned =
    triJobUpdates.find((u) => !u.consumed && afterCurrDispatch(u) && beforeNextDispatch(u) && !u.jobId) ||
    triJobUpdates.find((u) => !u.consumed && afterCurrDispatch(u) && beforeNextDispatch(u));
  return firstUnassigned ? [firstUnassigned] : [];
}

function parseExitCode(text = '') {
  const s = String(text || '');
  const cmdMatch = s.match(/^[ \t]*Command[ \t]+exited[ \t]+with[ \t]+code[ \t]+(\d+)\.?[ \t\r]*$/im);
  if (cmdMatch) return Number(cmdMatch[1]);
  const lineMatch = s.match(/^[ \t]*(?:exit|return)[ \t_-]*code[ \t]*[:=][ \t]*(\d+)[ \t\r]*$/im);
  return lineMatch ? Number(lineMatch[1]) : null;
}

function formatTokensText(ledger) {
  if (!ledger) return '';
  const inK = ledger.input_tokens ? `${(ledger.input_tokens / 1000).toFixed(1)}k` : '0';
  const outK = ledger.output_tokens >= 1000
    ? `${(ledger.output_tokens / 1000).toFixed(1)}k`
    : `${ledger.output_tokens || 0}`;
  return `in ${inK} / out ${outK}`;
}

function formatCostText(ledger) {
  if (!ledger) return '';
  if (typeof ledger.cost_cny === 'number' && ledger.cost_cny > 0) {
    return `¥${ledger.cost_cny.toFixed(2)}`;
  }
  if (typeof ledger.cost_usd === 'number' && ledger.cost_usd > 0) {
    if (ledger.tier === 'flex' && typeof ledger.standard_equiv_cost_usd === 'number') {
      const saved = Math.max(0, ledger.standard_equiv_cost_usd - ledger.cost_usd);
      return `$${ledger.cost_usd.toFixed(3)} (省 $${saved.toFixed(3)})`;
    }
    return `$${ledger.cost_usd.toFixed(3)}`;
  }
  if (typeof ledger.cost_usd_billed === 'number' && ledger.cost_usd_billed > 0) {
    return `$${ledger.cost_usd_billed.toFixed(3)}`;
  }
  return '';
}

function isInternalTimelineSummaryLedger(rec) {
  return String(rec?.note || '').trim().startsWith('[agy-timeline-summary]');
}

function extractLedgerAffinityFromCommand(cmd = '', toolSummary = '', outputText = '') {
  const batchSet = new Set();
  const addBatch = (val) => {
    const norm = String(val || '').trim().toLowerCase();
    if (norm && norm.length <= 24) batchSet.add(norm);
  };
  const noteFlag = extractSafeLiteralFlag(cmd, 'note') || extractFlag(cmd, 'note');
  const explicitBatch = extractSafeLiteralFlag(cmd, 'batch') || extractFlag(cmd, 'batch');
  const outputPath = (
    extractSafeLiteralFlag(cmd, 'out-dir') ||
    extractSafeLiteralFlag(cmd, 'out') ||
    extractSafeLiteralFlag(cmd, 'output') ||
    ''
  ).trim().toLowerCase();

  // Priority 1: explicit --batch flag
  if (explicitBatch) {
    addBatch(explicitBatch);
  } else {
    // Priority 2: explicit --note flag or structured output path (civ_xxx / batch_xxx)
    const structuredSources = `${outputPath}\n${noteFlag}\n${cmd}\n${outputText}`;
    for (const m of String(noteFlag || '').matchAll(/批次\s*([a-zA-Z]?\d{1,4})/gi)) {
      addBatch(m[1]);
    }
    for (const m of String(noteFlag || '').matchAll(/\bbatch[\s:_-]+([a-zA-Z]?\d{1,4})\b/gi)) {
      addBatch(m[1]);
    }
    for (const m of structuredSources.matchAll(/[\\/](?:civ|batch)[_-]([a-zA-Z]?\d{1,4})(?:[\\/"'\s]|$)/gi)) {
      addBatch(m[1]);
    }
    // Priority 3: weak inference from command / toolSummary only if still empty
    if (batchSet.size === 0) {
      const weakClues = `${cmd} ${toolSummary}`;
      for (const m of weakClues.matchAll(/批次\s*([a-zA-Z]?\d{1,4})/gi)) {
        addBatch(m[1]);
      }
      for (const m of weakClues.matchAll(/\bbatch[\s:_-]+([a-zA-Z]?\d{1,4})\b/gi)) {
        addBatch(m[1]);
      }
    }
  }

  const noteHints = [];
  if (noteFlag && noteFlag.trim().length >= 2) {
    noteHints.push(noteFlag.trim().toLowerCase());
  }

  return {
    batchTags: [...batchSet],
    noteHints,
    outputPath
  };
}

function extractBatchTagsFromLedger(rec) {
  const tags = new Set();
  const noteStr = String(rec?.note || '');
  const outStr = String(rec?.output_file || '');
  for (const m of noteStr.matchAll(/批次\s*([a-zA-Z]?\d{1,4})/gi)) {
    tags.add(m[1].toLowerCase());
  }
  for (const m of noteStr.matchAll(/\bbatch[\s:_-]*([a-zA-Z]?\d{1,4})\b/gi)) {
    tags.add(m[1].toLowerCase());
  }
  for (const m of outStr.matchAll(/[\\/](?:civ|batch)[_-]([a-zA-Z]?\d{1,4})(?:[\\/"'\s]|$)/gi)) {
    tags.add(m[1].toLowerCase());
  }
  return tags;
}

function evaluateLedgerAffinity(branch, rec) {
  const aff = branch?._ledgerAffinity;
  if (!aff) return { excluded: false, bonusMs: 0 };

  let bonusMs = 0;
  const recNote = String(rec?.note || '').toLowerCase();
  const recOut = String(rec?.output_file || '').trim().toLowerCase();
  const batchTags = Array.isArray(aff.batchTags) ? aff.batchTags : [];

  if (batchTags.length > 0) {
    const recBatches = extractBatchTagsFromLedger(rec);
    if (recBatches.size > 0) {
      const hasOverlap = batchTags.some((t) => recBatches.has(t));
      if (!hasOverlap) {
        return { excluded: true, bonusMs: 0 };
      }
      bonusMs += 120000;
    } else {
      const recHaystack = `${recNote} ${recOut}`;
      const hitsAny = batchTags.some((t) => {
        const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?:^|[^a-z0-9])${esc}(?=$|[^a-z0-9])`, 'i').test(recHaystack);
      });
      if (hitsAny) bonusMs += 120000;
    }
  }

  if (Array.isArray(aff.noteHints) && aff.noteHints.length > 0 && recNote) {
    if (aff.noteHints.some((h) => recNote.includes(h))) {
      bonusMs += 90000;
    }
  }

  const outCandidate = aff.outputPath || String(branch?.artifactPath || '').trim().toLowerCase();
  if (outCandidate && recOut) {
    if (
      recOut === outCandidate ||
      recOut.startsWith(`${outCandidate}\\`) ||
      recOut.startsWith(`${outCandidate}/`) ||
      outCandidate.startsWith(`${recOut}\\`) ||
      outCandidate.startsWith(`${recOut}/`)
    ) {
      bonusMs += 120000;
    }
  }

  return { excluded: false, bonusMs };
}

function getBranchDirectApiFamilies(branch) {
  if (!branch || typeof branch !== 'object') return [];
  if (Array.isArray(branch._directApiFamilies) && branch._directApiFamilies.length > 0) {
    return [...new Set(branch._directApiFamilies.filter(Boolean))];
  }
  return branch._directApiFamily ? [branch._directApiFamily] : [];
}

function isDirectApiExcludedLedgerRecord(rec, isPeerReviewTask = false) {
  if (!rec) return true;
  if (isPaperQaLedgerRecord(rec)) return true;
  const sourceStr = String(rec.source || '').toLowerCase();
  if (sourceStr.includes('relay_coder') || sourceStr.includes('opencode')) return true;
  const apiModeStr = String(rec.api_mode || '').toLowerCase();
  if (apiModeStr.includes('opencode')) return true;
  const noteStr = String(rec.note || '');
  if (/^\[Relay(?:Coder|Diagnose|Blueprint)(?::|\])/i.test(noteStr)) return true;
  const taskLow = String(rec.task || '').trim().toLowerCase();
  if (!isPeerReviewTask && (taskLow === 'peer_review' || taskLow === 'arch_consult' || /^\[(?:AutoPeerReview|ArchConsult)(?::|\])/i.test(noteStr))) return true;
  return false;
}

function matchLedgerForBranch(branch, startMs, endMs, ledgers, usedIds) {
  if (!Number.isFinite(startMs)) return null;
  const winStart = startMs - 5000;
  const winEnd = (Number.isFinite(endMs) ? endMs : startMs + 60000) + 30000;

  let wantedFamilies = null;
  if (branch.lane === 'relay') wantedFamilies = new Set(['gpt_relay', 'minimax', 'deepseek', 'claude_relay']);
  else if (branch.lane === 'review') wantedFamilies = new Set(['gpt_relay', 'glm', 'deepseek', 'claude_relay']);
  else if (branch.lane === 'offload') wantedFamilies = new Set(['gemini']);
  else return null;

  const modeTagStr = String(branch.modeTag || '');
  const isConsultBranch = branch.lane === 'review' && /arch-consult/i.test(modeTagStr);
  const isPeerReviewBranch = branch.lane === 'review' && !isConsultBranch && /auto-peer-review/i.test(modeTagStr);

  let best = null;
  let bestKey = null;
  let bestDelta = Infinity;
  for (const rec of ledgers) {
    const recKey = rec._ledgerKey ?? (rec.id !== undefined && rec.id !== null && rec.id !== '' ? rec.id : rec);
    if (usedIds.has(recKey)) continue;
    if (isInternalTimelineSummaryLedger(rec)) continue;
    if (isPaperQaLedgerRecord(rec)) continue;
    if (!wantedFamilies.has(rec._family)) continue;
    if (rec._tsMs < winStart || rec._tsMs > winEnd) continue;

    const recSourceLow = String(rec.source || '').toLowerCase();
    const recTaskLow = String(rec.task || '').toLowerCase();
    const recApiModeLow = String(rec.api_mode || '').toLowerCase();
    const recNote = String(rec.note || '');
    const isPeerRec = recTaskLow === 'peer_review' || /^\[AutoPeerReview(?::|\])/i.test(recNote);
    const isConsultRec = recTaskLow === 'arch_consult' || /^\[ArchConsult(?::|\])/i.test(recNote);
    if (isConsultBranch && isPeerRec) continue;
    if (isPeerReviewBranch && isConsultRec) continue;

    const aff = evaluateLedgerAffinity(branch, rec);
    if (aff.excluded) continue;

    // Prefer task/source/expected-family clue match if available
    let penalty = Math.abs(rec._tsMs - (Number.isFinite(endMs) ? endMs : startMs)) - aff.bonusMs;
    if (branch._expectedLedgerFamily && rec._family === branch._expectedLedgerFamily) {
      penalty -= 20000;
    }
    if (isConsultBranch && isConsultRec) {
      penalty -= 15000;
    } else if (isPeerReviewBranch && isPeerRec) {
      penalty -= 15000;
    } else if (
      branch.lane === 'review' &&
      (recSourceLow.includes('peer') || isPeerRec || isConsultRec)
    ) {
      penalty -= 10000;
    } else if (
      branch.lane === 'relay' &&
      (recSourceLow.includes('relay_coder') ||
        recApiModeLow.includes('opencode') ||
        /^\[Relay(?:Coder|Diagnose|Blueprint)(?::|\])/i.test(recNote))
    ) {
      penalty -= 10000;
    }
    if (penalty < bestDelta) {
      bestDelta = penalty;
      best = rec;
      bestKey = recKey;
    }
  }
  if (best) usedIds.add(bestKey);
  return best;
}

function isPaperQaLedgerRecord(rec) {
  if (!rec) return false;
  const noteStr = String(rec.note || '').toLowerCase();
  const taskStr = String(rec.task || '').trim().toLowerCase();
  return noteStr.includes('chem-paper-builder') || taskStr === 'blind_review';
}

function normalizeComparablePath(p) {
  let s = String(p || '').trim().replace(/\\/g, '/').toLowerCase();
  const isUnc = s.startsWith('//');
  s = s.replace(/\/{2,}/g, '/');
  if (isUnc) s = `/${s}`;
  s = s.replace(/\/+$/, '');
  while (s.startsWith('./')) s = s.slice(2);
  return s;
}

function extractPathBasename(p) {
  const clean = String(p || '').trim().replace(/[\\/]+$/, '');
  if (!clean) return '';
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

function getComparableDirname(normPath) {
  const idx = normPath.lastIndexOf('/');
  return idx > 0 ? normPath.slice(0, idx) : '';
}

function isAbsoluteComparablePath(normPath) {
  return /^[a-z]:(?:\/|$)/.test(normPath) || normPath.startsWith('/');
}

function isNonDistinguishingDir(normPath) {
  if (!normPath || normPath === '/') return true;
  if (normPath.split('/').every((seg) => seg === '.' || seg === '..')) return true;
  if (/^[a-z]:$/i.test(normPath)) return true;
  if (/^\/\/[^/]+(?:\/[^/]+)?$/.test(normPath)) return true;
  return false;
}

function getPaperQaBranchPathHints(branch) {
  const artNorm = normalizeComparablePath(branch?.artifactPath);
  const rawOutDir = normalizeComparablePath(branch?._paperQaOutDir);
  const candidateOutDir = !isNonDistinguishingDir(rawOutDir)
    ? rawOutDir
    : (artNorm ? getComparableDirname(artNorm) : '');
  const outDirNorm = isNonDistinguishingDir(candidateOutDir) ? '' : candidateOutDir;
  const docxStemNorm = String(branch?._paperQaDocxStem || '').trim().toLowerCase();
  return {
    artNorm,
    outDirNorm,
    docxStemNorm
  };
}

function isPaperQaRecordPathConflict(branchHints, recOutNorm) {
  if (!recOutNorm) return false;
  const { artNorm, outDirNorm } = branchHints;
  if (artNorm && recOutNorm === artNorm) return false;
  if (!outDirNorm) return false;
  if (recOutNorm === outDirNorm || recOutNorm.startsWith(`${outDirNorm}/`)) return false;
  const dirAbs = isAbsoluteComparablePath(outDirNorm);
  const recAbs = isAbsoluteComparablePath(recOutNorm);
  if (dirAbs && recAbs) return true;
  if (!dirAbs && !recAbs && recOutNorm.includes('/')) return true;
  return false;
}

function summarizeMultiModelRecords(records = []) {
  let count = 0;
  let totalCny = 0;
  let totalUsd = 0;
  let totalIn = 0;
  let totalOut = 0;

  for (const rec of records) {
    if (!rec) continue;
    count++;
    if (typeof rec.cost_cny === 'number' && Number.isFinite(rec.cost_cny) && rec.cost_cny > 0) {
      totalCny += rec.cost_cny;
    } else if (typeof rec.cost_usd === 'number' && Number.isFinite(rec.cost_usd) && rec.cost_usd > 0) {
      totalUsd += rec.cost_usd;
    } else if (typeof rec.cost_usd_billed === 'number' && Number.isFinite(rec.cost_usd_billed) && rec.cost_usd_billed > 0) {
      totalUsd += rec.cost_usd_billed;
    }
    const inTok = Number(rec.input_tokens || 0);
    const outTok = Number(rec.output_tokens || 0);
    if (Number.isFinite(inTok) && inTok > 0) totalIn += inTok;
    if (Number.isFinite(outTok) && outTok > 0) totalOut += outTok;
  }
  return { count, totalCny, totalUsd, totalIn, totalOut };
}

function matchLedgersForMultiModelBranch(branch, startMs, endMs, ledgers, usedIds) {
  const empty = { count: 0, totalCny: 0, totalUsd: 0, totalIn: 0, totalOut: 0 };
  if (!Number.isFinite(startMs) || !Array.isArray(ledgers)) return empty;
  const winStart = startMs - 5000;
  const winEnd = (Number.isFinite(endMs) ? endMs : startMs + 60000) + 30000;
  const families = new Set(
    Array.isArray(branch._multiLedgerFamilies) && branch._multiLedgerFamilies.length > 0
      ? branch._multiLedgerFamilies
      : ['gemini', 'deepseek', 'gpt_relay']
  );

  const branchHints = getPaperQaBranchPathHints(branch);
  const matched = [];
  for (const rec of ledgers) {
    if (!rec) continue;
    const recKey = rec._ledgerKey ?? (rec.id !== undefined && rec.id !== null && rec.id !== '' ? rec.id : rec);
    if (usedIds.has(recKey)) continue;
    if (isInternalTimelineSummaryLedger(rec)) continue;
    if (!families.has(rec._family)) continue;
    if (!Number.isFinite(rec._tsMs) || rec._tsMs < winStart || rec._tsMs > winEnd) continue;
    if (!isPaperQaLedgerRecord(rec)) continue;
    const recOutNorm = normalizeComparablePath(rec.output_file);
    if (isPaperQaRecordPathConflict(branchHints, recOutNorm)) continue;
    usedIds.add(recKey);
    matched.push(rec);
  }
  return summarizeMultiModelRecords(matched);
}

function formatMultiLedgerCostText(agg) {
  const parts = [];
  if (agg.totalCny > 0) parts.push(`¥${agg.totalCny.toFixed(2)}`);
  if (agg.totalUsd > 0) parts.push(`$${agg.totalUsd.toFixed(3)}`);
  return parts.join(' + ');
}

function formatPointsValue(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function summarizeDirectApiRecords(records = []) {
  let count = 0;
  let totalCny = 0;
  let totalUsd = 0;
  let totalPoints = 0;
  let totalIn = 0;
  let totalOut = 0;
  const modelSet = new Set();
  const modelsByFamily = new Map();
  const tiers = [];

  for (const rec of records) {
    if (!rec) continue;
    count++;
    if (rec._family === 'legal_db') {
      const pts = Number(rec.points_used);
      if (Number.isFinite(pts) && pts > 0) totalPoints += pts;
    } else if (typeof rec.cost_cny === 'number' && rec.cost_cny > 0) {
      totalCny += rec.cost_cny;
    } else if (typeof rec.cost_usd === 'number' && rec.cost_usd > 0) {
      totalUsd += rec.cost_usd;
    } else if (typeof rec.cost_usd_billed === 'number' && rec.cost_usd_billed > 0) {
      totalUsd += rec.cost_usd_billed;
    }
    totalIn += Number(rec.input_tokens || 0);
    totalOut += Number(rec.output_tokens || 0);
    if (typeof rec.model === 'string' && rec.model.trim()) {
      const disp = formatModelDisplayName(rec.model);
      modelSet.add(disp);
      if (rec._family) {
        if (!modelsByFamily.has(rec._family)) modelsByFamily.set(rec._family, []);
        const list = modelsByFamily.get(rec._family);
        if (!list.includes(disp)) list.push(disp);
      }
    }
    if (typeof rec.tier === 'string' && rec.tier.trim()) {
      tiers.push(rec.tier.trim());
    }
  }
  return { count, totalCny, totalUsd, totalPoints, totalIn, totalOut, models: [...modelSet], modelsByFamily, tiers };
}

function assignDirectApiLedgers(jobs, ledgers, usedIds) {
  const assigned = new Map();
  if (!Array.isArray(jobs) || jobs.length === 0 || !Array.isArray(ledgers)) return assigned;
  const directJobs = jobs.filter(
    (j) => j && getBranchDirectApiFamilies(j.branch).length > 0 && !j.skipLedger && Number.isFinite(j.startMs)
  );
  if (directJobs.length === 0) return assigned;

  for (const rec of ledgers) {
    if (!rec) continue;
    const recKey = rec._ledgerKey ?? (rec.id !== undefined && rec.id !== null && rec.id !== '' ? rec.id : rec);
    if (usedIds.has(recKey)) continue;
    if (isInternalTimelineSummaryLedger(rec)) continue;
    if (isDirectApiExcludedLedgerRecord(rec, true)) continue;
    const recOutNorm = typeof rec.output_file === 'string' ? rec.output_file.trim().toLowerCase() : '';
    const recIdStr = typeof rec.id === 'string' ? rec.id.trim() : '';

    let bestJob = null;
    let bestRank = null;

    for (const job of directJobs) {
      const b = job.branch;
      const families = getBranchDirectApiFamilies(b);
      if (!families.includes(rec._family)) continue;
      if (
        rec._family === 'legal_db' &&
        Array.isArray(b._legalDbProviders) &&
        b._legalDbProviders.length > 0 &&
        rec._legalProvider &&
        !b._legalDbProviders.includes(rec._legalProvider)
      ) {
        continue;
      }
      const isPeerReviewTask = /(?:AutoPeerReview|ArchConsult)/i.test(`${b.instruction || ''} ${b.modeTag || ''}`);
      if (isDirectApiExcludedLedgerRecord(rec, isPeerReviewTask)) continue;

      const winStart = job.startMs - 5000;
      const effectiveEnd = Number.isFinite(job.endMs) ? job.endMs : job.startMs + 90000;
      const winEnd = effectiveEnd + 5000;
      if (rec._tsMs < winStart || rec._tsMs > winEnd) continue;

      const aff = evaluateLedgerAffinity(b, rec);
      if (aff.excluded) continue;

      const branchArtNorm = String(b.artifactPath || '').trim().toLowerCase();
      const exactIdMatch = Boolean(recIdStr && String(b.result || '').includes(recIdStr));
      const exactFileMatch = Boolean(recOutNorm && branchArtNorm && recOutNorm === branchArtNorm);
      const exactMatch = exactIdMatch || exactFileMatch ? 1 : 0;
      const inExactInterval = rec._tsMs >= job.startMs - 1000 && rec._tsMs <= effectiveEnd + 1000 ? 1 : 0;
      const dist = rec._tsMs < job.startMs
        ? job.startMs - rec._tsMs
        : (rec._tsMs > effectiveEnd ? rec._tsMs - effectiveEnd : 0);
      const deltaToEnd = Math.abs(rec._tsMs - effectiveEnd);

      const rank = [exactMatch, aff.bonusMs, inExactInterval, -dist, -deltaToEnd, -job.startMs];
      if (!bestRank) {
        bestJob = job;
        bestRank = rank;
      } else {
        for (let k = 0; k < rank.length; k++) {
          if (rank[k] > bestRank[k]) {
            bestJob = job;
            bestRank = rank;
            break;
          }
          if (rank[k] < bestRank[k]) break;
        }
      }
    }

    if (bestJob) {
      usedIds.add(recKey);
      if (!assigned.has(bestJob)) assigned.set(bestJob, []);
      assigned.get(bestJob).push(rec);
    }
  }
  return assigned;
}

function assignPaperQaLedgers(jobs, ledgers, usedIds) {
  const assigned = new Map();
  if (!Array.isArray(jobs) || jobs.length === 0 || !Array.isArray(ledgers)) return assigned;
  const paperQaJobs = jobs.filter(
    (j) => j && j.branch?._isPaperQa && !j.skipLedger && Number.isFinite(j.startMs)
  );
  if (paperQaJobs.length === 0) return assigned;

  for (const rec of ledgers) {
    if (!rec) continue;
    const recKey = rec._ledgerKey ?? (rec.id !== undefined && rec.id !== null && rec.id !== '' ? rec.id : rec);
    if (usedIds.has(recKey)) continue;
    if (isInternalTimelineSummaryLedger(rec)) continue;
    if (!isPaperQaLedgerRecord(rec)) continue;
    if (!Number.isFinite(rec._tsMs)) continue;

    const recOutNorm = normalizeComparablePath(rec.output_file);
    const recNoteLow = String(rec.note || '').toLowerCase();
    const recIdStr = typeof rec.id === 'string' ? rec.id.trim() : '';

    let bestJob = null;
    let bestRank = null;

    for (const job of paperQaJobs) {
      const b = job.branch;
      const families = Array.isArray(b._multiLedgerFamilies) && b._multiLedgerFamilies.length > 0
        ? b._multiLedgerFamilies
        : ['gemini', 'deepseek', 'gpt_relay'];
      if (!families.includes(rec._family)) continue;

      const winStart = job.startMs - 5000;
      const effectiveEnd = Number.isFinite(job.endMs) ? job.endMs : job.startMs + 60000;
      const winEnd = effectiveEnd + 30000;
      if (rec._tsMs < winStart || rec._tsMs > winEnd) continue;

      const branchHints = getPaperQaBranchPathHints(b);
      if (isPaperQaRecordPathConflict(branchHints, recOutNorm)) continue;

      const exactIdMatch = Boolean(recIdStr && String(b.result || '').includes(recIdStr));
      const exactFileMatch = Boolean(recOutNorm && branchHints.artNorm && recOutNorm === branchHints.artNorm);
      const exactMatch = exactIdMatch || exactFileMatch ? 1 : 0;
      const dirMatchLen =
        recOutNorm &&
        branchHints.outDirNorm &&
        (recOutNorm === branchHints.outDirNorm || recOutNorm.startsWith(`${branchHints.outDirNorm}/`))
          ? branchHints.outDirNorm.length
          : 0;
      const docxMatch = Boolean(
        branchHints.docxStemNorm.length >= 2 &&
        (recNoteLow.includes(branchHints.docxStemNorm) || recOutNorm.includes(branchHints.docxStemNorm))
      ) ? 1 : 0;
      const inExactInterval = rec._tsMs >= job.startMs - 1000 && rec._tsMs <= effectiveEnd + 1000 ? 1 : 0;
      const dist = rec._tsMs < job.startMs
        ? job.startMs - rec._tsMs
        : (rec._tsMs > effectiveEnd ? rec._tsMs - effectiveEnd : 0);
      const deltaToEnd = Math.abs(rec._tsMs - effectiveEnd);

      const rank = [exactMatch, dirMatchLen, docxMatch, inExactInterval, -dist, -deltaToEnd, -job.startMs];
      if (!bestRank) {
        bestJob = job;
        bestRank = rank;
      } else {
        for (let k = 0; k < rank.length; k++) {
          if (rank[k] > bestRank[k]) {
            bestJob = job;
            bestRank = rank;
            break;
          }
          if (rank[k] < bestRank[k]) break;
        }
      }
    }

    if (bestJob) {
      usedIds.add(recKey);
      if (!assigned.has(bestJob)) assigned.set(bestJob, []);
      assigned.get(bestJob).push(rec);
    }
  }
  return assigned;
}

function matchLedgersForDirectApiBranch(branch, startMs, endMs, ledgers, usedIds) {
  const families = getBranchDirectApiFamilies(branch);
  if (!Number.isFinite(startMs) || !Array.isArray(ledgers) || families.length === 0) {
    return { count: 0, totalCny: 0, totalUsd: 0, totalPoints: 0, totalIn: 0, totalOut: 0, models: [], modelsByFamily: new Map(), tiers: [] };
  }
  const winStart = startMs - 5000;
  const winEnd = Number.isFinite(endMs) ? endMs + 5000 : startMs + 90000;
  const isPeerReviewTask = /(?:AutoPeerReview|ArchConsult)/i.test(`${branch.instruction || ''} ${branch.modeTag || ''}`);
  const matched = [];

  for (const rec of ledgers) {
    if (!rec) continue;
    const recKey = rec._ledgerKey ?? (rec.id !== undefined && rec.id !== null && rec.id !== '' ? rec.id : rec);
    if (usedIds.has(recKey)) continue;
    if (isInternalTimelineSummaryLedger(rec)) continue;
    if (!families.includes(rec._family)) continue;
    if (
      rec._family === 'legal_db' &&
      Array.isArray(branch._legalDbProviders) &&
      branch._legalDbProviders.length > 0 &&
      rec._legalProvider &&
      !branch._legalDbProviders.includes(rec._legalProvider)
    ) {
      continue;
    }
    if (rec._tsMs < winStart || rec._tsMs > winEnd) continue;
    if (isDirectApiExcludedLedgerRecord(rec, isPeerReviewTask)) continue;
    const aff = evaluateLedgerAffinity(branch, rec);
    if (aff.excluded) continue;
    usedIds.add(recKey);
    matched.push(rec);
  }
  return summarizeDirectApiRecords(matched);
}

function syncWrappedTierToBranch(branch, tiers = []) {
  if (!branch?._wrappedExternalApi || !Array.isArray(tiers) || tiers.length === 0) return;
  const uniqueMap = new Map();
  for (const t of tiers) {
    const clean = String(t || '').trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (!uniqueMap.has(low)) uniqueMap.set(low, clean);
  }
  if (uniqueMap.size === 0) return;
  const uniqueEntries = [...uniqueMap.entries()];
  const tierLabel = uniqueEntries.length === 1
    ? (uniqueEntries[0][0] === 'flex' ? 'Flex 5折' : uniqueEntries[0][1])
    : 'mixed';
  if (branch._wrappedScriptName) {
    branch.modeTag = `${branch._wrappedScriptName} · ${tierLabel}`;
  }
  if (branch.status === 'ok' && branch.lane === 'offload') {
    if (tierLabel === 'Flex 5折') {
      branch.statusLabel = 'Flex 省 50%';
    } else if (branch.statusLabel === 'Flex 省 50%') {
      branch.statusLabel = '分流完成';
    }
  }
}

function applyBranchLedgerAccounting(branch, skipLedger, startMs, endMs, ledgers, usedLedgerIds, preAssignedDirectRecords = null, preAssignedPaperQaRecords = null) {
  let itemCostCny = 0;
  let itemCostUsd = 0;
  const cleanupTempAccountingFields = () => {
    delete branch._wrappedExternalApi;
    delete branch._wrappedScriptName;
    delete branch._allowZeroCostWhenUnmatched;
    delete branch._ledgerAffinity;
    delete branch._directApiFamily;
    delete branch._directApiFamilies;
    delete branch._directApiStaticTargets;
    delete branch._wrappedNonDirectTargets;
    delete branch._expectedLedgerFamily;
    delete branch._legalDbProviders;
    delete branch._legalDbPoolLabel;
    delete branch._swarmInternalPool;
    delete branch._paperQaOutDir;
    delete branch._paperQaDocxStem;
  };

  if (branch.lane === 'local') {
    branch.costText = branch.status === 'running' ? '本地运行中' : '本地免费';
    branch.tokensText = branch.durationSec !== null ? `${branch.durationSec}s` : '';
    delete branch._preserveProviderLabel;
    cleanupTempAccountingFields();
    return { costCny: 0, costUsd: 0 };
  }

  if (branch._isPaperQa) {
    const agg = skipLedger
      ? { count: 0, totalCny: 0, totalUsd: 0, totalIn: 0, totalOut: 0 }
      : (Array.isArray(preAssignedPaperQaRecords)
          ? summarizeMultiModelRecords(preAssignedPaperQaRecords)
          : matchLedgersForMultiModelBranch(branch, startMs, endMs, ledgers, usedLedgerIds));
    const repCny = Number.isFinite(branch._reportedCosts?.cny) && branch._reportedCosts.cny > 0 ? branch._reportedCosts.cny : 0;
    const repUsd = Number.isFinite(branch._reportedCosts?.usd) && branch._reportedCosts.usd > 0 ? branch._reportedCosts.usd : 0;
    const hasReportedCost = repCny > 0 || repUsd > 0;
    if (hasReportedCost) {
      itemCostCny = repCny;
      itemCostUsd = repUsd;
      branch.costText = formatMultiLedgerCostText({ totalCny: itemCostCny, totalUsd: itemCostUsd }) || '已记账';
      branch.tokensText = agg.count > 0 && (agg.totalIn > 0 || agg.totalOut > 0)
        ? formatTokensText({ input_tokens: agg.totalIn, output_tokens: agg.totalOut })
        : (branch.durationSec !== null ? `${branch.durationSec}s` : '');
    } else if (agg.count > 0) {
      branch.costText = formatMultiLedgerCostText(agg) || '已记账';
      branch.tokensText = (agg.totalIn > 0 || agg.totalOut > 0)
        ? formatTokensText({ input_tokens: agg.totalIn, output_tokens: agg.totalOut })
        : (branch.durationSec !== null ? `${branch.durationSec}s` : '');
      itemCostCny = agg.totalCny;
      itemCostUsd = agg.totalUsd;
    } else {
      branch.costText = branch.status === 'running' ? '执行中' : (skipLedger ? '零外部费用' : '未匹配账本');
      branch.tokensText = branch.durationSec !== null ? `${branch.durationSec}s` : '';
    }
    delete branch._isPaperQa;
    delete branch._multiLedgerFamilies;
    delete branch._reportedCosts;
    cleanupTempAccountingFields();
    return { costCny: itemCostCny, costUsd: itemCostUsd };
  }

  const directFamilies = getBranchDirectApiFamilies(branch);
  const nonDirectTargets = Array.isArray(branch._wrappedNonDirectTargets) ? branch._wrappedNonDirectTargets : [];
  if (directFamilies.length > 0 || nonDirectTargets.length > 0) {
    const isLegalDbOnly = directFamilies.length > 0 && directFamilies.every((f) => f === 'legal_db') && nonDirectTargets.length === 0;
    const agg = (skipLedger || directFamilies.length === 0)
      ? { count: 0, totalCny: 0, totalUsd: 0, totalPoints: 0, totalIn: 0, totalOut: 0, models: [], modelsByFamily: new Map(), tiers: [] }
      : (Array.isArray(preAssignedDirectRecords)
          ? summarizeDirectApiRecords(preAssignedDirectRecords)
          : matchLedgersForDirectApiBranch(branch, startMs, endMs, ledgers, usedLedgerIds));
    if (!skipLedger && nonDirectTargets.length > 0) {
      for (const nt of nonDirectTargets) {
        if (!nt || !nt.lane) continue;
        const ntRec = matchLedgerForBranch(
          { ...branch, lane: nt.lane, _expectedLedgerFamily: nt.family || '' },
          startMs,
          endMs,
          ledgers,
          usedLedgerIds
        );
        if (!ntRec) continue;
        agg.count += 1;
        if (typeof ntRec.cost_cny === 'number' && ntRec.cost_cny > 0) agg.totalCny += ntRec.cost_cny;
        else if (typeof ntRec.cost_usd === 'number' && ntRec.cost_usd > 0) agg.totalUsd += ntRec.cost_usd;
        else if (typeof ntRec.cost_usd_billed === 'number' && ntRec.cost_usd_billed > 0) agg.totalUsd += ntRec.cost_usd_billed;
        agg.totalIn += Number(ntRec.input_tokens || 0);
        agg.totalOut += Number(ntRec.output_tokens || 0);
        if (typeof ntRec.model === 'string' && ntRec.model.trim()) {
          const disp = formatModelDisplayName(ntRec.model);
          if (!agg.models.includes(disp)) agg.models.push(disp);
          const famKey = nt.family || ntRec._family;
          if (famKey) {
            if (!agg.modelsByFamily.has(famKey)) agg.modelsByFamily.set(famKey, []);
            const list = agg.modelsByFamily.get(famKey);
            if (!list.includes(disp)) list.push(disp);
          }
        }
        if (typeof ntRec.tier === 'string' && ntRec.tier.trim()) {
          agg.tiers.push(ntRec.tier.trim());
        }
      }
    }
    if (agg.count > 0) {
      if (isLegalDbOnly) {
        if (agg.totalPoints > 0) {
          const ptsTxt = formatPointsValue(agg.totalPoints);
          branch.costText = agg.count > 1 ? `${ptsTxt} 积分 (${agg.count}笔)` : `${ptsTxt} 积分`;
        } else {
          branch.costText = agg.count > 1 ? `0 积分 (${agg.count}次)` : '0 积分';
        }
        branch.tokensText = (agg.totalIn > 0 || agg.totalOut > 0)
          ? formatTokensText({ input_tokens: agg.totalIn, output_tokens: agg.totalOut })
          : (branch.durationSec !== null ? `${branch.durationSec}s` : '');
        itemCostCny = 0;
        itemCostUsd = 0;
      } else {
        const baseCost = formatMultiLedgerCostText(agg) || '已记账';
        const ptsSuffix = agg.totalPoints > 0 ? ` + ${formatPointsValue(agg.totalPoints)}积分` : '';
        branch.costText = (agg.count > 1 ? `${baseCost} (${agg.count}笔)` : baseCost) + ptsSuffix;
        branch.tokensText = (agg.totalIn > 0 || agg.totalOut > 0)
          ? formatTokensText({ input_tokens: agg.totalIn, output_tokens: agg.totalOut })
          : (branch.durationSec !== null ? `${branch.durationSec}s` : '');
        if (!branch._preserveProviderLabel && agg.models.length > 0) {
          if (Array.isArray(branch._directApiStaticTargets) && branch._directApiStaticTargets.length > 1) {
            const merged = [];
            const seenLow = new Set();
            const pushModel = (m) => {
              const clean = String(m || '').trim();
              if (!clean) return;
              const low = clean.toLowerCase();
              if (seenLow.has(low)) return;
              seenLow.add(low);
              merged.push(clean);
            };
            for (const target of branch._directApiStaticTargets) {
              const famModels = agg.modelsByFamily?.get(target.family) || [];
              if (famModels.length > 0) {
                for (const fm of famModels) pushModel(fm);
              } else {
                pushModel(target.defaultModel);
              }
            }
            for (const m of agg.models) pushModel(m);
            branch.providerLabel = merged.length > 3
              ? `${merged.slice(0, 3).join(' / ')} 等${merged.length}模型`
              : merged.join(' / ');
          } else {
            branch.providerLabel = agg.models.slice(0, 2).join(' / ');
          }
        }
        itemCostCny = agg.totalCny;
        itemCostUsd = agg.totalUsd;
        syncWrappedTierToBranch(branch, agg.tiers);
      }
    } else {
      if (isLegalDbOnly) {
        branch.costText = branch.status === 'running'
          ? '执行中'
          : (skipLedger ? '零外部费用' : (branch._legalDbPoolLabel || '法律库积分池'));
      } else {
        branch.costText = branch.status === 'running'
          ? '执行中'
          : (skipLedger || branch._allowZeroCostWhenUnmatched ? '零外部费用' : '未匹配账本');
      }
      branch.tokensText = branch.durationSec !== null ? `${branch.durationSec}s` : '';
    }
    delete branch._preserveProviderLabel;
    cleanupTempAccountingFields();
    return { costCny: itemCostCny, costUsd: itemCostUsd };
  }

  const ledger = skipLedger
    ? null
    : matchLedgerForBranch(branch, startMs, endMs, ledgers, usedLedgerIds);
  if (ledger) {
    branch.costText = formatCostText(ledger) || '已记账';
    branch.tokensText = formatTokensText(ledger);
    if (typeof ledger.cost_cny === 'number' && ledger.cost_cny > 0) {
      itemCostCny = ledger.cost_cny;
    } else if (typeof ledger.cost_usd === 'number' && ledger.cost_usd > 0) {
      itemCostUsd = ledger.cost_usd;
    } else if (typeof ledger.cost_usd_billed === 'number' && ledger.cost_usd_billed > 0) {
      itemCostUsd = ledger.cost_usd_billed;
    }
    if (
      typeof ledger.model === 'string' &&
      ledger.model.trim() &&
      !branch._preserveProviderLabel &&
      !String(branch.providerLabel || '').includes('→') &&
      !String(branch.providerLabel || '').includes('+') &&
      !String(branch.providerLabel || '').includes(' / ')
    ) {
      branch.providerLabel = formatModelDisplayName(ledger.model);
    }
    if (branch._wrappedExternalApi && typeof ledger.tier === 'string' && ledger.tier.trim()) {
      syncWrappedTierToBranch(branch, [ledger.tier]);
    }
  } else {
    if (branch._swarmInternalPool) {
      branch.costText = branch.status === 'running' ? '内置额度池 · 执行中' : '内置额度池';
    } else {
      branch.costText = (skipLedger || branch.lane === 'subagent' || branch._allowZeroCostWhenUnmatched)
        ? '零外部费用'
        : '未匹配账本';
    }
    branch.tokensText = branch.durationSec !== null ? `${branch.durationSec}s` : '';
  }
  delete branch._preserveProviderLabel;
  cleanupTempAccountingFields();
  return { costCny: itemCostCny, costUsd: itemCostUsd };
}

function applyPaperQaOutcome(branch, output, json, exitCode, hasError) {
  const rawVerdict = json?.verdict || output.match(/\bVERDICT=(PASS|WARN|BLOCK)\b/i)?.[1] || '';
  const verdict = String(rawVerdict).toUpperCase();
  const countsMatch = output.match(/\bP0=(\d+)\s+P1=(\d+)\s+P2=(\d+)\b/i);
  const p0 = Number(json?.counts?.P0 ?? (countsMatch ? countsMatch[1] : 0)) || 0;
  const p1 = Number(json?.counts?.P1 ?? (countsMatch ? countsMatch[2] : 0)) || 0;
  const p2 = Number(json?.counts?.P2 ?? (countsMatch ? countsMatch[3] : 0)) || 0;

  const costMatch = output.match(/费用:\s*\$(\d+(?:\.\d+)?)\s*USD\s*\+\s*¥(\d+(?:\.\d+)?)\s*CNY/i);
  const rawRepUsd = Number(json?.costs?.usd ?? (costMatch ? costMatch[1] : 0));
  const rawRepCny = Number(json?.costs?.cny ?? (costMatch ? costMatch[2] : 0));
  const repUsd = Number.isFinite(rawRepUsd) && rawRepUsd > 0 ? rawRepUsd : 0;
  const repCny = Number.isFinite(rawRepCny) && rawRepCny > 0 ? rawRepCny : 0;
  if (repUsd > 0 || repCny > 0) {
    branch._reportedCosts = { usd: repUsd, cny: repCny };
  }

  let status = 'ok';
  let statusLabel = '质检完成';
  let skipLedger = false;

  if (verdict === 'PASS') {
    status = 'ok';
    statusLabel = '三关通过';
  } else if (verdict === 'WARN') {
    status = 'warn';
    const warnParts = [];
    if (p1 > 0) warnParts.push(`P1=${p1}`);
    if (p2 > 0) warnParts.push(`P2=${p2}`);
    statusLabel = warnParts.length > 0 ? `质检告警 (${warnParts.join('/')})` : '质检告警';
  } else if (verdict === 'BLOCK' || exitCode === 3) {
    status = 'blocked';
    statusLabel = p0 > 0 ? `质检阻断 (P0=${p0})` : '质检阻断 (含 P0)';
  } else if (hasError || (exitCode !== null && exitCode !== 0)) {
    if (/timeout|timed?\s*out|超时/i.test(output)) {
      status = 'warn';
      statusLabel = '质检超时';
    } else {
      status = 'blocked';
      statusLabel = '质检异常';
      if (!branch._reportedCosts) skipLedger = true;
    }
  }

  branch.status = status;
  branch.statusLabel = statusLabel;
  if (json?.artifacts?.qa_report_md && !branch.artifactPath) {
    branch.artifactPath = String(json.artifacts.qa_report_md);
  }
  if (output) {
    branch.result = output;
  }
  return skipLedger;
}

function applyWrappedExternalApiOutcome(branch, lane, tier, output, json, exitCode, hasError) {
  const isLegalOnly = Array.isArray(branch._directApiFamilies) && branch._directApiFamilies.length > 0 && branch._directApiFamilies.every((f) => f === 'legal_db');
  const isMetaProbe = /只读查询/.test(String(branch.modeTag || ''));
  let status = 'ok';
  let statusLabel = isMetaProbe
    ? '只读探活'
    : (isLegalOnly ? '检索完成' : (lane === 'offload' ? (tier === 'flex' ? 'Flex 省 50%' : '分流完成') : '完成'));
  const skipLedger = isMetaProbe;

  if (/(?:^|[\r\n])[ \t]*VERIFY[ \t]+FAIL(?=$|[ \t\r\n:(\[])/i.test(output)) {
    status = 'warn';
    statusLabel = lane === 'offload' ? '分流完成 · 待校验' : '完成 · 待校验';
  } else if (hasError || (exitCode !== null && exitCode !== 0) || json?.ok === false) {
    if (/timeout|timed?\s*out|超时/i.test(output)) {
      status = 'warn';
      statusLabel = isLegalOnly ? '检索超时' : '执行超时';
    } else {
      status = 'blocked';
      statusLabel = isLegalOnly ? '检索异常' : (lane === 'offload' ? '分流异常' : '执行异常');
      branch._allowZeroCostWhenUnmatched = true;
    }
  }

  branch.status = status;
  branch.statusLabel = statusLabel;
  if (!branch.artifactPath) {
    if (json?.output_file) {
      branch.artifactPath = String(json.output_file);
    } else {
      const pathMatch = output.match(/(?:^|[\r\n])[ \t]*(?:VERIFY[ \t]+FAIL|REVIEW_READY)[ \t]+([A-Za-z]:\\[^\r\n]+)/i);
      if (pathMatch && pathMatch[1]) {
        branch.artifactPath = pathMatch[1].trim();
      }
    }
  }
  if (output) {
    branch.result = output;
  }
  return skipLedger;
}

function applyExternalToolOutcome(branch, lane, subcmd, tier, isMetaCheck, rawOutput, explicitExitCode, hasError) {
  const output = String(rawOutput || '');
  const json = tryParseEmbeddedJson(output);
  const exitCode = explicitExitCode !== null && explicitExitCode !== undefined
    ? explicitExitCode
    : parseExitCode(output);

  if (branch._isPaperQa) {
    return applyPaperQaOutcome(branch, output, json, exitCode, hasError);
  }
  if (branch._wrappedExternalApi) {
    return applyWrappedExternalApiOutcome(branch, lane, tier, output, json, exitCode, hasError);
  }

  let status = hasError ? 'blocked' : 'ok';
  let statusLabel = hasError ? '执行异常' : '完成';
  let skipLedger = Boolean(isMetaCheck);

  const jsonStatus = String(json?.status || '').toLowerCase();
  const jsonReason = String(json?.reason || '').toLowerCase();
  const jsonMessage = String(json?.message || '');

  if (exitCode === 3 || jsonStatus === 'privacy_blocked') {
    status = 'blocked';
    statusLabel = lane === 'review' ? 'exit 3 · 隐私护栏拦截' : 'exit 3 · 隐私拦截';
    skipLedger = true;
  } else if (exitCode === 4 || jsonStatus === 'insufficient_balance') {
    if (lane === 'relay' && exitCode === 4) {
      status = 'blocked';
      statusLabel = 'exit 4 · 余额不足';
    } else {
      status = 'warn';
      statusLabel = '余额不足 · 已跳过';
    }
    skipLedger = true;
  } else if (jsonStatus === 'degradable_error' || exitCode === 2) {
    status = 'warn';
    skipLedger = true;
    if (jsonReason === 'timeout_or_network' || /timeout|超时/i.test(jsonMessage)) {
      statusLabel = '接口超时 · 已跳过';
    } else if (/balance|余额/i.test(jsonReason + ' ' + jsonMessage)) {
      statusLabel = '余额不足 · 已跳过';
    } else if (lane === 'relay' && exitCode === 2) {
      statusLabel = 'exit 2 · 已回退内置';
    } else {
      statusLabel = exitCode === 2 ? 'exit 2 · 温和跳过' : '温和跳过';
    }
  } else if ((exitCode !== null && exitCode !== 0) || (hasError && !json?.ok) || json?.ok === false) {
    status = 'blocked';
    const jsonError = String(json?.error || '').toLowerCase();
    const isInputLimit =
      jsonStatus === 'input_error' ||
      jsonStatus === 'invalid_input' ||
      jsonReason === 'input_error' ||
      jsonReason === 'invalid_input' ||
      jsonError === 'input_error' ||
      jsonError === 'invalid_input';
    const directFamilies = getBranchDirectApiFamilies(branch);
    const isDirectApiBranch = directFamilies.length > 0;
    const isLegalOnly = isDirectApiBranch && directFamilies.every((f) => f === 'legal_db');
    if (isDirectApiBranch) {
      if (/超时|超限|timeout|timed?\s*out/i.test(output)) {
        status = 'warn';
        statusLabel = isLegalOnly ? '检索超时' : '调用超时';
      } else {
        status = 'blocked';
        statusLabel = isInputLimit ? '参数超限' : (isLegalOnly ? '检索异常' : '调用异常');
      }
      skipLedger = Boolean(isMetaCheck);
    } else {
      statusLabel = isInputLimit
        ? '参数超限'
        : (lane === 'review' ? '复审异常' : (lane === 'offload' ? '分流异常' : (lane === 'local' ? '本地推理异常' : '执行异常')));
      skipLedger = true;
    }
  } else if (getBranchDirectApiFamilies(branch).length > 0) {
    const isLegalOnly = getBranchDirectApiFamilies(branch).every((f) => f === 'legal_db');
    if (isMetaCheck) {
      status = 'ok';
      statusLabel = isLegalOnly ? '状态/积分查询' : '状态/余额查询';
      skipLedger = true;
    } else {
      const rcMatches = [...output.matchAll(/\bRC=(\d+)\b/gi)];
      const zeroCount = rcMatches.filter((m) => Number(m[1]) === 0).length;
      const nonZeroCount = rcMatches.filter((m) => Number(m[1]) !== 0).length;
      const hasTimeoutHint = /超时|超限|timeout|timed?\s*out/i.test(output);
      if (nonZeroCount > 0 && zeroCount === 0) {
        status = hasTimeoutHint ? 'warn' : 'blocked';
        statusLabel = hasTimeoutHint
          ? (isLegalOnly ? '检索超时' : '调用超时')
          : (isLegalOnly ? '检索异常' : '调用异常');
      } else if (nonZeroCount > 0 && zeroCount > 0) {
        status = 'warn';
        statusLabel = hasTimeoutHint ? '部分超时' : '部分异常';
      } else {
        status = 'ok';
        statusLabel = isLegalOnly ? (subcmd === 'mcp' ? 'MCP 检索完成' : '检索完成') : '直连完成';
      }
    }
  } else if (lane === 'review') {
    const rawVerdict = json?.verdict || output.match(/VERDICT:\s*(APPROVE|CHANGES_REQUESTED|NEEDS_DISCUSSION)/i)?.[1] || '';
    const verdict = String(rawVerdict).toUpperCase();
    if (verdict === 'CHANGES_REQUESTED') {
      status = 'warn';
      statusLabel = '建议修改';
    } else if (verdict === 'NEEDS_DISCUSSION') {
      status = 'warn';
      statusLabel = '待商榷';
    } else if (verdict === 'APPROVE') {
      status = 'ok';
      statusLabel = '复审通过';
    } else {
      status = 'ok';
      statusLabel = '复审完成';
    }
  } else if (lane === 'relay') {
    status = 'ok';
    if (subcmd === 'check') {
      statusLabel = '配置/余额体检';
      skipLedger = true;
    } else if (subcmd === 'probe') {
      statusLabel = '防降智体检';
    } else {
      statusLabel = '完成';
    }
  } else if (lane === 'offload') {
    status = 'ok';
    statusLabel = isMetaCheck ? '余额/估费查询' : (tier === 'flex' ? 'Flex 省 50%' : '分流完成');
  } else if (lane === 'local') {
    skipLedger = true;
    if (/timeout|timed?\s*out|超时/i.test(output) && (hasError || (exitCode !== null && exitCode !== 0))) {
      status = 'warn';
      statusLabel = '本地推理超时';
    } else {
      status = 'ok';
      const doneLines = (output.match(/\[完成\]/g) || []).length;
      const runsNum = Number(json?.runs || 0);
      const runCount = Math.max(doneLines, Number.isFinite(runsNum) ? runsNum : 0);
      statusLabel = runCount > 1 ? `本地完成 (${runCount}轮)` : '本地推理完成';
    }
  }

  branch.status = status;
  branch.statusLabel = statusLabel;
  if (json?.output_file && !branch.artifactPath) {
    branch.artifactPath = String(json.output_file);
  }
  const preview = json?.summary_preview || json?.message || '';
  if (preview && output) {
    branch.result = `${preview}\n\n${output}`;
  } else if (output) {
    branch.result = output;
  }
  return skipLedger;
}


function createCommandBranchFinalizer(tcCtx) {
  const {
    cmd, timing, hasError, plannerArrayIdx, startClock, dispatchMs, dispatchStepIndex,
    syncCompletedStepIndex, resolvedStartMs, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, taskCompletion, genericStep, stepCreatedAt, ctx
  } = tcCtx;
  const finalizeCommandBranch = (branch, lane, subcmd, tier, isMetaCheck) => {
    branch.startTimestamp = startClock;
    branch.dispatchStepIndex = dispatchStepIndex;
    branch.startMs = resolvedStartMs;
    branch._dispatchArrayIdx = plannerArrayIdx;
    if (isBgRunningStep) {
      branch.isAsync = true;
      if (!taskCompletion) {
        const bgRestart = findEarliestBgRestart(plannerArrayIdx, ctx.serverRestarts);
        if (bgRestart) {
          branch.status = 'blocked';
          branch.statusLabel = '服务重启中断';
          branch.durationSec = Number.isFinite(bgRestart.tsMs) && Number.isFinite(dispatchMs) && bgRestart.tsMs >= dispatchMs
            ? Math.round(((bgRestart.tsMs - dispatchMs) / 1000) * 10) / 10
            : null;
          branch.completedTimestamp = formatClock(bgRestart.timestamp);
          branch.completedStepIndex = Number.isSafeInteger(bgRestart.stepIndex) ? bgRestart.stepIndex : null;
          branch.completedMs = Number.isFinite(bgRestart.tsMs) ? bgRestart.tsMs : null;
          branch._cbArrayIdx = bgRestart.arrayIdx;
          branch.result = bgRestart.content || '(服务重启导致后台任务中断)';
          return {
            kind: 'branch',
            skipLedger: true,
            branch,
            timing: {
              ...timing,
              createdMs: Number.isFinite(dispatchMs) ? dispatchMs : timing.createdMs,
              completedMs: Number.isFinite(bgRestart.tsMs) ? bgRestart.tsMs : timing.completedMs
            },
            createdAt: stepCreatedAt
          };
        }
        if (isMissingGenericAborted) {
          branch.status = 'blocked';
          branch.statusLabel = '执行未返回';
          branch.durationSec = null;
          branch.completedTimestamp = '';
          branch.completedStepIndex = null;
          branch.completedMs = null;
          branch.result = '(会话已停止，未捕获到工具返回结果)';
          return {
            kind: 'branch',
            skipLedger: true,
            branch,
            timing,
            createdAt: stepCreatedAt
          };
        }
        branch.status = 'running';
        branch.statusLabel = isMissingGenericInFlight ? '启动执行中' : '后台执行中';
        branch.durationSec = null;
        branch.completedTimestamp = '';
        branch.completedStepIndex = null;
        branch.completedMs = null;
        branch.result = timing.body || (isMissingGenericInFlight ? '(正在启动执行…)' : '(正在后台执行…)');
        return {
          kind: 'branch',
          skipLedger: true,
          branch,
          timing,
          createdAt: stepCreatedAt
        };
      }
      branch.durationSec = taskCompletion.durationSec !== null
        ? taskCompletion.durationSec
        : (Number.isFinite(taskCompletion.tsMs) && Number.isFinite(dispatchMs) && taskCompletion.tsMs >= dispatchMs
          ? Math.round(((taskCompletion.tsMs - dispatchMs) / 1000) * 10) / 10
          : null);
      branch.completedTimestamp = formatClock(taskCompletion.timestamp);
      branch.completedStepIndex = Number.isSafeInteger(taskCompletion.stepIndex)
        ? taskCompletion.stepIndex
        : null;
      branch.completedMs = Number.isFinite(taskCompletion.tsMs)
        ? taskCompletion.tsMs
        : (Number.isFinite(timing.completedMs) ? timing.completedMs : null);
      branch._cbArrayIdx = taskCompletion.arrayIdx;
      if (taskCompletion.canceled) {
        branch.status = 'blocked';
        branch.statusLabel = '已取消';
        branch.result = taskCompletion.output || '(后台任务已取消)';
        return {
          kind: 'branch',
          skipLedger: true,
          branch,
          timing: {
            ...timing,
            createdMs: Number.isFinite(dispatchMs) ? dispatchMs : timing.createdMs,
            completedMs: Number.isFinite(taskCompletion.tsMs) ? taskCompletion.tsMs : timing.completedMs
          },
          createdAt: stepCreatedAt
        };
      }
      const skipLedger = applyExternalToolOutcome(
        branch,
        lane,
        subcmd,
        tier,
        isMetaCheck,
        taskCompletion.output,
        taskCompletion.exitCode,
        false
      );
      return {
        kind: 'branch',
        skipLedger,
        branch,
        timing: {
          ...timing,
          createdMs: Number.isFinite(dispatchMs) ? dispatchMs : timing.createdMs,
          completedMs: Number.isFinite(taskCompletion.tsMs) ? taskCompletion.tsMs : timing.completedMs
        },
        createdAt: stepCreatedAt
      };
    }

    branch.completedTimestamp = Number.isFinite(timing.completedMs) ? formatClock(new Date(timing.completedMs).toISOString()) : '';
    branch.completedStepIndex = syncCompletedStepIndex;
    branch.completedMs = Number.isFinite(timing.completedMs) ? timing.completedMs : resolvedStartMs;
    const skipLedger = applyExternalToolOutcome(
      branch,
      lane,
      subcmd,
      tier,
      isMetaCheck,
      timing.body || genericStep?.error || '',
      parseExitCode(timing.body || genericStep?.error || ''),
      hasError
    );
    return {
      kind: 'branch',
      skipLedger,
      branch,
      timing,
      createdAt: stepCreatedAt
    };
  };
  return finalizeCommandBranch;
}

function classifyRelayCoderCommand(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 1. gpt-relay-coder (relay_coder.py)
  if (name === 'run_command' && isActualScriptInvocation(cmd, 'relay_coder.py')) {
    const segs = findScriptInvocationSegments(cmd, 'relay_coder.py');
    const subcmd = extractSubcmdFromSegments(segs, 'relay_coder.py', '') || cmd.match(/relay_coder\.py\S*\s+(\w+)/)?.[1] || 'run';
    const engineFlag = extractSafeLiteralFlag(cmd, 'engine');
    const modeFlag = extractSafeLiteralFlag(cmd, 'mode');
    const mode = (subcmd === 'diagnose' || subcmd === 'blueprint')
      ? (engineFlag || modeFlag || 'astra')
      : (modeFlag || engineFlag || 'sol');
    const modeLow = mode.toLowerCase();
    const explicitModel = formatModelDisplayName(extractSafeLiteralFlag(cmd, 'model'));
    const explicitLow = explicitModel.toLowerCase();
    const taskPrompt = extractSafeLiteralFlag(cmd, 'task') || extractSafeLiteralFlag(cmd, 'prompt') || toolSummary || cmd.slice(0, 140);
    let providerLabel = explicitModel || 'GPT-6.2-Sol';
    let laneLabel = 'GPT 外包编程';
    let expectedLedgerFamily = 'gpt_relay';
    if (modeLow.includes('opus') || modeLow.includes('claude') || explicitLow.includes('claude') || explicitLow.includes('opus')) {
      expectedLedgerFamily = 'claude_relay';
      laneLabel = 'Claude 外包攻坚';
      if (!explicitModel) {
        providerLabel = modeLow.includes('astra') ? 'Astra → Claude-Opus-5.5' : 'Claude-Opus-5.5';
      }
    } else if (modeLow.includes('minimax')) {
      expectedLedgerFamily = 'minimax';
      if (!explicitModel) providerLabel = modeLow.includes('astra') ? 'Astra → MiniMax-M4' : 'MiniMax-M4';
    } else if (modeLow.includes('deepseek')) {
      expectedLedgerFamily = 'deepseek';
      if (!explicitModel) providerLabel = 'DeepSeek-Flash';
    } else if (modeLow.includes('astra-sol')) {
      expectedLedgerFamily = 'gpt_relay';
      if (!explicitModel) providerLabel = 'Astra → Sol';
    } else if (modeLow.includes('astra') || subcmd === 'diagnose' || subcmd === 'blueprint') {
      expectedLedgerFamily = 'gpt_relay';
      if (!explicitModel) providerLabel = 'GPT-6.3-Astra';
    }

    const branch = {
      lane: 'relay',
      laneLabel,
      providerLabel,
      modeTag: `${subcmd} · ${mode}`,
      status: 'ok',
      statusLabel: '完成',
      durationSec: timing.durationSec,
      instruction: taskPrompt,
      result: timing.body || genericStep?.error || '(无返回正文)',
      artifactPath: extractSafeLiteralFlag(cmd, 'output') || '',
      _expectedLedgerFamily: expectedLedgerFamily,
      _ledgerAffinity: extractLedgerAffinityFromCommand(cmd, toolSummary, taskCompletion?.output || timing.body || '')
    };
    return finalizeCommandBranch(branch, 'relay', subcmd, mode, false);
  }
  return null;
}

function classifyAutoPeerReviewCommand(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 2. auto-peer-review (astra_peer_review.py)
  if (name === 'run_command' && isActualScriptInvocation(cmd, 'astra_peer_review.py')) {
    const reviewer = extractSafeLiteralFlag(cmd, 'reviewer') || 'astra';
    const reviewerLow = reviewer.toLowerCase();
    const reviewMode = (extractSafeLiteralFlag(cmd, 'mode') || 'review').toLowerCase();
    const explicitModel = formatModelDisplayName(extractSafeLiteralFlag(cmd, 'model'));
    const roundFlag = extractSafeLiteralFlag(cmd, 'round');
    const providerMap = {
      astra: 'GPT-6.3-Astra',
      glm: 'GLM-5.4',
      deepseek: 'DeepSeek-Flash',
      claude_relay: 'Claude-Opus-5.5',
      claude: 'Claude-Opus-5.5'
    };
    const familyMap = {
      astra: 'gpt_relay',
      glm: 'glm',
      deepseek: 'deepseek',
      claude_relay: 'claude_relay',
      claude: 'claude_relay'
    };
    const providerLabel = explicitModel || providerMap[reviewerLow] || reviewer;
    const modePrefix = reviewMode === 'consult' ? 'arch-consult' : 'auto-peer-review';
    const modeTag = roundFlag
      ? `${modePrefix} · ${reviewer} · 第${roundFlag}轮`
      : `${modePrefix} · ${reviewer}`;

    const branch = {
      lane: 'review',
      laneLabel: reviewMode === 'consult' ? '脱敏架构会诊' : '异构代码复审',
      providerLabel,
      modeTag,
      status: 'ok',
      statusLabel: '复审完成',
      durationSec: timing.durationSec,
      instruction: toolSummary || `执行只读${reviewMode === 'consult' ? '架构会诊' : '异构复审'} (${reviewer})`,
      result: timing.body || genericStep?.error || '(无返回正文)',
      artifactPath: extractSafeLiteralFlag(cmd, 'output') || '',
      ...(familyMap[reviewerLow] ? { _expectedLedgerFamily: familyMap[reviewerLow] } : {})
    };
    return finalizeCommandBranch(branch, 'review', '', '', false);
  }
  return null;
}

function classifyPaperQaCommand(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 2.5 chem-paper-builder multi-model QA (run_paper_qa.py / gate3_blind_review.py / gate2_render_pages.py --vision-review)
  if (name === 'run_command') {
    const isRunPaperQa = isActualScriptInvocation(cmd, 'run_paper_qa.py');
    const isGate3 = isActualScriptInvocation(cmd, 'gate3_blind_review.py');
    const isGate2Vision = isActualScriptInvocation(cmd, 'gate2_render_pages.py') && /--vision-review\b/i.test(cmd);
    if (isRunPaperQa || isGate3 || isGate2Vision) {
      const mode = isRunPaperQa ? (extractFlag(cmd, 'mode') || 'full').toLowerCase() : '';
      const hasVision = /--vision-review\b/i.test(cmd);
      const shouldTrack = isGate3 || isGate2Vision || mode !== 'format-only' || hasVision;
      if (shouldTrack) {
        const docxFlag = extractFlag(cmd, 'docx');
        const docxName = docxFlag ? extractPathBasename(docxFlag) : '';
        const outDirFlag = extractFlag(cmd, 'out-dir');
        const enginesRaw = extractFlag(cmd, 'gate3-engines') || 'gemini,deepseek,gpt';
        const engineList = enginesRaw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        const engineNameMap = { gemini: 'Gemini', deepseek: 'DS', gpt: 'GPT' };
        const familyMap = { gemini: 'gemini', deepseek: 'deepseek', gpt: 'gpt_relay' };
        const enginesLabel = engineList.map((e) => engineNameMap[e] || e).join(' · ') || 'Gemini · DS · GPT';

        let laneLabel = '试卷三关质检';
        let providerLabel = `三家族盲测 (${enginesLabel})`;
        let modeTag = `chem-paper-qa · ${mode || 'full'}${hasVision ? ' + 视觉审版' : ''}`;
        let multiFamilies = [...new Set(engineList.map((e) => familyMap[e]).filter(Boolean))];
        if (hasVision && !multiFamilies.includes('gemini')) multiFamilies.unshift('gemini');

        if (isGate2Vision || (isRunPaperQa && mode === 'format-only' && hasVision)) {
          laneLabel = '试卷视觉审版';
          providerLabel = extractFlag(cmd, 'vision-model') || 'Gemini 视觉审版';
          modeTag = 'chem-paper-qa · 视觉审版';
          multiFamilies = ['gemini'];
        } else if (isGate3) {
          laneLabel = '三家族盲测';
          modeTag = 'chem-paper-qa · 三家族盲测';
        }

        const scopeBrief = trimBriefText(extractFlag(cmd, 'scope') || '', 60);
        const instDesc = docxName
          ? `对《${docxName}》执行${laneLabel}${scopeBrief ? `（${scopeBrief}）` : ''}`
          : (toolSummary || `执行${laneLabel}`);
        const artifactPath = outDirFlag ? path.join(outDirFlag, 'qa_report.md') : '';

        const branch = {
          lane: 'review',
          laneLabel,
          providerLabel,
          modeTag,
          status: 'ok',
          statusLabel: '质检完成',
          durationSec: timing.durationSec,
          instruction: instDesc,
          result: timing.body || genericStep?.error || '(质检输出为空)',
          artifactPath,
          _isPaperQa: true,
          _multiLedgerFamilies: multiFamilies.length > 0 ? multiFamilies : ['gemini', 'deepseek', 'gpt_relay'],
          _paperQaOutDir: outDirFlag || '',
          _paperQaDocxStem: docxName ? path.posix.basename(docxName, path.posix.extname(docxName)) : ''
        };
        return finalizeCommandBranch(branch, 'review', '', '', false);
      }
    }
  }
  return null;
}

function classifyTriReviewMcpTool(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 3. legal-tri-review (tri-review-mcp)
  if (name === 'call_mcp_tool' && unwrapArg(rawArgs.ServerName).includes('tri-review')) {
    const toolName = unwrapArg(rawArgs.ToolName) || 'tri_review';
    const parsedArgs = parseJsonArgObject(rawArgs.Arguments);
    const isConsult = toolName.includes('consult');
    const isDispatch = toolName.includes('dispatch');
    const isStatusOrList = toolName === 'tri_review_job_status' || toolName === 'tri_review_list_outputs';

    if (isStatusOrList) {
      const matchedConsumed = (ctx.triJobUpdates || []).find(
        (u) => u.plannerArrayIdx === plannerArrayIdx && u.toolIndex === ctx.toolIndex && u.consumed
      );
      if (matchedConsumed) {
        return {
          kind: 'noise',
          noiseItem: {
            tool: toolName,
            detail: `核对三方联审进度${matchedConsumed.jobId ? ` (${matchedConsumed.jobId})` : ''}`,
            durationMs: timing.durationSec !== null ? Math.round(timing.durationSec * 1000) : null
          }
        };
      }
    }

    const providerLabel = isConsult
      ? 'GLM-5.3-FlashX-Legal'
      : 'DeepSeek-V4.1 + Hy4 + GLM-5.3';

    const branch = {
      lane: 'tri',
      laneLabel: '三方联审 + 终审',
      providerLabel,
      modeTag: toolName,
      status: hasError ? 'blocked' : 'ok',
      statusLabel: hasError ? '调用失败' : (isConsult ? '法条已核查' : (isDispatch ? '已提交异步三方初评' : '三方并行处理')),
      durationSec: timing.durationSec,
      startTimestamp: startClock,
      completedTimestamp: Number.isFinite(timing.completedMs) ? formatClock(new Date(timing.completedMs).toISOString()) : '',
      dispatchStepIndex,
      completedStepIndex: syncCompletedStepIndex,
      startMs: resolvedStartMs,
      completedMs: Number.isFinite(timing.completedMs) ? timing.completedMs : resolvedStartMs,
      isAsync: isDispatch,
      _dispatchArrayIdx: plannerArrayIdx,
      instruction: parsedArgs.question || parsedArgs.query || parsedArgs.title || JSON.stringify(parsedArgs).slice(0, 180),
      result: timing.body || genericStep?.error || '(已提交异步任务)',
      artifactPath: parsedArgs.file_path || ''
    };

    if (isTailMissingGeneric) {
      const bgRestart = findEarliestBgRestart(plannerArrayIdx, ctx.serverRestarts);
      branch.isAsync = true;
      if (bgRestart) {
        branch.status = 'blocked';
        branch.statusLabel = '服务重启中断';
        branch.durationSec = Number.isFinite(bgRestart.tsMs) && Number.isFinite(dispatchMs) && bgRestart.tsMs >= dispatchMs
          ? Math.round(((bgRestart.tsMs - dispatchMs) / 1000) * 10) / 10
          : null;
        branch.completedTimestamp = formatClock(bgRestart.timestamp);
        branch.completedStepIndex = Number.isSafeInteger(bgRestart.stepIndex) ? bgRestart.stepIndex : null;
        branch.completedMs = Number.isFinite(bgRestart.tsMs) ? bgRestart.tsMs : null;
        branch._cbArrayIdx = bgRestart.arrayIdx;
        branch.result = bgRestart.content || '(服务重启导致后台任务中断)';
      } else if (isMissingGenericAborted) {
        branch.status = 'blocked';
        branch.statusLabel = '执行未返回';
        branch.durationSec = null;
        branch.completedTimestamp = '';
        branch.completedStepIndex = null;
        branch.completedMs = null;
        branch.result = '(会话已停止，未捕获到三方联审返回结果)';
      } else {
        branch.status = 'running';
        branch.statusLabel = isConsult ? '法条核查中' : '三方派发中';
        branch.durationSec = null;
        branch.completedTimestamp = '';
        branch.completedStepIndex = null;
        branch.completedMs = null;
        branch.result = '(正在调用三方联审服务…)';
      }
      return {
        kind: 'branch',
        skipLedger: true,
        branch,
        timing,
        createdAt: stepCreatedAt
      };
    }

    if (isDispatch && Array.isArray(ctx.triJobUpdates)) {
      const candidates = matchTriJobCandidates(timing.body, plannerArrayIdx, ctx.toolIndex, ctx.triJobUpdates);
      if (candidates.length > 0) {
        for (const c of candidates) c.consumed = true;
        const latest = candidates[candidates.length - 1];
        const statusStr = String(latest.json?.status || latest.body || '').toLowerCase();
        if (latest.hasError || /\b(failed|error)\b/.test(statusStr)) {
          branch.status = 'blocked';
          branch.statusLabel = '联审异常';
        } else if (/\b(partial|degraded)\b/.test(statusStr)) {
          branch.status = 'warn';
          branch.statusLabel = '部分完成';
        } else if (/\b(running|pending|queued|in_progress)\b/.test(statusStr)) {
          branch.status = 'running';
          branch.statusLabel = '三方并行初评中';
        } else {
          branch.status = 'ok';
          branch.statusLabel = '三方初评完成';
        }
        const cbMs = latest.timing.completedMs || latest.timing.createdMs;
        if (branch.status === 'running') {
          branch.completedStepIndex = null;
          branch.completedMs = null;
        } else {
          branch.completedStepIndex = Number.isSafeInteger(latest.stepIndex)
            ? latest.stepIndex
            : null;
          branch.completedMs = Number.isFinite(cbMs)
            ? cbMs
            : (Number.isFinite(timing.completedMs) ? timing.completedMs : null);
        }
        if (Number.isFinite(cbMs) && Number.isFinite(dispatchMs) && cbMs >= dispatchMs) {
          branch.durationSec = Math.round(((cbMs - dispatchMs) / 1000) * 10) / 10;
          branch.completedTimestamp = formatClock(new Date(cbMs).toISOString());
        }
        branch._cbArrayIdx = latest.plannerArrayIdx;
        if (latest.body) {
          branch.result = `${latest.body}\n\n[派发回执]\n${branch.result}`;
        }
      }
    }

    return {
      kind: 'branch',
      branch,
      timing,
      createdAt: stepCreatedAt
    };
  }
  return null;
}

function classifyLegalDbMcpTool(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 3.5 legal-db MCP tools (yuandian-legal / deli-legal)
  const mcpServerLower = name === 'call_mcp_tool' ? unwrapArg(rawArgs.ServerName).toLowerCase() : '';
  const isYuandianMcp =
    mcpServerLower.includes('yuandian-legal') ||
    mcpServerLower.includes('yuandian') ||
    /^mcp_yuandian[-_]legal_/i.test(name);
  const isDeliMcp =
    mcpServerLower.includes('deli-legal') ||
    /^mcp_deli[-_]legal_/i.test(name);
  if (isYuandianMcp || isDeliMcp) {
    const providerKey = isYuandianMcp && !isDeliMcp ? 'yuandian' : (isDeliMcp && !isYuandianMcp ? 'deli' : '');
    const meta = legalProvidersMeta(providerKey ? [providerKey] : ['yuandian', 'deli']);
    const toolName = name === 'call_mcp_tool'
      ? (unwrapArg(rawArgs.ToolName) || (isYuandianMcp ? 'yuandian_mcp' : 'deli_mcp'))
      : name.replace(/^mcp_(?:yuandian|deli)[-_]legal_/i, '');
    const parsedArgs = name === 'call_mcp_tool' ? parseJsonArgObject(rawArgs.Arguments) : rawArgs;
    const isProbe = /list_tools|tools\/list|get_user_balance|balance/i.test(toolName);
    const branch = {
      lane: 'offload',
      laneLabel: meta.label,
      providerLabel: meta.label,
      modeTag: isProbe ? `mcp · ${toolName} · 只读查询` : `mcp · ${toolName}`,
      status: hasError ? 'blocked' : 'ok',
      statusLabel: hasError ? '检索异常' : (isProbe ? '状态/积分查询' : 'MCP 检索完成'),
      durationSec: timing.durationSec,
      instruction: parsedArgs.keywords || parsedArgs.query || parsedArgs.regulation_name || parsedArgs.title || toolSummary || `调用 ${meta.label} MCP (${toolName})`,
      result: timing.body || genericStep?.error || '(无返回正文)',
      artifactPath: '',
      _directApiFamily: 'legal_db',
      _directApiFamilies: ['legal_db'],
      _legalDbProviders: meta.providers,
      _legalDbPoolLabel: meta.poolLabel,
      _preserveProviderLabel: true
    };
    return finalizeCommandBranch(branch, 'offload', isProbe ? 'status' : 'mcp', '', isProbe);
  }
  return null;
}

function classifyGeminiOffloadCommand(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 4. gemini-api-offload (gemini_offload.py)
  if (name === 'run_command' && isActualScriptInvocation(cmd, 'gemini_offload.py')) {
    const segs = findScriptInvocationSegments(cmd, 'gemini_offload.py');
    const subcmd = extractSubcmdFromSegments(segs, 'gemini_offload.py', '') || cmd.match(/gemini_offload\.py\S*\s+(\w+)/)?.[1] || 'ask';
    const isMetaCheck = subcmd === 'account' || subcmd === 'estimate';
    const tier = isMetaCheck ? 'local' : (extractSafeLiteralFlag(cmd, 'tier') || (subcmd === 'audio' ? 'standard' : 'flex'));
    const model = extractSafeLiteralFlag(cmd, 'model') || 'Gemini API';

    const branch = {
      lane: 'offload',
      laneLabel: 'Gemini API 分流',
      providerLabel: isMetaCheck ? 'Gemini Offload CLI' : model,
      modeTag: isMetaCheck ? `${subcmd} · 只读查询` : `${subcmd} · ${tier === 'flex' ? 'Flex 5折' : tier}`,
      status: 'ok',
      statusLabel: isMetaCheck ? '余额/估费查询' : (tier === 'flex' ? 'Flex 省 50%' : '分流完成'),
      durationSec: timing.durationSec,
      instruction: toolSummary || extractSafeLiteralFlag(cmd, 'prompt') || `执行 ${subcmd} 分流任务`,
      result: timing.body || genericStep?.error || '(无返回正文)',
      artifactPath: extractSafeLiteralFlag(cmd, 'output') || '',
      _preserveProviderLabel: isMetaCheck,
      _ledgerAffinity: extractLedgerAffinityFromCommand(cmd, toolSummary, taskCompletion?.output || timing.body || '')
    };
    return finalizeCommandBranch(branch, 'offload', subcmd, tier, isMetaCheck);
  }
  return null;
}

function classifyDirectApiOrDomainCommand(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 4.5 Direct API clients & domain wrappers (claude_relay_client / gpt_relay_client / deepseek_client / glm_client / minimax_client / chem_public_review / legal_astra_consult)
  if (name === 'run_command') {
    const rawCmdLow = cmd.toLowerCase();
    const directCandidates = [];
    const pushCandidate = (spec, segs, subcmd, isMetaCheck, orderHintIdx) => {
      const orderIdx = Number.isFinite(orderHintIdx) && orderHintIdx >= 0 ? orderHintIdx : Number.MAX_SAFE_INTEGER;
      directCandidates.push({ spec, segs, subcmd, isMetaCheck, orderIdx });
    };

    for (const spec of DIRECT_API_CLIENTS) {
      const segs = findScriptInvocationSegments(cmd, spec.script);
      if (segs.length === 0) continue;
      const escaped = spec.script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const subcmdRe = new RegExp(`(?:${escaped})["']?\\s+["']?([a-zA-Z][a-zA-Z0-9_-]*)["']?`, 'i');
      const subcmds = segs.map((seg) => {
        const m = subcmdRe.exec(seg);
        return (m ? m[1] : (spec.family === 'legal_db' ? 'status' : 'ask')).toLowerCase();
      });
      const nonMetaSub = subcmds.find((sc) => !DIRECT_API_META_SUBCMDS.has(sc));
      const isMetaCheck = !nonMetaSub;
      const subcmd = isMetaCheck ? (subcmds[0] || 'status') : nonMetaSub;
      let resolvedSpec = spec;
      if (spec.family === 'legal_db') {
        const provFlag = (extractSafeLiteralFlag(segs.join(' ; '), 'provider') || 'all').toLowerCase();
        const meta = legalProvidersMeta(provFlag === 'yuandian' || provFlag === 'deli' ? [provFlag] : ['yuandian', 'deli']);
        resolvedSpec = {
          ...spec,
          laneLabel: meta.label,
          defaultModel: meta.label,
          legalProviders: meta.providers,
          legalPoolLabel: meta.poolLabel,
          preserveLabel: true
        };
      }
      pushCandidate(resolvedSpec, segs, subcmd, isMetaCheck, rawCmdLow.indexOf(spec.script.toLowerCase()));
    }

    for (const lSpec of LEGAL_MCP_LAUNCHER_CLIENTS) {
      const lSegs = findScriptInvocationSegments(cmd, lSpec.script);
      if (lSegs.length === 0) continue;
      const nonMetaSegs = lSegs.filter((seg) => !/--(?:check|probe)\b/i.test(seg));
      const isMetaCheck = nonMetaSegs.length === 0;
      const subcmd = isMetaCheck
        ? (/--probe\b/i.test(lSegs[0] || '') ? 'probe' : 'check')
        : 'mcp';
      const meta = legalProvidersMeta([lSpec.legalProvider]);
      pushCandidate(
        {
          ...lSpec,
          legalProviders: meta.providers,
          legalPoolLabel: meta.poolLabel,
          preserveLabel: true
        },
        lSegs,
        subcmd,
        isMetaCheck,
        rawCmdLow.indexOf(lSpec.script.toLowerCase())
      );
    }

    const chemSegs = findScriptInvocationSegments(cmd, 'chem_public_review.py');
    if (chemSegs.length > 0) {
      const subcmdRe = /(?:chem_public_review\.py)["']?\s+["']?([a-zA-Z][a-zA-Z0-9_-]*)["']?/i;
      const subcmds = chemSegs.map((seg) => {
        const m = subcmdRe.exec(seg);
        return (m ? m[1] : 'review').toLowerCase();
      });
      const nonMetaSub = subcmds.find((sc) => !['status', 'balance', 'check'].includes(sc));
      const isMetaCheck = !nonMetaSub;
      const subcmd = isMetaCheck ? (subcmds[0] || 'status') : nonMetaSub;
      pushCandidate(
        {
          script: 'chem_public_review.py',
          family: 'claude_relay',
          laneLabel: '化学教研二审',
          defaultModel: 'Claude-Opus-5.5',
          cliLabel: 'Claude Relay CLI',
          domainTag: '化学教研二审'
        },
        chemSegs,
        subcmd,
        isMetaCheck,
        rawCmdLow.indexOf('chem_public_review.py')
      );
    }

    const legalSegs = findScriptInvocationSegments(cmd, 'legal_astra_consult.py');
    if (legalSegs.length > 0) {
      const subcmdRe = /(?:legal_astra_consult\.py)["']?\s+["']?([a-zA-Z][a-zA-Z0-9_-]*)["']?/i;
      const legalBaseIdx = rawCmdLow.indexOf('legal_astra_consult.py');
      const byEngine = new Map();
      for (let idx = 0; idx < legalSegs.length; idx++) {
        const seg = legalSegs[idx];
        const m = subcmdRe.exec(seg);
        const sub = (m ? m[1] : 'ask').toLowerCase();
        const isMeta = ['status', 'balance', 'check'].includes(sub);
        const engine = (extractSafeLiteralFlag(seg, 'engine') || 'astra').toLowerCase();
        const isClaude = engine === 'claude_relay' || engine === 'claude';
        const famKey = isClaude ? 'claude_relay' : 'gpt_relay';
        if (!byEngine.has(famKey)) {
          byEngine.set(famKey, {
            spec: isClaude
              ? {
                  script: 'legal_astra_consult.py',
                  family: 'claude_relay',
                  laneLabel: '法律脱敏外脑',
                  defaultModel: 'Claude-Opus-5.5',
                  cliLabel: 'Claude Relay CLI',
                  domainTag: '法律脱敏外脑'
                }
              : {
                  script: 'legal_astra_consult.py',
                  family: 'gpt_relay',
                  laneLabel: '法律脱敏外脑',
                  defaultModel: 'GPT-6.3-Astra',
                  cliLabel: 'GPT Relay CLI',
                  domainTag: '法律脱敏外脑'
                },
            segs: [],
            subcmds: [],
            orderIdx: legalBaseIdx >= 0 ? legalBaseIdx + idx : Number.MAX_SAFE_INTEGER
          });
        }
        const grp = byEngine.get(famKey);
        grp.segs.push(seg);
        grp.subcmds.push({ sub, isMeta });
      }
      for (const grp of byEngine.values()) {
        const nonMeta = grp.subcmds.find((s) => !s.isMeta);
        const isMetaCheck = !nonMeta;
        const subcmd = nonMeta ? nonMeta.sub : (grp.subcmds[0]?.sub || 'status');
        pushCandidate(grp.spec, grp.segs, subcmd, isMetaCheck, grp.orderIdx);
      }
    }

    if (directCandidates.length > 0) {
      if (rawArgs.IsDaemon !== true && rawArgs.IsDaemon !== 'true') {
        const wrappedInline = detectWrappedExternalApiInvocation(cmd, {
          cwd: unwrapArg(rawArgs.Cwd) || ctx.defaultCwd || ''
        });
        if (wrappedInline) {
          const wSpecs = Array.isArray(wrappedInline.specs) && wrappedInline.specs.length > 0
            ? wrappedInline.specs
            : [wrappedInline.spec];
          const wrappedOrderIdx = rawCmdLow.indexOf(wrappedInline.scriptName.toLowerCase());
          for (const ws of wSpecs) {
            if (!ws) continue;
            directCandidates.push({
              spec: { ...ws, cliLabel: ws.defaultModel },
              segs: [cmd],
              subcmd: 'ask',
              isMetaCheck: false,
              isWrapped: true,
              isDirectApi: Boolean(ws.isDirectApi),
              orderIdx: wrappedOrderIdx >= 0 ? wrappedOrderIdx : Number.MAX_SAFE_INTEGER
            });
          }
        }
      }

      directCandidates.sort((a, b) => a.orderIdx - b.orderIdx);
      const dedupByChannel = new Map();
      for (const cand of directCandidates) {
        const famKey = `${cand.spec.family}:${cand.isDirectApi === false ? 'nondirect' : 'direct'}`;
        const prev = dedupByChannel.get(famKey);
        if (!prev) {
          dedupByChannel.set(famKey, cand);
        } else if (prev.isMetaCheck && !cand.isMetaCheck) {
          dedupByChannel.set(famKey, { ...cand, orderIdx: Math.min(prev.orderIdx, cand.orderIdx) });
        } else if (prev.isMetaCheck === cand.isMetaCheck) {
          dedupByChannel.set(famKey, {
            ...prev,
            segs: [...prev.segs, ...cand.segs]
          });
        }
      }
      const deduped = [...dedupByChannel.values()].sort((a, b) => a.orderIdx - b.orderIdx);
      const nonMetaCandidates = deduped.filter((c) => !c.isMetaCheck);
      const activeCandidates = nonMetaCandidates.length > 0 ? nonMetaCandidates : deduped;

      const onlyWrappedRemaining = activeCandidates.every((c) => c.isWrapped);
      if (!onlyWrappedRemaining) {
        if (activeCandidates.length === 1) {
          const { spec, segs, isMetaCheck, subcmd } = activeCandidates[0];
          const segText = segs.join(' ; ');
          const explicitModel = formatModelDisplayName(extractSafeLiteralFlag(segText, 'model'));
          const taskFlag = extractSafeLiteralFlag(segText, 'task');
          const noteFlag = extractSafeLiteralFlag(segText, 'note');
          const promptFlag = extractSafeLiteralFlag(segText, 'prompt');
          const outFlag = extractSafeLiteralFlag(segText, 'output');

          const providerLabel = isMetaCheck ? spec.cliLabel : (explicitModel || spec.defaultModel);
          let modeTag;
          if (spec.domainTag) {
            modeTag = isMetaCheck
              ? `${subcmd} · 只读查询 · ${spec.domainTag}`
              : (taskFlag ? `${subcmd} · ${spec.domainTag} · ${taskFlag}` : `${subcmd} · ${spec.domainTag}`);
          } else {
            modeTag = isMetaCheck
              ? `${subcmd} · 只读查询`
              : (taskFlag ? `${subcmd} · 直连 · ${taskFlag}` : `${subcmd} · 直连`);
          }
          const instruction = promptFlag || noteFlag || toolSummary || `调用 ${providerLabel} 执行 ${taskFlag || spec.domainTag || subcmd}`;

          const branch = {
            lane: 'offload',
            laneLabel: spec.laneLabel,
            providerLabel,
            modeTag,
            status: 'ok',
            statusLabel: isMetaCheck ? (spec.family === 'legal_db' ? '状态/积分查询' : '状态/余额查询') : (spec.family === 'legal_db' ? '检索完成' : '直连完成'),
            durationSec: timing.durationSec,
            instruction,
            result: timing.body || genericStep?.error || '(无返回正文)',
            artifactPath: outFlag,
            _directApiFamily: spec.family,
            _directApiFamilies: [spec.family],
            ...(Array.isArray(spec.legalProviders) ? { _legalDbProviders: spec.legalProviders } : {}),
            ...(spec.legalPoolLabel ? { _legalDbPoolLabel: spec.legalPoolLabel } : {}),
            _preserveProviderLabel: isMetaCheck || Boolean(spec.preserveLabel),
            _ledgerAffinity: extractLedgerAffinityFromCommand(cmd, toolSummary, taskCompletion?.output || timing.body || '')
          };
          return finalizeCommandBranch(branch, 'offload', subcmd, '', isMetaCheck);
        }

        const allMeta = activeCandidates.every((c) => c.isMetaCheck);
        const firstSubcmd = activeCandidates[0].subcmd;
        const staticTargets = activeCandidates.map((c) => {
          const segText = c.segs.join(' ; ');
          const explicitModel = c.isWrapped ? '' : formatModelDisplayName(extractSafeLiteralFlag(segText, 'model'));
          return {
            family: c.spec.family,
            defaultModel: explicitModel || c.spec.defaultModel
          };
        });
        const labelParts = allMeta
          ? activeCandidates.map((c) => c.spec.cliLabel)
          : staticTargets.map((t) => t.defaultModel);
        const providerLabel = labelParts.length > 3
          ? `${labelParts.slice(0, 3).join(' / ')} 等${labelParts.length}${allMeta ? '通道' : '模型'}`
          : labelParts.join(' / ');
        const directFamilies = [...new Set(
          activeCandidates.filter((c) => c.isDirectApi !== false).map((c) => c.spec.family)
        )];
        const legalProviders = [...new Set(
          activeCandidates.flatMap((c) => (Array.isArray(c.spec.legalProviders) ? c.spec.legalProviders : []))
        )];
        const nonDirectTargets = activeCandidates
          .filter((c) => c.isDirectApi === false)
          .map((c) => ({ lane: c.spec.lane, family: c.spec.family }));

        const branch = {
          lane: 'offload',
          laneLabel: allMeta ? '多通道 API 查询' : '多通道 API 并发',
          providerLabel,
          modeTag: allMeta ? `${firstSubcmd} · 只读查询` : `${firstSubcmd} · 直连 · 多通道`,
          status: 'ok',
          statusLabel: allMeta ? '状态/余额查询' : '直连完成',
          durationSec: timing.durationSec,
          instruction: toolSummary || `${allMeta ? '查询' : '并发调用'} ${providerLabel}`,
          result: timing.body || genericStep?.error || '(无返回正文)',
          artifactPath: extractSafeLiteralFlag(cmd, 'output') || '',
          _directApiFamily: directFamilies[0],
          _directApiFamilies: directFamilies,
          ...(legalProviders.length > 0 ? { _legalDbProviders: legalProviders, _legalDbPoolLabel: legalProvidersMeta(legalProviders).poolLabel } : {}),
          _directApiStaticTargets: staticTargets,
          ...(nonDirectTargets.length > 0 ? { _wrappedNonDirectTargets: nonDirectTargets } : {}),
          _preserveProviderLabel: allMeta || directFamilies.every((f) => f === 'legal_db'),
          _ledgerAffinity: extractLedgerAffinityFromCommand(cmd, toolSummary, taskCompletion?.output || timing.body || '')
        };
        return finalizeCommandBranch(branch, 'offload', firstSubcmd, '', allMeta);
      }
    }
  }
  return null;
}

function classifyWrappedExternalApiCommand(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 4.55 Wrapped external API script (scripts invoking gemini_offload / relay_coder / direct API clients)
  if (name === 'run_command' && rawArgs.IsDaemon !== true && rawArgs.IsDaemon !== 'true') {
    const wrapped = detectWrappedExternalApiInvocation(cmd, {
      cwd: unwrapArg(rawArgs.Cwd) || ctx.defaultCwd || ''
    });
    if (wrapped) {
      const { spec, scriptName, defaultModel, defaultTier } = wrapped;
      const specs = Array.isArray(wrapped.specs) && wrapped.specs.length > 0 ? wrapped.specs : [spec];
      const isMulti = specs.length > 1;
      const directFamilies = [...new Set(
        specs.filter((s) => s.isDirectApi).map((s) => s.family).filter(Boolean)
      )];
      const nonDirectTargets = isMulti
        ? specs.filter((s) => !s.isDirectApi).map((s) => ({ lane: s.lane, family: s.family }))
        : [];
      const hasLegalFamily = directFamilies.includes('legal_db');
      const legalProviders = hasLegalFamily
        ? [...new Set([
            ...(Array.isArray(wrapped.legalProviders) ? wrapped.legalProviders : []),
            ...specs.flatMap((s) => (Array.isArray(s.legalProviders) ? s.legalProviders : []))
          ])]
        : [];
      const isLegalOnly = directFamilies.length > 0 && directFamilies.every((f) => f === 'legal_db') && nonDirectTargets.length === 0;
      const mergedLegalLabel = legalProviders.length > 0 ? legalProvidersMeta(legalProviders).label : '';
      const explicitModel = formatModelDisplayName(extractSafeLiteralFlag(cmd, 'model'));
      const providerLabel = isMulti
        ? (specs.length > 3
            ? `${specs.slice(0, 3).map((s) => s.defaultModel).join(' / ')} 等${specs.length}模型`
            : specs.map((s) => s.defaultModel).join(' / '))
        : (isLegalOnly && mergedLegalLabel
            ? mergedLegalLabel
            : (explicitModel || formatModelDisplayName(defaultModel) || spec.defaultModel));
      const lane = isMulti
        ? (specs.some((s) => s.lane === 'offload') ? 'offload' : spec.lane)
        : spec.lane;
      const laneLabel = isMulti
        ? '多通道 API 并发'
        : (isLegalOnly && mergedLegalLabel ? mergedLegalLabel : spec.laneLabel);
      const tierRaw = (extractSafeLiteralFlag(cmd, 'tier') || defaultTier || '').toLowerCase();
      const batchFlag = extractSafeLiteralFlag(cmd, 'batch');
      const tierLabel = tierRaw === 'flex' ? 'Flex 5折' : tierRaw;
      const isMetaProbe = Boolean(wrapped.isMetaProbe);
      const modeParts = [scriptName];
      if (isMetaProbe) modeParts.push('只读查询');
      else if (tierLabel) modeParts.push(tierLabel);
      else if (batchFlag) modeParts.push(batchFlag);

      const directAttrs = isMulti
        ? {
            ...(directFamilies.length > 0 ? { _directApiFamily: directFamilies[0], _directApiFamilies: directFamilies } : {}),
            _directApiStaticTargets: specs.map((s) => ({ family: s.family, defaultModel: s.defaultModel })),
            ...(nonDirectTargets.length > 0 ? { _wrappedNonDirectTargets: nonDirectTargets } : {})
          }
        : (spec.isDirectApi
            ? {
                _directApiFamily: spec.family,
                _directApiFamilies: [spec.family]
              }
            : {});

      const branch = {
        lane,
        laneLabel,
        providerLabel,
        modeTag: modeParts.join(' · '),
        status: 'ok',
        statusLabel: isMetaProbe
          ? '只读探活'
          : (isLegalOnly ? '检索完成' : (lane === 'offload' ? (tierRaw === 'flex' ? 'Flex 省 50%' : '分流完成') : '完成')),
        durationSec: timing.durationSec,
        instruction: toolSummary || extractSafeLiteralFlag(cmd, 'note') || `运行 ${scriptName}${batchFlag ? ` (${batchFlag})` : ''}`,
        result: timing.body || genericStep?.error || '(无返回正文)',
        artifactPath: extractSafeLiteralFlag(cmd, 'output') || extractSafeLiteralFlag(cmd, 'out-dir') || '',
        _wrappedExternalApi: true,
        _wrappedScriptName: scriptName,
        ...(legalProviders.length > 0 ? { _legalDbProviders: legalProviders, _legalDbPoolLabel: legalProvidersMeta(legalProviders).poolLabel } : {}),
        ...(isLegalOnly ? { _preserveProviderLabel: true } : {}),
        _ledgerAffinity: extractLedgerAffinityFromCommand(cmd, toolSummary, taskCompletion?.output || timing.body || ''),
        ...directAttrs
      };
      return finalizeCommandBranch(branch, lane, 'wrapped', tierRaw, isMetaProbe);
    }
  }
  return null;
}

function classifyLocalLlmCommand(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 4.6 Local LLM invocation (llama-server / llama-cli / Ollama / local scripts)
  if (name === 'run_command' && rawArgs.IsDaemon !== true && rawArgs.IsDaemon !== 'true') {
    const effectiveOut = taskCompletion?.output || timing.body || '';
    const localInfo = detectLocalModelInvocation(cmd, {
      toolSummary,
      outputText: effectiveOut,
      cwd: unwrapArg(rawArgs.Cwd) || ctx.defaultCwd || ''
    });
    if (localInfo) {
      const modeTag = localInfo.models.length > 1
        ? `local · ${localInfo.engine} · 多模型`
        : `local · ${localInfo.engine}`;
      const instruction =
        toolSummary ||
        (localInfo.scriptName ? `运行 ${localInfo.scriptName} 调用本地模型` : cmd.slice(0, 140));
      const branch = {
        lane: 'local',
        laneLabel: '本地模型',
        providerLabel: localInfo.providerLabel || '本地模型',
        modeTag,
        status: 'ok',
        statusLabel: '本地推理完成',
        durationSec: timing.durationSec,
        instruction,
        result: timing.body || genericStep?.error || '(无返回正文)',
        artifactPath: extractSafeLiteralFlag(cmd, 'output') || '',
        _preserveProviderLabel: true
      };
      return finalizeCommandBranch(branch, 'local', localInfo.engine, '', false);
    }
  }
  return null;
}

function classifyBuiltInConcurrencyTool(tcCtx) {
  const {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch
  } = tcCtx;
  // 5. Antigravity built-in concurrency & cross-window handoff
  if (
    name === 'invoke_subagent' ||
    name === 'swarm' ||
    name === 'run_workflow' ||
    name === 'send_message' ||
    (name === 'run_command' && (isActualScriptInvocation(cmd, ['handoff.py', 'conv_handoff.py', 'spawn_conv.py']) || isCreateConvInvocation(cmd)))
  ) {
    let providerLabel = name;
    let modeTag = name;
    let instruction = '';
    let isAsync = false;
    let status = hasError ? 'blocked' : 'ok';
    let statusLabel = hasError ? '执行异常' : '已派发 / 完成';
    let durationSec = timing.durationSec;
    let completedTimestamp = Number.isFinite(timing.completedMs)
      ? formatClock(new Date(timing.completedMs).toISOString())
      : '';
    let completedMs = Number.isFinite(timing.completedMs) ? timing.completedMs : resolvedStartMs;
    let completedStepIndex = syncCompletedStepIndex;
    let resultText = timing.body || genericStep?.error || '(执行中或已转入异步)';
    let cbArrayIdx = null;
    let targetConvId = '';
    let targetTitle = '';
    let subConvId = '';

    if (name === 'invoke_subagent') {
      const role = unwrapArg(rawArgs.Role);
      const typeName = unwrapArg(rawArgs.TypeName) || 'inherit';
      const modelName = unwrapArg(rawArgs.Model);
      providerLabel = `${role || typeName || 'Subagent'}${modelName ? ` · ${modelName}` : ''}`;
      modeTag = `invoke_subagent (${typeName}) · 第 1 轮`;
      instruction = unwrapArg(rawArgs.Prompt);
      isAsync = true;

      const subIdMatch = (genericStep?.content || '').match(/"conversationId"\s*:\s*"([a-zA-Z0-9_-]{8,64})"/);
      const subUuid = subIdMatch ? subIdMatch[1] : '';
      if (!hasError && subUuid) {
        subConvId = subUuid;
        ctx.subagentRoundMap?.set(subUuid, 1);
        ctx.subagentLabelMap?.set(subUuid, role || typeName || subUuid.slice(0, 8));
        const outcome = resolveSubagentRoundOutcome({
          subUuid,
          roundNum: 1,
          plannerArrayIdx,
          fallbackResult: resultText,
          ctx
        });
        if (outcome.settled) {
          cbArrayIdx = outcome.cbArrayIdx;
          completedMs = Number.isFinite(outcome.tsMs) ? outcome.tsMs : completedMs;
          completedStepIndex = Number.isSafeInteger(outcome.stepIndex) ? outcome.stepIndex : null;
          completedTimestamp = formatClock(outcome.timestamp);
          durationSec = Number.isFinite(outcome.tsMs) && Number.isFinite(dispatchMs) && outcome.tsMs >= dispatchMs
            ? Math.round(((outcome.tsMs - dispatchMs) / 1000) * 10) / 10
            : durationSec;
          resultText = outcome.resultText;
          status = outcome.status;
          statusLabel = outcome.statusLabel;
        } else {
          status = 'running';
          statusLabel = '第 1 轮执行中';
          durationSec = null;
          completedTimestamp = '';
          completedMs = null;
          completedStepIndex = null;
          resultText = '(正在后台执行，等待子代理回传…)';
        }
      } else if (!hasError && (!genericStep || genericStep.status === 'RUNNING')) {
        const bgRestart = findEarliestBgRestart(plannerArrayIdx, ctx.serverRestarts);
        if (bgRestart) {
          status = 'blocked';
          statusLabel = '服务重启中断';
          durationSec = Number.isFinite(bgRestart.tsMs) && Number.isFinite(dispatchMs) && bgRestart.tsMs >= dispatchMs
            ? Math.round(((bgRestart.tsMs - dispatchMs) / 1000) * 10) / 10
            : null;
          completedTimestamp = formatClock(bgRestart.timestamp);
          completedStepIndex = Number.isSafeInteger(bgRestart.stepIndex) ? bgRestart.stepIndex : null;
          completedMs = Number.isFinite(bgRestart.tsMs) ? bgRestart.tsMs : null;
          cbArrayIdx = bgRestart.arrayIdx;
          resultText = bgRestart.content || '(服务重启导致后台任务中断)';
        } else {
          status = 'running';
          statusLabel = !genericStep ? '第 1 轮启动中' : '第 1 轮执行中';
          durationSec = null;
          completedTimestamp = '';
          completedMs = null;
          completedStepIndex = null;
          resultText = '(正在启动子代理，等待分配会话与回传…)';
        }
      } else if (hasError) {
        isAsync = false;
        if (!timing.body && !genericStep?.error) {
          resultText = '(子代理启动失败)';
        }
      }
    } else if (name === 'send_message') {
      const recipient = unwrapArg(rawArgs.Recipient);
      const prevRound = ctx.subagentRoundMap?.get(recipient) || 0;
      const nextRound = prevRound + 1;
      const knownLabel = ctx.subagentLabelMap?.get(recipient) || '';
      providerLabel = knownLabel
        ? `${knownLabel} · 第 ${nextRound} 轮`
        : `消息 → ${recipient.slice(0, 8)}`;
      modeTag = prevRound > 0 ? `send_message · 第 ${nextRound} 轮追问` : 'send_message · 追问';
      instruction = unwrapArg(rawArgs.Message);

      if (hasError) {
        isAsync = false;
        status = 'blocked';
        statusLabel = '发送失败';
        if (!timing.body && !genericStep?.error) {
          resultText = '(消息发送失败)';
        }
      } else {
        if (recipient) ctx.subagentRoundMap?.set(recipient, nextRound);
        isAsync = true;
        const outcome = resolveSubagentRoundOutcome({
          subUuid: recipient,
          roundNum: nextRound,
          plannerArrayIdx,
          fallbackResult: resultText,
          ctx
        });
        if (outcome.settled) {
          cbArrayIdx = outcome.cbArrayIdx;
          completedMs = Number.isFinite(outcome.tsMs) ? outcome.tsMs : completedMs;
          completedStepIndex = Number.isSafeInteger(outcome.stepIndex) ? outcome.stepIndex : null;
          completedTimestamp = formatClock(outcome.timestamp);
          durationSec = Number.isFinite(outcome.tsMs) && Number.isFinite(dispatchMs) && outcome.tsMs >= dispatchMs
            ? Math.round(((outcome.tsMs - dispatchMs) / 1000) * 10) / 10
            : durationSec;
          resultText = outcome.resultText;
          status = outcome.status;
          statusLabel = outcome.statusLabel;
        } else if (knownLabel && !ctx.hasUserInputAfter?.(plannerArrayIdx)) {
          status = 'running';
          statusLabel = '等待回传';
          durationSec = null;
          completedTimestamp = '';
          completedMs = null;
          completedStepIndex = null;
          resultText = '(已发送追问指令，等待子代理回传…)';
        } else {
          statusLabel = '已投递';
        }
      }
    } else if (name === 'swarm') {
      const swarmName = unwrapArg(rawArgs.name).trim();
      const swarmAction = unwrapArg(rawArgs.action).trim().toLowerCase();
      if (swarmAction !== 'add' && swarmAction !== 'model') {
        const detailMap = {
          models: '查询 Swarm 可用模型列表',
          status: '查看 Swarm 成员在线状态',
          title: `设置 Swarm 看板标题${unwrapArg(rawArgs.title) ? `：${unwrapArg(rawArgs.title)}` : ''}`,
          kill: `释放 Swarm 节点${swarmName ? ` (${swarmName})` : ''}`
        };
        return {
          kind: 'noise',
          noiseItem: {
            tool: 'swarm',
            detail: detailMap[swarmAction] || `Swarm 管理操作 (${swarmAction || 'run'})`,
            durationMs: timing.durationSec !== null ? Math.round(timing.durationSec * 1000) : null
          }
        };
      }

      const isSwitchAction = swarmAction === 'model';
      const dispatchJson = tryParseEmbeddedJson(timing.body);
      const rawModelArg = unwrapArg(rawArgs.model).trim();
      const workersArr = Array.isArray(dispatchJson?.workers) ? dispatchJson.workers : [];
      const firstWorker = workersArr[0] || {};
      const workerNames = [
        ...new Set([
          swarmName,
          String(dispatchJson?.name || '').trim(),
          ...workersArr.map((w) => String(w?.name || '').trim())
        ].filter(Boolean))
      ];
      const subUuidCandidates = [
        String(dispatchJson?.conversation_id || dispatchJson?.conversationId || '').trim(),
        ...workersArr.map((w) => String(w?.conversation_id || w?.conversationId || '').trim())
      ].filter((id) => isValidConvId(id));
      if (subUuidCandidates.length > 0) subConvId = subUuidCandidates[0];

      const rawDisplayName = String(
        dispatchJson?.model_display_name ||
        firstWorker?.model_display_name ||
        ''
      ).trim();
      const rawModelId = String(
        rawModelArg ||
        dispatchJson?.model ||
        firstWorker?.model ||
        ctx.plannerModel ||
        ''
      ).trim();

      const outcome = resolveSwarmWorkerOutcome({
        workerNames,
        subConvId,
        plannerArrayIdx,
        dispatchMs,
        fallbackResult: resultText,
        isSwitchAction,
        ctx
      });

      const resolvedModelName = formatSwarmModelDisplayName(
        rawModelId || outcome?.workerMeta?.model || '',
        rawDisplayName
      );
      providerLabel = resolvedModelName || `Swarm · ${swarmName || 'worker'}`;
      const baseWorkerLabel = swarmName || workerNames[0] || 'worker';
      if (isSwitchAction) {
        modeTag = `swarm (切模型) · ${baseWorkerLabel}`;
      } else if (workerNames.length > 1) {
        modeTag = `swarm · ${baseWorkerLabel} (×${workerNames.length})`;
      } else {
        modeTag = `swarm · ${baseWorkerLabel}`;
      }
      instruction = unwrapArg(rawArgs.brief) || (isSwitchAction ? `切换 Swarm 节点 ${baseWorkerLabel} 模型为 ${providerLabel}` : '');
      isAsync = true;

      if (hasError) {
        status = 'blocked';
        statusLabel = isSwitchAction ? '切模型失败' : 'Swarm 派发失败';
      } else if (outcome.settled) {
        cbArrayIdx = outcome.cbArrayIdx;
        completedMs = Number.isFinite(outcome.tsMs) ? outcome.tsMs : completedMs;
        completedStepIndex = Number.isSafeInteger(outcome.stepIndex) ? outcome.stepIndex : null;
        completedTimestamp = outcome.timestamp || '';
        durationSec = outcome.durationSec !== null ? outcome.durationSec : durationSec;
        resultText = outcome.resultText || resultText;
        status = outcome.status;
        statusLabel = outcome.statusLabel;
      } else {
        status = 'running';
        statusLabel = isSwitchAction ? 'Swarm 切换执行中' : 'Swarm 执行中';
        durationSec = null;
        completedTimestamp = '';
        completedMs = null;
        completedStepIndex = null;
        resultText = '(Swarm 协作节点正在后台执行，等待留言板回传…)';
      }
    } else if (name === 'run_workflow') {
      providerLabel = 'Workflow 编排';
      modeTag = 'run_workflow';
      instruction = unwrapArg(rawArgs.Description) || unwrapArg(rawArgs.ScriptPath);
      isAsync = true;
      if (!hasError) {
        if (!genericStep || (isBgRunningStep && !taskCompletion)) {
          const bgRestart = findEarliestBgRestart(plannerArrayIdx, ctx.serverRestarts);
          if (bgRestart) {
            status = 'blocked';
            statusLabel = '服务重启中断';
            durationSec = Number.isFinite(bgRestart.tsMs) && Number.isFinite(dispatchMs) && bgRestart.tsMs >= dispatchMs
              ? Math.round(((bgRestart.tsMs - dispatchMs) / 1000) * 10) / 10
              : null;
            completedTimestamp = formatClock(bgRestart.timestamp);
            completedStepIndex = Number.isSafeInteger(bgRestart.stepIndex) ? bgRestart.stepIndex : null;
            completedMs = Number.isFinite(bgRestart.tsMs) ? bgRestart.tsMs : null;
            cbArrayIdx = bgRestart.arrayIdx;
            resultText = bgRestart.content || '(服务重启导致后台任务中断)';
          } else if (isMissingGenericAborted) {
            status = 'blocked';
            statusLabel = '执行未返回';
            durationSec = null;
            completedTimestamp = '';
            completedMs = null;
            completedStepIndex = null;
            resultText = '(会话已停止，未捕获到工作流返回结果)';
          } else {
            status = 'running';
            statusLabel = !genericStep ? '工作流启动中' : '工作流执行中';
            durationSec = null;
            completedTimestamp = '';
            completedMs = null;
            completedStepIndex = null;
            resultText = timing.body || '(正在后台执行工作流，等待回传…)';
          }
        } else if (isBgRunningStep && taskCompletion) {
          cbArrayIdx = taskCompletion.arrayIdx;
          completedMs = Number.isFinite(taskCompletion.tsMs) ? taskCompletion.tsMs : timing.completedMs;
          completedStepIndex = Number.isSafeInteger(taskCompletion.stepIndex)
            ? taskCompletion.stepIndex
            : null;
          completedTimestamp = formatClock(taskCompletion.timestamp);
          durationSec = taskCompletion.durationSec !== null
            ? taskCompletion.durationSec
            : (Number.isFinite(completedMs) && Number.isFinite(dispatchMs) && completedMs >= dispatchMs
              ? Math.round(((completedMs - dispatchMs) / 1000) * 10) / 10
              : durationSec);
          if (taskCompletion.canceled) {
            status = 'blocked';
            statusLabel = '已取消';
            resultText = taskCompletion.output || timing.body || '(后台工作流已取消)';
          } else if (taskCompletion.exitCode !== null && taskCompletion.exitCode !== undefined && taskCompletion.exitCode !== 0) {
            status = 'blocked';
            statusLabel = '执行异常';
            resultText = taskCompletion.output || timing.body || resultText;
          } else if (taskCompletion.output || timing.body) {
            resultText = taskCompletion.output || timing.body;
          }
        }
      }
    } else {
      const isDirectCreate = isCreateConvInvocation(cmd);
      providerLabel = isDirectCreate ? '拉起新对话窗口' : '跨窗热切接力';
      modeTag = cmd.match(/(handoff\.py|conv_handoff\.py|spawn_conv\.py)/)?.[1] || (isDirectCreate ? 'CreateConversation' : 'handoff');
      instruction = extractFlag(cmd, 'title') || toolSummary || (isDirectCreate ? '通过 ConversationService 创建新对话窗口' : '生成交接单并拉起下游对话窗口');

      if (isBgRunningStep && !taskCompletion) {
        const bgRestart = findEarliestBgRestart(plannerArrayIdx, ctx.serverRestarts);
        isAsync = true;
        if (bgRestart) {
          status = 'blocked';
          statusLabel = '服务重启中断';
          durationSec = Number.isFinite(bgRestart.tsMs) && Number.isFinite(dispatchMs) && bgRestart.tsMs >= dispatchMs
            ? Math.round(((bgRestart.tsMs - dispatchMs) / 1000) * 10) / 10
            : null;
          completedTimestamp = formatClock(bgRestart.timestamp);
          completedStepIndex = Number.isSafeInteger(bgRestart.stepIndex) ? bgRestart.stepIndex : null;
          completedMs = Number.isFinite(bgRestart.tsMs) ? bgRestart.tsMs : null;
          cbArrayIdx = bgRestart.arrayIdx;
          resultText = bgRestart.content || '(服务重启导致后台任务中断)';
        } else if (isMissingGenericAborted) {
          status = 'blocked';
          statusLabel = '执行未返回';
          durationSec = null;
          completedTimestamp = '';
          completedMs = null;
          completedStepIndex = null;
          resultText = '(会话已停止，未捕获到拉起新窗返回结果)';
        } else {
          status = 'running';
          statusLabel = isMissingGenericInFlight ? '拉起执行中' : '后台执行中';
          durationSec = null;
          completedTimestamp = '';
          completedMs = null;
          completedStepIndex = null;
          resultText = timing.body || (isMissingGenericInFlight ? '(正在拉起新窗…)' : '(正在后台拉起新窗…)');
        }
      } else {
        const effectiveBody = (isBgRunningStep && taskCompletion)
          ? (taskCompletion.output || timing.body)
          : timing.body;
        if (isBgRunningStep && taskCompletion) {
          isAsync = true;
          cbArrayIdx = taskCompletion.arrayIdx;
          completedMs = Number.isFinite(taskCompletion.tsMs) ? taskCompletion.tsMs : timing.completedMs;
          completedStepIndex = Number.isSafeInteger(taskCompletion.stepIndex)
            ? taskCompletion.stepIndex
            : null;
          completedTimestamp = formatClock(taskCompletion.timestamp);
          durationSec = taskCompletion.durationSec !== null
            ? taskCompletion.durationSec
            : (Number.isFinite(completedMs) && Number.isFinite(dispatchMs) && completedMs >= dispatchMs
              ? Math.round(((completedMs - dispatchMs) / 1000) * 10) / 10
              : durationSec);
          if (taskCompletion.canceled) {
            status = 'blocked';
            statusLabel = '已取消';
            resultText = effectiveBody || '(后台任务已取消)';
          } else if (taskCompletion.exitCode !== null && taskCompletion.exitCode !== undefined && taskCompletion.exitCode !== 0) {
            status = 'blocked';
            statusLabel = '执行异常';
          }
        }
        if (!(isBgRunningStep && taskCompletion?.canceled)) {
          const extracted = extractTargetConvFromText(effectiveBody, extractFlag(cmd, 'title'));
          targetConvId = extracted.targetConvId;
          targetTitle = extracted.targetTitle;
          if (status !== 'blocked' && (targetConvId || extracted.hJson?.ok)) {
            status = 'ok';
            statusLabel = '已拉起新窗';
            resultText = targetConvId
              ? `已生成交接单并拉起下游新窗 (${targetConvId})\n\n${effectiveBody}`
              : `已生成交接单并拉起下游新窗\n\n${effectiveBody}`;
          } else if (effectiveBody) {
            resultText = effectiveBody;
          }
        }
      }
    }

    return {
      kind: 'branch',
      branch: {
        lane: 'subagent',
        laneLabel: modeTag.includes('swarm') ? 'Swarm 内置池' : '内置并发与接力',
        providerLabel,
        modeTag,
        status,
        statusLabel,
        durationSec,
        startTimestamp: startClock,
        completedTimestamp,
        dispatchStepIndex,
        completedStepIndex: status === 'running' ? null : completedStepIndex,
        startMs: resolvedStartMs,
        completedMs: status === 'running' ? null : (Number.isFinite(completedMs) ? completedMs : null),
        isAsync,
        _dispatchArrayIdx: plannerArrayIdx,
        _cbArrayIdx: cbArrayIdx,
        ...(modeTag.includes('swarm') ? { _swarmInternalPool: true, _preserveProviderLabel: true } : {}),
        instruction: instruction || '(未附说明)',
        result: resultText,
        artifactPath: extractFlag(cmd, 'handoff-file') || '',
        ...(subConvId ? { subConvId } : {}),
        ...(targetConvId ? { targetConvId, targetTitle } : {})
      },
      timing: {
        ...timing,
        createdMs: Number.isFinite(dispatchMs) ? dispatchMs : timing.createdMs,
        completedMs
      },
      createdAt: stepCreatedAt
    };
  }
  return null;
}

function classifyToolCall(tc, genericStep, stepCreatedAt, ctx = {}) {
  const name = tc?.name || 'unknown';
  const rawArgs = tc?.args || {};
  const cmd = unwrapArg(rawArgs.CommandLine);
  const toolSummary = unwrapArg(rawArgs.toolSummary);
  const timing = parseGenericTiming(genericStep?.content || '');
  const hasError = Boolean(genericStep?.error) || genericStep?.status === 'ERROR';
  const convId = ctx.convId || '';
  const plannerArrayIdx = Number.isInteger(ctx.plannerArrayIdx) ? ctx.plannerArrayIdx : -1;
  const startClock = formatClock(stepCreatedAt);
  const dispatchMs = Date.parse(stepCreatedAt || '') || timing.createdMs;
  const dispatchStepIndex = Number.isSafeInteger(ctx.plannerStepIndex)
    ? ctx.plannerStepIndex
    : (Number.isInteger(ctx.plannerArrayIdx) && ctx.plannerArrayIdx >= 0 ? ctx.plannerArrayIdx : null);
  const genericStepIndex = Number.isSafeInteger(genericStep?.step_index) ? genericStep.step_index : null;
  const syncCompletedStepIndex = genericStepIndex !== null ? genericStepIndex : dispatchStepIndex;
  const resolvedStartMs = Number.isFinite(dispatchMs)
    ? dispatchMs
    : (Number.isFinite(timing.createdMs) ? timing.createdMs : null);

  const taskMatch = timing.body.match(/Tool is running as a background task with task id:\s*([^\s]+)/i);
  const isTailMissingGeneric = !genericStep && !hasError && !ctx.hasLaterStepAfterToolCalls;
  const isMissingGenericInFlight = isTailMissingGeneric && ctx.isHostRunning !== false;
  const isMissingGenericAborted = isTailMissingGeneric && ctx.isHostRunning === false;
  const isBgRunningStep = genericStep?.status === 'RUNNING' || Boolean(taskMatch) || isTailMissingGeneric;
  const bgTaskId = taskMatch?.[1] || (isBgRunningStep && convId && Number.isInteger(genericStep?.step_index) ? `${convId}/task-${genericStep.step_index}` : '');
  const taskCompletion = bgTaskId ? (ctx.taskCompletions?.get(bgTaskId) || null) : null;

  const tcCtx = {
    name, rawArgs, cmd, toolSummary, timing, hasError, convId, plannerArrayIdx,
    startClock, dispatchMs, dispatchStepIndex, genericStepIndex, syncCompletedStepIndex,
    resolvedStartMs, isTailMissingGeneric, isMissingGenericInFlight, isMissingGenericAborted,
    isBgRunningStep, bgTaskId, taskCompletion, genericStep, stepCreatedAt, ctx,
    finalizeCommandBranch: null
  };
  tcCtx.finalizeCommandBranch = createCommandBranchFinalizer(tcCtx);

  const classifiers = [
    classifyRelayCoderCommand,
    classifyAutoPeerReviewCommand,
    classifyPaperQaCommand,
    classifyTriReviewMcpTool,
    classifyLegalDbMcpTool,
    classifyGeminiOffloadCommand,
    classifyDirectApiOrDomainCommand,
    classifyWrappedExternalApiCommand,
    classifyLocalLlmCommand,
    classifyBuiltInConcurrencyTool
  ];
  for (const fn of classifiers) {
    const res = fn(tcCtx);
    if (res) return res;
  }

  // Otherwise local noise tool
  const argPath = unwrapArg(rawArgs.Path);
  const startLine = unwrapArg(rawArgs.StartLine);
  const endLine = unwrapArg(rawArgs.EndLine);
  const serverName = unwrapArg(rawArgs.ServerName);
  const mcpToolName = unwrapArg(rawArgs.ToolName);
  const desc = unwrapArg(rawArgs.Description);
  const detail =
    name === 'read_file'
      ? `读取 ${path.basename(argPath)}${startLine ? ` (L${startLine}-${endLine || ''})` : ''}`
      : name === 'edit_file' || name === 'write_file'
      ? `${name === 'write_file' ? '写入' : '修改'} ${path.basename(argPath)}`
      : name === 'call_mcp_tool'
      ? `MCP: ${serverName}/${mcpToolName}`
      : toolSummary || desc || name;

  return {
    kind: 'noise',
    noiseItem: {
      tool: name,
      detail,
      durationMs: timing.durationSec !== null ? Math.round(timing.durationSec * 1000) : null
    }
  };
}

function collectSubagentNestedJobs(subUuid, { brainDir, isHostRunning } = {}) {
  if (!isValidConvId(subUuid)) return null;
  const subTp = path.join(brainDir, subUuid, '.system_generated', 'logs', 'transcript.jsonl');
  try {
    const st = fs.statSync(subTp);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_SUBAGENT_NESTED_BYTES) {
      return null;
    }
  } catch {
    return null;
  }

  const subSteps = normalizeRewoundSteps(safeReadJsonl(subTp));
  if (subSteps.length === 0) return null;

  const noopFullStep = () => null;
  const { taskCompletions, serverRestarts } = parseSystemMessages(subSteps, noopFullStep);
  const triJobUpdates = collectTriReviewUpdates(subSteps, noopFullStep);

  const jobs = [];
  let idx = 0;
  while (idx < subSteps.length) {
    const step = subSteps[idx];
    if (step.type !== 'PLANNER_RESPONSE') {
      idx++;
      continue;
    }
    const toolCalls = Array.isArray(step.tool_calls) ? step.tool_calls : [];
    const generics = [];
    let lookAhead = idx + 1;
    while (lookAhead < subSteps.length && generics.length < toolCalls.length) {
      if (subSteps[lookAhead].type === 'GENERIC') {
        generics.push(subSteps[lookAhead]);
        lookAhead++;
      } else {
        break;
      }
    }
    let hasLaterSubStep = false;
    for (let k = lookAhead; k < subSteps.length; k++) {
      const kt = subSteps[k]?.type;
      if (kt === 'PLANNER_RESPONSE' || kt === 'USER_INPUT') {
        hasLaterSubStep = true;
        break;
      }
    }

    for (let t = 0; t < toolCalls.length; t++) {
      const tc = toolCalls[t];
      const tcName = tc?.name || '';
      let isExternalTarget = false;
      if (tcName === 'run_command') {
        const cmd = unwrapArg(tc?.args?.CommandLine);
        const gRaw = String(generics[t]?.content || '');
        const taskMatch = gRaw.match(/Tool is running as a background task with task id:\s*([^\s]+)/i);
        const isBgStep = generics[t]?.status === 'RUNNING' || Boolean(taskMatch) || (!generics[t] && !hasLaterSubStep && isHostRunning !== false);
        const bgId = taskMatch?.[1] || (isBgStep && Number.isInteger(generics[t]?.step_index) ? `${subUuid}/task-${generics[t].step_index}` : '');
        const resolvedOutput = (bgId ? taskCompletions.get(bgId)?.output : '') || gRaw;
        isExternalTarget =
          isActualScriptInvocation(cmd, [
            'relay_coder.py',
            'astra_peer_review.py',
            'gemini_offload.py',
            'gate3_blind_review.py',
            ...DIRECT_API_SCRIPT_NAMES,
            ...LEGAL_MCP_LAUNCHER_CLIENTS.map((c) => c.script),
            ...DOMAIN_EXTERNAL_API_SCRIPTS
          ]) ||
          (isActualScriptInvocation(cmd, 'gate2_render_pages.py') && /--vision-review\b/i.test(cmd)) ||
          (isActualScriptInvocation(cmd, 'run_paper_qa.py') &&
            (!/--mode(?:=|\s+)format-only\b/i.test(cmd) || /--vision-review\b/i.test(cmd))) ||
          (tc?.args?.IsDaemon !== true &&
            tc?.args?.IsDaemon !== 'true' &&
            (Boolean(detectWrappedExternalApiInvocation(cmd, { cwd: unwrapArg(tc?.args?.Cwd) })) ||
              Boolean(detectLocalModelInvocation(cmd, {
                toolSummary: unwrapArg(tc?.args?.toolSummary),
                outputText: resolvedOutput,
                cwd: unwrapArg(tc?.args?.Cwd)
              }))));
      } else if (
        (tcName === 'call_mcp_tool' &&
          (unwrapArg(tc?.args?.ServerName).includes('tri-review') ||
           /yuandian|deli-legal/i.test(unwrapArg(tc?.args?.ServerName)))) ||
        /^mcp_(?:yuandian|deli)[-_]legal_/i.test(tcName)
      ) {
        isExternalTarget = true;
      }
      if (!isExternalTarget) continue;

      const classified = classifyToolCall(tc, generics[t], step.created_at, {
        convId: subUuid,
        plannerArrayIdx: idx,
        toolIndex: t,
        taskCompletions,
        serverRestarts,
        triJobUpdates,
        hasLaterStepAfterToolCalls: hasLaterSubStep,
        isHostRunning
      });
      if (classified.kind !== 'branch') continue;

      const nb = classified.branch;
      const startMs = Number.isFinite(classified.timing.createdMs)
        ? classified.timing.createdMs
        : Date.parse(step.created_at || '');
      const endMs = classified.timing.completedMs;
      jobs.push({ branch: nb, skipLedger: classified.skipLedger, startMs, endMs });
    }

    idx = lookAhead;
  }

  return { jobs };
}

function finalizeSubagentNestedJobs(jobs, { ledgers, usedLedgerIds, assignedDirectMap = null, assignedPaperQaMap = null }) {
  const items = [];
  const lanes = new Set();
  let costCny = 0;
  let costUsd = 0;

  for (const job of jobs) {
    const nb = job.branch;
    const preAssigned = getBranchDirectApiFamilies(nb).length > 0 && assignedDirectMap
      ? (assignedDirectMap.get(job) || [])
      : null;
    const preAssignedPaperQa = nb._isPaperQa && assignedPaperQaMap
      ? (assignedPaperQaMap.get(job) || [])
      : null;
    const acct = applyBranchLedgerAccounting(
      nb,
      job.skipLedger,
      job.startMs,
      job.endMs,
      ledgers,
      usedLedgerIds,
      preAssigned,
      preAssignedPaperQa
    );
    const itemCostCny = acct.costCny;
    const itemCostUsd = acct.costUsd;
    costCny += itemCostCny;
    costUsd += itemCostUsd;
    const costText = nb.costText || '未匹配账本';
    const tokensText = nb.tokensText || (nb.durationSec !== null ? `${nb.durationSec}s` : '');

    lanes.add(nb.lane);
    items.push({
      lane: nb.lane,
      laneLabel: nb.laneLabel,
      providerLabel: nb.providerLabel,
      modeTag: nb.modeTag,
      status: nb.status,
      statusLabel: nb.statusLabel,
      durationSec: nb.durationSec,
      costText,
      tokensText,
      costCny: Math.round(itemCostCny * 100) / 100,
      costUsd: Math.round(itemCostUsd * 1000) / 1000
    });
  }

  return {
    items,
    costCny,
    costUsd,
    lanes: [...lanes]
  };
}

export {
  applyBranchLedgerAccounting,
  assignDirectApiLedgers,
  assignPaperQaLedgers,
  classifyToolCall,
  collectSubagentNestedJobs,
  finalizeSubagentNestedJobs,
  getBranchDirectApiFamilies,
  matchTriJobCandidates
};
