/* agy-timeline V5.7 动画黑匣子 · 时光机回放 · 无头体检室客户端（经典 IIFE，先于 app.js 加载） */
(function () {
  'use strict';

  var TAPE_SCHEMA = 'agy-timeline-tape/v1';
  var RING_MAX_MS = 45000;
  var RING_MAX_FRAMES = 60;
  var USER_GRACE_MS = 400;
  var SCROLL_WINDOW_MS = 250;
  var SCROLL_REVERSAL_MIN_PX = 15;
  var LAYOUT_JUMP_MIN_PX = 18;
  var CHOREO_ABORT_MIN_REMAIN_MS = 80;
  var MAX_FLAGS_KEEP = 200;
  var MAX_NUMERIC_ANOMALIES = 200;
  var MAX_LEDGER_TRANSITIONS = 300;
  var MAX_DEPTH = 20;
  var MAX_ARRAY_LEN = 400;
  var MAX_OBJECT_KEYS = 300;

  var UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  var SAFE_TOKEN_RE = /^[A-Za-z0-9_.:+#@=-]*$/;
  var SAFE_KEY_RE = /^[A-Za-z0-9_$.:#@-]{1,64}$/;
  var PATH_HINT_RE =
    /[A-Za-z]:[\\/]|\\\\[^\\\s]|file:\/\/|(?:^|\s)~[\\/]|(?:^|[\s"'=(])\/(?:Users|home|mnt|var|tmp|etc|opt|root|data|srv|Volumes|private)\//i;
  var PLACEHOLDER_RE =
    /^(?:\[(?:text|path):\d+\]|\[(?:circular|depth|dropped)\]|(?:主控节点|子代理|用户输入|工具调用)#\d+ \(\d+字\))$/;

  var SAFE_STRING_KEYS = {
    id: 1, convId: 1, subConvId: 1, parentId: 1, parentConvId: 1, conversationId: 1,
    nodeId: 1, branchId: 1, groupId: 1, turnKey: 1, kind: 1, role: 1, model: 1,
    brandKey: 1, lane: 1, lanes: 1, modeTag: 1, status: 1, phase: 1, type: 1,
    family: 1, provider: 1, relation: 1, mode: 1, timestamp: 1, createdAt: 1,
    updatedAt: 1, startedAt: 1, completedAt: 1, endedAt: 1, ts: 1, code: 1,
    sentinel: 1, severity: 1, ledger: 1, theme: 1, drawerMode: 1, colorScheme: 1,
    version: 1, frameKind: 1, boundary: 1, trigger: 1, source: 1, speed: 1
  };
  var PATH_KEYS = {
    artifactPath: 1, cwd: 1, workspace: 1, workdir: 1, workDir: 1, filePath: 1,
    path: 1, dir: 1, directory: 1, handoffFile: 1, transcriptPath: 1,
    savedPath: 1, relativePath: 1, url: 1, uri: 1, href: 1, file: 1
  };
  var LABELED_KEYS = {
    title: 1, label: 1, roleName: 1, briefSummary: 1, aiBrief: 1, interactionText: 1
  };
  var BENIGN_CHOREO_REASONS = {
    'switch-conv': 1,
    'switch-mode': 1,
    'reset': 1,
    'replay-reset': 1,
    'expired': 1,
    'prune-expired': 1,
    'thinking-ended': 1,
    'thinking-suppressed': 1,
    'coalesce-complete': 1,
    'handoff-complete': 1
  };

  function isPlainObject(v) {
    return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  }

  function countChars(str) {
    var s = String(str);
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < s.length) i++;
      n++;
    }
    return n;
  }

  function simpleHash(str) {
    var s = String(str);
    var h1 = 0x811c9dc5;
    var h2 = 0x9e3779b1;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return ('00000000' + (h1 >>> 0).toString(16)).slice(-8) +
      ('00000000' + (h2 >>> 0).toString(16)).slice(-8).slice(0, 4);
  }

  function roleLabelFor(parent) {
    if (!isPlainObject(parent)) return '主控节点';
    var s = (String(parent.kind || '') + ' ' + String(parent.role || '') + ' ' + String(parent.type || '')).toLowerCase();
    if (/user/.test(s)) return '用户输入';
    if (/sub|branch|swarm|agent|worker|child/.test(s)) return '子代理';
    if (/tool|cmd|command|external|api|ledger/.test(s)) return '工具调用';
    return '主控节点';
  }

  function createSanitizer() {
    var idMap = Object.create(null);
    var idCount = 0;
    var counter = 0;
    function hashId(raw) {
      var k = String(raw).toLowerCase();
      if (!idMap[k]) {
        idCount++;
        idMap[k] = 'c-' + simpleHash(TAPE_SCHEMA + ':' + k);
      }
      return idMap[k];
    }
    function sanitizeString(str, key, parent) {
      if (PLACEHOLDER_RE.test(str)) return str;
      var len = countChars(str);
      if (PATH_KEYS[key] || PATH_HINT_RE.test(str)) {
        return '[path:' + len + ']';
      }
      if (SAFE_STRING_KEYS[key]) {
        var hashed = str.replace(UUID_RE, function (m) { return hashId(m); });
        if (hashed.length <= 96 && SAFE_TOKEN_RE.test(hashed)) return hashed;
      }
      if (LABELED_KEYS[key]) {
        var ord = (isPlainObject(parent) && typeof parent.stepIndex === 'number' && parent.stepIndex >= 0)
          ? parent.stepIndex
          : (++counter);
        return roleLabelFor(parent) + '#' + ord + ' (' + len + '字)';
      }
      return '[text:' + len + ']';
    }
    function walk(val, key, parent, depth, seen) {
      if (val === null) return null;
      var t = typeof val;
      if (t === 'undefined') return undefined;
      if (t === 'number' || t === 'boolean') return val;
      if (t === 'string') return sanitizeString(val, key, parent);
      if (t !== 'object') return undefined;
      if (val instanceof Date) {
        return Number.isFinite(val.getTime()) ? val.toISOString() : null;
      }
      for (var sIdx = 0; sIdx < seen.length; sIdx++) {
        if (seen[sIdx] === val) return '[circular]';
      }
      if (depth >= MAX_DEPTH) return '[depth]';
      seen.push(val);
      try {
        if (Array.isArray(val)) {
          var limit = Math.min(val.length, MAX_ARRAY_LEN);
          var arr = [];
          for (var i = 0; i < limit; i++) {
            var item = walk(val[i], key, parent, depth + 1, seen);
            arr.push(item === undefined ? null : item);
          }
          return arr;
        }
        var keys = Object.keys(val);
        var kLimit = Math.min(keys.length, MAX_OBJECT_KEYS);
        var out = {};
        for (var j = 0; j < kLimit; j++) {
          var k = keys[j];
          var v = walk(val[k], k, val, depth + 1, seen);
          if (v === undefined) continue;
          var safeK = SAFE_KEY_RE.test(k) && !PATH_HINT_RE.test(k) ? k : ('k#' + j);
          if (UUID_RE.test(k)) {
            UUID_RE.lastIndex = 0;
            safeK = k.replace(UUID_RE, function (m) { return hashId(m); });
          }
          UUID_RE.lastIndex = 0;
          out[safeK] = v;
        }
        return out;
      } finally {
        seen.pop();
      }
    }
    return function sanitize(value) {
      return walk(value, '', null, 0, []);
    };
  }

  function detectNumericAnomalies(obj, pathPrefix, maxItems) {
    var out = [];
    var limit = typeof maxItems === 'number' && maxItems > 0 ? maxItems : 100;
    var seenSet = typeof WeakSet === 'function' ? new WeakSet() : null;
    var seenArr = seenSet ? null : [];
    function walk(v, p, depth) {
      if (out.length >= limit) return;
      if (typeof v === 'number') {
        if (Number.isNaN(v)) out.push({ path: p, value: 'NaN', kind: 'nan' });
        else if (!Number.isFinite(v)) out.push({ path: p, value: v > 0 ? 'Infinity' : '-Infinity', kind: 'infinity' });
        else if (Math.abs(v) > 1e9 && !/Ms$|At$|epoch|time|ts/i.test(p)) {
          out.push({ path: p, value: String(v), kind: 'out-of-range' });
        }
        return;
      }
      if (!v || typeof v !== 'object' || depth > 24) return;
      if (seenSet) {
        if (seenSet.has(v)) return;
        seenSet.add(v);
      } else {
        for (var s = 0; s < seenArr.length; s++) if (seenArr[s] === v) return;
        seenArr.push(v);
      }
      if (Array.isArray(v)) {
        for (var i = 0; i < v.length && out.length < limit; i++) {
          walk(v[i], p + '[' + i + ']', depth + 1);
        }
      } else {
        var keys = Object.keys(v);
        for (var j = 0; j < keys.length && out.length < limit; j++) {
          var k = keys[j];
          walk(v[k], p + '.' + k, depth + 1);
        }
      }
    }
    walk(obj, pathPrefix || '$', 0);
    return out;
  }

  function readQueryParams() {
    try {
      var search = typeof window !== 'undefined' && window.location ? window.location.search : '';
      var sp = new URLSearchParams(search || '');
      return {
        replay: sp.get('replay') === '1',
        audit: sp.get('audit') === '1',
        drawer: sp.get('drawer') === '1',
        tape: sp.get('tape') || '',
        source: sp.get('source') || 'fixture'
      };
    } catch {
      return { replay: false, audit: false, drawer: false, tape: '', source: 'fixture' };
    }
  }

  var qp = readQueryParams();
  var runtime = {
    replayMode: qp.replay,
    auditMode: qp.audit,
    host: null,
    isCapturing: false,
    virtualNowMs: 1700000000000,
    lastUserInteractionMs: -1,
    lastUserInteractionKind: '',
    lastConvId: '',
    frames: [],
    frameSeq: 0,
    flags: [],
    numericAnomalies: [],
    ledgerTransitions: [],
    scrollHistory: [],
    prevBranchGeom: Object.create(null),
    gutterHistory: [],
    bundleHistory: Object.create(null),
    pendingRaf: 0,
    captureHintText: '',
    replay: {
      epoch: 0,
      tape: null,
      tapeName: '',
      tapeSource: 'fixture',
      frameIndex: -1,
      playing: false,
      speed: 1,
      timer: 0,
      flagsOpen: false,
      tapesCache: [],
      baseVirtualNowMs: 1700000000000,
      clockAnchorRealMs: 0,
      clockAnchorVirtualMs: 1700000000000,
      clockMaxVirtualMs: 1700000000000
    }
  };

  function commitVirtualClockNow() {
    if (!runtime.replayMode || !runtime.replay.playing) return runtime.virtualNowMs;
    var anchorReal = runtime.replay.clockAnchorRealMs;
    var anchorVirt = runtime.replay.clockAnchorVirtualMs;
    var maxVirt = runtime.replay.clockMaxVirtualMs;
    if (anchorReal > 0) {
      var elapsedReal = Math.max(0, Date.now() - anchorReal);
      var sp = Number.isFinite(runtime.replay.speed) && runtime.replay.speed > 0 ? runtime.replay.speed : 1;
      var computed = anchorVirt + elapsedReal * sp;
      if (Number.isFinite(maxVirt) && computed > maxVirt) computed = maxVirt;
      if (computed > runtime.virtualNowMs) runtime.virtualNowMs = computed;
    }
    return runtime.virtualNowMs;
  }

  function nowMs() {
    if (runtime.replayMode) return commitVirtualClockNow();
    return Date.now();
  }

  function isReplayMode() {
    return runtime.replayMode;
  }

  function isReplayPaused() {
    return runtime.replayMode && !runtime.replay.playing;
  }

  function getVirtualNowMs() {
    return commitVirtualClockNow();
  }

  function pushNumericAnomaly(item) {
    if (runtime.numericAnomalies.length >= MAX_NUMERIC_ANOMALIES) {
      runtime.numericAnomalies.shift();
    }
    runtime.numericAnomalies.push(item);
  }

  function resolveFrameVirtualMs(frame, fallbackPrevMs) {
    var prev = (typeof fallbackPrevMs === 'number' && Number.isFinite(fallbackPrevMs)) ? fallbackPrevMs : runtime.virtualNowMs;
    if (frame && typeof frame.tMs === 'number' && Number.isFinite(frame.tMs)) {
      return frame.tMs >= 1e11 ? frame.tMs : (runtime.replay.baseVirtualNowMs + Math.max(0, frame.tMs));
    }
    var rawDt = (frame && typeof frame.dtMs === 'number' && Number.isFinite(frame.dtMs)) ? Math.max(0, frame.dtMs) : 250;
    return prev + rawDt;
  }

  function computeNextFrameVirtualMs(idx) {
    var tape = runtime.replay.tape;
    if (!tape || !Array.isArray(tape.frames)) return runtime.virtualNowMs;
    var nextIdx = idx + 1;
    if (nextIdx < 0 || nextIdx >= tape.frames.length) return runtime.virtualNowMs;
    var nextF = tape.frames[nextIdx];
    if (nextF && typeof nextF.tMs === 'number' && Number.isFinite(nextF.tMs)) {
      return resolveFrameVirtualMs(nextF, runtime.virtualNowMs);
    }
    var rawDt = (nextF && typeof nextF.dtMs === 'number' && Number.isFinite(nextF.dtMs)) ? Math.max(40, nextF.dtMs) : 300;
    return runtime.virtualNowMs + rawDt;
  }

  function scaleDelay(ms) {
    var num = typeof ms === 'number' && Number.isFinite(ms) ? Math.max(0, ms) : 0;
    if (!runtime.replayMode) return num;
    var sp = runtime.replay.speed;
    if (!Number.isFinite(sp) || sp <= 0) return num;
    return Math.max(0, Math.round(num / sp));
  }

  function resetSentinelState() {
    runtime.flags = [];
    runtime.numericAnomalies = [];
    runtime.ledgerTransitions = [];
    runtime.scrollHistory = [];
    runtime.prevBranchGeom = Object.create(null);
    runtime.gutterHistory = [];
    runtime.bundleHistory = Object.create(null);
    runtime.lastConvId = '';
  }

  function trimRingBuffer(curNow) {
    while (runtime.frames.length > RING_MAX_FRAMES) {
      runtime.frames.shift();
    }
    while (runtime.frames.length > 0 && curNow - runtime.frames[0].tMs > RING_MAX_MS) {
      runtime.frames.shift();
    }
  }

  function recordFlag(sentinel, summary, detail, curNow) {
    var t = typeof curNow === 'number' && Number.isFinite(curNow) ? curNow : nowMs();
    var flag = {
      id: 'f-' + (runtime.flags.length + 1),
      sentinel: sentinel,
      frameIndex: runtime.replayMode ? runtime.replay.frameIndex : runtime.frameSeq,
      tMs: t,
      summary: String(summary || sentinel),
      detail: detail ? createSanitizer()(detail) : {}
    };
    if (runtime.flags.length >= MAX_FLAGS_KEEP) runtime.flags.shift();
    runtime.flags.push(flag);
    if (runtime.replayMode) renderReplayFlags();
    return flag;
  }

  function hadRecentUserInteraction(curNow, kinds) {
    if (runtime.lastUserInteractionMs < 0) return false;
    var dt = curNow - runtime.lastUserInteractionMs;
    if (dt < 0 || dt > USER_GRACE_MS) return false;
    if (!kinds || !kinds.length) return true;
    for (var i = 0; i < kinds.length; i++) {
      if (runtime.lastUserInteractionKind === kinds[i]) return true;
    }
    return false;
  }

  function markUserInteraction(kind, atMs) {
    var t = typeof atMs === 'number' && Number.isFinite(atMs) ? atMs : nowMs();
    runtime.lastUserInteractionMs = t;
    runtime.lastUserInteractionKind = String(kind || 'interact');
  }

  function getChoreoRemainingMs(entry, curNow) {
    if (!entry || typeof entry !== 'object') return 0;
    var startAt = typeof entry.startedAt === 'number' ? entry.startedAt : NaN;
    var dur = typeof entry.durationMs === 'number' ? entry.durationMs : NaN;
    if (!Number.isFinite(startAt) || !Number.isFinite(dur)) return 0;
    var wait = 0;
    if (typeof entry.scrollLeadMs === 'number' && Number.isFinite(entry.scrollLeadMs)) wait += entry.scrollLeadMs;
    if (typeof entry.sameBatchWaitMs === 'number' && Number.isFinite(entry.sameBatchWaitMs)) wait += entry.sameBatchWaitMs;
    var effStart = startAt + wait;
    if (typeof entry.minStartAtMs === 'number' && Number.isFinite(entry.minStartAtMs) && entry.minStartAtMs > effStart) {
      effStart = entry.minStartAtMs;
    }
    return effStart + dur - curNow;
  }

  /**
   * S4：直接消费 4 本编舞账本写入/删除/清空封装传来的 (ledgerName, key, before, after, reason)
   */
  function recordChoreoTransition(ledgerName, key, before, after, reason, atMs) {
    var t = typeof atMs === 'number' && Number.isFinite(atMs) ? atMs : nowMs();
    var why = String(reason || 'unknown');
    var remMs = before ? getChoreoRemainingMs(before, t) : 0;
    var rec = {
      tMs: t,
      ledger: String(ledgerName || ''),
      key: String(key || ''),
      reason: why,
      hadBefore: Boolean(before),
      hasAfter: Boolean(after),
      remainingMs: Math.round(remMs)
    };
    if (runtime.ledgerTransitions.length >= MAX_LEDGER_TRANSITIONS) runtime.ledgerTransitions.shift();
    runtime.ledgerTransitions.push(rec);

    if (before && remMs > CHOREO_ABORT_MIN_REMAIN_MS && !BENIGN_CHOREO_REASONS[why]) {
      // 允许正常的 dispatch-run -> fast-roundtrip / merge-return / dispatch-blocked / blocked-return 状态迁移
      var isValidUpgrade = Boolean(
        after &&
        ledgerName === 'branchAnimLedger' &&
        before.type === 'dispatch-run' &&
        (after.type === 'fast-roundtrip' || after.type === 'merge-return' || after.type === 'dispatch-blocked' || after.type === 'blocked-return')
      );
      if (!isValidUpgrade) {
        recordFlag(
          'S4',
          'choreo-aborted-or-reentered: ' + ledgerName + ' [' + why + ']',
          { ledger: ledgerName, key: key, reason: why, remainingMs: Math.round(remMs), hasAfter: Boolean(after) },
          t
        );
      }
    }
  }

  /**
   * S2：记录 scrollTop 轨迹，无用户交互且 250ms 内双向反转且两段均 >= 15px 即报警
   */
  function recordScrollEvent(scrollTop, atMs) {
    var t = typeof atMs === 'number' && Number.isFinite(atMs) ? atMs : nowMs();
    if (typeof scrollTop !== 'number' || !Number.isFinite(scrollTop)) {
      pushNumericAnomaly({ path: '$.scrollTop', value: String(scrollTop), kind: 'nan', tMs: t });
      recordFlag('S3', 'scrollTop non-finite', { scrollTop: String(scrollTop) }, t);
      return;
    }
    var hist = runtime.scrollHistory;
    hist.push({ tMs: t, top: scrollTop });
    while (hist.length > 0 && t - hist[0].tMs > SCROLL_WINDOW_MS) {
      hist.shift();
    }
    if (hist.length < 3) return;
    if (hadRecentUserInteraction(t, ['wheel', 'touch', 'pointer', 'key', 'jump', 'scroll'])) return;
    var d1 = 0;
    var d2 = 0;
    var dir1 = 0;
    for (var i = 1; i < hist.length; i++) {
      var delta = hist[i].top - hist[i - 1].top;
      if (delta === 0) continue;
      var s = delta > 0 ? 1 : -1;
      if (dir1 === 0) {
        dir1 = s;
        d1 += Math.abs(delta);
      } else if (s === dir1 && d2 === 0) {
        d1 += Math.abs(delta);
      } else if (s !== dir1) {
        d2 += Math.abs(delta);
      }
    }
    if (d1 >= SCROLL_REVERSAL_MIN_PX && d2 >= SCROLL_REVERSAL_MIN_PX) {
      recordFlag(
        'S2',
        'scroll-fight: ' + Math.round(d1) + 'px <-> ' + Math.round(d2) + 'px',
        { firstDeltaPx: Math.round(d1), reverseDeltaPx: Math.round(d2), windowMs: SCROLL_WINDOW_MS },
        t
      );
      runtime.scrollHistory = [{ tMs: t, top: scrollTop }];
    }
  }

  function parseCssNum(val) {
    if (val === undefined || val === null || val === '') return null;
    var n = parseFloat(String(val));
    return Number.isFinite(n) ? n : NaN;
  }

  function extractDomGeomSnapshot(canvasEl) {
    var branchRows = [];
    var bundleRows = [];
    var gutterVal = null;
    var maxLane = -1;
    if (!canvasEl || typeof canvasEl.querySelectorAll !== 'function') {
      return { branchRows: branchRows, bundleRows: bundleRows, gutterVal: gutterVal, maxLane: maxLane };
    }
    var bEls = canvasEl.querySelectorAll('.tl-branch-row, [data-row-type="branch"]');
    for (var i = 0; i < bEls.length; i++) {
      var el = bEls[i];
      var ds = el.dataset || {};
      var st = el.style || {};
      var rawLane = st.getPropertyValue ? st.getPropertyValue('--lane-index') : ds.laneIndex;
      var rawBx = st.getPropertyValue ? st.getPropertyValue('--branch-x') : '';
      var rawGutter = st.getPropertyValue ? st.getPropertyValue('--row-gutter-w') : '';
      var laneIdx = parseCssNum(rawLane !== '' ? rawLane : ds.laneIndex);
      var branchX = parseCssNum(rawBx);
      var g = parseCssNum(rawGutter);
      if (g !== null && Number.isFinite(g) && gutterVal === null) gutterVal = g;
      if (laneIdx !== null && Number.isFinite(laneIdx) && laneIdx > maxLane) maxLane = laneIdx;
      branchRows.push({
        branchId: String(ds.branchId || ''),
        parentId: String(ds.parentId || ''),
        status: String(ds.status || ''),
        laneIdx: laneIdx,
        branchX: branchX
      });
    }
    var foldEls = canvasEl.querySelectorAll('[data-row-type="bundle"], .tl-bundle-row');
    for (var j = 0; j < foldEls.length; j++) {
      var fel = foldEls[j];
      var fds = fel.dataset || {};
      var fst = fel.style || {};
      var fRawLane = fst.getPropertyValue ? fst.getPropertyValue('--lane-index') : fds.laneIndex;
      var fRawBx = fst.getPropertyValue ? fst.getPropertyValue('--branch-x') : '';
      var fRawGutter = fst.getPropertyValue ? fst.getPropertyValue('--row-gutter-w') : '';
      var fg = parseCssNum(fRawGutter);
      if (fg !== null && Number.isFinite(fg) && gutterVal === null) gutterVal = fg;
      var hidden = Boolean(fel.classList && fel.classList.contains('hidden')) || Boolean(fel.hidden);
      bundleRows.push({
        parentId: String(fds.parentId || ''),
        laneIdx: parseCssNum(fRawLane !== '' ? fRawLane : fds.laneIndex),
        branchX: parseCssNum(fRawBx),
        visible: !hidden
      });
    }
    return { branchRows: branchRows, bundleRows: bundleRows, gutterVal: gutterVal, maxLane: maxLane };
  }

  /**
   * 仅复用 renderTimeline 已有 postEntries 与 inline style/dataset，绝不新增同步强制回流
   */
  function recordRenderFrame(info) {
    var src = info || {};
    var curNow = typeof src.nowMs === 'number' && Number.isFinite(src.nowMs) ? src.nowMs : nowMs();
    var convId = String(src.convId || '');
    var sameConv = Boolean(runtime.lastConvId && convId && runtime.lastConvId === convId);
    var shiftActive = Boolean(src.shiftActive);
    var hasUserGrace = hadRecentUserInteraction(curNow, null);
    var postEntries = Array.isArray(src.postEntries) ? src.postEntries : [];

    if (!sameConv && convId) {
      runtime.prevBranchGeom = Object.create(null);
      runtime.gutterHistory = [];
      runtime.bundleHistory = Object.create(null);
      runtime.lastConvId = convId;
    }

    // S1: unexpected-layout-jump（同会话、已渲染、近 400ms 无交互、扣除 shiftRuntime）
    if (sameConv && !shiftActive && !hasUserGrace && postEntries.length > 0) {
      var worstJump = null;
      for (var i = 0; i < postEntries.length; i++) {
        var pe = postEntries[i];
        if (!pe || !pe.preInfo || typeof pe.preInfo.top !== 'number' || typeof pe.postTop !== 'number') continue;
        if (!Number.isFinite(pe.preInfo.top) || !Number.isFinite(pe.postTop)) {
          pushNumericAnomaly({ path: '$.postEntries[' + i + '].top', value: 'NaN', kind: 'nan', tMs: curNow });
          recordFlag('S3', 'row top non-finite', { key: pe.key }, curNow);
          continue;
        }
        var delta = pe.postTop - pe.preInfo.top;
        if (Math.abs(delta) >= LAYOUT_JUMP_MIN_PX) {
          if (!worstJump || Math.abs(delta) > Math.abs(worstJump.delta)) {
            worstJump = { key: pe.key, rowType: pe.rowType, delta: Math.round(delta) };
          }
        }
      }
      if (worstJump) {
        recordFlag(
          'S1',
          'unexpected-layout-jump: ' + worstJump.rowType + ' ' + worstJump.delta + 'px',
          worstJump,
          curNow
        );
      }
    }

    // 读取纯 DOM style/dataset 几何快照（不调用 getBoundingClientRect，零强制回流）
    var geom = src.geom || extractDomGeomSnapshot(src.canvasEl);
    var branchRows = geom.branchRows || [];
    var bundleRows = geom.bundleRows || [];

    // S3: 运行中分支非交互横跳 / 同父双活跃分支同轨 / NaN 或越界坐标
    var activeByParentLane = Object.create(null);
    var activeByParentX = Object.create(null);
    for (var b = 0; b < branchRows.length; b++) {
      var br = branchRows[b];
      var bid = br.branchId || ('idx-' + b);
      if (Number.isNaN(br.laneIdx) || Number.isNaN(br.branchX) ||
          (br.laneIdx !== null && !Number.isFinite(br.laneIdx)) ||
          (br.branchX !== null && !Number.isFinite(br.branchX)) ||
          (br.laneIdx !== null && (br.laneIdx < 0 || br.laneIdx > 16)) ||
          (br.branchX !== null && (br.branchX < -40 || br.branchX > 1200))) {
        pushNumericAnomaly({
          path: '$.branches[' + bid + ']',
          value: JSON.stringify({ laneIdx: String(br.laneIdx), branchX: String(br.branchX) }),
          kind: 'nan-or-range',
          tMs: curNow
        });
        recordFlag('S3', 'lane/branchX invalid: ' + bid, { branchId: bid, laneIdx: String(br.laneIdx), branchX: String(br.branchX) }, curNow);
        continue;
      }
      if (br.status === 'running') {
        var prevGeom = runtime.prevBranchGeom[bid];
        if (sameConv && !hasUserGrace && prevGeom && prevGeom.status === 'running') {
          var laneJump = br.laneIdx !== null && prevGeom.laneIdx !== null && br.laneIdx !== prevGeom.laneIdx;
          var xJump = br.branchX !== null && prevGeom.branchX !== null && Math.abs(br.branchX - prevGeom.branchX) >= 2;
          if (laneJump || xJump) {
            recordFlag(
              'S3',
              'lane-shift-while-running: ' + bid,
              { branchId: bid, fromLane: prevGeom.laneIdx, toLane: br.laneIdx, fromX: prevGeom.branchX, toX: br.branchX },
              curNow
            );
          }
        }
        if (br.parentId && br.laneIdx !== null) {
          var lk = br.parentId + ':' + br.laneIdx;
          if (activeByParentLane[lk]) {
            recordFlag(
              'S3',
              'duplicate-running-lane: lane ' + br.laneIdx,
              { parentId: br.parentId, laneIdx: br.laneIdx, branchA: activeByParentLane[lk], branchB: bid },
              curNow
            );
          } else {
            activeByParentLane[lk] = bid;
          }
        }
        if (br.parentId && br.branchX !== null) {
          var xk = br.parentId + ':' + Math.round(br.branchX);
          if (!activeByParentX[xk]) activeByParentX[xk] = [];
          activeByParentX[xk].push(bid);
        }
      }
      runtime.prevBranchGeom[bid] = { status: br.status, laneIdx: br.laneIdx, branchX: br.branchX };
    }

    // S5: 严格按末 3 个连续有效采样帧判定翻跳（A -> B -> A），不跳过重复帧
    if (geom.gutterVal !== null && Number.isFinite(geom.gutterVal)) {
      var gh = runtime.gutterHistory;
      var sig = geom.gutterVal + '|' + geom.maxLane;
      gh.push(sig);
      if (gh.length > 3) gh.shift();
      if (gh.length === 3 && !hasUserGrace && gh[0] === gh[2] && gh[0] !== gh[1]) {
        recordFlag(
          'S5',
          'gutter-or-maxlane-flicker: ' + gh[0] + ' -> ' + gh[1] + ' -> ' + gh[2],
          { seq: gh.slice() },
          curNow
        );
        runtime.gutterHistory = [sig];
      }
    }

    var seenParents = Object.create(null);
    for (var fb = 0; fb < bundleRows.length; fb++) {
      var bdl = bundleRows[fb];
      var pid = bdl.parentId || ('p-' + fb);
      seenParents[pid] = 1;
      if (!runtime.bundleHistory[pid]) runtime.bundleHistory[pid] = [];
      var bh = runtime.bundleHistory[pid];
      bh.push(bdl.visible ? 1 : 0);
      if (bh.length > 3) bh.shift();
      if (bh.length === 3 && !hasUserGrace && bh[0] === bh[2] && bh[0] !== bh[1]) {
        recordFlag(
          'S5',
          'bundle-visibility-flicker: ' + pid,
          { parentId: pid, seq: bh.slice() },
          curNow
        );
        runtime.bundleHistory[pid] = [bdl.visible ? 1 : 0];
      }
      if (bdl.visible && bdl.parentId && bdl.branchX !== null && Number.isFinite(bdl.branchX)) {
        var bxk = bdl.parentId + ':' + Math.round(bdl.branchX);
        if (activeByParentX[bxk] && activeByParentX[bxk].length > 0) {
          recordFlag(
            'S5',
            'bundle-overlaps-active-branch-x: ' + Math.round(bdl.branchX) + 'px',
            { parentId: bdl.parentId, branchX: bdl.branchX, overlappingBranches: activeByParentX[bxk].slice() },
            curNow
          );
        }
      }
    }

    // 环形缓冲：保留脱敏快照，零日常磁盘 IO
    if (src.timeline) {
      var sanitize = createSanitizer();
      var prevFrame = runtime.frames.length > 0 ? runtime.frames[runtime.frames.length - 1] : null;
      var dtMs = prevFrame ? Math.max(0, Math.round(curNow - prevFrame.tMs)) : 0;
      var anomaliesBefore = detectNumericAnomalies(src.timeline, '$.timeline', 20);
      for (var a = 0; a < anomaliesBefore.length; a++) {
        pushNumericAnomaly(anomaliesBefore[a]);
      }
      runtime.frameSeq++;
      runtime.frames.push({
        index: runtime.frameSeq,
        tMs: curNow,
        dtMs: dtMs,
        boundary: shiftActive ? 'shift' : 'render',
        timeline: sanitize(src.timeline)
      });
      trimRingBuffer(curNow);
    }
  }

  function buildCapturePayload() {
    var curNow = nowMs();
    trimRingBuffer(curNow);
    if (!runtime.replayMode) {
      var freshFlags = [];
      for (var fi = 0; fi < runtime.flags.length; fi++) {
        var fl = runtime.flags[fi];
        if (fl && typeof fl.tMs === 'number' && curNow - fl.tMs <= RING_MAX_MS) {
          freshFlags.push(fl);
        }
      }
      if (freshFlags.length > MAX_FLAGS_KEEP) {
        freshFlags = freshFlags.slice(freshFlags.length - MAX_FLAGS_KEEP);
      }
      runtime.flags = freshFlags;
    }
    var env = {
      viewportW: typeof window !== 'undefined' ? window.innerWidth : 0,
      viewportH: typeof window !== 'undefined' ? window.innerHeight : 0,
      drawerMode: Boolean(document && document.body && document.body.classList.contains('is-drawer-mode')),
      theme: (document && document.documentElement && document.documentElement.getAttribute('data-resolved-theme')) || 'unknown',
      reducedMotion: Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches),
      userAgentHint: 'browser'
    };
    var sanitize = createSanitizer();
    var payload = {
      schema: TAPE_SCHEMA,
      meta: {
        source: 'capture',
        frameCount: runtime.frames.length,
        capturedAt: new Date(Date.now()).toISOString(),
        windowMs: RING_MAX_MS,
        numericAnomaliesCount: runtime.numericAnomalies.length
      },
      env: env,
      flags: sanitize(runtime.flags),
      frames: runtime.frames.slice()
    };
    var preAnomalies = detectNumericAnomalies(payload, '$', 50);
    if (preAnomalies.length > 0 || runtime.numericAnomalies.length > 0) {
      payload.meta.numericAnomalies = sanitize(runtime.numericAnomalies.concat(preAnomalies).slice(-50));
    }
    return payload;
  }

  function setCaptureHint(text, isError) {
    runtime.captureHintText = String(text || '');
    var el = document && document.getElementById('drawerCaptureHint');
    if (!el) return;
    el.textContent = runtime.captureHintText;
    if (el.classList) {
      el.classList.toggle('is-error', Boolean(isError));
    }
    if (el.title !== undefined) el.title = runtime.captureHintText;
  }

  function copyTextWithFallback(text) {
    if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () {
        return legacyCopy(text);
      });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  function triggerBlobDownload(filename, jsonText) {
    try {
      var blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    } catch {
      return false;
    }
  }

  function getAuthToken() {
    if (runtime.host && typeof runtime.host.getSidecarToken === 'function') {
      return String(runtime.host.getSidecarToken() || '');
    }
    return '';
  }

  function resolveUrl(apiPath) {
    if (runtime.host && typeof runtime.host.resolveApiUrl === 'function') {
      return runtime.host.resolveApiUrl(apiPath);
    }
    return apiPath;
  }

  function toast(msg) {
    if (runtime.host && typeof runtime.host.showToast === 'function') {
      runtime.host.showToast(msg);
    }
  }

  function captureNow() {
    if (runtime.isCapturing) return Promise.resolve({ ok: false, skipped: true });
    runtime.isCapturing = true;
    var btn = document && document.getElementById('drawerCaptureBtn');
    if (btn) btn.disabled = true;
    var payload = buildCapturePayload();
    var bodyText = JSON.stringify(payload);
    var isMcpOnly = Boolean(runtime.host && typeof runtime.host.isMcpAppMode === 'function' && runtime.host.isMcpAppMode());
    var token = getAuthToken();
    var headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-Sidecar-Token'] = token;

    return Promise.resolve()
      .then(function () {
        if (typeof fetch !== 'function' || (isMcpOnly && !token)) {
          throw new Error('NO_HTTP_ENDPOINT');
        }
        return fetch(resolveUrl('/api/debug/capture'), {
          method: 'POST',
          headers: headers,
          body: bodyText
        }).then(function (resp) {
          return resp.json().catch(function () { return {}; }).then(function (data) {
            if (!resp.ok) {
              throw new Error(data.error || ('HTTP ' + resp.status));
            }
            return data;
          });
        });
      })
      .then(function (data) {
        var shortPath = String(data.relativePath || data.filename || 'capture.json');
        var pruneNote = data.pruneWarning ? '（旧文件轮转提醒）' : '';
        return copyTextWithFallback(data.savedPath || shortPath).then(function (copied) {
          if (copied) {
            setCaptureHint('已复制：' + shortPath + pruneNote, false);
            toast('已抓拍并复制路径：' + shortPath + pruneNote);
          } else {
            setCaptureHint(data.savedPath || shortPath, false);
            toast('已抓拍（请点击底栏路径手动复制）' + pruneNote);
          }
          return { ok: true, data: data, copied: copied };
        });
      })
      .catch(function (err) {
        if (err && err.message === 'NO_HTTP_ENDPOINT') {
          var fname = 'capture-local-' + Date.now() + '.json';
          if (triggerBlobDownload(fname, bodyText)) {
            setCaptureHint('已导出 ' + fname, false);
            toast('沙箱模式已导出脱敏记录');
            return { ok: true, downloaded: fname };
          }
          setCaptureHint('沙箱无本地抓拍接口', true);
          return { ok: false, error: 'NO_HTTP_ENDPOINT' };
        }
        var msg = String((err && err.message) || '抓拍失败');
        setCaptureHint(msg, true);
        toast('抓拍失败：' + msg);
        return { ok: false, error: msg };
      })
      .finally(function () {
        runtime.isCapturing = false;
        if (btn) btn.disabled = false;
      });
  }

  function syncWebAnimations(playing, speed) {
    if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') return;
    var anims = [];
    try { anims = document.getAnimations() || []; } catch { return; }
    for (var i = 0; i < anims.length; i++) {
      var anim = anims[i];
      if (!anim) continue;
      try {
        if (Number.isFinite(speed) && speed > 0) anim.playbackRate = speed;
        if (playing) {
          if (anim.playState === 'paused') anim.play();
        } else {
          if (anim.playState === 'running') anim.pause();
        }
      } catch {
        // Ignore immutable/finished animations
      }
    }
  }

  function cancelReplayTimer() {
    if (runtime.replay.timer) {
      clearTimeout(runtime.replay.timer);
      runtime.replay.timer = 0;
    }
  }

  function renderReplayFlags() {
    var track = document && document.getElementById('replayFlagTrack');
    var btn = document && document.getElementById('replayFlagsBtn');
    var panel = document && document.getElementById('replayFlagsPanel');
    var total = (runtime.replay.tape && Array.isArray(runtime.replay.tape.frames))
      ? runtime.replay.tape.frames.length
      : 0;
    if (btn) btn.textContent = '红旗 ' + runtime.flags.length;
    if (track) {
      track.innerHTML = '';
      if (total > 1) {
        for (var i = 0; i < runtime.flags.length; i++) {
          var fl = runtime.flags[i];
          var dot = document.createElement('span');
          dot.className = 'replay-flag-dot';
          var pct = Math.min(100, Math.max(0, (Math.max(0, fl.frameIndex) / (total - 1)) * 100));
          dot.style.left = pct.toFixed(2) + '%';
          dot.title = '[' + fl.sentinel + '] #' + (fl.frameIndex + 1) + ' ' + fl.summary;
          track.appendChild(dot);
        }
      }
    }
    if (panel) {
      panel.innerHTML = '';
      if (runtime.flags.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'replay-flag-empty';
        empty.textContent = '暂无异常红旗';
        panel.appendChild(empty);
      } else {
        for (var j = 0; j < runtime.flags.length; j++) {
          var item = runtime.flags[j];
          var row = document.createElement('div');
          row.className = 'replay-flag-row';
          row.textContent = '[' + item.sentinel + '] 帧 ' + (item.frameIndex + 1) + ' · ' + item.summary;
          panel.appendChild(row);
        }
      }
    }
  }

  function updateReplayControlsUi() {
    var total = (runtime.replay.tape && Array.isArray(runtime.replay.tape.frames))
      ? runtime.replay.tape.frames.length
      : 0;
    var playBtn = document && document.getElementById('replayPlayBtn');
    var scrub = document && document.getElementById('replayScrub');
    var counter = document && document.getElementById('replayCounter');
    if (playBtn) playBtn.textContent = runtime.replay.playing ? '⏸ 暂停' : '▶ 播放';
    if (scrub) {
      scrub.max = String(Math.max(0, total - 1));
      scrub.value = String(Math.max(0, runtime.replay.frameIndex));
      scrub.disabled = total <= 1;
    }
    if (counter) {
      counter.textContent = (total > 0 ? (runtime.replay.frameIndex + 1) : 0) + '/' + total;
    }
    renderReplayFlags();
  }

  function pauseReplay() {
    cancelReplayTimer();
    commitVirtualClockNow();
    runtime.replay.playing = false;
    runtime.replay.clockAnchorRealMs = 0;
    runtime.replay.clockAnchorVirtualMs = runtime.virtualNowMs;
    runtime.replay.clockMaxVirtualMs = runtime.virtualNowMs;
    syncWebAnimations(false, runtime.replay.speed);
    if (runtime.host && typeof runtime.host.onReplayPause === 'function') {
      runtime.host.onReplayPause();
    }
  }

  function applyReplayFrameAt(idx, opts) {
    var tape = runtime.replay.tape;
    if (!tape || !Array.isArray(tape.frames) || idx < 0 || idx >= tape.frames.length) return false;
    var f = tape.frames[idx];
    var dt = (idx === 0) ? 0 : (typeof f.dtMs === 'number' && Number.isFinite(f.dtMs) ? Math.max(0, f.dtMs) : 250);
    if (typeof f.tMs === 'number' && Number.isFinite(f.tMs)) {
      runtime.virtualNowMs = resolveFrameVirtualMs(f, runtime.virtualNowMs);
    } else {
      runtime.virtualNowMs += dt;
    }
    runtime.replay.frameIndex = idx;
    runtime.replay.clockAnchorRealMs = runtime.replay.playing ? Date.now() : 0;
    runtime.replay.clockAnchorVirtualMs = runtime.virtualNowMs;
    runtime.replay.clockMaxVirtualMs = runtime.replay.playing
      ? computeNextFrameVirtualMs(idx)
      : runtime.virtualNowMs;
    if (f.scrollAction && runtime.host && typeof runtime.host.applyReplayScroll === 'function') {
      runtime.host.applyReplayScroll(f.scrollAction);
    }
    if (f.timeline && runtime.host && typeof runtime.host.applyReplayTimeline === 'function') {
      runtime.host.applyReplayTimeline(f.timeline, {
        isFirst: idx === 0,
        fastForward: Boolean(opts && opts.fastForward),
        frameIndex: idx
      });
    }
    syncWebAnimations(runtime.replay.playing && !(opts && opts.fastForward), runtime.replay.speed);
    updateReplayControlsUi();
    return true;
  }

  function seekToFrame(targetIdx) {
    var tape = runtime.replay.tape;
    if (!tape || !Array.isArray(tape.frames)) return;
    if (tape.frames.length === 0) {
      pauseReplay();
      runtime.replay.epoch++;
      runtime.replay.frameIndex = -1;
      resetSentinelState();
      runtime.virtualNowMs = runtime.replay.baseVirtualNowMs;
      runtime.replay.clockAnchorRealMs = 0;
      runtime.replay.clockAnchorVirtualMs = runtime.virtualNowMs;
      runtime.replay.clockMaxVirtualMs = runtime.virtualNowMs;
      if (runtime.host && typeof runtime.host.onReplayEmpty === 'function') {
        runtime.host.onReplayEmpty();
      } else if (runtime.host && typeof runtime.host.resetForReplay === 'function') {
        runtime.host.resetForReplay('empty-tape');
      }
      updateReplayControlsUi();
      return;
    }
    var clamped = Math.max(0, Math.min(tape.frames.length - 1, Math.round(targetIdx)));
    runtime.replay.epoch++;
    cancelReplayTimer();
    runtime.replay.playing = false;
    resetSentinelState();
    var firstFrame = tape.frames[0];
    runtime.virtualNowMs = (firstFrame && typeof firstFrame.tMs === 'number' && Number.isFinite(firstFrame.tMs))
      ? resolveFrameVirtualMs(firstFrame, runtime.replay.baseVirtualNowMs)
      : runtime.replay.baseVirtualNowMs;
    runtime.replay.clockAnchorRealMs = 0;
    runtime.replay.clockAnchorVirtualMs = runtime.virtualNowMs;
    runtime.replay.clockMaxVirtualMs = runtime.virtualNowMs;
    var firstConv = (tape.frames[0] && tape.frames[0].timeline && tape.frames[0].timeline.id) || 'replay-conv';
    if (runtime.host && typeof runtime.host.resetForReplay === 'function') {
      runtime.host.resetForReplay(firstConv);
    }
    for (var i = 0; i <= clamped; i++) {
      applyReplayFrameAt(i, { fastForward: i < clamped });
    }
    syncWebAnimations(false, runtime.replay.speed);
    if (runtime.host && typeof runtime.host.onReplayPause === 'function') {
      runtime.host.onReplayPause();
    }
    updateReplayControlsUi();
  }

  function loadTapeObject(tapeObj, name, source) {
    if (!isPlainObject(tapeObj) || !Array.isArray(tapeObj.frames)) {
      throw new Error('Invalid tape payload');
    }
    runtime.replay.tape = tapeObj;
    runtime.replay.tapeName = String(name || 'inline-tape');
    runtime.replay.tapeSource = String(source || 'fixture');
    runtime.replay.baseVirtualNowMs = 1700000000000;
    runtime.replay.frameIndex = -1;
    seekToFrame(0);
    return getAuditReport();
  }

  function waitNextPaint() {
    return new Promise(function (resolve) {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          setTimeout(resolve, 0);
        });
      } else {
        setTimeout(resolve, 0);
      }
    });
  }

  function scheduleReplayTick() {
    cancelReplayTimer();
    if (!runtime.replay.playing || !runtime.replay.tape) return;
    var frames = runtime.replay.tape.frames || [];
    var nextIdx = runtime.replay.frameIndex + 1;
    if (nextIdx >= frames.length) {
      pauseReplay();
      updateReplayControlsUi();
      return;
    }
    var curVirt = getVirtualNowMs();
    var targetVirt = computeNextFrameVirtualMs(runtime.replay.frameIndex);
    runtime.replay.clockMaxVirtualMs = targetVirt;
    var remainingVirt = Math.max(0, targetVirt - curVirt);
    var sp = Number.isFinite(runtime.replay.speed) && runtime.replay.speed > 0 ? runtime.replay.speed : 1;
    var delay = Math.max(16, Math.round(remainingVirt / sp));
    var expectedEpoch = runtime.replay.epoch;
    runtime.replay.timer = setTimeout(function () {
      runtime.replay.timer = 0;
      if (expectedEpoch !== runtime.replay.epoch || !runtime.replay.playing) return;
      applyReplayFrameAt(nextIdx, { fastForward: false });
      if (nextIdx >= frames.length - 1) {
        pauseReplay();
        updateReplayControlsUi();
        return;
      }
      scheduleReplayTick();
    }, delay);
  }

  function getAuditReport() {
    var bySentinel = { S1: 0, S2: 0, S3: 0, S4: 0, S5: 0 };
    for (var i = 0; i < runtime.flags.length; i++) {
      var s = runtime.flags[i].sentinel;
      bySentinel[s] = (bySentinel[s] || 0) + 1;
    }
    var total = (runtime.replay.tape && Array.isArray(runtime.replay.tape.frames))
      ? runtime.replay.tape.frames.length
      : 0;
    return {
      tapeName: runtime.replay.tapeName,
      frameCount: total,
      currentFrameIndex: runtime.replay.frameIndex,
      replayEpoch: runtime.replay.epoch,
      flags: runtime.flags.slice(),
      summaryBySentinel: bySentinel,
      numericAnomalies: runtime.numericAnomalies.slice(),
      ledgerTransitions: runtime.ledgerTransitions.slice()
    };
  }

  function fetchTapeList() {
    var token = getAuthToken();
    var headers = token ? { 'X-Sidecar-Token': token } : {};
    return fetch(resolveUrl('/api/debug/tapes'), { method: 'GET', headers: headers })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.ok) return [];
        var list = [];
        var fix = Array.isArray(data.fixtures) ? data.fixtures : [];
        var cap = Array.isArray(data.captures) ? data.captures : [];
        for (var i = 0; i < fix.length; i++) list.push({ source: 'fixture', name: fix[i].name, frameCount: fix[i].frameCount });
        for (var j = 0; j < cap.length; j++) list.push({ source: 'capture', name: cap[j].name, frameCount: cap[j].frameCount });
        runtime.replay.tapesCache = list;
        var sel = document && document.getElementById('replayTapeSelect');
        if (sel) {
          sel.innerHTML = '';
          for (var k = 0; k < list.length; k++) {
            var opt = document.createElement('option');
            opt.value = list[k].source + ':' + list[k].name;
            opt.textContent = (list[k].source === 'fixture' ? '[压测] ' : '[抓拍] ') + list[k].name + (list[k].frameCount ? ' (' + list[k].frameCount + '帧)' : '');
            sel.appendChild(opt);
          }
        }
        return list;
      })
      .catch(function () { return []; });
  }

  function fetchAndLoadTape(source, name) {
    var token = getAuthToken();
    var headers = token ? { 'X-Sidecar-Token': token } : {};
    var url = '/api/debug/tape?source=' + encodeURIComponent(source) + '&name=' + encodeURIComponent(name);
    return fetch(resolveUrl(url), { method: 'GET', headers: headers })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.ok || !data.tape) throw new Error((data && data.error) || 'Failed to load tape');
        return loadTapeObject(data.tape, name, source);
      });
  }

  function bindCaptureEvents() {
    if (typeof document === 'undefined') return;
    var btn = document.getElementById('drawerCaptureBtn');
    if (btn && !btn.__diagBound) {
      btn.__diagBound = true;
      btn.addEventListener('click', function () {
        void captureNow();
      });
    }
    var hint = document.getElementById('drawerCaptureHint');
    if (hint && !hint.__diagBound) {
      hint.__diagBound = true;
      hint.addEventListener('click', function () {
        if (!runtime.captureHintText) return;
        try {
          var range = document.createRange();
          range.selectNodeContents(hint);
          var sel = window.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
          }
        } catch {
          // Ignore selection errors
        }
      });
    }
    if (!window.__diagKeyBound) {
      window.__diagKeyBound = true;
      window.addEventListener('keydown', function (e) {
        if (!e || !e.altKey || !e.shiftKey || String(e.key || '').toUpperCase() !== 'S') return;
        var active = document.activeElement;
        var tag = String((active && active.tagName) || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (active && active.isContentEditable)) return;
        if (!document.body || !document.body.classList.contains('is-drawer-mode')) return;
        e.preventDefault();
        void captureNow();
      });
    }
  }

  function bindReplayEvents() {
    if (typeof document === 'undefined') return;
    var tapeSel = document.getElementById('replayTapeSelect');
    var playBtn = document.getElementById('replayPlayBtn');
    var speedSel = document.getElementById('replaySpeedSelect');
    var prevBtn = document.getElementById('replayPrevBtn');
    var nextBtn = document.getElementById('replayNextBtn');
    var resetBtn = document.getElementById('replayResetBtn');
    var scrub = document.getElementById('replayScrub');
    var flagsBtn = document.getElementById('replayFlagsBtn');
    var flagsPanel = document.getElementById('replayFlagsPanel');

    if (tapeSel) {
      tapeSel.addEventListener('change', function () {
        var raw = String(tapeSel.value || '');
        var colon = raw.indexOf(':');
        if (colon > 0) {
          void fetchAndLoadTape(raw.slice(0, colon), raw.slice(colon + 1));
        }
      });
    }
    if (playBtn) {
      playBtn.addEventListener('click', function () {
        if (!runtime.replay.tape) return;
        if (runtime.replay.playing) {
          pauseReplay();
          updateReplayControlsUi();
          return;
        }
        if (runtime.replay.frameIndex >= runtime.replay.tape.frames.length - 1) {
          seekToFrame(0);
        }
        runtime.replay.playing = true;
        runtime.replay.clockAnchorRealMs = Date.now();
        runtime.replay.clockAnchorVirtualMs = runtime.virtualNowMs;
        runtime.replay.clockMaxVirtualMs = computeNextFrameVirtualMs(runtime.replay.frameIndex);
        syncWebAnimations(true, runtime.replay.speed);
        if (runtime.host && typeof runtime.host.onReplayResume === 'function') {
          runtime.host.onReplayResume();
        }
        updateReplayControlsUi();
        scheduleReplayTick();
      });
    }
    if (speedSel) {
      speedSel.addEventListener('change', function () {
        var sp = parseFloat(speedSel.value);
        if (Number.isFinite(sp) && sp > 0) {
          commitVirtualClockNow();
          runtime.replay.speed = sp;
          if (runtime.replay.playing) {
            runtime.replay.clockAnchorRealMs = Date.now();
            runtime.replay.clockAnchorVirtualMs = runtime.virtualNowMs;
            syncWebAnimations(true, sp);
            scheduleReplayTick();
            if (runtime.host && typeof runtime.host.onReplaySpeedChange === 'function') {
              runtime.host.onReplaySpeedChange();
            }
          } else {
            syncWebAnimations(false, sp);
          }
        }
      });
    }
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (!runtime.replay.tape) return;
        seekToFrame(runtime.replay.frameIndex - 1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (!runtime.replay.tape) return;
        pauseReplay();
        applyReplayFrameAt(runtime.replay.frameIndex + 1, { fastForward: false });
        syncWebAnimations(false, runtime.replay.speed);
        if (runtime.host && typeof runtime.host.onReplayPause === 'function') {
          runtime.host.onReplayPause();
        }
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (!runtime.replay.tape) return;
        seekToFrame(0);
      });
    }
    if (scrub) {
      scrub.addEventListener('input', function () {
        if (!runtime.replay.tape) return;
        seekToFrame(Number(scrub.value));
      });
    }
    if (flagsBtn && flagsPanel) {
      flagsBtn.addEventListener('click', function () {
        runtime.replay.flagsOpen = !runtime.replay.flagsOpen;
        flagsPanel.classList.toggle('hidden', !runtime.replay.flagsOpen);
      });
    }
  }

  function installAuditBridge() {
    if (!runtime.replayMode || !runtime.auditMode || typeof window === 'undefined') return;
    window.__AGY_TIMELINE_AUDIT__ = {
      loadTape: function (tapeObj, name) {
        loadTapeObject(tapeObj, name || (tapeObj && tapeObj.meta && tapeObj.meta.name) || 'audit-tape', 'audit');
        return waitNextPaint().then(function () { return getAuditReport(); });
      },
      stepNext: function () {
        if (!runtime.replay.tape) return Promise.resolve({ done: true, frameIndex: -1, newFlags: [] });
        var beforeCount = runtime.flags.length;
        var nextIdx = runtime.replay.frameIndex + 1;
        if (nextIdx >= runtime.replay.tape.frames.length) {
          return Promise.resolve({ done: true, frameIndex: runtime.replay.frameIndex, newFlags: [] });
        }
        applyReplayFrameAt(nextIdx, { fastForward: false });
        return waitNextPaint().then(function () {
          return {
            done: nextIdx >= runtime.replay.tape.frames.length - 1,
            frameIndex: nextIdx,
            newFlags: runtime.flags.slice(beforeCount)
          };
        });
      },
      playToEnd: function (opts) {
        var stepDelayMs = (opts && typeof opts.stepDelayMs === 'number' && opts.stepDelayMs >= 0) ? opts.stepDelayMs : 0;
        var run = function () {
          if (!runtime.replay.tape || runtime.replay.frameIndex >= runtime.replay.tape.frames.length - 1) {
            return Promise.resolve(getAuditReport());
          }
          var before = runtime.flags.length;
          applyReplayFrameAt(runtime.replay.frameIndex + 1, { fastForward: false });
          return waitNextPaint()
            .then(function () {
              if (stepDelayMs > 0) {
                return new Promise(function (r) { setTimeout(r, stepDelayMs); });
              }
              return undefined;
            })
            .then(function () {
              void before;
              return run();
            });
        };
        return run();
      },
      getReport: getAuditReport,
      getCurrentFrameIndex: function () {
        return runtime.replay.frameIndex;
      }
    };
  }

  function initReplay() {
    runtime.replayMode = true;
    if (document && document.body) {
      document.body.classList.add('is-replay-mode');
    }
    var bar = document && document.getElementById('replayBar');
    if (bar) bar.classList.remove('hidden');
    bindReplayEvents();
    installAuditBridge();
    updateReplayControlsUi();
    return fetchTapeList().then(function (list) {
      if (qp.tape) {
        return fetchAndLoadTape(qp.source || 'fixture', qp.tape).catch(function () { return null; });
      }
      if (!runtime.auditMode && list.length > 0) {
        return fetchAndLoadTape(list[0].source, list[0].name).catch(function () { return null; });
      }
      return null;
    });
  }

  function attachHost(hostHooks) {
    runtime.host = hostHooks || null;
    bindCaptureEvents();
  }

  if (typeof window !== 'undefined') {
    window.AgyTimelineDiag = {
      TAPE_SCHEMA: TAPE_SCHEMA,
      attachHost: attachHost,
      isReplayMode: isReplayMode,
      isReplayPaused: isReplayPaused,
      getVirtualNowMs: getVirtualNowMs,
      scaleDelay: scaleDelay,
      nowMs: nowMs,
      markUserInteraction: markUserInteraction,
      recordChoreoTransition: recordChoreoTransition,
      recordScrollEvent: recordScrollEvent,
      recordRenderFrame: recordRenderFrame,
      captureNow: captureNow,
      initReplay: initReplay,
      loadTapeObject: loadTapeObject,
      seekToFrame: seekToFrame,
      getReport: getAuditReport,
      detectNumericAnomalies: detectNumericAnomalies,
      resetSentinelState: resetSentinelState
    };
  }
})();
