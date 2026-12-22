import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  TAPE_SCHEMA,
  detectNumericAnomalies,
  isSafeTapeFilename,
  sanitizeTapePayload,
  sanitizeTimelineSnapshot,
  validateTapePayload
} from './tape.mjs';
import { parseConversationTimeline } from '../parser.mjs';
import { assertNoSymlinkDirChain, assertNoSymlinkFileChain, createTimelineServer } from '../server.mjs';
import { compressGapMs, extractTapeFromSteps, findSliceBoundaries } from '../scripts/extract-tape.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIAG_CLIENT_CODE = fs.readFileSync(path.join(__dirname, 'diag-client.js'), 'utf8');

function createDiagSandbox(search = '') {
  const listeners = new Map();
  const makeEl = (id) => ({
    id,
    value: '1',
    textContent: '',
    innerHTML: '',
    disabled: false,
    title: '',
    style: { setProperty() {}, getPropertyValue() { return ''; } },
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) this._set.delete(c);
          else this._set.add(c);
        } else if (force) this._set.add(c);
        else this._set.delete(c);
      }
    },
    dataset: {},
    children: [],
    appendChild(ch) { this.children.push(ch); },
    addEventListener(type, cb) {
      if (!listeners.has(`${id}:${type}`)) listeners.set(`${id}:${type}`, []);
      listeners.get(`${id}:${type}`).push(cb);
    },
    querySelectorAll() { return []; }
  });
  const elMap = new Map();
  const getEl = (id) => {
    if (!elMap.has(id)) elMap.set(id, makeEl(id));
    return elMap.get(id);
  };
  const body = makeEl('body');
  const animations = [];
  const doc = {
    body,
    documentElement: { getAttribute: () => 'dark' },
    activeElement: null,
    getElementById: (id) => getEl(id),
    createElement: (tag) => makeEl(tag),
    getAnimations: () => animations,
    execCommand: () => false
  };
  const timers = [];
  const win = {
    location: { search },
    innerWidth: 340,
    innerHeight: 820,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    document: doc,
    URLSearchParams,
    navigator: {},
    setTimeout: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    requestAnimationFrame: (fn) => { fn(); return 1; }
  };
  const ctx = {
    window: win,
    document: doc,
    navigator: win.navigator,
    URLSearchParams,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    requestAnimationFrame: win.requestAnimationFrame,
    fetch: (...args) => (win.fetch ? win.fetch(...args) : Promise.reject(new Error('NO_FETCH'))),
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Promise,
    parseFloat,
    isFinite
  };
  vm.createContext(ctx);
  vm.runInContext(DIAG_CLIENT_CODE, ctx, { filename: 'diag-client.js' });
  const emit = (id, type) => {
    for (const cb of listeners.get(`${id}:${type}`) || []) cb();
  };
  return { diag: win.AgyTimelineDiag, win, doc, getEl, animations, timers, emit };
}

test('1. diag/tape.mjs: sanitization, safe filename whitelist, and pre-JSON NaN detection', () => {
  assert.equal(isSafeTapeFilename('stress-5lane-overflow.json'), true);
  assert.equal(isSafeTapeFilename('../evil.json'), false);
  assert.equal(isSafeTapeFilename('a/b.json'), false);
  assert.equal(isSafeTapeFilename('con.json'), false);
  assert.equal(isSafeTapeFilename('nul.json'), false);
  assert.equal(isSafeTapeFilename('.hidden.json'), false);
  assert.equal(isSafeTapeFilename('bad.txt'), false);

  const secretUuid = '12345678-1234-4123-8123-123456789abc';
  const rawTimeline = {
    id: secretUuid,
    title: '合成敏感标题测试甲',
    cwd: 'D:\\测试目录\\项目A',
    nodes: [
      {
        id: 'n1',
        kind: 'planner',
        stepIndex: 3,
        title: '这里包含隐私正文内容',
        briefSummary: 'SYNTH_CREDENTIAL_ALPHA 令牌测试',
        artifactPath: 'C:\\Users\\Alice\\secret.docx',
        branches: [
          {
            id: 'b1',
            lane: 'subagent',
            status: 'ok',
            durationSec: 1.5,
            briefSummary: '子代理汇报隐私文字',
            result: 'file:///D:/private/case.md'
          }
        ]
      }
    ]
  };
  const clean = sanitizeTimelineSnapshot(rawTimeline);
  const serialized = JSON.stringify(clean);
  assert.ok(!serialized.includes(secretUuid), 'UUID must be hashed');
  assert.ok(!serialized.includes('合成敏感标题'), 'Title must be redacted');
  assert.ok(!serialized.includes('测试甲'), 'Name must be redacted');
  assert.ok(!serialized.includes('SYNTH_CREDENTIAL_ALPHA'), 'Token must be redacted');
  assert.ok(!serialized.includes('Alice'), 'Path must be redacted');
  assert.ok(!serialized.includes('file:///'), 'file:// URI must be redacted');
  assert.equal(clean.nodes[0].kind, 'planner');
  assert.equal(clean.nodes[0].stepIndex, 3);
  assert.equal(clean.nodes[0].branches[0].lane, 'subagent');
  assert.equal(clean.nodes[0].branches[0].status, 'ok');
  assert.equal(clean.nodes[0].branches[0].durationSec, 1.5);

  const withNan = { schema: TAPE_SCHEMA, frames: [{ index: 0, tMs: 0, dtMs: 0, timeline: { x: NaN, y: Infinity } }] };
  const anomalies = detectNumericAnomalies(withNan);
  assert.equal(anomalies.length, 2);
  assert.equal(anomalies[0].kind, 'nan');
  assert.equal(anomalies[1].kind, 'infinity');
  const validated = validateTapePayload(withNan);
  assert.equal(validated.ok, true);
  assert.equal(validated.numericAnomalies.length, 2);
});

test('2. diag/diag-client.js: S1-S5 sentinels and non-false-positives', () => {
  const { diag } = createDiagSandbox('');
  const makeGeom = (branchRows, bundleRows = [], gutterVal = 40, maxLane = 1) => ({
    branchRows,
    bundleRows,
    gutterVal,
    maxLane
  });

  // S1: 正常 shiftActive 不报警；无交互突变 >= 18px 报警
  diag.recordRenderFrame({ convId: 'c1', nowMs: 1000, shiftActive: false, postEntries: [], geom: makeGeom([]) });
  diag.recordRenderFrame({
    convId: 'c1',
    nowMs: 1500,
    shiftActive: true,
    postEntries: [{ key: 'n1', rowType: 'planner', preInfo: { top: 100 }, postTop: 140 }],
    geom: makeGeom([])
  });
  assert.equal(diag.getReport().summaryBySentinel.S1, 0, 'shiftActive must suppress S1');

  diag.recordRenderFrame({
    convId: 'c1',
    nowMs: 2000,
    shiftActive: false,
    postEntries: [{ key: 'n1', rowType: 'planner', preInfo: { top: 100 }, postTop: 130 }],
    geom: makeGeom([])
  });
  assert.equal(diag.getReport().summaryBySentinel.S1, 1, 'non-interactive jump >= 18px must raise S1');

  // S2: 400ms 内用户滚动不报警；无交互双向反转 >= 15px 报警
  diag.markUserInteraction('wheel', 3000);
  diag.recordScrollEvent(100, 3050);
  diag.recordScrollEvent(140, 3100);
  diag.recordScrollEvent(100, 3150);
  assert.equal(diag.getReport().summaryBySentinel.S2, 0, 'user wheel scroll must not raise S2');

  diag.recordScrollEvent(100, 4000);
  diag.recordScrollEvent(130, 4050);
  diag.recordScrollEvent(105, 4120);
  assert.equal(diag.getReport().summaryBySentinel.S2, 1, 'autonomous scroll reversal must raise S2');

  // S3: 双活跃分支同轨 + NaN 坐标
  diag.recordRenderFrame({
    convId: 'c1',
    nowMs: 5000,
    shiftActive: false,
    geom: makeGeom([
      { branchId: 'b1', parentId: 'p1', status: 'running', laneIdx: 0, branchX: 20 },
      { branchId: 'b2', parentId: 'p1', status: 'running', laneIdx: 0, branchX: 20 },
      { branchId: 'b3', parentId: 'p1', status: 'running', laneIdx: NaN, branchX: 40 }
    ])
  });
  assert.ok(diag.getReport().summaryBySentinel.S3 >= 2, 'duplicate running lane & NaN must raise S3');

  // S4: 剩余 > 80ms 异常清空报警；switch-conv / prune-expired 不报警
  const activeEntry = { type: 'node', startedAt: 6000, durationMs: 500 };
  diag.recordChoreoTransition('nodeAnimLedger', 'n9', activeEntry, null, 'switch-conv', 6100);
  diag.recordChoreoTransition('nodeAnimLedger', 'n9', activeEntry, null, 'prune-expired', 6100);
  assert.equal(diag.getReport().summaryBySentinel.S4, 0, 'benign choreo reasons must not raise S4');
  diag.recordChoreoTransition('nodeAnimLedger', 'n9', activeEntry, null, 'unexpected-clear', 6100);
  assert.equal(diag.getReport().summaryBySentinel.S4, 1, 'early abort > 80ms must raise S4');

  // S5: 严格按 3 个有效采样帧判定 A -> B -> A
  diag.resetSentinelState();
  diag.recordRenderFrame({ convId: 'c2', nowMs: 7000, geom: makeGeom([], [{ parentId: 'p1', laneIdx: 4, branchX: 80, visible: true }], 40, 4) });
  diag.recordRenderFrame({ convId: 'c2', nowMs: 7100, geom: makeGeom([], [{ parentId: 'p1', laneIdx: 4, branchX: 80, visible: false }], 40, 4) });
  assert.equal(diag.getReport().summaryBySentinel.S5, 0, '2 frames must not trigger S5 flicker');
  diag.recordRenderFrame({ convId: 'c2', nowMs: 7200, geom: makeGeom([], [{ parentId: 'p1', laneIdx: 4, branchX: 80, visible: true }], 40, 4) });
  assert.equal(diag.getReport().summaryBySentinel.S5, 1, '3 frames A->B->A must trigger S5 flicker');
});

test('3. parser.mjs: preloadedSteps [] / undefined, sliceIsRunning false, nowMs future shield', () => {
  const nonExistentId = '99999999-9999-4999-8999-999999999999';
  const tempBrain = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-diag-parser-'));
  try {
    // undefined 必须正常抛找不到 transcript
    assert.throws(() => parseConversationTimeline(nonExistentId, { brainDir: tempBrain, preloadedSteps: undefined }));

    // [] 必须作为 0 步切片返回，绝不读盘报错
    const emptyRes = parseConversationTimeline(nonExistentId, {
      brainDir: tempBrain,
      preloadedSteps: [],
      sliceIsRunning: false,
      nowMs: 1700000000000
    });
    assert.equal(emptyRes.nodes.length, 0);
    assert.equal(emptyRes.liveActivity.active, false);
    assert.equal(emptyRes.liveActivity.isHostRunning, false);

    // 保留原始 step_index 并屏蔽未来步骤
    const t0 = Date.parse('2026-12-21T10:00:00.000Z');
    const t1 = Date.parse('2026-12-21T10:00:10.000Z');
    const steps = [
      { step_index: 5, type: 'USER_INPUT', created_at: new Date(t0).toISOString(), content: '问题A' },
      { step_index: 12, type: 'PLANNER_RESPONSE', created_at: new Date(t1).toISOString(), content: '未来回答B' }
    ];
    const sliced = parseConversationTimeline(nonExistentId, {
      brainDir: tempBrain,
      preloadedSteps: steps,
      nowMs: t0 + 1000,
      sliceIsRunning: false,
      ledgers: []
    });
    assert.ok(sliced.nodes.length >= 1);
    assert.equal(sliced.nodes[0].stepIndex, 5, 'original step_index must be preserved');
    assert.ok(!JSON.stringify(sliced).includes('未来回答B'), 'future step must be shielded');
    assert.equal(sliced.liveActivity.isHostRunning, false, 'sliceIsRunning=false must not be treated as falsy');
  } finally {
    fs.rmSync(tempBrain, { recursive: true, force: true });
  }
});

test('4. server.mjs: debug 3 routes security, atomic concurrent queue, 30-file rotation & pruneWarning', async () => {
  const capDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-diag-cap-'));
  const fixDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-diag-fix-'));
  const srv = createTimelineServer({ port: 0, host: '127.0.0.1', capturesDir: capDir, fixturesDir: fixDir });
  try {
    fs.writeFileSync(path.join(fixDir, 'sample.json'), JSON.stringify({ schema: TAPE_SCHEMA, frames: [] }), 'utf8');
    await srv.start();
    const base = srv.getOrigin();
    const token = srv.getSessionToken();
    const sampleTape = { schema: TAPE_SCHEMA, meta: { name: 't' }, frames: [{ index: 0, tMs: 0, dtMs: 0, timeline: { id: '12345678-1234-4123-8123-123456789abc', title: '敏感测试正文' } }] };

    // 401 缺 Token
    let r = await fetch(`${base}/api/debug/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sampleTape) });
    assert.equal(r.status, 401);

    // 403 Origin: null
    r = await fetch(`${base}/api/debug/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Origin': 'null', 'X-Sidecar-Token': token }, body: JSON.stringify(sampleTape) });
    assert.equal(r.status, 403);

    // 400 非法 schema
    r = await fetch(`${base}/api/debug/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token }, body: JSON.stringify({ schema: 'bad', frames: [] }) });
    assert.equal(r.status, 400);

    // 413 > 2 MiB
    const huge = JSON.stringify({ schema: TAPE_SCHEMA, frames: [{ index: 0, tMs: 0, dtMs: 0, timeline: { pad: 'x'.repeat(2 * 1024 * 1024 + 500) } }] });
    r = await fetch(`${base}/api/debug/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token }, body: huge });
    assert.equal(r.status, 413);

    // OPTIONS 预检同步放行 POST /api/debug/capture
    r = await fetch(`${base}/api/debug/capture`, { method: 'OPTIONS' });
    assert.equal(r.status, 204);
    assert.ok((r.headers.get('access-control-allow-methods') || '').includes('POST'));

    // 400 路径穿越
    r = await fetch(`${base}/api/debug/tape?source=fixture&name=../secret.json`, { headers: { 'X-Sidecar-Token': token } });
    assert.equal(r.status, 400);

    // 并发 3 次 POST 串行原子写 + 服务端二次脱敏
    const results = await Promise.all([1, 2, 3].map(() =>
      fetch(`${base}/api/debug/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token },
        body: JSON.stringify(sampleTape)
      }).then((resp) => resp.json().then((d) => ({ status: resp.status, d })))
    ));
    for (const item of results) {
      assert.equal(item.status, 201);
      assert.equal(item.d.ok, true);
      const saved = fs.readFileSync(item.d.savedPath, 'utf8');
      assert.ok(!saved.includes('敏感测试正文'), 'server must re-sanitize');
    }

    // 30 份轮转：预置 1 份无关用户 JSON + 32 份合法抓拍文件，仅轮转 capture-*.json 且保留用户文件
    const unrelatedUserFile = path.join(capDir, 'user-notes.json');
    fs.writeFileSync(unrelatedUserFile, JSON.stringify({ note: 'keep-me' }), 'utf8');
    const oldTs = new Date(Date.now() - 120 * 1000);
    fs.utimesSync(unrelatedUserFile, oldTs, oldTs);
    for (let i = 0; i < 32; i++) {
      const f = path.join(capDir, `capture-20261221-10${String(i).padStart(2, '0')}00-aa${String(i).padStart(2, '0')}.json`);
      fs.writeFileSync(f, JSON.stringify({ schema: TAPE_SCHEMA, frames: [] }), 'utf8');
      const past = new Date(Date.now() - (60 - i) * 1000);
      fs.utimesSync(f, past, past);
    }
    const rotRes = await fetch(`${base}/api/debug/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token },
      body: JSON.stringify(sampleTape)
    });
    assert.equal(rotRes.status, 201);
    const captureFiles = fs.readdirSync(capDir).filter((n) => /^capture-.*\.json$/.test(n));
    assert.ok(captureFiles.length <= 30, `expected <= 30 capture files after rotation, got ${captureFiles.length}`);
    assert.equal(fs.existsSync(unrelatedUserFile), true, 'non-capture user JSON must never be pruned');

    // GET /api/debug/tapes & GET /api/debug/tape
    const listRes = await fetch(`${base}/api/debug/tapes`, { headers: { 'X-Sidecar-Token': token } }).then((x) => x.json());
    assert.equal(listRes.ok, true);
    assert.equal(listRes.fixtures.length, 1);
    assert.equal(listRes.captures.length, captureFiles.length + 1);

    const readRes = await fetch(`${base}/api/debug/tape?source=fixture&name=sample.json`, { headers: { 'X-Sidecar-Token': token } }).then((x) => x.json());
    assert.equal(readRes.ok, true);
    assert.equal(readRes.tape.schema, TAPE_SCHEMA);

    // 目录与文件软链分治断言
    assert.doesNotThrow(() => assertNoSymlinkDirChain(capDir));
    assert.doesNotThrow(() => assertNoSymlinkFileChain(path.join(fixDir, 'sample.json')));
  } finally {
    await srv.stop();
    fs.rmSync(capDir, { recursive: true, force: true });
    fs.rmSync(fixDir, { recursive: true, force: true });
  }
});

test('5. scripts/extract-tape.mjs: gap compression & synthetic extraction', () => {
  assert.equal(compressGapMs(0), 0);
  assert.equal(compressGapMs(250), 250);
  assert.equal(compressGapMs(400), 400);
  assert.ok(compressGapMs(1000) > 400 && compressGapMs(1000) <= 1170);
  assert.ok(compressGapMs(60000) <= 1800 && compressGapMs(60000) >= compressGapMs(1500));

  const t0 = Date.parse('2026-12-21T12:00:00.000Z');
  const synthSteps = [
    { step_index: 0, type: 'USER_INPUT', created_at: new Date(t0).toISOString(), content: '帮我分析私人文档' },
    { step_index: 1, type: 'PLANNER_RESPONSE', created_at: new Date(t0 + 200).toISOString(), content: '开始处理', tool_calls: [{ name: 'invoke_subagent', args: { Role: 'test' } }] },
    { step_index: 2, type: 'SYSTEM_MESSAGE', created_at: new Date(t0 + 30000).toISOString(), content: '[Message] subagent finished' },
    { step_index: 3, type: 'PLANNER_RESPONSE', created_at: new Date(t0 + 30500).toISOString(), content: '已完成收口' }
  ];
  const { tape, validation } = extractTapeFromSteps('11111111-2222-4333-8444-555555555555', synthSteps, { ledgers: [] });
  assert.equal(validation.ok, true);
  assert.equal(tape.schema, TAPE_SCHEMA);
  assert.ok(tape.frames.length >= 3);
  assert.ok(tape.frames[2].dtMs <= 1800, '30s gap must be compressed <= 1800ms');
  const dumped = JSON.stringify(tape);
  assert.ok(!dumped.includes('私人文档'), 'extracted tape must be redacted');
});

test('6. diag/diag-client.js: replay pause, speed sync & deterministic rewind epoch', () => {
  const { diag, animations } = createDiagSandbox('?replay=1');
  assert.equal(diag.isReplayMode(), true);
  const fakeAnim = { playState: 'running', playbackRate: 1, pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; } };
  animations.push(fakeAnim);

  const applied = [];
  let resets = 0;
  diag.attachHost({
    resetForReplay: () => { resets++; },
    applyReplayTimeline: (tl, meta) => { applied.push({ id: tl.id, idx: meta.frameIndex, ff: meta.fastForward }); }
  });

  const tape = {
    schema: TAPE_SCHEMA,
    meta: { name: 'rw' },
    frames: [
      { index: 0, tMs: 0, dtMs: 0, timeline: { id: 'c-rw', nodes: [] } },
      { index: 1, tMs: 500, dtMs: 500, timeline: { id: 'c-rw', nodes: [] } },
      { index: 2, tMs: 1200, dtMs: 700, timeline: { id: 'c-rw', nodes: [] } }
    ]
  };
  const r0 = diag.loadTapeObject(tape, 'rw');
  assert.equal(r0.currentFrameIndex, 0);
  const epoch0 = r0.replayEpoch;
  assert.equal(fakeAnim.playState, 'paused', 'load/seek must pause web animations');

  diag.seekToFrame(2);
  const r2 = diag.getReport();
  assert.equal(r2.currentFrameIndex, 2);
  assert.ok(r2.replayEpoch > epoch0, 'seek must increment replayEpoch');
  assert.equal(diag.getVirtualNowMs(), 1700000000000 + 1200);

  // 倒退至第 1 帧必须重置账本并递增 epoch 确定性重建
  const prevResets = resets;
  diag.seekToFrame(1);
  const r1 = diag.getReport();
  assert.equal(r1.currentFrameIndex, 1);
  assert.ok(r1.replayEpoch > r2.replayEpoch, 'rewind must increment replayEpoch');
  assert.equal(resets, prevResets + 1, 'rewind must call resetForReplay');
  assert.equal(diag.getVirtualNowMs(), 1700000000000 + 500);
});

test('7. Astra R1 regressions: S5 X->A->B->B->A, numericAnomalies cap, dispatch-blocked, maxFrames=1 & speed reschedule', async () => {
  // 7a. S5: X -> A -> B -> B -> A 不得误报；真正连续 A -> B -> A 必须报警
  const { diag } = createDiagSandbox('');
  const g = (val) => ({ branchRows: [], bundleRows: [], gutterVal: val, maxLane: 1 });
  diag.recordRenderFrame({ convId: 's5t', nowMs: 100, geom: g(10) });
  diag.recordRenderFrame({ convId: 's5t', nowMs: 200, geom: g(20) });
  diag.recordRenderFrame({ convId: 's5t', nowMs: 300, geom: g(30) });
  diag.recordRenderFrame({ convId: 's5t', nowMs: 400, geom: g(30) });
  diag.recordRenderFrame({ convId: 's5t', nowMs: 500, geom: g(20) });
  assert.equal(diag.getReport().summaryBySentinel.S5, 0, 'X->A->B->B->A must not trigger S5');
  diag.recordRenderFrame({ convId: 's5t', nowMs: 600, geom: g(30) });
  assert.equal(diag.getReport().summaryBySentinel.S5, 1, 'consecutive A->B->A must trigger S5');

  // 7b. S4: running -> dispatch-blocked 不得误报
  diag.resetSentinelState();
  diag.recordChoreoTransition(
    'branchAnimLedger',
    'b-1',
    { type: 'dispatch-run', startedAt: 1000, durationMs: 500 },
    { type: 'dispatch-blocked', startedAt: 1050, durationMs: 500 },
    'set',
    1050
  );
  assert.equal(diag.getReport().summaryBySentinel.S4, 0, 'dispatch-run -> dispatch-blocked must not raise S4');

  // 7c. numericAnomalies 上限封顶 200
  for (let i = 0; i < 240; i++) {
    diag.recordScrollEvent(NaN, 2000 + i);
  }
  assert.ok(diag.getReport().numericAnomalies.length <= 200, 'numericAnomalies must be capped at 200');

  // 7d. extract-tape findSliceBoundaries 支持 maxFrames = 1
  const steps = [
    { step_index: 0, type: 'USER_INPUT' },
    { step_index: 1, type: 'PLANNER_RESPONSE' },
    { step_index: 2, type: 'PLANNER_RESPONSE' }
  ];
  assert.equal(findSliceBoundaries(steps, 1).length, 1, 'maxFrames=1 must return exactly 1 slice');

  // 7e. captureNow 在静置 >45s 后裁剪过期帧与红旗
  const capBox = createDiagSandbox('?drawer=1');
  let capturedBody = null;
  capBox.win.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return { ok: true, status: 201, json: async () => ({ ok: true, filename: 'capture-20261221-150000-ab12.json', savedPath: 'x', relativePath: 'x' }) };
  };
  capBox.diag.attachHost({ getSidecarToken: () => 'tok', resolveApiUrl: (p) => p, isMcpAppMode: () => false, showToast() {} });
  capBox.diag.recordRenderFrame({ convId: 'cap-old', nowMs: Date.now() - 60000, geom: g(40), timeline: { id: 'cap-old', nodes: [] } });
  capBox.diag.recordChoreoTransition('nodeAnimLedger', 'n1', { type: 'node', startedAt: Date.now() - 60000, durationMs: 500 }, null, 'bad-clear', Date.now() - 59900);
  await capBox.diag.captureNow();
  assert.equal(capturedBody.frames.length, 0, 'expired frame >45s must be pruned on capture');
  assert.equal(capturedBody.flags.length, 0, 'expired flag >45s must be pruned on capture');

  // 7f. 播放态连续时钟、倍速切换重排定时器+揭示钩子、尾帧自动暂停、空磁带切换清空旧画面
  const rp = createDiagSandbox('?replay=1');
  const anim = { playState: 'running', playbackRate: 1, pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; } };
  rp.animations.push(anim);
  let pausedCalls = 0;
  let speedHookCalls = 0;
  let emptyHookCalls = 0;
  rp.diag.attachHost({
    resetForReplay() {},
    applyReplayTimeline() {},
    onReplayPause() { pausedCalls++; },
    onReplaySpeedChange() { speedHookCalls++; },
    onReplayEmpty() { emptyHookCalls++; }
  });
  await rp.diag.initReplay();
  rp.diag.loadTapeObject({
    schema: TAPE_SCHEMA,
    frames: [
      { index: 0, tMs: 0, dtMs: 0, timeline: { id: 'sp', nodes: [] } },
      { index: 1, tMs: 1000, dtMs: 1000, timeline: { id: 'sp', nodes: [] } }
    ]
  }, 'sp');
  assert.equal(rp.diag.isReplayPaused(), true);
  assert.equal(anim.playState, 'paused');
  assert.ok(pausedCalls >= 1);
  // 点击播放 -> timer ~1000ms，动画恢复 running
  rp.emit('replayPlayBtn', 'click');
  assert.equal(rp.diag.isReplayPaused(), false);
  assert.equal(anim.playState, 'running');
  const t1 = rp.timers[rp.timers.length - 1];
  assert.ok(t1 && t1.ms >= 900 && t1.ms <= 1050, `expected ~1000ms timer at 1x, got ${t1?.ms}`);
  // 切换 2x 倍速 -> 旧 timer 取消并重排为 <= 550ms，且触发宿主 onReplaySpeedChange
  rp.getEl('replaySpeedSelect').value = '2';
  rp.emit('replaySpeedSelect', 'change');
  assert.equal(t1.cleared, true, 'speed change must cancel old timer');
  assert.equal(anim.playbackRate, 2, 'speed change must sync playbackRate');
  assert.equal(speedHookCalls, 1, 'speed change must notify host to reschedule reveal timer');
  const t2 = rp.timers[rp.timers.length - 1];
  assert.ok(t2 && t2 !== t1 && t2.ms <= 550, `expected <=550ms rescheduled timer at 2x, got ${t2?.ms}`);
  // 播放中途切到空磁带 -> 取消旧 timer、递增 epoch、触发 onReplayEmpty 清空旧画面
  const epBeforeEmpty = rp.diag.getReport().replayEpoch;
  rp.diag.loadTapeObject({ schema: TAPE_SCHEMA, frames: [] }, 'empty');
  assert.equal(t2.cleared, true, 'loading empty tape must cancel active timer');
  assert.equal(rp.diag.isReplayPaused(), true, 'loading empty tape must pause replay');
  assert.ok(rp.diag.getReport().replayEpoch > epBeforeEmpty, 'loading empty tape must bump replayEpoch');
  assert.equal(emptyHookCalls, 1, 'loading empty tape must clear host canvas');
  assert.equal(rp.diag.getReport().currentFrameIndex, -1);
});

test('8. diag/diag-client.js: absolute epoch tMs in capture tapes must not double-add baseVirtualNowMs', () => {
  const rp = createDiagSandbox('?replay=1');
  const t0 = 1797885777940;
  const t1 = 1797885783960;
  rp.diag.loadTapeObject({
    schema: TAPE_SCHEMA,
    frames: [
      { index: 658, tMs: t0, dtMs: 2879, timeline: { id: 'c-abs', nodes: [] } },
      { index: 659, tMs: t1, dtMs: 6020, timeline: { id: 'c-abs', nodes: [] } }
    ]
  }, 'abs-epoch');
  assert.equal(rp.diag.getVirtualNowMs(), t0, 'frame 0 absolute epoch tMs must be kept verbatim');
  rp.diag.seekToFrame(1);
  assert.equal(rp.diag.getVirtualNowMs(), t1, 'frame 1 absolute epoch tMs must be kept verbatim');
  rp.diag.recordRenderFrame({
    convId: 'c-abs',
    shiftActive: false,
    postEntries: [{ key: 'k1', rowType: 'main', preInfo: { top: 0 }, postTop: 20 }],
    geom: { branchRows: [], bundleRows: [], gutterVal: 34, maxLane: -1 }
  });
  rp.diag.recordRenderFrame({
    convId: 'c-abs',
    shiftActive: false,
    postEntries: [{ key: 'k1', rowType: 'main', preInfo: { top: 0 }, postTop: 20 }],
    geom: { branchRows: [], bundleRows: [], gutterVal: 34, maxLane: -1 }
  });
  const flags = rp.diag.getReport().flags;
  assert.ok(flags.length >= 1 && flags[0].tMs === t1, `expected flag tMs=${t1}, got ${flags[0]?.tMs}`);
  // Relative fixture tMs still anchors to baseVirtualNowMs
  rp.diag.loadTapeObject({
    schema: TAPE_SCHEMA,
    frames: [
      { index: 0, tMs: 0, dtMs: 0, timeline: { id: 'c-rel', nodes: [] } },
      { index: 1, tMs: 500, dtMs: 500, timeline: { id: 'c-rel', nodes: [] } }
    ]
  }, 'rel-fixture');
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000000, 'relative fixture frame 0 must anchor to baseVirtualNowMs');
  rp.diag.seekToFrame(1);
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000500, 'relative fixture frame 1 must add to baseVirtualNowMs');
});

test('9. diag/diag-client.js: pure dtMs tapes keep frame 0 anchored at baseVirtualNowMs without adding dtMs', () => {
  const rp = createDiagSandbox('?replay=1');
  // Scenario A: frame 0 omits dtMs
  rp.diag.loadTapeObject({
    schema: TAPE_SCHEMA,
    frames: [
      { index: 0, timeline: { id: 'c-dt-a', nodes: [] } },
      { index: 1, dtMs: 420, timeline: { id: 'c-dt-a', nodes: [] } }
    ]
  }, 'dt-default');
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000000, 'loadTapeObject frame 0 without tMs/dtMs must stay at baseVirtualNowMs');
  rp.diag.seekToFrame(0);
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000000, 'seekToFrame(0) without tMs/dtMs must stay at baseVirtualNowMs');
  rp.diag.seekToFrame(1);
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000420, 'seekToFrame(1) must advance by frame 1 dtMs (420)');

  // Scenario B: frame 0 carries non-zero dtMs: 600
  rp.diag.loadTapeObject({
    schema: TAPE_SCHEMA,
    frames: [
      { index: 0, dtMs: 600, timeline: { id: 'c-dt-b', nodes: [] } },
      { index: 1, dtMs: 350, timeline: { id: 'c-dt-b', nodes: [] } }
    ]
  }, 'dt-nonzero-f0');
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000000, 'loadTapeObject frame 0 with dtMs=600 must still stay at baseVirtualNowMs');
  rp.diag.seekToFrame(0);
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000000, 'seekToFrame(0) with dtMs=600 must still stay at baseVirtualNowMs');
  rp.diag.seekToFrame(1);
  assert.equal(rp.diag.getVirtualNowMs(), 1700000000350, 'seekToFrame(1) must advance by frame 1 dtMs (350)');
});
