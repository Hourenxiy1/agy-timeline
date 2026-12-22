import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { parseConversationTimeline, listRecentConversations, loadLedgers } from '../parser.mjs';
import { applyBranchLedgerAccounting } from '../parser/branches.mjs';
import {
  classifyBranchTool as nudgeClassifyBranchTool,
  NON_LOCAL_KNOWN_SCRIPTS as NUDGE_NON_LOCAL_KNOWN_SCRIPTS
} from '../hooks/timeline-nudge.mjs';
import { ROOT_DIR, createAppTestSandbox, createV546FlowHarness } from './helpers.mjs';

test('parser.mjs V5.2 populates timestampMs, endTimestampMs, dispatchStepIndex, completedStepIndex, startMs, and completedMs', () => {
  const tmpBrain = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v52-parser-'));
  try {
    const convId = 'conv_v52_parser_0001';
    const subDone = 'sub_done_11111111';
    const subRun = 'sub_run_22222222';
    const logDir = path.join(tmpBrain, convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });

    const lines = [
      {
        type: 'USER_INPUT',
        step_index: 1,
        created_at: '2026-12-16T10:00:00.000Z',
        content: 'First question about module layout'
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 2,
        created_at: '2026-12-16T10:00:15.000Z',
        model: 'Gemini 4 Neon',
        content: 'Should we split the timeline layout into modular layers?',
        tool_calls: []
      },
      {
        type: 'USER_INPUT',
        step_index: 3,
        created_at: '2026-12-16T10:01:00.000Z',
        content: 'Yes, proceed with modular split'
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 4,
        created_at: '2026-12-16T10:01:10.000Z',
        model: 'Gemini 4 Neon',
        content: '',
        tool_calls: [{ name: 'read_file', args: { Path: 'd:/project/a.js' } }]
      },
      {
        type: 'GENERIC',
        step_index: 5,
        created_at: '2026-12-16T10:01:11.000Z',
        content: 'Created At: 2026-12-16T10:01:10.000Z\nCompleted At: 2026-12-16T10:01:11.000Z\nShowing lines 1-20'
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 6,
        created_at: '2026-12-16T10:02:00.000Z',
        model: 'Gemini 4 Neon',
        content: 'Dispatching parallel checks',
        tool_calls: [
          { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Code Scout', Model: 'flash', Prompt: 'Inspect module A' } },
          { name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Style Scout', Model: 'flash', Prompt: 'Inspect module B' } },
          { name: 'run_command', args: { CommandLine: 'python -X utf8 C:/tools/astra_peer_review.py --reviewer astra --round 1', toolSummary: 'Run peer check' } }
        ]
      },
      {
        type: 'GENERIC',
        step_index: 7,
        created_at: '2026-12-16T10:02:00.200Z',
        content: `Created At: 2026-12-16T10:02:00.000Z\nCompleted At: 2026-12-16T10:02:00.200Z\n{"conversationId": "${subDone}"}`
      },
      {
        type: 'GENERIC',
        step_index: 8,
        created_at: '2026-12-16T10:02:00.300Z',
        content: `Created At: 2026-12-16T10:02:00.100Z\nCompleted At: 2026-12-16T10:02:00.300Z\n{"conversationId": "${subRun}"}`
      },
      {
        type: 'GENERIC',
        step_index: 9,
        created_at: '2026-12-16T10:02:05.000Z',
        content: 'Created At: 2026-12-16T10:02:01.000Z\nCompleted At: 2026-12-16T10:02:05.000Z\nCommand exited with code 0.\nVERDICT: APPROVE'
      },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 10,
        created_at: '2026-12-16T10:02:10.000Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-16T10:02:10.000Z sender=${subDone} content=Module A check completed cleanly.\n</SYSTEM_MESSAGE>`
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 11,
        created_at: '2026-12-16T10:02:20.000Z',
        model: 'Gemini 4 Neon',
        content: 'Wrap-up summary after callback',
        tool_calls: []
      }
    ];
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');

    const tl = parseConversationTimeline(convId, {
      brainDir: tmpBrain,
      lineage: { entries: {}, childrenMap: new Map() },
      ledgers: [],
      summaries: new Map()
    });

    const dlgNode = tl.nodes.find((n) => n.kind === 'dialogue_group');
    const noiseNode = tl.nodes.find((n) => n.kind === 'noise_group');
    const dispatchNode = tl.nodes.find((n) => n.kind === 'planner' && (n.branches || []).length === 3);
    const wrapNode = tl.nodes.find((n) => n.kind === 'planner' && n.stepIndex === 11);

    assert.ok(dlgNode, 'dialogue_group must be produced');
    assert.equal(Number.isFinite(dlgNode.timestampMs), true);
    assert.equal(Number.isFinite(dlgNode.endTimestampMs), true);
    assert.ok(dlgNode.endTimestampMs >= dlgNode.timestampMs);

    assert.ok(noiseNode, 'noise_group must be produced');
    assert.equal(Number.isFinite(noiseNode.timestampMs), true);

    assert.ok(dispatchNode, 'dispatch planner node must exist');
    assert.equal(Number.isFinite(dispatchNode.timestampMs), true);
    assert.ok(wrapNode && Number.isFinite(wrapNode.timestampMs), 'final planner node must have finite timestampMs');

    const [brAsyncDone, brAsyncRun, brSyncDone] = dispatchNode.branches;
    assert.equal(brAsyncDone.status, 'ok');
    assert.equal(brAsyncDone.dispatchStepIndex, 6);
    assert.equal(brAsyncDone.completedStepIndex, 10);
    assert.equal(brAsyncDone.startMs, Date.parse('2026-12-16T10:02:00.000Z'));
    assert.equal(brAsyncDone.completedMs, Date.parse('2026-12-16T10:02:10.000Z'));

    assert.equal(brSyncDone.status, 'ok');
    assert.equal(brSyncDone.dispatchStepIndex, 6);
    assert.equal(brSyncDone.completedStepIndex, 9);
    assert.equal(brSyncDone.startMs, Date.parse('2026-12-16T10:02:00.000Z'));
    assert.equal(brSyncDone.completedMs, Date.parse('2026-12-16T10:02:05.000Z'));

    assert.equal(brAsyncRun.status, 'running');
    assert.equal(brAsyncRun.dispatchStepIndex, 6);
    assert.equal(brAsyncRun.completedStepIndex, null);
    assert.equal(brAsyncRun.completedMs, null);
    assert.equal(Number.isFinite(brAsyncRun.startMs), true);
  } finally {
    fs.rmSync(tmpBrain, { recursive: true, force: true });
  }
});

test('V5.2 review regressions: null callback stepIndex, slot-first wave merge, and exact Bezier halo intersection', async () => {
  // 1. parser.mjs: async bg task completion without numeric stepIndex keeps completedStepIndex=null
  const tmpBrain = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v52-r2-'));
  try {
    const convId = 'conv_v52_r2_0001';
    const taskId = `${convId}/task-5`;
    const logDir = path.join(tmpBrain, convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const steps = [
      { type: 'USER_INPUT', step_index: 5, created_at: '2026-12-16T12:00:00.000Z', content: 'Run check' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 10,
        created_at: '2026-12-16T12:00:01.000Z',
        model: 'Gemini 4 Neon',
        content: 'Start bg task',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'python -X utf8 C:/tools/astra_peer_review.py --reviewer astra --round 1', toolSummary: 'Bg review' } }]
      },
      {
        type: 'GENERIC',
        step_index: 11,
        created_at: '2026-12-16T12:00:02.000Z',
        status: 'RUNNING',
        content: `Created At: 2026-12-16T12:00:01.000Z\nTool is running as a background task with task id: ${taskId}`
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 15,
        created_at: '2026-12-16T12:00:10.000Z',
        model: 'Gemini 4 Neon',
        content: 'Intermediate planner step',
        tool_calls: []
      },
      {
        type: 'SYSTEM_MESSAGE',
        created_at: '2026-12-16T12:00:20.000Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-16T12:00:20.000Z sender=${taskId} content=Task id "${taskId}" finished with result:\nCommand exited with code 0.\nVERDICT: APPROVE\n</SYSTEM_MESSAGE>`
      }
    ];
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');
    const tl = parseConversationTimeline(convId, {
      brainDir: tmpBrain,
      lineage: { entries: {}, childrenMap: new Map() },
      ledgers: [],
      summaries: new Map()
    });
    const br = tl.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
    assert.ok(br, 'async bg branch must exist');
    assert.equal(br.status, 'ok');
    assert.equal(br.completedStepIndex, null, 'missing callback step_index must stay null rather than falling back to array or dispatch step');
    assert.equal(br.completedMs, Date.parse('2026-12-16T12:00:20.000Z'));
  } finally {
    fs.rmSync(tmpBrain, { recursive: true, force: true });
  }

  // 2. buildTrueTimelinePlan: targetSlot-first merge ordering even with skewed completedMs vs completedStepIndex
  const skewTimeline = {
    id: 'conv_v52_skew_0002',
    title: 'Slot-first merge check',
    summary: { rounds: 2, branches: 2, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
    lineage: [],
    nodes: [
      {
        id: 'p_wave',
        kind: 'planner',
        stepIndex: 10,
        timestamp: '10:00:00',
        timestampMs: 5000,
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          {
            id: 'br_slot1_skew',
            lane: 'subagent',
            providerLabel: 'Worker 1 · Flash',
            modeTag: 'invoke_subagent',
            status: 'ok',
            statusLabel: '已完成',
            durationSec: 3,
            dispatchStepIndex: 10,
            completedStepIndex: null,
            startMs: 5000,
            completedMs: 8000,
            briefSummary: 'Slot 1 branch (no stepIndex, earlier ts than p_mid)'
          },
          {
            id: 'br_slot2_skew',
            lane: 'subagent',
            providerLabel: 'Worker 2 · Flash',
            modeTag: 'invoke_subagent',
            status: 'ok',
            statusLabel: '已完成',
            durationSec: 2,
            dispatchStepIndex: 10,
            completedStepIndex: 15,
            startMs: 5000,
            completedMs: 7000,
            briefSummary: 'Slot 2 branch (step 15 > p_mid step 12, despite skewed ms)'
          }
        ]
      },
      {
        id: 'p_mid',
        kind: 'planner',
        stepIndex: 12,
        timestamp: '10:00:10',
        timestampMs: 10000,
        hasRealText: true,
        conclusion: 'Middle planner between slot 1 and slot 2'
      }
    ]
  };
  const { ids, mockDoc, winListeners } = createAppTestSandbox({
    isDrawer: true,
    innerWidth: 320,
    initialTimelines: [skewTimeline]
  });
  await new Promise((r) => setTimeout(r, 40));
  const skewHtml = ids.get('timelineCanvas').innerHTML;
  const posSlot1 = skewHtml.indexOf('data-branch-id="br_slot1_skew"');
  const posMid = skewHtml.indexOf('data-row-id="p_mid"');
  const posSlot2 = skewHtml.indexOf('data-branch-id="br_slot2_skew"');
  const posMerge = skewHtml.indexOf('data-row-type="merge"');
  assert.ok(posSlot1 > 0 && posSlot1 < posMid && posMid < posSlot2 && posSlot2 < posMerge, 'merge row must be emitted after slot 2 branch');

  // 3. Exact Bezier-rail intersection: bounding-box-only overlap must NOT emit false-positive halo
  mockDoc.body.classList.add('is-drawer-mode');
  const svgChildren = [];
  class MockSvgNode {
    constructor(tag) {
      this.tag = tag;
      this.attrs = {};
      this.children = [];
      this.classList = { add() {}, remove() {} };
      this.style = { setProperty() {} };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    appendChild(ch) { this.children.push(ch); return ch; }
    getTotalLength() { return 40; }
  }
  const graphSvg = ids.get('graphSvg');
  Object.defineProperty(graphSvg, 'innerHTML', { get: () => '', set: () => { svgChildren.length = 0; } });
  graphSvg.appendChild = (ch) => { svgChildren.push(ch); return ch; };
  mockDoc.createElementNS = (_ns, tag) => new MockSvgNode(tag);
  ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 320, right: 320, bottom: 320 });

  const makeBoxEl = (box, dataset = {}, cls = []) => ({
    dataset,
    classList: { contains: (c) => cls.includes(c) },
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
    querySelector: () => null,
    querySelectorAll: () => []
  });
  const forkAnchor = makeBoxEl({ left: 8, top: 20, width: 8, height: 8 });
  const forkRow = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
    rowType: 'fork', parentId: 'w_bbox', rowId: 'w_bbox', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
  }, ['tl-row', 'tl-fork-row']);
  forkRow.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchor : null);

  // br_inner (tx=30, blocked at cy=32 -> rail y in [28..32]) overlaps brOuter fan-out bbox [24..50],
  // while brOuter crosses x=30 at y~37.6 (outside [28..32]) -> must emit 0 halos
  const innerAvatar = makeBoxEl({ left: 20, top: 22, width: 20, height: 20 });
  const innerCard = makeBoxEl({ left: 96, top: 20, width: 200, height: 24 });
  const brInner = makeBoxEl({ left: 0, top: 20, width: 320, height: 24 }, {
    rowType: 'branch', parentId: 'w_bbox', branchId: 'br_inner_bbox', laneIndex: '0', status: 'blocked', color: '#EF4444', lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  brInner.querySelector = (sel) => (sel.includes('branch-blocked-anchor') ? innerAvatar : (sel.includes('branch-card') ? innerCard : null));

  const outerAvatar = makeBoxEl({ left: 36, top: 52, width: 20, height: 20 });
  const outerCard = makeBoxEl({ left: 96, top: 50, width: 200, height: 54 });
  const brOuter = makeBoxEl({ left: 0, top: 50, width: 320, height: 54 }, {
    rowType: 'branch', parentId: 'w_bbox', branchId: 'br_outer_bbox', laneIndex: '1', status: 'running', color: '#10B981', lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  brOuter.querySelector = (sel) => (sel.includes('branch-node-avatar') ? outerAvatar : (sel.includes('branch-card') ? outerCard : null));

  ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, brInner, brOuter] : []);
  for (const fn of winListeners.get('resize') || []) fn();

  const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
  const haloGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-halo-group');
  const allHalos = [];
  const collectHalos = (node) => {
    if (node.attrs?.class === 'svg-curve-halo') allHalos.push(node);
    for (const c of node.children || []) collectHalos(c);
  };
  collectHalos(haloGroup);
  assert.equal(allHalos.length, 0, 'bounding-box overlap without true Bezier-rail intersection must emit 0 halos');

  // 4. Folding must pick branches by bucket-first compareWaveRenderOrder (5-branch -> 4+1 keeps all 4 Google colors & slot-1 branches ahead of skewed slot-2 branch)
  const foldSkewTimeline = {
    id: 'conv_v52_fold_skew_0004',
    title: 'Fold bucket-first check',
    summary: { rounds: 2, branches: 5, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
    lineage: [],
    nodes: [
      {
        id: 'p_fold',
        kind: 'planner',
        stepIndex: 10,
        timestamp: '10:00:00',
        timestampMs: 5000,
        hasRealText: false,
        conclusion: '调度了 5 路并发协作',
        branches: [
          { id: 'br_s1_a', lane: 'subagent', providerLabel: 'W1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 3, dispatchStepIndex: 10, completedStepIndex: null, startMs: 5000, completedMs: 8000, briefSummary: 'slot1 a' },
          { id: 'br_s1_b', lane: 'subagent', providerLabel: 'W2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 3.1, dispatchStepIndex: 10, completedStepIndex: null, startMs: 5000, completedMs: 8100, briefSummary: 'slot1 b' },
          { id: 'br_s1_c', lane: 'subagent', providerLabel: 'W3 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 3.2, dispatchStepIndex: 10, completedStepIndex: null, startMs: 5000, completedMs: 8200, briefSummary: 'slot1 c' },
          { id: 'br_s1_d', lane: 'subagent', providerLabel: 'W4 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 3.3, dispatchStepIndex: 10, completedStepIndex: null, startMs: 5000, completedMs: 8300, briefSummary: 'slot1 d' },
          { id: 'br_slot2_fold', lane: 'subagent', providerLabel: 'W5 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, dispatchStepIndex: 10, completedStepIndex: 15, startMs: 5000, completedMs: 7000, briefSummary: 'slot2 skewed' }
        ]
      },
      { id: 'p_mid_fold', kind: 'planner', stepIndex: 12, timestamp: '10:00:10', timestampMs: 10000, hasRealText: true, conclusion: 'Middle planner' }
    ]
  };
  const foldBox = createAppTestSandbox({ isDrawer: true, innerWidth: 320, initialTimelines: [foldSkewTimeline] });
  await new Promise((r) => setTimeout(r, 30));
  const foldHtml = foldBox.ids.get('timelineCanvas').innerHTML;
  assert.match(foldHtml, /data-branch-id="br_s1_a"/);
  assert.match(foldHtml, /data-branch-id="br_s1_b"/);
  assert.match(foldHtml, /data-branch-id="br_s1_c"/);
  assert.match(foldHtml, /data-branch-id="br_s1_d"/);
  assert.match(foldHtml, /--subagent-lane-0/);
  assert.match(foldHtml, /--subagent-lane-1/);
  assert.match(foldHtml, /--subagent-lane-2/);
  assert.match(foldHtml, /--subagent-lane-3/);
  assert.match(foldHtml, /data-bundle-row="true"[^>]*data-lane-index="4"[^>]*data-hidden-count="1"[^>]*--branch-x:96px/);
  assert.match(foldHtml, /data-row-type="bundle"[^>]*--row-gutter-w:118px/);
  assert.doesNotMatch(foldHtml, /data-branch-id="br_slot2_fold"/, 'default 4+1 fold must prioritize slot-1 branches over slot-2 skewed branch');

  // Expand bundle & toggle defaultFoldConcurrent using local querySelectorAll hook on canvasEl
  const canvasEl = foldBox.ids.get('timelineCanvas');
  let bundleActionCards = [];
  canvasEl.querySelectorAll = (sel) => {
    if (sel !== '[data-action]') return [];
    bundleActionCards = [];
    for (const m of canvasEl.innerHTML.matchAll(/data-action="toggle-bundle"\s+data-bundle-id="([^"]+)"/g)) {
      const cardListeners = new Map();
      bundleActionCards.push({
        dataset: { action: 'toggle-bundle', bundleId: m[1] },
        addEventListener: (t, fn) => {
          if (!cardListeners.has(t)) cardListeners.set(t, []);
          cardListeners.get(t).push(fn);
        },
        _listeners: cardListeners
      });
    }
    return bundleActionCards;
  };

  // Toggle defaultFoldConcurrent ON -> 1 visible + bundle on free lane 1 (compact gutter)
  const dspFoldAllBtn = foldBox.ids.get('dspFoldAllBtn');
  for (const fn of dspFoldAllBtn._listeners.get('click') || []) fn();
  const compactFoldHtml = canvasEl.innerHTML;
  assert.match(compactFoldHtml, /data-bundle-row="true"[^>]*data-lane-index="1"[^>]*data-hidden-count="4"/);

  // Toggle defaultFoldConcurrent OFF -> re-binds [data-action] cards, then click bundle to expand all 5 branches
  for (const fn of dspFoldAllBtn._listeners.get('click') || []) fn();
  assert.equal(bundleActionCards.length, 1);
  for (const fn of bundleActionCards[0]._listeners.get('click') || []) {
    fn({ target: { closest: () => null } });
  }
  const expandedFoldHtml = canvasEl.innerHTML;
  assert.match(expandedFoldHtml, /data-branch-id="br_slot2_fold"/);
  assert.match(expandedFoldHtml, /收起其余 1 路并发分支/);

  // 5. Missing step_index on multiple PLANNER_RESPONSE steps must generate unique branch IDs without "undefined"
  const tmpNoStep = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v52-nostep-'));
  try {
    const convId = 'conv_v52_nostep_01';
    const logDir = path.join(tmpNoStep, convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const rawSteps = [
      { type: 'USER_INPUT', step_index: 1, created_at: '2026-12-16T12:10:00.000Z', content: 'Check missing step_index' },
      {
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-16T12:10:01.000Z',
        model: 'Gemini 4 Neon',
        content: 'First no-step dispatch',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'python -X utf8 C:/tools/astra_peer_review.py --reviewer astra --round 1', toolSummary: 'Review 1' } }]
      },
      {
        type: 'GENERIC',
        created_at: '2026-12-16T12:10:02.000Z',
        content: 'Created At: 2026-12-16T12:10:01.000Z\nCompleted At: 2026-12-16T12:10:02.000Z\nCommand exited with code 0.\nVERDICT: APPROVE'
      },
      {
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-16T12:10:05.000Z',
        model: 'Gemini 4 Neon',
        content: 'Second no-step dispatch',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'python -X utf8 C:/tools/astra_peer_review.py --reviewer astra --round 2', toolSummary: 'Review 2' } }]
      },
      {
        type: 'GENERIC',
        created_at: '2026-12-16T12:10:06.000Z',
        content: 'Created At: 2026-12-16T12:10:05.000Z\nCompleted At: 2026-12-16T12:10:06.000Z\nCommand exited with code 0.\nVERDICT: APPROVE'
      }
    ];
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), rawSteps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');
    const noStepTl = parseConversationTimeline(convId, {
      brainDir: tmpNoStep,
      lineage: { entries: {}, childrenMap: new Map() },
      ledgers: [],
      summaries: new Map()
    });
    const branchIds = noStepTl.nodes.flatMap((n) => (n.branches || []).map((b) => b.id));
    assert.equal(branchIds.length, 2);
    for (const bid of branchIds) {
      assert.doesNotMatch(bid, /undefined/, `branch id must not contain undefined: ${bid}`);
    }
    assert.notEqual(branchIds[0], branchIds[1], 'branches from distinct step_index-less planners must have unique IDs');
  } finally {
    fs.rmSync(tmpNoStep, { recursive: true, force: true });
  }
});

test('V5.4 wrapped external API script detection, VERIFY FAIL accounting, negative guards, and batch affinity', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v54-wrapped-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    const scriptsDir = path.join(tmpRoot, 'scripts');
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(apiDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    // Wrapper A: direct subprocess wrapper calling gemini_offload.py
    const wrapperA = path.join(scriptsDir, 'run_batch_wrapped.py');
    fs.writeFileSync(
      wrapperA,
      [
        'import argparse, subprocess',
        'def run_job():',
        '    p = argparse.ArgumentParser()',
        '    p.add_argument("--model", default="gemini-4-hydrogen")',
        '    p.add_argument("--tier", choices=("flex", "standard"), default="flex")',
        '    cmd = ["python", "C:/cfg/scripts/gemini_offload.py", "text"]',
        '    return subprocess.run(cmd, capture_output=True)',
        ''
      ].join('\n'),
      'utf8'
    );

    // Wrapper B: 1-layer sibling import helper
    const helperB = path.join(scriptsDir, 'api_helper.py');
    fs.writeFileSync(
      helperB,
      [
        'import subprocess',
        'def invoke_offload():',
        '    subprocess.run(["python", "gemini_offload.py", "text"])',
        ''
      ].join('\n'),
      'utf8'
    );
    const wrapperB = path.join(scriptsDir, 'run_via_helper.py');
    fs.writeFileSync(
      wrapperB,
      [
        'from api_helper import invoke_offload',
        'def main():',
        '    invoke_offload()',
        ''
      ].join('\n'),
      'utf8'
    );

    // Negative 3: import-only managed module without invoking any function/method (even in strings/comments)
    const importOnlyScript = path.join(scriptsDir, 'import_only.py');
    fs.writeFileSync(
      importOnlyScript,
      [
        'import gemini_offload',
        'from relay_coder import run_task',
        'print("gemini_offload.run() fake string call") # gemini_offload.ask()',
        ''
      ].join('\n'),
      'utf8'
    );

    // Negative 4: imports sibling helper without calling it while running unrelated git subprocess
    const unrelatedHelperSubprocScript = path.join(scriptsDir, 'unrelated_helper_subproc.py');
    fs.writeFileSync(
      unrelatedHelperSubprocScript,
      [
        'import subprocess',
        'from api_helper import invoke_offload',
        'subprocess.run(["git", "status"])',
        ''
      ].join('\n'),
      'utf8'
    );

    // Wrapper C: wrapped direct API client (gpt_relay_client.py) with default flex tier
    const wrappedDirectScript = path.join(scriptsDir, 'run_direct_wrapped.py');
    fs.writeFileSync(
      wrappedDirectScript,
      [
        'import argparse, subprocess',
        'def main():',
        '    p = argparse.ArgumentParser()',
        '    p.add_argument("--tier", default="flex")',
        '    subprocess.run(["python", "gpt_relay_client.py", "ask"])',
        ''
      ].join('\n'),
      'utf8'
    );

    // Negative 1: mentions gemini_offload.py in comment/string without execution signal
    const docOnlyScript = path.join(scriptsDir, 'doc_only.py');
    fs.writeFileSync(
      docOnlyScript,
      [
        '# calls gemini_offload.py in theory',
        'NOTE = "see gemini_offload.py for usage"',
        'print(NOTE)',
        ''
      ].join('\n'),
      'utf8'
    );

    // Negative 2: uses subprocess.run without any managed external API script
    const plainSubprocScript = path.join(scriptsDir, 'plain_tool.py');
    fs.writeFileSync(
      plainSubprocScript,
      [
        'import subprocess',
        'subprocess.run(["git", "status"])',
        ''
      ].join('\n'),
      'utf8'
    );

    // Ledger with 1s concurrent C15 & C16 + [agy-timeline-summary] noise
    fs.writeFileSync(
      path.join(apiDir, 'usage_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'sum_noise_1',
          ts: '2026-12-16T23:39:16+08:00',
          provider: 'gemini',
          source: 'gemini_offload',
          task: 'ask',
          model: 'gemini-3.5-flash-lite',
          tier: 'standard',
          note: '[agy-timeline-summary]',
          cost_usd: 0.0003,
          input_tokens: 500,
          output_tokens: 40
        }),
        JSON.stringify({
          id: 'c16_rec',
          ts: '2026-12-16T23:39:15+08:00',
          provider: 'gemini',
          source: 'gemini_offload',
          task: 'text',
          model: 'gemini-4-hydrogen',
          tier: 'standard',
          note: '文明7批次C16初稿',
          output_file: 'D:\\work\\raw_dumps\\civ_c16\\_api_drafts',
          cost_usd: 0.693077,
          input_tokens: 90000,
          output_tokens: 12000
        }),
        JSON.stringify({
          id: 'c15_rec',
          ts: '2026-12-16T23:39:16+08:00',
          provider: 'gemini',
          source: 'gemini_offload',
          task: 'text',
          model: 'gemini-4-hydrogen',
          tier: 'standard',
          note: '文明7批次C15初稿',
          output_file: 'D:\\work\\raw_dumps\\civ_c15\\_api_drafts',
          cost_usd: 0.672538,
          input_tokens: 88000,
          output_tokens: 11500
        })
      ].join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(apiDir, 'gpt_relay_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'relay_direct_1',
          ts: '2026-12-16T23:45:05+08:00',
          provider: 'gpt_relay',
          source: 'gpt_relay_client',
          model: 'gpt-6.3-astra',
          tier: 'standard',
          note: '直连共享批次C20',
          cost_cny: 0.42,
          input_tokens: 1200,
          output_tokens: 300
        })
      ].join('\n') + '\n',
      'utf8'
    );

    const makeRunStep = (idx, ts, cmd, body, status = 'DONE', toolSummary = `cmd_${idx}`) => [
      {
        type: 'PLANNER_RESPONSE',
        step_index: idx,
        created_at: ts,
        model: 'gemini-4-neon',
        tool_calls: [{ id: `tc_${idx}`, name: 'run_command', args: { CommandLine: cmd, toolSummary } }]
      },
      {
        type: 'GENERIC',
        step_index: idx + 1,
        created_at: ts,
        status,
        content: `Created At: ${ts}\nCompleted At: ${ts}\n${body}`
      }
    ];

    const convC15 = 'conv_c15_wrapped_01';
    const convC16 = 'conv_c16_wrapped_02';
    const convSubParent = 'conv_sub_parent_03';
    const convSubChild = 'conv_sub_child_04';
    const convDirectCompete = 'conv_dir_compete_05';
    const convQuotedOutDir = 'conv_quoted_out_06';
    for (const cid of [convC15, convC16, convSubParent, convSubChild, convDirectCompete, convQuotedOutDir]) {
      fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
    }

    // C15: dry-run (skip), C15 VERIFY FAIL exit 1 with noisy toolSummary mentioning 批次C16 (must still lock onto C15!), wrapper exit 3, 1-layer import, 4 negative scripts (incl. string/comment fake call & unrelated helper subproc)
    fs.writeFileSync(
      path.join(brainDir, convC15, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:19:00+08:00', content: '跑 C15 批次' },
        ...makeRunStep(1, '2026-12-16T23:19:05+08:00', `python -X utf8 "${wrapperA}" --batch C15 --dry-run`, 'Command exited with code 0.'),
        ...makeRunStep(3, '2026-12-16T23:39:16+08:00', `python -X utf8 "${wrapperA}" --batch C15 --resume`, 'Command exited with code 1.\nVERIFY FAIL D:\\work\\raw_dumps\\civ_c15\\VERIFY.md', 'DONE', 'Run C15 (对比批次C16)'),
        ...makeRunStep(5, '2026-12-16T23:41:00+08:00', `python -X utf8 "${wrapperA}" --batch C99`, 'Command exited with code 3.\n[ERROR] Gemini 工具链：网络错误'),
        ...makeRunStep(7, '2026-12-16T23:42:00+08:00', `python -X utf8 "${wrapperB}"`, 'Command exited with code 0.\ndone'),
        ...makeRunStep(9, '2026-12-16T23:43:00+08:00', `python -X utf8 "${docOnlyScript}"`, 'Command exited with code 0.'),
        ...makeRunStep(11, '2026-12-16T23:44:00+08:00', `python -X utf8 "${plainSubprocScript}"`, 'Command exited with code 0.'),
        ...makeRunStep(13, '2026-12-16T23:44:30+08:00', `python -X utf8 "${importOnlyScript}"`, 'Command exited with code 0.'),
        ...makeRunStep(15, '2026-12-16T23:44:40+08:00', `python -X utf8 "${unrelatedHelperSubprocScript}"`, 'Command exited with code 0.')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    // Trailing quoted --out-dir "D:\work\civ_C15" with noisy toolSummary mentioning 批次C16 -> must extract c15 & match $0.673
    fs.writeFileSync(
      path.join(brainDir, convQuotedOutDir, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:19:00+08:00', content: '末级引号路径批次测试' },
        ...makeRunStep(1, '2026-12-16T23:39:16+08:00', `python -X utf8 "${wrapperA}" --out-dir "D:\\work\\civ_C15"`, 'Command exited with code 0.\nok', 'DONE', '参考批次C16')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    // Competing direct-API jobs: job A (wrapped direct API with note + batch C20) vs job B (note only, closer in timestamp)
    fs.writeFileSync(
      path.join(brainDir, convDirectCompete, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:44:50+08:00', content: '测试直连并发抢账与档位同步' },
        ...makeRunStep(1, '2026-12-16T23:45:00+08:00', `python -X utf8 "${wrappedDirectScript}" --batch C20 --note "直连共享"`, 'Command exited with code 0.\nok'),
        ...makeRunStep(3, '2026-12-16T23:45:04+08:00', `python -X utf8 "C:/cfg/gpt_relay_client.py" ask --note "直连共享"`, 'Command exited with code 0.\nok')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    // C16: Get-CimInstance inspect + -DryRun (skip) + C16 VERIFY FAIL exit 1 -> matches $0.693 despite 1s adjacency to C15
    fs.writeFileSync(
      path.join(brainDir, convC16, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:19:00+08:00', content: '跑 C16 批次' },
        ...makeRunStep(1, '2026-12-16T23:25:00+08:00', `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*run_batch_wrapped*' }`, 'Command exited with code 0.'),
        ...makeRunStep(3, '2026-12-16T23:26:00+08:00', `python -X utf8 "${wrapperA}" --batch C16 -DryRun`, 'Command exited with code 0.'),
        ...makeRunStep(5, '2026-12-16T23:39:15+08:00', `python -X utf8 "${wrapperA}" --batch C16 --resume`, 'Command exited with code 1.\nVERIFY FAIL D:\\work\\raw_dumps\\civ_c16\\VERIFY.md')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    // Subagent nested wrapped script
    fs.writeFileSync(
      path.join(brainDir, convSubChild, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        ...makeRunStep(0, '2026-12-16T23:42:05+08:00', `python -X utf8 "${wrapperB}"`, 'Command exited with code 0.\ndone')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(brainDir, convSubParent, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:41:50+08:00', content: '派子代理运行' },
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-16T23:42:00+08:00',
          model: 'gemini-4-neon',
          tool_calls: [{ id: 'tc_sub', name: 'invoke_subagent', args: { Role: 'Batch Runner', Prompt: 'run batch' } }]
        },
        {
          type: 'GENERIC',
          step_index: 2,
          created_at: '2026-12-16T23:42:01+08:00',
          status: 'DONE',
          content: `{"conversationId": "${convSubChild}"}`
        },
        {
          type: 'SYSTEM_MESSAGE',
          step_index: 3,
          created_at: '2026-12-16T23:42:10+08:00',
          content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-16T23:42:10+08:00 sender=${convSubChild} content=done\n</SYSTEM_MESSAGE>`
        }
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const parseOpts = {
      brainDir,
      apiDataDir: apiDir,
      lineage: { entries: {}, childrenMap: new Map() },
      summaries: new Map()
    };
    const tlC15 = parseConversationTimeline(convC15, parseOpts);
    const branches15 = tlC15.nodes.flatMap((n) => n.branches || []);
    assert.equal(branches15.length, 3, 'C15 must match C15 VERIFY FAIL, exit 3 wrapper, and 1-layer import (excluding dry-run and 2 negatives)');
    const b15Verify = branches15[0];
    assert.equal(b15Verify.lane, 'offload');
    assert.equal(b15Verify.status, 'warn');
    assert.equal(b15Verify.statusLabel, '分流完成 · 待校验');
    assert.equal(b15Verify.costText, '$0.673');
    assert.match(b15Verify.modeTag, /run_batch_wrapped\.py · standard/);

    const b15Exit3 = branches15[1];
    assert.equal(b15Exit3.status, 'blocked');
    assert.equal(b15Exit3.statusLabel, '分流异常');
    assert.doesNotMatch(b15Exit3.statusLabel, /隐私/);
    assert.equal(b15Exit3.costText, '零外部费用');

    const b15Sibling = branches15[2];
    assert.equal(b15Sibling.lane, 'offload');
    assert.match(b15Sibling.modeTag, /run_via_helper\.py/);

    const tlC16 = parseConversationTimeline(convC16, parseOpts);
    const branches16 = tlC16.nodes.flatMap((n) => n.branches || []);
    assert.equal(branches16.length, 1, 'C16 must exclude Get-CimInstance and -DryRun');
    assert.equal(branches16[0].costText, '$0.693');

    const recent = listRecentConversations(10, { brainDir, lineage: { entries: {}, childrenMap: new Map() }, summaries: new Map() });
    const recC16 = recent.find((r) => r.id === convC16);
    assert.ok(recC16);
    assert.ok(recC16.lanes.includes('offload'));
    assert.equal(recC16.branchCount, 1);

    const tlSub = parseConversationTimeline(convSubParent, parseOpts);
    const subBranch = tlSub.nodes.flatMap((n) => n.branches || []).find((b) => b.lane === 'subagent');
    assert.ok(subBranch?.nestedExternal?.length === 1);
    assert.equal(subBranch.nestedExternal[0].lane, 'offload');

    const tlCompete = parseConversationTimeline(convDirectCompete, parseOpts);
    const competeBranches = tlCompete.nodes.flatMap((n) => n.branches || []);
    assert.equal(competeBranches.length, 2);
    assert.equal(competeBranches[0].costText, '¥0.42', 'higher affinity (batch + note) must win over closer note-only job');
    assert.match(competeBranches[0].modeTag, /run_direct_wrapped\.py · standard/, 'wrapped direct-API must sync tier from ledger');
    assert.equal(competeBranches[0].statusLabel, '分流完成');
    assert.equal(competeBranches[1].costText, '未匹配账本');

    const tlQuoted = parseConversationTimeline(convQuotedOutDir, parseOpts);
    const quotedBranches = tlQuoted.nodes.flatMap((n) => n.branches || []);
    assert.equal(quotedBranches.length, 1);
    assert.equal(quotedBranches[0].costText, '$0.673', 'quoted --out-dir civ_C15 must take precedence over weak summary 批次C16');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('V5.4.1 syntax-check/test guards, self-parser exclusion, and line-anchored VERIFY FAIL', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v541-guards-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    const workDir = path.join(tmpRoot, 'work');
    fs.mkdirSync(apiDir, { recursive: true });
    fs.mkdirSync(workDir, { recursive: true });

    const wrapperA = path.join(workDir, 'run_batch_wrapped.py');
    const testPy = path.join(workDir, 'test_batch.py');
    const standaloneTestPy = path.join(workDir, 'test.py');
    const testMjs = path.join(workDir, 'demo.test.mjs');
    const standaloneTestMjs = path.join(workDir, 'test.mjs');
    const standaloneSpecTs = path.join(workDir, 'spec.js');
    const dashTestMjs = path.join(workDir, 'demo-test.mjs');
    const prefixDashTestMjs = path.join(workDir, 'test-demo.mjs');
    const underTestJs = path.join(workDir, 'demo_test.js');
    fs.writeFileSync(
      wrapperA,
      [
        'import subprocess, argparse',
        'def main():',
        '    p = argparse.ArgumentParser()',
        '    p.add_argument("--batch", default="")',
        '    p.add_argument("--resume", action="store_true")',
        '    subprocess.run(["python", "C:/cfg/scripts/gemini_offload.py", "text"])',
        'if __name__ == "__main__": main()'
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      testPy,
      [
        'import subprocess',
        'def test_call():',
        '    subprocess.run(["python", "gemini_offload.py", "text"])'
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      testMjs,
      [
        'import { spawnSync } from "node:child_process";',
        'spawnSync("python", ["gemini_offload.py", "text"]);'
      ].join('\n'),
      'utf8'
    );
    fs.copyFileSync(testPy, standaloneTestPy);
    fs.copyFileSync(testMjs, standaloneTestMjs);
    fs.copyFileSync(testMjs, standaloneSpecTs);
    fs.copyFileSync(testMjs, dashTestMjs);
    fs.copyFileSync(testMjs, prefixDashTestMjs);
    fs.copyFileSync(testMjs, underTestJs);

    fs.writeFileSync(
      path.join(apiDir, 'usage_ledger.jsonl'),
      JSON.stringify({
        id: 'led_c15_ok',
        ts: '2026-12-16T23:39:16+08:00',
        source: 'gemini_offload',
        model: 'gemini-3.5-pro',
        tier: 'standard',
        cost_usd: 0.673,
        note: '批次C15'
      }) + '\n',
      'utf8'
    );

    const makeRunStep = (idx, ts, cmd, out, status = 'DONE', toolSummary = '') => [
      {
        type: 'PLANNER_RESPONSE',
        step_index: idx,
        created_at: ts,
        model: 'gemini-4-neon',
        tool_calls: [{ id: `tc_${idx}`, name: 'run_command', args: { CommandLine: cmd, Cwd: workDir, toolSummary } }]
      },
      {
        type: 'GENERIC',
        step_index: idx + 1,
        created_at: ts,
        status,
        content: `Created At: ${ts}\nCompleted At: ${ts}\n${out}`
      }
    ];

    const convChecks = 'conv_v541_checks_only';
    const convCompound = 'conv_v541_compound';
    const convMidSentence = 'conv_v541_mid_sentence';
    const convCrossLine = 'conv_v541_cross_line';
    for (const cid of [convChecks, convCompound, convMidSentence, convCrossLine]) {
      fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
    }

    const selfParser = path.join(ROOT_DIR, 'parser.mjs');
    fs.writeFileSync(
      path.join(brainDir, convChecks, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T00:50:00+08:00', content: '跑检查与测试' },
        ...makeRunStep(1, '2026-12-17T00:50:05+08:00', `node --check "${selfParser}"; node --test "${path.join(ROOT_DIR, 'drawer', 'drawer.test.mjs')}"`, 'Command exited with code 0.\n✔ V5.4 wrapped external API script detection, VERIFY FAIL accounting, negative guards, and batch affinity'),
        ...makeRunStep(3, '2026-12-17T00:50:10+08:00', `python -X utf8 -m py_compile "${wrapperA}"`, 'Command exited with code 0.'),
        ...makeRunStep(5, '2026-12-17T00:50:12+08:00', `python -X utf8 -m pytest "${testPy}"`, 'Command exited with code 0.'),
        ...makeRunStep(7, '2026-12-17T00:50:14+08:00', `node "${testMjs}"`, 'Command exited with code 0.'),
        ...makeRunStep(9, '2026-12-17T00:50:15+08:00', `node "${standaloneTestMjs}"; node "${standaloneSpecTs}"; node "${dashTestMjs}"; node "${prefixDashTestMjs}"; node "${underTestJs}"`, 'Command exited with code 0.'),
        ...makeRunStep(11, '2026-12-17T00:50:16+08:00', `python -X utf8 "${testPy}"; python -X utf8 "${standaloneTestPy}"`, 'Command exited with code 0.'),
        ...makeRunStep(13, '2026-12-17T00:50:18+08:00', `node "${selfParser}"`, 'Command exited with code 0.')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(brainDir, convCompound, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:39:00+08:00', content: '先检查再跑批' },
        ...makeRunStep(1, '2026-12-16T23:39:16+08:00', `node --check "${selfParser}"; python -X utf8 "${wrapperA}" --batch C15 --resume`, 'Command exited with code 0.\ndone')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(brainDir, convMidSentence, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:39:00+08:00', content: '句中提及 VERIFY FAIL' },
        ...makeRunStep(1, '2026-12-16T23:39:16+08:00', `python -X utf8 "${wrapperA}" --batch C15 --resume`, 'Command exited with code 0.\npassed test for VERIFY FAIL accounting cleanly')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(brainDir, convCrossLine, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-16T23:39:00+08:00', content: '跨行 VERIFY FAIL 与 REVIEW_READY 负例' },
        ...makeRunStep(1, '2026-12-16T23:39:16+08:00', `python -X utf8 "${wrapperA}" --batch C15 --resume`, 'Command exited with code 0.\nVERIFY\nFAIL\nREVIEW_READY\nD:\\work\\unrelated.md')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const parseOpts = {
      brainDir,
      apiDataDir: apiDir,
      lineage: { entries: {}, childrenMap: new Map() },
      summaries: new Map()
    };

    const tlChecks = parseConversationTimeline(convChecks, parseOpts);
    const checkBranches = tlChecks.nodes.flatMap((n) => n.branches || []);
    assert.equal(checkBranches.length, 0, 'syntax checks, unit test runners, test files, and self parser must yield 0 external branches');

    const tlCompound = parseConversationTimeline(convCompound, parseOpts);
    const compoundBranches = tlCompound.nodes.flatMap((n) => n.branches || []);
    assert.equal(compoundBranches.length, 1, 'compound command must skip --check and still detect trailing wrapperA');
    assert.equal(compoundBranches[0].lane, 'offload');
    assert.equal(compoundBranches[0].costText, '$0.673');

    const tlMid = parseConversationTimeline(convMidSentence, parseOpts);
    const midBranches = tlMid.nodes.flatMap((n) => n.branches || []);
    assert.equal(midBranches.length, 1);
    assert.equal(midBranches[0].status, 'ok', 'VERIFY FAIL mid-sentence must not downgrade exit-0 wrapper to warn');
    assert.equal(midBranches[0].statusLabel, '分流完成');

    const tlCross = parseConversationTimeline(convCrossLine, parseOpts);
    const crossBranches = tlCross.nodes.flatMap((n) => n.branches || []);
    assert.equal(crossBranches.length, 1);
    assert.equal(crossBranches[0].status, 'ok', 'cross-line VERIFY\\nFAIL must not downgrade exit-0 wrapper to warn');
    assert.equal(crossBranches[0].artifactPath, '', 'cross-line REVIEW_READY\\npath must not steal artifactPath');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('V5.4.3 lifecycle closure: system idle/error/canceled, task canceled, server restart, manage_subagents kill & dual-endpoint sync', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v543-lifecycle-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    fs.mkdirSync(apiDir, { recursive: true });
    // Put a decoy ledger record to verify canceled bg task never binds an unrelated ledger entry
    fs.writeFileSync(
      path.join(apiDir, 'gemini_offload_ledger.jsonl'),
      JSON.stringify({
        ts: '2026-12-17T01:46:30+08:00',
        cmd: 'gemini_offload.py text',
        cost_usd: 0.99,
        note: 'decoy'
      }) + '\n',
      'utf8'
    );

    const subIdle1 = '11111111-1111-4111-8111-111111111111';
    const subErr = '22222222-2222-4222-8222-222222222222';
    const subCancel = '33333333-3333-4333-8333-333333333333';
    const subRestart = '44444444-4444-4444-8444-444444444444';
    const subKill = '55555555-5555-4555-8555-555555555555';
    const subBgOnlySurvive = '66666666-6666-4666-8666-666666666666';

    const convLifecycle = 'aaaa1111-1111-4111-8111-aaaaaaaaaaaa';
    const convBgOnly = 'bbbb2222-2222-4222-8222-bbbbbbbbbbbb';
    for (const cid of [convLifecycle, convBgOnly]) {
      fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
    }

    const stepsLifecycle = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T01:40:00Z', content: '测试子代理与后台任务生命周期收口' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-17T01:40:05Z',
        content: '派出 5 路子代理与 2 个后台命令。',
        tool_calls: [
          { id: 'tc1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Idle Worker', Prompt: 'job 1' } },
          { id: 'tc2', name: 'invoke_subagent', args: { TypeName: 'browser', Role: 'Err Worker', Prompt: 'job 2' } },
          { id: 'tc3', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Cancel Worker', Prompt: 'job 3' } },
          { id: 'tc4', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Restart Worker', Prompt: 'job 4' } },
          { id: 'tc5', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Kill Worker', Prompt: 'job 5' } },
          {
            id: 'tc6',
            name: 'run_command',
            args: { CommandLine: 'python -X utf8 gemini_offload.py text a.txt', toolSummary: 'BG cancel task' }
          },
          {
            id: 'tc7',
            name: 'run_command',
            args: { CommandLine: 'python -X utf8 astra_peer_review.py --reviewer astra', toolSummary: 'BG restart task' }
          }
        ]
      },
      { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-17T01:40:06Z', content: `Created the following subagent:\n{"conversationId": "${subIdle1}"}` },
      { type: 'GENERIC', step_index: 3, status: 'DONE', created_at: '2026-12-17T01:40:07Z', content: `Created the following subagent:\n{"conversationId": "${subErr}"}` },
      { type: 'GENERIC', step_index: 4, status: 'DONE', created_at: '2026-12-17T01:40:08Z', content: `Created the following subagent:\n{"conversationId": "${subCancel}"}` },
      { type: 'GENERIC', step_index: 5, status: 'DONE', created_at: '2026-12-17T01:40:09Z', content: `Created the following subagent:\n{"conversationId": "${subRestart}"}` },
      { type: 'GENERIC', step_index: 6, status: 'DONE', created_at: '2026-12-17T01:40:10Z', content: `Created the following subagent:\n{"conversationId": "${subKill}"}` },
      {
        type: 'GENERIC',
        step_index: 7,
        status: 'RUNNING',
        created_at: '2026-12-17T01:40:11Z',
        content: `Created At: 2026-12-17T01:40:11Z\nTool is running as a background task with task id: ${convLifecycle}/task-7`
      },
      {
        type: 'GENERIC',
        step_index: 8,
        status: 'RUNNING',
        created_at: '2026-12-17T01:40:12Z',
        content: `Created At: 2026-12-17T01:40:12Z\nTool is running as a background task with task id: ${convLifecycle}/task-8`
      },
      // Negative guards: must NOT settle subErr or task-8
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 9,
        created_at: '2026-12-17T01:40:20Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:40:20Z sender=system priority=MESSAGE_PRIORITY_LOW content=[BROWSER_HOST_FACTS subagent=${subErr}] Host-observed facts. visited_origins: https://example.com\n</SYSTEM_MESSAGE>`
      },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 10,
        created_at: '2026-12-17T01:44:12Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:44:12Z sender=${convLifecycle}/task-8 priority=MESSAGE_PRIORITY_HIGH content=Background command is still running after 240s: python ...\n</SYSTEM_MESSAGE>`
      },
      // Idle Round 1 completion
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 11,
        created_at: '2026-12-17T01:41:05Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:41:05Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Subagent ${subIdle1} has gone idle. This was the subagent's most recent response: 第一轮全部完成。\n</SYSTEM_MESSAGE>`
      },
      // Error subagent
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 12,
        created_at: '2026-12-17T01:41:15Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:41:15Z sender=system priority=MESSAGE_PRIORITY_HIGH content=The subagent Err Worker (browser) with id "${subErr}" encountered an error and has either stopped or failed to start execution: RESOURCE_EXHAUSTED (code 429)\n</SYSTEM_MESSAGE>`
      },
      // Canceled subagent
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 13,
        created_at: '2026-12-17T01:41:25Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:41:25Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Subagent "${subCancel}" has been explicitly canceled by the user and will be idle until you send a message to it directly.\n</SYSTEM_MESSAGE>`
      },
      // Canceled bg task-7
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 14,
        created_at: '2026-12-17T01:41:35Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:41:35Z sender=${convLifecycle}/task-7 priority=MESSAGE_PRIORITY_LOW content=Task id "${convLifecycle}/task-7" was canceled with result:\nTool execution was canceled\nLog: file:///C:/tmp/task-7.log\n</SYSTEM_MESSAGE>`
      },
      // Server restart interrupts subRestart (before its Round 2 revival) and task-8
      {
        type: 'PLANNER_RESPONSE',
        step_index: 15,
        created_at: '2026-12-17T01:42:00Z',
        content: '手动终止第 5 路。',
        tool_calls: [
          { id: 'tc_kill', name: 'manage_subagents', args: { Action: 'kill', ConversationIds: [subKill] } }
        ]
      },
      { type: 'GENERIC', step_index: 16, status: 'DONE', created_at: '2026-12-17T01:42:01Z', content: 'Killed subagent.' },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 17,
        created_at: '2026-12-17T01:45:00Z',
        content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:45:00Z sender=system priority=MESSAGE_PRIORITY_HIGH content=[Notice] All your subagents and background tasks have been stopped due to server restart. If you want a subagent to continue working, it needs to be revived by sending it a new message.\n</SYSTEM_MESSAGE>'
      },
      // Round 2 send_message to subIdle1 (goes idle) & subRestart (revived and finishes)
      {
        type: 'PLANNER_RESPONSE',
        step_index: 18,
        created_at: '2026-12-17T01:45:10Z',
        content: '追问第 1 路与复活第 4 路。',
        tool_calls: [
          { id: 'tc8', name: 'send_message', args: { Recipient: subIdle1, Message: '请补充校验' } },
          { id: 'tc9', name: 'send_message', args: { Recipient: subRestart, Message: '继续完成' } }
        ]
      },
      { type: 'GENERIC', step_index: 19, status: 'DONE', created_at: '2026-12-17T01:45:11Z', content: 'Message sent.' },
      { type: 'GENERIC', step_index: 20, status: 'DONE', created_at: '2026-12-17T01:45:11Z', content: 'Message sent.' },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 21,
        created_at: '2026-12-17T01:45:40Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:45:40Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Subagent ${subIdle1} has gone idle. This was the subagent's most recent response: 第 2 轮校验已通过。\n</SYSTEM_MESSAGE>`
      },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 22,
        created_at: '2026-12-17T01:46:00Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T01:46:00Z sender=${subRestart} priority=MESSAGE_PRIORITY_HIGH content=复活后第 2 轮已完稿。\n</SYSTEM_MESSAGE>`
      },
      { type: 'PLANNER_RESPONSE', step_index: 23, created_at: '2026-12-17T01:46:05Z', content: '全部处理完毕。' }
    ];

    fs.writeFileSync(
      path.join(brainDir, convLifecycle, '.system_generated', 'logs', 'transcript.jsonl'),
      stepsLifecycle.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    // Second conversation: bg-only restart must NOT interrupt an auto-resumed subagent that reports back after restart
    const stepsBgOnly = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T02:00:00Z', content: '验证仅后台命令重启不误杀子代理' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-17T02:00:05Z',
        content: '派发子代理并启动后台任务。',
        tool_calls: [
          { id: 'b1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Auto Resume Worker', Prompt: 'work' } },
          { id: 'b2', name: 'run_command', args: { CommandLine: 'python -X utf8 gemini_offload.py text b.txt', toolSummary: 'BG job' } }
        ]
      },
      { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-17T02:00:06Z', content: `Created the following subagent:\n{"conversationId": "${subBgOnlySurvive}"}` },
      { type: 'GENERIC', step_index: 3, status: 'RUNNING', created_at: '2026-12-17T02:00:07Z', content: `Tool is running as a background task with task id: ${convBgOnly}/task-3` },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 4,
        created_at: '2026-12-17T02:01:00Z',
        content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T02:01:00Z sender=system priority=MESSAGE_PRIORITY_HIGH content=[Notice] All your background tasks have been stopped due to server restart. Interrupted subagents are being resumed automatically and may report back on their own.\n</SYSTEM_MESSAGE>'
      },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 5,
        created_at: '2026-12-17T02:02:00Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T02:02:00Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Subagent ${subBgOnlySurvive} has gone idle. This was the subagent's most recent response: 自动恢复后顺利完成。\n</SYSTEM_MESSAGE>`
      },
      { type: 'PLANNER_RESPONSE', step_index: 6, created_at: '2026-12-17T02:02:05Z', content: '收到完成。' }
    ];

    fs.writeFileSync(
      path.join(brainDir, convBgOnly, '.system_generated', 'logs', 'transcript.jsonl'),
      stepsBgOnly.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const parseOpts = {
      brainDir,
      apiDataDir: apiDir,
      lineage: { entries: {}, childrenMap: new Map() },
      summaries: new Map()
    };

    const tl = parseConversationTimeline(convLifecycle, parseOpts);
    const branches = tl.nodes.flatMap((n) => n.branches || []);
    assert.equal(branches.filter((b) => b.status === 'running').length, 0, 'no branch may remain running');

    const bIdle1 = branches.find((b) => b.id === 'br-1-0');
    const bErr = branches.find((b) => b.id === 'br-1-1');
    const bCancel = branches.find((b) => b.id === 'br-1-2');
    const bRestartR1 = branches.find((b) => b.id === 'br-1-3');
    const bKill = branches.find((b) => b.id === 'br-1-4');
    const bBgCancel = branches.find((b) => b.id === 'br-1-5');
    const bBgRestart = branches.find((b) => b.id === 'br-1-6');
    const bIdle2 = branches.find((b) => b.id === 'br-18-0');
    const bRestartR2 = branches.find((b) => b.id === 'br-18-1');

    assert.equal(bIdle1?.status, 'ok');
    assert.equal(bIdle1?.statusLabel, '第 1 轮完成');
    assert.match(bIdle1?.result || '', /第一轮全部完成/);

    assert.equal(bErr?.status, 'blocked');
    assert.equal(bErr?.statusLabel, '第 1 轮受阻');
    assert.match(bErr?.result || '', /RESOURCE_EXHAUSTED/);

    assert.equal(bCancel?.status, 'blocked');
    assert.equal(bCancel?.statusLabel, '第 1 轮已取消');

    assert.equal(bRestartR1?.status, 'blocked');
    assert.equal(bRestartR1?.statusLabel, '服务重启中断');
    assert.doesNotMatch(bRestartR1?.result || '', /复活后第 2 轮已完稿/, 'Round 1 must not steal Round 2 callback after server restart');

    assert.equal(bKill?.status, 'blocked');
    assert.equal(bKill?.statusLabel, '已手动终止');

    assert.equal(bBgCancel?.status, 'blocked');
    assert.equal(bBgCancel?.statusLabel, '已取消');
    assert.notEqual(bBgCancel?.costText, '$0.990', 'canceled bg task must not bind decoy ledger cost');

    assert.equal(bBgRestart?.status, 'blocked');
    assert.equal(bBgRestart?.statusLabel, '服务重启中断');

    assert.equal(bIdle2?.status, 'ok');
    assert.equal(bIdle2?.statusLabel, '第 2 轮完成');
    assert.match(bIdle2?.result || '', /第 2 轮校验已通过/);

    assert.equal(bRestartR2?.status, 'ok');
    assert.equal(bRestartR2?.statusLabel, '第 2 轮完成');
    assert.match(bRestartR2?.result || '', /复活后第 2 轮已完稿/);

    const tlBgOnly = parseConversationTimeline(convBgOnly, parseOpts);
    const bgOnlyBranches = tlBgOnly.nodes.flatMap((n) => n.branches || []);
    assert.equal(bgOnlyBranches.find((b) => b.id === 'br-1-0')?.status, 'ok');
    assert.match(bgOnlyBranches.find((b) => b.id === 'br-1-0')?.result || '', /自动恢复后顺利完成/);
    assert.equal(bgOnlyBranches.find((b) => b.id === 'br-1-1')?.status, 'blocked');
    assert.equal(bgOnlyBranches.find((b) => b.id === 'br-1-1')?.statusLabel, '服务重启中断');

    const recent = listRecentConversations(10, parseOpts);
    for (const cid of [convLifecycle, convBgOnly]) {
      const rec = recent.find((r) => r.id === cid);
      assert.ok(rec, `recent list must include ${cid}`);
      assert.equal(rec.runningCount, 0, `${cid} runningCount must be 0`);
      assert.equal(rec.bgRunningCount, 0, `${cid} bgRunningCount must be 0`);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('V5.4.3 review regressions: anchored /task- progress guard, non-DONE kill rejection & truncated transcript_full scan parity', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v543-reg-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    fs.mkdirSync(apiDir, { recursive: true });

    const subMissingGen = '77777777-7777-4777-8777-777777777777';
    const subRunningGen = '88888888-8888-4888-8888-888888888888';
    const subErrorGen = '99999999-9999-4999-8999-999999999999';
    const subTruncKill = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

    const convProgressAndKill = 'cccc3333-3333-4333-8333-cccccccccccc';
    const convTruncKill = 'dddd4444-4444-4444-8444-dddddddddddd';
    for (const cid of [convProgressAndKill, convTruncKill]) {
      fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
    }

    // 1. Progress message echoing "was canceled" / "finished with result:", plus missing / RUNNING / ERROR kill GENERICs
    const stepsProg = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T02:10:00Z', content: '核对边界场景' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-17T02:10:05Z',
        content: '启动 3 个子代理和 2 个后台命令。',
        tool_calls: [
          { id: 'k1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Missing Gen', Prompt: 'p1' } },
          { id: 'k2', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Running Gen', Prompt: 'p2' } },
          { id: 'k3', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Error Gen', Prompt: 'p3' } },
          { id: 'b1', name: 'run_command', args: { CommandLine: 'python -X utf8 gemini_offload.py text c.txt', toolSummary: 'BG echo cancel' } },
          { id: 'b2', name: 'run_command', args: { CommandLine: 'python -X utf8 gemini_offload.py text d.txt', toolSummary: 'BG echo finish' } }
        ]
      },
      { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-17T02:10:06Z', content: `{"conversationId":"${subMissingGen}"}` },
      { type: 'GENERIC', step_index: 3, status: 'DONE', created_at: '2026-12-17T02:10:06Z', content: `{"conversationId":"${subRunningGen}"}` },
      { type: 'GENERIC', step_index: 4, status: 'DONE', created_at: '2026-12-17T02:10:06Z', content: `{"conversationId":"${subErrorGen}"}` },
      { type: 'GENERIC', step_index: 5, status: 'RUNNING', created_at: '2026-12-17T02:10:07Z', content: `Tool is running as a background task with task id: ${convProgressAndKill}/task-5` },
      { type: 'GENERIC', step_index: 6, status: 'RUNNING', created_at: '2026-12-17T02:10:07Z', content: `Tool is running as a background task with task id: ${convProgressAndKill}/task-6` },
      // Progress notices containing deceptive substrings must NOT settle task-5 or task-6
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 7,
        created_at: '2026-12-17T02:14:07Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T02:14:07Z sender=${convProgressAndKill}/task-5 priority=MESSAGE_PRIORITY_HIGH content=Background command is still running after 240s: echo "was canceled"\n</SYSTEM_MESSAGE>`
      },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 8,
        created_at: '2026-12-17T02:14:07Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T02:14:07Z sender=${convProgressAndKill}/task-6 priority=MESSAGE_PRIORITY_HIGH content=Background command is still running after 240s: echo "finished with result:"\n</SYSTEM_MESSAGE>`
      },
      // Non-DONE kill GENERICs: RUNNING, ERROR, and missing GENERIC
      {
        type: 'PLANNER_RESPONSE',
        step_index: 9,
        created_at: '2026-12-17T02:14:20Z',
        content: '尝试终止。',
        tool_calls: [
          { id: 'm1', name: 'manage_subagents', args: { Action: 'kill', ConversationIds: [subRunningGen] } },
          { id: 'm2', name: 'manage_subagents', args: { Action: 'kill', ConversationIds: [subErrorGen] } }
        ]
      },
      { type: 'GENERIC', step_index: 10, status: 'RUNNING', created_at: '2026-12-17T02:14:21Z', content: 'Killing...' },
      { type: 'GENERIC', step_index: 11, status: 'ERROR', error: 'Denied', created_at: '2026-12-17T02:14:21Z', content: 'Error' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 12,
        created_at: '2026-12-17T02:14:30Z',
        content: '再次尝试终止（尚无 GENERIC）。',
        tool_calls: [
          { id: 'm3', name: 'manage_subagents', args: { Action: 'kill', ConversationIds: [subMissingGen] } }
        ]
      }
    ];
    fs.writeFileSync(
      path.join(brainDir, convProgressAndKill, '.system_generated', 'logs', 'transcript.jsonl'),
      stepsProg.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    // 2. Truncated manage_subagents kill stored only in transcript_full.jsonl: both timeline & recent list must agree
    const compactTruncSteps = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T02:15:00Z', content: '截断步骤测试' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-17T02:15:05Z',
        content: '启动子代理。',
        tool_calls: [{ id: 'tk1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Trunc Worker', Prompt: 'work' } }]
      },
      { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-17T02:15:06Z', content: `{"conversationId":"${subTruncKill}"}` },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 3,
        created_at: '2026-12-17T02:15:20Z',
        content: '终止截断参数子代理。',
        truncated_fields: ['tool_calls'],
        tool_calls: [{ id: 'tk2', name: 'manage_subagents', args: { Action: 'kill' } }]
      },
      { type: 'GENERIC', step_index: 4, status: 'DONE', created_at: '2026-12-17T02:15:21Z', content: 'Killed subagent.' }
    ];
    const fullTruncSteps = [
      ...compactTruncSteps.slice(0, 3),
      {
        type: 'PLANNER_RESPONSE',
        step_index: 3,
        created_at: '2026-12-17T02:15:20Z',
        content: '终止截断参数子代理。',
        tool_calls: [{ id: 'tk2', name: 'manage_subagents', args: { Action: 'kill', ConversationIds: [subTruncKill] } }]
      },
      compactTruncSteps[4]
    ];
    fs.writeFileSync(
      path.join(brainDir, convTruncKill, '.system_generated', 'logs', 'transcript.jsonl'),
      compactTruncSteps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(brainDir, convTruncKill, '.system_generated', 'logs', 'transcript_full.jsonl'),
      fullTruncSteps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const parseOpts = {
      brainDir,
      apiDataDir: apiDir,
      lineage: { entries: {}, childrenMap: new Map() },
      summaries: new Map()
    };

    const tlProg = parseConversationTimeline(convProgressAndKill, parseOpts);
    const progBranches = tlProg.nodes.flatMap((n) => n.branches || []);
    assert.equal(progBranches.filter((b) => b.status === 'running').length, 5, 'progress echo & non-DONE/missing kill GENERICs must leave all 5 branches running');

    const tlTrunc = parseConversationTimeline(convTruncKill, parseOpts);
    const truncBranches = tlTrunc.nodes.flatMap((n) => n.branches || []);
    assert.equal(truncBranches.length, 1);
    assert.equal(truncBranches[0].status, 'blocked');
    assert.equal(truncBranches[0].statusLabel, '已手动终止');

    const recent = listRecentConversations(10, parseOpts);
    const recProg = recent.find((r) => r.id === convProgressAndKill);
    const recTrunc = recent.find((r) => r.id === convTruncKill);
    assert.equal(recProg?.runningCount, 5);
    assert.equal(recTrunc?.runningCount, 0, 'scanConversationEntry must recover truncated kill from transcript_full.jsonl');

    // 3. Subagent reply starting with "Task id ... was canceled" must settle subagent as ok without settling task-X
    const subDiag = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    const convDiagReply = 'eeee5555-5555-4555-8555-eeeeeeeeeeee';
    fs.mkdirSync(path.join(brainDir, convDiagReply, '.system_generated', 'logs'), { recursive: true });
    const stepsDiagReply = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T02:16:00Z', content: '子代理诊断回文不劫持后台任务' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-17T02:16:05Z',
        content: '派发子代理与后台任务。',
        tool_calls: [
          { id: 'd1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Diag Worker', Prompt: 'diag' } },
          { id: 'd2', name: 'run_command', args: { CommandLine: 'python -X utf8 gemini_offload.py text e.txt', toolSummary: 'BG alive' } }
        ]
      },
      { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-17T02:16:06Z', content: `{"conversationId":"${subDiag}"}` },
      { type: 'GENERIC', step_index: 3, status: 'RUNNING', created_at: '2026-12-17T02:16:07Z', content: `Tool is running as a background task with task id: ${convDiagReply}/task-3` },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 4,
        created_at: '2026-12-17T02:16:30Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T02:16:30Z sender=${subDiag} priority=MESSAGE_PRIORITY_HIGH content=Task id "${convDiagReply}/task-3" was canceled in dry-run check, diagnostic passed.\n</SYSTEM_MESSAGE>`
      }
    ];
    fs.writeFileSync(
      path.join(brainDir, convDiagReply, '.system_generated', 'logs', 'transcript.jsonl'),
      stepsDiagReply.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    // 4. Mixed tool_calls truncation: compact keeps only [read_file], full has [read_file, manage_subagents kill]
    const subMixedKill = 'cccccccc-dddd-4eee-8fff-111111111111';
    const convMixedTrunc = 'ffff6666-6666-4666-8666-ffffffffffff';
    fs.mkdirSync(path.join(brainDir, convMixedTrunc, '.system_generated', 'logs'), { recursive: true });
    const compactMixedSteps = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T02:17:00Z', content: '混合工具截断测试' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-17T02:17:05Z',
        content: '启动子代理。',
        tool_calls: [{ id: 'mk1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Mixed Trunc Worker', Prompt: 'work' } }]
      },
      { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-17T02:17:06Z', content: `{"conversationId":"${subMixedKill}"}` },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 3,
        created_at: '2026-12-17T02:17:20Z',
        content: '读档并终止子代理。',
        truncated_fields: ['tool_calls'],
        tool_calls: [{ id: 'mk2', name: 'read_file', args: { Path: 'a.txt' } }]
      },
      { type: 'GENERIC', step_index: 4, status: 'DONE', created_at: '2026-12-17T02:17:21Z', content: 'file content' },
      { type: 'GENERIC', step_index: 5, status: 'DONE', created_at: '2026-12-17T02:17:22Z', content: 'Killed subagent.' }
    ];
    const fullMixedSteps = [
      ...compactMixedSteps.slice(0, 3),
      {
        type: 'PLANNER_RESPONSE',
        step_index: 3,
        created_at: '2026-12-17T02:17:20Z',
        content: '读档并终止子代理。',
        tool_calls: [
          { id: 'mk2', name: 'read_file', args: { Path: 'a.txt' } },
          { id: 'mk3', name: 'manage_subagents', args: { Action: 'kill', ConversationIds: [subMixedKill] } }
        ]
      },
      compactMixedSteps[4],
      compactMixedSteps[5]
    ];
    fs.writeFileSync(
      path.join(brainDir, convMixedTrunc, '.system_generated', 'logs', 'transcript.jsonl'),
      compactMixedSteps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(brainDir, convMixedTrunc, '.system_generated', 'logs', 'transcript_full.jsonl'),
      fullMixedSteps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const tlDiag = parseConversationTimeline(convDiagReply, parseOpts);
    const diagBranches = tlDiag.nodes.flatMap((n) => n.branches || []);
    assert.equal(diagBranches.find((b) => b.id === 'br-1-0')?.status, 'ok', 'subagent reply starting with Task id was canceled must stay ok');
    assert.equal(diagBranches.find((b) => b.id === 'br-1-1')?.status, 'running', 'subagent diagnostic text must not settle unrelated task-3');

    const tlMixed = parseConversationTimeline(convMixedTrunc, parseOpts);
    const mixedBranches = tlMixed.nodes.flatMap((n) => n.branches || []);
    assert.equal(mixedBranches.length, 1);
    assert.equal(mixedBranches[0].status, 'blocked');
    assert.equal(mixedBranches[0].statusLabel, '已手动终止');

    const recentAfter = listRecentConversations(10, parseOpts);
    assert.equal(recentAfter.find((r) => r.id === convDiagReply)?.runningCount, 1);
    assert.equal(recentAfter.find((r) => r.id === convMixedTrunc)?.runningCount, 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Claude relay recognition, shared ledger split, multi-API concurrency, hook classification, and frontend identity labels', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-claude-relay-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    const scriptsDir = path.join(tmpRoot, 'scripts');
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(apiDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    // Multi-API wrapped script calling both claude_relay_client.py and minimax_client.py
    const multiEvalScript = path.join(scriptsDir, 'run_multi_eval.py');
    fs.writeFileSync(
      multiEvalScript,
      [
        'import subprocess',
        'def main():',
        '    subprocess.run(["python", "claude_relay_client.py", "ask"])',
        '    subprocess.run(["python", "minimax_client.py", "ask"])',
        ''
      ].join('\n'),
      'utf8'
    );

    const singleMinimaxScript = path.join(scriptsDir, 'run_single_minimax.py');
    fs.writeFileSync(
      singleMinimaxScript,
      [
        'import subprocess',
        'def main():',
        '    subprocess.run(["python", "minimax_client.py", "ask"])',
        ''
      ].join('\n'),
      'utf8'
    );

    // Ledgers: shared gpt_relay_ledger.jsonl (with gpt_relay + claude_relay records) + minimax_ledger.jsonl
    fs.writeFileSync(
      path.join(apiDir, 'gpt_relay_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'gpt_legal_1',
          ts: '2026-12-17T10:01:05+08:00',
          provider: 'gpt_relay',
          source: 'legal_astra_consult',
          api_mode: 'chat',
          model: 'gpt-6.3-astra',
          task: 'legal_logic_consult',
          cost_cny: 0.02,
          input_tokens: 400,
          output_tokens: 120
        }),
        JSON.stringify({
          id: 'claude_chem_1',
          ts: '2026-12-17T10:02:05+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'chem_public_review',
          cost_cny: 0.05,
          input_tokens: 800,
          output_tokens: 200
        }),
        JSON.stringify({
          id: 'claude_legal_1',
          ts: '2026-12-17T10:03:05+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'legal_logic_consult',
          cost_cny: 0.04,
          input_tokens: 600,
          output_tokens: 150
        }),
        JSON.stringify({
          id: 'claude_multi_1',
          ts: '2026-12-17T10:04:05+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'blind_review_eval',
          cost_cny: 0.09,
          input_tokens: 1000,
          output_tokens: 300
        }),
        JSON.stringify({
          id: 'claude_multi_2',
          ts: '2026-12-17T10:04:08+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'blind_review_eval',
          cost_cny: 0.12,
          input_tokens: 1200,
          output_tokens: 400
        }),
        JSON.stringify({
          id: 'claude_partial_1',
          ts: '2026-12-17T10:05:05+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'blind_review_eval',
          cost_cny: 0.11,
          input_tokens: 1100,
          output_tokens: 350
        }),
        // Guard window: direct ask at 10:06:00, while peer_review / arch_consult / opencode_anthropic / relay_diagnose happen nearby
        JSON.stringify({
          id: 'claude_direct_isolated',
          ts: '2026-12-17T10:06:02+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'ask',
          cost_cny: 0.03,
          input_tokens: 300,
          output_tokens: 90
        }),
        JSON.stringify({
          id: 'claude_peer_r1',
          ts: '2026-12-17T10:06:03+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'peer_review',
          cost_cny: 0.06,
          note: '[AutoPeerReview:claude_relay] r1',
          input_tokens: 700,
          output_tokens: 180
        }),
        JSON.stringify({
          id: 'claude_consult_r1',
          ts: '2026-12-17T10:06:03+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'arch_consult',
          cost_cny: 0.07,
          note: '[ArchConsult:claude_relay] r1',
          input_tokens: 750,
          output_tokens: 190
        }),
        JSON.stringify({
          id: 'claude_opencode_diag',
          ts: '2026-12-17T10:06:03+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'opencode_anthropic',
          model: 'claude-opus-5-5',
          task: 'relay_diagnose_opus',
          cost_cny: 0.08,
          note: '[RelayDiagnose:opus] diag_1',
          input_tokens: 900,
          output_tokens: 210
        }),
        JSON.stringify({
          id: 'claude_peer_r2_match',
          ts: '2026-12-17T10:06:13+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'peer_review',
          cost_cny: 0.06,
          note: '[AutoPeerReview:claude_relay] r2',
          input_tokens: 700,
          output_tokens: 180
        }),
        JSON.stringify({
          id: 'claude_consult_r2_match',
          ts: '2026-12-17T10:06:23+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'arch_consult',
          cost_cny: 0.07,
          note: '[ArchConsult:claude_relay] r2',
          input_tokens: 750,
          output_tokens: 190
        }),
        JSON.stringify({
          id: 'claude_opencode_diag_match',
          ts: '2026-12-17T10:06:33+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'opencode_anthropic',
          model: 'claude-opus-5-5',
          task: 'relay_diagnose_opus',
          cost_cny: 0.08,
          note: '[RelayDiagnose:opus] diag_2',
          input_tokens: 900,
          output_tokens: 210
        }),
        JSON.stringify({
          id: 'claude_opencode_run',
          ts: '2026-12-17T10:07:03+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'opencode_anthropic',
          model: 'claude-opus-5-5',
          task: 'relay_coder_opus',
          cost_cny: 0.15,
          note: '[RelayCoder:opus] run_1',
          input_tokens: 1500,
          output_tokens: 500
        })
      ].join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(apiDir, 'minimax_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'mm_multi_1',
          ts: '2026-12-17T10:04:10+08:00',
          provider: 'minimax',
          source: 'minimax_client',
          model: 'MiniMax-M4',
          task: 'blind_review_eval',
          cost_cny: 0.67,
          input_tokens: 3000,
          output_tokens: 1000
        })
      ].join('\n') + '\n',
      'utf8'
    );

    // 1. loadLedgers splits shared gpt_relay_ledger.jsonl by provider/source/model
    const loaded = loadLedgers(apiDir);
    const byId = new Map(loaded.map((r) => [r.id, r]));
    assert.equal(byId.get('gpt_legal_1')._family, 'gpt_relay');
    assert.equal(byId.get('claude_chem_1')._family, 'claude_relay');
    assert.equal(byId.get('claude_opencode_diag')._family, 'claude_relay');
    assert.equal(byId.get('mm_multi_1')._family, 'minimax');

    const makeStep = (idx, ts, cmd, body, status = 'DONE', toolSummary = `cmd_${idx}`) => [
      {
        type: 'PLANNER_RESPONSE',
        step_index: idx,
        created_at: ts,
        model: 'gemini-4-neon',
        tool_calls: [{ id: `tc_${idx}`, name: 'run_command', args: { CommandLine: cmd, toolSummary } }]
      },
      {
        type: 'GENERIC',
        step_index: idx + 1,
        created_at: ts,
        status,
        content: `Created At: ${ts}\nCompleted At: ${ts}\n${body}`
      }
    ];

    const convMain = 'conv_claude_relay_main';
    const convGuard = 'conv_claude_relay_guard';
    for (const cid of [convMain, convGuard]) {
      fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
    }

    fs.writeFileSync(
      path.join(brainDir, convMain, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T10:00:00+08:00', content: '测试 Claude 中转与多 API 识别' },
        // All-meta multi-client (same-family chem_public_review + claude_relay_client deduped + glm + minimax)
        ...makeStep(1, '2026-12-17T10:00:10+08:00', 'python chem_public_review.py status --json; python claude_relay_client.py status --json; python glm_client.py status --json; python minimax_client.py status --json', 'Command exited with code 0.'),
        // Same-family meta + non-meta -> non-meta wins
        ...makeStep(3, '2026-12-17T10:02:05+08:00', 'python claude_relay_client.py status --json; python chem_public_review.py review --prompt-file p.txt', 'Command exited with code 0.'),
        // chem_public_review check exit 3 privacy_blocked
        ...makeStep(5, '2026-12-17T10:02:30+08:00', 'python chem_public_review.py check --prompt-file p.txt --json', 'Command exited with code 3.\n{"ok":false,"status":"privacy_blocked"}'),
        // Cross-family meta + non-meta -> only non-meta kept
        ...makeStep(7, '2026-12-17T10:03:05+08:00', 'python minimax_client.py status --json; python legal_astra_consult.py ask --engine claude_relay --prompt "q"', 'Command exited with code 0.'),
        // legal_astra_consult default astra engine
        ...makeStep(9, '2026-12-17T10:01:05+08:00', 'python legal_astra_consult.py ask --prompt "q"', 'Command exited with code 0.'),
        // Multi-API wrapped script with both Claude & MiniMax ledgers
        ...makeStep(11, '2026-12-17T10:04:10+08:00', `python -X utf8 "${multiEvalScript}"`, 'Command exited with code 0.'),
        // Multi-API wrapped script where MiniMax timed out (0 minimax ledger) -> still keeps both names!
        ...makeStep(13, '2026-12-17T10:05:06+08:00', `python -X utf8 "${multiEvalScript}"`, 'Command exited with code 0.\nminimax timeout')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const tlMain = parseConversationTimeline(convMain, {
      brainDir,
      apiDataDir: apiDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });
    const branchesMain = tlMain.nodes.flatMap((n) => n.branches || []);
    assert.equal(branchesMain.length, 7);

    // 1) All-meta multi-client dedup
    assert.equal(branchesMain[0].providerLabel, 'Claude Relay CLI / GLM CLI / MiniMax CLI');
    assert.equal(branchesMain[0].laneLabel, '多通道 API 查询');
    assert.equal(branchesMain[0].costText, '零外部费用');

    // 2) Same-family meta + non-meta -> non-meta chem_public_review wins + matches claude_chem_1
    assert.equal(branchesMain[1].providerLabel, 'Claude-Opus-5.5');
    assert.equal(branchesMain[1].laneLabel, '化学教研二审');
    assert.equal(branchesMain[1].costText, '¥0.05');

    // 3) chem_public_review check exit 3 -> privacy_blocked
    assert.equal(branchesMain[2].status, 'blocked');
    assert.equal(branchesMain[2].statusLabel, 'exit 3 · 隐私拦截');
    assert.equal(branchesMain[2].costText, '零外部费用');

    // 4) Cross-family meta + non-meta -> legal_astra_consult --engine claude_relay wins + matches claude_legal_1
    assert.equal(branchesMain[3].providerLabel, 'Claude-Opus-5.5');
    assert.equal(branchesMain[3].laneLabel, '法律脱敏外脑');
    assert.equal(branchesMain[3].costText, '¥0.04');

    // 5) legal_astra_consult default astra -> GPT-6.3-Astra + matches gpt_legal_1
    assert.equal(branchesMain[4].providerLabel, 'GPT-6.3-Astra');
    assert.equal(branchesMain[4].laneLabel, '法律脱敏外脑');
    assert.equal(branchesMain[4].costText, '¥0.02');

    // 6) Multi-API wrapped script with both families -> ¥0.88 (3笔)
    assert.equal(branchesMain[5].providerLabel, 'Claude-Opus-5.5 / MiniMax-M4');
    assert.equal(branchesMain[5].laneLabel, '多通道 API 并发');
    assert.equal(branchesMain[5].costText, '¥0.88 (3笔)');

    // 7) Multi-API partial timeout -> still keeps Claude-Opus-5.5 / MiniMax-M4
    assert.equal(branchesMain[6].providerLabel, 'Claude-Opus-5.5 / MiniMax-M4');
    assert.equal(branchesMain[6].laneLabel, '多通道 API 并发');
    assert.equal(branchesMain[6].costText, '¥0.11');

    // Anti-swallow negative guard + peer_review / arch_consult / relay_coder opus ledger matching
    fs.writeFileSync(
      path.join(brainDir, convGuard, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T10:06:00+08:00', content: '测试防误吞与复审/攻坚记账' },
        ...makeStep(1, '2026-12-17T10:06:02+08:00', 'python claude_relay_client.py ask --prompt "hi"', 'Command exited with code 0.'),
        ...makeStep(3, '2026-12-17T10:06:12+08:00', 'python astra_peer_review.py --reviewer claude_relay --round 1', 'Command exited with code 0.\nVERDICT: APPROVE'),
        ...makeStep(5, '2026-12-17T10:06:22+08:00', 'python astra_peer_review.py --mode consult --reviewer claude_relay --round 1', 'Command exited with code 0.\nVERDICT: ALIGNED'),
        ...makeStep(7, '2026-12-17T10:06:32+08:00', 'python relay_coder.py diagnose --workdir D:/code --engine opus --prompt "check"', 'Command exited with code 0.'),
        ...makeStep(9, '2026-12-17T10:07:03+08:00', 'python relay_coder.py run --workdir D:/code --mode opus --prompt "fix"', 'Command exited with code 0.')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const tlGuard = parseConversationTimeline(convGuard, {
      brainDir,
      apiDataDir: apiDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });
    const branchesGuard = tlGuard.nodes.flatMap((n) => n.branches || []);
    assert.equal(branchesGuard.length, 5);
    assert.equal(branchesGuard[0].costText, '¥0.03', 'direct ask must NOT swallow peer_review, arch_consult, or opencode_anthropic');
    assert.equal(branchesGuard[1].providerLabel, 'Claude-Opus-5.5');
    assert.equal(branchesGuard[1].costText, '¥0.06', 'astra_peer_review --reviewer claude_relay must match peer_review ledger');
    assert.equal(branchesGuard[2].laneLabel, '脱敏架构会诊');
    assert.equal(branchesGuard[2].costText, '¥0.07', 'astra_peer_review --mode consult must match arch_consult ledger');
    assert.equal(branchesGuard[3].providerLabel, 'Claude-Opus-5.5');
    assert.equal(branchesGuard[3].costText, '¥0.08', 'relay_coder diagnose --engine opus must match opencode_anthropic ledger');
    assert.equal(branchesGuard[4].providerLabel, 'Claude-Opus-5.5');
    assert.equal(branchesGuard[4].costText, '¥0.15', 'relay_coder run --mode opus must match relay_coder_opus ledger');

    // Hook classification in hooks/timeline-nudge.mjs (standard ESM import)
    assert.equal(NUDGE_NON_LOCAL_KNOWN_SCRIPTS.has('claude_relay_client.py'), true);
    assert.equal(NUDGE_NON_LOCAL_KNOWN_SCRIPTS.has('chem_public_review.py'), true);
    assert.equal(NUDGE_NON_LOCAL_KNOWN_SCRIPTS.has('legal_astra_consult.py'), true);
    assert.equal(
      nudgeClassifyBranchTool({ name: 'run_command', args: { CommandLine: 'python claude_relay_client.py ask --prompt "hi"' } }),
      'Claude 中转 API'
    );
    assert.equal(
      nudgeClassifyBranchTool({ name: 'run_command', args: { CommandLine: 'python chem_public_review.py review --prompt "hi"' } }),
      '化学教研二审'
    );
    assert.equal(
      nudgeClassifyBranchTool({ name: 'run_command', args: { CommandLine: 'python legal_astra_consult.py ask --engine claude_relay --prompt "hi"' } }),
      '法律脱敏外脑'
    );
    assert.equal(
      nudgeClassifyBranchTool({ name: 'run_command', args: { CommandLine: 'python claude_relay_client.py status --json; python chem_public_review.py check --json; python legal_astra_consult.py status --json' } }),
      ''
    );

    // Frontend app.js parseModelIdentity + calmLaneAction verification
    const appCode = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
    const pmStart = appCode.indexOf('function parseModelIdentity(');
    const pmEnd = appCode.indexOf('let brandGradSeq = 0;');
    const calmStart = appCode.indexOf('function calmLaneAction(');
    const calmEnd = appCode.indexOf('function formatSpeechBubbleText(');
    assert.ok(pmStart > 0 && pmEnd > pmStart && calmStart > 0 && calmEnd > calmStart);
    const appIdentCtx = {};
    vm.runInNewContext(
      `${appCode.slice(pmStart, pmEnd)}\n${appCode.slice(calmStart, calmEnd)}\nthis.parseModelIdentity = parseModelIdentity;\nthis.calmLaneAction = calmLaneAction;`,
      appIdentCtx
    );

    const multiIdent = appIdentCtx.parseModelIdentity('Claude-Opus-5.5 / MiniMax-M4', 'offload', 'run_eval.py');
    assert.equal(multiIdent.brandKey, 'claude');
    assert.equal(multiIdent.brandLabel, '多通道 API');
    assert.equal(multiIdent.subModel, 'Claude-Opus-5.5 / MiniMax-M4');
    assert.equal(multiIdent.actionHint, 'API 并发');

    const multiCliIdent = appIdentCtx.parseModelIdentity('Claude Relay CLI / MiniMax CLI', 'offload', 'status · 只读查询');
    assert.equal(multiCliIdent.brandKey, 'claude');
    assert.equal(multiCliIdent.brandLabel, '多通道 CLI');
    assert.equal(multiCliIdent.actionHint, '状态/余额');

    const plusNonTri = appIdentCtx.parseModelIdentity('Claude-Opus-5.5 + MiniMax-M4', 'offload', 'ask');
    assert.notEqual(plusNonTri.brandLabel, '三方联审');

    const triLegal = appIdentCtx.parseModelIdentity('DeepSeek-V4.1 + Hy4 + GLM-5.3', 'tri', 'tri_review_dispatch');
    assert.equal(triLegal.brandLabel, '三方联审');

    const glmConsult = appIdentCtx.parseModelIdentity('GLM-5.3-FlashX-Legal', 'tri', 'tri_review_consult_legal');
    assert.equal(glmConsult.brandLabel, 'GLM');
    assert.equal(glmConsult.subModel, '5.3-Legal');
    assert.equal(glmConsult.actionHint, '法条核查');

    const mmWrapped = appIdentCtx.parseModelIdentity('MiniMax-M4', 'offload', 'run_minimax_low.py');
    assert.equal(mmWrapped.brandLabel, 'MiniMax');
    assert.equal(mmWrapped.subModel, 'M4');
    assert.equal(mmWrapped.actionHint, 'API 直连');

    // All 7 Claude sub-types + 终审
    assert.deepEqual(
      {
        subModel: appIdentCtx.parseModelIdentity('Claude Relay CLI', 'offload', 'status · 只读查询').subModel,
        hint: appIdentCtx.parseModelIdentity('Claude Relay CLI', 'offload', 'status · 只读查询').actionHint
      },
      { subModel: 'Relay CLI', hint: '状态/余额' }
    );
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'offload', 'ask · 直连').actionHint, 'API 直连');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'offload', 'review · 化学教研二审').actionHint, '教研二审');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'offload', 'ask · 法律脱敏外脑').actionHint, '脱敏外脑');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'review', 'auto-peer-review · claude_relay · 第1轮').actionHint, '代码复审 · 第1轮');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'review', 'arch-consult · claude_relay · 第1轮').actionHint, '架构会诊 · 第1轮');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'relay', 'diagnose · opus').actionHint, '只读排查');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'relay', 'blueprint · opus').actionHint, '只读出图');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus-5.5', 'relay', 'run · opus').actionHint, '外包攻坚');
    assert.equal(appIdentCtx.parseModelIdentity('Claude-Opus', 'review', '终审').actionHint, '终审定稿');

    assert.equal(appIdentCtx.calmLaneAction({ lane: 'offload', providerLabel: 'Claude-Opus-5.5 / MiniMax-M4', modeTag: 'run_eval.py' }), '多通道并发');
    assert.equal(appIdentCtx.calmLaneAction({ lane: 'offload', providerLabel: 'Claude-Opus-5.5', modeTag: 'review · 化学教研二审' }), '教研二审');
    assert.equal(appIdentCtx.calmLaneAction({ lane: 'relay', providerLabel: 'Claude-Opus-5.5', modeTag: 'run · opus' }), '外包攻坚');

    // Round 1 Astra review regressions:
    // A) DeepSeek-Flash / GLM-5.4 in offload must hit multi-channel API, not 三方联审
    const dsGlmIdent = appIdentCtx.parseModelIdentity('DeepSeek-Flash / GLM-5.4', 'offload', 'ask · 直连 · 多通道');
    assert.equal(dsGlmIdent.brandKey, 'deepseek');
    assert.equal(dsGlmIdent.brandLabel, '多通道 API');
    assert.equal(dsGlmIdent.actionHint, 'API 并发');

    // B) Mixed wrapper (relay_coder + minimax_client), inline direct+wrapped command,
    //    overlapping peer_review vs arch_consult ledgers, and single-client status intent
    const mixedRelayMinimaxScript = path.join(scriptsDir, 'run_mixed_relay_minimax.py');
    fs.writeFileSync(
      mixedRelayMinimaxScript,
      [
        'import subprocess',
        'def main():',
        '    subprocess.run(["python", "relay_coder.py", "run"])',
        '    subprocess.run(["python", "minimax_client.py", "ask"])',
        ''
      ].join('\n'),
      'utf8'
    );
    const apiRegDir = path.join(tmpRoot, 'api_reg');
    fs.mkdirSync(apiRegDir, { recursive: true });
    fs.writeFileSync(
      path.join(apiRegDir, 'gpt_relay_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'reg_relay_1',
          ts: '2026-12-17T11:00:05+08:00',
          provider: 'gpt_relay',
          source: 'relay_coder',
          api_mode: 'opencode',
          model: 'gpt-6.2-sol',
          cost_cny: 0.11,
          input_tokens: 500,
          output_tokens: 100
        }),
        JSON.stringify({
          id: 'reg_claude_inline',
          ts: '2026-12-17T11:01:05+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          cost_cny: 0.12,
          input_tokens: 600,
          output_tokens: 150
        }),
        // Overlapping peer_review & arch_consult: consult is closer to review step (1s vs 3s) to prove no cross-match
        JSON.stringify({
          id: 'reg_consult_overlap',
          ts: '2026-12-17T11:02:04+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'arch_consult',
          note: '[ArchConsult:claude_relay] r1',
          cost_cny: 0.07,
          input_tokens: 300,
          output_tokens: 90
        }),
        JSON.stringify({
          id: 'reg_peer_overlap',
          ts: '2026-12-17T11:02:02+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'peer_review',
          note: '[AutoPeerReview:claude_relay] r1',
          cost_cny: 0.05,
          input_tokens: 200,
          output_tokens: 80
        })
      ].join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(apiRegDir, 'minimax_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'reg_mm_1',
          ts: '2026-12-17T11:00:06+08:00',
          provider: 'minimax',
          source: 'minimax_client',
          model: 'MiniMax-M4',
          cost_cny: 0.22,
          input_tokens: 700,
          output_tokens: 200
        }),
        JSON.stringify({
          id: 'reg_mm_inline',
          ts: '2026-12-17T11:01:06+08:00',
          provider: 'minimax',
          source: 'minimax_client',
          model: 'MiniMax-M4',
          cost_cny: 0.33,
          input_tokens: 800,
          output_tokens: 250
        })
      ].join('\n') + '\n',
      'utf8'
    );
    const convReg = 'conv_claude_reg_r1';
    fs.mkdirSync(path.join(brainDir, convReg, '.system_generated', 'logs'), { recursive: true });
    fs.writeFileSync(
      path.join(brainDir, convReg, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T11:00:00+08:00', content: '回归测试' },
        ...makeStep(1, '2026-12-17T11:00:05+08:00', `python -X utf8 "${mixedRelayMinimaxScript}"`, 'Command exited with code 0.'),
        ...makeStep(3, '2026-12-17T11:01:05+08:00', `python claude_relay_client.py ask --prompt "hi"; python -X utf8 "${singleMinimaxScript}"`, 'Command exited with code 0.'),
        ...makeStep(5, '2026-12-17T11:02:05+08:00', 'python astra_peer_review.py --reviewer claude_relay --round 1', 'Command exited with code 0.\nVERDICT: APPROVE'),
        ...makeStep(7, '2026-12-17T11:02:05+08:00', 'python astra_peer_review.py --mode consult --reviewer claude_relay --round 1', 'Command exited with code 0.\nVERDICT: ALIGNED'),
        ...makeStep(9, '2026-12-17T11:03:00+08:00', 'python claude_relay_client.py status --json', 'Command exited with code 0.', 'DONE', '')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );
    const tlReg = parseConversationTimeline(convReg, {
      brainDir,
      apiDataDir: apiRegDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });
    const bReg = tlReg.nodes.flatMap((n) => n.branches || []);
    assert.equal(bReg.length, 5);
    assert.equal(bReg[0].costText, '¥0.33 (2笔)', 'mixed relay_coder + minimax wrapper must sum both ledgers');
    assert.equal(bReg[1].providerLabel, 'Claude-Opus-5.5 / MiniMax-M4');
    assert.equal(bReg[1].costText, '¥0.45 (2笔)', 'inline direct + wrapped script must merge both channels and ledgers');
    assert.equal(bReg[2].costText, '¥0.05', 'overlapping peer_review must not match arch_consult ledger');
    assert.equal(bReg[3].costText, '¥0.07', 'overlapping arch_consult must match arch_consult ledger');
    assert.match(bReg[4].intentSummary, /Claude Relay CLI/, 'single-client status intent must use actual provider');
    assert.doesNotMatch(bReg[4].briefSummary, /Gemini API/, 'single-client status brief must not fall back to Gemini API');

    // Round 2 Astra circuit-breaker regressions:
    // 1) Dual non-direct wrapper (gemini_offload + relay_coder),
    // 2) Same-family direct + non-direct wrapper (relay_coder + gpt_relay_client),
    // 3) Note-less peer_review / arch_consult ledger isolation from direct ask
    const dualNonDirectScript = path.join(scriptsDir, 'run_dual_nondirect.py');
    fs.writeFileSync(
      dualNonDirectScript,
      [
        'import subprocess',
        'def main():',
        '    subprocess.run(["python", "gemini_offload.py", "text"])',
        '    subprocess.run(["python", "relay_coder.py", "run"])',
        ''
      ].join('\n'),
      'utf8'
    );
    const sameFamMixedScript = path.join(scriptsDir, 'run_same_fam_mixed.py');
    fs.writeFileSync(
      sameFamMixedScript,
      [
        'import subprocess',
        'def main():',
        '    subprocess.run(["python", "relay_coder.py", "run"])',
        '    subprocess.run(["python", "gpt_relay_client.py", "ask"])',
        ''
      ].join('\n'),
      'utf8'
    );
    const apiReg2Dir = path.join(tmpRoot, 'api_reg2');
    fs.mkdirSync(apiReg2Dir, { recursive: true });
    fs.writeFileSync(
      path.join(apiReg2Dir, 'usage_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'reg2_gem_1',
          ts: '2026-12-17T12:00:05+08:00',
          provider: 'gemini',
          source: 'gemini_offload',
          model: 'gemini-4-hydrogen',
          cost_usd: 0.123,
          input_tokens: 1000,
          output_tokens: 200
        })
      ].join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(apiReg2Dir, 'gpt_relay_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'reg2_relay_1',
          ts: '2026-12-17T12:00:06+08:00',
          provider: 'gpt_relay',
          source: 'relay_coder',
          api_mode: 'opencode',
          model: 'gpt-6.2-sol',
          cost_cny: 0.14,
          input_tokens: 600,
          output_tokens: 150
        }),
        JSON.stringify({
          id: 'reg2_same_fam_relay',
          ts: '2026-12-17T12:01:05+08:00',
          provider: 'gpt_relay',
          source: 'relay_coder',
          api_mode: 'opencode',
          model: 'gpt-6.2-sol',
          cost_cny: 0.10,
          input_tokens: 400,
          output_tokens: 100
        }),
        JSON.stringify({
          id: 'reg2_same_fam_direct',
          ts: '2026-12-17T12:01:06+08:00',
          provider: 'gpt_relay',
          source: 'gpt_relay_client',
          api_mode: 'chat',
          model: 'gpt-6.3-astra',
          cost_cny: 0.25,
          input_tokens: 500,
          output_tokens: 120
        }),
        // Note-less peer_review record inside direct ask's window
        JSON.stringify({
          id: 'reg2_noteless_direct',
          ts: '2026-12-17T12:02:04+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'ask',
          cost_cny: 0.03,
          input_tokens: 200,
          output_tokens: 60
        }),
        JSON.stringify({
          id: 'reg2_noteless_peer',
          ts: '2026-12-17T12:02:05+08:00',
          provider: 'claude_relay',
          source: 'claude_relay_client',
          api_mode: 'anthropic_messages',
          model: 'claude-opus-5-5',
          task: 'peer_review',
          cost_cny: 0.09,
          input_tokens: 450,
          output_tokens: 110
        })
      ].join('\n') + '\n',
      'utf8'
    );
    const convReg2 = 'conv_claude_reg_r2';
    fs.mkdirSync(path.join(brainDir, convReg2, '.system_generated', 'logs'), { recursive: true });
    fs.writeFileSync(
      path.join(brainDir, convReg2, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T12:00:00+08:00', content: 'Round 2 熔断回归' },
        ...makeStep(1, '2026-12-17T12:00:05+08:00', `python -X utf8 "${dualNonDirectScript}"`, 'Command exited with code 0.'),
        ...makeStep(3, '2026-12-17T12:01:05+08:00', `python -X utf8 "${sameFamMixedScript}"`, 'Command exited with code 0.'),
        ...makeStep(5, '2026-12-17T12:02:04+08:00', 'python claude_relay_client.py ask --prompt "hi"', 'Command exited with code 0.'),
        ...makeStep(7, '2026-12-17T12:02:06+08:00', 'python astra_peer_review.py --reviewer claude_relay --round 1', 'Command exited with code 0.\nVERDICT: APPROVE')
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );
    const tlReg2 = parseConversationTimeline(convReg2, {
      brainDir,
      apiDataDir: apiReg2Dir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });
    const bReg2 = tlReg2.nodes.flatMap((n) => n.branches || []);
    assert.equal(bReg2.length, 4);
    assert.equal(bReg2[0].costText, '¥0.14 + $0.123 (2笔)', 'dual non-direct wrapper must sum both Gemini and Relay ledgers');
    assert.equal(bReg2[1].costText, '¥0.35 (2笔)', 'same-family direct + non-direct wrapper must retain both channels and sum ¥0.35');
    assert.equal(bReg2[2].costText, '¥0.03', 'direct ask must not swallow note-less peer_review record');
    assert.equal(bReg2[3].costText, '¥0.09', 'note-less peer_review record must remain available for astra_peer_review');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('V5.6.3 progressive wave checkpoints, parser wait/checkin guards, staircase corridor, sync extra space & R1 regressions', async () => {
  // 1. Parser: isPostDispatchWaitAnnounce + CHECKIN_WAIT_RE + negative guards
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v563-parser-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const writeConv = (convId, steps) => {
        const logsDir = path.join(brainDir, convId, '.system_generated', 'logs');
        fs.mkdirSync(logsDir, { recursive: true });
        fs.writeFileSync(
          path.join(logsDir, 'transcript.jsonl'),
          steps.map((s) => JSON.stringify(s)).join('\n') + '\n',
          'utf8'
        );
        return parseConversationTimeline(convId, {
          brainDir,
          apiDataDir: path.join(tmpRoot, 'api-empty'),
          useSummaryCache: false
        });
      };

      const subId = (convSuffix, n) => {
        const tag = String(convSuffix).replace(/[^a-f0-9]/gi, '').padEnd(8, '0').slice(0, 8).toLowerCase();
        return `${tag}-0000-4000-8000-00000000000${n}`;
      };
      const mkCb = (stepIdx, ts, sid, text) => ({
        type: 'SYSTEM_MESSAGE',
        step_index: stepIdx,
        created_at: ts,
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=${ts} sender=${sid} content=${text}\n</SYSTEM_MESSAGE>`
      });
      const dispatchSteps = (convSuffix) => {
        const s1 = subId(convSuffix, 1);
        const s2 = subId(convSuffix, 2);
        const s3 = subId(convSuffix, 3);
        return [
          { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-20T10:00:00+08:00', content: '开始并发检查' },
          {
            type: 'PLANNER_RESPONSE',
            step_index: 1,
            created_at: '2026-12-20T10:00:05+08:00',
            model: 'gemini-4-neon',
            tool_calls: [
              { id: `tc1_${convSuffix}`, name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 1', Prompt: '核查 1' } },
              { id: `tc2_${convSuffix}`, name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 2', Prompt: '核查 2' } },
              { id: `tc3_${convSuffix}`, name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 3', Prompt: '核查 3' } }
            ]
          },
          { type: 'GENERIC', step_index: 2, created_at: '2026-12-20T10:00:06+08:00', status: 'DONE', content: `{"conversationId":"${s1}"}` },
          { type: 'GENERIC', step_index: 3, created_at: '2026-12-20T10:00:06+08:00', status: 'DONE', content: `{"conversationId":"${s2}"}` },
          { type: 'GENERIC', step_index: 4, created_at: '2026-12-20T10:00:06+08:00', status: 'DONE', content: `{"conversationId":"${s3}"}` }
        ];
      };

      // 1a. Positive: post-dispatch announce folds into noise_group + stage checkin attaches to returned branch
      const tlOk = writeConv('conv_v563_ok_111111', [
        ...dispatchSteps('aaa1'),
        {
          type: 'PLANNER_RESPONSE',
          step_index: 5,
          created_at: '2026-12-20T10:00:08+08:00',
          model: 'gemini-4-neon',
          content: '已分轨并行派出 3 路子代理，请直接在左侧抽屉观摩动效，等待各路回传后汇总。',
          tool_calls: []
        },
        mkCb(6, '2026-12-20T10:00:20+08:00', subId('aaa1', 3), '第3路完成'),
        {
          type: 'PLANNER_RESPONSE',
          step_index: 7,
          created_at: '2026-12-20T10:00:21+08:00',
          model: 'gemini-4-neon',
          content: '第 3 路已回传，正在等第 1 路与第 2 路核完收官。',
          tool_calls: []
        },
        mkCb(8, '2026-12-20T10:00:35+08:00', subId('aaa1', 2), '第2路完成'),
        {
          type: 'PLANNER_RESPONSE',
          step_index: 9,
          created_at: '2026-12-20T10:00:36+08:00',
          model: 'gemini-4-neon',
          content: '第 2 路已回传，正在等第 1 路核完收官。',
          tool_calls: []
        }
      ]);
      const okPlanners = tlOk.nodes.filter((n) => n.kind === 'planner');
      assert.equal(okPlanners.length, 1, 'post-dispatch wait announce and stage checkins must NOT become extra main planner nodes');
      const brOk2 = okPlanners[0].branches[1];
      const brOk3 = okPlanners[0].branches[2];
      assert.match(brOk3?.checkinNote?.brief || '', /第 3 路已回传/, 'step 7 checkinAck must attach to returned branch 3');
      assert.match(brOk2?.checkinNote?.brief || '', /第 2 路已回传/, 'step 9 checkinAck must attach to returned branch 2');
      assert.ok(tlOk.nodes.some((n) => n.kind === 'noise_group'), 'folded wait announce should live in noise_group');

      // 1b. Negative guards for post-dispatch wait announce: error, question, substantive conclusion, after callback
      for (const [idx, [tag, msg, afterCb]] of [
        ['err', '已并行派出 3 路子代理，但第 1 路报错失败，等待查看。', false],
        ['ask', '已并行派出 3 路子代理，请确认要不要同步查日志？', false],
        ['conc', '已并行派出 3 路子代理，结论是：旧接口存在空指针。', false],
        ['after_cb', '已分轨启动，请直接在左侧抽屉观摩动效，稍候汇总。', true]
      ].entries()) {
        const suf = `bbb${idx}`;
        const extraSteps = afterCb
          ? [
              mkCb(6, '2026-12-20T10:00:15+08:00', subId(suf, 1), '第1路完成'),
              { type: 'PLANNER_RESPONSE', step_index: 7, created_at: '2026-12-20T10:00:16+08:00', model: 'gemini-4-neon', content: msg, tool_calls: [] }
            ]
          : [
              { type: 'PLANNER_RESPONSE', step_index: 5, created_at: '2026-12-20T10:00:08+08:00', model: 'gemini-4-neon', content: msg, tool_calls: [] }
            ];
        const tlNeg = writeConv(`conv_v563_neg_${tag}`, [...dispatchSteps(suf), ...extraSteps]);
        assert.equal(
          tlNeg.nodes.filter((n) => n.kind === 'planner').length,
          2,
          `negative guard (${tag}) must keep message as main planner node`
        );
      }

      // 1c. Negative guards for checkinAck: >100 chars and error/fixed keywords
      for (const [idx, [tag, msg]] of [
        ['long', `第 2 路已回传，${'正在整理并核对各模块细微差异与边界条件'.repeat(5)}，正在等第 1 路核完收官。`],
        ['err', '第 2 路已回传，但发现报错失败，正在等第 1 路核完收官。'],
        ['fixed', '第 2 路已回传，我已修复一处边界，正在等第 1 路核完收官。']
      ].entries()) {
        const suf = `ccc${idx}`;
        const tlNegCk = writeConv(`conv_v563_ckneg_${tag}`, [
          ...dispatchSteps(suf),
          mkCb(6, '2026-12-20T10:00:20+08:00', subId(suf, 2), '第2路完成'),
          { type: 'PLANNER_RESPONSE', step_index: 7, created_at: '2026-12-20T10:00:21+08:00', model: 'gemini-4-neon', content: msg, tool_calls: [] }
        ]);
        assert.equal(
          tlNegCk.nodes.filter((n) => n.kind === 'planner').length,
          2,
          `checkin negative guard (${tag}) must NOT fold into checkinAck`
        );
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  const getMergeDotsByBranch = (h) => {
    const anchorLayer = h.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer');
    const map = new Map();
    for (const g of h.collectNodes(anchorLayer, (n) => n.attrs?.class === 'svg-branch-group')) {
      const dot = g.children.find((n) => n.tag === 'circle' && n.classList?.contains?.('svg-merge-dot'));
      if (dot) map.set(g.attrs['data-branch-id'], Number(dot.attrs.cy));
    }
    return map;
  };

  // 2. 3-branch reverse-order live progression: zero pull-back, frozen cp labels, staircase 2->1->0->-1, noise_group anti-cut-in
  {
    const h = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_prog',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'r0', lane: 'subagent', providerLabel: 'R0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红轨' },
          { id: 'r1', lane: 'subagent', providerLabel: 'R1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '蓝轨' },
          { id: 'r2', lane: 'subagent', providerLabel: 'R2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '黄轨' }
        ]
      }]
    });

    // Enable showNoise to verify noise_group never cuts between fork and branch cards
    h.emit(h.ids.get('toggleNoiseCheck'), 'change', { target: { checked: true } });

    h.advanceNow(1000);
    await h.pushNodes([
      {
        id: 'p_prog',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'r0', lane: 'subagent', providerLabel: 'R0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红轨' },
          { id: 'r1', lane: 'subagent', providerLabel: 'R1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '蓝轨' },
          { id: 'r2', lane: 'subagent', providerLabel: 'R2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, checkinNote: { stepIndex: 11, brief: '第 3 路先回' }, briefSummary: '黄轨完成' }
        ]
      },
      { id: 'noise_mid', kind: 'noise_group', stepIndex: 5, timestamp: '03:00:01', count: 1, label: '已派发公告', items: [] }
    ], 'v563-r2-done', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/3 路，正在等待其余 2 路', model: 'gemini-4-neon', isHostRunning: true } });
    const yR2Step1 = getMergeDotsByBranch(h).get('r2');
    assert.ok(Number.isFinite(yR2Step1), 'r2 merge dot must exist after first return');
    const cp1TextStep1 = h.getHtml().match(/data-checkpoint-id="cp:p_prog:r2"[\s\S]*?<span class="thinking-label">([^<]+)<\/span>/)?.[1] || '';
    assert.equal(cp1TextStep1, '已收回 1/3 路，正在等待其余 2 路');

    h.advanceNow(1000);
    await h.pushNodes([
      {
        id: 'p_prog',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'r0', lane: 'subagent', providerLabel: 'R0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红轨' },
          { id: 'r1', lane: 'subagent', providerLabel: 'R1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 14, checkinNote: { stepIndex: 15, brief: '第 2 路已回' }, briefSummary: '蓝轨完成' },
          { id: 'r2', lane: 'subagent', providerLabel: 'R2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, checkinNote: { stepIndex: 11, brief: '第 3 路先回' }, briefSummary: '黄轨完成' }
        ]
      },
      { id: 'noise_mid', kind: 'noise_group', stepIndex: 5, timestamp: '03:00:01', count: 1, label: '已派发公告', items: [] }
    ], 'v563-r1-done', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 2/3 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    const yR2Step2 = getMergeDotsByBranch(h).get('r2');
    assert.equal(yR2Step2, yR2Step1, 'settled r2 merge dot must NEVER pull back when r1 returns');
    assert.match(h.getHtml(), /data-checkpoint-id="cp:p_prog:r2"[\s\S]*?data-checkpoint-state="settled"[\s\S]*?已收回 1\/3 路[\s\S]*?第 3 路先回/);
    assert.match(h.getHtml(), /data-checkpoint-id="cp:p_prog:r1"[\s\S]*?data-checkpoint-state="waiting"[\s\S]*?已收回 2\/3 路，正在等待其余 1 路[\s\S]*?第 2 路已回/);

    h.advanceNow(1000);
    await h.pushNodes([
      {
        id: 'p_prog',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'r0', lane: 'subagent', providerLabel: 'R0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 18, briefSummary: '红轨完成' },
          { id: 'r1', lane: 'subagent', providerLabel: 'R1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 14, checkinNote: { stepIndex: 15, brief: '第 2 路已回' }, briefSummary: '蓝轨完成' },
          { id: 'r2', lane: 'subagent', providerLabel: 'R2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, checkinNote: { stepIndex: 11, brief: '第 3 路先回' }, briefSummary: '黄轨完成' }
        ]
      },
      { id: 'noise_mid', kind: 'noise_group', stepIndex: 5, timestamp: '03:00:01', count: 1, label: '已派发公告', items: [] },
      { id: 'p_final', kind: 'planner', stepIndex: 20, timestamp: '03:00:05', hasRealText: true, conclusion: '全部收口完成', branches: [] }
    ], 'v563-all-done', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    const rows = h.getDynamicRows();
    const cp1 = rows.find((r) => r.dataset.checkpointId === 'cp:p_prog:r2');
    const cp2 = rows.find((r) => r.dataset.checkpointId === 'cp:p_prog:r1');
    const mg = rows.find((r) => r.dataset.rowType === 'merge' && r.dataset.parentId === 'p_prog');
    const pf = rows.find((r) => r.dataset.rowId === 'p_final');
    const finalHtml = h.getHtml();
    assert.deepEqual(
      [cp1?.dataset.maxLane, cp2?.dataset.maxLane, mg?.dataset.maxLane, pf?.dataset.maxLane || finalHtml.match(/data-row-id="p_final"[^>]*data-max-lane="(-?\d+)"/)?.[1]],
      ['2', '1', '0', '-1'],
      'staircase maxLane corridor must step cleanly 2 -> 1 -> 0 -> -1'
    );
    const mergeIdx = finalHtml.indexOf('data-row-type="merge"');
    const noiseIdx = finalHtml.indexOf('data-row-id="noise_mid"');
    assert.ok(mergeIdx >= 0 && noiseIdx > mergeIdx, 'noise_group must stay after wave merge and never cut between fork and branch cards');
  }

  // 3. Synchronous 2-branch return -> single wave_checkpoint with no --merge-band-extra, shared co-point, >=10px avatar clearance
  {
    const hSync = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: true, phase: 'integrating_partial', label: '已收回 2/3 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_sync',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:05:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 's0', lane: 'subagent', providerLabel: 'S0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '仍在跑' },
          { id: 's1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '同步完成 1' },
          { id: 's2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '同步完成 2' }
        ]
      }]
    });
    const syncCps = hSync.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint');
    assert.equal(syncCps.length, 1, 'synchronous 2-branch return must merge into a single wave_checkpoint');
    assert.equal(syncCps[0].style.getPropertyValue('--merge-band-extra'), '', 'synchronous 2-branch co-point return must NOT add --merge-band-extra');
    const syncDots = getMergeDotsByBranch(hSync);
    const ys1 = syncDots.get('s1');
    const ys2 = syncDots.get('s2');
    assert.ok(Number.isFinite(ys1) && Number.isFinite(ys2), 'both synchronous branches must emit merge dots');
    assert.equal(ys1, ys2, `synchronous cluster dots must share exact co-point yMerge (got ${ys1} vs ${ys2})`);
    const cpAv = syncCps[0].querySelector('.rail-avatar').getBoundingClientRect();
    assert.ok(cpAv.top - Math.max(ys1, ys2) >= 10, `lowest synchronous dot must stay >=10px above checkpoint avatar (got ${cpAv.top - Math.max(ys1, ys2)})`);
  }

  // 4. R1 regression: hovered floating bubble does not fade out when queuedDeliver sees branch flipped back to running
  {
    const hHover = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialNodes: [{
        id: 'p_hv',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:10:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'hv_old', lane: 'subagent', providerLabel: 'Old · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '基线' }
        ]
      }]
    });
    await hHover.pushNodes([
      {
        id: 'p_hv',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:10:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'hv_old', lane: 'subagent', providerLabel: 'Old · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '基线' }
        ]
      },
      {
        id: 'p_hv2',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '03:10:05',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'hv_b', lane: 'subagent', providerLabel: 'HV · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '执行中' }
        ]
      }
    ], 'v563-hv-run');
    hHover.advanceNow(3000);
    hHover.runDueTimeouts();
    const hvBubble = hHover.getFloatBubbles().find((b) => b.dataset.bubbleKey === 'branch:hv_b');
    assert.ok(hvBubble, 'hv_b ack bubble must appear');
    // Queue a deliver update, hover the bubble, then flip branch back to running before timer fires
    await hHover.pushNodes([
      {
        id: 'p_hv',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:10:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'hv_old', lane: 'subagent', providerLabel: 'Old · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '基线' }
        ]
      },
      {
        id: 'p_hv2',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '03:10:05',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'hv_b', lane: 'subagent', providerLabel: 'HV · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '短暂完成' }
        ]
      }
    ], 'v563-hv-ok');
    hHover.emit(hvBubble, 'mouseenter', {});
    await hHover.pushNodes([
      {
        id: 'p_hv',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:10:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'hv_old', lane: 'subagent', providerLabel: 'Old · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '基线' }
        ]
      },
      {
        id: 'p_hv2',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '03:10:05',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'hv_b', lane: 'subagent', providerLabel: 'HV · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '翻回执行中' }
        ]
      }
    ], 'v563-hv-flip');
    hHover.advanceNow(10000);
    hHover.runDueTimeouts();
    assert.equal(hvBubble.classList.contains('is-fading-out'), false, 'hovered bubble must NOT prematurely fade out after branch flips back to running');
  }

  // 5. R1 regression: mixed missing-timestamp branches sort deterministically & transitively
  {
    const hMix = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [{
        id: 'p_mix',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:15:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'mx_0', lane: 'subagent', providerLabel: 'M0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '仅 step' },
          { id: 'mx_1', lane: 'subagent', providerLabel: 'M1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedMs: 1700000002000, briefSummary: '仅 ms' },
          { id: 'mx_2', lane: 'subagent', providerLabel: 'M2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.2, briefSummary: '仅 dur' }
        ]
      }]
    });
    const mixDots = getMergeDotsByBranch(hMix);
    assert.equal(mixDots.size, 3, 'mixed missing-timestamp wave must render all 3 merge dots deterministically without throwing');
    assert.ok(mixDots.get('mx_0') < mixDots.get('mx_1') && mixDots.get('mx_1') < mixDots.get('mx_2'), 'mixed missing-timestamp fallback must stay stably ordered mx_0 < mx_1 < mx_2');
  }

  // 6. R1 Repro #1: set-independent sort order when a later branch arrives missing step/ms
  {
    const hStab = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_stab',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '03:20:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'st_a', lane: 'subagent', providerLabel: 'SA · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'A' },
          { id: 'st_b', lane: 'subagent', providerLabel: 'SB · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'B' },
          { id: 'st_c', lane: 'subagent', providerLabel: 'SC · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'C' }
        ]
      }]
    });
    hStab.advanceNow(500);
    await hStab.pushNodes([{
      id: 'p_stab',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '03:20:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 'st_a', lane: 'subagent', providerLabel: 'SA · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, durationSec: 10, briefSummary: 'A 完' },
        { id: 'st_b', lane: 'subagent', providerLabel: 'SB · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 20, durationSec: 2, briefSummary: 'B 完' },
        { id: 'st_c', lane: 'subagent', providerLabel: 'SC · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'C 跑' }
      ]
    }], 'v563-stab-1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 2/3 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    hStab.advanceNow(2000);
    hStab.runDueTimeouts();
    const htmlStab1 = hStab.getHtml();
    const aIdx1 = htmlStab1.indexOf('data-checkpoint-id="cp:p_stab:st_a"');
    const bIdx1 = htmlStab1.indexOf('data-checkpoint-id="cp:p_stab:st_b"');
    assert.ok(aIdx1 >= 0 && bIdx1 > aIdx1, 'batch 1 must order cp st_a (1/3) before cp st_b (2/3)');
    const dotsStab1 = getMergeDotsByBranch(hStab);
    assert.ok(dotsStab1.get('st_a') < dotsStab1.get('st_b'), 'batch 1 must satisfy yA < yB');

    hStab.advanceNow(500);
    await hStab.pushNodes([{
      id: 'p_stab',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '03:20:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 'st_a', lane: 'subagent', providerLabel: 'SA · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, durationSec: 10, briefSummary: 'A 完' },
        { id: 'st_b', lane: 'subagent', providerLabel: 'SB · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 20, durationSec: 2, briefSummary: 'B 完' },
        { id: 'st_c', lane: 'subagent', providerLabel: 'SC · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 5, briefSummary: 'C 完（缺 step/ms）' }
      ]
    }], 'v563-stab-2', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    const htmlStab2 = hStab.getHtml();
    const aIdx2 = htmlStab2.indexOf('data-checkpoint-id="cp:p_stab:st_a"');
    const bIdx2 = htmlStab2.indexOf('data-checkpoint-id="cp:p_stab:st_b"');
    assert.ok(aIdx2 >= 0 && bIdx2 > aIdx2, 'batch 2 adding missing-step st_c must NEVER flip st_a and st_b');
    assert.match(htmlStab2.slice(aIdx2, bIdx2), /已收回 1\/3 路/, 'cp st_a must keep 已收回 1/3 路');
    assert.match(htmlStab2.slice(bIdx2), /已收回 2\/3 路/, 'cp st_b must keep 已收回 2/3 路');
    const dotsStab2 = getMergeDotsByBranch(hStab);
    assert.ok(
      dotsStab2.get('st_a') < dotsStab2.get('st_b') && dotsStab2.get('st_b') < dotsStab2.get('st_c'),
      `batch 2 merge dots must stay ordered A < B < C (got ${dotsStab2.get('st_a')}, ${dotsStab2.get('st_b')}, ${dotsStab2.get('st_c')})`
    );
  }

  // 7. R1 Repro #2: turn-boundary lane release when running branch is followed by noise_group then next user turn
  {
    const hTurn = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [
        {
          id: 'p_t1',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '03:25:00',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            { id: 'b_run', lane: 'subagent', providerLabel: 'Run · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '跨轮遗留' }
          ]
        },
        { id: 'noise_t1', kind: 'noise_group', stepIndex: 2, timestamp: '03:25:01', count: 1, label: '已派发公告', items: [] },
        { id: 'u_t2', kind: 'user', stepIndex: 3, timestamp: '03:26:00', content: '新一轮提问' },
        {
          id: 'p_t2',
          kind: 'planner',
          stepIndex: 4,
          timestamp: '03:26:02',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            { id: 'b_t2', lane: 'subagent', providerLabel: 'T2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '新轮第 0 轨' }
          ]
        }
      ]
    });
    hTurn.emit(hTurn.ids.get('toggleNoiseCheck'), 'change', { target: { checked: true } });
    const turnHtml = hTurn.getHtml();
    const uT2MaxLane = turnHtml.match(/data-row-id="u_t2"[^>]*data-max-lane="(-?\d+)"/)?.[1];
    const bT2LaneIdx = turnHtml.match(/data-branch-id="b_t2"[^>]*data-lane-index="(\d+)"/)?.[1];
    assert.equal(uT2MaxLane, '-1', 'u_t2 after turn boundary must have maxLane=-1 (no leaked running lane)');
    assert.equal(bT2LaneIdx, '0', 'b_t2 in next turn must cleanly reuse lane 0');
  }

  // 8. R1 Repro #3: isPostDispatchWaitAnnounce exact 100 / 101 char length boundary
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v563-len-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const runLenCase = (tag, msg) => {
        const cid = `conv_v563_len_${tag}`;
        const logsDir = path.join(brainDir, cid, '.system_generated', 'logs');
        fs.mkdirSync(logsDir, { recursive: true });
        const s1 = 'dddd0000-0000-4000-8000-000000000001';
        const steps = [
          { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-20T10:30:00+08:00', content: '长度边界测试' },
          {
            type: 'PLANNER_RESPONSE',
            step_index: 1,
            created_at: '2026-12-20T10:30:02+08:00',
            model: 'gemini-4-neon',
            tool_calls: [{ id: `l_${tag}`, name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Len', Prompt: 'len' } }]
          },
          { type: 'GENERIC', step_index: 2, created_at: '2026-12-20T10:30:03+08:00', status: 'DONE', content: `{"conversationId":"${s1}"}` },
          { type: 'PLANNER_RESPONSE', step_index: 3, created_at: '2026-12-20T10:30:04+08:00', model: 'gemini-4-neon', content: msg, tool_calls: [] }
        ];
        fs.writeFileSync(path.join(logsDir, 'transcript.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');
        return parseConversationTimeline(cid, { brainDir, apiDataDir: path.join(tmpRoot, 'api-empty'), useSummaryCache: false });
      };
      const basePrefix = '已分轨并行派出子代理，请直接在左侧抽屉观摩动效，等待回传汇总';
      const pad100 = '静'.repeat(100 - basePrefix.length - 1);
      const msg100 = `${basePrefix}${pad100}。`;
      const msg101 = `${basePrefix}${pad100}待。`;
      assert.equal(msg100.length, 100);
      assert.equal(msg101.length, 101);
      const tl100 = runLenCase('100', msg100);
      const tl101 = runLenCase('101', msg101);
      assert.equal(tl100.nodes.filter((n) => n.kind === 'planner').length, 1, '100-char wait announce must fold into noise_group');
      assert.ok(tl100.nodes.some((n) => n.kind === 'noise_group'), '100-char wait announce must emit noise_group');
      assert.equal(tl101.nodes.filter((n) => n.kind === 'planner').length, 2, '101-char wait announce must NOT fold (>100 guard)');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }
});

test('Capture 20261222-044341 regression: in-flight missing GENERIC, thinking turnKey, ok->running ledger reset, and shift lead timing', async () => {
  // 1. parser.mjs: missing GENERIC on tail run_command stays running (no premature ok -> running rollback)
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-inflight-gen-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const convId = 'conv_inflight_044341_aaaa';
      const logDir = path.join(brainDir, convId, '.system_generated', 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      const tp = path.join(logDir, 'transcript.jsonl');
      const writeSteps = (arr) => fs.writeFileSync(tp, arr.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
      const parse = (isHostRunning = true) => parseConversationTimeline(convId, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map([[convId, { title: 'InFlight', status: isHostRunning ? 'CASCADE_RUN_STATUS_RUNNING' : 'CASCADE_RUN_STATUS_IDLE', isHostRunning }]])
      });

      const sUser = { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T04:43:00+08:00', content: '执行代码复审' };
      const sDisp = {
        type: 'PLANNER_RESPONSE',
        step_index: 152,
        created_at: '2026-12-22T04:43:20+08:00',
        model: 'gemini-helium-high',
        content: '',
        tool_calls: [
          { id: 'tc1', name: 'run_command', args: { CommandLine: 'python astra_peer_review.py --reviewer astra --round 1', toolSummary: 'Astra review' } }
        ]
      };

      // 1a. Tail PLANNER_RESPONSE without GENERIC yet -> running + waiting_branches
      writeSteps([sUser, sDisp]);
      const tlInFlight = parse(true);
      const brInFlight = tlInFlight.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.ok(brInFlight, 'in-flight branch must exist');
      assert.equal(brInFlight.status, 'running');
      assert.equal(brInFlight.statusLabel, '启动执行中');
      assert.equal(brInFlight.isAsync, true);
      assert.equal(brInFlight.completedStepIndex, null);
      assert.equal(brInFlight.completedMs, null);
      assert.equal(tlInFlight.liveActivity.phase, 'waiting_branches');
      assert.equal(tlInFlight.liveActivity.active, false);

      // 1b. Parallel [update_focus(GENERIC done), run_command(missing GENERIC)] -> still running + waiting_branches
      const sDispPar = {
        type: 'PLANNER_RESPONSE',
        step_index: 152,
        created_at: '2026-12-22T04:43:20+08:00',
        model: 'gemini-helium-high',
        content: '',
        tool_calls: [
          { id: 'tc0', name: 'update_focus', args: { focus: 'Reviewing' } },
          { id: 'tc1', name: 'run_command', args: { CommandLine: 'python astra_peer_review.py --reviewer astra --round 1', toolSummary: 'Astra review' } }
        ]
      };
      const sFocusGen = { type: 'GENERIC', step_index: 153, status: 'DONE', created_at: '2026-12-22T04:43:21+08:00', content: 'OK' };
      writeSteps([sUser, sDispPar, sFocusGen]);
      const tlPar = parse(true);
      const brPar = tlPar.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.equal(brPar?.status, 'running', 'parallel missing GENERIC branch must stay running');
      assert.equal(tlPar.liveActivity.phase, 'waiting_branches', 'passive update_focus + in-flight external branch must yield waiting_branches');

      // 1c. WaitMsBeforeAsync expires and emits background task id -> smoothly remains running
      const taskId = `${convId}/task-153`;
      const sBgGen = {
        type: 'GENERIC',
        step_index: 153,
        status: 'RUNNING',
        created_at: '2026-12-22T04:43:25+08:00',
        content: `Created At: 2026-12-22T04:43:20+08:00\nTool is running as a background task with task id: ${taskId}`
      };
      writeSteps([sUser, sDisp, sBgGen]);
      const tlBg = parse(true);
      const brBg = tlBg.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.equal(brBg?.status, 'running');
      assert.equal(brBg?.statusLabel, '后台执行中');
      assert.equal(brBg?.completedStepIndex, null);

      // 1d. Sync fast completion -> smoothly transitions to ok
      const sSyncOk = {
        type: 'GENERIC',
        step_index: 153,
        status: 'DONE',
        created_at: '2026-12-22T04:43:22+08:00',
        content: 'Created At: 2026-12-22T04:43:20+08:00\nCompleted At: 2026-12-22T04:43:22+08:00\nCommand exited with code 0.\nVERDICT: APPROVE'
      };
      writeSteps([sUser, sDisp, sSyncOk]);
      const brOk = parse(true).nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.equal(brOk?.status, 'ok');
      assert.equal(brOk?.statusLabel, '复审通过');
      assert.equal(brOk?.completedStepIndex, 153);

      // 1e. Historical missing GENERIC followed by later PLANNER_RESPONSE -> must NOT hang in running
      const sLater = { type: 'PLANNER_RESPONSE', step_index: 154, created_at: '2026-12-22T04:43:30+08:00', model: 'gemini-helium-high', content: '继续下一步。' };
      writeSteps([sUser, sDisp, sLater]);
      const brHist = parse(false).nodes.find((n) => n.id === 'plan-152')?.branches?.[0];
      assert.ok(brHist && brHist.status !== 'running', 'historical missing GENERIC with later planner must not stay running');

      // 1f. Missing GENERIC followed by server restart -> blocked
      const sRestart = { type: 'SYSTEM_MESSAGE', step_index: 154, created_at: '2026-12-22T04:43:28+08:00', content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-22T04:43:28+08:00 sender=system content=[Notice] All your subagents and background tasks have been stopped due to server restart.\n</SYSTEM_MESSAGE>' };
      writeSteps([sUser, sDisp, sRestart]);
      const brRestart = parse(false).nodes.find((n) => n.id === 'plan-152')?.branches?.[0];
      assert.equal(brRestart?.status, 'blocked');
      assert.equal(brRestart?.statusLabel, '服务重启中断');

      // 1g. Idle host + tail missing GENERIC without restart notice -> blocked (执行未返回) + idle
      writeSteps([sUser, sDisp]);
      const tlIdleMissing = parse(false);
      const brIdleMissing = tlIdleMissing.nodes.find((n) => n.id === 'plan-152')?.branches?.[0];
      assert.equal(brIdleMissing?.status, 'blocked', 'idle host missing GENERIC must not stay running or ok');
      assert.equal(brIdleMissing?.statusLabel, '执行未返回');
      assert.equal(tlIdleMissing.liveActivity.phase, 'idle');

      // 1h. Nested subagent tail missing GENERIC: server restart -> 服务重启中断; idle without restart -> 执行未返回
      const subRestartId = '11111111-2222-4333-8444-555555555555';
      const subIdleId = '11111111-2222-4333-8444-666666666666';
      const writeSubSteps = (sid, arr) => {
        const sLogDir = path.join(brainDir, sid, '.system_generated', 'logs');
        fs.mkdirSync(sLogDir, { recursive: true });
        fs.writeFileSync(path.join(sLogDir, 'transcript.jsonl'), arr.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
      };
      const makeParentInvokeSteps = (sid) => ([
        sUser,
        {
          type: 'PLANNER_RESPONSE',
          step_index: 152,
          created_at: '2026-12-22T04:43:20+08:00',
          model: 'gemini-helium-high',
          content: '',
          tool_calls: [{ id: 'tc-sub', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'SubWorker', Prompt: 'run review' } }]
        },
        {
          type: 'GENERIC',
          step_index: 153,
          status: 'DONE',
          created_at: '2026-12-22T04:43:21+08:00',
          content: JSON.stringify({ conversationId: sid })
        }
      ]);
      const parseWithSummaries = (extraSummaries) => parseConversationTimeline(convId, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map([
          [convId, { title: 'InFlight', status: 'CASCADE_RUN_STATUS_RUNNING', isHostRunning: true }],
          ...extraSummaries
        ])
      });
      const subUser = { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T04:43:22+08:00', content: 'run review' };
      const subDisp = {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T04:43:23+08:00',
        model: 'gemini-flash',
        content: '',
        tool_calls: [{ id: 'tc-s1', name: 'run_command', args: { CommandLine: 'python astra_peer_review.py --reviewer astra --round 1', toolSummary: 'Nested Astra' } }]
      };
      const subRestart = {
        type: 'SYSTEM_MESSAGE',
        step_index: 2,
        created_at: '2026-12-22T04:43:29+08:00',
        content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-22T04:43:29+08:00 sender=system content=[Notice] All your subagents and background tasks have been stopped due to server restart.\n</SYSTEM_MESSAGE>'
      };

      writeSteps(makeParentInvokeSteps(subRestartId));
      writeSubSteps(subRestartId, [subUser, subDisp, subRestart]);
      const parentRestartBr = parseWithSummaries([[subRestartId, { title: 'SubR', status: 'CASCADE_RUN_STATUS_RUNNING', isHostRunning: true }]])
        .nodes.find((n) => n.id === 'plan-152')?.branches?.[0];
      assert.equal(parentRestartBr?.nestedExternal?.[0]?.status, 'blocked', 'nested missing GENERIC followed by server restart must be blocked');
      assert.equal(parentRestartBr?.nestedExternal?.[0]?.statusLabel, '服务重启中断');

      writeSteps(makeParentInvokeSteps(subIdleId));
      writeSubSteps(subIdleId, [subUser, subDisp]);
      const parentIdleBr = parseWithSummaries([[subIdleId, { title: 'SubI', status: 'CASCADE_RUN_STATUS_IDLE', isHostRunning: false }]])
        .nodes.find((n) => n.id === 'plan-152')?.branches?.[0];
      assert.equal(parentIdleBr?.nestedExternal?.[0]?.status, 'blocked', 'nested missing GENERIC when subagent idle must be blocked');
      assert.equal(parentIdleBr?.nestedExternal?.[0]?.statusLabel, '执行未返回');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  // 2. app.js: thinking row carries data-turn-key, ok->running clears ledgers, and shift lead does not double-count shiftTailMs
  {
    const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
    // Check getTimelineRowKey uses turnKey for thinking rows
    assert.match(appSrc, /if\s*\(rt === 'thinking'\)\s*\{[\s\S]*?rowEl\.dataset\.turnKey[\s\S]*?thinking:\$\{rowEl\.dataset\.rowId \|\| '__live_thinking__'\}\$\{tk \? `:\$\{tk\}` : ''\}/);
    // Check shift lead computes max(baseCameraLeadMs, shiftFinishRelMs) instead of cameraLeadMs + shiftTailMs
    assert.match(appSrc, /const batchLeadMs = shiftDurMs > 0\s*\? Math\.max\(baseCameraLeadMs, shiftFinishRelMs\)\s*: baseCameraLeadMs;/);
    // Check dispatch-run shift guard only skips before avatarOffsetMs
    assert.match(appSrc, /if\s*\(activeBr\?\.type === 'dispatch-run'\)\s*\{[\s\S]*?if\s*\(activeBr\.elapsed < brAvatarOff\)\s*continue;/);
    // Check drawGitGraphSvg uses nowMs()
    assert.doesNotMatch(appSrc, /const prefersReducedMotion = Boolean\(window\.matchMedia\?\.\('\(prefers-reduced-motion: reduce\)'\)\?\.matches\);\s*\n\s*const now = Date\.now\(\);/);

    const hRelay = await createV546FlowHarness({
      scrollable: true,
      isDrawer: true,
      innerWidth: 406,
      initialLiveActivity: { active: true, phase: 'integrating', label: '正在整合', model: 'gemini-helium-high', turnKey: 'plan-147:done2', isHostRunning: true },
      initialNodes: [
        { id: 'plan-147', kind: 'planner', stepIndex: 147, timestamp: '04:43:09', hasRealText: true, conclusion: '前序结论', branches: [] }
      ]
    });
    assert.match(hRelay.getHtml(), /data-row-type="thinking"[^>]*data-turn-key="plan-147:done2"/, 'thinking row must render data-turn-key');

    hRelay.advanceNow(1000);
    await hRelay.pushNodes([
      { id: 'plan-147', kind: 'planner', stepIndex: 147, timestamp: '04:43:09', hasRealText: true, conclusion: '前序结论', branches: [] },
      {
        id: 'plan-152',
        kind: 'planner',
        stepIndex: 152,
        timestamp: '04:43:20',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br-152-0', lane: 'review', providerLabel: 'GPT-6.3-Astra', modeTag: 'auto-peer-review', status: 'ok', statusLabel: '复审完成', durationSec: 0, briefSummary: 'ok' }
        ]
      }
    ], 'cap-ok-step', { liveActivity: { active: true, phase: 'tool_reasoning', label: '正在推理', model: 'gemini-helium-high', turnKey: 'plan-152:done3', isHostRunning: true } });
    assert.match(hRelay.getHtml(), /data-row-type="thinking"[^>]*data-turn-key="plan-152:done3"/, 'next round thinking row must advance data-turn-key');

    // Simulate ok -> running rollback: must clear merge-choreo and branch fast-roundtrip anims
    hRelay.advanceNow(200);
    await hRelay.pushNodes([
      { id: 'plan-147', kind: 'planner', stepIndex: 147, timestamp: '04:43:09', hasRealText: true, conclusion: '前序结论', branches: [] },
      {
        id: 'plan-152',
        kind: 'planner',
        stepIndex: 152,
        timestamp: '04:43:20',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br-152-0', lane: 'review', providerLabel: 'GPT-6.3-Astra', modeTag: 'auto-peer-review', status: 'running', statusLabel: '后台执行中', isAsync: true, briefSummary: 'running' }
        ]
      }
    ], 'cap-rollback-run', { liveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-helium-high', turnKey: 'plan-152:done2', isHostRunning: true } });
    assert.doesNotMatch(hRelay.getHtml(), /is-flow-fast-roundtrip/, 'ok -> running rollback must clear fast-roundtrip anim class');
    assert.doesNotMatch(hRelay.getHtml(), /is-merge-choreo/, 'ok -> running rollback must clear merge-choreo anim class');
    assert.doesNotMatch(hRelay.getHtml(), /data-row-type="thinking"/, 'waiting_branches rollback must remove bottom thinking row');

    // Insert plan-154 between fork:plan-152 and br-152-0(running) -> shiftRuntime timing must be bounded
    hRelay.timelineScroll.clientHeight = 1231;
    hRelay.setAsyncRaf(true);
    hRelay.advanceNow(1000);
    await hRelay.pushNodes([
      { id: 'plan-147', kind: 'planner', stepIndex: 147, timestamp: '04:43:09', hasRealText: true, conclusion: '前序结论', branches: [] },
      {
        id: 'plan-152',
        kind: 'planner',
        stepIndex: 152,
        timestamp: '04:43:20',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br-152-0', lane: 'review', providerLabel: 'GPT-6.3-Astra', modeTag: 'auto-peer-review', status: 'running', statusLabel: '后台执行中', isAsync: true, briefSummary: 'running' }
        ]
      },
      { id: 'plan-154', kind: 'planner', stepIndex: 154, timestamp: '04:43:33', hasRealText: true, conclusion: '中间播报', branches: [] }
    ], 'cap-insert-154', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-helium-high', turnKey: 'plan-154:done2', isHostRunning: true } });
    const movingRow = hRelay.getDynamicRows().find((r) => r.dataset?.branchId === 'br-152-0');
    assert.ok(movingRow?.classList.contains('is-shift-moving'), 'br-152-0 must smoothly shift down when plan-154 inserts');
    const plan154El = hRelay.getDynamicRows().find((r) => r.dataset?.rowId === 'plan-154');
    assert.ok(plan154El?.classList.contains('is-shift-staging'), 'newly inserted plan-154 must stage until shift finishes');
    // Advance clock past shift window and assert moving/staging classes clear cleanly
    hRelay.advanceNow(1800);
    hRelay.runDueTimeouts();
    hRelay.stepRaf();
    if (movingRow?.classList.contains('is-shift-moving')) {
      hRelay.advanceNow(600);
      hRelay.runDueTimeouts();
      hRelay.stepRaf();
    }
    assert.equal(movingRow?.classList.contains('is-shift-moving'), false, 'br-152-0 must clear is-shift-moving once shift completes');
    assert.equal(plan154El?.classList.contains('is-shift-staging'), false, 'plan-154 must clear is-shift-staging once shift completes');
    hRelay.setAsyncRaf(false);

    // 3. Clock-domain isolation: wall-clock scrollAnimEndAtMs vs virtual replay clock (prevents 8.6h S4 jump) & ResizeObserver protection
    assert.match(appSrc, /function\s+getRemainingAutoScrollMs\s*\(/, 'app.js must define getRemainingAutoScrollMs helper');
    assert.doesNotMatch(appSrc, /scrollRuntime\.scrollAnimEndAtMs\s*>\s*(?:fireNow|renderNow|now)\b/, 'virtual clock checks must not compare directly against wall-clock scrollAnimEndAtMs');
    assert.match(appSrc, /getActiveFlowEndAtMs\(nowMs\(\)\)\s*>\s*0/, 'ResizeObserver must query getActiveFlowEndAtMs(nowMs())');

    const clockInitNodes = [
      { id: 'c_u0', kind: 'user', stepIndex: 1, timestamp: '04:42:00', content: '起始问题' },
      { id: 'c_p1', kind: 'planner', stepIndex: 2, timestamp: '04:42:05', hasRealText: true, conclusion: '分析 1', branches: [] },
      { id: 'c_p2', kind: 'planner', stepIndex: 3, timestamp: '04:42:10', hasRealText: true, conclusion: '分析 2', branches: [] },
      { id: 'c_p3', kind: 'planner', stepIndex: 4, timestamp: '04:42:15', hasRealText: true, conclusion: '分析 3', branches: [] },
      { id: 'c_p4', kind: 'planner', stepIndex: 5, timestamp: '04:42:20', hasRealText: true, conclusion: '分析 4', branches: [] }
    ];
    const hClock = await createV546FlowHarness({
      scrollable: true,
      isDrawer: true,
      innerWidth: 406,
      initialNodes: clockInitNodes
    });
    let virtualNow = 1700000000000 - 30984000;
    const transitions = [];
    hClock.window.AgyTimelineDiag = {
      isReplayMode: () => true,
      getVirtualNowMs: () => virtualNow,
      recordChoreoTransition: (ledgerName, key, _before, after, reason) => {
        if (after) transitions.push({ ledgerName, key, after, reason });
      }
    };
    hClock.setAsyncRaf(true);
    hClock.advanceNow(500);
    virtualNow += 500;
    hClock.setNextScrollHeight(700);
    await hClock.pushNodes([
      ...clockInitNodes,
      { id: 'c_p5', kind: 'planner', stepIndex: 6, timestamp: '04:42:30', hasRealText: true, conclusion: '触发墙钟滚动', branches: [] }
    ], 'clk-b1');

    // Only 50ms elapsed -> wall-clock autoScrolling is still active while virtual clock is 8.6h behind
    hClock.advanceNow(50);
    virtualNow += 50;
    transitions.length = 0;
    hClock.setNextScrollHeight(960);
    await hClock.pushNodes([
      ...clockInitNodes,
      { id: 'c_p5', kind: 'planner', stepIndex: 6, timestamp: '04:42:30', hasRealText: true, conclusion: '触发墙钟滚动', branches: [] },
      {
        id: 'c_p6',
        kind: 'planner',
        stepIndex: 7,
        timestamp: '04:42:35',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br-clk-0', lane: 'review', providerLabel: 'GPT-6.3-Astra', modeTag: 'auto-peer-review', status: 'running', statusLabel: '启动执行中', isAsync: true, briefSummary: 'running' }
        ]
      }
    ], 'clk-b2');
    const b2Leads = transitions
      .map((t) => Number(t.after?.scrollLeadMs))
      .filter((v) => Number.isFinite(v));
    assert.ok(b2Leads.length > 0, 'batch 2 must record scrollLeadMs');
    assert.ok(b2Leads.every((v) => v >= 0 && v < 10000), `scrollLeadMs must stay bounded (<10000ms), got ${JSON.stringify(b2Leads)}`);
    const b2Delays = hClock.getPendingTimeoutDelays();
    assert.ok(b2Delays.every((d) => d >= 0 && d < 15000), `deferred scroll timeout delays must stay bounded (<15000ms), got ${JSON.stringify(b2Delays)}`);

    // Finish wall-clock scroll while virtual-clock choreo entries are still active -> ResizeObserver must not snap to bottom
    hClock.advanceNow(1200);
    hClock.stepRaf();
    hClock.timelineScroll.scrollTop = 100;
    hClock.timelineScroll.clientWidth = 420;
    hClock.triggerResizeObserver();
    assert.equal(hClock.timelineScroll.scrollTop, 100, 'ResizeObserver must preserve scrollTop while virtual-clock choreo is still active');
    hClock.setAsyncRaf(false);
  }
});

test('Paper QA _reportedCosts reserves matching ledgers, prevents overlap double-counting, and isolates from other lanes', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-paper-qa-reg-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    fs.mkdirSync(apiDir, { recursive: true });

    const makeStep = (idx, startTs, endTs, cmd, body, status = 'DONE', toolSummary = `cmd_${idx}`) => [
      {
        type: 'PLANNER_RESPONSE',
        step_index: idx,
        created_at: startTs,
        model: 'gemini-4-neon',
        tool_calls: [{ id: `tc_${idx}`, name: 'run_command', args: { CommandLine: cmd, toolSummary } }]
      },
      {
        type: 'GENERIC',
        step_index: idx + 1,
        created_at: endTs,
        status,
        content: `Created At: ${startTs}\nCompleted At: ${endTs}\n${body}`
      }
    ];

    const writeConv = (convId, steps) => {
      const logDir = path.join(brainDir, convId, '.system_generated', 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      fs.writeFileSync(
        path.join(logDir, 'transcript.jsonl'),
        steps.map((o) => JSON.stringify(o)).join('\n') + '\n',
        'utf8'
      );
    };

    const convOverlap = 'conv_pqa_overlap_0001';
    const convIsolate = 'conv_pqa_isolate_0002';
    const convBackToBack = 'conv_pqa_b2b_0003';
    const convNested = 'conv_pqa_nested_0004';

    fs.writeFileSync(
      path.join(apiDir, 'usage_ledger.jsonl'),
      [
        // Scenario A: alpha (reported) and beta (unreported) overlapping
        JSON.stringify({
          id: 'pqa_alpha_gem',
          ts: '2026-12-22T10:00:15+08:00',
          model: 'gemini-4-pro',
          task: 'blind_review',
          note: 'chem-paper-builder paper_alpha',
          output_file: 'D:\\out\\alpha\\qa_report.md',
          cost_usd: 0.05,
          input_tokens: 1000,
          output_tokens: 200
        }),
        JSON.stringify({
          id: 'pqa_beta_gem',
          ts: '2026-12-22T10:00:25+08:00',
          model: 'gemini-4-pro',
          task: 'blind_review',
          note: 'chem-paper-builder paper_beta',
          output_file: 'D:\\out\\beta\\qa_report.md',
          cost_usd: 0.03,
          input_tokens: 600,
          output_tokens: 100
        }),
        // Scenario B: gamma (reported) overlapping with empty PaperQA + direct/offload/review
        JSON.stringify({
          id: 'pqa_gamma_gem',
          ts: '2026-12-22T10:10:15+08:00',
          model: 'gemini-4-pro',
          task: 'blind_review',
          note: 'chem-paper-builder paper_gamma',
          output_file: 'D:\\out\\gamma\\qa_report.md',
          cost_usd: 0.04,
          input_tokens: 500,
          output_tokens: 120
        }),
        // Scenario C: back-to-back without docx/file clues
        JSON.stringify({
          id: 'pqa_b2b_1',
          ts: '2026-12-22T10:20:10+08:00',
          model: 'gemini-4-pro',
          task: 'blind_review',
          note: 'chem-paper-builder',
          cost_usd: 0.02,
          input_tokens: 400,
          output_tokens: 80
        }),
        JSON.stringify({
          id: 'pqa_b2b_2',
          ts: '2026-12-22T10:20:35+08:00',
          model: 'gemini-4-pro',
          task: 'blind_review',
          note: 'chem-paper-builder',
          cost_usd: 0.06,
          input_tokens: 1200,
          output_tokens: 300
        }),
        // Scenario E (Astra R1 blocking #1): nested output dirs (D:\out vs D:\out\beta) with no docx clue
        JSON.stringify({
          id: 'pqa_nest_a',
          ts: '2026-12-22T10:25:15+08:00',
          model: 'gemini-4-pro',
          task: 'blind_review',
          note: 'chem-paper-builder',
          output_file: 'D:\\out\\gate3_a.md',
          cost_usd: 0.04,
          input_tokens: 400,
          output_tokens: 100
        }),
        JSON.stringify({
          id: 'pqa_nest_b',
          ts: '2026-12-22T10:25:20+08:00',
          model: 'gemini-4-pro',
          task: 'blind_review',
          note: 'chem-paper-builder',
          output_file: 'D:\\out\\beta\\gate3_b.md',
          cost_usd: 0.09,
          input_tokens: 900,
          output_tokens: 200
        })
      ].join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(apiDir, 'deepseek_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'pqa_alpha_ds',
          ts: '2026-12-22T10:00:20+08:00',
          model: 'deepseek-flash',
          task: 'blind_review',
          note: 'chem-paper-builder paper_alpha',
          output_file: 'D:\\out\\alpha\\gate3_ds.md',
          cost_cny: 0.12,
          input_tokens: 2000,
          output_tokens: 400
        }),
        JSON.stringify({
          id: 'pqa_beta_ds',
          ts: '2026-12-22T10:00:30+08:00',
          model: 'deepseek-flash',
          task: 'blind_review',
          note: 'chem-paper-builder paper_beta',
          output_file: 'D:\\out\\beta\\gate3_ds.md',
          cost_cny: 0.08,
          input_tokens: 1400,
          output_tokens: 300
        }),
        JSON.stringify({
          id: 'pqa_gamma_ds',
          ts: '2026-12-22T10:10:20+08:00',
          model: 'deepseek-flash',
          task: 'blind_review',
          note: 'chem-paper-builder paper_gamma',
          output_file: 'D:\\out\\gamma\\gate3_ds.md',
          cost_cny: 0.09,
          input_tokens: 900,
          output_tokens: 200
        }),
        JSON.stringify({
          id: 'pqa_nest_exact',
          ts: '2026-12-22T10:25:21+08:00',
          model: 'deepseek-flash',
          task: 'blind_review',
          note: 'chem-paper-builder',
          output_file: 'D:\\out\\beta\\qa_report.md',
          cost_cny: 0.15,
          input_tokens: 1500,
          output_tokens: 350
        })
      ].join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(apiDir, 'gpt_relay_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'pqa_gamma_gpt',
          ts: '2026-12-22T10:10:22+08:00',
          provider: 'gpt_relay',
          model: 'gpt-6.3-astra',
          task: 'blind_review',
          note: 'chem-paper-builder paper_gamma',
          output_file: 'D:\\out\\gamma\\gate3_gpt.md',
          cost_cny: 0.03,
          input_tokens: 300,
          output_tokens: 100
        })
      ].join('\n') + '\n',
      'utf8'
    );

    // Scenario A: overlapping Paper QA (alpha has reported cost, beta does not)
    writeConv(convOverlap, [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T10:00:00+08:00', content: '重叠质检防重复计费' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T10:00:05+08:00',
        model: 'gemini-4-neon',
        tool_calls: [
          {
            id: 'oa1',
            name: 'run_command',
            args: { CommandLine: 'python run_paper_qa.py --docx D:\\papers\\paper_alpha.docx --out-dir D:\\out\\alpha', toolSummary: 'QA alpha' }
          },
          {
            id: 'oa2',
            name: 'run_command',
            args: { CommandLine: 'python run_paper_qa.py --docx D:\\papers\\paper_beta.docx --out-dir D:\\out\\beta', toolSummary: 'QA beta' }
          }
        ]
      },
      {
        type: 'GENERIC',
        step_index: 2,
        created_at: '2026-12-22T10:00:40+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:00:05+08:00\nCompleted At: 2026-12-22T10:00:40+08:00\nCommand exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0\n费用: $0.050 USD + ¥0.12 CNY'
      },
      {
        type: 'GENERIC',
        step_index: 3,
        created_at: '2026-12-22T10:00:45+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:00:05+08:00\nCompleted At: 2026-12-22T10:00:45+08:00\nCommand exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0'
      }
    ]);

    // Scenario B: gamma (reported) overlapping with empty PaperQA + direct deepseek + gemini_offload + astra_peer_review
    writeConv(convIsolate, [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T10:10:00+08:00', content: '跨通道账本隔离' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T10:10:00+08:00',
        model: 'gemini-4-neon',
        tool_calls: [
          {
            id: 'ib1',
            name: 'run_command',
            args: { CommandLine: 'python run_paper_qa.py --docx D:\\papers\\paper_gamma.docx --out-dir D:\\out\\gamma', toolSummary: 'QA gamma' }
          },
          {
            id: 'ib2',
            name: 'run_command',
            args: { CommandLine: 'python run_paper_qa.py --docx D:\\papers\\paper_empty.docx --out-dir D:\\out\\empty', toolSummary: 'QA empty' }
          },
          {
            id: 'ib3',
            name: 'run_command',
            args: { CommandLine: 'python deepseek_client.py ask --prompt "hi"', toolSummary: 'DS direct' }
          },
          {
            id: 'ib4',
            name: 'run_command',
            args: { CommandLine: 'python -X utf8 gemini_offload.py text a.txt', toolSummary: 'Gemini offload' }
          },
          {
            id: 'ib5',
            name: 'run_command',
            args: { CommandLine: 'python astra_peer_review.py --reviewer astra --round 1', toolSummary: 'Astra review' }
          }
        ]
      },
      {
        type: 'GENERIC',
        step_index: 2,
        created_at: '2026-12-22T10:10:40+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:10:00+08:00\nCompleted At: 2026-12-22T10:10:40+08:00\nCommand exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0\n费用: $0.040 USD + ¥0.12 CNY'
      },
      {
        type: 'GENERIC',
        step_index: 3,
        created_at: '2026-12-22T10:10:25+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:10:05+08:00\nCompleted At: 2026-12-22T10:10:25+08:00\nCommand exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0'
      },
      {
        type: 'GENERIC',
        step_index: 4,
        created_at: '2026-12-22T10:10:25+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:10:05+08:00\nCompleted At: 2026-12-22T10:10:25+08:00\nCommand exited with code 0.'
      },
      {
        type: 'GENERIC',
        step_index: 5,
        created_at: '2026-12-22T10:10:25+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:10:05+08:00\nCompleted At: 2026-12-22T10:10:25+08:00\nCommand exited with code 0.'
      },
      {
        type: 'GENERIC',
        step_index: 6,
        created_at: '2026-12-22T10:10:25+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:10:05+08:00\nCompleted At: 2026-12-22T10:10:25+08:00\nCommand exited with code 0.\nVERDICT: APPROVE'
      }
    ]);

    // Scenario C: back-to-back Paper QA with 5s gap (inside task 1's endMs + 30s tail window)
    writeConv(convBackToBack, [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T10:20:00+08:00', content: '背靠背质检不抢占尾窗账本' },
      ...makeStep(
        1,
        '2026-12-22T10:20:00+08:00',
        '2026-12-22T10:20:20+08:00',
        'python run_paper_qa.py --docx D:\\papers\\first.docx --out-dir D:\\out\\first',
        'Command exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0\n费用: $0.020 USD + ¥0.00 CNY',
        'DONE',
        'QA first'
      ),
      ...makeStep(
        3,
        '2026-12-22T10:20:25+08:00',
        '2026-12-22T10:20:45+08:00',
        'python run_paper_qa.py --docx D:\\papers\\second.docx --out-dir D:\\out\\second',
        'Command exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0',
        'DONE',
        'QA second'
      )
    ]);

    // Scenario E (Astra R1 blocking #1): nested output dirs (D:\out vs D:\out\beta)
    writeConv(convNested, [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T10:25:00+08:00', content: '嵌套输出目录不抢占账本' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T10:25:00+08:00',
        model: 'gemini-4-neon',
        tool_calls: [
          {
            id: 'ne1',
            name: 'run_command',
            args: { CommandLine: 'python run_paper_qa.py --docx D:\\papers\\nest_a.docx --out-dir D:\\out', toolSummary: 'QA nest A' }
          },
          {
            id: 'ne2',
            name: 'run_command',
            args: { CommandLine: 'python run_paper_qa.py --docx D:\\papers\\nest_b.docx --out-dir D:\\out\\beta', toolSummary: 'QA nest B' }
          }
        ]
      },
      {
        type: 'GENERIC',
        step_index: 2,
        created_at: '2026-12-22T10:25:22+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:25:00+08:00\nCompleted At: 2026-12-22T10:25:22+08:00\nCommand exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0\n费用: $0.040 USD + ¥0.00 CNY'
      },
      {
        type: 'GENERIC',
        step_index: 3,
        created_at: '2026-12-22T10:25:40+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-22T10:25:05+08:00\nCompleted At: 2026-12-22T10:25:40+08:00\nCommand exited with code 0.\nVERDICT=PASS\nP0=0 P1=0 P2=0'
      }
    ]);

    const parseOpts = {
      brainDir,
      apiDataDir: apiDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    };

    // Assert Scenario A
    const tlOverlap = parseConversationTimeline(convOverlap, parseOpts);
    const brOverlap = tlOverlap.nodes.flatMap((n) => n.branches || []);
    assert.equal(brOverlap.length, 2);
    const alpha = brOverlap[0];
    const beta = brOverlap[1];
    assert.equal(alpha.costText, '¥0.12 + $0.050');
    assert.equal(alpha.tokensText, 'in 3.0k / out 600');
    assert.equal(beta.costText, '¥0.08 + $0.030');
    assert.equal(beta.tokensText, 'in 2.0k / out 400');
    assert.equal(tlOverlap.summary.totalCostCny, 0.2);
    assert.equal(tlOverlap.summary.totalCostUsd, 0.08);
    for (const k of ['_isPaperQa', '_multiLedgerFamilies', '_reportedCosts', '_paperQaOutDir', '_paperQaDocxStem']) {
      assert.equal(k in alpha, false, `alpha must not leak internal field ${k}`);
      assert.equal(k in beta, false, `beta must not leak internal field ${k}`);
    }

    // Assert Scenario B
    const tlIsolate = parseConversationTimeline(convIsolate, parseOpts);
    const brIsolate = tlIsolate.nodes.flatMap((n) => n.branches || []);
    assert.equal(brIsolate.length, 5);
    assert.equal(brIsolate[0].costText, '¥0.12 + $0.040');
    for (let i = 1; i < brIsolate.length; i++) {
      assert.equal(brIsolate[i].costText, '未匹配账本', `branch[${i}] (${brIsolate[i].providerLabel}) must not steal Paper QA ledger`);
    }
    assert.equal(tlIsolate.summary.totalCostCny, 0.12);
    assert.equal(tlIsolate.summary.totalCostUsd, 0.04);

    // Assert Scenario C
    const tlB2b = parseConversationTimeline(convBackToBack, parseOpts);
    const brB2b = tlB2b.nodes.flatMap((n) => n.branches || []);
    assert.equal(brB2b.length, 2);
    assert.equal(brB2b[0].costText, '$0.020');
    assert.equal(brB2b[0].tokensText, 'in 0.4k / out 80');
    assert.equal(brB2b[1].costText, '$0.060');
    assert.equal(brB2b[1].tokensText, 'in 1.2k / out 300');
    assert.equal(tlB2b.summary.totalCostUsd, 0.08);

    // Scenario D: Direct fallback path of applyBranchLedgerAccounting (without assignPaperQaLedgers)
    const baseMs = Date.parse('2026-12-22T10:30:00+08:00');
    const fallbackLedgers = [
      {
        _ledgerKey: 'fb_1',
        _family: 'gemini',
        _tsMs: baseMs + 5000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        cost_usd: 0.07,
        input_tokens: 700,
        output_tokens: 140
      }
    ];
    const usedIds = new Set();
    const b1 = {
      lane: 'review',
      status: 'ok',
      durationSec: 10,
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini'],
      _reportedCosts: { usd: 0.07, cny: 0 }
    };
    const b2 = {
      lane: 'review',
      status: 'ok',
      durationSec: 10,
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini']
    };
    const acct1 = applyBranchLedgerAccounting(b1, false, baseMs, baseMs + 10000, fallbackLedgers, usedIds);
    assert.equal(acct1.costUsd, 0.07);
    assert.equal(usedIds.has('fb_1'), true, 'reported-cost fallback must mark matched ledger in usedIds');
    assert.equal(b1.tokensText, 'in 0.7k / out 140');
    const acct2 = applyBranchLedgerAccounting(b2, false, baseMs + 2000, baseMs + 12000, fallbackLedgers, usedIds);
    assert.equal(acct2.costUsd, 0);
    assert.equal(b2.costText, '未匹配账本', 'subsequent Paper QA must not double-count reserved ledger');

    // Scenario D2 (Astra R1 blocking #2): 7-arg direct fallback with two distinct output dirs and two ledgers
    const dualFallbackLedgers = [
      {
        _ledgerKey: 'fb_alpha',
        _family: 'gemini',
        _tsMs: baseMs + 5000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        output_file: 'D:\\out\\alpha\\gate3.md',
        cost_usd: 0.05,
        input_tokens: 500,
        output_tokens: 100
      },
      {
        _ledgerKey: 'fb_beta',
        _family: 'gemini',
        _tsMs: baseMs + 6000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        output_file: 'D:\\out\\beta\\gate3.md',
        cost_usd: 0.11,
        input_tokens: 1100,
        output_tokens: 220
      }
    ];
    const dualUsedIds = new Set();
    const bAlpha = {
      lane: 'review',
      status: 'ok',
      durationSec: 12,
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini'],
      _paperQaOutDir: 'D:\\out\\alpha',
      _reportedCosts: { usd: 0.05, cny: 0 }
    };
    const bBeta = {
      lane: 'review',
      status: 'ok',
      durationSec: 15,
      artifactPath: 'D:\\out\\beta\\qa_report.md',
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini']
    };
    const acctAlpha = applyBranchLedgerAccounting(bAlpha, false, baseMs, baseMs + 12000, dualFallbackLedgers, dualUsedIds);
    assert.equal(acctAlpha.costUsd, 0.05);
    assert.equal(dualUsedIds.has('fb_alpha'), true, 'bAlpha fallback must reserve its own directory ledger');
    assert.equal(dualUsedIds.has('fb_beta'), false, 'bAlpha fallback must NOT consume bBeta directory ledger');
    const acctBeta = applyBranchLedgerAccounting(bBeta, false, baseMs + 1000, baseMs + 15000, dualFallbackLedgers, dualUsedIds);
    assert.equal(acctBeta.costUsd, 0.11);
    assert.equal(bBeta.costText, '$0.110', 'bBeta fallback must accurately match fb_beta');

    // Scenario D3 (Astra R2 blocking): short relative dirs (./out vs tmp) & short absolute dirs (/qa vs /tmp)
    const shortRelLedgers = [
      {
        _ledgerKey: 'fb_short_out',
        _family: 'gemini',
        _tsMs: baseMs + 5000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        output_file: 'out/gate3.md',
        cost_usd: 0.05,
        input_tokens: 500,
        output_tokens: 100
      },
      {
        _ledgerKey: 'fb_short_tmp',
        _family: 'gemini',
        _tsMs: baseMs + 6000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        output_file: 'tmp/gate3.md',
        cost_usd: 0.11,
        input_tokens: 1100,
        output_tokens: 220
      }
    ];
    const shortUsedIds = new Set();
    const bShortOut = {
      lane: 'review',
      status: 'ok',
      durationSec: 12,
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini'],
      _paperQaOutDir: './out',
      _reportedCosts: { usd: 0.05, cny: 0 }
    };
    const bShortTmp = {
      lane: 'review',
      status: 'ok',
      durationSec: 15,
      artifactPath: 'tmp/qa_report.md',
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini']
    };
    const acctShortOut = applyBranchLedgerAccounting(bShortOut, false, baseMs, baseMs + 12000, shortRelLedgers, shortUsedIds);
    assert.equal(acctShortOut.costUsd, 0.05);
    assert.equal(shortUsedIds.has('fb_short_out'), true, 'short relative ./out must reserve out/gate3.md');
    assert.equal(shortUsedIds.has('fb_short_tmp'), false, 'short relative ./out must NOT consume tmp/gate3.md');
    const acctShortTmp = applyBranchLedgerAccounting(bShortTmp, false, baseMs + 1000, baseMs + 15000, shortRelLedgers, shortUsedIds);
    assert.equal(acctShortTmp.costUsd, 0.11);
    assert.equal(bShortTmp.costText, '$0.110', 'short relative tmp branch must match tmp/gate3.md');

    const shortAbsLedgers = [
      {
        _ledgerKey: 'fb_abs_qa',
        _family: 'gemini',
        _tsMs: baseMs + 5000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        output_file: '/qa/gate3.md',
        cost_usd: 0.04,
        input_tokens: 400,
        output_tokens: 80
      },
      {
        _ledgerKey: 'fb_abs_tmp',
        _family: 'gemini',
        _tsMs: baseMs + 6000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        output_file: '/tmp/gate3.md',
        cost_usd: 0.09,
        input_tokens: 900,
        output_tokens: 180
      }
    ];
    const shortAbsUsedIds = new Set();
    const bAbsQa = {
      lane: 'review',
      status: 'ok',
      durationSec: 10,
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini'],
      _paperQaOutDir: '/qa',
      _reportedCosts: { usd: 0.04, cny: 0 }
    };
    const bAbsTmp = {
      lane: 'review',
      status: 'ok',
      durationSec: 12,
      artifactPath: '/tmp/qa_report.md',
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini']
    };
    const acctAbsQa = applyBranchLedgerAccounting(bAbsQa, false, baseMs, baseMs + 10000, shortAbsLedgers, shortAbsUsedIds);
    assert.equal(acctAbsQa.costUsd, 0.04);
    assert.equal(shortAbsUsedIds.has('fb_abs_qa'), true);
    assert.equal(shortAbsUsedIds.has('fb_abs_tmp'), false, 'short absolute /qa must NOT consume /tmp/gate3.md');
    const acctAbsTmp = applyBranchLedgerAccounting(bAbsTmp, false, baseMs + 1000, baseMs + 12000, shortAbsLedgers, shortAbsUsedIds);
    assert.equal(acctAbsTmp.costUsd, 0.09);
    assert.equal(bAbsTmp.costText, '$0.090');

    // Root dir smoke: D:\ with no artifactPath degrades cleanly without treating drive root as dir prefix
    const rootUsedIds = new Set();
    const bDriveRoot = {
      lane: 'review',
      status: 'ok',
      durationSec: 10,
      _isPaperQa: true,
      _multiLedgerFamilies: ['gemini'],
      _paperQaOutDir: 'D:\\'
    };
    const rootLedgers = [
      {
        _ledgerKey: 'fb_root_any',
        _family: 'gemini',
        _tsMs: baseMs + 4000,
        task: 'blind_review',
        note: 'chem-paper-builder',
        output_file: 'E:\\other\\gate3.md',
        cost_usd: 0.02,
        input_tokens: 200,
        output_tokens: 40
      }
    ];
    const acctRoot = applyBranchLedgerAccounting(bDriveRoot, false, baseMs, baseMs + 10000, rootLedgers, rootUsedIds);
    assert.equal(acctRoot.costUsd, 0.02, 'drive root dir hint must degrade to no dir filter');
    assert.equal(rootUsedIds.has('fb_root_any'), true);

    // Assert Scenario E (nested output dirs)
    const tlNested = parseConversationTimeline(convNested, parseOpts);
    const brNested = tlNested.nodes.flatMap((n) => n.branches || []);
    assert.equal(brNested.length, 2);
    assert.equal(brNested[0].costText, '$0.040');
    assert.equal(brNested[0].tokensText, 'in 0.4k / out 100');
    assert.equal(brNested[1].costText, '¥0.15 + $0.090');
    assert.equal(brNested[1].tokensText, 'in 2.4k / out 550');
    assert.equal(tlNested.summary.totalCostUsd, 0.13);
    assert.equal(tlNested.summary.totalCostCny, 0.15);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('send_message and invoke_subagent prioritize hasError, preserve round numbers, avoid stealing callbacks, and sync scanConversationEntry', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-send-err-reg-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    fs.mkdirSync(apiDir, { recursive: true });

    const subA = '11112222-3333-4444-8555-666677778888';
    const subFake = '99998888-7777-4666-8555-444433332222';
    const subUnknown = 'aaaa1111-bbbb-4ccc-8ddd-eeee22223333';

    const convRetry = 'conv_send_err_retry_01';
    const convEdges = 'conv_send_err_edges_02';
    const writeConv = (convId, steps) => {
      const logDir = path.join(brainDir, convId, '.system_generated', 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      fs.writeFileSync(
        path.join(logDir, 'transcript.jsonl'),
        steps.map((o) => JSON.stringify(o)).join('\n') + '\n',
        'utf8'
      );
    };

    // Scenario A: Round 1 done -> failed send_message -> retry send_message -> callback
    writeConv(convRetry, [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T11:00:00Z', content: '测试失败追问不抢回调不跳轮次' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T11:00:05Z',
        tool_calls: [{ id: 'i1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Worker A', Prompt: 'r1' } }]
      },
      { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-22T11:00:06Z', content: `{"conversationId":"${subA}"}` },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 3,
        created_at: '2026-12-22T11:00:20Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-22T11:00:20Z sender=${subA} priority=MESSAGE_PRIORITY_HIGH content=第 1 轮已完成。\n</SYSTEM_MESSAGE>`
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 4,
        created_at: '2026-12-22T11:00:30Z',
        tool_calls: [{ id: 's1', name: 'send_message', args: { Recipient: subA, Message: '请补充细节' } }]
      },
      { type: 'GENERIC', step_index: 5, status: 'ERROR', error: 'Subagent busy', created_at: '2026-12-22T11:00:31Z', content: '' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 6,
        created_at: '2026-12-22T11:00:35Z',
        tool_calls: [{ id: 's2', name: 'send_message', args: { Recipient: subA, Message: '重试补充细节' } }]
      },
      { type: 'GENERIC', step_index: 7, status: 'DONE', created_at: '2026-12-22T11:00:36Z', content: 'Message sent.' },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 8,
        created_at: '2026-12-22T11:00:50Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-22T11:00:50Z sender=${subA} priority=MESSAGE_PRIORITY_HIGH content=第 2 轮已补充完成。\n</SYSTEM_MESSAGE>`
      },
      { type: 'PLANNER_RESPONSE', step_index: 9, created_at: '2026-12-22T11:00:55Z', content: '全部完成。' }
    ]);

    // Scenario B: Trailing ERROR without error field/content, failed send before server_restart, failed send to unknown recipient, failed invoke_subagent mentioning conversationId
    writeConv(convEdges, [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T11:10:00Z', content: '测试多种发送与派发失败边界' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T11:10:05Z',
        tool_calls: [
          { id: 'e1', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Fake Err Worker', Prompt: 'fail' } },
          { id: 'e2', name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Alive Worker', Prompt: 'ok' } }
        ]
      },
      {
        type: 'GENERIC',
        step_index: 2,
        status: 'ERROR',
        created_at: '2026-12-22T11:10:06Z',
        content: `Failed to initialize {"conversationId":"${subFake}"}`
      },
      {
        type: 'GENERIC',
        step_index: 3,
        status: 'DONE',
        created_at: '2026-12-22T11:10:06Z',
        content: `{"conversationId":"${subA}"}`
      },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 4,
        created_at: '2026-12-22T11:10:15Z',
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-22T11:10:15Z sender=${subA} priority=MESSAGE_PRIORITY_HIGH content=Alive R1 done.\n</SYSTEM_MESSAGE>`
      },
      // Failed send_message before server restart (must stay 发送失败, NOT 服务重启中断)
      {
        type: 'PLANNER_RESPONSE',
        step_index: 5,
        created_at: '2026-12-22T11:10:20Z',
        tool_calls: [{ id: 'e3', name: 'send_message', args: { Recipient: subA, Message: 'before restart' } }]
      },
      { type: 'GENERIC', step_index: 6, status: 'ERROR', error: 'Delivery timeout', created_at: '2026-12-22T11:10:21Z', content: '' },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 7,
        created_at: '2026-12-22T11:10:25Z',
        content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-22T11:10:25Z sender=system priority=MESSAGE_PRIORITY_HIGH content=[Notice] All your subagents and background tasks have been stopped due to server restart.\n</SYSTEM_MESSAGE>'
      },
      // Failed send_message to unknown recipient (must stay 发送失败, NOT 已投递)
      {
        type: 'PLANNER_RESPONSE',
        step_index: 8,
        created_at: '2026-12-22T11:10:30Z',
        tool_calls: [{ id: 'e4', name: 'send_message', args: { Recipient: subUnknown, Message: 'unknown target' } }]
      },
      { type: 'GENERIC', step_index: 9, status: 'ERROR', error: 'Not found', created_at: '2026-12-22T11:10:31Z', content: '' },
      // Trailing failed send_message with status: ERROR, no error text, empty content, no callback, no USER_INPUT
      {
        type: 'PLANNER_RESPONSE',
        step_index: 10,
        created_at: '2026-12-22T11:10:35Z',
        tool_calls: [{ id: 'e5', name: 'send_message', args: { Recipient: subA, Message: 'trailing error' } }]
      },
      { type: 'GENERIC', step_index: 11, status: 'ERROR', created_at: '2026-12-22T11:10:36Z', content: '' }
    ]);

    const parseOpts = {
      brainDir,
      apiDataDir: apiDir,
      lineage: { entries: {}, childrenMap: new Map() },
      summaries: new Map()
    };

    const tlRetry = parseConversationTimeline(convRetry, parseOpts);
    const brRetry = tlRetry.nodes.flatMap((n) => n.branches || []);
    assert.equal(brRetry.length, 3);
    assert.equal(brRetry[0].statusLabel, '第 1 轮完成');
    assert.equal(brRetry[1].status, 'blocked');
    assert.equal(brRetry[1].statusLabel, '发送失败');
    assert.equal(brRetry[1].isAsync, false);
    assert.match(brRetry[1].result || '', /Subagent busy/);
    assert.doesNotMatch(brRetry[1].result || '', /第 2 轮已补充完成/);
    assert.equal(brRetry[2].status, 'ok');
    assert.equal(brRetry[2].statusLabel, '第 2 轮完成');
    assert.equal(brRetry[2].modeTag, 'send_message · 第 2 轮追问');
    assert.match(brRetry[2].result || '', /第 2 轮已补充完成/);
    assert.equal(tlRetry.summary.runningCount, 0);

    const tlEdges = parseConversationTimeline(convEdges, parseOpts);
    const brEdges = tlEdges.nodes.flatMap((n) => n.branches || []);
    assert.equal(brEdges.length, 5);
    assert.equal(brEdges[0].status, 'blocked', 'failed invoke_subagent mentioning conversationId must stay blocked');
    assert.equal(brEdges[0].isAsync, false);
    assert.equal(brEdges[1].status, 'ok');
    assert.equal(brEdges[2].status, 'blocked');
    assert.equal(brEdges[2].statusLabel, '发送失败', 'failed send_message before server restart must not become 服务重启中断');
    assert.equal(brEdges[2].isAsync, false);
    assert.equal(brEdges[3].status, 'blocked');
    assert.equal(brEdges[3].statusLabel, '发送失败', 'failed send_message to unknown recipient must not become 已投递');
    assert.equal(brEdges[3].isAsync, false);
    assert.equal(brEdges[4].status, 'blocked');
    assert.equal(brEdges[4].statusLabel, '发送失败', 'trailing status ERROR send_message must not become running/等待回传');
    assert.equal(brEdges[4].isAsync, false);
    assert.equal(brEdges[4].result, '(消息发送失败)');
    assert.equal(tlEdges.summary.runningCount, 0);

    const recent = listRecentConversations(10, parseOpts);
    assert.equal(recent.find((r) => r.id === convRetry)?.runningCount, 0);
    assert.equal(recent.find((r) => r.id === convEdges)?.runningCount, 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
