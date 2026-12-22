import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { parseConversationTimeline, listRecentConversations, isHandoffBranch } from '../parser.mjs';
import {
  stripMachineNoise,
  stripPoliteOpener,
  trimBriefText,
  extractChineseSentence,
  extractPlannerDispatchSentence
} from '../parser/text.mjs';
import { validateDomIds } from '../scripts/build-mcp-ui.mjs';
import { ROOT_DIR, createAppTestSandbox, createV546FlowHarness } from './helpers.mjs';

test('index.html + app.js pass validateDomIds, compile cleanly, clamp narrowBusX, and never revert synced host conv', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const mockJs = fs.readFileSync(path.join(ROOT_DIR, 'mock-data.js'), 'utf8');
  const bridgeJs = fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'ui-bridge.js'), 'utf8');

  assert.doesNotThrow(() =>
    validateDomIds(indexHtml, [
      { relPath: 'mock-data.js', code: mockJs },
      { relPath: 'mcp/ui-bridge.js', code: bridgeJs },
      { relPath: 'app.js', code: appJs }
    ])
  );
  assert.doesNotThrow(() => new vm.Script(appJs, { filename: path.join(ROOT_DIR, 'app.js') }));
  assert.match(appJs, /function buildTrueTimelinePlan\(/);
  assert.match(appJs, /function makeSymmetricSCurve\(/);
  assert.doesNotMatch(appJs, /\b(?:makeFanOutPath|makeReturnPath)\b/);

  // Behavioral check: drawer sync does not bounce back to frozen URL param during poll, and 404 shows gentle empty state
  const ids = new Map();
  const makeNode = (id = '') => {
    const cls = new Set();
    const listeners = new Map();
    const node = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      title: '',
      checked: false,
      dataset: {},
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      setAttribute() {},
      getAttribute: () => null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      _listeners: listeners,
      querySelectorAll: () => [],
      querySelector: () => null,
      contains: () => false,
      isConnected: true
    };
    return node;
  };

  for (const m of indexHtml.matchAll(/\bid="([^"]+)"/g)) {
    ids.set(m[1], makeNode(m[1]));
  }

  const requestedTimelineIds = [];
  let releaseSlowConvB = null;
  const docListeners = new Map();
  const winListeners = new Map();
  const parentPosted = [];

  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeNode('body'),
    visibilityState: 'visible',
    activeElement: null,
    currentScript: { src: 'http://127.0.0.1:4199/app.js' },
    baseURI: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_initial_111111',
    getElementById: (id) => ids.get(id) || makeNode(id),
    querySelector: (sel) => (sel === 'meta[name="agy-sidecar-token"]' ? { content: 'tok-1' } : null),
    querySelectorAll: () => [],
    addEventListener: (t, fn) => {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener: () => {}
  };

  const timers = [];
  const mockWin = {
    location: {
      origin: 'http://127.0.0.1:4199',
      protocol: 'http:',
      search: '?drawer=1&conversationId=conv_initial_111111',
      href: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_initial_111111'
    },
    parent: {
      postMessage: (msg) => parentPosted.push(msg)
    },
    matchMedia: (q) => ({ matches: !/prefers-reduced-motion/i.test(String(q || '')), addEventListener: () => {} }),
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setInterval: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms });
      return id;
    },
    clearInterval: () => {},
    setTimeout,
    clearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: { conversations: [] },
    fetch: async (rawUrl) => {
      const u = new URL(rawUrl, 'http://127.0.0.1:4199');
      if (u.pathname === '/api/health') {
        return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
      }
      if (u.pathname === '/api/conversations') {
        const cur = u.searchParams.get('current') || '';
        if (cur === 'conv_slow_333333') {
          await new Promise((resolve) => {
            releaseSlowConvB = resolve;
          });
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => '' },
          json: async () => ({
            conversations: [{ id: 'conv_initial_111111', title: 'Initial Conv', lanes: [] }],
            activeHint: { id: 'conv_initial_111111', updatedAt: Date.now() }
          })
        };
      }
      if (u.pathname === '/api/timeline') {
        const id = u.searchParams.get('id');
        requestedTimelineIds.push(id);
        if (id === 'conv_archived_222222') {
          return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({ error: 'Not found' }) };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'W/"etag-1"' },
          json: async () => ({
            timeline: {
              id,
              title: 'Initial Conv',
              summary: { rounds: 1, branches: 0, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
              nodes: [],
              lineage: []
            }
          })
        };
      }
      return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
    }
  };
  mockWin.window = mockWin;
  mockWin.globalThis = mockWin;

  const roCallbacks = [];
  class FlowMockResizeObserver {
    constructor(cb) { roCallbacks.push(cb); }
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const sandbox = {
    ...mockWin,
    ResizeObserver: FlowMockResizeObserver,
    document: mockDoc,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map,
    Promise
  };
  vm.runInNewContext(appJs, sandbox, { filename: path.join(ROOT_DIR, 'app.js') });
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(mockDoc.body.classList.contains('is-drawer-mode'), true);
  assert.equal(parentPosted[0]?.type, 'agy-timeline:drawer-ready');
  assert.equal(requestedTimelineIds[0], 'conv_initial_111111');

  // Host switches to an archived/logless conversation not in recent list
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: {
        type: 'agy-timeline:host-sync',
        payload: { visible: true, theme: 'dark', conversationId: 'conv_archived_222222' }
      }
    });
  }
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(requestedTimelineIds.at(-1), 'conv_archived_222222');
  assert.match(ids.get('timelineCanvas').innerHTML, /当前对话暂无协作日志/);

  // Simulate poll cycle (focus triggers pollIncrementalTimeline) -> must NOT revert to conv_initial_111111
  for (const fn of winListeners.get('focus') || []) fn();
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(requestedTimelineIds.at(-1), 'conv_archived_222222');
  assert.equal(ids.get('drawerConvTitle').textContent, '对话 conv_arc');

  // Regression: search input must preserve intermediate/trailing spaces while typing
  const dspSearch = ids.get('dspSearchInput');
  dspSearch.value = 'hello ';
  mockDoc.activeElement = dspSearch;
  for (const fn of dspSearch._listeners?.get('input') || []) {
    fn({ target: dspSearch });
  }
  assert.equal(dspSearch.value, 'hello ');

  // Regression: rapid A -> B (slow list fetch) -> A must NOT bounce back to B when B resolves
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: {
        type: 'agy-timeline:host-sync',
        payload: { visible: true, theme: 'dark', conversationId: 'conv_slow_333333' }
      }
    });
  }
  await new Promise((r) => setTimeout(r, 15));
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: {
        type: 'agy-timeline:host-sync',
        payload: { visible: true, theme: 'dark', conversationId: 'conv_archived_222222' }
      }
    });
  }
  releaseSlowConvB?.();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(requestedTimelineIds.includes('conv_slow_333333'), false);
  assert.equal(requestedTimelineIds.at(-1), 'conv_archived_222222');

  // Regression: auto-follow timer is active (startAutoFollow not skipped)
  assert.ok(timers.length > 0);
  // Regression: pollIncrementalTimeline aborts stale switchToId if syncEpoch bumps during poll
  let releasePollList = null;
  const origFetch = sandbox.fetch;
  sandbox.fetch = async (rawUrl) => {
    const u = new URL(rawUrl, 'http://127.0.0.1:4199');
    if (u.pathname === '/api/conversations') {
      await new Promise((resolve) => {
        releasePollList = resolve;
      });
    }
    return origFetch(rawUrl);
  };
  for (const fn of winListeners.get('focus') || []) fn();
  await new Promise((r) => setTimeout(r, 15));
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: {
        type: 'agy-timeline:host-sync',
        payload: { visible: true, theme: 'dark', conversationId: 'conv_fresh_444444' }
      }
    });
  }
  releasePollList?.();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(requestedTimelineIds.at(-1), 'conv_fresh_444444');
});

test('app.js + styles.css V5.1 drawer visual polish, parallel fan-out, dedup, whisper, and brand icons', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');

  // CSS contracts: scrollbar, color-scheme, hidden drawer topbar, official brand colors
  assert.match(stylesCss, /color-scheme:\s*light;/);
  assert.match(stylesCss, /color-scheme:\s*dark;/);
  assert.match(stylesCss, /\.timeline-scroll::-webkit-scrollbar[\s\S]*?width:\s*5px;/);
  assert.match(stylesCss, /body\.is-drawer-mode \.topbar,[\s\S]*?display:\s*none\s*!important;/);
  assert.match(stylesCss, /--openai-avatar-bg:\s*#0e1014;\s*--openai-avatar-fg:\s*#ffffff;/);
  assert.match(stylesCss, /--brand-deepseek:\s*#4D6BFE;/);
  assert.match(stylesCss, /--brand-deepseek:\s*#5474FF;/);
  assert.match(stylesCss, /\.timeline-scroll\.is-scrolling::-webkit-scrollbar-thumb/);
  assert.match(stylesCss, /\.tl-row\s*\{/);
  assert.match(stylesCss, /--row-gutter-w/);

  const ids = new Map();
  const makeNode = (id = '', initialClasses = []) => {
    const cls = new Set(initialClasses);
    const listeners = new Map();
    return {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      title: '',
      checked: false,
      dataset: {},
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      setAttribute() {},
      getAttribute: () => null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      _listeners: listeners,
      querySelectorAll: () => [],
      querySelector: () => null,
      contains: () => false,
      isConnected: true
    };
  };
  for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const clsM = m[0].match(/\bclass="([^"]*)"/);
    const initCls = clsM ? clsM[1].split(/\s+/).filter(Boolean) : [];
    ids.set(m[1], makeNode(m[1], initCls));
  }

  const storageMap = new Map();
  const winListeners = new Map();
  const parentPosted = [];
  const sampleTimelineMain = {
    id: 'conv_main_11111111',
    title: '主窗并发样本',
    summary: { rounds: 2, branches: 5, totalCostCny: 0.15, totalCostUsd: 0, cacheRate: 88 },
    lineage: [],
    nodes: [
      {
        id: 'p1',
        kind: 'planner',
        model: 'Gemini 4 Neon (XHigh)',
        title: '派发外援',
        timestamp: '14:32:00',
        hasRealText: false,
        conclusion: '调度了 4 路并发协作',
        branches: [
          {
            id: 'b_run',
            lane: 'subagent',
            providerLabel: 'Subagent Run · Flash',
            modeTag: 'invoke_subagent',
            status: 'running',
            statusLabel: '执行中',
            durationSec: null,
            startTimestamp: '14:32:00',
            completedTimestamp: '',
            intentSummary: '实时跑回归测试',
            briefSummary: '正在执行回归测试…',
            costText: '零外部费用'
          },
          {
            id: 'b_slow',
            lane: 'review',
            providerLabel: 'GPT-6.3-Astra',
            modeTag: '代码复审',
            status: 'ok',
            statusLabel: 'APPROVE',
            durationSec: 25.0,
            startTimestamp: '14:32:00',
            completedTimestamp: '14:32:25',
            intentSummary: '检查核心逻辑与边界条件',
            briefSummary: '检查核心逻辑与边界条件',
            costText: '¥0.08'
          },
          {
            id: 'b_fast',
            lane: 'offload',
            providerLabel: 'Gemini-3.8-Flash',
            modeTag: 'API 分流',
            status: 'ok',
            statusLabel: '已完成',
            durationSec: 8.2,
            startTimestamp: '14:32:00',
            completedTimestamp: '14:32:08',
            intentSummary: '读取高清关键帧',
            briefSummary: '已提取 3 张关键帧坐标与配色。',
            costText: '¥0.02'
          },
          {
            id: 'b_mid',
            lane: 'relay',
            providerLabel: 'MiniMax-M4',
            modeTag: '前端界面',
            status: 'warn',
            statusLabel: '待微调',
            durationSec: 14.5,
            startTimestamp: '14:32:00',
            completedTimestamp: '14:32:14',
            intentSummary: '生成样式草稿',
            briefSummary: '已出初版样式，建议收紧边距。',
            costText: '¥0.05'
          }
        ]
      },
      {
        id: 'p2',
        kind: 'planner',
        model: 'Gemini 4 Neon',
        title: '5路折叠波',
        timestamp: '14:35:00',
        hasRealText: false,
        conclusion: '调度了 5 路并发协作',
        branches: [1, 2, 3, 4, 5].map((n) => ({
          id: `sub_${n}`,
          lane: 'subagent',
          providerLabel: `Worker ${n} · Flash`,
          modeTag: 'invoke_subagent',
          status: 'ok',
          statusLabel: '已完成',
          durationSec: n * 3,
          startTimestamp: '14:35:00',
          completedTimestamp: `14:35:${String(n * 3).padStart(2, '0')}`,
          intentSummary: `切片任务 ${n}`,
          briefSummary: `完成切片任务 ${n} 输出`,
          costText: '零外部费用'
        }))
      }
    ]
  };

  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeNode('body'),
    visibilityState: 'visible',
    activeElement: null,
    currentScript: { src: 'http://127.0.0.1:4199/app.js' },
    baseURI: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_main_11111111',
    getElementById: (id) => ids.get(id) || makeNode(id),
    querySelector: (sel) => (sel === 'meta[name="agy-sidecar-token"]' ? { content: 'tok-v51' } : null),
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const mockWin = {
    innerWidth: 320,
    location: {
      origin: 'http://127.0.0.1:4199',
      protocol: 'http:',
      search: '?drawer=1&conversationId=conv_main_11111111',
      href: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_main_11111111'
    },
    parent: { postMessage: (msg, origin) => parentPosted.push({ msg, origin }) },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v))
    },
    matchMedia: (q) => ({ matches: !/prefers-reduced-motion/i.test(String(q || '')), addEventListener: () => {} }),
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout,
    clearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: { conversations: [] },
    fetch: async (rawUrl) => {
      const u = new URL(rawUrl, 'http://127.0.0.1:4199');
      if (u.pathname === '/api/health') {
        return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
      }
      if (u.pathname === '/api/conversations') {
        return {
          ok: true,
          status: 200,
          headers: { get: () => '' },
          json: async () => ({
            conversations: [
              { id: 'conv_main_11111111', title: '主窗并发样本', lanes: ['review', 'offload', 'relay', 'subagent'], branchCount: 9 },
              { id: 'conv_bg_running_222', title: '后台运行任务', runningCount: 2, isHostRunning: true, lanes: ['subagent'], branchCount: 2 }
            ],
            activeHint: { id: 'conv_main_11111111', updatedAt: Date.now() }
          })
        };
      }
      if (u.pathname === '/api/timeline') {
        const id = u.searchParams.get('id');
        const tl = id === 'conv_bg_running_222'
          ? { id, title: '后台运行任务', summary: { rounds: 1, branches: 1, totalCostCny: 0, totalCostUsd: 0, cacheRate: 50 }, nodes: [], lineage: [] }
          : sampleTimelineMain;
        return { ok: true, status: 200, headers: { get: () => 'W/"etag-v51"' }, json: async () => ({ timeline: tl }) };
      }
      return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
    }
  };
  mockWin.window = mockWin;
  mockWin.globalThis = mockWin;

  const roCallbacks = [];
  class FlowMockResizeObserver {
    constructor(cb) { roCallbacks.push(cb); }
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const sandbox = {
    ...mockWin,
    ResizeObserver: FlowMockResizeObserver,
    document: mockDoc,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map,
    Promise
  };
  vm.runInNewContext(appJs, sandbox, { filename: path.join(ROOT_DIR, 'app.js') });
  await new Promise((r) => setTimeout(r, 50));

  // Handshake host-sync
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:host-sync', payload: { visible: true, theme: 'dark', conversationId: 'conv_main_11111111' } }
    });
  }
  await new Promise((r) => setTimeout(r, 40));

  // 1. Default hidden activeCollabBar in drawer mode, toggles via dspCollabBarBtn
  const collabBar = ids.get('activeCollabBar');
  assert.equal(collabBar.classList.contains('hidden'), true);
  assert.equal(collabBar.innerHTML, '');
  const dspCollabBtn = ids.get('dspCollabBarBtn');
  for (const fn of dspCollabBtn._listeners.get('click') || []) fn();
  assert.equal(storageMap.get('agy_timeline_drawer_collab_bar'), '1');
  assert.equal(ids.get('dspCollabBarState').textContent, '开');
  assert.equal(collabBar.classList.contains('hidden'), false);
  assert.match(collabBar.innerHTML, /conv_bg_running_222/);

  // 2. toggle-settings origin check + popover toggle + state postback
  const popover = ids.get('drawerSettingsPopover');
  assert.equal(popover.classList.contains('hidden'), true);
  for (const fn of winListeners.get('message') || []) {
    fn({ source: mockWin.parent, origin: 'http://evil.example.com', data: { type: 'agy-timeline:toggle-settings' } });
  }
  assert.equal(popover.classList.contains('hidden'), true);
  for (const fn of winListeners.get('message') || []) {
    fn({ source: mockWin.parent, origin: 'http://127.0.0.1:4199', data: { type: 'agy-timeline:toggle-settings' } });
  }
  assert.equal(popover.classList.contains('hidden'), false);
  assert.equal(parentPosted.at(-1)?.msg?.type, 'agy-timeline:settings-state');
  assert.equal(parentPosted.at(-1)?.msg?.open, true);

  // 3. Fixed dispatch-order rendering & lanes (0..3), gutter by max occupied lane, 5-branch +1 folding on lane 4, dedup, whisper, brands
  const canvasHtml = ids.get('timelineCanvas').innerHTML;
  assert.match(canvasHtml, /--row-gutter-w:102px/);
  assert.match(canvasHtml, /--row-gutter-w:118px/);
  assert.match(canvasHtml, /data-branch-id="b_slow"[^>]*style="[^"]*--row-gutter-w:102px/);
  const idxFast = canvasHtml.indexOf('data-branch-id="b_fast"');
  const idxMid = canvasHtml.indexOf('data-branch-id="b_mid"');
  const idxSlow = canvasHtml.indexOf('data-branch-id="b_slow"');
  const idxRun = canvasHtml.indexOf('data-branch-id="b_run"');
  assert.ok(idxSlow > 0 && idxSlow < idxFast && idxFast < idxMid && idxMid < idxRun, 'same-slot completed branches must follow fixed dispatch order with running at turn end');
  assert.match(canvasHtml, /data-branch-id="b_run"[^>]*data-lane-index="0"/);
  assert.match(canvasHtml, /data-branch-id="b_slow"[^>]*data-lane-index="1"/);
  assert.match(canvasHtml, /data-branch-id="b_fast"[^>]*data-lane-index="2"/);
  assert.match(canvasHtml, /data-branch-id="b_mid"[^>]*data-lane-index="3"/);

  // 5-branch fold: 4 visible + "+1" bundle on outer lane 4
  assert.match(canvasHtml, /data-bundle-row="true"[^>]*data-lane-index="4"[^>]*data-hidden-count="1"/);
  assert.match(canvasHtml, /\+1<\/span>/);
  assert.doesNotMatch(canvasHtml, /class="tl-head-right"/);

  // Dedup check: b_slow summary appears once, no .branch-intent, no .speech-bubble, no .drawer-whisper (V5.6 pure drawer)
  const slowMatches = canvasHtml.match(/检查核心逻辑与边界条件/g) || [];
  assert.equal(slowMatches.length, 1);
  assert.doesNotMatch(canvasHtml, /class="branch-ack-row"/);
  assert.doesNotMatch(canvasHtml, /class="branch-deliver-row"/);
  assert.doesNotMatch(canvasHtml, /class="speech-bubble/);
  assert.doesNotMatch(canvasHtml, /class="drawer-whisper/);

  // Brand icons: Gemini 4-stop, OpenAI data-brand, MiniMax gradient, subagent lane rings (1..3 while b_run holds lane 0)
  assert.match(canvasHtml, /--gemini-grad-4/);
  assert.match(canvasHtml, /data-brand="openai"/);
  assert.match(canvasHtml, /--minimax-grad-1/);
  assert.doesNotMatch(canvasHtml, /--subagent-lane-0/);
  assert.match(canvasHtml, /--subagent-lane-1/);
  assert.match(canvasHtml, /--subagent-lane-2/);
  assert.match(canvasHtml, /--subagent-lane-3/);

  // Toggle interaction off keeps pure drawer clean
  const dspInteractBtn = ids.get('dspInteractionBtn');
  for (const fn of dspInteractBtn._listeners.get('click') || []) fn();
  assert.doesNotMatch(ids.get('timelineCanvas').innerHTML, /class="drawer-whisper/);

  // 4. Locked conversation banner when viewing another conversation + return button
  const lockedBar = ids.get('drawerLockedBar');
  assert.equal(lockedBar.classList.contains('hidden'), true);
  const convSel = ids.get('convSelect');
  convSel.value = 'conv_bg_running_222';
  for (const fn of convSel._listeners.get('change') || []) fn({ target: convSel });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(lockedBar.classList.contains('hidden'), false);
  assert.equal(ids.get('drawerLockedText').textContent, '正在查看「后台运行任务」');

  const returnBtn = ids.get('drawerLockedReturnBtn');
  for (const fn of returnBtn._listeners.get('click') || []) await fn();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(lockedBar.classList.contains('hidden'), true);
});

test('app.js V5.1 regressions: cross-midnight sort, directional dedup, and 5-branch SVG fan-out geometry', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');

  // 1. Standalone (non-drawer) directional dedup: longer intent must NOT be dropped by shorter summary
  const ids = new Map();
  const makeNode = (id = '', initialClasses = []) => {
    const cls = new Set(initialClasses);
    const listeners = new Map();
    return {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      title: '',
      checked: false,
      dataset: {},
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      setAttribute() {},
      getAttribute: () => null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      _listeners: listeners,
      querySelectorAll: () => [],
      querySelector: () => null,
      contains: () => false,
      isConnected: true
    };
  };
  for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const clsM = m[0].match(/\bclass="([^"]*)"/);
    const initCls = clsM ? clsM[1].split(/\s+/).filter(Boolean) : [];
    ids.set(m[1], makeNode(m[1], initCls));
  }

  const standaloneTimeline = {
    id: 'conv_midnight_1111',
    title: '跨午夜与定向去重',
    summary: { rounds: 1, branches: 2, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
    lineage: [],
    nodes: [
      {
        id: 'pm1',
        kind: 'planner',
        model: 'Gemini 4 Neon',
        title: '跨午夜并发',
        timestamp: '23:59:50',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          {
            id: 'b_nextday',
            lane: 'subagent',
            providerLabel: 'NextDay · Flash',
            modeTag: 'invoke_subagent',
            status: 'ok',
            statusLabel: '已完成',
            durationSec: 10,
            startTimestamp: '00:00:01',
            completedTimestamp: '00:00:11',
            intentSummary: '检查核心逻辑与边界条件并验证回滚',
            briefSummary: '检查核心逻辑与边界条件',
            costText: '零外部费用'
          },
          {
            id: 'b_today',
            lane: 'subagent',
            providerLabel: 'Today · Flash',
            modeTag: 'invoke_subagent',
            status: 'ok',
            statusLabel: '已完成',
            durationSec: 10,
            startTimestamp: '23:59:55',
            completedTimestamp: '00:00:05',
            intentSummary: '核对跨午夜时序',
            briefSummary: '核对跨午夜时序',
            costText: '零外部费用'
          },
          {
            id: 'b_malformed',
            lane: 'subagent',
            providerLabel: 'Malformed · Flash',
            modeTag: 'invoke_subagent',
            status: 'ok',
            statusLabel: '已完成',
            durationSec: 5,
            startTimestamp: '123:45:00',
            completedTimestamp: '12:34:5',
            intentSummary: '畸形时间兜底',
            briefSummary: '畸形时间不应误排在合法时间前',
            costText: '零外部费用'
          }
        ]
      }
    ]
  };

  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeNode('body'),
    visibilityState: 'visible',
    activeElement: null,
    currentScript: null,
    baseURI: 'file:///index.html',
    getElementById: (id) => ids.get(id) || makeNode(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const winListeners = new Map();
  const mockWin = {
    innerWidth: 1200,
    location: { origin: 'null', protocol: 'file:', search: '', href: 'file:///index.html' },
    parent: null,
    matchMedia: (q) => ({ matches: !/prefers-reduced-motion/i.test(String(q || '')), addEventListener: () => {} }),
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    requestAnimationFrame: (cb) => { cb(); return 1; },
    cancelAnimationFrame: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout,
    clearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: {
      conversations: [standaloneTimeline]
    }
  };
  mockWin.window = mockWin;
  mockWin.globalThis = mockWin;

  const roCallbacks = [];
  class FlowMockResizeObserver {
    constructor(cb) { roCallbacks.push(cb); }
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const sandbox = {
    ...mockWin,
    ResizeObserver: FlowMockResizeObserver,
    document: mockDoc,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map,
    Promise
  };
  vm.runInNewContext(appJs, sandbox, { filename: path.join(ROOT_DIR, 'app.js') });
  await new Promise((r) => setTimeout(r, 30));

  const html = ids.get('timelineCanvas').innerHTML;
  assert.match(html, /class="tl-head-right"/);
  assert.ok(html.indexOf('data-branch-id="b_nextday"') < html.indexOf('data-branch-id="b_today"'), 'same-slot branches must preserve fixed dispatch order (origIdx)');
  assert.ok(html.indexOf('data-branch-id="b_today"') < html.indexOf('data-branch-id="b_malformed"'), 'same-slot branches must preserve fixed dispatch order');
  assert.match(html, /检查核心逻辑与边界条件并验证回滚/, 'longer intent must not be hidden when summary is shorter');
  assert.equal((html.match(/核对跨午夜时序/g) || []).length, 1, 'exact duplicate intent should still be hidden');

  // 2. Real drawGitGraphSvg execution with expanded 5-branch (4 completed + 1 running) in drawer mode (.tl-row + 5-layer SVG)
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
  Object.defineProperty(graphSvg, 'innerHTML', {
    get: () => '',
    set: () => { svgChildren.length = 0; }
  });
  graphSvg.appendChild = (ch) => { svgChildren.push(ch); return ch; };
  mockDoc.createElementNS = (_ns, tag) => new MockSvgNode(tag);

  const stage = ids.get('timelineStage');
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 600, right: 320, bottom: 600 });

  const makeBoxEl = (box, dataset = {}, cls = []) => ({
    dataset,
    classList: { contains: (c) => cls.includes(c) },
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
    querySelector: () => null,
    querySelectorAll: () => []
  });

  const forkAnchorEl = makeBoxEl({ left: 8, top: 20, width: 8, height: 8 });
  const forkRowEl = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
    rowType: 'fork',
    parentId: 'pm_5',
    rowId: 'pm_5',
    kind: 'planner',
    color: '#4285F4',
    mainConcurrent: '0',
    allBlocked: '0'
  }, ['tl-row', 'tl-fork-row']);
  forkRowEl.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchorEl : null);

  const laneXCoords = [30, 46, 62, 76];
  const branchRows = [0, 1, 2, 3, 4].map((i) => {
    const laneIdx = Math.min(i, 3);
    const top = 60 + i * 62;
    const cx = laneXCoords[laneIdx];
    const avatarEl = makeBoxEl({ left: cx - 10, top: top + 4, width: 20, height: 20 });
    const cardEl = makeBoxEl({ left: 96, top, width: 204, height: 54 });
    const el = makeBoxEl({ left: 0, top, width: 320, height: 54 }, {
      rowType: 'branch',
      parentId: 'pm_5',
      branchId: `br_${i}`,
      laneIndex: String(laneIdx),
      status: i === 4 ? 'running' : 'ok',
      color: '#4A8BD6',
      lastCompleted: i === 3 ? '1' : '0'
    }, ['tl-row', 'tl-branch-row', 'branch-item']);
    el.querySelector = (sel) => (sel.includes('branch-node-avatar') ? avatarEl : (sel.includes('branch-card') ? cardEl : null));
    return el;
  });

  const mergeAnchorEl = makeBoxEl({ left: 8, top: 420, width: 8, height: 8 });
  const mergeRowEl = makeBoxEl({ left: 0, top: 410, width: 320, height: 24 }, {
    rowType: 'merge',
    parentId: 'pm_5',
    kind: 'merge',
    color: '#4285F4'
  }, ['tl-row', 'tl-merge-band']);
  mergeRowEl.querySelector = (sel) => (sel.includes('drawer-merge-anchor') ? mergeAnchorEl : null);

  ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRowEl, ...branchRows, mergeRowEl] : []);

  for (const fn of winListeners.get('resize') || []) fn();

  const layerClasses = svgChildren.filter((ch) => ch.tag === 'g').map((ch) => ch.attrs?.class);
  assert.deepEqual(layerClasses, ['svg-guide-layer', 'svg-spine-layer', 'svg-rail-layer', 'svg-curve-layer', 'svg-anchor-layer']);

  const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
  assert.deepEqual(curveLayer.children.map((c) => c.attrs?.class), ['svg-curve-halo-group', 'svg-curve-stroke-group']);

  const anchorLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-anchor-layer');
  assert.ok(anchorLayer, 'anchor layer must be generated by drawGitGraphSvg');
  const forkDots = [];
  const mergeDots = [];
  const runDots = [];
  const arrowEls = [];
  const walkSvg = (node) => {
    const cls = String(node.attrs?.class || '');
    if (node.tag === 'circle' && cls.includes('svg-fork-dot')) forkDots.push(node);
    if (node.tag === 'circle' && cls.includes('svg-merge-dot')) mergeDots.push(node);
    if (node.tag === 'circle' && (node.attrs?.r === '2.5' || cls.includes('svg-running-tip-dot'))) runDots.push(node);
    if (node.tag === 'polygon' || node.tag === 'polyline') arrowEls.push(node);
    for (const c of node.children || []) walkSvg(c);
  };
  walkSvg({ children: svgChildren });
  assert.equal(forkDots.length, 1, 'fork row must emit 1 solid purple fork dot');
  assert.equal(forkDots[0].attrs?.r, '3.5');
  assert.equal(forkDots[0].attrs?.fill, 'var(--spine-grad-mid, #6366f1)');
  assert.equal(mergeDots.length, 4, 'all 4 completed branches (including lane-3 br_3 before running br_4) must merge with solid purple dot');
  assert.ok(mergeDots.every((d) => d.attrs?.r === '3.5' && d.attrs?.fill === 'var(--spine-grad-mid, #6366f1)'));
  assert.equal(runDots.length, 0, 'V5.4.9 running branch must stop cleanly at avatar with 0 running tip dots');
  assert.equal(arrowEls.length, 0, 'V5.4.9 SVG must emit 0 polygon/polyline arrows');

  // Verify non-crossing Y coordinates: br_3 return endY < br_4 fan-out startY in svg-curve-stroke-group
  const curveStrokeGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
  const findBranchGroup = (node, bid) => {
    if (node.attrs?.class === 'svg-branch-group' && node.attrs?.['data-branch-id'] === bid) return node;
    for (const c of node.children || []) {
      const hit = findBranchGroup(c, bid);
      if (hit) return hit;
    }
    return null;
  };
  const br3Path = findBranchGroup(curveStrokeGroup, 'br_3')?.children?.find((n) => n.tag === 'path' && /^M\s*76\b/.test(n.attrs?.d || ''));
  const br4Path = findBranchGroup(curveStrokeGroup, 'br_4')?.children?.find((n) => n.tag === 'path' && /^M\s*12\b/.test(n.attrs?.d || ''));
  assert.ok(br3Path && br4Path, 'br_3 return path and br_4 fan-out path must exist');
  const br3EndY = Number(br3Path.attrs.d.trim().split(/\s+/).at(-1));
  const br4StartY = Number(br4Path.attrs.d.trim().split(/\s+/)[2]);
  assert.ok(br3EndY < br4StartY, `br_3 merge Y (${br3EndY}) must be strictly above br_4 fan-out start Y (${br4StartY})`);
});

test('app.js V5.2 true timeline plan: causal interleaving, fixed lane reuse, turn floor, dedup followup, max-lane gutter, and dialogue_group order', async () => {
  const timeline = {
    id: 'conv_v52_plan_0002',
    title: 'V5.2 真时间轴排布样本',
    summary: { rounds: 4, branches: 4, totalCostCny: 0.08, totalCostUsd: 0, cacheRate: 80 },
    lineage: [],
    nodes: [
      {
        id: 'u1',
        kind: 'user',
        stepIndex: 1,
        timestamp: '10:00:00',
        timestampMs: 1000,
        content: 'Start turn one'
      },
      {
        id: 'p1',
        kind: 'planner',
        stepIndex: 10,
        timestamp: '10:00:05',
        timestampMs: 5000,
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          {
            id: 'br_blocked_0',
            lane: 'subagent',
            providerLabel: 'Worker A · Flash',
            modeTag: 'invoke_subagent',
            status: 'blocked',
            statusLabel: '受阻',
            durationSec: 2,
            dispatchStepIndex: 10,
            completedStepIndex: 11,
            startTimestamp: '10:00:05',
            completedTimestamp: '10:00:07',
            startMs: 5000,
            completedMs: 7000,
            briefSummary: '早期受阻分支应释放0轨'
          },
          {
            id: 'br_late_1',
            lane: 'review',
            providerLabel: 'GPT-6.3-Astra',
            modeTag: '代码复审',
            status: 'ok',
            statusLabel: 'APPROVE',
            durationSec: 15,
            dispatchStepIndex: 10,
            completedStepIndex: 15,
            startTimestamp: '10:00:05',
            completedTimestamp: '10:00:20',
            startMs: 5000,
            completedMs: 20000,
            briefSummary: '晚归复审分支稳居1轨',
            followUpSummary: '后续已收口至下一轮'
          },
          {
            id: 'br_run_2',
            lane: 'subagent',
            providerLabel: 'Worker Run · Flash',
            modeTag: 'invoke_subagent',
            status: 'running',
            statusLabel: '执行中',
            durationSec: null,
            dispatchStepIndex: 10,
            completedStepIndex: null,
            startTimestamp: '10:00:05',
            completedTimestamp: '',
            startMs: 5000,
            completedMs: null,
            briefSummary: '运行分支应停在本轮底缘'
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
        conclusion: '主控穿插处理并重试 0 轨任务',
        branches: [
          {
            id: 'br_retry_reuse',
            lane: 'subagent',
            providerLabel: 'Retry Worker · Flash',
            modeTag: 'invoke_subagent',
            status: 'ok',
            statusLabel: '已完成',
            durationSec: 3,
            dispatchStepIndex: 12,
            completedStepIndex: 13,
            startTimestamp: '10:00:10',
            completedTimestamp: '10:00:13',
            startMs: 10000,
            completedMs: 13000,
            briefSummary: '重试任务复用释放后的0轨',
            followUpSummary: '此条后续紧跟p_after应隐藏'
          }
        ]
      },
      {
        id: 'p_after',
        kind: 'planner',
        stepIndex: 14,
        timestamp: '10:00:14',
        timestampMs: 14000,
        hasRealText: true,
        conclusion: '主控直接吸收重试结果继续下一步',
        branches: []
      },
      {
        id: 'dlg_mid',
        kind: 'dialogue_group',
        stepIndex: 0,
        endStepIndex: 0,
        timestamp: '10:00:25',
        endTimestamp: '10:00:30',
        timestampMs: 25000,
        endTimestampMs: 30000,
        turnCount: 1,
        localTopic: '第2轮讨论聚合（stepIndex 为 0 仍须保持原位）',
        localBullets: ['保持原数组顺序不跳到最前'],
        exchanges: [{ role: 'user', timestamp: '10:00:25', content: '确认第二轮讨论' }]
      },
      {
        id: 'u2',
        kind: 'user',
        stepIndex: 20,
        timestamp: '10:00:35',
        timestampMs: 35000,
        content: 'Second user turn'
      }
    ]
  };

  const { ids } = createAppTestSandbox({ isDrawer: true, innerWidth: 320, initialTimelines: [timeline] });
  await new Promise((r) => setTimeout(r, 40));

  const html = ids.get('timelineCanvas').innerHTML;

  // 1. Causal interleaving & fixed lane reuse:
  // u1 -> fork(p1) -> br_blocked_0(lane 0) -> p_mid -> fork(p_mid) -> br_retry_reuse(reuses lane 0) -> merge(p_mid, hideFollowUp) -> p_after -> br_late_1(lane 1) -> merge(p1, keeps followUp before dlg_mid) -> br_run_2(lane 2, stops before dlg_mid) -> dlg_mid -> u2
  const posU1 = html.indexOf('data-row-id="u1"');
  const posForkP1 = html.indexOf('data-row-type="fork"');
  const posBlocked0 = html.indexOf('data-branch-id="br_blocked_0"');
  const posPMid = html.indexOf('data-row-id="p_mid"');
  const posRetry0 = html.indexOf('data-branch-id="br_retry_reuse"');
  const posPAfter = html.indexOf('data-row-id="p_after"');
  const posLate1 = html.indexOf('data-branch-id="br_late_1"');
  const posRun2 = html.indexOf('data-branch-id="br_run_2"');
  const posDlg = html.indexOf('data-row-id="dlg_mid"');
  const posU2 = html.indexOf('data-row-id="u2"');

  assert.ok(posU1 > 0 && posU1 < posForkP1, 'u1 before fork(p1)');
  assert.ok(posForkP1 < posBlocked0 && posBlocked0 < posPMid, 'br_blocked_0(step 11) must interleave before p_mid(step 12)');
  assert.ok(posPMid < posRetry0 && posRetry0 < posPAfter, 'br_retry_reuse(step 13) must interleave before p_after(step 14)');
  assert.ok(posPAfter < posLate1 && posLate1 < posRun2, 'br_late_1(step 15) must come after p_after and before running br_run_2');
  assert.ok(posRun2 < posDlg && posDlg < posU2, 'running br_run_2 must stop at turn-end dialogue_group boundary, and dlg_mid(stepIndex:0) must stay after p1/p_after');

  // 2. Lane assignments & max-lane gutter calculation
  assert.match(html, /data-branch-id="br_blocked_0"[^>]*data-lane-index="0"/);
  assert.match(html, /data-branch-id="br_retry_reuse"[^>]*data-lane-index="0"/);
  assert.match(html, /data-branch-id="br_late_1"[^>]*data-lane-index="1"/);
  assert.match(html, /data-branch-id="br_run_2"[^>]*data-lane-index="2"/);
  // When br_run_2 is the sole remaining branch on lane 2 (lanes 0 & 1 already released), gutter must use maxLane=2 -> 86px (not count=1 -> 52px)
  assert.match(html, /data-branch-id="br_run_2"[^>]*data-max-lane="2"[^>]*style="[^"]*--row-gutter-w:86px/);
  // When p_after renders while lane 1 (br_late_1) & lane 2 (br_run_2) are still active, p_after also gets maxLane=2 -> 86px
  assert.match(html, /data-row-id="p_after"[^>]*data-max-lane="2"[^>]*style="[^"]*--row-gutter-w:86px/);

  // 3. FollowUp dedup & wave-tail merge band: merge(p_mid) before main planner p_after hides followUp; p1 still has running br_run_2 so p1 emits no tl-merge-band yet
  assert.doesNotMatch(html, /此条后续紧跟p_after应隐藏/);
  assert.doesNotMatch(html, /data-row-type="merge"[^>]*data-parent-id="p1"/);
  assert.doesNotMatch(html, /后续已收口至下一轮/);
});

test('app.js V5.2 5-layer SVG, vertical-tangent symmetric S-curves, and overpass halo only when crossing inner rails', async () => {
  const { ids, mockDoc, winListeners } = createAppTestSandbox({ isDrawer: true, innerWidth: 320 });
  await new Promise((r) => setTimeout(r, 30));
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
  Object.defineProperty(graphSvg, 'innerHTML', {
    get: () => '',
    set: () => { svgChildren.length = 0; }
  });
  graphSvg.appendChild = (ch) => { svgChildren.push(ch); return ch; };
  mockDoc.createElementNS = (_ns, tag) => new MockSvgNode(tag);

  const stage = ids.get('timelineStage');
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420, right: 320, bottom: 420 });

  const makeBoxEl = (box, dataset = {}, cls = []) => ({
    dataset,
    classList: { contains: (c) => cls.includes(c) },
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
    querySelector: () => null,
    querySelectorAll: () => []
  });

  // fork at spine x=12, y=24
  const forkAnchor = makeBoxEl({ left: 8, top: 20, width: 8, height: 8 });
  const forkRow = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
    rowType: 'fork', parentId: 'w_halo', rowId: 'w_halo', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
  }, ['tl-row', 'tl-fork-row']);
  forkRow.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchor : null);

  // br_outer on lane 1 (tx=46), finishes early at top=60 -> its return curve (y ~ 115..140) crosses br_inner's vertical rail at x=30!
  const outerAvatar = makeBoxEl({ left: 36, top: 64, width: 20, height: 20 });
  const outerCard = makeBoxEl({ left: 96, top: 60, width: 200, height: 54 });
  const brOuter = makeBoxEl({ left: 0, top: 60, width: 320, height: 54 }, {
    rowType: 'branch', parentId: 'w_halo', branchId: 'br_outer', laneIndex: '1', status: 'ok', color: '#10B981', lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  brOuter.querySelector = (sel) => (sel.includes('branch-node-avatar') ? outerAvatar : (sel.includes('branch-card') ? outerCard : null));

  // br_inner on lane 0 (tx=30), still running at top=150 -> vertical rail spans from ~50 down to ~200
  const innerAvatar = makeBoxEl({ left: 20, top: 154, width: 20, height: 20 });
  const innerCard = makeBoxEl({ left: 96, top: 150, width: 200, height: 54 });
  const brInner = makeBoxEl({ left: 0, top: 150, width: 320, height: 54 }, {
    rowType: 'branch', parentId: 'w_halo', branchId: 'br_inner', laneIndex: '0', status: 'running', color: '#3B82F6', lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  brInner.querySelector = (sel) => (sel.includes('branch-node-avatar') ? innerAvatar : (sel.includes('branch-card') ? innerCard : null));

  ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, brOuter, brInner] : []);
  for (const fn of winListeners.get('resize') || []) fn();

  const layerClasses = svgChildren.filter((ch) => ch.tag === 'g').map((ch) => ch.attrs?.class);
  assert.deepEqual(layerClasses, ['svg-guide-layer', 'svg-spine-layer', 'svg-rail-layer', 'svg-curve-layer', 'svg-anchor-layer']);

  const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
  const [haloGroup, strokeGroup] = curveLayer.children;
  assert.equal(haloGroup.attrs?.class, 'svg-curve-halo-group');
  assert.equal(strokeGroup.attrs?.class, 'svg-curve-stroke-group');

  // Parse every cubic curve in strokeGroup and verify vertical tangents + k=0.56 symmetry on full S-curves,
  // while V5.4.9 running branches stop cleanly at avatar with zero elbow/pulse/tail
  const strokePaths = [];
  const elbowPaths = [];
  const pulseEls = [];
  const tailEls = [];
  const collectPaths = (node) => {
    const cls = String(node.attrs?.class || '').split(/\s+/);
    if (node.attrs?.['data-running-pulse'] === '1') {
      pulseEls.push(node);
    } else if (cls.includes('svg-running-tail')) {
      tailEls.push(node);
    } else if (node.tag === 'path' && node.attrs?.d) {
      if (node.attrs?.['data-running-elbow'] === '1' || cls.includes('svg-running-elbow')) {
        elbowPaths.push(node);
      } else {
        strokePaths.push(node);
      }
    }
    for (const c of node.children || []) collectPaths(c);
  };
  collectPaths(strokeGroup);
  collectPaths(svgChildren.find((ch) => ch.attrs?.class === 'svg-rail-layer'));
  assert.ok(strokePaths.length >= 3, 'must emit fan-out + return symmetric S-curves');
  assert.equal(elbowPaths.length, 0, 'V5.4.9 running branch must emit 0 return elbows');
  assert.equal(pulseEls.length, 0, 'V5.4.9 running branch must emit 0 running pulse elements');
  assert.equal(tailEls.length, 0, 'V5.4.9 running branch must emit 0 running tail lines');

  for (const pathNode of strokePaths) {
    const d = pathNode.attrs.d;
    const m = d.match(/^M\s*([-\d.]+)\s+([-\d.]+)\s+C\s*([-\d.]+)\s+([-\d.]+),\s*([-\d.]+)\s+([-\d.]+),\s*([-\d.]+)\s+([-\d.]+)$/);
    assert.ok(m, `unexpected curve path format: ${d}`);
    const [, x0, y0, cx1, cy1, cx2, cy2, x1, y1] = m.map(Number);
    assert.equal(cx1, x0, 'start tangent must be vertical (cx1 === x0)');
    assert.equal(cx2, x1, 'end tangent must be vertical (cx2 === x1)');
    const expectedC = (y1 - y0) * 0.56;
    assert.ok(Math.abs((cy1 - y0) - expectedC) < 0.05, `cy1 offset must equal (y1-y0)*0.56 in ${d}`);
    assert.ok(Math.abs((y1 - cy2) - expectedC) < 0.05, `cy2 offset must equal (y1-y0)*0.56 in ${d}`);
  }

  // Halo check: br_outer crosses br_inner rail at x=30 -> gets halo with t in [0.08, 0.92]
  const findBranchGroup = (node, bid) => {
    if (node.attrs?.class === 'svg-branch-group' && node.attrs?.['data-branch-id'] === bid) return node;
    for (const c of node.children || []) {
      const hit = findBranchGroup(c, bid);
      if (hit) return hit;
    }
    return null;
  };
  const outerHalos = findBranchGroup(haloGroup, 'br_outer')?.children?.filter((n) => n.attrs?.class === 'svg-curve-halo') || [];
  const innerHalos = findBranchGroup(haloGroup, 'br_inner')?.children?.filter((n) => n.attrs?.class === 'svg-curve-halo') || [];

  assert.ok(outerHalos.length >= 1, 'br_outer crossing inner lane 0 vertical rail must emit overpass halo');
  for (const h of outerHalos) {
    assert.equal(h.attrs.stroke, 'var(--bg-canvas)');
    assert.equal(h.attrs['stroke-width'], '4.1');
    assert.equal(h.attrs['stroke-linecap'], 'butt');
    const hm = h.attrs.d.match(/^M\s*([-\d.]+)\s+[-\d.]+\s+C\s*[^,]+,\s*[^,]+,\s*([-\d.]+)\s+[-\d.]+$/);
    assert.ok(hm, 'halo must be a valid cubic bezier');
    const hx0 = Number(hm[1]);
    const hx1 = Number(hm[2]);
    assert.ok(Math.min(hx0, hx1) > 12 && Math.max(hx0, hx1) < 46, 'halo endpoints must be trimmed via t in [0.08, 0.92]');
  }
  assert.equal(innerHalos.length, 0, 'br_inner (lane 0) does not cross any inner rail and must emit 0 halos');
});

test('app.js V5.2 renders 9 official brand SVGs, monochrome blocked icons, 900ms scrollbar reveal, and passes validateDomIds', async () => {
  const brandTimeline = {
    id: 'conv_v52_brands_0004',
    title: '9 Brand SVG & Scrollbar Check',
    summary: { rounds: 1, branches: 9, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
    lineage: [],
    nodes: [
      {
        id: 'p_brands_1',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '11:00:00',
        model: 'Gemini 4 Neon',
        hasRealText: true,
        conclusion: 'Verify brand group 1',
        branches: [
          { id: 'b_gem', lane: 'offload', providerLabel: 'Gemini-3.8-Flash', modeTag: 'API 分流', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'Gemini brand check' },
          { id: 'b_mm', lane: 'relay', providerLabel: 'MiniMax-M4', modeTag: '前端界面', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'MiniMax brand check' },
          { id: 'b_gemma', lane: 'local', providerLabel: 'Gemma-4', modeTag: '本地模型', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'Gemma brand check' },
          { id: 'b_hy4', lane: 'review', providerLabel: 'Hy4-Std', modeTag: '并发初评', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'Hy4 brand check' }
        ]
      },
      {
        id: 'p_brands_2',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '11:01:00',
        model: 'Gemini 4 Neon',
        hasRealText: true,
        conclusion: 'Verify brand group 2',
        branches: [
          { id: 'b_ds', lane: 'review', providerLabel: 'DeepSeek-Flash', modeTag: '异构复审', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'DeepSeek brand check' },
          { id: 'b_qwen', lane: 'relay', providerLabel: 'Qwen-3', modeTag: '外包', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'Qwen brand check' },
          { id: 'b_claude', lane: 'review', providerLabel: 'Claude-Opus', modeTag: '终审', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'Claude brand check' },
          { id: 'b_oai', lane: 'review', providerLabel: 'GPT-6.3-Astra', modeTag: '代码复审', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'OpenAI brand check' }
        ]
      },
      {
        id: 'p_brands_3',
        kind: 'planner',
        stepIndex: 3,
        timestamp: '11:02:00',
        model: 'Gemini 4 Neon',
        hasRealText: true,
        conclusion: 'Verify brand group 3',
        branches: [
          { id: 'b_glm', lane: 'review', providerLabel: 'GLM-5.4', modeTag: '异构复审', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: 'GLM brand check' },
          { id: 'b_blk', lane: 'review', providerLabel: 'Hy4-Std', modeTag: '并发初评', status: 'blocked', statusLabel: '受阻', durationSec: 1, briefSummary: 'Blocked anchor check' }
        ]
      }
    ]
  };

  const recordedTimers = [];
  const clearedIds = new Set();
  const { ids, winListeners, indexHtml, appJs } = createAppTestSandbox({
    isDrawer: false,
    innerWidth: 1200,
    initialTimelines: [brandTimeline],
    onSetTimeout: (evt) => {
      if (evt.cleared !== undefined) clearedIds.add(evt.cleared);
      else recordedTimers.push(evt);
    }
  });
  await new Promise((r) => setTimeout(r, 40));

  // 1. validateDomIds across index.html + mock-data.js + mcp/ui-bridge.js + app.js
  const mockJs = fs.readFileSync(path.join(ROOT_DIR, 'mock-data.js'), 'utf8');
  const bridgeJs = fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'ui-bridge.js'), 'utf8');
  assert.doesNotThrow(() =>
    validateDomIds(indexHtml, [
      { relPath: 'mock-data.js', code: mockJs },
      { relPath: 'mcp/ui-bridge.js', code: bridgeJs },
      { relPath: 'app.js', code: appJs }
    ])
  );

  // 2. All 9 brands rendered with official SVG signatures & unique gradient IDs
  const html = ids.get('timelineCanvas').innerHTML;
  for (const brand of ['gemini', 'minimax', 'gemma', 'hy4', 'deepseek', 'qwen', 'claude', 'openai', 'glm']) {
    assert.match(html, new RegExp(`data-brand="${brand}"`), `must render ${brand}`);
  }
  // Gemini unique gradient IDs across multiple instances (planner + offload branch)
  const geminiGradIds = [...html.matchAll(/id="(gemini-grad-g-\d+)"/g)].map((m) => m[1]);
  assert.ok(geminiGradIds.length >= 2 && new Set(geminiGradIds).size === geminiGradIds.length, 'Gemini gradient IDs must be unique per icon');
  assert.match(html, /minimax-grad-\d+/);
  assert.match(html, /gemma-grad-\d+/);
  // Hy4 5-layer SVG colors
  assert.match(html, /<circle cx="12" cy="12" fill="#0055E9" r="12"\/>/);
  assert.match(html, /#00BCFF/);
  assert.match(html, /#A8DFF5/);
  assert.match(html, /#ECECEE/);
  // Blocked branch uses neutral anchor without color/gradient leak
  assert.match(html, /data-branch-id="b_blk"[\s\S]*?branch-blocked-anchor/);

  // 3. Verify renderBrandIcon(brandKey, 'var(--blocked)', { isBlocked: true }) emits monochrome var(--blocked) with zero '#' or gradient leaks
  const pathsStart = appJs.indexOf('const BRAND_SVG_PATHS = {');
  const pathsEnd = appJs.indexOf('const SVG_NS =');
  const iconFnStart = appJs.indexOf('let brandGradSeq = 0;');
  const iconFnEnd = appJs.indexOf('function formatDurationShort(');
  assert.ok(pathsStart > 0 && pathsEnd > pathsStart && iconFnStart > pathsEnd && iconFnEnd > iconFnStart);
  const iconCtx = {};
  vm.runInNewContext(
    `${appJs.slice(pathsStart, pathsEnd)}\n${appJs.slice(iconFnStart, iconFnEnd)}\nthis.renderBrandIcon = renderBrandIcon;`,
    iconCtx
  );
  for (const bk of ['gemini', 'minimax', 'gemma', 'hy4', 'deepseek', 'qwen', 'claude', 'openai', 'glm']) {
    const blockedSvg = iconCtx.renderBrandIcon(bk, 'var(--blocked)', { isBlocked: true });
    assert.match(blockedSvg, /fill="var\(--blocked\)"/, `${bk} blocked icon must use var(--blocked)`);
    assert.doesNotMatch(blockedSvg, /#|linearGradient|url\(#/, `${bk} blocked icon must not leak hex colors or gradients`);
  }

  // 4. 900ms scrollbar reveal + cleanup on pagehide
  const scrollTargets = [
    ids.get('timelineScroll'),
    ids.get('drawerSettingsPopover')
  ];
  for (const el of scrollTargets) {
    recordedTimers.length = 0;
    for (const fn of el._listeners.get('scroll') || []) fn({ target: el });
    assert.equal(el.classList.contains('is-scrolling'), true);
    const t900 = recordedTimers.find((t) => t.ms === 900);
    assert.ok(t900, `${el.id} scroll must schedule 900ms reveal timer`);
    t900.fn();
    assert.equal(el.classList.contains('is-scrolling'), false);
  }

  // Inline drawer capture scroll on timelineCanvas
  const inlineCls = new Set(['inline-drawer']);
  const mockInlineDrawer = {
    isConnected: true,
    classList: {
      add: (...c) => c.forEach((x) => inlineCls.add(x)),
      remove: (...c) => c.forEach((x) => inlineCls.delete(x)),
      contains: (c) => inlineCls.has(c)
    }
  };
  recordedTimers.length = 0;
  for (const fn of ids.get('timelineCanvas')._listeners.get('scroll') || []) {
    fn({ target: mockInlineDrawer });
  }
  assert.equal(mockInlineDrawer.classList.contains('is-scrolling'), true);
  const inlineT900 = recordedTimers.find((t) => t.ms === 900);
  assert.ok(inlineT900, 'inline-drawer scroll must schedule 900ms reveal timer');

  // pagehide triggers cleanupDetachedScrollTimers(true)
  for (const fn of winListeners.get('pagehide') || []) fn();
  assert.equal(mockInlineDrawer.classList.contains('is-scrolling'), false);
  assert.equal(clearedIds.has(inlineT900.tid), true);
});

test('app.js V5.3 slim-bar lineage dropdown, popover mutual exclusion, verified open-conv ack & Google 4-color CSS tokens', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');

  // 1. Verify Google 4-color tokens in styles.css (Red -> Blue -> Yellow -> Green)
  assert.match(stylesCss, /--subagent-lane-0:\s*#D93025/);
  assert.match(stylesCss, /--subagent-lane-1:\s*#1A73E8/);
  assert.match(stylesCss, /--subagent-lane-2:\s*#D48806/);
  assert.match(stylesCss, /--subagent-lane-3:\s*#1E8E3E/);
  assert.match(stylesCss, /--subagent-lane-0:\s*#F26357/);
  assert.match(stylesCss, /--subagent-lane-1:\s*#4F93FF/);
  assert.match(stylesCss, /--subagent-lane-2:\s*#F7C331/);
  assert.match(stylesCss, /--subagent-lane-3:\s*#3FC46D/);
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.drawer-lineage-popover\.hidden\s*\{\s*display:\s*none\s*!important;\s*\}/);

  // 2. Interactive slim-bar lineage dropdown & verified switch test
  const ids = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const parentPosted = [];
  const storageMap = new Map();

  const makeInteractiveNode = (id = '', initialClasses = []) => {
    const cls = new Set(initialClasses);
    const listeners = new Map();
    const attrs = new Map();
    const styleProps = new Map();
    let _html = '';
    let parsedElements = [];

    const parseAttrs = (attrStr) => {
      const ds = {};
      const aMap = new Map();
      let elId = '';
      const elCls = new Set();
      for (const m of attrStr.matchAll(/([a-zA-Z0-9_-]+)="([^"]*)"/g)) {
        const k = m[1];
        const v = m[2];
        aMap.set(k, v);
        if (k === 'id') elId = v;
        if (k === 'class') v.split(/\s+/).filter(Boolean).forEach((c) => elCls.add(c));
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          ds[camel] = v;
        }
      }
      return { ds, aMap, elId, elCls };
    };

    const rebuildChildren = (html) => {
      parsedElements = [];
      let curRow = null;
      for (const m of String(html || '').matchAll(/<(button|div|span)\b([^>]*)>/g)) {
        const tag = m[1].toUpperCase();
        const { ds, aMap, elId, elCls } = parseAttrs(m[2]);
        const cListeners = new Map();
        const childObj = {
          tagName: tag,
          id: elId,
          dataset: ds,
          innerHTML: '',
          textContent: '',
          isConnected: true,
          parentRow: null,
          classList: {
            add: (...c) => c.forEach((x) => elCls.add(x)),
            remove: (...c) => c.forEach((x) => elCls.delete(x)),
            toggle: (c, force) => (force === undefined ? (elCls.has(c) ? elCls.delete(c) : elCls.add(c)) : (force ? elCls.add(c) : elCls.delete(c))),
            contains: (c) => elCls.has(c)
          },
          setAttribute: (k, v) => aMap.set(k, String(v)),
          getAttribute: (k) => (aMap.has(k) ? aMap.get(k) : null),
          addEventListener: (t, fn) => {
            if (!cListeners.has(t)) cListeners.set(t, []);
            cListeners.get(t).push(fn);
          },
          _listeners: cListeners,
          scrollIntoView: () => {},
          closest: (sel) => {
            if (sel === '[data-lineage-preview]' && 'lineagePreview' in ds) return childObj;
            if (sel === '.dlp-preview-btn, [data-lineage-preview]' && (elCls.has('dlp-preview-btn') || 'lineagePreview' in ds)) return childObj;
            if (sel === '.dlp-row[data-lineage-row-id]') {
              if (elCls.has('dlp-row') && 'lineageRowId' in ds) return childObj;
              return childObj.parentRow || null;
            }
            return null;
          },
          querySelector: (sel) => {
            if (sel === '.dlp-main-btn') {
              return parsedElements.find((e) => e.parentRow === childObj && e.classList.contains('dlp-main-btn')) || null;
            }
            return null;
          },
          querySelectorAll: () => []
        };
        if (tag === 'DIV' && elCls.has('dlp-row')) {
          curRow = childObj;
        } else if (curRow && !elCls.has('dlp-list') && !elCls.has('dlp-header')) {
          childObj.parentRow = curRow;
        }
        parsedElements.push(childObj);
      }
    };

    const node = {
      id,
      value: '',
      textContent: '',
      title: '',
      checked: false,
      dataset: {},
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        removeProperty: (k) => styleProps.delete(k),
        getPropertyValue: (k) => styleProps.get(k) || '',
        top: ''
      },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      _listeners: listeners,
      getBoundingClientRect: () => ({ bottom: 30, top: 4, left: 0, right: 320, width: 320, height: 26 }),
      querySelectorAll: (sel) => {
        if (sel === '.dlp-row') return parsedElements.filter((e) => e.classList.contains('dlp-row'));
        if (sel === '.dlp-rail') return parsedElements.filter((e) => e.classList.contains('dlp-rail'));
        if (sel === '[data-lineage-switch]') return parsedElements.filter((e) => 'lineageSwitch' in e.dataset);
        if (sel === '[data-lineage-preview]') return parsedElements.filter((e) => 'lineagePreview' in e.dataset);
        if (sel === '[data-hl-key]') return parsedElements.filter((e) => 'hlKey' in e.dataset);
        return [];
      },
      querySelector: (sel) => {
        if (sel === '#drawerLineageTrigger') return parsedElements.find((e) => e.id === 'drawerLineageTrigger') || null;
        if (sel === '#drawerLineageList') return parsedElements.find((e) => e.id === 'drawerLineageList') || null;
        if (sel === '.dlp-row.is-current') return parsedElements.find((e) => e.classList.contains('dlp-row') && e.classList.contains('is-current')) || null;
        if (sel === '[data-highlight-trigger]') return parsedElements.find((e) => 'highlightTrigger' in e.dataset) || null;
        if (sel === '[data-highlight-dot]') return parsedElements.find((e) => 'highlightDot' in e.dataset) || null;
        if (sel === '[data-highlight-summary]') return parsedElements.find((e) => 'highlightSummary' in e.dataset) || null;
        if (sel === '[data-highlight-summary-btn]') return parsedElements.find((e) => 'highlightSummaryBtn' in e.dataset) || null;
        return null;
      },
      contains: () => false,
      isConnected: true
    };
    Object.defineProperty(node, 'innerHTML', {
      get: () => _html,
      set: (val) => {
        _html = String(val ?? '');
        rebuildChildren(_html);
      }
    });
    return node;
  };

  for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const clsM = m[0].match(/\bclass="([^"]*)"/);
    const initCls = clsM ? clsM[1].split(/\s+/).filter(Boolean) : [];
    ids.set(m[1], makeInteractiveNode(m[1], initCls));
  }

  const timelineChainCurrent = {
    id: 'conv_chain_curr_02',
    title: '当前正在调试的对话（很长的标题也不该被横向截断）',
    summary: { rounds: 1, branches: 0, totalCostCny: 0, totalCostUsd: 0, cacheRate: 80 },
    nodes: [{ id: 'u1', kind: 'user', timestamp: '10:00', summary: '开始排查' }],
    lineage: [
      { id: 'conv_chain_up_01', title: '上游已归档调研窗口', relation: 'upstream', handoffFile: '2026-12-16_调研交接.md' },
      { id: 'conv_chain_curr_02', title: '当前正在调试的对话（很长的标题也不该被横向截断）', relation: 'current', handoffFile: '' },
      { id: 'conv_chain_down_03', title: '下游待验收新窗口', relation: 'downstream', handoffFile: '2026-12-16_验收交接.md' }
    ]
  };
  const timelineChainSingle = {
    id: 'conv_single_04',
    title: '无接力孤立对话',
    summary: { rounds: 1, branches: 0, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
    nodes: [{ id: 'u2', kind: 'user', timestamp: '10:05', summary: '独立会话' }],
    lineage: []
  };

  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeInteractiveNode('body'),
    visibilityState: 'visible',
    activeElement: null,
    currentScript: null,
    baseURI: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_chain_curr_02',
    getElementById: (id) => ids.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener: () => {}
  };

  let copiedLink = '';
  let clipboardReject = false;
  const mockWin = {
    innerWidth: 320,
    location: {
      origin: 'http://127.0.0.1:4199',
      protocol: 'http:',
      search: '?drawer=1&conversationId=conv_chain_curr_02',
      href: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_chain_curr_02'
    },
    parent: { postMessage: (msg, origin) => parentPosted.push({ msg, origin }) },
    navigator: {
      clipboard: {
        writeText: async (txt) => {
          if (clipboardReject) throw new Error('Clipboard denied');
          copiedLink = txt;
        }
      }
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v))
    },
    matchMedia: (q) => ({ matches: !/prefers-reduced-motion/i.test(String(q || '')), addEventListener: () => {} }),
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout,
    clearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: { conversations: [] },
    fetch: async (rawUrl) => {
      const u = new URL(rawUrl, 'http://127.0.0.1:4199');
      if (u.pathname === '/api/health') {
        return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
      }
      if (u.pathname === '/api/conversations') {
        return {
          ok: true,
          status: 200,
          headers: { get: () => '' },
          json: async () => ({
            conversations: [
              { id: 'conv_chain_curr_02', title: timelineChainCurrent.title, lanes: [] },
              { id: 'conv_single_04', title: timelineChainSingle.title, lanes: [] }
            ],
            activeHint: { id: 'conv_chain_curr_02', updatedAt: Date.now() }
          })
        };
      }
      if (u.pathname === '/api/timeline') {
        const id = u.searchParams.get('id');
        const tl = id === 'conv_single_04'
          ? timelineChainSingle
          : (id === 'conv_chain_up_01'
            ? { ...timelineChainCurrent, id: 'conv_chain_up_01', title: '上游已归档调研窗口' }
            : timelineChainCurrent);
        return { ok: true, status: 200, headers: { get: () => 'W/"etag-v53"' }, json: async () => ({ timeline: tl }) };
      }
      return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
    }
  };
  mockWin.window = mockWin;
  mockWin.globalThis = mockWin;

  const roCallbacks = [];
  class FlowMockResizeObserver {
    constructor(cb) { roCallbacks.push(cb); }
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  const sandbox = {
    ...mockWin,
    ResizeObserver: FlowMockResizeObserver,
    document: mockDoc,
    navigator: mockWin.navigator,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map,
    Promise
  };
  vm.runInNewContext(appJs, sandbox, { filename: path.join(ROOT_DIR, 'app.js') });
  await new Promise((r) => setTimeout(r, 40));

  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:host-sync', payload: { visible: true, theme: 'dark', conversationId: 'conv_chain_curr_02' } }
    });
  }
  await new Promise((r) => setTimeout(r, 40));

  const lineageBar = ids.get('lineageBar');
  const lineagePop = ids.get('drawerLineagePopover');
  const settingsPop = ids.get('drawerSettingsPopover');
  const triggerBtn = lineageBar.querySelector('#drawerLineageTrigger');

  assert.ok(triggerBtn, 'drawer mode must render slim trigger button instead of horizontal truncated ribbon');
  assert.match(lineageBar.innerHTML, /共 3 窗 · 上游 1 \/ 下游 1/);
  assert.doesNotMatch(lineageBar.innerHTML, /class="lineage-node/);
  assert.equal(lineagePop.classList.contains('hidden'), true);

  // Open lineage dropdown
  for (const fn of triggerBtn._listeners.get('click') || []) fn({ stopPropagation() {} });
  assert.equal(lineagePop.classList.contains('hidden'), false);
  assert.equal(parentPosted.at(-1)?.msg?.type, 'agy-timeline:lineage-state');
  assert.equal(parentPosted.at(-1)?.msg?.open, true);

  // Mutual exclusion: opening settings popover closes lineage popover
  for (const fn of winListeners.get('message') || []) {
    fn({ source: mockWin.parent, origin: 'http://127.0.0.1:4199', data: { type: 'agy-timeline:toggle-settings', open: true } });
  }
  assert.equal(settingsPop.classList.contains('hidden'), false);
  assert.equal(lineagePop.classList.contains('hidden'), true);

  // Re-open lineage popover closes settings popover, and Escape closes lineage popover
  for (const fn of triggerBtn._listeners.get('click') || []) fn({ stopPropagation() {} });
  assert.equal(lineagePop.classList.contains('hidden'), false);
  assert.equal(settingsPop.classList.contains('hidden'), true);
  for (const fn of docListeners.get('keydown') || []) fn({ key: 'Escape' });
  assert.equal(lineagePop.classList.contains('hidden'), true);

  // Clicking anywhere on a non-current .dlp-row (e.g. rail/padding) posts open-conv via row delegation and waits for ack
  for (const fn of triggerBtn._listeners.get('click') || []) fn({ stopPropagation() {} });
  const listEl = lineagePop.querySelector('#drawerLineageList');
  assert.ok(listEl);
  const rows = lineagePop.querySelectorAll('.dlp-row');
  const rails = lineagePop.querySelectorAll('.dlp-rail');
  const upstreamRow = rows.find((r) => r.dataset.lineageRowId === 'conv_chain_up_01');
  const upstreamRail = rails.find((r) => r.parentRow === upstreamRow);
  assert.ok(upstreamRow && upstreamRail);
  const postedBefore = parentPosted.length;
  for (const fn of listEl._listeners.get('click') || []) fn({ target: upstreamRail, stopPropagation() {} });
  assert.equal(lineagePop.classList.contains('hidden'), true);

  const openConvPost = parentPosted.slice(postedBefore).find((p) => p.msg?.type === 'agy-timeline:open-conv');
  assert.ok(openConvPost?.msg?.requestId);
  assert.equal(openConvPost.msg.conversationId, 'conv_chain_up_01');
  assert.doesNotMatch(ids.get('drawerToast').textContent, /已请求 Antigravity 打开对话/);

  // Simulate successful router ack from host
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: {
        type: 'agy-timeline:open-conv-result',
        requestId: openConvPost.msg.requestId,
        conversationId: 'conv_chain_up_01',
        ok: true,
        method: 'router'
      }
    });
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.match(ids.get('drawerToast').textContent, /已切换至：上游已归档调研窗口/);

  // Failed ack with clipboard copy success -> copies link honestly
  const downstreamRow = rows.find((r) => r.dataset.lineageRowId === 'conv_chain_down_03');
  const postedBeforeFail = parentPosted.length;
  for (const fn of listEl._listeners.get('click') || []) fn({ target: downstreamRow, stopPropagation() {} });
  const failReq = parentPosted.slice(postedBeforeFail).find((p) => p.msg?.type === 'agy-timeline:open-conv');
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: {
        type: 'agy-timeline:open-conv-result',
        requestId: failReq.msg.requestId,
        conversationId: 'conv_chain_down_03',
        ok: false,
        method: 'none',
        reason: 'host-router-unavailable'
      }
    });
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.match(copiedLink, /conversation:\/\/conv_chain_down_03/);
  assert.match(ids.get('drawerToast').textContent, /未能自动切换宿主对话/);

  // Failed ack when clipboard rejects -> must NOT claim "已复制对话链接", should display target ID
  clipboardReject = true;
  const postedBeforeClipFail = parentPosted.length;
  for (const fn of listEl._listeners.get('click') || []) fn({ target: downstreamRow, stopPropagation() {} });
  const clipFailReq = parentPosted.slice(postedBeforeClipFail).find((p) => p.msg?.type === 'agy-timeline:open-conv');
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: {
        type: 'agy-timeline:open-conv-result',
        requestId: clipFailReq.msg.requestId,
        conversationId: 'conv_chain_down_03',
        ok: false,
        method: 'none',
        reason: 'host-router-unavailable'
      }
    });
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.doesNotMatch(ids.get('drawerToast').textContent, /已复制对话链接/);
  assert.match(ids.get('drawerToast').textContent, /conv_chain_down_03/);
  clipboardReject = false;

  // Superseded open-conv in app.js: firing A then B cancels A's pending request so stale fail ack for A is ignored
  const postedSup = parentPosted.length;
  for (const fn of listEl._listeners.get('click') || []) fn({ target: upstreamRow, stopPropagation() {} });
  const reqA = parentPosted.slice(postedSup).find((p) => p.msg?.type === 'agy-timeline:open-conv');
  const postedSup2 = parentPosted.length;
  for (const fn of listEl._listeners.get('click') || []) fn({ target: downstreamRow, stopPropagation() {} });
  const reqB = parentPosted.slice(postedSup2).find((p) => p.msg?.type === 'agy-timeline:open-conv');
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv-result', requestId: reqB.msg.requestId, conversationId: 'conv_chain_down_03', ok: true, method: 'router' }
    });
  }
  await new Promise((r) => setTimeout(r, 15));
  assert.match(ids.get('drawerToast').textContent, /已切换至：下游待验收新窗口/);
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv-result', requestId: reqA.msg.requestId, conversationId: 'conv_chain_up_01', ok: false, method: 'none', reason: 'superseded' }
    });
  }
  await new Promise((r) => setTimeout(r, 15));
  assert.match(ids.get('drawerToast').textContent, /已切换至：下游待验收新窗口/, 'stale failure for superseded reqA must not overwrite reqB success');

  // Clicking preview icon switches timeline locally via delegation WITHOUT posting open-conv and shows locked bar
  const previewBtns = lineagePop.querySelectorAll('[data-lineage-preview]');
  const upstreamPreviewBtn = previewBtns.find((b) => b.dataset.lineagePreview === 'conv_chain_up_01');
  assert.ok(upstreamPreviewBtn);
  const postedBeforePreview = parentPosted.length;
  for (const fn of listEl._listeners.get('click') || []) fn({ target: upstreamPreviewBtn, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(
    parentPosted.slice(postedBeforePreview).some((p) => p.msg?.type === 'agy-timeline:open-conv'),
    false,
    'preview button must NOT switch host conversation'
  );
  assert.equal(ids.get('drawerLockedBar').classList.contains('hidden'), false);

  // Switching host to a single-node conversation keeps dual-slot 27px highlight bar & hides lineage popover
  for (const fn of winListeners.get('message') || []) {
    fn({
      source: mockWin.parent,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:host-sync', payload: { visible: true, theme: 'dark', conversationId: 'conv_single_04' } }
    });
  }
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(lineageBar.querySelector('#drawerLineageTrigger'), null);
  assert.ok(lineageBar.querySelector('[data-highlight-trigger]'), 'single-node drawer view must retain highlight trigger');
  assert.match(lineageBar.innerHTML, /高亮 · 全部/);
  assert.equal(lineagePop.innerHTML, '');
  assert.equal(lineagePop.classList.contains('hidden'), true);
});

test('V5.4 multi-select highlight focus UI contract works in both drawer and standalone modes', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');

  // Verify build-mcp-ui DOM ID contract and styles.css highlight/dimming/whisper rules
  validateDomIds(indexHtml, [{ relPath: 'app.js', code: appJs }]);
  assert.match(stylesCss, /#timelineStage\.is-hl-dim-discussion\s+\.tl-row\[data-hl-group="discussion"\]/);
  assert.match(stylesCss, /#timelineStage\.is-hl-dim-external\s+\.svg-curve-stroke-group\s+\.svg-cluster-group/);
  assert.doesNotMatch(stylesCss, /#timelineStage\.is-hl-dim-external[^\n]*\.svg-curve-halo/);
  assert.doesNotMatch(stylesCss, /\.prework-dispatch-hint/);
  assert.doesNotMatch(stylesCss, /is-hl-focus-external/);
  assert.doesNotMatch(appJs, /is-hl-focus-external|prework-dispatch-hint/);
  assert.doesNotMatch(stylesCss, /body\.is-drawer-mode\s+\.drawer-whisper\b/);
  assert.match(stylesCss, /\.bubble-overlay\s*\{[^}]*position:\s*absolute;[^}]*pointer-events:\s*none;[^}]*z-index:\s*6/);
  assert.match(stylesCss, /\.float-bubble\.is-visible[\s\S]*?\.float-bubble\.is-swapping[\s\S]*?\.float-bubble\.is-hover-yield[\s\S]*?\.float-bubble\.is-fading-out/);
  assert.match(stylesCss, /:root\[data-resolved-theme="dark"\]\s+\.float-bubble\s*\{/);

  const runUiSandbox = async ({ drawerMode, initStorageRaw = '' }) => {
    const ids = new Map();
    const docListeners = new Map();
    const winListeners = new Map();
    const parentPosted = [];
    const storageMap = new Map();
    if (initStorageRaw) storageMap.set('agy_timeline_highlight_v1', initStorageRaw);

    const makeMockEl = (id = '', initialClasses = []) => {
      const cls = new Set(initialClasses);
      const listeners = new Map();
      const attrs = new Map();
      const styleProps = new Map();
      let _html = '';
      let children = [];

      const parseAttrs = (attrStr) => {
        const ds = {};
        const aMap = new Map();
        let elId = '';
        const elCls = new Set();
        for (const m of attrStr.matchAll(/([a-zA-Z0-9_-]+)="([^"]*)"/g)) {
          const k = m[1];
          const v = m[2];
          aMap.set(k, v);
          if (k === 'id') elId = v;
          if (k === 'class') v.split(/\s+/).filter(Boolean).forEach((c) => elCls.add(c));
          if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            ds[camel] = v;
          }
        }
        return { ds, aMap, elId, elCls };
      };

      const rebuild = (html) => {
        children = [];
        for (const m of String(html || '').matchAll(/<(button|div|span)\b([^>]*)>/g)) {
          const { ds, aMap, elId, elCls } = parseAttrs(m[2]);
          const cListeners = new Map();
          const child = {
            tagName: m[1].toUpperCase(),
            id: elId,
            dataset: ds,
            disabled: /\bdisabled\b/.test(m[2]),
            classList: {
              add: (...c) => c.forEach((x) => elCls.add(x)),
              remove: (...c) => c.forEach((x) => elCls.delete(x)),
              toggle: (c, force) => (force === undefined ? (elCls.has(c) ? elCls.delete(c) : elCls.add(c)) : (force ? elCls.add(c) : elCls.delete(c))),
              contains: (c) => elCls.has(c)
            },
            setAttribute: (k, v) => aMap.set(k, String(v)),
            getAttribute: (k) => (aMap.has(k) ? aMap.get(k) : null),
            addEventListener: (t, fn) => {
              if (!cListeners.has(t)) cListeners.set(t, []);
              cListeners.get(t).push(fn);
            },
            _listeners: cListeners,
            closest: (sel) => {
              if (sel === '[data-hl-key]' && 'hlKey' in ds) return child;
              if (sel.includes('[data-highlight-trigger]') && 'highlightTrigger' in ds) return child;
              if (sel.includes('[data-highlight-summary-btn]') && 'highlightSummaryBtn' in ds) return child;
              return null;
            },
            querySelector: () => null,
            querySelectorAll: () => []
          };
          children.push(child);
        }
      };

      const node = {
        id,
        value: '',
        textContent: '',
        disabled: false,
        dataset: {},
        style: {
          setProperty: (k, v) => styleProps.set(k, String(v)),
          removeProperty: (k) => styleProps.delete(k),
          getPropertyValue: (k) => styleProps.get(k) || '',
          top: '',
          left: '',
          right: ''
        },
        classList: {
          add: (...c) => c.forEach((x) => cls.add(x)),
          remove: (...c) => c.forEach((x) => cls.delete(x)),
          toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
          contains: (c) => cls.has(c)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        addEventListener: (t, fn) => {
          if (!listeners.has(t)) listeners.set(t, []);
          listeners.get(t).push(fn);
        },
        _listeners: listeners,
        getBoundingClientRect: () => ({ bottom: 42, top: 10, left: 100, right: 310, width: 210, height: 32 }),
        querySelectorAll: (sel) => {
          if (sel === '[data-hl-key]') return children.filter((e) => 'hlKey' in e.dataset);
          return [];
        },
        querySelector: (sel) => {
          if (sel === '#drawerLineageTrigger') return children.find((e) => e.id === 'drawerLineageTrigger') || null;
          if (sel === '[data-highlight-trigger]') return children.find((e) => 'highlightTrigger' in e.dataset) || null;
          if (sel === '[data-highlight-dot]') return children.find((e) => 'highlightDot' in e.dataset) || null;
          if (sel === '[data-highlight-summary]') return children.find((e) => 'highlightSummary' in e.dataset) || null;
          if (sel === '[data-highlight-summary-btn]') return children.find((e) => 'highlightSummaryBtn' in e.dataset) || null;
          return null;
        },
        contains: (target) => target === node || children.includes(target),
        isConnected: true
      };
      Object.defineProperty(node, 'innerHTML', {
        get: () => _html,
        set: (val) => {
          _html = String(val ?? '');
          rebuild(_html);
        }
      });
      return node;
    };

    for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
      const clsM = m[0].match(/\bclass="([^"]*)"/);
      const initCls = clsM ? clsM[1].split(/\s+/).filter(Boolean) : [];
      ids.set(m[1], makeMockEl(m[1], initCls));
    }
    const dhpListBlock = indexHtml.match(/<div class="dhp-list" id="dhpList">([\s\S]*?)<\/div>\s*<\/section>/);
    if (dhpListBlock && ids.has('dhpList')) {
      ids.get('dhpList').innerHTML = dhpListBlock[1];
    }

    const timelineSample = {
      id: 'conv_hl_chain_02',
      title: '高亮测试窗口',
      summary: { rounds: 1, branches: 1, totalCostCny: 0, totalCostUsd: 0.12, cacheRate: 80 },
      nodes: [
        { id: 'u1', kind: 'user', timestamp: '10:00', content: '排查外部 API 脚本穿透问题' },
        {
          id: 'p1',
          kind: 'planner',
          model: 'gemini-4-neon',
          timestamp: '10:01',
          title: '派发外援',
          conclusion: '启动并行外援检查',
          branches: [
            {
              id: 'b1',
              lane: 'offload',
              laneLabel: 'Gemini API 分流',
              providerLabel: 'gemini-4-hydrogen',
              modeTag: 'run_civ_batch.py · standard',
              status: 'ok',
              statusLabel: '分流完成',
              durationSec: 5,
              instruction: '执行批次检查',
              result: '完成',
              costText: '$0.120',
              tokensText: 'in 1.0k / out 200'
            }
          ]
        }
      ],
      lineage: [
        { id: 'conv_hl_chain_01', title: '上游窗口', relation: 'upstream', handoffFile: 'h1.md' },
        { id: 'conv_hl_chain_02', title: '高亮测试窗口', relation: 'current', handoffFile: '' }
      ]
    };

    const mockDoc = {
      documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
      body: makeMockEl('body'),
      visibilityState: 'visible',
      activeElement: null,
      currentScript: null,
      baseURI: drawerMode ? 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_hl_chain_02' : 'http://127.0.0.1:4199/',
      getElementById: (id) => ids.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (t, fn) => {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener: () => {}
    };

    const mockWin = {
      innerWidth: drawerMode ? 320 : 1280,
      location: {
        origin: 'http://127.0.0.1:4199',
        protocol: 'http:',
        search: drawerMode ? '?drawer=1&conversationId=conv_hl_chain_02' : '',
        href: drawerMode ? 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_hl_chain_02' : 'http://127.0.0.1:4199/'
      },
      parent: drawerMode ? { postMessage: (msg, origin) => parentPosted.push({ msg, origin }) } : null,
      localStorage: {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v))
      },
      matchMedia: (q) => ({ matches: !/prefers-reduced-motion/i.test(String(q || '')), addEventListener: () => {} }),
      addEventListener: (t, fn) => {
        if (!winListeners.has(t)) winListeners.set(t, []);
        winListeners.get(t).push(fn);
      },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      setTimeout,
      clearTimeout,
      document: mockDoc,
      AGY_TIMELINE_MOCK: { conversations: [] },
      fetch: async (rawUrl) => {
        const u = new URL(rawUrl, 'http://127.0.0.1:4199');
        if (u.pathname === '/api/health') {
          return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
        }
        if (u.pathname === '/api/conversations') {
          return {
            ok: true,
            status: 200,
            headers: { get: () => '' },
            json: async () => ({
              conversations: [
                { id: 'conv_hl_chain_02', title: timelineSample.title, lanes: ['offload'] },
                { id: 'conv_hl_chain_01', title: '上游窗口', lanes: [] }
              ],
              activeHint: { id: 'conv_hl_chain_02', updatedAt: Date.now() }
            })
          };
        }
        if (u.pathname === '/api/timeline') {
          return { ok: true, status: 200, headers: { get: () => 'W/"etag-v54"' }, json: async () => ({ timeline: timelineSample }) };
        }
        return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
      }
    };
    if (!drawerMode) mockWin.parent = mockWin;
    mockWin.window = mockWin;
    mockWin.globalThis = mockWin;

    const sandbox = {
      ...mockWin,
      document: mockDoc,
      URL,
      URLSearchParams,
      Date,
      Math,
      JSON,
      Object,
      Array,
      String,
      Number,
      Boolean,
      RegExp,
      Error,
      Set,
      Map,
      Promise
    };
    vm.runInNewContext(appJs, sandbox, { filename: path.join(ROOT_DIR, 'app.js') });
    await new Promise((r) => setTimeout(r, 45));
    return { ids, docListeners, winListeners, parentPosted, storageMap, mockWin };
  };

  // 1. Corrupt or all-false storage falls back to all-checked default
  for (const badRaw of ['{corrupt-json', JSON.stringify({ discussion: false, planner: false, external: false })]) {
    const env = await runUiSandbox({ drawerMode: true, initStorageRaw: badRaw });
    const stage = env.ids.get('timelineStage');
    assert.equal(stage.classList.contains('is-hl-dim-discussion'), false);
    assert.equal(stage.classList.contains('is-hl-dim-planner'), false);
    assert.equal(stage.classList.contains('is-hl-dim-external'), false);
  }

  // 2. Drawer mode full lifecycle: dual-slot, host sync, 3-way mutual exclusion, guard last item, reset, collapse/switch close
  const drawer = await runUiSandbox({ drawerMode: true });
  const lineageBar = drawer.ids.get('lineageBar');
  const hlPop = drawer.ids.get('drawerHighlightPopover');
  const linPop = drawer.ids.get('drawerLineagePopover');
  const setPop = drawer.ids.get('drawerSettingsPopover');
  const stage = drawer.ids.get('timelineStage');
  const canvasHtml = drawer.ids.get('timelineCanvas').innerHTML;

  assert.ok(lineageBar.querySelector('#drawerLineageTrigger'));
  assert.ok(lineageBar.querySelector('[data-highlight-trigger]'));
  assert.match(canvasHtml, /data-hl-group="discussion"/);
  assert.match(canvasHtml, /data-hl-group="planner"/);
  assert.match(canvasHtml, /data-hl-group="external"/);
  assert.doesNotMatch(canvasHtml, /prework-dispatch-hint/);
  assert.match(canvasHtml, /<span class="action-hint">并发 1 路外援 ↘<\/span>/);

  // Open highlight popover -> notifies host via agy-timeline:lineage-state open: true
  const hlTrig = lineageBar.querySelector('[data-highlight-trigger]');
  for (const fn of hlTrig._listeners.get('click') || []) fn({ stopPropagation() {} });
  assert.equal(hlPop.classList.contains('hidden'), false);
  assert.equal(drawer.parentPosted.at(-1)?.msg?.type, 'agy-timeline:lineage-state');
  assert.equal(drawer.parentPosted.at(-1)?.msg?.open, true);

  // Mutual exclusion with lineage & settings popovers
  const linTrig = lineageBar.querySelector('#drawerLineageTrigger');
  for (const fn of linTrig._listeners.get('click') || []) fn({ stopPropagation() {} });
  assert.equal(linPop.classList.contains('hidden'), false);
  assert.equal(hlPop.classList.contains('hidden'), true);

  for (const fn of hlTrig._listeners.get('click') || []) fn({ stopPropagation() {} });
  assert.equal(hlPop.classList.contains('hidden'), false);
  assert.equal(linPop.classList.contains('hidden'), true);

  for (const fn of drawer.winListeners.get('message') || []) {
    fn({ source: drawer.mockWin.parent, origin: 'http://127.0.0.1:4199', data: { type: 'agy-timeline:toggle-settings', open: true } });
  }
  assert.equal(setPop.classList.contains('hidden'), false);
  assert.equal(hlPop.classList.contains('hidden'), true);

  // Re-open and uncheck discussion + planner -> keeps external, guards last item with toast
  for (const fn of hlTrig._listeners.get('click') || []) fn({ stopPropagation() {} });
  const dhpList = drawer.ids.get('dhpList');
  const hlItems = dhpList.querySelectorAll('[data-hl-key]');
  const btnDisc = hlItems.find((b) => b.dataset.hlKey === 'discussion');
  const btnPlan = hlItems.find((b) => b.dataset.hlKey === 'planner');
  const btnExt = hlItems.find((b) => b.dataset.hlKey === 'external');
  assert.ok(btnDisc && btnPlan && btnExt);

  for (const fn of dhpList._listeners.get('click') || []) fn({ target: btnDisc, stopPropagation() {} });
  for (const fn of dhpList._listeners.get('click') || []) fn({ target: btnPlan, stopPropagation() {} });
  assert.equal(stage.classList.contains('is-hl-dim-discussion'), true);
  assert.equal(stage.classList.contains('is-hl-dim-planner'), true);
  assert.equal(stage.classList.contains('is-hl-dim-external'), false);
  assert.equal(stage.classList.contains('is-hl-focus-external'), false);
  assert.equal(lineageBar.querySelector('[data-highlight-dot]').classList.contains('hidden'), false);
  const persisted = JSON.parse(drawer.storageMap.get('agy_timeline_highlight_v1'));
  assert.deepEqual(persisted, { discussion: false, planner: false, external: true });

  // Attempt to uncheck last item (external) -> blocked + toast
  for (const fn of dhpList._listeners.get('click') || []) fn({ target: btnExt, stopPropagation() {} });
  assert.equal(stage.classList.contains('is-hl-dim-external'), false);
  assert.match(drawer.ids.get('drawerToast').textContent, /至少保留 1 项高亮/);

  // Reset restores all 3
  for (const fn of drawer.ids.get('dhpResetBtn')._listeners.get('click') || []) fn({ stopPropagation() {} });
  assert.equal(stage.classList.contains('is-hl-dim-discussion'), false);
  assert.equal(stage.classList.contains('is-hl-dim-planner'), false);

  // Escape, outside pointerdown, and host visible=false close popover
  for (const fn of drawer.docListeners.get('keydown') || []) fn({ key: 'Escape' });
  assert.equal(hlPop.classList.contains('hidden'), true);
  for (const fn of hlTrig._listeners.get('click') || []) fn({ stopPropagation() {} });
  for (const fn of drawer.docListeners.get('pointerdown') || []) fn({ target: { closest: () => null } });
  assert.equal(hlPop.classList.contains('hidden'), true);
  for (const fn of hlTrig._listeners.get('click') || []) fn({ stopPropagation() {} });
  for (const fn of drawer.winListeners.get('message') || []) {
    fn({ source: drawer.mockWin.parent, origin: 'http://127.0.0.1:4199', data: { type: 'agy-timeline:host-sync', payload: { visible: false } } });
  }
  assert.equal(hlPop.classList.contains('hidden'), true);

  // 3. Standalone wide mode button + shared popover
  const wide = await runUiSandbox({ drawerMode: false });
  const wideBtn = wide.ids.get('toggleHighlightBtn');
  const widePop = wide.ids.get('drawerHighlightPopover');
  for (const fn of wideBtn._listeners.get('click') || []) fn({ stopPropagation() {} });
  assert.equal(widePop.classList.contains('hidden'), false);
  const wideList = wide.ids.get('dhpList');
  const wideDisc = wideList.querySelectorAll('[data-hl-key]').find((b) => b.dataset.hlKey === 'discussion');
  for (const fn of wideList._listeners.get('click') || []) fn({ target: wideDisc, stopPropagation() {} });
  assert.equal(wide.ids.get('timelineStage').classList.contains('is-hl-dim-discussion'), true);
  assert.equal(wide.ids.get('toggleHighlightLabel').textContent, '高亮 2/3');
  assert.equal(wide.ids.get('standaloneHighlightDot').classList.contains('hidden'), false);
});

test('V5.4.9 native 4-color running ring CSS contract, quiet dispatch entry, and stop-at-avatar running branch', async () => {
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  assert.doesNotMatch(stylesCss, /\.svg-branch-running\s*\{\s*stroke-dasharray:/, 'legacy dashed running rule must be removed');
  assert.doesNotMatch(stylesCss, /@keyframes\s+pulseTravel\b/, 'legacy hard-dash pulseTravel rule must be removed');
  assert.doesNotMatch(stylesCss, /@keyframes\s+runningBaseBreath\b/, 'original solid rail must not pulse or fade');
  assert.doesNotMatch(stylesCss, /\.branch-running-tip\b/, 'legacy .branch-running-tip dot must be removed');
  assert.doesNotMatch(stylesCss, /\.svg-comet-(?:aura|rim)\b/, 'legacy wide blurred comet rules must be removed');
  assert.doesNotMatch(stylesCss, /@keyframes\s+beltBreath\b/, 'running belt must be static without beltBreath');
  assert.doesNotMatch(stylesCss, /@keyframes\s+avatarBreath\b/, 'legacy avatarBreath must be replaced by native ring');
  assert.doesNotMatch(stylesCss, /@keyframes\s+runningPulseTravel\b/, 'legacy runningPulseTravel must be removed');
  assert.doesNotMatch(stylesCss, /\.svg-running-pulse-(?:glow|beam)\b/, 'legacy running pulse ellipse classes must be removed');
  assert.doesNotMatch(stylesCss, /\.svg-running-tip-(?:pulse|dot)\b/, 'legacy running tip classes must be removed');

  for (const v of [
    '--running-pulse-core',
    '--running-pulse-glow',
    '--running-tip-ripple',
    '--running-pulse-head-tint',
    '--running-pulse-tint-mix',
    '--running-pulse-tail-tint',
    '--ag-ring-glow-opacity'
  ]) {
    assert.match(stylesCss, new RegExp(`:root\\s*\\{[\\s\\S]*?${v}:`), `light theme must define ${v}`);
    assert.match(stylesCss, new RegExp(`:root\\[data-resolved-theme="dark"\\]\\s*\\{[\\s\\S]*?${v}:`), `dark theme must define ${v}`);
  }
  assert.match(stylesCss, /:root\s*\{[\s\S]*?--ag-running-ring-grad:\s*conic-gradient\([\s\S]*?#2a74e7\s+0%[\s\S]*?#6eb5f2\s+44%[\s\S]*?#ffffff\s+72\.5%[\s\S]*?#1b4bb4\s+75%/, 'must define native 4-color conic gradient with ~70% blue dominance');

  assert.match(stylesCss, /@keyframes\s+agNativeRingSpin\b/, '@keyframes agNativeRingSpin must exist');
  assert.match(stylesCss, /@keyframes\s+agNativeRingRetract\b[\s\S]*?scale\(0\.96\)/, '@keyframes agNativeRingRetract must retract to scale(0.96)');
  assert.match(
    stylesCss,
    /\.rail-avatar\.is-running-avatar:not\(\.is-blocked-avatar\),[\s\S]*?\.rail-avatar\[data-brand="openai"\]\.is-running-avatar:not\(\.is-blocked-avatar\)[\s\S]*?--ag-avatar-border:\s*2px;[\s\S]*?--ag-ring-glow-blur:\s*1\.2px;[\s\S]*?border-width:\s*var\(--ag-avatar-border\);[\s\S]*?border-color:\s*transparent\s*!important;[\s\S]*?background-clip:\s*padding-box;[\s\S]*?box-shadow:\s*none;/
  );
  assert.doesNotMatch(
    stylesCss,
    /\.is-ring-retracting[^{]*\{[^}]*border-color:\s*transparent\s*!important;/,
    '.is-ring-retracting must preserve static avatar border instead of transparent !important'
  );
  assert.match(
    stylesCss,
    /\.rail-avatar\.is-running-avatar:not\(\.is-blocked-avatar\)::before[\s\S]*?inset:\s*calc\(-1 \* var\(--ag-avatar-border,\s*2px\)\);[\s\S]*?padding:\s*var\(--ag-avatar-border,\s*2px\);[\s\S]*?z-index:\s*2;[\s\S]*?-webkit-mask-composite:\s*xor;[\s\S]*?mask-composite:\s*exclude;/
  );
  assert.match(stylesCss, /animation:\s*agNativeRingSpin\s+1\.35s\s+linear\s+var\(--ag-ring-delay,\s*0s\)\s+infinite;/);
  assert.match(stylesCss, /animation:\s*agNativeRingRetract\s+180ms\s+ease-out/);
  assert.match(
    stylesCss,
    /body\.is-drawer-mode\s+\.wing-axis\s+\.rail-avatar\.is-running-avatar:not\(\.is-blocked-avatar\)[\s\S]*?--ag-avatar-border:\s*1\.5px;[\s\S]*?--ag-ring-glow-blur:\s*0\.8px;[\s\S]*?border-width:\s*var\(--ag-avatar-border\);[\s\S]*?border-color:\s*transparent\s*!important;[\s\S]*?background-clip:\s*padding-box;[\s\S]*?box-shadow:\s*none;/
  );
  assert.match(
    stylesCss,
    /body\.is-drawer-mode\s+\.wing-axis\s+\.rail-avatar\.is-ring-retracting:not\(\.is-blocked-avatar\)[\s\S]*?--ag-avatar-border:\s*1\.5px;[\s\S]*?--ag-ring-glow-blur:\s*0\.8px;/
  );

  // Solid spine dots (no hollow circles)
  assert.match(stylesCss, /\.rail-dot-dialogue\s*\{[\s\S]*?width:\s*11px;[\s\S]*?height:\s*11px;[\s\S]*?border:\s*none;/);
  assert.match(stylesCss, /\.rail-dot-noise\s*\{[\s\S]*?width:\s*8px;[\s\S]*?height:\s*8px;[\s\S]*?border:\s*none;/);
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.rail-dot-dialogue\s*\{[\s\S]*?width:\s*8px;[\s\S]*?height:\s*8px;[\s\S]*?border:\s*none;/);
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.rail-dot-noise\s*\{[\s\S]*?width:\s*6px;[\s\S]*?height:\s*6px;[\s\S]*?border:\s*none;/);

  // Unified dual-layer optical head & arrival bloom
  assert.match(stylesCss, /@keyframes\s+flowHeadArriveExpand\b/);
  assert.match(stylesCss, /@keyframes\s+arrivalBloom\b/);
  assert.match(stylesCss, /@keyframes\s+avatarArriveExpand\b/);
  assert.match(stylesCss, /\.svg-flow-head-aura-stop-head\b/);
  assert.match(stylesCss, /\.svg-flow-head-core-stop\b/);
  assert.match(stylesCss, /\.svg-arrival-bloom\b/);
  assert.match(stylesCss, /\.svg-merge-impact-ripple\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?1\s+forwards;/);
  assert.match(
    stylesCss,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.rail-avatar\.is-running-avatar::before,[\s\S]*?\.rail-avatar\.is-running-avatar::after,[\s\S]*?\.rail-avatar\.is-ring-retracting::before,[\s\S]*?\.rail-avatar\.is-ring-retracting::after[\s\S]*?animation:\s*none\s*!important;[\s\S]*?\.svg-flow-head-dot,[\s\S]*?\.svg-arrival-bloom,[\s\S]*?\.svg-merge-impact-ripple,[\s\S]*?\.rail-avatar\.is-ring-retracting::before,[\s\S]*?\.rail-avatar\.is-ring-retracting::after\s*\{\s*display:\s*none\s*!important;/
  );

  const { ids, winListeners, mockDoc } = createAppTestSandbox({ isDrawer: true, innerWidth: 320 });
  const svgChildren = [];
  class PulseMockSvgNode {
    constructor(tag) {
      this.tag = tag;
      this.attrs = {};
      this.children = [];
      this.styles = new Map();
      const cls = new Set();
      this.classList = {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        contains: (c) => cls.has(c)
      };
      this._cls = cls;
      this.style = {
        setProperty: (k, v) => this.styles.set(k, String(v)),
        getPropertyValue: (k) => this.styles.get(k) || ''
      };
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') {
        this._cls.clear();
        for (const token of String(v).split(/\s+/).filter(Boolean)) this._cls.add(token);
      }
    }
    getAttribute(k) {
      return this.attrs[k] ?? null;
    }
    appendChild(ch) { this.children.push(ch); return ch; }
    getTotalLength() { return 48; }
  }

  const graphSvg = ids.get('graphSvg');
  Object.defineProperty(graphSvg, 'innerHTML', {
    get: () => '',
    set: () => { svgChildren.length = 0; }
  });
  graphSvg.appendChild = (ch) => { svgChildren.push(ch); return ch; };
  mockDoc.createElementNS = (_ns, tag) => new PulseMockSvgNode(tag);

  const stage = ids.get('timelineStage');
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420, right: 320, bottom: 420 });

  const makeBoxEl = (box, dataset = {}, cls = []) => ({
    dataset,
    classList: { contains: (c) => cls.includes(c) },
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
    querySelector: () => null,
    querySelectorAll: () => []
  });

  const forkAnchorEl = makeBoxEl({ left: 8.3, top: 18.4, width: 8, height: 8 });
  const forkRowEl = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
    rowType: 'fork',
    parentId: 'pm_pulse',
    rowId: 'pm_pulse',
    kind: 'planner',
    color: '#4285F4',
    mainConcurrent: '0',
    allBlocked: '0'
  }, ['tl-row', 'tl-fork-row']);
  forkRowEl.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchorEl : null);

  // 1 running branch with fractional coordinates & tall entry rail (entry must stay quiet; continuous pulse covers tail + elbow)
  const runAvatarEl = makeBoxEl({ left: 20.75, top: 96.25, width: 20, height: 20 });
  const runCardEl = makeBoxEl({ left: 96, top: 92, width: 204, height: 56.75 });
  const runRowEl = makeBoxEl({ left: 0, top: 92, width: 320, height: 56 }, {
    rowType: 'branch',
    parentId: 'pm_pulse',
    branchId: 'br_run_0',
    laneIndex: '0',
    status: 'running',
    color: '#1A73E8',
    lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  runRowEl.querySelector = (sel) => (sel.includes('branch-node-avatar') ? runAvatarEl : (sel.includes('branch-card') ? runCardEl : null));

  // 1 folded +N bundle row on outer lane 4 (must keep static dashed stroke and NO pulse/elbow)
  const bundleBadgeEl = makeBoxEl({ left: 83, top: 196, width: 14, height: 14 });
  const bundleCardEl = makeBoxEl({ left: 104, top: 170, width: 196, height: 42 });
  const bundleInnerEl = makeBoxEl({ left: 0, top: 170, width: 320, height: 42 }, {
    laneIndex: '4',
    hiddenCount: '2'
  });
  const bundleRowEl = makeBoxEl({ left: 0, top: 170, width: 320, height: 42 }, {
    rowType: 'bundle',
    parentId: 'pm_pulse',
    laneIndex: '4'
  }, ['tl-row', 'tl-bundle-row']);
  bundleRowEl.querySelector = (sel) => {
    if (sel.includes('branch-bundle-item')) return bundleInnerEl;
    if (sel.includes('bundle-badge')) return bundleBadgeEl;
    if (sel.includes('bundle-card')) return bundleCardEl;
    return null;
  };

  ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRowEl, runRowEl, bundleRowEl] : []);
  for (const fn of winListeners.get('resize') || []) fn();

  const collectNodes = (root, pred, out = []) => {
    for (const ch of root?.children || []) {
      if (pred(ch)) out.push(ch);
      collectNodes(ch, pred, out);
    }
    return out;
  };

  const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
  const railLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-rail-layer');
  const anchorLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-anchor-layer');
  const haloGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-halo-group');
  const strokeGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-stroke-group');

  const runCurveNodes = collectNodes(strokeGroup, (n) => n.attrs?.['data-branch-id'] === 'br_run_0');
  const runRailNodes = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === 'br_run_0');
  const runAnchorNodes = collectNodes(anchorLayer, (n) => n.attrs?.['data-branch-id'] === 'br_run_0');
  const runCurveEls = runCurveNodes.flatMap((g) => g.children);
  const runRailEls = runRailNodes.flatMap((g) => g.children);
  const runAnchorEls = runAnchorNodes.flatMap((g) => g.children);
  const runAllEls = [...runCurveEls, ...runRailEls];

  assert.equal(runAllEls.filter((n) => n.classList?.contains('svg-branch-running-base')).length, 0, 'original rail must stay untouched');
  assert.equal(runAllEls.filter((n) => n.classList?.contains('svg-comet-aura') || n.classList?.contains('svg-comet-rim')).length, 0, 'legacy comet layers must not be emitted');

  // Quiet upper entry check & stop-at-avatar rule (0 tail/elbow/pulse/tip/arrow)
  const entryCurveIdx = runCurveEls.findIndex((n) => n.tag === 'path' && n.classList?.contains('svg-branch-stroke'));
  assert.ok(entryCurveIdx >= 0, 'upper dispatch S-curve must render');
  assert.equal(runCurveEls[entryCurveIdx].attrs['stroke-dasharray'], undefined);
  assert.equal(runRailEls.length, 1, 'running branch must only emit upper vertical entry line above avatar');
  assert.equal(runRailEls[0].tag, 'line');
  assert.ok(Number(runRailEls[0].attrs?.y2) <= 96.25, 'upper vertical entry line must stop cleanly above avatar');
  assert.equal(runRailEls[0].attrs['stroke-dasharray'], undefined);

  assert.equal(runAllEls.filter((n) => n.classList?.contains('svg-running-tail')).length, 0);
  assert.equal(runAllEls.filter((n) => n.classList?.contains('svg-running-elbow')).length, 0);
  assert.equal(runAllEls.filter((n) => n.classList?.contains('svg-running-pulse-glow') || n.classList?.contains('svg-running-pulse-beam')).length, 0);
  assert.equal(runAnchorEls.filter((n) => n.classList?.contains('svg-running-tip-dot') || n.classList?.contains('svg-running-tip-pulse')).length, 0);
  assert.equal(collectNodes({ children: svgChildren }, (n) => n.tag === 'polygon' || n.tag === 'polyline').length, 0);

  // Zero Gaussian blur or comet filters in defs
  const defsNode = svgChildren.find((ch) => ch.tag === 'defs');
  assert.ok(defsNode, 'defs node must be emitted');
  assert.equal(collectNodes(defsNode, (n) => n.tag === 'filter' || n.tag === 'feGaussianBlur').length, 0, 'zero feGaussianBlur filters must be emitted');
  assert.equal(collectNodes(defsNode, (n) => /^agy-comet-/.test(n.attrs?.id || '')).length, 0, 'zero comet defs must be emitted');

  // Solid purple fork dot in anchorLayer
  const forkDots = collectNodes(anchorLayer, (n) => n.classList?.contains('svg-fork-dot'));
  assert.equal(forkDots.length, 1);
  assert.equal(forkDots[0].attrs.r, '3.5');
  assert.equal(forkDots[0].attrs.fill, 'var(--spine-grad-mid, #6366f1)');

  // Running branch must not emit overpass halos
  const runHalos = collectNodes(haloGroup, (n) => n.attrs?.class === 'svg-curve-halo');
  assert.equal(runHalos.length, 0, 'running branch must not trigger overpass halos');

  // Bundle fold rail must retain dashed stroke and have no pulse/elbow layers
  const bundleCurveNodes = collectNodes(curveLayer, (n) => n.attrs?.['data-branch-id'] === 'bundle-pm_pulse');
  const bundleRailNodes = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === 'bundle-pm_pulse');
  const bundleEls = [...bundleCurveNodes.flatMap((g) => g.children), ...bundleRailNodes.flatMap((g) => g.children)];
  assert.ok(bundleEls.some((n) => Boolean(n.attrs['stroke-dasharray'])), 'bundle fold track must retain static dashed stroke');
  assert.equal(bundleEls.filter((n) => n.classList?.contains('svg-running-pulse-glow') || n.classList?.contains('svg-running-pulse-beam') || n.classList?.contains('svg-running-elbow')).length, 0, 'bundle fold track must not emit pulse or elbow layers');
});

test('V5.4.9 multi-lane running branches stop at avatar (drawer/wide/narrow), chained entry, reduced-motion, and tight nextRow clamping', async () => {
  class V545MockSvgNode {
    constructor(tag) {
      this.tag = tag;
      this.attrs = {};
      this.children = [];
      this.styles = new Map();
      const cls = new Set();
      this.classList = {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        contains: (c) => cls.has(c)
      };
      this._cls = cls;
      this.style = {
        setProperty: (k, v) => this.styles.set(k, String(v)),
        getPropertyValue: (k) => this.styles.get(k) || ''
      };
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') {
        this._cls.clear();
        for (const token of String(v).split(/\s+/).filter(Boolean)) this._cls.add(token);
      }
    }
    getAttribute(k) {
      return this.attrs[k] ?? null;
    }
    appendChild(ch) { this.children.push(ch); return ch; }
    getTotalLength() { return 48; }
  }

  const collectNodes = (root, pred, out = []) => {
    for (const ch of root?.children || []) {
      if (pred(ch)) out.push(ch);
      collectNodes(ch, pred, out);
    }
    return out;
  };

  const makeBoxEl = (box, dataset = {}, cls = []) => ({
    dataset,
    classList: { contains: (c) => cls.includes(c) },
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
    querySelector: () => null,
    querySelectorAll: () => []
  });

  const assertNoRunningTailArtifacts = (svgChildren, label) => {
    const root = { children: svgChildren };
    assert.equal(collectNodes(root, (n) => n.classList?.contains('svg-running-tail')).length, 0, `${label}: must emit 0 running tails`);
    assert.equal(collectNodes(root, (n) => n.classList?.contains('svg-running-elbow')).length, 0, `${label}: must emit 0 running elbows`);
    assert.equal(collectNodes(root, (n) => n.classList?.contains('svg-running-pulse-glow') || n.classList?.contains('svg-running-pulse-beam')).length, 0, `${label}: must emit 0 pulse layers`);
    assert.equal(collectNodes(root, (n) => n.classList?.contains('svg-running-tip-dot') || n.classList?.contains('svg-running-tip-pulse')).length, 0, `${label}: must emit 0 tip dots/pulses`);
    assert.equal(collectNodes(root, (n) => n.tag === 'polygon' || n.tag === 'polyline').length, 0, `${label}: must emit 0 arrows`);
  };

  const setupSvgBox = ({ isDrawer, innerWidth, reducedMotion = false }) => {
    const box = createAppTestSandbox({ isDrawer, innerWidth });
    const svgChildren = [];
    const graphSvg = box.ids.get('graphSvg');
    Object.defineProperty(graphSvg, 'innerHTML', {
      get: () => '',
      set: () => { svgChildren.length = 0; }
    });
    graphSvg.appendChild = (ch) => { svgChildren.push(ch); return ch; };
    box.mockDoc.createElementNS = (_ns, tag) => new V545MockSvgNode(tag);
    box.mockWin.matchMedia = (q) => ({
      matches: /prefers-reduced-motion/i.test(String(q || '')) ? reducedMotion : true,
      addEventListener: () => {}
    });
    if (!isDrawer) box.mockDoc.body.classList.remove('is-drawer-mode');
    return { ...box, svgChildren };
  };

  // A. Drawer 4 concurrent running lanes (x = 30, 46, 62, 76; spineX = 14)
  {
    const { ids, winListeners, svgChildren } = setupSvgBox({ isDrawer: true, innerWidth: 320 });
    ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 600, right: 320, bottom: 600 });
    const forkAnchor = makeBoxEl({ left: 10, top: 18, width: 8, height: 8 });
    const forkRow = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
      rowType: 'fork', parentId: 'pm_ml', rowId: 'pm_ml', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
    }, ['tl-row', 'tl-fork-row']);
    forkRow.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchor : null);

    const drawerLanes = [30, 46, 62, 76];
    const branchRows = drawerLanes.map((cx, lane) => {
      const top = 60 + lane * 86;
      const av = makeBoxEl({ left: cx - 10, top: top + 6, width: 20, height: 20 });
      const card = makeBoxEl({ left: 104, top, width: 196, height: 52 });
      const row = makeBoxEl({ left: 0, top, width: 320, height: 52 }, {
        rowType: 'branch', parentId: 'pm_ml', branchId: `br_d_${lane}`, laneIndex: String(lane), status: 'running', color: '#1A73E8', lastCompleted: '0'
      }, ['tl-row', 'tl-branch-row', 'branch-item']);
      row.querySelector = (sel) => (sel.includes('branch-node-avatar') ? av : (sel.includes('branch-card') ? card : null));
      return row;
    });

    ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, ...branchRows] : []);
    for (const fn of winListeners.get('resize') || []) fn();

    assertNoRunningTailArtifacts(svgChildren, 'drawer-4-lanes');
    const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
    const haloGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-halo-group');
    const strokeGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const railLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-rail-layer');
    const spineLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-spine-layer');
    assert.equal(collectNodes(haloGroup, (n) => n.attrs?.class === 'svg-curve-halo').length, 0, 'drawer running fan-out only must emit 0 halos');

    for (let lane = 0; lane < drawerLanes.length; lane++) {
      const avTop = 60 + lane * 86 + 6;
      const curves = collectNodes(strokeGroup, (n) => n.attrs?.['data-branch-id'] === `br_d_${lane}`).flatMap((g) => g.children);
      const rails = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === `br_d_${lane}`).flatMap((g) => g.children);
      assert.equal(curves.length, 1, `drawer lane ${lane} must emit 1 fan-out S-curve`);
      assert.equal(rails.length, 1, `drawer lane ${lane} must emit 1 entry line stopping above avatar`);
      assert.ok(Number(rails[0].attrs?.y2) <= avTop, `drawer lane ${lane} entry line must stop <= avTop (${avTop})`);
    }
    assert.equal(
      collectNodes(spineLayer, (n) => n.tag === 'line').length,
      0,
      'V5.5.1 running-only wave without real merge dots must emit 0 floating spine tail lines'
    );
  }

  // B. Wide standalone 3 concurrent running lanes (x = 318, 342, 366; spineX = 240) + rendered HTML check
  {
    const { ids, winListeners, svgChildren } = setupSvgBox({ isDrawer: false, innerWidth: 1280 });
    ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: 1120, height: 700, right: 1120, bottom: 700 });
    const forkAvatar = makeBoxEl({ left: 220, top: 10, width: 40, height: 40 });
    const forkRow = makeBoxEl({ left: 0, top: 10, width: 1120, height: 44 }, {
      rowType: 'fork', parentId: 'pm_wide', rowId: 'pm_wide', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
    }, ['tl-row', 'tl-fork-row']);
    forkRow.querySelector = (sel) => (sel.includes('wing-axis-dispatch') ? forkAvatar : null);

    const wideLanes = [318, 342, 366];
    const branchRows = wideLanes.map((cx, lane) => {
      const top = 110 + lane * 120;
      const av = makeBoxEl({ left: cx - 18, top: top + 6, width: 36, height: 36 });
      const card = makeBoxEl({ left: 410, top: top + 34, width: 640, height: 64 });
      const row = makeBoxEl({ left: 0, top, width: 1120, height: 104 }, {
        rowType: 'branch', parentId: 'pm_wide', branchId: `br_w_${lane}`, laneIndex: String(lane), status: 'running', color: '#1A73E8', lastCompleted: '0'
      }, ['tl-row', 'tl-branch-row', 'branch-item']);
      row.querySelector = (sel) => (sel.includes('branch-ack-avatar') ? av : (sel.includes('branch-card') ? card : null));
      return row;
    });

    ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, ...branchRows] : []);
    for (const fn of winListeners.get('resize') || []) fn();

    assertNoRunningTailArtifacts(svgChildren, 'wide-3-lanes');
    const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
    const strokeGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const railLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-rail-layer');
    for (let lane = 0; lane < wideLanes.length; lane++) {
      const avTop = 110 + lane * 120 + 6;
      const curves = collectNodes(strokeGroup, (n) => n.attrs?.['data-branch-id'] === `br_w_${lane}`).flatMap((g) => g.children);
      const rails = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === `br_w_${lane}`).flatMap((g) => g.children);
      assert.equal(curves.length, 1, `wide lane ${lane} must emit 1 fan-out S-curve`);
      assert.equal(rails.length, 1, `wide lane ${lane} must emit 1 entry line stopping above avatar`);
      assert.ok(Number(rails[0].attrs?.y2) <= avTop, `wide lane ${lane} entry line must stop <= avTop (${avTop})`);
    }

    const wideTimeline = {
      id: 'conv_v545_wide_html',
      title: 'V5.4.9 Wide HTML',
      summary: { rounds: 1, branches: 1, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
      lineage: [],
      nodes: [
        {
          id: 'p_wide',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          timestampMs: 1000,
          hasRealText: false,
          conclusion: '派发运行任务',
          branches: [
            {
              id: 'br_wide_html',
              lane: 'subagent',
              providerLabel: 'Claude · Sonnet',
              modeTag: 'invoke_subagent',
              status: 'running',
              statusLabel: '执行中',
              durationSec: null,
              startTimestamp: '10:00:00',
              completedTimestamp: '',
              briefSummary: '正在执行 wide 校验'
            }
          ]
        }
      ]
    };
    const wideHtmlBox = createAppTestSandbox({ isDrawer: false, innerWidth: 1280, initialTimelines: [wideTimeline] });
    await new Promise((r) => setTimeout(r, 30));
    const wideHtml = wideHtmlBox.ids.get('timelineCanvas').innerHTML;
    assert.match(wideHtml, /is-running-avatar/);
    assert.match(wideHtml, /--brand-color:/);
    assert.match(wideHtml, /--ag-ring-delay:/);
    assert.doesNotMatch(wideHtml, /branch-running-tip/, 'wide running branch HTML must not emit duplicate .branch-running-tip dot');
    assert.doesNotMatch(wideHtml, /branch-running-end-row/, 'wide running branch HTML must not emit .branch-running-end-row');
  }

  // C. Chained running branches on same lane (br_c0 running -> br_c1 running on lane 0)
  {
    const { ids, winListeners, svgChildren } = setupSvgBox({ isDrawer: true, innerWidth: 320 });
    ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420, right: 320, bottom: 420 });
    const forkAnchor = makeBoxEl({ left: 10, top: 18, width: 8, height: 8 });
    const forkRow = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
      rowType: 'fork', parentId: 'pm_chain', rowId: 'pm_chain', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
    }, ['tl-row', 'tl-fork-row']);
    forkRow.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchor : null);

    const av0 = makeBoxEl({ left: 20, top: 64, width: 20, height: 20 });
    const card0 = makeBoxEl({ left: 96, top: 60, width: 200, height: 46 });
    const br0 = makeBoxEl({ left: 0, top: 60, width: 320, height: 46 }, {
      rowType: 'branch', parentId: 'pm_chain', branchId: 'br_c0', laneIndex: '0', status: 'running', color: '#1A73E8', lastCompleted: '0'
    }, ['tl-row', 'tl-branch-row', 'branch-item']);
    br0.querySelector = (sel) => (sel.includes('branch-node-avatar') ? av0 : (sel.includes('branch-card') ? card0 : null));

    const av1 = makeBoxEl({ left: 20, top: 146, width: 20, height: 20 });
    const card1 = makeBoxEl({ left: 96, top: 142, width: 200, height: 46 });
    const br1 = makeBoxEl({ left: 0, top: 142, width: 320, height: 46 }, {
      rowType: 'branch', parentId: 'pm_chain', branchId: 'br_c1', laneIndex: '0', status: 'running', color: '#D93025', lastCompleted: '0'
    }, ['tl-row', 'tl-branch-row', 'branch-item']);
    br1.querySelector = (sel) => (sel.includes('branch-node-avatar') ? av1 : (sel.includes('branch-card') ? card1 : null));

    ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, br0, br1] : []);
    for (const fn of winListeners.get('resize') || []) fn();

    assertNoRunningTailArtifacts(svgChildren, 'chained-running');
    const railLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-rail-layer');
    const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
    const strokeGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-stroke-group');

    const c0Rails = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === 'br_c0').flatMap((g) => g.children);
    assert.equal(c0Rails.length, 1);
    assert.ok(Number(c0Rails[0].attrs?.y2) <= 64);

    const c1Rails = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === 'br_c1').flatMap((g) => g.children);
    const c1Curves = collectNodes(strokeGroup, (n) => n.attrs?.['data-branch-id'] === 'br_c1').flatMap((g) => g.children);
    assert.equal(c1Curves.length, 0, 'chained running br_c1 must NOT fan out from spine');
    assert.equal(c1Rails.length, 1, 'chained running br_c1 must preserve quiet vertical connector line');
    assert.equal(c1Rails[0].attrs?.y1, '86', 'chained vertical line must start at br_c0._tailEndY (86)');
    assert.equal(c1Rails[0].attrs?.y2, '144', 'chained vertical line must stop above br_c1 avatar (144)');
  }

  // D. prefers-reduced-motion: reduce preserves dispatch entry while emitting zero running tails/pulses/animations
  {
    const { ids, winListeners, svgChildren } = setupSvgBox({ isDrawer: true, innerWidth: 320, reducedMotion: true });
    ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 320, right: 320, bottom: 320 });
    const forkAnchor = makeBoxEl({ left: 10, top: 18, width: 8, height: 8 });
    const forkRow = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
      rowType: 'fork', parentId: 'pm_rm', rowId: 'pm_rm', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
    }, ['tl-row', 'tl-fork-row']);
    forkRow.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchor : null);

    const av = makeBoxEl({ left: 20, top: 64, width: 20, height: 20 });
    const card = makeBoxEl({ left: 96, top: 60, width: 200, height: 48 });
    const br = makeBoxEl({ left: 0, top: 60, width: 320, height: 48 }, {
      rowType: 'branch', parentId: 'pm_rm', branchId: 'br_rm', laneIndex: '0', status: 'running', color: '#1A73E8', lastCompleted: '0'
    }, ['tl-row', 'tl-branch-row', 'branch-item']);
    br.querySelector = (sel) => (sel.includes('branch-node-avatar') ? av : (sel.includes('branch-card') ? card : null));

    ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, br] : []);
    for (const fn of winListeners.get('resize') || []) fn();

    assertNoRunningTailArtifacts(svgChildren, 'reduced-motion');
    const defsNode = svgChildren.find((ch) => ch.tag === 'defs');
    assert.equal(collectNodes(defsNode, (n) => /^agy-comet-/.test(n.attrs?.id || '')).length, 0);
    assert.equal(collectNodes({ children: svgChildren }, (n) => n.attrs?.['data-flow-anim'] === '1').length, 0);
    assert.equal(collectNodes({ children: svgChildren }, (n) => n.classList?.contains('svg-branch-stroke')).length, 2, 'must preserve fan-out S-curve + entry line');
  }

  // E. Non-drawer narrow screen (< 760px, e.g. 480px) concurrent running lanes (x = 46, 60; spineX = 21)
  {
    const { ids, winListeners, svgChildren } = setupSvgBox({ isDrawer: false, innerWidth: 480 });
    ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: 480, height: 500, right: 480, bottom: 500 });
    const forkAvatar = makeBoxEl({ left: 4, top: 10, width: 34, height: 34 });
    const forkRow = makeBoxEl({ left: 0, top: 10, width: 480, height: 38 }, {
      rowType: 'fork', parentId: 'pm_nar', rowId: 'pm_nar', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
    }, ['tl-row', 'tl-fork-row']);
    forkRow.querySelector = (sel) => (sel.includes('wing-axis-dispatch') ? forkAvatar : null);

    const narLanes = [46, 60];
    const branchRows = narLanes.map((cx, lane) => {
      const top = 90 + lane * 100;
      const av = makeBoxEl({ left: cx - 14, top: top + 6, width: 28, height: 28 });
      const card = makeBoxEl({ left: 82, top: top + 28, width: 380, height: 54 });
      const row = makeBoxEl({ left: 0, top, width: 480, height: 86 }, {
        rowType: 'branch', parentId: 'pm_nar', branchId: `br_n_${lane}`, laneIndex: String(lane), status: 'running', color: '#1A73E8', lastCompleted: '0'
      }, ['tl-row', 'tl-branch-row', 'branch-item']);
      row.querySelector = (sel) => (sel.includes('branch-ack-avatar') ? av : (sel.includes('branch-card') ? card : null));
      return row;
    });

    ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, ...branchRows] : []);
    for (const fn of winListeners.get('resize') || []) fn();

    assertNoRunningTailArtifacts(svgChildren, 'narrow-2-lanes');
    const curveLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-curve-layer');
    const strokeGroup = curveLayer.children.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const railLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-rail-layer');
    for (let lane = 0; lane < narLanes.length; lane++) {
      const avTop = 90 + lane * 100 + 6;
      const curves = collectNodes(strokeGroup, (n) => n.attrs?.['data-branch-id'] === `br_n_${lane}`).flatMap((g) => g.children);
      const rails = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === `br_n_${lane}`).flatMap((g) => g.children);
      assert.equal(curves.length, 1);
      assert.equal(rails.length, 1);
      assert.ok(Number(rails[0].attrs?.y2) <= avTop);
    }
  }

  // F. Tight adjacent nextDomRow clamping: running branch stops at avatar and never crosses nextDomRow (drawer & wide)
  for (const [caseTag, isDrawer, innerWidth, nextTop] of [
    ['drawer-ultra-tight', true, 320, 109],
    ['drawer-zero-space', true, 320, 103],
    ['wide-tight', false, 1280, 122]
  ]) {
    const { ids, winListeners, svgChildren } = setupSvgBox({ isDrawer, innerWidth });
    const stageW = isDrawer ? 320 : 1120;
    ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: stageW, height: 420, right: stageW, bottom: 420 });
    const forkAxisEl = isDrawer
      ? makeBoxEl({ left: 10, top: 18, width: 8, height: 8 })
      : makeBoxEl({ left: 220, top: 10, width: 40, height: 40 });
    const forkRow = makeBoxEl({ left: 0, top: 10, width: stageW, height: isDrawer ? 24 : 44 }, {
      rowType: 'fork', parentId: `pm_${caseTag}`, rowId: `pm_${caseTag}`, kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
    }, ['tl-row', 'tl-fork-row']);
    forkRow.querySelector = (sel) => (sel.includes(isDrawer ? 'drawer-fork-anchor' : 'wing-axis-dispatch') ? forkAxisEl : null);

    const avTop = isDrawer ? 78 : 63;
    const av = isDrawer
      ? makeBoxEl({ left: 20, top: avTop, width: 20, height: 20 })
      : makeBoxEl({ left: 300, top: avTop, width: 36, height: 36 });
    const card = isDrawer
      ? makeBoxEl({ left: 96, top: 74, width: 200, height: 26 })
      : makeBoxEl({ left: 410, top: 82, width: 640, height: 32 });
    const br = makeBoxEl({ left: 0, top: isDrawer ? 74 : 63, width: stageW, height: isDrawer ? 26 : 52 }, {
      rowType: 'branch', parentId: `pm_${caseTag}`, branchId: `br_${caseTag}`, laneIndex: '0', status: 'running', color: '#1A73E8', lastCompleted: '0'
    }, ['tl-row', 'tl-branch-row', 'branch-item']);
    br.querySelector = (sel) => (sel.includes(isDrawer ? 'branch-node-avatar' : 'branch-ack-avatar') ? av : (sel.includes('branch-card') ? card : null));

    const nextAvatar = isDrawer
      ? makeBoxEl({ left: 5, top: nextTop + 4, width: 22, height: 22 })
      : makeBoxEl({ left: 220, top: nextTop + 4, width: 40, height: 40 });
    const nextRow = makeBoxEl({ left: 0, top: nextTop, width: stageW, height: 32 }, {
      rowType: 'main', parentId: `pm_next_${caseTag}`, rowId: `pm_next_${caseTag}`, kind: 'planner', color: '#4285F4'
    }, ['tl-row', 'tl-main-row']);
    nextRow.querySelector = (sel) => (sel.includes('rail-avatar') ? nextAvatar : null);

    ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, br, nextRow] : []);
    for (const fn of winListeners.get('resize') || []) fn();

    assertNoRunningTailArtifacts(svgChildren, caseTag);
    const railLayer = svgChildren.find((ch) => ch.attrs?.class === 'svg-rail-layer');
    const brRails = collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === `br_${caseTag}`).flatMap((g) => g.children);
    for (const rl of brRails) {
      assert.ok(Number(rl.attrs?.y2) <= avTop, `${caseTag}: entry line y2 (${rl.attrs?.y2}) must stop <= avTop (${avTop}) and never cross nextDomRow (${nextTop})`);
    }
  }
});

test('V5.4.4 auto-scrolls to bottom on open/switch, smoothly follows running updates, respects manual scroll up, and flushes on drawer reveal', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const mockJs = fs.readFileSync(path.join(ROOT_DIR, 'mock-data.js'), 'utf8');
  const bridgeJs = fs.readFileSync(path.join(ROOT_DIR, 'mcp', 'ui-bridge.js'), 'utf8');

  assert.doesNotThrow(() =>
    validateDomIds(indexHtml, [
      { relPath: 'mock-data.js', code: mockJs },
      { relPath: 'mcp/ui-bridge.js', code: bridgeJs },
      { relPath: 'app.js', code: appJs }
    ])
  );
  assert.match(indexHtml, /id="jumpLatestBtn"/);
  assert.match(indexHtml, /id="jumpLatestDot"/);
  assert.match(indexHtml, /id="jumpLatestLabel"/);
  assert.match(stylesCss, /\.jump-latest-btn\b/);
  assert.match(stylesCss, /\.jump-latest-btn\.has-updates\b/);
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.jump-latest-btn\b/);
  assert.match(stylesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.jump-latest-btn[\s\S]*\.jump-latest-dot/);

  const makeNodes = (count, { aiTag = '' } = {}) =>
    Array.from({ length: count }, (_, idx) => ({
      id: `pm_n_${idx + 1}`,
      kind: idx % 2 === 0 ? 'user' : 'planner',
      timestamp: `2026-12-17T03:0${idx}:00Z`,
      model: 'Gemini 4 Neon',
      content: `第 ${idx + 1} 轮提问内容：这是一段足够长的测试内容用于检验全文展开状态与高度增长表现。`,
      conclusion: `第 ${idx + 1} 轮主控结论：完成阶段步骤并核验通过。`,
      ...(aiTag ? { aiBrief: `${aiTag} 凝练 ${idx + 1}` } : {}),
      branches: []
    }));

  async function runScrollHarness({ reducedMotion = false, initialConvId = 'conv_done_111111', timelines }) {
    let fakeNow = 1700000000000;
    class FakeDate extends Date {
      static now() { return fakeNow; }
    }
    let asyncRaf = false;
    let nextRafId = 1;
    let cancelRafCount = 0;
    const rafQueue = new Map();

    const ids = new Map();
    const makeNode = (id = '', initialClasses = []) => {
      const cls = new Set(initialClasses);
      const listeners = new Map();
      const styleProps = new Map();
      return {
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        title: '',
        checked: false,
        dataset: {},
        style: {
          setProperty: (k, v) => styleProps.set(k, String(v)),
          removeProperty: (k) => styleProps.delete(k),
          getPropertyValue: (k) => styleProps.get(k) || ''
        },
        classList: {
          add: (...c) => c.forEach((x) => cls.add(x)),
          remove: (...c) => c.forEach((x) => cls.delete(x)),
          toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
          contains: (c) => cls.has(c)
        },
        setAttribute() {},
        getAttribute: () => null,
        addEventListener: (t, fn) => {
          if (!listeners.has(t)) listeners.set(t, []);
          listeners.get(t).push(fn);
        },
        _listeners: listeners,
        querySelectorAll: () => [],
        querySelector: () => null,
        contains: () => false,
        isConnected: true
      };
    };

    for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
      const clsM = m[0].match(/\bclass="([^"]*)"/);
      const initCls = clsM ? clsM[1].split(/\s+/).filter(Boolean) : [];
      ids.set(m[1], makeNode(m[1], initCls));
    }

    const timelineScroll = ids.get('timelineScroll');
    const timelineCanvas = ids.get('timelineCanvas');
    timelineScroll.scrollTop = 0;
    timelineScroll.clientHeight = 300;
    timelineScroll.clientWidth = 320;
    let computedScrollHeight = 0;
    Object.defineProperty(timelineScroll, 'scrollHeight', {
      get: () => computedScrollHeight,
      set: (v) => {
        computedScrollHeight = Number(v) || 0;
      }
    });

    const scrollToCalls = [];
    timelineScroll.scrollTo = (opts) => {
      const top = Number(opts?.top ?? 0);
      scrollToCalls.push({ top, behavior: opts?.behavior || 'auto' });
      // Stop halfway during smooth scroll to simulate mid-flight animation until scrollend/settle
      if (opts?.behavior === 'smooth') {
        timelineScroll.scrollTop = Math.round((timelineScroll.scrollTop + top) / 2);
      } else {
        timelineScroll.scrollTop = top;
      }
    };

    let canvasHtml = '';
    let parsedCards = [];
    let choreoNodes = [];
    Object.defineProperty(timelineCanvas, 'innerHTML', {
      get: () => canvasHtml,
      set: (html) => {
        canvasHtml = String(html || '');
        const rows = canvasHtml.match(/class="tl-row\b[^"]*"/g) || [];
        const openCards = canvasHtml.match(/class="wing-card\b[^"]*\bis-open\b/g) || [];
        computedScrollHeight = rows.length > 0 ? rows.length * 200 + openCards.length * 600 : 80;
        parsedCards = [];
        for (const m of canvasHtml.matchAll(/data-action="(toggle-row|toggle-noise|toggle-bundle)"\s+data-(?:row|noise|bundle)-id="([^"]+)"/g)) {
          const cardNode = makeNode();
          cardNode.dataset = { action: m[1], rowId: m[2], noiseId: m[2], bundleId: m[2] };
          cardNode.closest = () => null;
          parsedCards.push(cardNode);
        }
        choreoNodes = [];
        for (const m of canvasHtml.matchAll(/<div\s+class="tl-row\b[^"]*"[^>]*\bdata-choreo-batch="([^"]+)"[^>]*>/g)) {
          const tag = m[0];
          const getAttr = (name) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] || '';
          const choreoNode = makeNode();
          choreoNode.dataset = {
            choreoBatch: getAttr('data-choreo-batch'),
            choreoType: getAttr('data-choreo-type'),
            choreoId: getAttr('data-choreo-id')
          };
          const styleAttr = getAttr('style');
          const flowM = styleAttr.match(/--flow-elapsed:\s*([^;]+)/);
          if (flowM) choreoNode.style.setProperty('--flow-elapsed', flowM[1].trim());
          choreoNodes.push(choreoNode);
        }
      }
    });
    timelineCanvas.querySelectorAll = (sel) => {
      if (sel === '[data-action]') return parsedCards;
      const batchM = String(sel || '').match(/^\[data-choreo-batch="([^"]+)"\]$/);
      if (batchM) return choreoNodes.filter((n) => n.dataset.choreoBatch === batchM[1]);
      return [];
    };

    const winListeners = new Map();
    const docListeners = new Map();
    const timers = [];
    const roCallbacks = [];

    const mockDoc = {
      documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
      body: makeNode('body'),
      visibilityState: 'visible',
      activeElement: null,
      currentScript: { src: 'http://127.0.0.1:4199/app.js' },
      baseURI: `http://127.0.0.1:4199/?drawer=1&conversationId=${encodeURIComponent(initialConvId)}`,
      getElementById: (id) => ids.get(id) || makeNode(id),
      querySelector: (sel) => (sel === 'meta[name="agy-sidecar-token"]' ? { content: 'tok-v544' } : null),
      querySelectorAll: () => [],
      addEventListener: (t, fn) => {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      },
      removeEventListener: () => {}
    };

    const search = `?drawer=1&conversationId=${encodeURIComponent(initialConvId)}`;
    const mockWin = {
      innerWidth: 320,
      location: {
        origin: 'http://127.0.0.1:4199',
        protocol: 'http:',
        search,
        href: `http://127.0.0.1:4199/${search}`
      },
      parent: { postMessage: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      matchMedia: (q) => ({
        matches: /prefers-reduced-motion/i.test(String(q || '')) ? reducedMotion : true,
        addEventListener: () => {}
      }),
      addEventListener: (t, fn) => {
        if (!winListeners.has(t)) winListeners.set(t, []);
        winListeners.get(t).push(fn);
      },
      requestAnimationFrame: (cb) => {
        if (!asyncRaf) {
          cb();
          return nextRafId++;
        }
        const id = nextRafId++;
        rafQueue.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (id) => {
        if (rafQueue.delete(id)) {
          cancelRafCount++;
        }
      },
      setInterval: (fn, ms) => {
        const id = timers.length + 1;
        timers.push({ id, fn, ms });
        return id;
      },
      clearInterval: () => {},
      setTimeout,
      clearTimeout,
      ResizeObserver: class {
        constructor(cb) {
          roCallbacks.push(cb);
        }
        observe() {}
      },
      document: mockDoc,
      AGY_TIMELINE_MOCK: { conversations: [] },
      fetch: async (rawUrl) => {
        const u = new URL(rawUrl, 'http://127.0.0.1:4199');
        if (u.pathname === '/api/health') {
          return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
        }
        if (u.pathname === '/api/conversations') {
          return {
            ok: true,
            status: 200,
            headers: { get: () => '' },
            json: async () => ({
              conversations: Object.entries(timelines).map(([id, entry]) => ({
                id,
                title: entry.timeline.title,
                lanes: []
              })),
              activeHint: { id: initialConvId, updatedAt: Date.now() }
            })
          };
        }
        if (u.pathname === '/api/timeline') {
          const id = u.searchParams.get('id');
          const entry = timelines[id];
          if (!entry) {
            return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({ error: 'Not found' }) };
          }
          return {
            ok: true,
            status: 200,
            headers: { get: () => entry.etag },
            json: async () => ({ timeline: entry.timeline })
          };
        }
        return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
      }
    };
    mockWin.window = mockWin;
    mockWin.globalThis = mockWin;

    const sandbox = {
      ...mockWin,
      document: mockDoc,
      URL,
      URLSearchParams,
      Date: FakeDate,
      Math,
      JSON,
      Object,
      Array,
      String,
      Number,
      Boolean,
      RegExp,
      Error,
      Set,
      Map,
      Promise
    };
    vm.runInNewContext(appJs, sandbox, { filename: path.join(ROOT_DIR, 'app.js') });
    await new Promise((r) => setTimeout(r, 20));

    const emit = (el, type, evt = {}) => {
      for (const fn of el._listeners.get(type) || []) {
        fn(evt);
      }
    };
    const emitWin = (type, evt = {}) => {
      for (const fn of winListeners.get(type) || []) {
        fn(evt);
      }
    };

    return {
      ids,
      timelineScroll,
      scrollToCalls,
      timers,
      roCallbacks,
      mockWin,
      getParsedCards: () => parsedCards,
      getChoreoNodes: () => choreoNodes,
      advanceNow: (ms) => { fakeNow += ms; },
      setAsyncRaf: (v) => {
        asyncRaf = Boolean(v);
        if (!asyncRaf) rafQueue.clear();
      },
      stepRaf: () => {
        const entries = [...rafQueue.entries()];
        rafQueue.clear();
        for (const [, cb] of entries) {
          cb();
        }
      },
      getPendingRafCount: () => rafQueue.size,
      getCancelRafCount: () => cancelRafCount,
      emit,
      emitWin
    };
  }

  // A + B + C + D: Completed instant bottom -> switch -> live smooth follow -> manual scroll up -> updates badge -> AI backfill ignores badge
  const timelinesA = {
    conv_done_111111: {
      etag: 'W/"done-1"',
      timeline: { id: 'conv_done_111111', title: '已完成对话 A', summary: { rounds: 2 }, nodes: makeNodes(4), lineage: [] }
    },
    conv_done_222222: {
      etag: 'W/"done-2"',
      timeline: { id: 'conv_done_222222', title: '已完成对话 B', summary: { rounds: 3 }, nodes: makeNodes(5), lineage: [] }
    },
    conv_live_333333: {
      etag: 'W/"live-1"',
      timeline: { id: 'conv_live_333333', title: '进行中对话 C', summary: { rounds: 2 }, nodes: makeNodes(4), lineage: [] }
    }
  };
  const hA = await runScrollHarness({ initialConvId: 'conv_done_111111', timelines: timelinesA });
  const jumpBtnA = hA.ids.get('jumpLatestBtn');
  const jumpDotA = hA.ids.get('jumpLatestDot');
  const jumpLabelA = hA.ids.get('jumpLatestLabel');

  // A: Initial completed conversation lands instantly at bottom (4*200 - 300 = 500)
  assert.equal(hA.timelineScroll.scrollTop, 500);
  assert.equal(hA.scrollToCalls.length, 0);
  assert.equal(jumpBtnA.classList.contains('hidden'), true);

  // Switch via host-sync to another completed conversation (5*200 - 300 = 700)
  hA.emitWin('message', {
    source: hA.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: true, conversationId: 'conv_done_222222' } }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hA.timelineScroll.scrollTop, 700);
  assert.equal(jumpBtnA.classList.contains('hidden'), true);

  // B: Switch to running conversation (4*200 - 300 = 500), then push 5th node via poll -> rAF smooth lift with negative --flow-elapsed
  hA.emitWin('message', {
    source: hA.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: true, conversationId: 'conv_live_333333' } }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hA.timelineScroll.scrollTop, 500);

  hA.setAsyncRaf(true);
  timelinesA.conv_live_333333 = {
    etag: 'W/"live-2"',
    timeline: { id: 'conv_live_333333', title: '进行中对话 C', summary: { rounds: 3 }, nodes: makeNodes(5), lineage: [] }
  };
  await hA.timers[0].fn();
  assert.equal(hA.scrollToCalls.length, 0, 'V5.4.7 poll lift must use rAF rather than native scrollTo');
  assert.equal(hA.timelineScroll.scrollTop, 500, 'frame 0 must lock scrollTop at prevTop before rAF steps');
  assert.ok(hA.getPendingRafCount() > 0, 'rAF scroll lift must queue frame');
  assert.ok(
    hA.getChoreoNodes().some((n) => n.style.getPropertyValue('--flow-elapsed') === '-1070ms'),
    'frame 0 must stamp negative --flow-elapsed matching scrollDur(950) + settlePause(120) = 1070ms'
  );

  hA.advanceNow(95);
  hA.stepRaf();
  assert.ok(
    hA.timelineScroll.scrollTop > 500 && hA.timelineScroll.scrollTop < 515,
    `easeInOutSine start at 10% (95ms) must lift gently < 15px (got ${hA.timelineScroll.scrollTop})`
  );

  hA.advanceNow(380);
  hA.stepRaf();
  assert.equal(hA.timelineScroll.scrollTop, 600, 'easeInOutSine at exact 50% (475ms) must reach midpoint 600');

  hA.advanceNow(475);
  hA.stepRaf();
  assert.equal(hA.timelineScroll.scrollTop, 700);
  assert.equal(jumpBtnA.classList.contains('hidden'), true);
  hA.setAsyncRaf(false);

  // C: User scrolls up manually -> never yanked back -> new progress lights up "有新进展" -> click returns smoothly via native scrollTo
  hA.emit(hA.timelineScroll, 'wheel', { deltaY: -100 });
  hA.timelineScroll.scrollTop = 100;
  hA.emit(hA.timelineScroll, 'scroll');
  assert.equal(jumpBtnA.classList.contains('hidden'), false);
  assert.equal(jumpBtnA.classList.contains('has-updates'), false);
  assert.equal(jumpLabelA.textContent, '回最新');

  timelinesA.conv_live_333333 = {
    etag: 'W/"live-3"',
    timeline: { id: 'conv_live_333333', title: '进行中对话 C', summary: { rounds: 3 }, nodes: makeNodes(6), lineage: [] }
  };
  await hA.timers[0].fn();
  assert.equal(hA.timelineScroll.scrollTop, 100, 'must not yank user away from history');
  assert.equal(hA.scrollToCalls.length, 0);
  assert.equal(jumpBtnA.classList.contains('hidden'), false);
  assert.equal(jumpBtnA.classList.contains('has-updates'), true);
  assert.equal(jumpDotA.classList.contains('hidden'), false);
  assert.equal(jumpLabelA.textContent, '有新进展');

  hA.emit(jumpBtnA, 'click');
  assert.equal(hA.scrollToCalls.length, 1);
  assert.deepEqual(hA.scrollToCalls[0], { top: 900, behavior: 'smooth' });
  hA.emit(hA.timelineScroll, 'scrollend');
  assert.equal(hA.timelineScroll.scrollTop, 900);
  assert.equal(jumpBtnA.classList.contains('hidden'), true);
  assert.equal(jumpBtnA.classList.contains('has-updates'), false);

  // D: AI condense backfill without new node/branch/length change must NOT trigger has-updates
  hA.emit(hA.timelineScroll, 'wheel', { deltaY: -100 });
  hA.timelineScroll.scrollTop = 120;
  hA.emit(hA.timelineScroll, 'scroll');
  assert.equal(jumpLabelA.textContent, '回最新');

  timelinesA.conv_live_333333 = {
    etag: 'W/"live-4"',
    timeline: { id: 'conv_live_333333', title: '进行中对话 C', summary: { rounds: 3 }, nodes: makeNodes(6, { aiTag: 'AI' }), lineage: [] }
  };
  await hA.timers[0].fn();
  assert.equal(hA.timelineScroll.scrollTop, 120);
  assert.equal(jumpBtnA.classList.contains('has-updates'), false);
  assert.equal(jumpLabelA.textContent, '回最新');

  // E: prefers-reduced-motion degrades smooth poll scroll to instant assignment
  const timelinesE = {
    conv_rm_111111: {
      etag: 'W/"rm-1"',
      timeline: { id: 'conv_rm_111111', title: '减动效对话', summary: { rounds: 2 }, nodes: makeNodes(4), lineage: [] }
    }
  };
  const hE = await runScrollHarness({ reducedMotion: true, initialConvId: 'conv_rm_111111', timelines: timelinesE });
  assert.equal(hE.timelineScroll.scrollTop, 500);
  timelinesE.conv_rm_111111 = {
    etag: 'W/"rm-2"',
    timeline: { id: 'conv_rm_111111', title: '减动效对话', summary: { rounds: 3 }, nodes: makeNodes(5), lineage: [] }
  };
  await hE.timers[0].fn();
  assert.equal(hE.scrollToCalls.length, 0);
  assert.equal(hE.timelineScroll.scrollTop, 700);

  // F: Drawer hidden/collapsed during switch -> flushes pending instant scroll when reopened
  const timelinesF = {
    conv_hid_111111: {
      etag: 'W/"hid-1"',
      timeline: { id: 'conv_hid_111111', title: '隐藏测试 1', summary: { rounds: 2 }, nodes: makeNodes(4), lineage: [] }
    },
    conv_hid_222222: {
      etag: 'W/"hid-2"',
      timeline: { id: 'conv_hid_222222', title: '隐藏测试 2', summary: { rounds: 3 }, nodes: makeNodes(5), lineage: [] }
    }
  };
  const hF = await runScrollHarness({ initialConvId: 'conv_hid_111111', timelines: timelinesF });
  hF.timelineScroll.clientHeight = 0;
  hF.emitWin('message', {
    source: hF.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: false, conversationId: 'conv_hid_222222' } }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hF.timelineScroll.scrollTop, 500, 'pending while collapsed (stays at previous 500 instead of 700)');

  hF.timelineScroll.clientHeight = 300;
  hF.emitWin('message', {
    source: hF.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: true, conversationId: 'conv_hid_222222' } }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hF.timelineScroll.scrollTop, 700, 'flushes to bottom when drawer becomes visible');

  // G: Expanding a card on a short pinned conversation keeps scrollTop at top and surfaces "回最新"
  const timelinesG = {
    conv_short_444444: {
      etag: 'W/"short-1"',
      timeline: { id: 'conv_short_444444', title: '短对话展开', summary: { rounds: 1 }, nodes: makeNodes(1), lineage: [] }
    }
  };
  const hG = await runScrollHarness({ initialConvId: 'conv_short_444444', timelines: timelinesG });
  const jumpBtnG = hG.ids.get('jumpLatestBtn');
  assert.equal(hG.timelineScroll.scrollTop, 0);
  assert.equal(jumpBtnG.classList.contains('hidden'), true);

  const cardsG = hG.getParsedCards();
  assert.equal(cardsG.length, 1);
  hG.emit(cardsG[0], 'click', { target: { closest: () => null } });
  assert.equal(hG.timelineScroll.scrollTop, 0, 'expanding card must not jump to bottom');
  assert.equal(jumpBtnG.classList.contains('hidden'), false);
  assert.equal(hG.ids.get('jumpLatestLabel').textContent, '回最新');

  // H: Astra review regressions (native smooth halt on card click, pointerdown clears 120ms guard, hidden restoreScrollTop, same-length content edit signature)
  const timelinesH = {
    conv_rev_111111: {
      etag: 'W/"rev-1"',
      timeline: { id: 'conv_rev_111111', title: '复审回归', summary: { rounds: 2 }, nodes: makeNodes(5), lineage: [] }
    }
  };
  const hH = await runScrollHarness({ initialConvId: 'conv_rev_111111', timelines: timelinesH });
  const jumpBtnH = hH.ids.get('jumpLatestBtn');
  // H1: pointerdown immediately after initial render clears 120ms programmaticGuardUntil
  assert.equal(hH.timelineScroll.scrollTop, 700);
  hH.emit(hH.timelineScroll, 'pointerdown');
  hH.timelineScroll.scrollTop = 180;
  hH.emit(hH.timelineScroll, 'scroll');
  assert.equal(jumpBtnH.classList.contains('hidden'), false, 'pointerdown within 120ms must allow scroll up to unpin');
  assert.equal(hH.ids.get('jumpLatestLabel').textContent, '回最新');

  // H2: same-length content edit while conclusion unchanged still lights up "有新进展"
  const editedNodes = makeNodes(5);
  editedNodes[4] = {
    ...editedNodes[4],
    content: editedNodes[4].content.replace('足够长', '刚刚好')
  };
  assert.equal(editedNodes[4].content.length, timelinesH.conv_rev_111111.timeline.nodes[4].content.length);
  timelinesH.conv_rev_111111 = {
    etag: 'W/"rev-2"',
    timeline: { id: 'conv_rev_111111', title: '复审回归', summary: { rounds: 2 }, nodes: editedNodes, lineage: [] }
  };
  await hH.timers[0].fn();
  assert.equal(jumpBtnH.classList.contains('has-updates'), true, 'same-length content edit must trigger unseen update');
  assert.equal(hH.ids.get('jumpLatestLabel').textContent, '有新进展');

  // H3: hidden/collapsed refresh of same unpinned conversation preserves restoreScrollTop even when display:none zeroes DOM scrollTop
  hH.timelineScroll.scrollTop = 180;
  hH.emit(hH.timelineScroll, 'scroll');
  hH.timelineScroll.clientHeight = 0;
  hH.timelineScroll.scrollTop = 0;
  hH.emitWin('message', {
    source: hH.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: false, conversationId: 'conv_rev_111111' } }
  });
  hH.emit(hH.ids.get('dspRefreshBtn'), 'click');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hH.timelineScroll.scrollTop, 0);
  hH.timelineScroll.clientHeight = 300;
  hH.emitWin('message', {
    source: hH.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: true, conversationId: 'conv_rev_111111' } }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hH.timelineScroll.scrollTop, 180, 'hidden refresh with zeroed DOM scrollTop must restore lastScrollTop (180) on reveal');

  // H4: clicking a card mid-smooth-scroll halts both native smooth (behavior: 'instant') and rAF lift (cancelAnimationFrame)
  hH.emit(jumpBtnH, 'click');
  await new Promise((r) => setTimeout(r, 20));
  const smoothCallCountBeforeClick = hH.scrollToCalls.length;
  const midFlightTop = hH.timelineScroll.scrollTop;
  const cardsH = hH.getParsedCards();
  assert.ok(cardsH.length > 0);
  hH.emit(cardsH[0], 'click', { target: { closest: () => null } });
  const haltCall = hH.scrollToCalls[smoothCallCountBeforeClick];
  assert.deepEqual(haltCall, { top: midFlightTop, behavior: 'instant' }, 'clicking card mid-animation must halt native smooth scroll at current top');

  // H4b: rAF lift halts cleanly on card click via cancelAnimationFrame without emitting native instant
  hH.emit(jumpBtnH, 'click');
  hH.emit(hH.timelineScroll, 'scrollend');
  assert.equal(hH.timelineScroll.scrollTop, 1300);
  hH.setAsyncRaf(true);
  timelinesH.conv_rev_111111 = {
    etag: 'W/"rev-3"',
    timeline: { id: 'conv_rev_111111', title: '复审回归', summary: { rounds: 3 }, nodes: makeNodes(6), lineage: [] }
  };
  await hH.timers[0].fn();
  hH.advanceNow(200);
  hH.stepRaf();
  const midRafTop = hH.timelineScroll.scrollTop;
  assert.ok(midRafTop > 1300 && midRafTop < 1500, `rAF lift must be mid-flight before card click (got ${midRafTop})`);
  const cancelBeforeRafClick = hH.getCancelRafCount();
  const callsBeforeRafClick = hH.scrollToCalls.length;
  hH.emit(hH.getParsedCards()[0], 'click', { target: { closest: () => null } });
  assert.ok(hH.getCancelRafCount() > cancelBeforeRafClick, 'clicking card during rAF lift must cancelAnimationFrame');
  assert.equal(hH.scrollToCalls.length, callsBeforeRafClick, 'halting rAF lift must not emit native scrollTo instant');
  hH.advanceNow(800);
  hH.stepRaf();
  assert.equal(hH.timelineScroll.scrollTop, midRafTop, 'halted rAF lift must remain stopped at midRafTop');
  hH.setAsyncRaf(false);

  // H5: rAF scroll reaching 20px from bottom (within 48px sticky zone, >2px exact threshold) keeps autoScrolling active so card click halts rAF pull-to-bottom
  hH.emit(jumpBtnH, 'click');
  hH.emit(hH.timelineScroll, 'scrollend');
  hH.setAsyncRaf(true);
  timelinesH.conv_rev_111111 = {
    etag: 'W/"rev-4"',
    timeline: { id: 'conv_rev_111111', title: '复审回归', summary: { rounds: 4 }, nodes: makeNodes(7), lineage: [] }
  };
  await hH.timers[0].fn();
  const nearGoalTop = hH.timelineScroll.scrollHeight - hH.timelineScroll.clientHeight - 20;
  hH.timelineScroll.scrollTop = nearGoalTop;
  hH.emit(hH.timelineScroll, 'scroll');
  assert.ok(hH.getPendingRafCount() > 0, 'rAF scroll at 20px from bottom must stay active until <= 2px');
  const cancelBeforeNearGoalClick = hH.getCancelRafCount();
  const cardsH5 = hH.getParsedCards();
  assert.ok(cardsH5.length > 0);
  hH.emit(cardsH5[0], 'click', { target: { closest: () => null } });
  assert.ok(hH.getCancelRafCount() > cancelBeforeNearGoalClick, 'rAF scroll at 20px from bottom must cancelAnimationFrame on card click');
  hH.advanceNow(1000);
  hH.stepRaf();
  assert.equal(hH.timelineScroll.scrollTop, nearGoalTop, 'cancelled rAF scroll at 20px from bottom must stop pulling to bottom');
  hH.setAsyncRaf(false);

  // H6: zero-match filter empty state while hidden clears stale pendingRestoreScrollTop
  hH.emit(hH.timelineScroll, 'wheel', { deltaY: -100 });
  hH.timelineScroll.scrollTop = 180;
  hH.emit(hH.timelineScroll, 'scroll');
  hH.timelineScroll.clientHeight = 0;
  hH.timelineScroll.scrollTop = 0;
  hH.emitWin('message', {
    source: hH.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: false, conversationId: 'conv_rev_111111' } }
  });
  hH.emit(hH.ids.get('dspRefreshBtn'), 'click');
  await new Promise((r) => setTimeout(r, 20));
  const dspSearch = hH.ids.get('dspSearchInput');
  dspSearch.value = 'NOMATCH_XYZ_999';
  hH.emit(dspSearch, 'input', { target: dspSearch });
  dspSearch.value = '';
  hH.emit(dspSearch, 'input', { target: dspSearch });
  hH.timelineScroll.clientHeight = 300;
  hH.emitWin('message', {
    source: hH.mockWin.parent,
    origin: 'http://127.0.0.1:4199',
    data: { type: 'agy-timeline:host-sync', payload: { visible: true, conversationId: 'conv_rev_111111' } }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(hH.timelineScroll.scrollTop, 0, 'zero-match empty state must clear stale pendingRestoreScrollTop');
});

test('V5.4.6 bidirectional flow transitions, negative-delay resumption, and zero false triggers', async () => {
  const createFlowHarness = createV546FlowHarness;

  // 1. Historical initial load: zero flow animations
  const h = await createFlowHarness();
  assert.doesNotMatch(h.getHtml(), /is-flow-/);
  assert.equal(h.collectNodes({ children: h.svgChildren }, (n) => n.attrs?.['data-flow-anim'] === '1').length, 0);

  // 2. absent -> running (dispatch-run): unified dual-layer optical head + arrival bloom + --ag-ring-delay + stop at avatar
  h.advanceNow(500);
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_run', lane: 'subagent', providerLabel: 'Run · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', durationSec: null, briefSummary: '新派发运行分支' }
  ], 'flow-1');
  assert.match(h.getHtml(), /class="[^"]*is-flow-dispatch-run"[\s\S]*?data-branch-id="br_run"/);
  const brRunChoreoEl = h.getChoreoNodes().find((n) => n.dataset.choreoType === 'branch' && n.dataset.choreoId === 'br_run');
  assert.equal(brRunChoreoEl?.style.getPropertyValue('--flow-elapsed'), '0ms');
  const brRunAvOffsetMs = parseFloat(brRunChoreoEl?.style.getPropertyValue('--avatar-offset') || 'NaN');
  assert.ok(Number.isFinite(brRunAvOffsetMs) && brRunAvOffsetMs >= 230 && brRunAvOffsetMs < 1550, `dispatch-run must lock physical avatar offset (got ${brRunAvOffsetMs})`);
  assert.equal(brRunChoreoEl?.style.getPropertyValue('--ag-ring-delay'), `${brRunAvOffsetMs}ms`);
  assert.match(h.getHtml(), /data-branch-id="br_run"[\s\S]*?is-running-avatar/);
  const runFlowNodes = h.collectNodes({ children: h.svgChildren }, (n) => n.attrs?.['data-flow-anim'] === '1');
  assert.ok(runFlowNodes.some((n) => n.classList?.contains('svg-flow-entry')));
  const runAnchorEls = h.collectNodes(
    h.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
    (n) => n.attrs?.['data-branch-id'] === 'br_run'
  ).flatMap((g) => g.children);
  const runAuraHead = runAnchorEls.find((n) => n.classList?.contains('svg-flow-head-aura'));
  const runCoreHead = runAnchorEls.find((n) => n.classList?.contains('svg-flow-head-core'));
  const runBloom = runAnchorEls.find((n) => n.classList?.contains('svg-arrival-bloom'));
  assert.ok(runAuraHead && runCoreHead, 'dispatch-run must emit dual-layer optical head (aura + core)');
  assert.equal(runAuraHead.tag, 'circle');
  assert.equal(runCoreHead.tag, 'circle');
  assert.equal(runAuraHead.attrs.r, '6');
  assert.equal(runCoreHead.attrs.r, '2.4');
  assert.ok(runAuraHead.classList.contains('is-arrive-expand') && runCoreHead.classList.contains('is-arrive-expand'));
  assert.match(runAuraHead.attrs.fill || '', /^url\(#agy-flow-head-aura-/);
  assert.equal(runCoreHead.attrs.fill, 'url(#agy-flow-head-core-grad)');
  assert.match(runCoreHead.styles.get('--flow-path') || '', /^path\("M /);
  assert.equal(runCoreHead.styles.get('--flow-ease'), 'linear');
  assert.ok(runBloom, 'dispatch-run must emit svg-arrival-bloom at avatar arrival');
  assert.equal(runBloom.attrs.r, '6');
  assert.equal(runBloom.styles.get('--flow-delay'), `${brRunAvOffsetMs}ms`);
  assert.equal(runBloom.styles.get('--flow-dur'), '280ms');

  assert.equal(h.collectNodes({ children: h.svgChildren }, (n) => n.classList?.contains('svg-running-tail') || n.classList?.contains('svg-running-elbow') || n.classList?.contains('svg-running-pulse-beam') || n.classList?.contains('svg-running-tip-dot')).length, 0);
  const defsStep2 = h.svgChildren.find((c) => c.tag === 'defs');
  assert.ok(h.collectNodes(defsStep2, (n) => n.tag === 'radialGradient' && n.attrs?.id === 'agy-flow-head-core-grad').length === 1);
  assert.ok(h.collectNodes(defsStep2, (n) => n.tag === 'radialGradient' && /^agy-flow-head-aura-/.test(n.attrs?.id || '')).length >= 1);
  assert.equal(h.collectNodes(defsStep2, (n) => n.tag === 'filter' || n.tag === 'feGaussianBlur').length, 0);

  // 3. Resize mid-animation (+150ms) injects negative delay and keeps locked duration
  h.advanceNow(150);
  const entryDurBeforeResize = parseFloat(
    (h.collectNodes({ children: h.svgChildren }, (n) => n.classList?.contains('svg-flow-entry'))[0]?.styles.get('--draw-dur')) || '0'
  );
  for (const fn of h.winListeners.get('resize') || []) fn();
  const resumedEntry = h.collectNodes({ children: h.svgChildren }, (n) => n.classList?.contains('svg-flow-entry'))[0];
  assert.equal(resumedEntry?.styles.get('--draw-delay'), '-150ms');
  assert.equal(parseFloat(resumedEntry?.styles.get('--draw-dur') || '0'), entryDurBeforeResize, 'resize must preserve locked physical duration');

  // 4. running -> ok (merge-return): zero-freeze immediate final card + 180ms retract + linear physical return + solid purple merge dot
  h.advanceNow(2200);
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_run', lane: 'subagent', providerLabel: 'Run · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '运行完成归队' }
  ], 'flow-2');
  assert.doesNotMatch(h.getHtml(), /is-flow-/, 'merge-return must keep HTML card motionless');
  assert.doesNotMatch(h.getHtml(), /is-newly-added/, 'merge-return must not trigger is-newly-added');
  assert.match(h.getHtml(), /class="[^"]*is-merge-result-reveal"[\s\S]*?data-branch-id="br_run"/, 'merge-return must immediately reveal final result without freezing');
  assert.match(h.getHtml(), /--reveal-offset:0ms;--reveal-elapsed:0ms;/);
  assert.match(h.getHtml(), /data-branch-id="br_run"[\s\S]*?运行完成归队/, 'merge-return must immediately render final summary to prevent height jump');
  assert.doesNotMatch(h.getHtml(), /class="[^"]*\bis-running\b[^"]*"[^>]*data-branch-id="br_run"/, 'merge-return card must switch to completed state immediately');
  const brRunHtmlBlock = h.getHtml().match(/data-branch-id="br_run"[\s\S]*?<div class="card-foot">/)?.[0] || '';
  assert.match(brRunHtmlBlock, /is-ring-retracting/, 'merge-return must trigger 180ms ring retract on avatar');
  assert.doesNotMatch(brRunHtmlBlock, /is-running-avatar/, 'merge-return must stop spinning ring immediately');

  const railLayer = h.svgChildren.find((c) => c.attrs?.class === 'svg-rail-layer');
  const retLineEl = h.collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === 'br_run')
    .flatMap((g) => g.children)
    .find((n) => n.tag === 'line' && n.attrs?.['data-flow-anim'] === '1');
  const curveGroup = h.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
  const brRunCurves = h.collectNodes(curveGroup, (n) => n.attrs?.['data-branch-id'] === 'br_run').flatMap((g) => g.children);
  assert.equal(brRunCurves.length, 2, 'br_run must have fan-out curve + return curve');
  assert.equal(brRunCurves[0].attrs?.['data-flow-anim'], undefined, 'upper dispatch curve must stay completely still during merge-return');
  assert.equal(brRunCurves[1].attrs?.['data-flow-anim'], '1', 'return S-curve must animate during merge-return');
  assert.ok(retLineEl && retLineEl.classList?.contains('svg-flow-draw'), 'return vertical rail from avatar bottom must animate cleanly');
  assert.equal(retLineEl.styles.get('--draw-from'), retLineEl.styles.get('--draw-len'), 'return vertical rail must start from 0% (no legacy startRatio)');
  assert.equal(brRunCurves[1].styles.get('--draw-from'), brRunCurves[1].styles.get('--draw-len'), 'return S-curve must draw full length without legacy startRatio');
  assert.equal(retLineEl.styles.get('--flow-ease'), 'linear');
  assert.equal(brRunCurves[1].styles.get('--flow-ease'), 'linear');
  const lockedMergeRetDur = parseFloat(retLineEl.styles.get('--draw-dur') || '0') + parseFloat(brRunCurves[1].styles.get('--draw-dur') || '0');
  assert.ok(
    lockedMergeRetDur >= 280 && lockedMergeRetDur <= 1600,
    `vertical return + S-curve draw durations must sum to locked physical duration (got ${lockedMergeRetDur})`
  );

  const retAnchors = h.collectNodes(
    h.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
    (n) => n.attrs?.['data-branch-id'] === 'br_run'
  ).flatMap((g) => g.children);
  const retAuraHead = retAnchors.find((n) => n.classList?.contains('svg-flow-head-aura'));
  const retCoreHead = retAnchors.find((n) => n.classList?.contains('svg-flow-head-core'));
  assert.ok(retAuraHead && retCoreHead, 'merge-return must emit dual-layer optical head');
  assert.equal(retAuraHead.attrs.r, '6');
  assert.equal(retCoreHead.attrs.r, '2.4');
  assert.equal(retCoreHead.styles.get('--flow-ease'), 'linear');
  assert.ok(!retAuraHead.classList.contains('is-arrive-expand') && !retCoreHead.classList.contains('is-arrive-expand'));
  assert.ok(
    (retCoreHead.styles.get('--flow-path') || '').startsWith('path("M 46 160 L 46 184 C '),
    `return optical head must start from avatar bottom (got ${retCoreHead.styles.get('--flow-path')})`
  );

  const mergeDot = h.collectNodes({ children: h.svgChildren }, (n) => n.classList?.contains('svg-merge-dot') && n.classList?.contains('svg-flow-pop'))[0];
  assert.ok(mergeDot, 'merge-return must pop solid merge dot');
  assert.equal(mergeDot.attrs.r, '3.5');
  assert.equal(mergeDot.attrs.fill, 'var(--spine-grad-mid, #6366f1)');
  const mergeRipple = h.collectNodes({ children: h.svgChildren }, (n) => n.classList?.contains('svg-merge-impact-ripple') && n.attrs?.stroke === 'var(--running-tip-ripple)')[0];
  assert.ok(mergeRipple);
  assert.equal(mergeRipple.styles.get('--flow-delay'), `${Math.max(0, lockedMergeRetDur - 50)}ms`);

  // 5. absent -> ok (fast-roundtrip) & absent -> blocked (dispatch-blocked), also verifies br_run ring clears on next poll after 180ms retract
  h.advanceNow(2200);
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_run', lane: 'subagent', providerLabel: 'Run · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '运行完成归队' },
    { id: 'br_fast', lane: 'subagent', providerLabel: 'Fast · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 0.4, briefSummary: '极速往返分支' },
    { id: 'br_blk', lane: 'subagent', providerLabel: 'Blk · Flash', modeTag: 'invoke_subagent', status: 'blocked', statusLabel: '受阻', durationSec: 0.2, briefSummary: '派发即受阻' }
  ], 'flow-3');
  const brRunPostReveal = h.getHtml().match(/data-branch-id="br_run"[\s\S]*?<div class="card-foot">/)?.[0] || '';
  assert.doesNotMatch(brRunPostReveal, /is-ring-retracting|is-running-avatar/, 'after 180ms retract, avatar ring must stay cleared on subsequent poll');
  assert.match(h.getHtml(), /class="[^"]*is-flow-fast-roundtrip"[\s\S]*?data-branch-id="br_fast"/);
  assert.match(h.getHtml(), /class="[^"]*is-flow-dispatch-blocked"[\s\S]*?data-branch-id="br_blk"/);
  assert.ok(h.collectNodes({ children: h.svgChildren }, (n) => n.classList?.contains('svg-blocked-cross') && n.classList?.contains('svg-flow-pop')).length === 1);

  // 6. running -> blocked (upper entry stays still; only blocked cross pops, result reveals at 260ms)
  h.advanceNow(2200);
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_run', lane: 'subagent', providerLabel: 'Run · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '运行完成归队' },
    { id: 'br_fast', lane: 'subagent', providerLabel: 'Fast · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 0.4, briefSummary: '极速往返分支' },
    { id: 'br_run2', lane: 'subagent', providerLabel: 'Run2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', durationSec: null, briefSummary: '运行转受阻测试' }
  ], 'flow-4');
  h.advanceNow(2300);
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_run', lane: 'subagent', providerLabel: 'Run · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '运行完成归队' },
    { id: 'br_fast', lane: 'subagent', providerLabel: 'Fast · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 0.4, briefSummary: '极速往返分支' },
    { id: 'br_run2', lane: 'subagent', providerLabel: 'Run2 · Flash', modeTag: 'invoke_subagent', status: 'blocked', statusLabel: '受阻', durationSec: 1.0, briefSummary: '运行转受阻完成' }
  ], 'flow-5');
  assert.doesNotMatch(h.getHtml(), /class="[^"]*is-flow-[^"]*"[\s\S]*?data-branch-id="br_run2"/);
  const run2AnchorNodes = h.collectNodes(
    h.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
    (n) => n.attrs?.['data-branch-id'] === 'br_run2'
  ).flatMap((g) => g.children);
  assert.ok(run2AnchorNodes.some((n) => n.classList?.contains('svg-blocked-cross') && n.classList?.contains('svg-flow-pop')));
  h.advanceNow(300);
  h.runDueTimeouts();
  assert.match(h.getHtml(), /class="[^"]*is-merge-result-reveal"[\s\S]*?data-branch-id="br_run2"/);
  assert.match(h.getHtml(), /data-branch-id="br_run2"[\s\S]*?运行转受阻完成/);

  // 7. Filter / fold clears active ledger without false trigger
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_new_before_filter', lane: 'subagent', providerLabel: 'New · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', durationSec: null, briefSummary: '筛选清账本' }
  ], 'flow-6');
  assert.match(h.getHtml(), /is-flow-dispatch-run/);
  const dspSearch = h.ids.get('dspSearchInput');
  dspSearch.value = '筛选';
  for (const fn of dspSearch._listeners.get('input') || []) fn({ target: dspSearch });
  assert.doesNotMatch(h.getHtml(), /is-flow-/, 'filtering must clear animation ledger');

  // 8. Clock rollback invalidates anomalous future ring anchor so --ag-ring-delay never freezes for hours
  dspSearch.value = '';
  for (const fn of dspSearch._listeners.get('input') || []) fn({ target: dspSearch });
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_clk', lane: 'subagent', providerLabel: 'Clk · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', durationSec: null, briefSummary: '时钟回拨校验' }
  ], 'flow-clk');
  h.advanceNow(-3600000);
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_clk', lane: 'subagent', providerLabel: 'Clk · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', durationSec: null, briefSummary: '时钟回拨重绘校验' }
  ], 'flow-clk-2');
  const clkRowM = h.getHtml().match(/<div\s+class="tl-row tl-branch-row[^>]*data-branch-id="br_clk"[^>]*style="([^"]*)"/);
  assert.ok(clkRowM, 'br_clk row must render with style attribute');
  const clkDelayM = clkRowM[1].match(/--ag-ring-delay:\s*([-\d.]+)ms/);
  assert.ok(clkDelayM, `br_clk must set --ag-ring-delay after clock rollback (got ${clkRowM[1]})`);
  const clkDelayMs = parseFloat(clkDelayM[1]);
  assert.ok(clkDelayMs <= 0 && clkDelayMs >= -1350, `clock rollback must clear anomalous future anchor (got ${clkDelayMs}ms)`);

  // 9. 404 -> 200 recovery clears seenNodeIds/seenBranchIds so returning branches do NOT falsely animate
  await h.pushBranches([], 'flow-404', 404);
  h.advanceNow(1000);
  await h.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' }
  ], 'flow-rec', 200);
  assert.doesNotMatch(h.getHtml(), /is-flow-/, '404 recovery must treat restored timeline as baseline without false entry animation');
  assert.equal(h.collectNodes({ children: h.svgChildren }, (n) => n.attrs?.['data-flow-anim'] === '1').length, 0);

  // 10. prefers-reduced-motion emits zero flow animations
  const hRm = await createFlowHarness({ reducedMotion: true });
  hRm.advanceNow(500);
  await hRm.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_rm_run', lane: 'subagent', providerLabel: 'RM · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', durationSec: null, briefSummary: '减动效运行' }
  ], 'flow-rm');
  assert.doesNotMatch(hRm.getHtml(), /is-flow-/);
  assert.equal(hRm.collectNodes({ children: hRm.svgChildren }, (n) => n.attrs?.['data-flow-anim'] === '1').length, 0);
});

test('V5.4.6 adaptive polling switches 3000ms <-> 1000ms based on running branches', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const ids = new Map();
  const makeNode = (id = '', initialClasses = []) => {
    const cls = new Set(initialClasses);
    const listeners = new Map();
    return {
      id, value: '', textContent: '', innerHTML: '', title: '', checked: false, dataset: {},
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      setAttribute() {}, getAttribute: () => null,
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      _listeners: listeners, querySelectorAll: () => [], querySelector: () => null, contains: () => false, isConnected: true
    };
  };
  for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const clsM = m[0].match(/\bclass="([^"]*)"/);
    ids.set(m[1], makeNode(m[1], clsM ? clsM[1].split(/\s+/).filter(Boolean) : []));
  }

  let currentEtag = 'W/"poll-1"';
  let currentStatus = 'ok';
  const intervals = [];
  const clearedIntervalIds = [];
  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeNode('body'),
    visibilityState: 'visible',
    activeElement: null,
    currentScript: { src: 'http://127.0.0.1:4199/app.js' },
    baseURI: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_poll_111111',
    getElementById: (id) => ids.get(id) || makeNode(id),
    querySelector: (sel) => (sel === 'meta[name="agy-sidecar-token"]' ? { content: 'tok-poll' } : null),
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const mockWin = {
    innerWidth: 320,
    location: { origin: 'http://127.0.0.1:4199', protocol: 'http:', search: '?drawer=1&conversationId=conv_poll_111111', href: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_poll_111111' },
    parent: { postMessage: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    matchMedia: (q) => ({ matches: !/prefers-reduced-motion/i.test(String(q || '')), addEventListener: () => {} }),
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setInterval: (fn, ms) => {
      const id = intervals.length + 1;
      intervals.push({ id, fn, ms });
      return id;
    },
    clearInterval: (id) => { clearedIntervalIds.push(id); },
    setTimeout,
    clearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: { conversations: [] },
    fetch: async (rawUrl) => {
      const u = new URL(rawUrl, 'http://127.0.0.1:4199');
      if (u.pathname === '/api/health') return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
      if (u.pathname === '/api/conversations') {
        return {
          ok: true, status: 200, headers: { get: () => '' },
          json: async () => ({ conversations: [{ id: 'conv_poll_111111', title: '轮询切频', lanes: ['subagent'] }], activeHint: { id: 'conv_poll_111111', updatedAt: Date.now() } })
        };
      }
      if (u.pathname === '/api/timeline') {
        return {
          ok: true, status: 200, headers: { get: () => currentEtag },
          json: async () => ({
            timeline: {
              id: 'conv_poll_111111', title: '轮询切频', summary: { rounds: 1 }, lineage: [],
              nodes: [{
                id: 'p_poll', kind: 'planner', stepIndex: 1, timestamp: '10:00:00', hasRealText: false, conclusion: '轮询',
                branches: [{ id: 'br_p', lane: 'subagent', providerLabel: 'Worker · Flash', modeTag: 'invoke_subagent', status: currentStatus, statusLabel: currentStatus, briefSummary: '状态切换' }]
              }]
            }
          })
        };
      }
      return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
    }
  };
  mockWin.window = mockWin;
  mockWin.globalThis = mockWin;

  vm.runInNewContext(appJs, {
    ...mockWin, document: mockDoc, URL, URLSearchParams, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map, Promise
  }, { filename: path.join(ROOT_DIR, 'app.js') });
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].ms, 3000);
  assert.match(ids.get('toggleAutoFollowBtn').title, /3 秒/);

  // Switch to running -> switches interval to 1000ms
  currentEtag = 'W/"poll-2"';
  currentStatus = 'running';
  await intervals[0].fn();
  assert.equal(clearedIntervalIds.includes(intervals[0].id), true);
  assert.equal(intervals.length, 2);
  assert.equal(intervals[1].ms, 1000);
  assert.match(ids.get('toggleAutoFollowBtn').title, /1 秒/);

  // Switch back to ok -> returns to 3000ms
  currentEtag = 'W/"poll-3"';
  currentStatus = 'ok';
  await intervals[1].fn();
  assert.equal(clearedIntervalIds.includes(intervals[1].id), true);
  assert.equal(intervals.length, 3);
  assert.equal(intervals[2].ms, 3000);
  assert.match(ids.get('toggleAutoFollowBtn').title, /3 秒/);
});

test('V5.4.6 fixed dispatch order, tightened shouldChainVertical, wave-tail merge band, and maxSpineDotY running extension', async () => {
  // 1. Fixed dispatch order: [running, ok, running] keeps 0->1->2 order, ok merges in-place without tl-merge-band until all complete
  const orderTimeline = {
    id: 'conv_order_111111',
    title: '固定派发序与波尾收口',
    summary: { rounds: 1, branches: 3 },
    lineage: [],
    nodes: [
      {
        id: 'p_ord',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_0_run', lane: 'subagent', providerLabel: 'W0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '第0路运行中' },
          { id: 'br_1_ok', lane: 'subagent', providerLabel: 'W1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '第1路先归队' },
          { id: 'br_2_run', lane: 'subagent', providerLabel: 'W2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '第2路运行中' }
        ]
      }
    ]
  };
  const box = createAppTestSandbox({ isDrawer: true, innerWidth: 320, initialTimelines: [orderTimeline] });
  await new Promise((r) => setTimeout(r, 30));
  const htmlMid = box.ids.get('timelineCanvas').innerHTML;
  const p0 = htmlMid.indexOf('data-branch-id="br_0_run"');
  const p1 = htmlMid.indexOf('data-branch-id="br_1_ok"');
  const p2 = htmlMid.indexOf('data-branch-id="br_2_run"');
  assert.ok(p0 > 0 && p0 < p1 && p1 < p2, 'branches must stay in exact 0 -> 1 -> 2 dispatch order even when middle branch finishes first');
  assert.doesNotMatch(htmlMid, /data-row-type="merge"/, 'tl-merge-band must NOT emit while wave still has running branches');

  // When all branches finish, tl-merge-band emits at the wave tail after br_2_run
  const settledTimeline = {
    ...orderTimeline,
    nodes: [{
      ...orderTimeline.nodes[0],
      branches: orderTimeline.nodes[0].branches.map((b) => ({ ...b, status: 'ok', statusLabel: '已完成', durationSec: 3 }))
    }]
  };
  const settledBox = createAppTestSandbox({ isDrawer: true, innerWidth: 320, initialTimelines: [settledTimeline] });
  await new Promise((r) => setTimeout(r, 30));
  const htmlDone = settledBox.ids.get('timelineCanvas').innerHTML;
  const posLastBr = htmlDone.indexOf('data-branch-id="br_2_run"');
  const posMergeBand = htmlDone.indexOf('data-row-type="merge"');
  assert.ok(posMergeBand > posLastBr, 'tl-merge-band must emit at wave tail after last displayed branch once all complete');

  // Folded 5-branch wave where visible 4 branches are ok and hidden 5th branch is running must NOT emit tl-merge-band
  const foldedRunningTimeline = {
    id: 'conv_fold_run_111111',
    title: '折叠波隐藏运行态不提前收口',
    summary: { rounds: 1, branches: 5 },
    lineage: [],
    nodes: [
      {
        id: 'p_fold_run',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 5 路并发协作',
        branches: [
          { id: 'fr_0', lane: 'subagent', providerLabel: 'W0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '可见完成 0' },
          { id: 'fr_1', lane: 'subagent', providerLabel: 'W1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '可见完成 1' },
          { id: 'fr_2', lane: 'subagent', providerLabel: 'W2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '可见完成 2' },
          { id: 'fr_3', lane: 'subagent', providerLabel: 'W3 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '可见完成 3' },
          { id: 'fr_4_hidden', lane: 'subagent', providerLabel: 'W4 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '折叠隐藏运行中' }
        ]
      }
    ]
  };
  const foldRunBox = createAppTestSandbox({ isDrawer: true, innerWidth: 320, initialTimelines: [foldedRunningTimeline] });
  await new Promise((r) => setTimeout(r, 30));
  const foldRunHtml = foldRunBox.ids.get('timelineCanvas').innerHTML;
  assert.match(foldRunHtml, /data-bundle-row="true"[^>]*data-hidden-count="1"/);
  assert.doesNotMatch(foldRunHtml, /data-row-type="merge"/, 'folded wave with hidden running branch must NOT emit tl-merge-band');

  // 2. Tightened shouldChainVertical (running -> ok on same lane does NOT chain vertically) + maxSpineDotY running extension
  const { ids, mockDoc, winListeners } = createAppTestSandbox({ isDrawer: true, innerWidth: 320 });
  const svgChildren = [];
  class GeomMockSvgNode {
    constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.classList = { add() {}, remove() {}, contains: () => false }; this.style = { setProperty() {}, getPropertyValue: () => '' }; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    appendChild(ch) { this.children.push(ch); return ch; }
    getTotalLength() { return 48; }
  }
  const graphSvg = ids.get('graphSvg');
  Object.defineProperty(graphSvg, 'innerHTML', { get: () => '', set: () => { svgChildren.length = 0; } });
  graphSvg.appendChild = (ch) => { svgChildren.push(ch); return ch; };
  mockDoc.createElementNS = (_ns, tag) => new GeomMockSvgNode(tag);
  ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 500, right: 320, bottom: 500 });

  const makeBoxEl = (b, dataset = {}, cls = []) => ({
    dataset,
    classList: { contains: (c) => cls.includes(c) },
    getBoundingClientRect: () => ({ ...b, right: b.left + b.width, bottom: b.top + b.height }),
    querySelector: () => null,
    querySelectorAll: () => []
  });

  const forkAnchor = makeBoxEl({ left: 8, top: 20, width: 8, height: 8 });
  const forkRow = makeBoxEl({ left: 0, top: 10, width: 320, height: 24 }, {
    rowType: 'fork', parentId: 'pm_chain_stop', rowId: 'pm_chain_stop', kind: 'planner', color: '#4285F4', mainConcurrent: '0', allBlocked: '0'
  }, ['tl-row', 'tl-fork-row']);
  forkRow.querySelector = (sel) => (sel.includes('drawer-fork-anchor') ? forkAnchor : null);

  // Lane 0: br_top (running) followed by br_bot (ok) -> must NOT chain vertically; br_bot fans out below br_top._runningEndY
  const avTop = makeBoxEl({ left: 20, top: 56, width: 20, height: 20 });
  const cardTop = makeBoxEl({ left: 96, top: 52, width: 200, height: 48 });
  const brTop = makeBoxEl({ left: 0, top: 52, width: 320, height: 48 }, {
    rowType: 'branch', parentId: 'pm_chain_stop', branchId: 'br_top', laneIndex: '0', status: 'running', color: '#1A73E8', lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  brTop.querySelector = (sel) => (sel.includes('branch-node-avatar') ? avTop : (sel.includes('branch-card') ? cardTop : null));

  const avBot = makeBoxEl({ left: 20, top: 156, width: 20, height: 20 });
  const cardBot = makeBoxEl({ left: 96, top: 152, width: 200, height: 48 });
  const brBot = makeBoxEl({ left: 0, top: 152, width: 320, height: 48 }, {
    rowType: 'branch', parentId: 'pm_chain_stop', branchId: 'br_bot', laneIndex: '0', status: 'ok', color: '#10B981', lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  brBot.querySelector = (sel) => (sel.includes('branch-node-avatar') ? avBot : (sel.includes('branch-card') ? cardBot : null));

  // Pure running wave at bottom without merge row -> spine suspend segment must extend down to runningEndY
  const avTail = makeBoxEl({ left: 36, top: 244, width: 20, height: 20 });
  const cardTail = makeBoxEl({ left: 96, top: 240, width: 200, height: 52 });
  const brTail = makeBoxEl({ left: 0, top: 240, width: 320, height: 52 }, {
    rowType: 'branch', parentId: 'pm_chain_stop', branchId: 'br_tail', laneIndex: '1', status: 'running', color: '#D93025', lastCompleted: '0'
  }, ['tl-row', 'tl-branch-row', 'branch-item']);
  brTail.querySelector = (sel) => (sel.includes('branch-node-avatar') ? avTail : (sel.includes('branch-card') ? cardTail : null));

  ids.get('timelineCanvas').querySelectorAll = (sel) => (sel === '.tl-row' ? [forkRow, brTop, brBot, brTail] : []);
  for (const fn of winListeners.get('resize') || []) fn();

  const collectNodes = (root, pred, out = []) => {
    for (const ch of root?.children || []) {
      if (pred(ch)) out.push(ch);
      collectNodes(ch, pred, out);
    }
    return out;
  };
  const curveGroup = svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
  const brBotCurves = collectNodes(curveGroup, (n) => n.attrs?.['data-branch-id'] === 'br_bot').flatMap((g) => g.children);
  assert.ok(brBotCurves.some((n) => n.tag === 'path' && /^M\s*12\b/.test(n.attrs?.d || '')), 'ok branch after running branch on same lane must fan out from spine instead of chaining vertically');

  const spineLayer = svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer');
  const spineLines = collectNodes(spineLayer, (n) => n.tag === 'line');
  const maxSpineY2 = Math.max(0, ...spineLines.map((l) => Number(l.attrs?.y2 || 0)));
  assert.ok(
    maxSpineY2 >= 200 && maxSpineY2 <= 215,
    `V5.5.1 spine tail must stop at real merge dot of br_bot (~206) without air tail down to running br_tail (got max y2=${maxSpineY2})`
  );
});

test('V5.4.7 slow choreography: scroll lead shift, wave-tail merge chaining, concurrent overpass halo flow, fast-roundtrip mid-flight upgrade, and interaction reset', async () => {
  // 1. Scroll lead shift: rAF scroll lock preserves scrollTop=500, stamps -760ms --flow-elapsed, shifts --draw-delay to 760ms and --pulse-delay to 2910ms
  const hScroll = await createV546FlowHarness({
    scrollable: true,
    initialNodes: [
      { id: 'u_s0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '第一轮问题' },
      { id: 'p_s0', kind: 'planner', stepIndex: 2, timestamp: '10:00:02', hasRealText: true, conclusion: '主控分析中', branches: [] },
      {
        id: 'p_flow',
        kind: 'planner',
        stepIndex: 3,
        timestamp: '10:00:04',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '首路运行中' }
        ]
      }
    ]
  });
  assert.equal(hScroll.timelineScroll.scrollTop, 500);
  hScroll.setAsyncRaf(true);
  hScroll.advanceNow(500);
  await hScroll.pushNodes([
    { id: 'u_s0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '第一轮问题' },
    { id: 'p_s0', kind: 'planner', stepIndex: 2, timestamp: '10:00:02', hasRealText: true, conclusion: '主控分析中', branches: [] },
    {
      id: 'p_flow',
      kind: 'planner',
      stepIndex: 3,
      timestamp: '10:00:04',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '首路运行中' },
        { id: 'br_scroll', lane: 'subagent', providerLabel: 'Scroll · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '抬镜负延迟验证' }
      ]
    }
  ], 'v547-scroll');
  hScroll.stepRaf();
  assert.equal(hScroll.timelineScroll.scrollTop, 500, 'scrollTop must stay locked at 500 on frame 0');
  const scrollChoreoEl = hScroll.getChoreoNodes().find((n) => n.dataset.choreoId === 'br_scroll');
  assert.equal(scrollChoreoEl?.style.getPropertyValue('--flow-elapsed'), '-1070ms', 'scroll lead (950ms scroll + 120ms settle pause) must inject -1070ms --flow-elapsed');
  const scrollCurveGroup = hScroll.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
  const scrollAnchorLayer = hScroll.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer');
  const brScrollEntry = hScroll.collectNodes(scrollCurveGroup, (n) => n.attrs?.['data-branch-id'] === 'br_scroll')
    .flatMap((g) => g.children)
    .find((n) => n.classList?.contains('svg-flow-entry'));
  const brScrollBloom = hScroll.collectNodes(scrollAnchorLayer, (n) => n.attrs?.['data-branch-id'] === 'br_scroll')
    .flatMap((g) => g.children)
    .find((n) => n.classList?.contains('svg-arrival-bloom'));
  assert.equal(brScrollEntry?.styles.get('--draw-delay'), '1070ms', 'entry line must wait 1070ms for scroll lift + settle pause');
  const brScrollAvOffset = parseFloat(scrollChoreoEl?.style.getPropertyValue('--avatar-offset') || 'NaN');
  assert.ok(Number.isFinite(brScrollAvOffset) && brScrollAvOffset >= 230);
  assert.equal(scrollChoreoEl?.style.getPropertyValue('--ag-ring-delay'), `${1070 + brScrollAvOffset}ms`, 'native ring must wait 1070 + avatarOffset');
  assert.equal(brScrollBloom?.styles.get('--flow-delay'), `${1070 + brScrollAvOffset}ms`, 'arrival bloom must sync with avatar arrival');
  assert.equal(hScroll.collectNodes({ children: hScroll.svgChildren }, (n) => n.classList?.contains('svg-running-pulse-beam')).length, 0);
  hScroll.advanceNow(950);
  hScroll.stepRaf();
  assert.equal(hScroll.timelineScroll.scrollTop, 700, 'scroll must settle at 950ms leaving 120ms stage pause before 1070ms line draw');
  hScroll.setAsyncRaf(false);

  // 2. Wave-tail merge chaining: tl-merge-band and new planner node wait behind merge-return impact
  const hChain = await createV546FlowHarness();
  hChain.advanceNow(500);
  await hChain.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_c', lane: 'subagent', providerLabel: 'Chain · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '即将归队' }
  ], 'v547-chain-1');
  hChain.advanceNow(2200);
  await hChain.pushNodes([
    {
      id: 'p_flow',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '10:00:00',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
        { id: 'br_c', lane: 'subagent', providerLabel: 'Chain · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.2, briefSummary: '波尾归队完成' }
      ]
    },
    {
      id: 'p_next',
      kind: 'planner',
      stepIndex: 2,
      timestamp: '10:00:05',
      hasRealText: true,
      conclusion: '归队后再输出后续总结',
      branches: []
    }
  ], 'v547-chain-2');
  const mergeChoreoNode = hChain.getChoreoNodes().find((n) => n.dataset.choreoType === 'merge' && n.dataset.choreoId === 'p_flow');
  const nextPlannerChoreoNode = hChain.getChoreoNodes().find((n) => n.dataset.choreoType === 'node' && n.dataset.choreoId === 'p_next');
  const chainRipple = hChain.collectNodes({ children: hChain.svgChildren }, (n) => n.classList?.contains('svg-merge-impact-ripple'))[0];
  const chainImpactMs = parseFloat(chainRipple?.styles.get('--flow-delay') || 'NaN');
  assert.ok(Number.isFinite(chainImpactMs) && chainImpactMs >= 230);
  assert.match(hChain.getHtml(), /class="tl-row tl-merge-band is-merge-choreo"/);
  assert.match(hChain.getHtml(), /class="tl-row tl-main-row[^"]*is-node-choreo"[^>]*data-row-id="p_next"/);
  assert.equal(parseFloat(mergeChoreoNode?.style.getPropertyValue('--flow-elapsed') || '0'), -(chainImpactMs + 350), 'tl-merge-band must wait behind locked merge impact + 350ms pause');
  assert.equal(parseFloat(nextPlannerChoreoNode?.style.getPropertyValue('--flow-elapsed') || '0'), -(chainImpactMs + 160), 'subsequent planner node must wait behind locked merge impact + 160ms pause');

  // 3. Concurrent multi-branch without interference + overpass svg-curve-halo receives svg-flow-draw
  const hConc = await createV546FlowHarness({
    initialNodes: [
      {
        id: 'p_1',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_c0', lane: 'subagent', providerLabel: 'C0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '第0轨持续运行' }
        ]
      }
    ]
  });
  hConc.advanceNow(500);
  await hConc.pushNodes([
    {
      id: 'p_1',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '10:00:00',
      hasRealText: false,
      conclusion: '调度了 1 路并发协作',
      branches: [
        { id: 'br_c0', lane: 'subagent', providerLabel: 'C0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '第0轨持续运行' }
      ]
    },
    {
      id: 'p_2',
      kind: 'planner',
      stepIndex: 2,
      timestamp: '10:00:02',
      hasRealText: false,
      conclusion: '调度了 1 路并发协作',
      branches: [
        { id: 'br_c1', lane: 'subagent', providerLabel: 'C1 · Astra', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '第1轨跨轨并行' }
      ]
    }
  ], 'v547-conc');
  const concStrokeGroup = hConc.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
  const concHaloGroup = hConc.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-halo-group');
  const concAnchorLayer = hConc.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer');
  const c1Children = hConc.collectNodes(concStrokeGroup, (n) => n.attrs?.['data-branch-id'] === 'br_c1')
    .flatMap((g) => g.children);
  const c1Anchors = hConc.collectNodes(concAnchorLayer, (n) => n.attrs?.['data-branch-id'] === 'br_c1')
    .flatMap((g) => g.children);
  const c1Halos = hConc.collectNodes(concHaloGroup, (n) => n.attrs?.['data-branch-id'] === 'br_c1')
    .flatMap((g) => g.children)
    .filter((n) => n.classList?.contains('svg-curve-halo'));
  assert.match(hConc.getHtml(), /data-branch-id="br_c0"[^>]*style="[^"]*--ag-ring-delay:/, 'br_c0 must keep its running ring delay');
  assert.match(hConc.getHtml(), /data-branch-id="br_c0"[\s\S]*?is-running-avatar/, 'br_c0 must keep its running avatar ring');
  assert.equal(hConc.collectNodes({ children: hConc.svgChildren }, (n) => n.classList?.contains('svg-running-pulse-beam') || n.classList?.contains('svg-running-elbow') || n.classList?.contains('svg-running-tail')).length, 0);
  assert.ok(c1Children.some((n) => n.classList?.contains('svg-flow-entry')), 'br_c1 must draw entry line');
  assert.ok(c1Anchors.some((n) => n.classList?.contains('svg-flow-head-aura')) && c1Anchors.some((n) => n.classList?.contains('svg-flow-head-core')), 'br_c1 must emit dual-layer optical head');
  assert.ok(c1Anchors.some((n) => n.classList?.contains('svg-arrival-bloom')), 'br_c1 must emit arrival bloom');
  const brC1ChoreoEl = hConc.getChoreoNodes().find((n) => n.dataset.choreoType === 'branch' && n.dataset.choreoId === 'br_c1');
  const brC1RingDelay = parseFloat(brC1ChoreoEl?.style.getPropertyValue('--ag-ring-delay') || 'NaN');
  assert.ok(Number.isFinite(brC1RingDelay) && brC1RingDelay >= 500, `br_c1 ring delay must include fork lead + physical arrival offset (got ${brC1RingDelay})`);
  assert.match(hConc.getHtml(), /data-branch-id="br_c1"[\s\S]*?is-running-avatar/);
  assert.ok(c1Halos.length >= 1, 'br_c1 crossing br_c0 lane 0 rail must emit svg-curve-halo');
  assert.ok(
    c1Halos.some((n) => n.classList?.contains('svg-flow-draw') && n.attrs?.['data-flow-anim'] === '1'),
    'overpass svg-curve-halo during dispatch-run must carry svg-flow-draw and data-flow-anim="1"'
  );

  // 4. Fast subagent mid-flight completion (< 1200ms) upgrades seamlessly to fast-roundtrip
  const hFast = await createV546FlowHarness();
  hFast.advanceNow(500);
  await hFast.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_mid', lane: 'subagent', providerLabel: 'Mid · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '刚派发' }
  ], 'v547-fast-1');
  hFast.advanceNow(500);
  await hFast.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_mid', lane: 'subagent', providerLabel: 'Mid · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 0.5, briefSummary: '中途秒完升级' }
  ], 'v547-fast-2');
  assert.match(hFast.getHtml(), /class="[^"]*is-flow-fast-roundtrip"[\s\S]*?data-branch-id="br_mid"/);
  assert.match(hFast.getHtml(), /data-branch-id="br_mid"[\s\S]*?--flow-elapsed:500ms;/);
  assert.doesNotMatch(hFast.getHtml(), /is-merge-result-reveal/);

  // 5. Card click clears frozen ledger (running -> blocked) immediately + prefers-reduced-motion emits zero choreo classes
  const hReset = await createV546FlowHarness();
  hReset.advanceNow(500);
  await hReset.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_r', lane: 'subagent', providerLabel: 'Reset · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '冻结前运行摘要' }
  ], 'v547-reset-1');
  hReset.advanceNow(2200);
  await hReset.pushBranches([
    { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
    { id: 'br_r', lane: 'subagent', providerLabel: 'Reset · Flash', modeTag: 'invoke_subagent', status: 'blocked', statusLabel: '受阻', durationSec: 2.2, briefSummary: '点击后直出受阻摘要' }
  ], 'v547-reset-2');
  assert.match(hReset.getHtml(), /冻结前运行摘要/);
  assert.doesNotMatch(hReset.getHtml(), /点击后直出受阻摘要/);
  const rCard = hReset.getParsedCards().find((c) => c.dataset.rowId === 'br_r');
  assert.ok(rCard);
  hReset.emit(rCard, 'click', { target: { closest: () => null } });
  assert.match(hReset.getHtml(), /点击后直出受阻摘要/, 'card click must clear freeze ledger and reveal latest result immediately');
  assert.doesNotMatch(hReset.getHtml(), /is-flow-|is-merge-result-reveal/);

  const hRm = await createV546FlowHarness({ reducedMotion: true });
  hRm.advanceNow(500);
  await hRm.pushNodes([
    {
      id: 'p_flow',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '10:00:00',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
        { id: 'br_rm_ok', lane: 'subagent', providerLabel: 'RM · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 0.4, briefSummary: '减动效直出' }
      ]
    },
    { id: 'p_rm_next', kind: 'planner', stepIndex: 2, timestamp: '10:00:05', hasRealText: true, conclusion: '减动效主轴节点', branches: [] }
  ], 'v547-rm');
  assert.doesNotMatch(hRm.getHtml(), /is-flow-|is-node-choreo|is-merge-choreo|is-merge-result-reveal/);
  assert.equal(hRm.collectNodes({ children: hRm.svgChildren }, (n) => n.classList?.contains('svg-flow-fade') || n.attrs?.['data-flow-anim'] === '1').length, 0);
});

test('V5.4.8 gentle scroll easing, choreoBatchId=0 rAF glide, reveal scroll 480-650ms, breathing handoffs, and optical radial pulse', async () => {
  // 1. Styles CSS breathing handoff delays & dynamic offset variables alignment
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  assert.match(stylesCss, /\.branch-item\.is-flow-dispatch-run\s+\.branch-card[\s\S]*?calc\(var\(--card-offset,\s*1550ms\)\s*-\s*var\(--flow-elapsed,\s*0ms\)\)/);
  assert.match(stylesCss, /\.branch-item\.is-flow-fast-roundtrip\s+\.branch-card[\s\S]*?calc\(var\(--card-offset,\s*2550ms\)\s*-\s*var\(--flow-elapsed,\s*0ms\)\)/);
  assert.match(stylesCss, /\.branch-item\.is-flow-dispatch-blocked\s+\.branch-card[\s\S]*?calc\(var\(--card-offset,\s*1350ms\)\s*-\s*var\(--flow-elapsed,\s*0ms\)\)/);
  assert.match(stylesCss, /\.tl-main-row\.is-node-choreo\s+\.main-card[\s\S]*?calc\(var\(--card-offset,\s*1360ms\)\s*-\s*var\(--flow-elapsed,\s*0ms\)\)/);
  assert.match(stylesCss, /\.branch-item\.is-merge-result-reveal[\s\S]*?var\(--reveal-offset,\s*0ms\)\s*-\s*var\(--reveal-elapsed,\s*var\(--flow-elapsed,\s*0ms\)\)/);

  // 2. choreoBatchId === 0 incremental height growth & choreoRevealTimer 480-650ms growth both use rAF glide, while jumpLatestBtn keeps native scrollTo('smooth')
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  let fakeNow = 1700000000000;
  class FakeDate extends Date {
    static now() { return fakeNow; }
  }
  let asyncRaf = false;
  let nextRafId = 1;
  const rafQueue = new Map();
  let nextTimeoutId = 1;
  const pendingTimeouts = new Map();
  const fakeSetTimeout = (fn, ms = 0) => {
    const id = nextTimeoutId++;
    pendingTimeouts.set(id, { id, fn, runAt: fakeNow + Math.max(0, Number(ms) || 0) });
    return id;
  };
  const fakeClearTimeout = (id) => { pendingTimeouts.delete(id); };
  const runDueTimeouts = () => {
    let safety = 20;
    while (safety-- > 0) {
      const due = [...pendingTimeouts.values()].filter((t) => t.runAt <= fakeNow).sort((a, b) => a.runAt - b.runAt || a.id - b.id);
      if (due.length === 0) break;
      for (const t of due) {
        if (pendingTimeouts.delete(t.id)) t.fn();
      }
    }
  };

  const ids = new Map();
  const makeNode = (id = '', initialClasses = []) => {
    const cls = new Set(initialClasses);
    const listeners = new Map();
    const styleProps = new Map();
    return {
      id, value: '', textContent: '', innerHTML: '', title: '', checked: false, dataset: {},
      style: { setProperty: (k, v) => styleProps.set(k, String(v)), removeProperty: (k) => styleProps.delete(k), getPropertyValue: (k) => styleProps.get(k) || '' },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => (force === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (force ? cls.add(c) : cls.delete(c))),
        contains: (c) => cls.has(c)
      },
      setAttribute() {}, getAttribute: () => null,
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      _listeners: listeners, querySelectorAll: () => [], querySelector: () => null, contains: () => false, isConnected: true
    };
  };
  for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const clsM = m[0].match(/\bclass="([^"]*)"/);
    ids.set(m[1], makeNode(m[1], clsM ? clsM[1].split(/\s+/).filter(Boolean) : []));
  }
  const timelineScroll = ids.get('timelineScroll');
  const timelineCanvas = ids.get('timelineCanvas');
  timelineScroll.scrollTop = 0;
  timelineScroll.clientHeight = 300;
  timelineScroll.clientWidth = 320;
  let computedScrollHeight = 800;
  Object.defineProperty(timelineScroll, 'scrollHeight', {
    get: () => computedScrollHeight,
    set: (v) => { computedScrollHeight = Number(v) || 0; }
  });
  const scrollToCalls = [];
  timelineScroll.scrollTo = (opts) => {
    const top = Number(opts?.top ?? 0);
    scrollToCalls.push({ top, behavior: opts?.behavior || 'auto' });
    timelineScroll.scrollTop = top;
  };
  let canvasHtml = '';
  Object.defineProperty(timelineCanvas, 'innerHTML', {
    get: () => canvasHtml,
    set: (html) => {
      canvasHtml = String(html || '');
      if (canvasHtml.includes('is-merge-result-reveal')) {
        computedScrollHeight = 1120;
      } else if (canvasHtml.includes('增量文本变长')) {
        computedScrollHeight = 1000;
      } else if (canvasHtml.includes('tl-row')) {
        computedScrollHeight = 800;
      }
    }
  });

  let currentEtag = 'W/"v548-0"';
  let currentNodes = [
    {
      id: 'p_v548',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '10:00:00',
      hasRealText: true,
      conclusion: '初始结论',
      branches: [
        { id: 'br_v548', lane: 'subagent', providerLabel: 'Worker · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '运行中' }
      ]
    }
  ];
  const timers = [];
  const winListeners = new Map();
  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeNode('body'), visibilityState: 'visible', activeElement: null,
    currentScript: { src: 'http://127.0.0.1:4199/app.js' },
    baseURI: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_v548_111111',
    getElementById: (id) => ids.get(id) || makeNode(id),
    querySelector: (sel) => (sel === 'meta[name="agy-sidecar-token"]' ? { content: 'tok-v548' } : null),
    querySelectorAll: () => [], addEventListener: () => {}, removeEventListener: () => {}
  };
  const mockWin = {
    innerWidth: 320,
    location: { origin: 'http://127.0.0.1:4199', protocol: 'http:', search: '?drawer=1&conversationId=conv_v548_111111', href: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_v548_111111' },
    parent: { postMessage: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    matchMedia: (q) => ({ matches: /prefers-reduced-motion/i.test(String(q || '')) ? false : true, addEventListener: () => {} }),
    addEventListener: (t, fn) => { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    requestAnimationFrame: (cb) => {
      if (!asyncRaf) { cb(); return nextRafId++; }
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    setInterval: (fn, ms) => { const entry = { id: timers.length + 1, fn, ms }; timers.push(entry); return entry.id; },
    clearInterval: () => {},
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: { conversations: [] },
    fetch: async (rawUrl) => {
      const u = new URL(rawUrl, 'http://127.0.0.1:4199');
      if (u.pathname === '/api/health') return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
      if (u.pathname === '/api/conversations') {
        return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ conversations: [{ id: 'conv_v548_111111', title: 'V548滚动测试', lanes: ['subagent'] }], activeHint: { id: 'conv_v548_111111', updatedAt: fakeNow } }) };
      }
      if (u.pathname === '/api/timeline') {
        return { ok: true, status: 200, headers: { get: () => currentEtag }, json: async () => ({ timeline: { id: 'conv_v548_111111', title: 'V548滚动测试', summary: { rounds: 1 }, lineage: [], nodes: currentNodes } }) };
      }
      return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
    }
  };
  mockWin.window = mockWin;
  mockWin.globalThis = mockWin;
  vm.runInNewContext(appJs, {
    ...mockWin, document: mockDoc, URL, URLSearchParams, Date: FakeDate, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map, Promise
  }, { filename: path.join(ROOT_DIR, 'app.js') });
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(timelineScroll.scrollTop, 500);
  asyncRaf = true;
  const flushRafFrame = () => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb();
  };

  // Poll content growth on existing node (choreoBatchId === 0): must glide via rAF without calling native scrollTo
  currentEtag = 'W/"v548-1"';
  currentNodes = [{ ...currentNodes[0], conclusion: '增量文本变长导致内容增高但无新节点或新分支' }];
  await timers.at(-1).fn();
  assert.equal(scrollToCalls.length, 0, 'choreoBatchId=0 poll growth must use rAF rather than native scrollTo');
  assert.ok(rafQueue.size > 0);
  flushRafFrame();
  assert.equal(timelineScroll.scrollTop, 500, 'frame 0 must lock at 500');
  fakeNow += 475;
  flushRafFrame();
  assert.equal(timelineScroll.scrollTop, 600, 'choreoBatchId=0 glide at 50% (475ms/950ms) must reach midpoint 600');
  fakeNow += 475;
  flushRafFrame();
  assert.equal(timelineScroll.scrollTop, 700, 'choreoBatchId=0 glide must finish at 700 by 950ms');

  // Reveal timer growth (480-650ms rAF glide): running -> blocked triggers 260ms freeze then reveal expands scrollHeight 1000 -> 1120 (delta 120 -> ~612ms)
  currentEtag = 'W/"v548-2"';
  currentNodes = [{
    ...currentNodes[0],
    branches: [{ id: 'br_v548', lane: 'subagent', providerLabel: 'Worker · Flash', modeTag: 'invoke_subagent', status: 'blocked', statusLabel: '受阻', durationSec: 2, briefSummary: '揭示后扩展受阻说明', followUpSummary: '揭示后扩展交付' }]
  }];
  await timers.at(-1).fn();
  // Still frozen until 260ms -> scrollHeight still 1000
  assert.equal(computedScrollHeight, 1000);
  fakeNow += 300;
  runDueTimeouts();
  assert.equal(computedScrollHeight, 1120);
  assert.equal(scrollToCalls.length, 0, 'choreoRevealTimer growth must use rAF rather than native scrollTo');
  flushRafFrame();
  assert.equal(timelineScroll.scrollTop, 700, 'reveal frame 0 must lock at 700');
  fakeNow += 200;
  flushRafFrame();
  assert.ok(timelineScroll.scrollTop > 700 && timelineScroll.scrollTop < 820, `reveal glide must remain mid-flight at 200ms (got ${timelineScroll.scrollTop})`);
  fakeNow += 450;
  flushRafFrame();
  assert.equal(timelineScroll.scrollTop, 820, 'reveal glide must finish by 650ms at 820');

  // Clicking jumpLatestBtn manually still calls native scrollTo({ behavior: 'smooth' })
  asyncRaf = false;
  timelineScroll.scrollTop = 100;
  for (const fn of timelineScroll._listeners.get('wheel') || []) fn({ deltaY: -100 });
  for (const fn of timelineScroll._listeners.get('scroll') || []) fn();
  for (const fn of ids.get('jumpLatestBtn')._listeners.get('click') || []) fn();
  assert.equal(scrollToCalls.length, 1);
  assert.deepEqual(scrollToCalls[0], { top: 820, behavior: 'smooth' });

  // 3. Continuous redraw phase continuity for --ag-ring-delay (1350ms cycle) across branch & active planner with zero feGaussianBlur
  {
    const hPhase = await createV546FlowHarness({
      initialNodes: [
        {
          id: 'p_phase',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          hasRealText: true,
          conclusion: '主控相位连续性校验',
          branches: [
            { id: 'br_phase', lane: 'subagent', providerLabel: 'Phase · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '初始运行' }
          ]
        }
      ]
    });
    const parseRingDelayMs = (html, rowAttr) => {
      const m = html.match(new RegExp(`<div\\s+class="tl-row[^>]*${rowAttr}[^>]*style="([^"]*)"`));
      assert.ok(m, `row ${rowAttr} must exist with style`);
      const dm = m[1].match(/--ag-ring-delay:\s*([-\d.]+)ms/);
      assert.ok(dm, `row ${rowAttr} must set --ag-ring-delay (got ${m[1]})`);
      return parseFloat(dm[1]);
    };
    const plannerBlock = hPhase.getHtml().match(/data-row-id="p_phase"[\s\S]*?tl-fork-row/)?.[0] || '';
    assert.match(plannerBlock, /is-running-avatar/, 'active planner must render native running ring');
    parseRingDelayMs(hPhase.getHtml(), 'data-row-id="p_phase"');
    const brDelay0 = parseRingDelayMs(hPhase.getHtml(), 'data-branch-id="br_phase"');
    assert.ok(brDelay0 <= 0 && brDelay0 >= -1350);

    hPhase.advanceNow(300);
    await hPhase.pushBranches([
      { id: 'br_phase', lane: 'subagent', providerLabel: 'Phase · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '增量重绘 300ms' }
    ], 'v549-phase-1');
    const brDelay1 = parseRingDelayMs(hPhase.getHtml(), 'data-branch-id="br_phase"');
    assert.equal(brDelay1, brDelay0 === 0 ? -300 : brDelay0 - 300, 'branch ring delay must advance smoothly by -300ms instead of resetting to 0');

    hPhase.advanceNow(300);
    await hPhase.pushBranches([
      { id: 'br_phase', lane: 'subagent', providerLabel: 'Phase · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '增量重绘 600ms' }
    ], 'v549-phase-2');
    const brDelay2 = parseRingDelayMs(hPhase.getHtml(), 'data-branch-id="br_phase"');
    assert.equal(brDelay2, brDelay1 - 300, 'branch ring delay must keep advancing smoothly across redraws');

    const defsPhase = hPhase.svgChildren.find((c) => c.tag === 'defs');
    assert.equal(hPhase.collectNodes(defsPhase, (n) => n.tag === 'filter' || n.tag === 'feGaussianBlur').length, 0);
    assert.equal(hPhase.collectNodes({ children: hPhase.svgChildren }, (n) => n.classList?.contains('svg-running-pulse-glow') || n.classList?.contains('svg-running-pulse-beam') || n.classList?.contains('svg-running-tail') || n.classList?.contains('svg-running-elbow')).length, 0);
  }

  // 4. Cross-batch post-impact pause: new node arriving after impactAt (1200ms) but before pause end (1550ms) still waits remaining 250ms
  {
    const hCross = await createV546FlowHarness();
    hCross.advanceNow(500);
    await hCross.pushBranches([
      { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
      { id: 'br_cross', lane: 'subagent', providerLabel: 'Cross · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '跨批次归队' }
    ], 'v548-cross-1');
    hCross.advanceNow(2200);
    await hCross.pushNodes([
      {
        id: 'p_flow',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
          { id: 'br_cross', lane: 'subagent', providerLabel: 'Cross · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.2, briefSummary: '跨批次归队完成' }
        ]
      }
    ], 'v548-cross-2');
    const crossRipple = hCross.collectNodes({ children: hCross.svgChildren }, (n) => n.classList?.contains('svg-merge-impact-ripple'))[0];
    const crossImpactMs = parseFloat(crossRipple?.styles.get('--flow-delay') || 'NaN');
    assert.ok(Number.isFinite(crossImpactMs) && crossImpactMs >= 230, `cross-batch return must lock impactMs (got ${crossImpactMs})`);
    // Advance (impactMs + 100ms): 100ms AFTER impactAt, 250ms BEFORE pause end
    hCross.advanceNow(crossImpactMs + 100);
    await hCross.pushNodes([
      {
        id: 'p_flow',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' },
          { id: 'br_cross', lane: 'subagent', providerLabel: 'Cross · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.2, briefSummary: '跨批次归队完成' }
        ]
      },
      {
        id: 'p_after_impact',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '10:00:05',
        hasRealText: true,
        conclusion: '冲击后停顿窗口内到达的新主节点',
        branches: []
      }
    ], 'v548-cross-3');
    const crossNode = hCross.getChoreoNodes().find((n) => n.dataset.choreoType === 'node' && n.dataset.choreoId === 'p_after_impact');
    assert.ok(crossNode, 'p_after_impact must enter choreo ledger');
    assert.equal(crossNode.style.getPropertyValue('--flow-elapsed'), '-60ms', 'cross-batch node arriving 100ms after impact must still wait remaining 60ms of 160ms post-impact pause');
  }
});

test('V5.4.9 visual unification: arrow-free mirrored gradients, solid purple spine dots, dual-layer optical heads, prework non-inversion & late-reveal, and running-wave waitAck folding', async () => {
  // 1. Arrow-free SVG + mirrored dispatch/return gradients + solid purple spine dots + uniform optical head sizes (drawer & wide) + standalone dispatch-blocked defs fallback
  {
    const hD = await createV546FlowHarness();
    hD.advanceNow(500);
    await hD.pushBranches([
      { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成' },
      { id: 'br_uni', lane: 'subagent', providerLabel: 'Uni · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '统一视觉去程' }
    ], 'v549-uni-1');

    assert.equal(hD.collectNodes({ children: hD.svgChildren }, (n) => n.tag === 'polygon' || n.tag === 'polyline').length, 0);
    const defsD = hD.svgChildren.find((c) => c.tag === 'defs');
    const getGradStops = (defsNode, strokeVal) => {
      const m = String(strokeVal || '').match(/^url\(#([^)]+)\)$/);
      if (!m) return [];
      const grad = hD.collectNodes(defsNode, (n) => n.tag === 'linearGradient' && n.attrs?.id === m[1])[0];
      return (grad?.children || []).map((s) => s.attrs?.['stop-color']);
    };
    const strokeGroupD = hD.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const uniCurveDispatch = hD.collectNodes(strokeGroupD, (n) => n.attrs?.['data-branch-id'] === 'br_uni').flatMap((g) => g.children)[0];
    const dispatchStops = getGradStops(defsD, uniCurveDispatch?.attrs?.stroke);
    assert.equal(dispatchStops[0], 'var(--spine-grad-mid, #6366f1)');
    assert.equal(dispatchStops.at(-1), 'var(--subagent-lane-1)');

    const dDispatchAnchors = hD.collectNodes(
      hD.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
      (n) => n.attrs?.['data-branch-id'] === 'br_uni'
    ).flatMap((g) => g.children);
    assert.equal(dDispatchAnchors.find((n) => n.classList?.contains('svg-flow-head-aura'))?.attrs?.r, '6');
    assert.equal(dDispatchAnchors.find((n) => n.classList?.contains('svg-flow-head-core'))?.attrs?.r, '2.4');

    hD.advanceNow(2200);
    await hD.pushBranches([
      { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成' },
      { id: 'br_uni', lane: 'subagent', providerLabel: 'Uni · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.2, briefSummary: '统一视觉回程' }
    ], 'v549-uni-2');
    const defsD2 = hD.svgChildren.find((c) => c.tag === 'defs');
    const strokeGroupD2 = hD.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const uniCurvesRet = hD.collectNodes(strokeGroupD2, (n) => n.attrs?.['data-branch-id'] === 'br_uni').flatMap((g) => g.children);
    assert.equal(uniCurvesRet.length, 2);
    const returnStops = getGradStops(defsD2, uniCurvesRet[1]?.attrs?.stroke);
    assert.equal(returnStops[0], 'var(--subagent-lane-1)', 'return S-curve gradient must start with branch color');
    assert.equal(returnStops.at(-1), 'var(--spine-grad-mid, #6366f1)', 'return S-curve gradient must mirror dispatch back to spine purple');

    const dRetAnchors = hD.collectNodes(
      hD.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
      (n) => n.attrs?.['data-branch-id'] === 'br_uni'
    ).flatMap((g) => g.children);
    assert.equal(dRetAnchors.find((n) => n.classList?.contains('svg-flow-head-aura'))?.attrs?.r, '6', 'drawer return aura r must match dispatch r=6');
    assert.equal(dRetAnchors.find((n) => n.classList?.contains('svg-flow-head-core'))?.attrs?.r, '2.4', 'drawer return core r must match dispatch r=2.4');
    const forkDotsD = hD.collectNodes({ children: hD.svgChildren }, (n) => n.classList?.contains('svg-fork-dot'));
    const mergeDotsD = hD.collectNodes({ children: hD.svgChildren }, (n) => n.classList?.contains('svg-merge-dot'));
    assert.ok(forkDotsD.length >= 1 && mergeDotsD.length >= 1);
    assert.ok([...forkDotsD, ...mergeDotsD].every((d) => d.attrs?.r === '3.5' && d.attrs?.fill === 'var(--spine-grad-mid, #6366f1)'));

    // Wide mode optical head sizes (r=8 / r=3.2) + active fork ring delay
    const hW = await createV546FlowHarness({ isDrawer: false, innerWidth: 1280 });
    hW.advanceNow(500);
    await hW.pushBranches([
      { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成' },
      { id: 'br_w_run', lane: 'subagent', providerLabel: 'Wide · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '宽屏运行中' }
    ], 'v549-wide-1');
    const wAnchors = hW.collectNodes(
      hW.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
      (n) => n.attrs?.['data-branch-id'] === 'br_w_run'
    ).flatMap((g) => g.children);
    assert.equal(wAnchors.find((n) => n.classList?.contains('svg-flow-head-aura'))?.attrs?.r, '8');
    assert.equal(wAnchors.find((n) => n.classList?.contains('svg-flow-head-core'))?.attrs?.r, '3.2');
    assert.doesNotMatch(hW.getHtml(), /tl-fork-row[^>]*style="[^"]*--ag-ring-delay:/, 'V5.5.1 mixed wave with completed branch must NOT spin old fork row');
    assert.match(hW.getHtml(), /data-branch-id="br_w_run"[\s\S]*?--ag-ring-delay:1050ms;[\s\S]*?is-running-avatar/);

    // Standalone dispatch-blocked frame must still emit radialGradient defs for flow head
    const hBlk = await createV546FlowHarness();
    hBlk.advanceNow(500);
    await hBlk.pushBranches([
      { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成' },
      { id: 'br_blk_only', lane: 'subagent', providerLabel: 'Blk · Flash', modeTag: 'invoke_subagent', status: 'blocked', statusLabel: '受阻', durationSec: 0.2, briefSummary: '独立受阻分支' }
    ], 'v549-blk-defs');
    const defsBlk = hBlk.svgChildren.find((c) => c.tag === 'defs');
    assert.equal(hBlk.collectNodes(defsBlk, (n) => n.tag === 'radialGradient' && n.attrs?.id === 'agy-flow-head-core-grad').length, 1);
    const blkAura = hBlk.collectNodes(
      hBlk.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
      (n) => n.attrs?.['data-branch-id'] === 'br_blk_only'
    ).flatMap((g) => g.children).find((n) => n.classList?.contains('svg-flow-head-aura'));
    assert.match(blkAura?.attrs?.fill || '', /^url\(#agy-flow-head-aura-/);
  }

  // 2. Prework non-inversion (preworkForkLeadMs: 1420 >= nodeCardOffsetMs: 1360) & forkOnlyLeadMs: 560
  {
    const hInv = await createV546FlowHarness({
      initialNodes: [
        { id: 'u0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '测试主轴与前序不倒挂' }
      ]
    });
    hInv.advanceNow(500);
    await hInv.pushNodes([
      { id: 'u0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '测试主轴与前序不倒挂' },
      {
        id: 'p_pre',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '10:00:02',
        hasRealText: true,
        conclusion: '先阅读代码再并行派发',
        branches: [
          { id: 'br_pre', lane: 'subagent', providerLabel: 'Pre · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '前序等待后分叉' }
        ]
      }
    ], 'v549-pre-1');
    assert.match(hInv.getHtml(), /tl-main-row[^"]*is-node-choreo"[^>]*data-row-role="prework"[^>]*data-row-id="p_pre"[^>]*style="[^"]*--flow-elapsed:0ms;/);
    assert.match(hInv.getHtml(), /tl-fork-row is-node-choreo is-fork-choreo"[\s\S]*?data-row-id="p_pre"[^>]*style="[^"]*--fork-reveal-offset:1420ms;--flow-elapsed:0ms;/);
    assert.match(hInv.getHtml(), /data-branch-id="br_pre"[^>]*style="[^"]*--flow-elapsed:-1420ms;--ag-ring-delay:2470ms;/);

    hInv.advanceNow(5000);
    await hInv.pushNodes([
      { id: 'u0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '测试主轴与前序不倒挂' },
      {
        id: 'p_pre',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '10:00:02',
        hasRealText: true,
        conclusion: '先阅读代码再并行派发',
        branches: [
          { id: 'br_pre', lane: 'subagent', providerLabel: 'Pre · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '前序等待后分叉' }
        ]
      },
      {
        id: 'p_fork_only',
        kind: 'planner',
        stepIndex: 3,
        timestamp: '10:00:07',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_fo', lane: 'subagent', providerLabel: 'FO · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '纯分叉分支' }
        ]
      }
    ], 'v549-fo-1');
    assert.doesNotMatch(hInv.getHtml(), /data-row-role="prework"[^>]*data-row-id="p_fork_only"/);
    assert.match(hInv.getHtml(), /tl-fork-row is-node-choreo is-fork-choreo"[\s\S]*?data-row-id="p_fork_only"[^>]*style="[^"]*--fork-reveal-offset:550ms;--flow-elapsed:0ms;/);
    assert.match(hInv.getHtml(), /data-branch-id="br_fo"[^>]*style="[^"]*--flow-elapsed:-560ms;--ag-ring-delay:1610ms;/);
  }

  // 3. Streaming hasRealText: false -> true emits is-prework-late-reveal without blinking existing fork; standalone planner skips prework-late
  {
    const hLate = await createV546FlowHarness({
      initialNodes: [
        {
          id: 'p_solo',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          hasRealText: false,
          conclusion: '',
          branches: []
        },
        {
          id: 'p_stream',
          kind: 'planner',
          stepIndex: 2,
          timestamp: '10:00:02',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            { id: 'br_stream', lane: 'subagent', providerLabel: 'Stream · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '流式运行中' }
          ]
        }
      ]
    });
    hLate.advanceNow(500);
    await hLate.pushNodes([
      {
        id: 'p_solo',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: true,
        conclusion: '无分支独立节点补字',
        branches: []
      },
      {
        id: 'p_stream',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '10:00:02',
        hasRealText: true,
        conclusion: '已补充主控流式分析结论',
        branches: [
          { id: 'br_stream', lane: 'subagent', providerLabel: 'Stream · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '流式运行中' }
        ]
      }
    ], 'v549-late-1');

    const soloRowM = hLate.getHtml().match(/<div\s+class="([^"]*)"[^>]*data-row-id="p_solo"[^>]*>/);
    assert.ok(soloRowM);
    assert.doesNotMatch(soloRowM[1], /is-prework-late-reveal|is-node-choreo/, 'standalone branchless node must not enter prework-late ledger');

    const preRowM = hLate.getHtml().match(/<div\s+class="([^"]*)"[^>]*data-row-role="prework"[^>]*data-row-id="p_stream"[^>]*>/);
    assert.ok(preRowM, 'streaming hasRealText:false->true must materialize prework row');
    assert.match(preRowM[1], /\bis-prework-late-reveal\b/);
    assert.doesNotMatch(preRowM[1], /\bis-node-choreo\b/);

    const forkRowM = hLate.getHtml().match(/<div\s+class="([^"]*)"[^>]*data-row-type="fork"[^>]*data-row-id="p_stream"[^>]*>/);
    assert.ok(forkRowM);
    assert.doesNotMatch(forkRowM[1], /is-node-choreo|is-fork-choreo|is-newly-added/, 'existing fork row must never re-hide or blink');

    const forkDots = hLate.collectNodes(
      hLate.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
      (n) => n.classList?.contains('svg-fork-dot')
    );
    assert.equal(forkDots.length, 1);
    assert.ok(!forkDots[0].classList?.contains('svg-flow-pop'), 'existing fork dot must not replay pop animation');
    const spineSegs = hLate.collectNodes(
      hLate.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer'),
      (n) => n.classList?.contains('svg-spine-seg')
    );
    assert.equal(hLate.collectNodes({ children: spineSegs }, (n) => n.classList?.contains('svg-flow-draw')).length, 0, 'spine segment into existing fork must not re-draw');

    // In-flight (300ms < 550ms) streaming hasRealText:false->true on newly added fork-only node must preserve original fork choreography
    const hMid = await createV546FlowHarness({
      initialNodes: [
        { id: 'u_mid', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '测试在途流式补字' }
      ]
    });
    hMid.advanceNow(500);
    await hMid.pushNodes([
      { id: 'u_mid', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '测试在途流式补字' },
      {
        id: 'p_mid',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '10:00:01',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_mid_run', lane: 'subagent', providerLabel: 'Mid · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '在途运行中' }
        ]
      }
    ], 'v549-mid-1');
    const forkInitNode = hMid.getChoreoNodes().find((n) => n.dataset.choreoType === 'node' && n.dataset.choreoId === 'p_mid');
    const lockedForkDurMs = parseFloat(forkInitNode?.style.getPropertyValue('--fork-reveal-offset') || 'NaN');
    assert.ok(Number.isFinite(lockedForkDurMs) && lockedForkDurMs >= 280, `p_mid fork must lock physical duration (got ${lockedForkDurMs})`);
    hMid.advanceNow(300);
    await hMid.pushNodes([
      { id: 'u_mid', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '测试在途流式补字' },
      {
        id: 'p_mid',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '10:00:01',
        hasRealText: true,
        conclusion: '在途补入前序分析正文',
        branches: [
          { id: 'br_mid_run', lane: 'subagent', providerLabel: 'Mid · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '在途运行中' }
        ]
      }
    ], 'v549-mid-2');
    assert.match(
      hMid.getHtml(),
      /tl-main-row[^"]*is-prework-late-reveal"[^>]*data-row-role="prework"[^>]*data-row-id="p_mid"[^>]*data-choreo-type="prework-late"[^>]*style="[^"]*--flow-elapsed:0ms;/,
      'in-flight streaming prework must enter via separate prework-late ledger'
    );
    assert.match(
      hMid.getHtml(),
      new RegExp(`tl-fork-row is-node-choreo is-fork-choreo"[\\s\\S]*?data-row-id="p_mid"[^>]*style="[^"]*--fork-reveal-offset:${lockedForkDurMs}ms;--flow-elapsed:300ms;`),
      `in-flight streaming prework must preserve original ${lockedForkDurMs}ms fork choreography at 300ms elapsed`
    );
    const midForkDot = hMid.collectNodes(
      hMid.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
      (n) => n.classList?.contains('svg-fork-dot')
    )[0];
    assert.ok(midForkDot?.classList?.contains('svg-flow-pop'), 'in-flight fork dot must keep pop animation');
    assert.equal(midForkDot.styles.get('--flow-delay'), `${lockedForkDurMs - 300}ms`, 'in-flight fork dot must preserve forkDur - 300ms delay');
    const midSpineDraws = hMid.collectNodes(
      hMid.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer'),
      (n) => n.classList?.contains('svg-flow-draw')
    );
    assert.equal(midSpineDraws.length, 1, 'only original fork spine segment must continue drawing while new prework segment stays static');
    assert.equal(midSpineDraws[0].styles.get('--draw-dur'), `${lockedForkDurMs}ms`);
    assert.equal(midSpineDraws[0].styles.get('--draw-delay'), '-300ms');
  }

  // 4. parser.mjs running-wave waitAck folding & substantive / failure / >100-char / post-settled guards
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-v549-waitack-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const convMain = 'conv_waitack_v549';
      const subRun = 'conv_sub_running_waitack';
      const subDone = 'conv_sub_done_waitack';
      for (const cid of [convMain, subRun, subDone]) {
        fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
      }
      fs.writeFileSync(
        path.join(brainDir, subRun, '.system_generated', 'logs', 'transcript.jsonl'),
        JSON.stringify({ type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T14:00:02+08:00', content: '执行中' }) + '\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(brainDir, subDone, '.system_generated', 'logs', 'transcript.jsonl'),
        JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 0, created_at: '2026-12-17T14:01:02+08:00', content: '已完成' }) + '\n',
        'utf8'
      );
      const longKeepText = `收到，${'补充说明内容'.repeat(22)}`;
      assert.ok(longKeepText.length > 100);
      fs.writeFileSync(
        path.join(brainDir, convMain, '.system_generated', 'logs', 'transcript.jsonl'),
        [
          { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-17T14:00:00+08:00', content: '测试运行中异步波等待短句折叠' },
          {
            type: 'PLANNER_RESPONSE',
            step_index: 1,
            created_at: '2026-12-17T14:00:01+08:00',
            model: 'gemini-4-neon',
            content: '开始并行派发调研。',
            tool_calls: [{ id: 'tc_wait_1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Wait Scout', Prompt: 'inspect' } }]
          },
          { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-17T14:00:02+08:00', content: `{"conversationId": "${subRun}"}` },
          { type: 'PLANNER_RESPONSE', step_index: 3, created_at: '2026-12-17T14:00:04+08:00', model: 'gemini-4-neon', content: '已并行派发调研，正在后台执行中，完成后我会立即汇总。' },
          { type: 'PLANNER_RESPONSE', step_index: 4, created_at: '2026-12-17T14:00:05+08:00', model: 'gemini-4-neon', content: '已收到子代理回执，正在后台执行中。' },
          { type: 'PLANNER_RESPONSE', step_index: 5, created_at: '2026-12-17T14:00:06+08:00', model: 'gemini-4-neon', content: '已收到测试失败结果' },
          { type: 'PLANNER_RESPONSE', step_index: 6, created_at: '2026-12-17T14:00:07+08:00', model: 'gemini-4-neon', content: '已收到后台异常超时报错' },
          { type: 'PLANNER_RESPONSE', step_index: 7, created_at: '2026-12-17T14:00:07+08:00', model: 'gemini-4-neon', content: '已收到HTTP500回复' },
          { type: 'PLANNER_RESPONSE', step_index: 8, created_at: '2026-12-17T14:00:07+08:00', model: 'gemini-4-neon', content: '等待用户确认是否上线' },
          { type: 'PLANNER_RESPONSE', step_index: 9, created_at: '2026-12-17T14:00:07+08:00', model: 'gemini-4-neon', content: '当前是否继续等待？' },
          { type: 'PLANNER_RESPONSE', step_index: 10, created_at: '2026-12-17T14:00:08+08:00', model: 'gemini-4-neon', content: '排查出 2 处根因：状态机未重置且索引缺失。' },
          { type: 'PLANNER_RESPONSE', step_index: 11, created_at: '2026-12-17T14:00:09+08:00', model: 'gemini-4-neon', content: longKeepText },
          { type: 'USER_INPUT', step_index: 12, created_at: '2026-12-17T14:01:00+08:00', content: '第二轮已收口负向守卫' },
          {
            type: 'PLANNER_RESPONSE',
            step_index: 13,
            created_at: '2026-12-17T14:01:01+08:00',
            model: 'gemini-4-neon',
            content: '派发收口验证。',
            tool_calls: [{ id: 'tc_done_1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Done Scout', Prompt: 'verify' } }]
          },
          { type: 'GENERIC', step_index: 14, status: 'DONE', created_at: '2026-12-17T14:01:02+08:00', content: `{"conversationId": "${subDone}"}` },
          { type: 'SYSTEM_MESSAGE', step_index: 15, created_at: '2026-12-17T14:01:05+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-17T14:01:05+08:00 sender=${subDone} content=已完成\n</SYSTEM_MESSAGE>` },
          { type: 'PLANNER_RESPONSE', step_index: 16, created_at: '2026-12-17T14:01:07+08:00', model: 'gemini-4-neon', content: '正在后台执行中' }
        ].map((o) => JSON.stringify(o)).join('\n') + '\n',
        'utf8'
      );

      const tl = parseConversationTimeline(convMain, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map()
      });
      const plannerTexts = tl.nodes.filter((n) => n.kind === 'planner').map((n) => n.conclusion);
      assert.ok(!plannerTexts.some((t) => t.includes('已并行派发调研，正在后台执行中')), 'passive wait clause after running async wave must fold into waitAck');
      assert.ok(!plannerTexts.some((t) => t.includes('已收到子代理回执')), 'pure subagent ack clause must fold into waitAck');
      assert.ok(plannerTexts.some((t) => t === '已收到测试失败结果'), 'failure result notice must NOT be swallowed by waitAck');
      assert.ok(plannerTexts.some((t) => t === '已收到后台异常超时报错'), 'error/timeout notice must NOT be swallowed by waitAck');
      assert.ok(plannerTexts.some((t) => t === '已收到HTTP500回复'), 'HTTP 5xx notice must NOT be swallowed by waitAck');
      assert.ok(plannerTexts.some((t) => t === '等待用户确认是否上线'), 'user confirmation prompt must NOT be swallowed by waitAck');
      assert.ok(plannerTexts.some((t) => t === '当前是否继续等待？'), 'question prompt must NOT be swallowed by waitAck');
      assert.ok(plannerTexts.some((t) => t.includes('排查出 2 处根因')), 'substantive result must NOT be swallowed by waitAck');
      assert.ok(plannerTexts.some((t) => t.includes('补充说明内容')), '>100-char text must NOT be swallowed by waitAck');
      assert.ok(plannerTexts.some((t) => t === '正在后台执行中'), 'short text after all async waves settled without callback must NOT be swallowed');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }
});

test('V5.5.0 zero-freeze merge-return, physical linear flow engine, horizontal card wipe, 70%-blue outline ring, stable cache hash, and strict isHandoffBranch', async () => {
  // 1. CSS contract: soft-edge horizontal mask wipe (zero Y offset), mirror wide-mode planner wipe, zero-translateY merge fade, 70%-blue outline ring
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  assert.match(stylesCss, /@keyframes\s+cardSlideIn\s*\{[\s\S]*?mask-image:\s*linear-gradient\(to right[\s\S]*?mask-position:\s*100%\s+0;[\s\S]*?translate3d\(-4px,\s*0,\s*0\)[\s\S]*?mask-position:\s*0%\s+0;[\s\S]*?mask-image:\s*none;/);
  assert.match(stylesCss, /@keyframes\s+cardSlideInFromRight\s*\{[\s\S]*?mask-image:\s*linear-gradient\(to left[\s\S]*?mask-position:\s*0%\s+0;[\s\S]*?translate3d\(4px,\s*0,\s*0\)[\s\S]*?mask-position:\s*100%\s+0;[\s\S]*?mask-image:\s*none;/);
  assert.match(stylesCss, /@keyframes\s+cardRevealSlow\s*\{[\s\S]*?mask-image:\s*linear-gradient\(to right[\s\S]*?mask-position:\s*100%\s+0;[\s\S]*?translate3d\(-4px,\s*0,\s*0\)[\s\S]*?mask-position:\s*0%\s+0;[\s\S]*?mask-image:\s*none;/);
  assert.match(stylesCss, /@keyframes\s+cardRevealSlowFromRight\s*\{[\s\S]*?mask-image:\s*linear-gradient\(to left[\s\S]*?mask-position:\s*0%\s+0;[\s\S]*?translate3d\(4px,\s*0,\s*0\)[\s\S]*?mask-position:\s*100%\s+0;[\s\S]*?mask-image:\s*none;/);
  const revealSlowBlock = stylesCss.match(/@keyframes\s+cardRevealSlow\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.doesNotMatch(revealSlowBlock, /translate3d\([^,]+,\s*[1-9]/, 'cardRevealSlow must not have vertical Y offset');
  const mergeFadeBlock = stylesCss.match(/@keyframes\s+mergeResultFadeIn\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.doesNotMatch(mergeFadeBlock, /translateY/i, 'mergeResultFadeIn must not lift vertically');
  assert.match(stylesCss, /@media\s*\(min-width:\s*760px\)\s*\{[\s\S]*?body:not\(\.is-drawer-mode\)\s+\.wing-row\.is-newly-added\s+\.main-card[\s\S]*?cardSlideInFromRight/);
  assert.match(stylesCss, /\.svg-flow-draw\s*\{[\s\S]*?var\(--flow-ease,\s*linear\)/);
  const arriveExpandBlock = stylesCss.match(/@keyframes\s+flowHeadArriveExpand\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.doesNotMatch(arriveExpandBlock, /98%/, 'flowHeadArriveExpand must not jump ahead to 98% before 100%');
  assert.match(stylesCss, /#2a74e7\s+0%[\s\S]*?#6eb5f2\s+44%[\s\S]*?#ffffff\s+72\.5%,[\s\S]*?#1b4bb4\s+75%[\s\S]*?#2a74e7\s+100%/);
  assert.match(stylesCss, /\.rail-avatar\[data-brand="openai"\]\.is-running-avatar:not\(\.is-blocked-avatar\)/);

  // 2. Zero-freeze merge-return under scrollLeadMs > 0 (keeps content visible immediately without delayed re-render timer)
  {
    const hZero = await createV546FlowHarness({
      scrollable: true,
      initialNodes: [
        { id: 'u_z0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '滚动不闪白验证' },
        {
          id: 'p_flow',
          kind: 'planner',
          stepIndex: 2,
          timestamp: '10:00:02',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            { id: 'br_z', lane: 'subagent', providerLabel: 'Zero · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '运行中原卡片' }
          ]
        }
      ]
    });
    hZero.setAsyncRaf(true);
    hZero.advanceNow(2200);
    await hZero.pushNodes([
      { id: 'u_z0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '滚动不闪白验证' },
      {
        id: 'p_flow',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '10:00:02',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_z', lane: 'subagent', providerLabel: 'Zero · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '完成瞬间直出新摘要' }
        ]
      },
      { id: 'p_z_next', kind: 'planner', stepIndex: 3, timestamp: '10:00:05', hasRealText: true, conclusion: '撑开滚动高度的新主节点', branches: [] }
    ], 'v550-zero-scroll');
    hZero.stepRaf();
    const zRow = hZero.getChoreoNodes().find((n) => n.dataset.choreoType === 'branch' && n.dataset.choreoId === 'br_z');
    assert.ok(parseFloat(zRow?.style.getPropertyValue('--flow-elapsed') || '0') < 0, 'scroll lead must still delay SVG return line via negative --flow-elapsed');
    assert.match(hZero.getHtml(), /data-branch-id="br_z"[\s\S]*?完成瞬间直出新摘要/, 'final completed summary must render immediately without freeze');
    assert.match(hZero.getHtml(), /data-branch-id="br_z"[^>]*style="[^"]*--reveal-offset:0ms;--reveal-elapsed:0ms;/, 'merge-return card content must stay immediately visible during scroll lead');
    hZero.setAsyncRaf(false);
  }

  // 3. Physical linear flow engine (drawer & wide): longer path takes strictly longer duration than shorter path, resize preserves lock, wave tail aligns to max impact
  for (const modeCfg of [
    { isDrawer: true, innerWidth: 320, label: 'drawer' },
    { isDrawer: false, innerWidth: 1280, label: 'wide' }
  ]) {
    const hPhys = await createV546FlowHarness({
      isDrawer: modeCfg.isDrawer,
      innerWidth: modeCfg.innerWidth
    });
    hPhys.advanceNow(500);
    await hPhys.pushNodes([
      {
        id: 'p_phys',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_p0', lane: 'subagent', providerLabel: 'P0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '近轨运行（短去程）' },
          { id: 'br_p1', lane: 'subagent', providerLabel: 'P1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '中轨运行' },
          { id: 'br_p2', lane: 'subagent', providerLabel: 'P2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '远轨运行（长去程+长回程）' }
        ]
      }
    ], `v550-phys-entry-${modeCfg.label}`);
    const entryCurveGroup = hPhys.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const getEntryDur = (bid) => {
      const curveEl = hPhys.collectNodes(entryCurveGroup, (n) => n.attrs?.['data-branch-id'] === bid)
        .flatMap((g) => g.children)
        .find((n) => n.tag === 'path' && n.attrs?.['data-flow-anim'] === '1');
      assert.equal(curveEl?.styles.get('--flow-ease'), 'linear', `${modeCfg.label} entry ${bid} must use linear easing`);
      return parseFloat(curveEl?.styles.get('--draw-dur') || '0');
    };
    const entryShort = getEntryDur('br_p0');
    const entryLong = getEntryDur('br_p2');
    assert.ok(entryLong > entryShort, `${modeCfg.label}: longer entry path br_p2 (${entryLong}ms) must take strictly longer than shorter br_p0 (${entryShort}ms)`);

    hPhys.advanceNow(2300);
    await hPhys.pushNodes([
      {
        id: 'p_phys',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_p0', lane: 'subagent', providerLabel: 'P0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '近轨短回程' },
          { id: 'br_p1', lane: 'subagent', providerLabel: 'P1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.6, briefSummary: '中轨回程' },
          { id: 'br_p2', lane: 'subagent', providerLabel: 'P2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.7, briefSummary: '远轨长回程（直入收卷点）' }
        ]
      },
      { id: 'p_phys_next', kind: 'planner', stepIndex: 2, timestamp: '10:00:05', hasRealText: true, conclusion: '波尾后续主节点', branches: [] }
    ], `v550-phys-${modeCfg.label}`);

    const railLayer = hPhys.svgChildren.find((c) => c.attrs?.class === 'svg-rail-layer');
    const curveGroup = hPhys.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const getTotalRetDur = (bid) => {
      const lineDur = hPhys.collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === bid)
        .flatMap((g) => g.children)
        .filter((n) => n.tag === 'line' && n.attrs?.['data-flow-anim'] === '1')
        .reduce((acc, n) => acc + parseFloat(n.styles.get('--draw-dur') || '0'), 0);
      const curveEl = hPhys.collectNodes(curveGroup, (n) => n.attrs?.['data-branch-id'] === bid)
        .flatMap((g) => g.children)
        .find((n) => n.tag === 'path' && n.attrs?.['data-flow-anim'] === '1');
      assert.equal(curveEl?.styles.get('--flow-ease'), 'linear', `${modeCfg.label} ${bid} must use linear easing`);
      return lineDur + parseFloat(curveEl?.styles.get('--draw-dur') || '0');
    };
    const durLong = getTotalRetDur('br_p0');
    const durShort = getTotalRetDur('br_p2');
    assert.ok(durLong > durShort, `${modeCfg.label}: longer return path br_p0 (${durLong}ms) must take strictly longer than shorter br_p2 (${durShort}ms)`);

    const maxRippleDelay = Math.max(
      ...hPhys.collectNodes({ children: hPhys.svgChildren }, (n) => n.classList?.contains('svg-merge-impact-ripple'))
        .map((n) => parseFloat(n.styles.get('--flow-delay') || '0'))
    );
    const mergeBandNode = hPhys.getChoreoNodes().find((n) => n.dataset.choreoType === 'merge' && n.dataset.choreoId === 'p_phys');
    const nextMainNode = hPhys.getChoreoNodes().find((n) => n.dataset.choreoType === 'node' && n.dataset.choreoId === 'p_phys_next');
    assert.equal(parseFloat(mergeBandNode?.style.getPropertyValue('--flow-elapsed') || '0'), -(maxRippleDelay + 350));
    assert.equal(parseFloat(nextMainNode?.style.getPropertyValue('--flow-elapsed') || '0'), -(maxRippleDelay + 160));

    // Mid-animation resize locks duration and shifts delays by -120ms
    const lineLongBefore = hPhys.collectNodes(railLayer, (n) => n.attrs?.['data-branch-id'] === 'br_p0')
      .flatMap((g) => g.children)
      .find((n) => n.tag === 'line' && n.attrs?.['data-flow-anim'] === '1');
    const curveLongBefore = hPhys.collectNodes(curveGroup, (n) => n.attrs?.['data-branch-id'] === 'br_p0')
      .flatMap((g) => g.children)
      .find((n) => n.tag === 'path' && n.attrs?.['data-flow-anim'] === '1');
    const lineDelayBefore = parseFloat(lineLongBefore?.styles.get('--draw-delay') || '0');
    const curveDelayBefore = parseFloat(curveLongBefore?.styles.get('--draw-delay') || '0');
    hPhys.advanceNow(120);
    for (const fn of hPhys.winListeners.get('resize') || []) fn();
    const railLayerAfter = hPhys.svgChildren.find((c) => c.attrs?.class === 'svg-rail-layer');
    const curveGroupAfter = hPhys.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
    const lineLongAfter = hPhys.collectNodes(railLayerAfter, (n) => n.attrs?.['data-branch-id'] === 'br_p0')
      .flatMap((g) => g.children)
      .find((n) => n.tag === 'line' && n.attrs?.['data-flow-anim'] === '1');
    const curveLongAfter = hPhys.collectNodes(curveGroupAfter, (n) => n.attrs?.['data-branch-id'] === 'br_p0')
      .flatMap((g) => g.children)
      .find((n) => n.tag === 'path' && n.attrs?.['data-flow-anim'] === '1');
    const durLongAfter = (lineLongAfter ? parseFloat(lineLongAfter.styles.get('--draw-dur') || '0') : 0) + parseFloat(curveLongAfter?.styles.get('--draw-dur') || '0');
    assert.equal(durLongAfter, durLong, `${modeCfg.label}: resize must keep locked physical duration`);
    if (lineLongBefore) {
      assert.equal(parseFloat(lineLongAfter?.styles.get('--draw-delay') || '0'), lineDelayBefore - 120, `${modeCfg.label}: vertical return line must shift delay by -120ms`);
    }
    assert.equal(parseFloat(curveLongAfter?.styles.get('--draw-delay') || '0'), curveDelayBefore - 120, `${modeCfg.label}: return S-curve must shift delay by -120ms`);
  }

  // 4. Stable branch_interaction_v3 hash (followUpSummary arrival must not invalidate cache key)
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v550-hash-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const convMain = 'conv_hash_main_111111';
      const subId = 'conv_hash_sub_222222';
      fs.mkdirSync(path.join(brainDir, convMain, '.system_generated', 'logs'), { recursive: true });
      fs.mkdirSync(path.join(brainDir, subId, '.system_generated', 'logs'), { recursive: true });
      fs.writeFileSync(
        path.join(brainDir, subId, '.system_generated', 'logs', 'transcript.jsonl'),
        JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 0, created_at: '2026-12-18T01:00:02+08:00', content: '子任务已完成排查。' }) + '\n',
        'utf8'
      );
      const baseEvents = [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T01:00:00+08:00', content: '测试缓存键稳定性' },
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-18T01:00:01+08:00',
          model: 'gemini-4-neon',
          content: '派发调研子代理。',
          tool_calls: [{ id: 'tc_h1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout', Prompt: 'check hash stability' } }]
        },
        { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-18T01:00:02+08:00', content: `{"conversationId": "${subId}"}` },
        { type: 'SYSTEM_MESSAGE', step_index: 3, created_at: '2026-12-18T01:00:04+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-18T01:00:04+08:00 sender=${subId} content=子任务已完成排查。\n</SYSTEM_MESSAGE>` }
      ];
      fs.writeFileSync(
        path.join(brainDir, convMain, '.system_generated', 'logs', 'transcript.jsonl'),
        baseEvents.map((o) => JSON.stringify(o)).join('\n') + '\n',
        'utf8'
      );
      const tlBefore = parseConversationTimeline(convMain, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map()
      });
      const brBefore = tlBefore.nodes.flatMap((n) => n.branches || []).find(Boolean);
      assert.ok(brBefore?.interactionHash, 'completed branch must produce non-empty interactionHash');
      assert.equal(brBefore.followUpSummary, '');

      const withFollowUp = [
        ...baseEvents,
        { type: 'PLANNER_RESPONSE', step_index: 4, created_at: '2026-12-18T01:00:06+08:00', model: 'gemini-4-neon', content: '已根据结果修复两处核心问题并部署验证。' }
      ];
      fs.writeFileSync(
        path.join(brainDir, convMain, '.system_generated', 'logs', 'transcript.jsonl'),
        withFollowUp.map((o) => JSON.stringify(o)).join('\n') + '\n',
        'utf8'
      );
      const tlAfter = parseConversationTimeline(convMain, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map()
      });
      const brAfter = tlAfter.nodes.flatMap((n) => n.branches || []).find(Boolean);
      assert.ok(brAfter?.followUpSummary, 'followUpSummary must still be populated for UI');
      assert.equal(brAfter.interactionHash, brBefore.interactionHash, 'followUpSummary arrival must NOT alter interactionHash');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  // 5. Strict isHandoffBranch across both parser.mjs and app.js
  {
    const negativeCases = [
      ['invoke_subagent (research) · 第 1 轮', 'Handoff 交接调研员 · Flash'],
      ['invoke_subagent (self) · 第 1 轮', '热切审查员 · Pro'],
      ['send_message · 第 2 轮追问', '跨窗接力助手 · Flash'],
      ['swarm · worker-1', 'handoff-helper'],
      ['run_workflow', '交接流水线'],
      ['', 'Flash · 交接测试角色']
    ];
    const positiveCases = [
      ['handoff.py', '跨窗热切接力'],
      ['conv_handoff.py', '跨窗热切接力'],
      ['spawn_conv.py', '跨窗热切接力'],
      ['CreateConversation', '拉起新对话窗口'],
      ['handoff', '跨窗热切接力'],
      ['跨窗热切接力', 'handoff.py'],
      ['', 'handoff.py'],
      ['', '跨窗热切接力'],
      ['', '拉起新对话窗口']
    ];
    for (const [m, p] of negativeCases) {
      assert.equal(isHandoffBranch(m, p), false, `parser isHandoffBranch(${m}, ${p}) must be false`);
    }
    for (const [m, p] of positiveCases) {
      assert.equal(isHandoffBranch(m, p), true, `parser isHandoffBranch(${m}, ${p}) must be true`);
    }

    const falseSubTimeline = {
      id: 'conv_handoff_false_111111',
      title: '子代理防误判跨窗接力',
      summary: { rounds: 1, branches: 1 },
      lineage: [],
      nodes: [
        {
          id: 'p_hf',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            {
              id: 'br_false_sub',
              lane: 'subagent',
              providerLabel: '热切交接文案侦察 · Flash',
              modeTag: 'invoke_subagent (research) · 第 1 轮',
              status: 'ok',
              statusLabel: '已完成',
              durationSec: 2,
              briefSummary: '角色名含交接热切的普通子代理'
            },
            {
              id: 'br_true_handoff',
              lane: 'subagent',
              providerLabel: 'handoff.py',
              modeTag: '跨窗热切接力',
              status: 'ok',
              statusLabel: '已完成',
              durationSec: 1,
              briefSummary: '真实跨窗热切接力'
            }
          ]
        }
      ]
    };
    const hfBox = createAppTestSandbox({ isDrawer: true, innerWidth: 320, initialTimelines: [falseSubTimeline] });
    await new Promise((r) => setTimeout(r, 30));
    const hfHtml = hfBox.ids.get('timelineCanvas').innerHTML;
    const falseBlock = hfHtml.match(/data-branch-id="br_false_sub"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/)?.[0] || '';
    const trueBlock = hfHtml.match(/data-branch-id="br_true_handoff"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/)?.[0] || '';
    assert.doesNotMatch(falseBlock, /跨窗接力/, 'invoke_subagent with handoff keywords in role name must NOT render as 跨窗接力');
    assert.match(trueBlock, /跨窗接力/, 'real handoff.py branch must render as 跨窗接力');
  }
});

test('V5.5.1 continuous choreography mutex, 3-step shift, zero air tail, border-overlay ring, and liveActivity thinking handoff', async () => {
  // 1. Camera & flow mutex + FIFO deferredScrollQueue + ResizeObserver guard during active flow
  {
    const hMux = await createV546FlowHarness({
      scrollable: true,
      initialNodes: [
        { id: 'u_m0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '互斥锁初态' },
        { id: 'p_m0', kind: 'planner', stepIndex: 2, timestamp: '10:00:02', hasRealText: true, conclusion: '初态分析完成', branches: [] },
        { id: 'p_m1', kind: 'planner', stepIndex: 3, timestamp: '10:00:04', hasRealText: true, conclusion: '第二段分析完成', branches: [] },
        { id: 'p_m2', kind: 'planner', stepIndex: 4, timestamp: '10:00:06', hasRealText: true, conclusion: '第三段分析完成', branches: [] }
      ]
    });
    assert.equal(hMux.timelineScroll.scrollTop, 500);
    hMux.setAsyncRaf(true);
    hMux.advanceNow(500);
    const nodesBatch1 = [
      { id: 'u_m0', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '互斥锁初态' },
      { id: 'p_m0', kind: 'planner', stepIndex: 2, timestamp: '10:00:02', hasRealText: true, conclusion: '初态分析完成', branches: [] },
      { id: 'p_m1', kind: 'planner', stepIndex: 3, timestamp: '10:00:04', hasRealText: true, conclusion: '第二段分析完成', branches: [] },
      { id: 'p_m2', kind: 'planner', stepIndex: 4, timestamp: '10:00:06', hasRealText: true, conclusion: '第三段分析完成', branches: [] },
      { id: 'p_m3', kind: 'planner', stepIndex: 5, timestamp: '10:00:08', hasRealText: true, conclusion: '批次1新增节点', branches: [] }
    ];
    await hMux.pushNodes(nodesBatch1, 'v551-mux-1');
    const batch1Node = hMux.getChoreoNodes().find((n) => n.dataset.choreoId === 'p_m3');
    assert.equal(batch1Node?.style.getPropertyValue('--flow-elapsed'), '-1070ms', 'idle scroll must use 950ms scroll + 120ms settle pause = -1070ms');
    assert.ok(hMux.getPendingRafCount() > 0, 'batch 1 scroll must enqueue rAF');

    // Mid-scroll ResizeObserver width change must NOT yank scrollTop to bottom while scroll/flow is busy
    hMux.advanceNow(200);
    hMux.stepRaf();
    const midTop = hMux.timelineScroll.scrollTop;
    assert.ok(midTop > 500 && midTop < 700, `batch 1 scroll must be mid-flight at 200ms (got ${midTop})`);
    hMux.timelineScroll.clientWidth = 360;
    hMux.triggerResizeObserver();
    assert.equal(hMux.timelineScroll.scrollTop, midTop, 'ResizeObserver must NOT jump scrollTop during active scroll/flow');

    // New poll arrives while batch 1 scroll + flow is still active -> deferredScrollQueue holds batch 2 scroll
    const nodesBatch2 = [
      ...nodesBatch1,
      { id: 'p_m4', kind: 'planner', stepIndex: 6, timestamp: '10:00:10', hasRealText: true, conclusion: '批次2排队节点', branches: [] }
    ];
    await hMux.pushNodes(nodesBatch2, 'v551-mux-2');
    assert.ok(hMux.getPendingTimeoutCount() > 0, 'overlapping poll during active flow must enqueue deferredScrollQueue timer');

    // Finish batch 1 scroll at 950ms -> scrollTop settles at 700 without jumping to 900 while batch 1 node anim is still playing
    hMux.advanceNow(750);
    hMux.stepRaf();
    assert.equal(hMux.timelineScroll.scrollTop, 700, 'batch 1 scroll must settle at 700 before batch 2 deferred scroll fires');

    // Advance past batch 1 flow end (1070 + 1900 = 2970ms from batch 1 start) and flush deferred timeout
    hMux.advanceNow(2200);
    hMux.runDueTimeouts();
    hMux.stepRaf();
    hMux.advanceNow(1150);
    hMux.stepRaf();
    assert.equal(hMux.timelineScroll.scrollTop, 900, 'FIFO deferredScrollQueue must smoothly scroll batch 2 to 900 after batch 1 finishes');

    // Once all flow & scroll animations settle, ResizeObserver width change restores bottom snap
    hMux.advanceNow(4000);
    hMux.timelineScroll.scrollTop = 870;
    hMux.timelineScroll.clientWidth = 400;
    hMux.triggerResizeObserver();
    assert.equal(hMux.timelineScroll.scrollTop, 900, 'ResizeObserver must resume bottom snap after all flow/scroll animations finish');
    hMux.setAsyncRaf(false);
  }

  // 2. Three-step smooth shift choreography (shiftRuntime) + 0px pre-emitted rail + in-place SVG sync + early return reveal
  {
    const hShift = await createV546FlowHarness({
      scrollable: true,
      isDrawer: true,
      innerWidth: 320,
      initialNodes: [
        {
          id: 'p_shift',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          hasRealText: false,
          conclusion: '调度了 2 路并发协作',
          branches: [
            { id: 'br_run_shift', lane: 'subagent', providerLabel: 'RunShift · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '仍在跑的分支' },
            { id: 'br_early_ok', lane: 'subagent', providerLabel: 'EarlyOk · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '即将提前归队上移' }
          ]
        },
        { id: 'p_mid', kind: 'planner', stepIndex: 5, timestamp: '10:00:02', hasRealText: true, conclusion: '中间主控提示', branches: [] }
      ]
    });
    hShift.timelineScroll.clientHeight = 1200;
    hShift.setAsyncRaf(true);
    hShift.advanceNow(500);
    await hShift.pushNodes([
      {
        id: 'p_shift',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'br_run_shift', lane: 'subagent', providerLabel: 'RunShift · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '被推到下方的运行分支' },
          { id: 'br_early_ok', lane: 'subagent', providerLabel: 'EarlyOk · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, completedStepIndex: 3, briefSummary: '提前完成并排到上方' }
        ]
      },
      { id: 'p_mid', kind: 'planner', stepIndex: 5, timestamp: '10:00:02', hasRealText: true, conclusion: '中间主控提示', branches: [] }
    ], 'v551-shift-1');

    const movingRow = hShift.getDynamicRows().find((r) => r.dataset?.branchId === 'br_run_shift');
    const stagedRow = hShift.getDynamicRows().find((r) => r.dataset?.branchId === 'br_early_ok');
    assert.ok(movingRow?.classList.contains('is-shift-moving'), 'downward-shifted running branch must enter is-shift-moving');
    const initTransform = movingRow?.style.getPropertyValue('transform') || '';
    assert.match(initTransform, /translate3d\(0,\s*-[0-9.]+px,\s*0\)/, `shifted branch must lock at negative offset initially (got ${initTransform})`);
    assert.ok(stagedRow?.classList.contains('is-shift-staging'), 'early upward-moved row must enter is-shift-staging while below settles');

    const shiftRailEl = hShift.collectNodes({ children: hShift.svgChildren }, (n) => n.attrs?.['data-shift-rail'] === 'br_run_shift')[0];
    const shiftGuideEl = hShift.collectNodes({ children: hShift.svgChildren }, (n) => n.attrs?.['data-shift-guide'] === 'br_run_shift')[0];
    assert.ok(shiftRailEl, 'pre-emitted vertical rail with data-shift-rail must exist during shift');
    assert.ok(shiftGuideEl, 'branch guide line with data-shift-guide must exist during shift');
    const guideYBefore = Number(shiftGuideEl.attrs?.y1);
    const railY2Before = Number(shiftRailEl.attrs?.y2);

    // Mid-shift rAF advances transform and SVG coordinates in place
    hShift.advanceNow(150);
    hShift.stepRaf();
    const midGuideY = Number(shiftGuideEl.attrs?.y1);
    const midRailY2 = Number(shiftRailEl.attrs?.y2);
    assert.ok(midGuideY > guideYBefore, `guide y1 must advance downward in place (${guideYBefore} -> ${midGuideY})`);
    assert.ok(midRailY2 >= railY2Before, `rail y2 must stay >= initial shifted y2 (${railY2Before} -> ${midRailY2})`);

    // Finish shift animation -> transform cleared, staging removed, early row gets is-shift-reveal
    hShift.advanceNow(350);
    hShift.stepRaf();
    assert.equal(movingRow.style.getPropertyValue('transform'), '', 'finished shift must clear inline transform');
    assert.equal(movingRow.classList.contains('is-shift-moving'), false, 'finished shift must remove is-shift-moving');
    assert.equal(stagedRow.classList.contains('is-shift-staging'), false, 'finished shift must remove is-shift-staging');
    assert.equal(stagedRow.classList.contains('is-shift-reveal'), true, 'finished shift must reveal staged row with is-shift-reveal');
    hShift.setAsyncRaf(false);
  }

  // 3. Zero floating air tail & fork->merge mergeAnimLedger synchronization
  {
    const hTail = await createV546FlowHarness({
      initialNodes: [
        {
          id: 'p_tail',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            { id: 'br_t0', lane: 'subagent', providerLabel: 'T0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '运行中零尾线验证' }
          ]
        }
      ]
    });
    const spineLayerInit = hTail.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer');
    assert.equal(hTail.collectNodes(spineLayerInit, (n) => n.tag === 'line').length, 0, 'pure running wave must emit 0 floating spine tail lines');

    hTail.advanceNow(2000);
    await hTail.pushBranches([
      { id: 'br_t0', lane: 'subagent', providerLabel: 'T0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '归队合流' }
    ], 'v551-tail-merge');
    const spineLayerMerge = hTail.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer');
    const mergeSpineLines = hTail.collectNodes(spineLayerMerge, (n) => n.tag === 'line');
    assert.ok(mergeSpineLines.some((l) => l.classList?.contains('svg-flow-draw')), 'fork->merge spine segment must animate with svg-flow-draw synced to mergeAnimLedger');
    const spineLeaderDots = hTail.collectNodes(
      hTail.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer'),
      (n) => n.classList?.contains('svg-flow-head-dot') && /path\("M\s*12\b/.test(n.styles.get('--flow-path') || '')
    );
    assert.ok(spineLeaderDots.length >= 1, 'fork->merge spine segment must emit optical leader dot on spineX');
  }

  // 4. CSS contracts: border-overlay ring, drawer micro-calibration, shift & thinking styles, reduced-motion
  {
    const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
    assert.match(stylesCss, /\.rail-avatar\.is-running-avatar:not\(\.is-blocked-avatar\),[\s\S]*?--ag-avatar-border:\s*2px;[\s\S]*?--ag-ring-glow-blur:\s*1\.2px;[\s\S]*?background-clip:\s*padding-box;/);
    assert.match(stylesCss, /\.rail-avatar\.is-running-avatar:not\(\.is-blocked-avatar\)::before,[\s\S]*?inset:\s*calc\(-1 \* var\(--ag-avatar-border,\s*2px\)\);[\s\S]*?padding:\s*var\(--ag-avatar-border,\s*2px\);[\s\S]*?z-index:\s*2;/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.wing-axis\s+\.rail-avatar\s*\{[\s\S]*?width:\s*20px;[\s\S]*?height:\s*20px;/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.wing-axis\s+\.rail-avatar\s+svg\s*\{[\s\S]*?width:\s*12px;[\s\S]*?height:\s*12px;/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.wing-axis,[\s\S]*?padding-left:\s*4px;/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.branch-avatar-col\s*\{[\s\S]*?calc\(var\(--branch-x,\s*30px\)\s*-\s*9px\)/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.branch-avatar-col\s+\.rail-avatar\s*\{[\s\S]*?width:\s*18px;[\s\S]*?height:\s*18px;/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.branch-avatar-col\s+\.rail-avatar\s+svg\s*\{[\s\S]*?width:\s*10\.5px;[\s\S]*?height:\s*10\.5px;/);
    assert.match(stylesCss, /\.tl-row\.is-shift-moving\s*\{[\s\S]*?will-change:\s*transform;/);
    assert.match(stylesCss, /\.tl-row\.is-shift-staging\s*\{[\s\S]*?opacity:\s*0\s*!important;/);
    assert.match(stylesCss, /\.tl-row\.is-shift-reveal\s+\.main-card,[\s\S]*?cardSlideIn/);
    assert.match(stylesCss, /\.tl-main-row\.is-thinking-handoff\s+\.main-card\s*\{[\s\S]*?cardRevealSlow/);
    assert.match(stylesCss, /\.wing-card\.thinking-card\b[\s\S]*?\.thinking-pulse-dots\b/);
    assert.match(stylesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.tl-main-row\.is-thinking-handoff\s+\.main-card,[\s\S]*?\.tl-row\.is-shift-reveal\s+\.main-card,[\s\S]*?\.tl-row\.is-shift-reveal\s+\.branch-card,[\s\S]*?\.thinking-pulse-dots\s+span[\s\S]*?animation:\s*none\s*!important;/);
  }

  // 5. parser.mjs 6-state computeLiveActivity + thinking placeholder + isPlannerDispatchWaitingOnly + handoffFromThinking + pickWaveTailFollowUp dedup
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v551-live-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const convId = 'conv_v551_live_111111';
      const sub1 = 'conv_v551_sub_222222';
      const sub2 = 'conv_v551_sub_333333';
      fs.mkdirSync(path.join(brainDir, convId, '.system_generated', 'logs'), { recursive: true });
      fs.mkdirSync(path.join(brainDir, sub1, '.system_generated', 'logs'), { recursive: true });
      fs.mkdirSync(path.join(brainDir, sub2, '.system_generated', 'logs'), { recursive: true });
      fs.writeFileSync(path.join(brainDir, sub1, '.system_generated', 'logs', 'transcript.jsonl'), JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 0, created_at: '2026-12-18T02:00:02+08:00', content: '子路1进行中' }) + '\n', 'utf8');
      fs.writeFileSync(path.join(brainDir, sub2, '.system_generated', 'logs', 'transcript.jsonl'), JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 0, created_at: '2026-12-18T02:00:02+08:00', content: '子路2进行中' }) + '\n', 'utf8');

      const tp = path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
      const writeSteps = (arr) => fs.writeFileSync(tp, arr.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
      const runParse = (isHostRunning) => parseConversationTimeline(convId, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map([[convId, { title: 'V5.5.1 Live', status: isHostRunning ? 'CASCADE_RUN_STATUS_RUNNING' : 'CASCADE_RUN_STATUS_IDLE', isHostRunning }]])
      });

      const sUser = { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T02:00:00+08:00', content: '开始测试实时思考态' };
      writeSteps([sUser]);
      assert.equal(runParse(false).liveActivity.phase, 'idle', 'isHostRunning=false must yield idle');
      assert.equal(runParse(true).liveActivity.phase, 'understanding', 'USER_INPUT tail must yield understanding');

      const sToolCall = { type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-18T02:00:01+08:00', model: 'gemini-4-neon', content: '先读文件', tool_calls: [{ id: 't1', name: 'read_file', args: { Path: 'app.js' } }] };
      const sToolDone = { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-18T02:00:02+08:00', content: 'ok' };
      writeSteps([sUser, sToolCall]);
      assert.equal(runParse(true).liveActivity.phase, 'tool_reasoning', 'local tool_calls must yield tool_reasoning');
      writeSteps([sUser, sToolCall, sToolDone, { type: 'SYSTEM_MESSAGE', step_index: 3, created_at: '2026-12-18T02:00:02+08:00', content: 'server_restart notice' }]);
      assert.equal(runParse(true).liveActivity.phase, 'tool_reasoning', 'GENERIC local tool result (ignoring server_restart) must yield tool_reasoning');

      const sDispatch = {
        type: 'PLANNER_RESPONSE',
        step_index: 4,
        created_at: '2026-12-18T02:00:03+08:00',
        model: 'gemini-4-neon',
        content: '派发两路调查。',
        tool_calls: [
          { id: 'ts1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout A', Prompt: 'a' } },
          { id: 'ts2', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout B', Prompt: 'b' } }
        ]
      };
      const sGen1 = { type: 'GENERIC', step_index: 5, status: 'DONE', created_at: '2026-12-18T02:00:04+08:00', content: `{"conversationId":"${sub1}"}` };
      const sGen2 = { type: 'GENERIC', step_index: 6, status: 'DONE', created_at: '2026-12-18T02:00:04+08:00', content: `{"conversationId":"${sub2}"}` };
      const sWaitAck = { type: 'PLANNER_RESPONSE', step_index: 7, created_at: '2026-12-18T02:00:05+08:00', model: 'gemini-4-neon', content: '已并行派发，正在后台执行中。' };
      writeSteps([sUser, sToolCall, sToolDone, sDispatch, sGen1, sGen2, sWaitAck]);
      const tlWait = runParse(true);
      assert.equal(tlWait.liveActivity.active, false);
      assert.equal(tlWait.liveActivity.phase, 'waiting_branches', 'pure async running branches must yield waiting_branches (active:false)');

      const sCb1 = { type: 'SYSTEM_MESSAGE', step_index: 8, created_at: '2026-12-18T02:00:07+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-18T02:00:07+08:00 sender=${sub1} content=首路完成\n</SYSTEM_MESSAGE>` };
      writeSteps([sUser, sToolCall, sToolDone, sDispatch, sGen1, sGen2, sWaitAck, sCb1]);
      const tlPartial = runParse(true);
      assert.equal(tlPartial.liveActivity.active, true);
      assert.equal(tlPartial.liveActivity.phase, 'integrating_partial', 'callback with another running branch must yield integrating_partial');

      const sCb2 = { type: 'SYSTEM_MESSAGE', step_index: 9, created_at: '2026-12-18T02:00:09+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-18T02:00:09+08:00 sender=${sub2} content=次路完成\n</SYSTEM_MESSAGE>` };
      writeSteps([sUser, sToolCall, sToolDone, sDispatch, sGen1, sGen2, sWaitAck, sCb1, sCb2]);
      const tlInt = runParse(true);
      assert.equal(tlInt.liveActivity.active, true);
      assert.equal(tlInt.liveActivity.phase, 'integrating', 'all branches settled callback must yield integrating');

      const sFinal = { type: 'PLANNER_RESPONSE', step_index: 10, created_at: '2026-12-18T02:00:11+08:00', model: 'gemini-4-neon', content: '全部结果已汇总完成。' };
      writeSteps([sUser, sToolCall, sToolDone, sDispatch, sGen1, sGen2, sWaitAck, sCb1, sCb2, sFinal]);
      assert.equal(runParse(true).liveActivity.phase, 'idle', 'final PLANNER_RESPONSE without tool_calls must yield idle immediately');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }

    // UI side: waiting_branches -> integrating_partial thinking placeholder -> handoffFromThinking -> pickWaveTailFollowUp dedup
    const hThink = await createV546FlowHarness({
      isDrawer: false,
      innerWidth: 1280,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [
        {
          id: 'p_w',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          hasRealText: false,
          conclusion: '调度了 2 路并发协作',
          branches: [
            { id: 'br_w1', lane: 'subagent', providerLabel: 'W1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1运行' },
            { id: 'br_w2', lane: 'subagent', providerLabel: 'W2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路2运行' }
          ]
        }
      ]
    });
    assert.match(hThink.getHtml(), /tl-fork-row[^>]*style="[^"]*--ag-ring-delay:/, 'waiting_branches pure running wave must spin fork row');
    assert.doesNotMatch(hThink.getHtml(), /data-row-type="thinking"/, 'waiting_branches must NOT render bottom thinking card');

    hThink.advanceNow(1500);
    await hThink.pushNodes([
      {
        id: 'p_w',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'br_w1', lane: 'subagent', providerLabel: 'W1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, completedStepIndex: 5, followUpSummary: '1/2 路已归队，等待其余 1 路', briefSummary: '路1完成' },
          { id: 'br_w2', lane: 'subagent', providerLabel: 'W2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路2仍运行' }
        ]
      }
    ], 'v551-think-partial', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收到阶段回传，正在处理并等待其余路', model: 'gemini-4-neon', isHostRunning: true } });
    hThink.advanceNow(2000);
    hThink.runDueTimeouts();
    assert.doesNotMatch(hThink.getHtml(), /tl-fork-row[^>]*style="[^"]*--ag-ring-delay:/, 'once branch completes & thinking card renders, old fork row must stop spinning');
    assert.doesNotMatch(hThink.getHtml(), /data-row-type="thinking"/, 'partial waiting wave_checkpoint must suppress duplicate bottom thinking row');
    assert.match(hThink.getHtml(), /data-row-type="wave_checkpoint"[\s\S]*?data-checkpoint-state="waiting"[\s\S]*?wing-card main-card thinking-card checkpoint-card is-waiting[\s\S]*?已收到阶段回传，正在处理并等待其余路[\s\S]*?thinking-pulse-dots/);

    hThink.advanceNow(1000);
    await hThink.pushNodes([
      {
        id: 'p_w',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'br_w1', lane: 'subagent', providerLabel: 'W1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, completedStepIndex: 5, followUpSummary: '1/2 路已归队，等待其余 1 路', briefSummary: '路1完成' },
          { id: 'br_w2', lane: 'subagent', providerLabel: 'W2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.5, completedStepIndex: 9, followUpSummary: '两路汇总完毕，准备输出最终结论', briefSummary: '路2完成' }
        ]
      }
    ], 'v551-think-settled', { liveActivity: { active: true, phase: 'integrating', label: '正在整合回传结果并思考', model: 'gemini-4-neon', isHostRunning: true } });
    assert.match(hThink.getHtml(), /两路汇总完毕，准备输出最终结论/, 'all-settled wave without subsequent planner must display frontier followUpSummary');
    assert.doesNotMatch(hThink.getHtml(), /tl-merge-band[\s\S]*?1\/2 路已归队/, 'all-settled wave must NOT duplicate stale partial ratio text on merge band');
    assert.match(hThink.getHtml(), /data-row-type="thinking"[\s\S]*?正在整合回传结果并思考(?!…)/, 'integrating phase must render bottom thinking card without trailing ellipsis');

    hThink.advanceNow(200);
    await hThink.pushNodes([
      {
        id: 'p_w',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'br_w1', lane: 'subagent', providerLabel: 'W1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, completedStepIndex: 5, followUpSummary: '1/2 路已归队，等待其余 1 路', briefSummary: '路1完成' },
          { id: 'br_w2', lane: 'subagent', providerLabel: 'W2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.5, completedStepIndex: 9, followUpSummary: '两路汇总完毕，准备输出最终结论', briefSummary: '路2完成' }
        ]
      },
      {
        id: 'p_final',
        kind: 'planner',
        stepIndex: 10,
        timestamp: '10:00:05',
        hasRealText: true,
        conclusion: '已完成汇总交付',
        branches: []
      }
    ], 'v551-think-handoff', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    assert.doesNotMatch(hThink.getHtml(), /data-row-type="thinking"/, 'idle after final planner must remove thinking card');
    assert.match(hThink.getHtml(), /tl-main-row[^"]*is-thinking-handoff"[^>]*data-row-id="p_final"/, 'final planner replacing thinking must render with is-thinking-handoff');
    assert.match(hThink.getHtml(), /data-row-id="p_final"[\s\S]*?is-ring-retracting/, 'handoff planner must retract running ring in place');
  }
});

test('V5.5.2 checkinAck folding, waveProgress thinking card, backtick/punctuation sanitization, choreo & camera regressions', async () => {
  // 1. parser.mjs: checkinAck folding (0-tool & passive tools, live & historical replay) + negative guards + waveProgress + zero trailing ellipsis
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v552-checkin-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const convId = 'conv_v552_checkin_1111';
      const sub1 = 'conv_v552_sub_111111';
      const sub2 = 'conv_v552_sub_222222';
      const sub3 = 'conv_v552_sub_333333';
      for (const cid of [convId, sub1, sub2, sub3]) {
        fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
      }
      const writeSub = (cid, text) => fs.writeFileSync(
        path.join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl'),
        JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 0, created_at: '2026-12-18T10:00:02+08:00', content: text }) + '\n',
        'utf8'
      );
      writeSub(sub1, '第1路已完成');
      writeSub(sub2, '第2路已完成');
      writeSub(sub3, '第3路已完成');

      const tp = path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
      const writeSteps = (arr) => fs.writeFileSync(tp, arr.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
      const runParse = (isHostRunning) => parseConversationTimeline(convId, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map([[convId, { title: 'V5.5.2 Checkin', status: isHostRunning ? 'CASCADE_RUN_STATUS_RUNNING' : 'CASCADE_RUN_STATUS_IDLE', isHostRunning }]])
      });

      const sUser = { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T10:00:00+08:00', content: '三路并行测试' };
      const sDispatch = {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-18T10:00:01+08:00',
        model: 'gemini-4-neon',
        content: '派发三路并行调研。',
        tool_calls: [
          { id: 'd1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 1', Prompt: '1' } },
          { id: 'd2', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 2', Prompt: '2' } },
          { id: 'd3', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 3', Prompt: '3' } }
        ]
      };
      const sG1 = { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-18T10:00:02+08:00', content: `{"conversationId":"${sub1}"}` };
      const sG2 = { type: 'GENERIC', step_index: 3, status: 'DONE', created_at: '2026-12-18T10:00:02+08:00', content: `{"conversationId":"${sub2}"}` };
      const sG3 = { type: 'GENERIC', step_index: 4, status: 'DONE', created_at: '2026-12-18T10:00:02+08:00', content: `{"conversationId":"${sub3}"}` };
      const sWaitAck = { type: 'PLANNER_RESPONSE', step_index: 5, created_at: '2026-12-18T10:00:03+08:00', model: 'gemini-4-neon', content: '已并行派发，正在后台执行中。' };

      // 0/3 running -> waiting_branches
      writeSteps([sUser, sDispatch, sG1, sG2, sG3, sWaitAck]);
      const tl0 = runParse(true);
      assert.equal(tl0.liveActivity.active, false);
      assert.equal(tl0.liveActivity.phase, 'waiting_branches');
      assert.deepEqual(tl0.liveActivity.waveProgress, { doneCount: 0, remainingCount: 3, totalCount: 3 });

      // 1/3 callback -> live count label without trailing ellipsis
      const sCb1 = { type: 'SYSTEM_MESSAGE', step_index: 6, created_at: '2026-12-18T10:00:05+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-18T10:00:05+08:00 sender=${sub1} content=第1路完成\n</SYSTEM_MESSAGE>` };
      writeSteps([sUser, sDispatch, sG1, sG2, sG3, sWaitAck, sCb1]);
      const tl1 = runParse(true);
      assert.equal(tl1.liveActivity.active, true);
      assert.equal(tl1.liveActivity.phase, 'integrating_partial');
      assert.equal(tl1.liveActivity.label, '已收回 1/3 路，正在等待其余 2 路');
      assert.doesNotMatch(tl1.liveActivity.label, /(?:…|\.{2,})$/);

      // 0-tool checkinAck -> must fold (no planner node, no noise), attach checkinNote to sub1, and keep thinking card alive
      const sCheckin1 = { type: 'PLANNER_RESPONSE', step_index: 7, created_at: '2026-12-18T10:00:06+08:00', model: 'gemini-4-neon', content: '已收到第 1 路回执，正在等待其余 2 路返回。' };
      writeSteps([sUser, sDispatch, sG1, sG2, sG3, sWaitAck, sCb1, sCheckin1]);
      const tlCheck1 = runParse(true);
      const planners1 = tlCheck1.nodes.filter((n) => n.kind === 'planner');
      assert.equal(planners1.length, 1);
      assert.equal(tlCheck1.nodes.filter((n) => n.kind === 'noise_group').some((ng) => ng.items.some((it) => String(it.detail || '').includes('第 1 路回执'))), false, 'checkinAck must NOT leak into noise_group');
      assert.equal(planners1[0].branches[0].checkinNote?.stepIndex, 7);
      assert.equal(planners1[0].branches[1].checkinNote, null);
      assert.equal(tlCheck1.liveActivity.active, true, '0-tool checkinAck must keep thinking card steady without flickering');
      assert.equal(tlCheck1.liveActivity.label, '已收回 1/3 路，正在等待其余 2 路');

      // 2/3 callback + passive tools checkinAck (update_focus + manage_subagents list)
      const sCb2 = { type: 'SYSTEM_MESSAGE', step_index: 8, created_at: '2026-12-18T10:00:08+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-18T10:00:08+08:00 sender=${sub2} content=第2路完成\n</SYSTEM_MESSAGE>` };
      const sCheckin2 = {
        type: 'PLANNER_RESPONSE',
        step_index: 9,
        created_at: '2026-12-18T10:00:09+08:00',
        model: 'gemini-4-neon',
        content: '收到第 2 路结果，继续等待最后 1 路。',
        tool_calls: [
          { id: 'uf1', name: 'update_focus', args: { focus: '等待最后一路' } },
          { id: 'ms1', name: 'manage_subagents', args: { Action: 'list' } }
        ]
      };
      const sCheckin2G1 = { type: 'GENERIC', step_index: 10, status: 'DONE', created_at: '2026-12-18T10:00:09+08:00', content: 'ok' };
      const sCheckin2G2 = { type: 'GENERIC', step_index: 11, status: 'DONE', created_at: '2026-12-18T10:00:09+08:00', content: '[]' };
      writeSteps([sUser, sDispatch, sG1, sG2, sG3, sWaitAck, sCb1, sCheckin1, sCb2, sCheckin2, sCheckin2G1, sCheckin2G2]);
      const tlCheck2 = runParse(true);
      assert.equal(tlCheck2.nodes.filter((n) => n.kind === 'planner').length, 1);
      assert.equal(tlCheck2.liveActivity.active, true);
      assert.equal(tlCheck2.liveActivity.label, '已收回 2/3 路，正在等待其余 1 路');

      // 3/3 settled -> integrating label + historical replay keeps both checkinAcks folded
      const sCb3 = { type: 'SYSTEM_MESSAGE', step_index: 12, created_at: '2026-12-18T10:00:11+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-18T10:00:11+08:00 sender=${sub3} content=第3路完成\n</SYSTEM_MESSAGE>` };
      writeSteps([sUser, sDispatch, sG1, sG2, sG3, sWaitAck, sCb1, sCheckin1, sCb2, sCheckin2, sCheckin2G1, sCheckin2G2, sCb3]);
      const tl3 = runParse(true);
      assert.equal(tl3.liveActivity.phase, 'integrating');
      assert.equal(tl3.liveActivity.label, '3 路已全部到齐，正在整合回传并思考');
      assert.equal(tl3.nodes.filter((n) => n.kind === 'planner').length, 1, 'historical replay with all settled must still fold both checkinAcks');
      assert.equal(tl3.nodes.find((n) => n.kind === 'planner').branches[0].checkinNote?.stepIndex, 7);
      assert.equal(tl3.nodes.find((n) => n.kind === 'planner').branches[1].checkinNote?.stepIndex, 9);
      assert.equal(tl3.nodes.find((n) => n.kind === 'planner').branches[2].checkinNote, null);

      // Negative guards: kill, error word, question mark, >100 chars, edit_file, post-all-settled must NOT fold
      const negConv = 'conv_v552_neg_222222';
      fs.mkdirSync(path.join(brainDir, negConv, '.system_generated', 'logs'), { recursive: true });
      const negTp = path.join(brainDir, negConv, '.system_generated', 'logs', 'transcript.jsonl');
      const longCheckin = `收到第 1 路回执，正在等待其余路，${'说明补充'.repeat(24)}`;
      assert.ok(longCheckin.length > 100);
      fs.writeFileSync(negTp, [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T10:05:00+08:00', content: '负向守卫' },
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-18T10:05:01+08:00',
          model: 'gemini-4-neon',
          content: '派发两路。',
          tool_calls: [
            { id: 'n1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'N1', Prompt: '1' } },
            { id: 'n2', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'N2', Prompt: '2' } }
          ]
        },
        { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-18T10:05:02+08:00', content: `{"conversationId":"${sub1}"}` },
        { type: 'GENERIC', step_index: 3, status: 'DONE', created_at: '2026-12-18T10:05:02+08:00', content: `{"conversationId":"${sub2}"}` },
        { type: 'SYSTEM_MESSAGE', step_index: 4, created_at: '2026-12-18T10:05:04+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-18T10:05:04+08:00 sender=${sub1} content=完成\n</SYSTEM_MESSAGE>` },
        { type: 'PLANNER_RESPONSE', step_index: 5, created_at: '2026-12-18T10:05:05+08:00', model: 'gemini-4-neon', content: '收到第 1 路回执，先清理另一路再等其余路。', tool_calls: [{ id: 'k1', name: 'manage_subagents', args: { Action: 'kill', ConversationIds: [sub2] } }] },
        { type: 'GENERIC', step_index: 6, status: 'DONE', created_at: '2026-12-18T10:05:05+08:00', content: 'killed' },
        { type: 'PLANNER_RESPONSE', step_index: 7, created_at: '2026-12-18T10:05:06+08:00', model: 'gemini-4-neon', content: '收到第 1 路报错回执，等待其余路。' },
        { type: 'PLANNER_RESPONSE', step_index: 8, created_at: '2026-12-18T10:05:07+08:00', model: 'gemini-4-neon', content: '收到第 1 路回执，是否先等其余路？' },
        { type: 'PLANNER_RESPONSE', step_index: 9, created_at: '2026-12-18T10:05:08+08:00', model: 'gemini-4-neon', content: longCheckin },
        { type: 'PLANNER_RESPONSE', step_index: 10, created_at: '2026-12-18T10:05:09+08:00', model: 'gemini-4-neon', content: '收到第 1 路回执并改文件，等其余路。', tool_calls: [{ id: 'e1', name: 'edit_file', args: { Path: 'a.js' } }] },
        { type: 'GENERIC', step_index: 11, status: 'DONE', created_at: '2026-12-18T10:05:09+08:00', content: 'ok' }
      ].map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
      const tlNeg = parseConversationTimeline(negConv, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map()
      });
      const negPlanners = tlNeg.nodes.filter((n) => n.kind === 'planner');
      assert.equal(negPlanners[0].branches[0].checkinNote, null, 'negative guards (including kill) must NOT fold as checkinAck or attach checkinNote');
      assert.equal(negPlanners.length, 5, 'all 4 non-noise negative-guard planner steps (error, ?, >100, edit_file) plus dispatch must remain visible');
      assert.ok(negPlanners.some((n) => n.conclusion.includes('报错回执')));
      assert.ok(negPlanners.some((n) => n.conclusion.includes('是否先等')));
      assert.ok(negPlanners.some((n) => n.conclusion.includes('改文件')));
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  // 2. parser/text.mjs: backtick protection, abs-path basename, CLI flag boundary, empty-parens/dunhao cleanup & leading identifier preservation (standard ESM import)
  {
    const vmCtx = {
      stripMachineNoise,
      stripPoliteOpener,
      trimBriefText,
      extractChineseSentence,
      extractPlannerDispatchSentence
    };

    const noisyBody = '已更新 `D:\\Projects\\demo-repo\\app.js`、`--ag-avatar-border` 宽度、`computeLiveActivity`、`https://example.com/a`、`1234567890abcdef1234`，并修复问题。';
    const cleanedBody = vmCtx.stripMachineNoise(noisyBody);
    assert.match(cleanedBody, /app\.js/);
    assert.match(cleanedBody, /--ag-avatar-border\s*宽度/);
    assert.match(cleanedBody, /computeLiveActivity/);
    assert.doesNotMatch(cleanedBody, /D:\\Projects|https?:\/\/|1234567890abcdef1234|`/);
    assert.doesNotMatch(cleanedBody, /、{2,}|、\s*，/);

    const noisyShortParens = '核对（`https://a.co/1`）与（`a.js`、`L12`）和(https://example.com/a)完毕。';
    const cleanedParens = vmCtx.stripMachineNoise(noisyShortParens);
    assert.match(cleanedParens, /（a\.js）/);
    assert.doesNotMatch(cleanedParens, /https?:\/\/|`|L12|\(\)|（）|【】|、\s*）/);

    const leadSent = vmCtx.extractChineseSentence('`computeLiveActivity` 负责统计波次进度；补充说明。');
    assert.match(leadSent, /^computeLiveActivity/);
    const cliKeep = vmCtx.stripMachineNoise('调整 --ag-avatar-border 宽度为细框');
    assert.match(cliKeep, /宽度为细框/);
  }

  // 3. UI/Choreo/Scroll/Polish regressions
  {
    const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
    const appCode = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
    assert.doesNotMatch(appCode, /\bmaxSpineDotY\b/, 'dead variable maxSpineDotY must be removed');
    assert.match(appCode, /const DRAWER_LANE_X\s*=\s*\[30,\s*47,\s*64,\s*80,\s*96\]/);
    assert.match(appCode, /const DRAWER_GUTTER_BY_MAX_LANE\s*=\s*\[34,\s*52,\s*68,\s*86,\s*102,\s*118\]/);
    assert.match(stylesCss, /\.timeline-scroll\s*\{[^}]*overflow-anchor:\s*none;[^}]*padding:\s*14px\s+20px\s+88px;/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.timeline-scroll\s*\{[^}]*padding:\s*12px\s+8px\s+96px;/);
    assert.match(stylesCss, /calc\(var\(--branch-x,\s*96px\)\s*-\s*11px\)/);
    assert.match(stylesCss, /\.submodel-tag\.is-subagent-meta\b/);

    // Subagent role-primary header + checkinNote drawer section + ring-retracting timer removal + isHostRunning=false handoff grace
    const hUi = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialLiveActivity: { active: true, phase: 'integrating', label: '2 路已全部到齐，正在整合回传并思考…', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [
        {
          id: 'p_prev',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '10:00:00',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            {
              id: 'br_chk',
              lane: 'subagent',
              providerLabel: '侦察兵 · Flash',
              modeTag: 'invoke_subagent',
              status: 'ok',
              statusLabel: '已完成',
              durationSec: 2,
              briefSummary: '检查完成',
              checkinNote: { stepIndex: 4, timestamp: '10:00:02', brief: '已收到静默确认', text: '已收到首路回执，继续等待其余路' }
            }
          ]
        }
      ]
    });
    assert.match(hUi.getHtml(), /<span class="brand-strong">侦察兵<\/span>/, 'subagent role name must be primary bold');
    assert.match(hUi.getHtml(), /class="submodel-tag[^"]*is-subagent-meta"[^>]*>子代理 · Flash<\/span>/, 'subagent meta must render in secondary tag');
    assert.match(hUi.getHtml(), /data-brand="subagent"/, 'data-brand="subagent" must remain intact');
    assert.match(hUi.getHtml(), /class="thinking-label">2 路已全部到齐，正在整合回传并思考<\/span>/, 'render layer must strip trailing ellipsis from thinking label');

    // Expand branch card to verify checkinNote drawer section
    const toggleBtn = hUi.getParsedCards().find((c) => c.dataset?.action === 'toggle-row' && c.dataset?.rowId === 'br_chk');
    assert.ok(toggleBtn, 'br_chk toggle-row card must be bound');
    hUi.emit(toggleBtn, 'click', { target: toggleBtn });
    assert.match(hUi.getHtml(), /主控静默确认[\s\S]*?已收到首路回执，继续等待其余路/, 'expanded branch drawer must display checkinNote');

    // Handoff grace when isHostRunning=false arrives slightly before final planner (within 1500ms)
    hUi.advanceNow(300);
    await hUi.pushNodes([
      {
        id: 'p_prev',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_chk', lane: 'subagent', providerLabel: '侦察兵 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '检查完成' }
        ]
      }
    ], 'v552-host-false-early', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    hUi.advanceNow(300);
    await hUi.pushNodes([
      {
        id: 'p_prev',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_chk', lane: 'subagent', providerLabel: '侦察兵 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '检查完成' }
        ]
      },
      {
        id: 'p_handoff_dispatch',
        kind: 'planner',
        stepIndex: 10,
        timestamp: '10:00:05',
        hasRealText: true,
        conclusion: '先总结一下进度再继续派发下一路',
        branches: [
          { id: 'br_next', lane: 'subagent', providerLabel: '写码手 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '新路执行中' }
        ]
      }
    ], 'v552-handoff-with-fork', { liveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true } });
    assert.match(hUi.getHtml(), /tl-main-row[^"]*is-thinking-handoff"[^>]*data-row-id="p_handoff_dispatch"/, 'handoff within 1500ms grace must still trigger is-thinking-handoff');
    assert.match(hUi.getHtml(), /tl-fork-row[^"]*is-node-choreo is-fork-choreo"[^>]*data-parent-id="p_handoff_dispatch"[^>]*--fork-reveal-offset:360ms/, 'handoff fork row must retain is-fork-choreo with 360ms reveal offset');
    assert.match(hUi.getHtml(), /data-row-id="p_handoff_dispatch"[\s\S]*?is-running-avatar/, 'dispatching handoff with running branch must stay is-running-avatar');
    assert.equal(hUi.getRetractAvatars().length, 0, 'dispatching handoff with running branch must not trigger ring retract');

    const hRetract = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialLiveActivity: { active: true, phase: 'integrating', label: '整合中', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [
        { id: 'u_retract', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '收拢测试' }
      ]
    });
    hRetract.advanceNow(300);
    await hRetract.pushNodes([
      { id: 'u_retract', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '收拢测试' },
      { id: 'p_handoff_done', kind: 'planner', stepIndex: 2, timestamp: '10:00:03', hasRealText: true, conclusion: '整合完成，给出最终结论' }
    ], 'v552-handoff-retract', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    assert.match(hRetract.getHtml(), /tl-main-row[^"]*is-thinking-handoff"[^>]*data-row-id="p_handoff_done"/);
    assert.match(hRetract.getHtml(), /data-row-id="p_handoff_done"[\s\S]*?is-ring-retracting/);
    const retractAvs = hRetract.getRetractAvatars();
    assert.equal(retractAvs.length, 1, 'concluding handoff planner must mount 1 retracting avatar');
    assert.equal(retractAvs[0].classList.contains('is-ring-retracting'), true);
    hRetract.advanceNow(250);
    hRetract.runDueTimeouts();
    assert.equal(retractAvs[0].classList.contains('is-ring-retracting'), false, 'ring retract timer must clean up is-ring-retracting after 180ms+buffer');
    assert.equal(hRetract.ids.get('timelineCanvas').querySelectorAll('.rail-avatar.is-ring-retracting').length, 0);

    // Scroll camera: dynamic liveMax clamping during animateTimelineScrollTo & reflow deadzone
    const hCam = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialNodes: [
        { id: 'u_cam', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '镜头测试' },
        { id: 'p_cam', kind: 'planner', stepIndex: 2, timestamp: '10:00:02', hasRealText: true, conclusion: '初始摘要' }
      ]
    });
    hCam.setAsyncRaf(true);
    hCam.timelineScroll.scrollHeight = 520;
    hCam.timelineScroll.scrollTop = 220;
    hCam.ids.get('timelineScroll').getBoundingClientRect = () => ({ left: 0, top: 0, width: 340, height: 300, right: 340, bottom: 300 });
    // Pure reflow <= 36px while last row bottom (136) <= scroll bottom - 16 (284) -> deadzone skips extra scroll
    hCam.setNextScrollHeight(544); // maxScrollTop=244, delta=24 <= 36
    await hCam.pushNodes([
      { id: 'u_cam', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '镜头测试' },
      { id: 'p_cam', kind: 'planner', stepIndex: 2, timestamp: '10:00:02', hasRealText: true, conclusion: '初始摘要（AI 摘要多一行）', aiBrief: 'AI 摘要多一行' }
    ], 'v552-reflow-deadzone');
    assert.equal(hCam.timelineScroll.scrollTop, 220, 'reflow deadzone <=36px inside safe bottom must not trigger extra scroll');
    assert.equal(hCam.getPendingRafCount(), 1, 'reflow deadzone must only queue drawSvg rAF and not schedule scroll rAF');
    hCam.stepRaf();
    assert.equal(hCam.timelineScroll.scrollTop, 220, 'running drawSvg rAF under deadzone must keep scrollTop unchanged');
    assert.equal(hCam.getPendingRafCount(), 0);

    // Large scroll with async rAF shrink -> clamped to liveMax without overshooting
    hCam.setNextScrollHeight(900);
    await hCam.pushNodes([
      { id: 'u_cam', kind: 'user', stepIndex: 1, timestamp: '10:00:00', content: '镜头测试' },
      { id: 'p_cam', kind: 'planner', stepIndex: 2, timestamp: '10:00:02', hasRealText: true, conclusion: '初始摘要' },
      { id: 'p_cam2', kind: 'planner', stepIndex: 3, timestamp: '10:00:04', hasRealText: true, conclusion: '新增一大段结果触发平滑滚屏' }
    ], 'v552-cam-clamp');
    assert.equal(hCam.getPendingRafCount(), 2, 'large scroll must schedule animateTimelineScrollTo rAF alongside drawSvg rAF');
    hCam.advanceNow(1200);
    hCam.timelineScroll.scrollHeight = 560; // shrink liveMax to 260 mid-flight
    hCam.stepRaf();
    assert.equal(hCam.timelineScroll.scrollTop, 260, 'animateTimelineScrollTo must dynamically clamp scrollTop to liveMax=260');
  }
});

test('V5.6 pure drawer, floating bubble overlay, monotonic spine, bottom cushion, thinking stability & parser clauses', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  validateDomIds(indexHtml, [{ relPath: 'app.js', code: appJs }]);

  // 1. CSS contracts: Item 3 (2-line card summary + equal card-foot height), Item 4 (no .drawer-whisper + .bubble-overlay/.float-bubble), Item 7 (.dlg-decision-badge)
  assert.doesNotMatch(stylesCss, /body\.is-drawer-mode\s+\.drawer-whisper\b/);
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.branch-card:not\(\.is-open\)\s+\.card-summary\s*\{[^}]*min-height:\s*calc\(1\.52em\s*\*\s*2\)/);
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.branch-card\.is-open\s+\.card-summary\s*\{[^}]*min-height:\s*0;[^}]*-webkit-line-clamp:\s*unset/);
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.branch-card\s+\.card-foot\s*\{[^}]*height:\s*18px/);
  assert.match(stylesCss, /\.dlg-decision-badge\s*\{[^}]*max-width:\s*100%;[^}]*line-height:\s*1\.45;[^}]*padding:\s*4px\s+9px;[^}]*border-radius:\s*7px;[^}]*word-break:\s*break-word/);
  assert.match(stylesCss, /\.dlg-decision-badge\s*\{[^}]*align-items:\s*flex-start/);
  assert.match(stylesCss, /\.thinking-pulse-dots\s+span\s*\{[^}]*var\(--dot-delay-1,\s*0s\)/);
  assert.match(stylesCss, /\.bubble-overlay\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;[^}]*pointer-events:\s*none;[^}]*z-index:\s*6/);
  assert.match(stylesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.float-bubble,/);

  // 2. parser.mjs: Item 5 (silentNoise transition frame keeps liveActivity steady) & Item 6 (subject-first passive wait clauses + negative guards)
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v56-parser-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const convId = 'conv_v56_parser_111111';
      const sub1 = 'conv_v56_sub_11111111';
      const sub2 = 'conv_v56_sub_22222222';
      const sub3 = 'conv_v56_sub_33333333';
      for (const cid of [convId, sub1, sub2, sub3]) {
        fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
      }
      const writeSub = (cid, text) => fs.writeFileSync(
        path.join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl'),
        JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 0, created_at: '2026-12-19T01:00:02+08:00', content: text }) + '\n',
        'utf8'
      );
      writeSub(sub1, '核验 1 完成');
      writeSub(sub2, '核验 2 完成');
      writeSub(sub3, '核验 3 完成');

      const tp = path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
      const writeSteps = (arr) => fs.writeFileSync(tp, arr.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
      const runParse = () => parseConversationTimeline(convId, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map([[convId, { title: 'V5.6 Parser', status: 'CASCADE_RUN_STATUS_RUNNING', isHostRunning: true }]])
      });

      const sUser = { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-19T01:00:00+08:00', content: '发车过渡与闪断测试' };
      const sDispatch = {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-19T01:00:01+08:00',
        model: 'gemini-4-neon',
        content: '派发三路核验。',
        tool_calls: [
          { id: 'd1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 1', Prompt: '1' } },
          { id: 'd2', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 2', Prompt: '2' } },
          { id: 'd3', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 3', Prompt: '3' } }
        ]
      };
      const sG1 = { type: 'GENERIC', step_index: 2, status: 'DONE', created_at: '2026-12-19T01:00:02+08:00', content: `{"conversationId":"${sub1}"}` };
      const sG2 = { type: 'GENERIC', step_index: 3, status: 'DONE', created_at: '2026-12-19T01:00:02+08:00', content: `{"conversationId":"${sub2}"}` };
      const sG3 = { type: 'GENERIC', step_index: 4, status: 'DONE', created_at: '2026-12-19T01:00:02+08:00', content: `{"conversationId":"${sub3}"}` };
      const sWait1 = { type: 'PLANNER_RESPONSE', step_index: 5, created_at: '2026-12-19T01:00:03+08:00', model: 'gemini-4-neon', content: '3 路并发核验已发车，正在等待回传。' };
      const sWait2 = { type: 'PLANNER_RESPONSE', step_index: 6, created_at: '2026-12-19T01:00:04+08:00', model: 'gemini-4-neon', content: '各路已派出，后台运行中。' };
      const sCb1 = { type: 'SYSTEM_MESSAGE', step_index: 7, created_at: '2026-12-19T01:00:06+08:00', content: `<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-19T01:00:06+08:00 sender=${sub1} content=完成1\n</SYSTEM_MESSAGE>` };
      const sSilentMid = { type: 'PLANNER_RESPONSE', step_index: 8, created_at: '2026-12-19T01:00:06+08:00', model: 'gemini-4-neon', content: '' };

      // Subject-first waitAck absorption
      writeSteps([sUser, sDispatch, sG1, sG2, sG3, sWait1, sWait2]);
      const tlWait = runParse();
      assert.equal(tlWait.nodes.filter((n) => n.kind === 'planner').length, 1, 'both subject-first waitAck sentences must fold without extra planner cards');
      assert.equal(tlWait.liveActivity.active, false);
      assert.equal(tlWait.liveActivity.phase, 'waiting_branches');

      // SYSTEM_MESSAGE -> transient empty PLANNER_RESPONSE (silentNoise) must keep liveActivity.active=true
      writeSteps([sUser, sDispatch, sG1, sG2, sG3, sWait1, sWait2, sCb1, sSilentMid]);
      const tlMid = runParse();
      assert.equal(tlMid.liveActivity.active, true, 'transient silentNoise planner frame after SYSTEM_MESSAGE must NOT drop liveActivity.active');
      assert.equal(tlMid.liveActivity.phase, 'integrating_partial');

      // Negative guards: substantive / error / question clauses must NOT be swallowed
      const negConv = 'conv_v56_neg_22222222';
      fs.mkdirSync(path.join(brainDir, negConv, '.system_generated', 'logs'), { recursive: true });
      fs.writeFileSync(path.join(brainDir, negConv, '.system_generated', 'logs', 'transcript.jsonl'), [
        sUser,
        sDispatch,
        sG1,
        sG2,
        sG3,
        { type: 'PLANNER_RESPONSE', step_index: 5, created_at: '2026-12-19T01:00:03+08:00', model: 'gemini-4-neon', content: '3 路并发核验已发车，但第 1 路报错。' },
        { type: 'PLANNER_RESPONSE', step_index: 6, created_at: '2026-12-19T01:00:04+08:00', model: 'gemini-4-neon', content: '各路已派出，发现 1 处隐患。' },
        { type: 'PLANNER_RESPONSE', step_index: 7, created_at: '2026-12-19T01:00:05+08:00', model: 'gemini-4-neon', content: '3 路已发车，是否需要先暂停？' }
      ].map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
      const tlNeg = parseConversationTimeline(negConv, {
        brainDir,
        apiDataDir: path.join(tmpRoot, 'api'),
        lineage: { entries: {}, childrenMap: new Map() },
        summaries: new Map()
      });
      assert.equal(tlNeg.nodes.filter((n) => n.kind === 'planner').length, 4, 'negative guard sentences must remain visible planner nodes');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  // 3. Monotonic spine (Item 1) + Thinking stability (Item 5) + Floating bubble lifecycle (Item 4) + Bottom cushion & advisories (Item 2)
  {
    const h = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialNodes: [
        {
          id: 'p_hist',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '01:00:00',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            { id: 'br_hist_done', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '历史已完成' }
          ]
        }
      ]
    });

    // Historical initial load must emit 0 floating bubbles and 0 .drawer-whisper
    assert.equal(h.getFloatBubbles().length, 0, 'historical baseline render must create 0 floating bubbles');
    assert.doesNotMatch(h.getHtml(), /drawer-whisper/);

    // Wave dispatch (3 running branches)
    await h.pushNodes([
      {
        id: 'p_hist',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '01:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist_done', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '历史已完成' }
        ]
      },
      {
        id: 'p_w1',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:01:00',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_a', lane: 'subagent', providerLabel: 'Scout A · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 A' },
          { id: 'br_b', lane: 'subagent', providerLabel: 'Scout B · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 B' },
          { id: 'br_c', lane: 'subagent', providerLabel: 'Scout C · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 C' }
        ]
      }
    ], 'v56-wave-dispatch', { liveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true } });

    // V5.6.1 quiet beat: before animation settles (+1000ms), ack bubbles must NOT jump out early
    h.advanceNow(1000);
    h.runDueTimeouts();
    assert.equal(h.getFloatBubbles().filter((b) => b.dataset.bubbleKind === 'ack').length, 0, 'ack bubbles must wait for branch card settle + quiet beat');

    // Advance enough for scrollLead + fork + card settle + quiet beat + 3-lane +360ms stagger
    h.advanceNow(3800);
    h.runDueTimeouts();
    const overlayAfterDispatch = h.getBubbleOverlay();
    assert.ok(overlayAfterDispatch, '#bubbleOverlay must be dynamically mounted on timelineStage');
    const bubblesDispatch = h.getFloatBubbles();
    assert.ok(bubblesDispatch.some((b) => b.dataset.bubbleKind === 'dispatch' && b.classList.contains('is-visible')), 'dispatch floating bubble must appear');
    assert.equal(bubblesDispatch.filter((b) => b.dataset.bubbleKind === 'ack').length, 3, 'all 3 running branches must mount ack floating bubbles');

    // Wave 1st return (br_a completes) + thinking card appears
    h.advanceNow(200);
    await h.pushNodes([
      {
        id: 'p_hist',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '01:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist_done', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '历史已完成' }
        ]
      },
      {
        id: 'p_w1',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:01:00',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_a', lane: 'subagent', providerLabel: 'Scout A · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.1, briefSummary: '核查 A 完成' },
          { id: 'br_b', lane: 'subagent', providerLabel: 'Scout B · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 B' },
          { id: 'br_c', lane: 'subagent', providerLabel: 'Scout C · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 C' }
        ]
      }
    ], 'v56-br-a-done', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/3 路，正在等待其余 2 路', model: 'gemini-4-neon', isHostRunning: true } });
    h.advanceNow(2000);
    h.runDueTimeouts();

    // V5.6.1: deliver must NOT immediately overwrite ack before return impact + quiet beat (+280ms)
    const brABeforeImpact = h.getFloatBubbles().filter((b) => b.dataset.bubbleKey === 'branch:br_a');
    assert.equal(brABeforeImpact.length, 1);
    assert.equal(brABeforeImpact[0].dataset.bubbleKind, 'ack', 'deliver must wait for return impact + quiet beat before replacing ack');
    assert.match(h.getHtml(), /is-thinking-row[^>]*style="[^"]*--dot-delay-1:-?\d+ms;--dot-delay-2:-?\d+ms;--dot-delay-3:-?\d+ms;/, 'thinking dots must carry phase-anchored delays');

    // Advance past br_a return impact + 280ms quiet beat -> in-place replacement reuses same bubble element
    h.advanceNow(2800);
    h.runDueTimeouts();
    const brABubbles = h.getFloatBubbles().filter((b) => b.dataset.bubbleKey === 'branch:br_a');
    assert.equal(brABubbles.length, 1, 'deliver must replace ack in place under same key branch:br_a without stacking');
    assert.equal(brABubbles[0].dataset.bubbleKind, 'deliver');
    assert.equal(brABubbles[0], brABeforeImpact[0], 'deliver must reuse the exact same bubble DOM element');

    // Hover yield: hover br_a row -> br_a bubble gets .is-hover-yield; mouseleave clears it
    const brARow = h.getDynamicRows().find((r) => r.dataset.branchId === 'br_a');
    assert.ok(brARow);
    h.emit(brARow, 'mouseenter', {});
    assert.equal(brABubbles[0].classList.contains('is-hover-yield'), true, 'hovering branch card must yield overlapping floating bubble');
    h.emit(brARow, 'mouseleave', {});
    assert.equal(brABubbles[0].classList.contains('is-hover-yield'), false);

    // Advance 2700ms (total 4700ms since v56-br-a-done) so br_a return (~1926ms) + thinking entry (~2301ms) + 360ms dot stagger all settle -> establish spineReachedY down to thinking row
    h.advanceNow(2700);
    await h.pushNodes([
      {
        id: 'p_hist',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '01:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist_done', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '历史已完成' }
        ]
      },
      {
        id: 'p_w1',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:01:00',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_a', lane: 'subagent', providerLabel: 'Scout A · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.1, briefSummary: '核查 A 完成' },
          { id: 'br_b', lane: 'subagent', providerLabel: 'Scout B · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 B' },
          { id: 'br_c', lane: 'subagent', providerLabel: 'Scout C · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 C' }
        ]
      }
    ], 'v56-settled-mid', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/3 路，正在等待其余 2 路', model: 'gemini-4-neon', isHostRunning: true } });

    // After thinking entry finishes, thinking row must NOT retain is-node-choreo and keeps negative phase delays
    const thinkRowHtml = h.getHtml().match(/<div class="tl-row[^"]*is-thinking-row[^"]*"[^>]*>/)?.[0] || '';
    assert.doesNotMatch(thinkRowHtml, /is-node-choreo/, 'thinking row must drop is-node-choreo once entry reveal completes');
    assert.match(thinkRowHtml, /--dot-delay-1:-\d+ms;--dot-delay-2:-\d+ms;--dot-delay-3:-\d+ms;/, 'settled thinking dots must continue with negative phase delays');
    // Surviving bubble DOM node must NOT be destroyed when timelineCanvas.innerHTML rebuilds
    assert.equal(h.getFloatBubbles().includes(brABubbles[0]), true, 'timelineCanvas rebuild must preserve surviving bubble DOM node');
    const cp1RowBefore = h.getDynamicRows().find((r) => r.dataset.checkpointId === 'cp:p_w1:br_a');
    assert.ok(cp1RowBefore, 'cp1 wave_checkpoint row must exist after v56-settled-mid');
    const prevEstablishedY = cp1RowBefore.querySelector('.rail-avatar').getBoundingClientRect().top + 10;

    // Now br_b finishes (mid-wave above settled thinking row): spine segments above establishedY MUST remain completely static!
    h.advanceNow(200);
    await h.pushNodes([
      {
        id: 'p_hist',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '01:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist_done', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '历史已完成' }
        ]
      },
      {
        id: 'p_w1',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:01:00',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_a', lane: 'subagent', providerLabel: 'Scout A · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.1, briefSummary: '核查 A 完成' },
          { id: 'br_b', lane: 'subagent', providerLabel: 'Scout B · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 4.8, briefSummary: '核查 B 完成' },
          { id: 'br_c', lane: 'subagent', providerLabel: 'Scout C · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核查 C' }
        ]
      }
    ], 'v56-br-b-done', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 2/3 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    h.advanceNow(2000);
    h.runDueTimeouts();

    const spineLayer = h.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer');
    const animatedSpineLines = h.collectNodes(spineLayer, (n) => (
      (n.tag === 'line' || n.tag === 'path') &&
      (n.attrs?.['data-flow-anim'] === '1' || n.classList?.contains('svg-flow-draw') || n.classList?.contains('svg-line-draw'))
    ));
    const replayedAboveEstablished = animatedSpineLines.filter((n) => Number(n.attrs?.y2 || 0) <= prevEstablishedY + 1);
    assert.equal(replayedAboveEstablished.length, 0, 'V5.6.3 monotonic spine must NEVER erase/re-animate laid spine segments at or above prevEstablishedY');
    assert.ok(animatedSpineLines.some((n) => Number(n.attrs?.y2 || 0) > prevEstablishedY + 1), 'V5.6.3 must extend only the new spine segment downward to newly created cp2');
    const v56Html = h.getHtml();
    const cp1Idx = v56Html.indexOf('data-checkpoint-id="cp:p_w1:br_a"');
    const cp2Idx = v56Html.indexOf('data-checkpoint-id="cp:p_w1:br_b"');
    assert.ok(cp1Idx >= 0 && cp2Idx > cp1Idx, 'both cp1 and cp2 must appear in order');
    const cp1Slice = v56Html.slice(cp1Idx, cp2Idx);
    assert.match(cp1Slice, /data-checkpoint-state="settled"[\s\S]*?已收回 1\/3 路/, 'cp1 must freeze as settled 1/3 without mutating label to 2/3');
    assert.doesNotMatch(cp1Slice, /已收回 2\/3 路/, 'cp1 must NOT be overwritten to 2/3');
    assert.match(v56Html, /data-checkpoint-id="cp:p_w1:br_b"[\s\S]*?data-checkpoint-state="waiting"[\s\S]*?已收回 2\/3 路，正在等待其余 1 路/, 'cp2 must appear as the new waiting 2/3 checkpoint');

    // Final branch br_c returns -> praise bubble appears; after BUBBLE_HOLD_MS (7500ms) bubbles fade out and clear
    h.advanceNow(1000);
    await h.pushNodes([
      {
        id: 'p_hist',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '01:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist_done', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '历史已完成' }
        ]
      },
      {
        id: 'p_w1',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:01:00',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_a', lane: 'subagent', providerLabel: 'Scout A · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.1, briefSummary: '核查 A 完成' },
          { id: 'br_b', lane: 'subagent', providerLabel: 'Scout B · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 4.8, briefSummary: '核查 B 完成' },
          { id: 'br_c', lane: 'subagent', providerLabel: 'Scout C · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 5.8, briefSummary: '核查 C 完成' }
        ]
      }
    ], 'v56-all-done', { liveActivity: { active: true, phase: 'integrating', label: '3 路已全部到齐，正在整合回传并思考', model: 'gemini-4-neon', isHostRunning: true } });
    // V5.6.3: cp2 entry is still finishing when v56-all-done arrives, so the V5.5.1 mutex queues batchId=5 (scrollLeadMs=4025ms) before br_c return + merge quiet beat (+6260ms).
    h.advanceNow(6400);
    h.runDueTimeouts();
    const praiseBubble = h.getFloatBubbles().find((b) => b.dataset.bubbleKind === 'praise');
    assert.ok(praiseBubble && praiseBubble.classList.contains('is-visible'), 'wave merge must show praise floating bubble');

    // Hold 7000ms -> still visible; +550ms (7550ms > 7500ms) -> is-fading-out; +300ms -> removed cleanly
    h.advanceNow(7000);
    h.runDueTimeouts();
    assert.equal(praiseBubble.classList.contains('is-fading-out'), false, 'bubble must remain visible before BUBBLE_HOLD_MS=7500ms');
    h.advanceNow(550);
    h.runDueTimeouts();
    assert.equal(praiseBubble.classList.contains('is-fading-out'), true, 'bubble must enter is-fading-out after BUBBLE_HOLD_MS=7500ms');
    h.advanceNow(300);
    h.runDueTimeouts();
    assert.equal(h.getFloatBubbles().includes(praiseBubble), false, 'bubble must be removed from DOM after fade-out');

    // Toggle interactionTone off -> immediately clears any active bubbles
    await h.pushNodes([
      {
        id: 'p_hist',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '01:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist_done', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.5, briefSummary: '历史已完成' }
        ]
      },
      {
        id: 'p_w1',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:01:00',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'br_a', lane: 'subagent', providerLabel: 'Scout A · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.1, briefSummary: '核查 A 完成' },
          { id: 'br_b', lane: 'subagent', providerLabel: 'Scout B · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 4.8, briefSummary: '核查 B 完成' },
          { id: 'br_c', lane: 'subagent', providerLabel: 'Scout C · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 5.8, briefSummary: '核查 C 完成' }
        ]
      },
      {
        id: 'p_w2',
        kind: 'planner',
        stepIndex: 8,
        timestamp: '01:02:00',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_d', lane: 'subagent', providerLabel: 'Scout D · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '新波次 D' }
        ]
      }
    ], 'v56-w2-dispatch');
    h.advanceNow(3200);
    h.runDueTimeouts();
    assert.ok(h.getFloatBubbles().length > 0);
    const dspBtn = h.ids.get('dspInteractionBtn');
    h.emit(dspBtn, 'click', {});
    assert.equal(h.getFloatBubbles().length, 0, 'disabling interactionTone must immediately clear floating bubbles');
  }

  // 4. Bottom cushion absorption on thinking handoff + sticky threshold + retractElapsedMs alignment with scrollLeadMs
  {
    const hCush = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialLiveActivity: { active: true, phase: 'integrating', label: '整合回传中', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [
        { id: 'u_cush', kind: 'user', stepIndex: 1, timestamp: '01:10:00', content: '缓冲垫测试' }
      ]
    });
    hCush.setAsyncRaf(true);
    hCush.timelineScroll.scrollHeight = 520;
    hCush.timelineScroll.scrollTop = 220;
    hCush.ids.get('timelineScroll').getBoundingClientRect = () => ({ left: 0, top: 0, width: 340, height: 300, right: 340, bottom: 300 });

    // Thinking -> handoff planner grows scrollHeight by +25px (within 72px max absorb) while last row bottom (136) leaves >= 24px breathing space (300 - 136 = 164px)
    hCush.setNextScrollHeight(545);
    hCush.advanceNow(300);
    await hCush.pushNodes([
      { id: 'u_cush', kind: 'user', stepIndex: 1, timestamp: '01:10:00', content: '缓冲垫测试' },
      { id: 'p_cush', kind: 'planner', stepIndex: 2, timestamp: '01:10:04', hasRealText: true, conclusion: '思考卡交棒变正式结论卡，增高 25px 由底部缓冲垫吃掉' }
    ], 'v56-cushion-handoff', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    assert.equal(hCush.timelineScroll.scrollTop, 220, 'handoff height growth absorbed by bottom cushion must NOT move camera scrollTop');
    assert.equal(hCush.getPendingRafCount(), 1, 'cushion absorption must only queue drawSvg rAF (no scroll rAF)');
    assert.equal(hCush.ids.get('jumpLatestBtn').classList.contains('hidden'), true, 'jumpLatestBtn must stay hidden within cushion sticky range');
    hCush.stepRaf();

    // When scrollHeight grows beyond 72px cushion (after handoff settles) -> smooth camera scroll triggers
    hCush.advanceNow(500);
    hCush.setNextScrollHeight(700);
    await hCush.pushNodes([
      { id: 'u_cush', kind: 'user', stepIndex: 1, timestamp: '01:10:00', content: '缓冲垫测试' },
      { id: 'p_cush', kind: 'planner', stepIndex: 2, timestamp: '01:10:04', hasRealText: true, conclusion: '思考卡交棒变正式结论卡' },
      {
        id: 'p_ret',
        kind: 'planner',
        stepIndex: 3,
        timestamp: '01:10:05',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_ret', lane: 'subagent', providerLabel: 'Worker · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '运行中' }
        ]
      }
    ], 'v56-cush-grow');
    assert.equal(hCush.getPendingRafCount(), 2);
    hCush.advanceNow(1200);
    hCush.stepRaf();
    assert.equal(hCush.timelineScroll.scrollTop, 400);

    // merge-return accompanied by large scroll (>72px) -> scrollLeadMs delays merge-return; retractElapsedMs goes negative & cleanup timer covers lead+180ms
    hCush.setNextScrollHeight(860);
    hCush.advanceNow(4000);
    await hCush.pushNodes([
      { id: 'u_cush', kind: 'user', stepIndex: 1, timestamp: '01:10:00', content: '缓冲垫测试' },
      { id: 'p_cush', kind: 'planner', stepIndex: 2, timestamp: '01:10:04', hasRealText: true, conclusion: '思考卡交棒变正式结论卡' },
      {
        id: 'p_ret',
        kind: 'planner',
        stepIndex: 3,
        timestamp: '01:10:05',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_ret', lane: 'subagent', providerLabel: 'Worker · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '归队完成' }
        ]
      },
      { id: 'p_after', kind: 'planner', stepIndex: 4, timestamp: '01:10:08', hasRealText: true, conclusion: '触发滚屏让 merge-return 延后' }
    ], 'v56-retract-lead');
    const brRetRow = hCush.getDynamicRows().find((r) => r.dataset.branchId === 'br_ret');
    const retractElapsedAfterStamp = Number(String(brRetRow?.style?.getPropertyValue('--retract-elapsed') || '0').replace(/ms$/, ''));
    assert.ok(retractElapsedAfterStamp < 0, `stampBatchScrollLead must propagate negative --retract-elapsed on scroll-delayed merge-return (got ${retractElapsedAfterStamp})`);
    const retAvs = hCush.getRetractAvatars();
    assert.equal(retAvs.length, 1);
    // At +250ms (still during scroll lead before retract finishes), ring must NOT be stripped prematurely
    hCush.advanceNow(250);
    hCush.runDueTimeouts();
    assert.equal(retAvs[0].classList.contains('is-ring-retracting'), true, 'ring retract timer must wait for scrollLeadMs + 180ms before cleanup');
    // After scrollLeadMs + 180ms elapses, ring cleans up cleanly
    hCush.advanceNow(Math.abs(retractElapsedAfterStamp) + 300);
    hCush.runDueTimeouts();
    assert.equal(retAvs[0].classList.contains('is-ring-retracting'), false);

    // enqueueDeferredScroll single-slot merge must use Math.max(prev.runAtMs, job.runAtMs) so later batch never cuts off active animation early
    hCush.advanceNow(2500);
    hCush.stepRaf();
    const baseNodesForDefer = [
      { id: 'u_cush', kind: 'user', stepIndex: 1, timestamp: '01:10:00', content: '缓冲垫测试' },
      { id: 'p_cush', kind: 'planner', stepIndex: 2, timestamp: '01:10:04', hasRealText: true, conclusion: '思考卡交棒变正式结论卡' },
      {
        id: 'p_ret',
        kind: 'planner',
        stepIndex: 3,
        timestamp: '01:10:05',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_ret', lane: 'subagent', providerLabel: 'Worker · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '归队完成' }
        ]
      },
      { id: 'p_after', kind: 'planner', stepIndex: 4, timestamp: '01:10:08', hasRealText: true, conclusion: '触发滚屏让 merge-return 延后' }
    ];
    hCush.setNextScrollHeight(1060);
    await hCush.pushNodes([
      ...baseNodesForDefer,
      { id: 'p_d1', kind: 'planner', stepIndex: 5, timestamp: '01:10:12', hasRealText: true, conclusion: '首批滚屏动画中' }
    ], 'v56-defer-1');
    hCush.setNextScrollHeight(1260);
    await hCush.pushNodes([
      ...baseNodesForDefer,
      { id: 'p_d1', kind: 'planner', stepIndex: 5, timestamp: '01:10:12', hasRealText: true, conclusion: '首批滚屏动画中' },
      {
        id: 'p_d2',
        kind: 'planner',
        stepIndex: 6,
        timestamp: '01:10:13',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_d2', lane: 'subagent', providerLabel: 'Worker2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '二批运行' }
        ]
      }
    ], 'v56-defer-2');
    hCush.advanceNow(100);
    hCush.setNextScrollHeight(1460);
    await hCush.pushNodes([
      ...baseNodesForDefer,
      { id: 'p_d1', kind: 'planner', stepIndex: 5, timestamp: '01:10:12', hasRealText: true, conclusion: '首批滚屏动画中' },
      {
        id: 'p_d2',
        kind: 'planner',
        stepIndex: 6,
        timestamp: '01:10:13',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_d2', lane: 'subagent', providerLabel: 'Worker2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '二批运行' }
        ]
      },
      { id: 'p_d3', kind: 'planner', stepIndex: 7, timestamp: '01:10:14', hasRealText: true, conclusion: '三批入槽等二批播完' }
    ], 'v56-defer-3');
    // Advance past p_d1 scroll end (1000ms) while p_d2 is still active -> deferred scroll must NOT fire prematurely
    hCush.advanceNow(1050);
    hCush.stepRaf();
    hCush.runDueTimeouts();
    assert.ok(hCush.timelineScroll.scrollTop < 1160, `merged deferred scroll must wait for later runAtMs instead of cutting off early (scrollTop=${hCush.timelineScroll.scrollTop})`);
    // Once p_d2 finishes, merged deferred scroll must advance to the final target
    hCush.advanceNow(8000);
    hCush.runDueTimeouts();
    hCush.advanceNow(2000);
    hCush.stepRaf();
    assert.equal(hCush.timelineScroll.scrollTop, 1160, 'merged deferred scroll must complete to final target after later batch settles');
    // Non-choreo scroll update (batchId: 0) while active animation runs must NOT cut off animation early
    const prevTopBeforeZero = hCush.timelineScroll.scrollTop;
    hCush.setNextScrollHeight(1660);
    await hCush.pushNodes([
      ...baseNodesForDefer,
      { id: 'p_d1', kind: 'planner', stepIndex: 5, timestamp: '01:10:12', hasRealText: true, conclusion: '首批滚屏动画中' },
      {
        id: 'p_d2',
        kind: 'planner',
        stepIndex: 6,
        timestamp: '01:10:13',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_d2', lane: 'subagent', providerLabel: 'Worker2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '二批运行' }
        ]
      },
      { id: 'p_d3', kind: 'planner', stepIndex: 7, timestamp: '01:10:14', hasRealText: true, conclusion: '三批入槽等二批播完' },
      { id: 'p_d4', kind: 'planner', stepIndex: 8, timestamp: '01:10:15', hasRealText: true, conclusion: '四批触发非零动画' }
    ], 'v56-defer-4');
    hCush.advanceNow(100);
    hCush.setNextScrollHeight(1860);
    await hCush.pushNodes([
      ...baseNodesForDefer,
      { id: 'p_d1', kind: 'planner', stepIndex: 5, timestamp: '01:10:12', hasRealText: true, conclusion: '首批滚屏动画中' },
      {
        id: 'p_d2',
        kind: 'planner',
        stepIndex: 6,
        timestamp: '01:10:13',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_d2', lane: 'subagent', providerLabel: 'Worker2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '二批运行' }
        ]
      },
      { id: 'p_d3', kind: 'planner', stepIndex: 7, timestamp: '01:10:14', hasRealText: true, conclusion: '三批入槽等二批播完' },
      { id: 'p_d4', kind: 'planner', stepIndex: 8, timestamp: '01:10:15', hasRealText: true, conclusion: '四批触发非零动画，补充说明触发重新排版' }
    ], 'v56-defer-5-zero');
    assert.ok(hCush.timelineScroll.scrollTop <= prevTopBeforeZero + 200, 'non-choreo batchId=0 update must not jump past active choreo animation');
  }
});

test('V5.6.1 big foreground bubbles, quiet-beat timing, click-dismiss, zero first-frame jump, launch-window running guard, thinking relay, active spine lock & dialogue ID stability', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  validateDomIds(indexHtml, [{ relPath: 'app.js', code: appJs }]);

  // 1. CSS contracts for V5.6.1 big foreground comic bubble & widened drawer row gap
  assert.match(stylesCss, /body\.is-drawer-mode\s+\.timeline-rows\s*\{[^}]*gap:\s*18px;/);
  assert.match(stylesCss, /\.float-bubble\s*\{[^}]*font-size:\s*12\.5px;[^}]*line-height:\s*1\.45;[^}]*font-weight:\s*600;/);
  assert.match(stylesCss, /\.float-bubble\s*\{[^}]*overflow:\s*visible;/);
  assert.match(stylesCss, /\.float-bubble::before,\s*\.float-bubble::after\s*\{/);
  assert.match(stylesCss, /\.float-bubble-text\s*\{[^}]*-webkit-line-clamp:\s*2;/);
  assert.match(stylesCss, /\.float-bubble\.is-visible\s*\{[^}]*pointer-events:\s*auto;[^}]*cursor:\s*pointer;/);
  assert.match(stylesCss, /\.float-bubble\.is-fading-out\s*\{[^}]*pointer-events:\s*none;/);
  assert.match(stylesCss, /:root\[data-resolved-theme="dark"\]\s+\.float-bubble\s*\{[^}]*--bubble-bg:/);

  // 2. parser.mjs: launch-window running guard (invoke_subagent & run_workflow), server restart -> blocked, dialogue_group stable ID, PASSIVE_WAIT_CLAUSE_RE colon/ellipsis guards
  {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v561-parser-'));
    try {
      const brainDir = path.join(tmpRoot, 'brain');
      const convId = 'conv_v561_launch_11111';
      const convWf = 'conv_v561_wf_22222222';
      const convRst = 'conv_v561_rst_3333333';
      const convDlg = 'conv_v561_dlg_4444444';
      const convNeg = 'conv_v561_neg_5555555';
      for (const cid of [convId, convWf, convRst, convDlg, convNeg]) {
        fs.mkdirSync(path.join(brainDir, cid, '.system_generated', 'logs'), { recursive: true });
      }
      const parseConv = (cid, lines) => {
        const tp = path.join(brainDir, cid, '.system_generated', 'logs', 'transcript.jsonl');
        fs.writeFileSync(tp, lines.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8');
        return parseConversationTimeline(cid, {
          brainDir,
          apiDataDir: path.join(tmpRoot, 'api'),
          lineage: { entries: {}, childrenMap: new Map() },
          summaries: new Map([[cid, { title: cid, status: 'CASCADE_RUN_STATUS_RUNNING', isHostRunning: true }]])
        });
      };

      // invoke_subagent with NO genericStep yet (3s launch window) -> running + scan runningCount > 0
      const baseDispatch = [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-20T01:00:00+08:00', content: '启动三路' },
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-20T01:00:01+08:00',
          model: 'gemini-4-neon',
          content: '发车测试',
          tool_calls: [
            { id: 's1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'Scout 1', Prompt: '1' } }
          ]
        }
      ];
      const tlNoGeneric = parseConv(convId, baseDispatch);
      const brNoGen = tlNoGeneric.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.equal(brNoGen?.status, 'running', 'invoke_subagent without genericStep must be running instead of fake ok');
      assert.equal(brNoGen?.statusLabel, '第 1 轮启动中');
      const scanNoGen = listRecentConversations(10, { brainDir, summaries: new Map() }).find((r) => r.id === convId);
      assert.ok(scanNoGen?.runningCount >= 1, `scanConversationEntry must count launch-window invoke_subagent as running (got ${scanNoGen?.runningCount})`);

      // invoke_subagent with genericStep.status === 'RUNNING' and no conversationId -> running
      const tlGenRun = parseConv(convId, [
        ...baseDispatch,
        { type: 'GENERIC', step_index: 2, status: 'RUNNING', created_at: '2026-12-20T01:00:02+08:00', content: '' }
      ]);
      const brGenRun = tlGenRun.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.equal(brGenRun?.status, 'running', 'invoke_subagent with RUNNING genericStep and no subUuid must be running');
      assert.equal(brGenRun?.statusLabel, '第 1 轮执行中');

      // run_workflow launch window -> running + scan runningCount > 0
      const wfDispatch = [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-20T01:00:00+08:00', content: '启动工作流' },
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-20T01:00:01+08:00',
          model: 'gemini-4-neon',
          content: '工作流启动',
          tool_calls: [
            { id: 'wf1', name: 'run_workflow', args: { Description: '批量核验', ScriptPath: 'x.py' } }
          ]
        }
      ];
      const tlWf = parseConv(convWf, wfDispatch);
      const brWf = tlWf.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.equal(brWf?.status, 'running', 'run_workflow without genericStep must be running');
      assert.equal(brWf?.statusLabel, '工作流启动中');
      const scanWf = listRecentConversations(10, { brainDir, summaries: new Map() }).find((r) => r.id === convWf);
      assert.ok(scanWf?.runningCount >= 1, 'scanConversationEntry must count launch-window run_workflow as running');

      // Server restart during launch window -> blocked (not stuck running)
      const tlRst = parseConv(convRst, [
        ...baseDispatch,
        { type: 'SYSTEM_MESSAGE', step_index: 2, created_at: '2026-12-20T01:00:05+08:00', content: '<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-20T01:00:05+08:00 sender=system content=[Notice] All your subagents and background tasks have been stopped due to server restart.\n</SYSTEM_MESSAGE>' }
      ]);
      const brRst = tlRst.nodes.find((n) => n.kind === 'planner')?.branches?.[0];
      assert.equal(brRst?.status, 'blocked', 'launch-window invoke_subagent hit by server restart must become blocked');
      assert.equal(brRst?.statusLabel, '服务重启中断');

      // dialogue_group stable ID: dlg-${first.stepIndex} stays constant when new exchange merges in, while contentHash updates
      const tlDlg1 = parseConv(convDlg, [
        { type: 'USER_INPUT', step_index: 10, created_at: '2026-12-20T01:00:00+08:00', content: '我们先对齐一下这个功能的设计方向和界面层级，看是不是先把气泡放大一点再加个指向头像的小尖角，同时保证暗色模式足够清晰不会融进背景里。' },
        { type: 'PLANNER_RESPONSE', step_index: 11, created_at: '2026-12-20T01:00:03+08:00', model: 'gemini-4-neon', content: '同意，我们可以先把浮层气泡字号提到 12.5px 并增加高对比描边与左下角小尖角，同时等上游卡片和连线完全落稳后再单独弹出来，避免视觉上抢戏。' }
      ]);
      const dlg1 = tlDlg1.nodes.find((n) => n.kind === 'dialogue_group');
      assert.ok(dlg1, 'initial dialogue_group must exist');
      assert.equal(dlg1.id, 'dlg-10', 'dialogue_group ID must use fixed dlg-${first.stepIndex}');
      const tlDlg2 = parseConv(convDlg, [
        { type: 'USER_INPUT', step_index: 10, created_at: '2026-12-20T01:00:00+08:00', content: '我们先对齐一下这个功能的设计方向和界面层级，看是不是先把气泡放大一点再加个指向头像的小尖角，同时保证暗色模式足够清晰不会融进背景里。' },
        { type: 'PLANNER_RESPONSE', step_index: 11, created_at: '2026-12-20T01:00:03+08:00', model: 'gemini-4-neon', content: '同意，我们可以先把浮层气泡字号提到 12.5px 并增加高对比描边与左下角小尖角，同时等上游卡片和连线完全落稳后再单独弹出来，避免视觉上抢戏。' },
        { type: 'USER_INPUT', step_index: 12, created_at: '2026-12-20T01:00:10+08:00', content: '很好，顺便再加一条点击气泡可以立刻关掉，鼠标悬停气泡的时候暂停消失倒计时。' },
        { type: 'PLANNER_RESPONSE', step_index: 13, created_at: '2026-12-20T01:00:12+08:00', model: 'gemini-4-neon', content: '没问题，悬停时会保持 100% 清晰并在右侧显示关闭小叉，移开后继续按剩余时长自动淡出。' }
      ]);
      const dlg2 = tlDlg2.nodes.find((n) => n.kind === 'dialogue_group');
      assert.equal(dlg2?.id, 'dlg-10', 'dialogue_group ID must remain dlg-10 after merging new turn');
      assert.notEqual(dlg2?.contentHash, dlg1?.contentHash, 'contentHash must still update when new turn merges into dialogue_group');

      // PASSIVE_WAIT_CLAUSE_RE negative guard: full-width colon & ellipsis must NOT be swallowed
      const tlNeg = parseConv(convNeg, [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-20T01:00:00+08:00', content: '核验负向拦截' },
        {
          type: 'PLANNER_RESPONSE',
          step_index: 1,
          created_at: '2026-12-20T01:00:01+08:00',
          model: 'gemini-4-neon',
          content: '派发三路',
          tool_calls: [
            { id: 'n1', name: 'invoke_subagent', args: { TypeName: 'research', Role: 'S1', Prompt: '1' } }
          ]
        },
        { type: 'PLANNER_RESPONSE', step_index: 2, created_at: '2026-12-20T01:00:02+08:00', model: 'gemini-4-neon', content: '3 路已发车：第 1 路先改样式' },
        { type: 'PLANNER_RESPONSE', step_index: 3, created_at: '2026-12-20T01:00:03+08:00', model: 'gemini-4-neon', content: '各路已派出……顺便注意端口占用' }
      ]);
      assert.equal(tlNeg.nodes.filter((n) => n.kind === 'planner').length, 3, 'clauses containing full-width colon or ellipsis must remain visible planner nodes');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }

  // 3. app.js: click-dismiss + hover pause/resume + zero first-frame jump on fork with prework + running cancels stale deliver + stagger timing
  {
    const h = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialNodes: [
        { id: 'u_1', kind: 'user', stepIndex: 1, timestamp: '01:00:00', content: 'V5.6.1 演示' }
      ]
    });

    await h.pushNodes([
      { id: 'u_1', kind: 'user', stepIndex: 1, timestamp: '01:00:00', content: 'V5.6.1 演示' },
      {
        id: 'p_pre',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:00:02',
        model: 'gemini-4-neon',
        hasRealText: true,
        conclusion: '正在派发 3 路并发核验',
        branches: [
          { id: 'br_1', lane: 'subagent', providerLabel: 'Scout 1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '启动中', briefSummary: '核验 1' },
          { id: 'br_2', lane: 'subagent', providerLabel: 'Scout 2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '启动中', briefSummary: '核验 2' },
          { id: 'br_3', lane: 'subagent', providerLabel: 'Scout 3 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '启动中', briefSummary: '核验 3' }
        ]
      }
    ], 'v561-pre-dispatch');

    // Wait for dispatch bubble first frame (scrollLead + prework card settle + 280ms quiet beat) and verify left/top match syncBubbleOverlayPositions (no first-frame jump)
    h.advanceNow(2800);
    h.runDueTimeouts();
    const dispBubble = h.getFloatBubbles().find((b) => b.dataset.bubbleKind === 'dispatch');
    assert.ok(dispBubble, 'dispatch bubble must appear after prework card settles + 280ms quiet beat');
    const firstLeft = dispBubble.style.getPropertyValue('left') || dispBubble.style.left;
    const firstTop = dispBubble.style.getPropertyValue('top') || dispBubble.style.top;
    // Trigger resize -> re-runs drawGitGraphSvg + syncBubbleOverlayPositions
    for (const fn of h.winListeners.get('resize') || []) fn();
    const syncedLeft = dispBubble.style.getPropertyValue('left') || dispBubble.style.left;
    const syncedTop = dispBubble.style.getPropertyValue('top') || dispBubble.style.top;
    assert.equal(firstLeft, syncedLeft, 'fork dispatch bubble left must NOT jump between first frame and sync pass');
    assert.equal(firstTop, syncedTop, 'fork dispatch bubble top must NOT jump between first frame and sync pass');

    // Verify 3-lane ack stagger (+360ms each)
    h.advanceNow(2800);
    h.runDueTimeouts();
    const ackBubbles = h.getFloatBubbles().filter((b) => b.dataset.bubbleKind === 'ack');
    assert.equal(ackBubbles.length, 3, 'all 3 ack bubbles must appear after staggered quiet beats');

    // Hover pause & resume hold countdown on br_1 ack bubble
    const b1 = ackBubbles.find((b) => b.dataset.targetId === 'br_1');
    assert.ok(b1);
    h.emit(b1, 'mouseenter', {});
    assert.equal(b1.classList.contains('is-bubble-hovered'), true);
    h.advanceNow(12000);
    h.runDueTimeouts();
    assert.equal(b1.classList.contains('is-fading-out'), false, 'hovered bubble must pause auto-dismiss countdown');
    h.emit(b1, 'mouseleave', {});
    assert.equal(b1.classList.contains('is-bubble-hovered'), false);

    // Click-to-dismiss stops propagation and fades out immediately
    let propagated = false;
    h.emit(b1, 'click', { stopPropagation: () => { propagated = true; } });
    assert.equal(propagated, true, 'clicking bubble must call stopPropagation');
    assert.equal(b1.classList.contains('is-fading-out'), true, 'clicking bubble must enter is-fading-out immediately');
    h.advanceNow(320);
    h.runDueTimeouts();
    assert.equal(h.getFloatBubbles().includes(b1), false, 'clicked bubble must be removed after fade-out');

    // Running guard: transition br_2 ok -> back to running before deliver fires -> stale deliver must be cancelled
    await h.pushNodes([
      { id: 'u_1', kind: 'user', stepIndex: 1, timestamp: '01:00:00', content: 'V5.6.1 演示' },
      {
        id: 'p_pre',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:00:02',
        model: 'gemini-4-neon',
        hasRealText: true,
        conclusion: '正在派发 3 路并发核验',
        branches: [
          { id: 'br_1', lane: 'subagent', providerLabel: 'Scout 1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '启动中', briefSummary: '核验 1' },
          { id: 'br_2', lane: 'subagent', providerLabel: 'Scout 2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.2, briefSummary: '短暂误判' },
          { id: 'br_3', lane: 'subagent', providerLabel: 'Scout 3 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '启动中', briefSummary: '核验 3' }
        ]
      }
    ], 'v561-br2-brief-ok');
    await h.pushNodes([
      { id: 'u_1', kind: 'user', stepIndex: 1, timestamp: '01:00:00', content: 'V5.6.1 演示' },
      {
        id: 'p_pre',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '01:00:02',
        model: 'gemini-4-neon',
        hasRealText: true,
        conclusion: '正在派发 3 路并发核验',
        branches: [
          { id: 'br_1', lane: 'subagent', providerLabel: 'Scout 1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '启动中', briefSummary: '核验 1' },
          { id: 'br_2', lane: 'subagent', providerLabel: 'Scout 2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '核验 2' },
          { id: 'br_3', lane: 'subagent', providerLabel: 'Scout 3 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '启动中', briefSummary: '核验 3' }
        ]
      }
    ], 'v561-br2-back-running');
    h.advanceNow(3000);
    h.runDueTimeouts();
    const b2 = h.getFloatBubbles().find((b) => b.dataset.targetId === 'br_2');
    assert.ok(!b2 || b2.dataset.bubbleKind !== 'deliver', 'running branch must never pop stale deliver bubble');
  }

  // 4. Item 4: thinking relay (prevWasThinking && nextIsThinking with new planner/branch) queues thinking card behind upstream
  {
    const hRel = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      scrollable: true,
      initialLiveActivity: { active: true, phase: 'thinking', label: '正在思考', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [
        { id: 'u_rel', kind: 'user', stepIndex: 1, timestamp: '01:05:00', content: '接力思考测试' }
      ]
    });
    hRel.advanceNow(2500);
    await hRel.pushNodes([
      { id: 'u_rel', kind: 'user', stepIndex: 1, timestamp: '01:05:00', content: '接力思考测试' },
      { id: 'p_mid', kind: 'planner', stepIndex: 2, timestamp: '01:05:03', model: 'gemini-4-neon', hasRealText: true, conclusion: '中间主控步骤完成，继续下一步思考' }
    ], 'v561-think-relay', { liveActivity: { active: true, phase: 'thinking', label: '继续整合思考', model: 'gemini-4-neon', isHostRunning: true } });
    const thinkRowHtml = hRel.getHtml().match(/<div class="tl-row[^"]*is-thinking-row[^"]*"[^>]*>/)?.[0] || '';
    assert.match(thinkRowHtml, /is-node-choreo/, 'relayed thinking card after new planner node must be choreographed instead of appearing instantly');
  }

  // 5. Item 5: active spine lock — fork -> dot1 stays suspend, dot1 -> dot2 -> mergeRow stays bright active gradient
  {
    const hSp = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [
        {
          id: 'p_sp',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '01:10:00',
          model: 'gemini-4-neon',
          hasRealText: false,
          conclusion: '调度了 3 路并发协作',
          branches: [
            { id: 'sp_1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.0, briefSummary: '1 完' },
            { id: 'sp_2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2.0, briefSummary: '2 完' },
            { id: 'sp_3', lane: 'subagent', providerLabel: 'S3 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '3 跑' }
          ]
        }
      ]
    });
    const spineLayer = hSp.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer');
    const spineLines = hSp.collectNodes(spineLayer, (n) => n.tag === 'line');
    const suspendLines = spineLines.filter((l) => String(l.attrs?.stroke || '').includes('--spine-suspend'));
    const activeLines = spineLines.filter((l) => String(l.attrs?.stroke || '') === 'url(#agy-spine-gradient)');
    assert.equal(suspendLines.length, 1, 'only fork -> 1st merge dot should remain suspend grey when non-concurrent');
    assert.ok(activeLines.length >= 1, 'segments after 1st merge dot must lock bright active purple gradient instead of reverting grey');
    const suspMaxY = Math.max(...suspendLines.map((l) => Number(l.attrs?.y2 || 0)));
    const activeAfterSusp = activeLines.some((l) => Number(l.attrs?.y1 || 0) >= suspMaxY - 2);
    assert.equal(activeAfterSusp, true, 'bright active purple gradient must continue immediately after dot1');
  }
});

test('V5.6.2 serial relay chain, slim copy without corner quotes, frosted glass pill CSS/dot, true-completion yMerge crossings & R1 advisories', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  validateDomIds(indexHtml, [{ relPath: 'app.js', code: appJs }]);

  // 1. Frosted glass dark prism pill CSS contracts + 5px brand dot + fit-content width
  assert.match(stylesCss, /:root\[data-resolved-theme="dark"\]\s+\.float-bubble\s*\{[^}]*--bubble-bg:\s*rgba\(22,\s*25,\s*34,\s*0\.86\);/);
  assert.match(stylesCss, /\.float-bubble\s*\{[^}]*backdrop-filter:\s*blur\(12px\)\s*saturate\(135%\);/);
  assert.match(stylesCss, /\.float-bubble\s*\{[^}]*width:\s*fit-content;/);
  assert.match(stylesCss, /inset\s+0\s+1px\s+0/);
  assert.match(stylesCss, /\.float-bubble-dot\s*\{[^}]*width:\s*5px;[^}]*height:\s*5px;/);
  assert.match(appJs, /const BUBBLE_HOLD_MS = 7500;/);

  // 2. Slim copy pool static audit: every entry in PERSONA_VOICE_POOL / PLANNER_INTERACTION_POOL / MULTI_INTERACTION_POOL <= 12 chars (ignoring {n}/{done})
  const poolStart = appJs.indexOf('const PERSONA_VOICE_POOL = {');
  const poolEnd = appJs.indexOf('function hashString32(');
  assert.ok(poolStart > 0 && poolEnd > poolStart, 'interaction pools must be extractable');
  const pools = vm.runInNewContext(
    `${appJs.slice(poolStart, poolEnd)}\n;({ PERSONA_VOICE_POOL, PLANNER_INTERACTION_POOL, MULTI_INTERACTION_POOL })`
  );
  const checkPoolStrings = (obj, pathLabel) => {
    if (Array.isArray(obj)) {
      const seen = new Set();
      for (const s of obj) {
        const cleaned = String(s).replace(/\{(?:n|done)\}/g, '').replace(/\s+/g, '');
        assert.ok(cleaned.length >= 2 && cleaned.length <= 12, `${pathLabel}: "${s}" must be slim (got ${cleaned.length} chars)`);
        assert.equal(seen.has(s), false, `${pathLabel}: duplicate phrase "${s}"`);
        seen.add(s);
      }
      return;
    }
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        checkPoolStrings(v, `${pathLabel}.${k}`);
      }
    }
  };
  checkPoolStrings(pools.PERSONA_VOICE_POOL, 'PERSONA_VOICE_POOL');
  checkPoolStrings(pools.PLANNER_INTERACTION_POOL, 'PLANNER_INTERACTION_POOL');
  checkPoolStrings(pools.MULTI_INTERACTION_POOL, 'MULTI_INTERACTION_POOL');

  // 3. Serial relay chain: user -> __live_thinking__ (same-batch, cross-batch, thinking+new user relay)
  {
    // 3a. Same-batch new user + liveActivity thinking
    const hSame = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [
        { id: 'p_prev', kind: 'planner', stepIndex: 1, timestamp: '02:00:00', hasRealText: true, conclusion: '上一轮已收尾' }
      ]
    });
    await hSame.pushNodes([
      { id: 'p_prev', kind: 'planner', stepIndex: 1, timestamp: '02:00:00', hasRealText: true, conclusion: '上一轮已收尾' },
      { id: 'u_new', kind: 'user', stepIndex: 2, timestamp: '02:00:05', content: '帮我精修四个体验点' }
    ], 'v562-relay-same', { liveActivity: { active: true, phase: 'thinking', label: '正在理解需求并思考', model: 'gemini-4-neon', isHostRunning: true } });

    const uRowSame = hSame.getDynamicRows().find((r) => r.dataset.rowId === 'u_new');
    const tRowSame = hSame.getDynamicRows().find((r) => r.dataset.rowType === 'thinking');
    const uCardOffSame = parseFloat(uRowSame?.style.getPropertyValue('--card-offset') || '1360');
    const tElapsedSame = parseFloat(tRowSame?.style.getPropertyValue('--flow-elapsed') || '0');
    assert.equal(tElapsedSame, -(Math.round(uCardOffSame) + 100), 'same-batch __live_thinking__ must wait exact user.cardOffsetMs + 100');

    const spineSame = hSame.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer');
    const uToThinkSegs = hSame.collectNodes(spineSame, (n) => n.tag === 'line' && Number(n.attrs?.y1 || 0) >= 60);
    assert.ok(uToThinkSegs.some((l) => parseFloat(l.styles.get('--draw-delay') || '0') > 0), 'user -> thinking spine segment must carry positive --draw-delay');

    // 3b. Cross-batch: poll 1 adds user, +300ms poll 2 adds thinking
    const hCross = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [
        { id: 'p_c0', kind: 'planner', stepIndex: 1, timestamp: '02:01:00', hasRealText: true, conclusion: '初始节点' }
      ]
    });
    await hCross.pushNodes([
      { id: 'p_c0', kind: 'planner', stepIndex: 1, timestamp: '02:01:00', hasRealText: true, conclusion: '初始节点' },
      { id: 'u_c1', kind: 'user', stepIndex: 2, timestamp: '02:01:02', content: '新发一条消息' }
    ], 'v562-relay-cross-1');
    const uCrossRow = hCross.getDynamicRows().find((r) => r.dataset.rowId === 'u_c1');
    const uCrossCardOff = parseFloat(uCrossRow?.style.getPropertyValue('--card-offset') || '1360');
    hCross.advanceNow(300);
    await hCross.pushNodes([
      { id: 'p_c0', kind: 'planner', stepIndex: 1, timestamp: '02:01:00', hasRealText: true, conclusion: '初始节点' },
      { id: 'u_c1', kind: 'user', stepIndex: 2, timestamp: '02:01:02', content: '新发一条消息' }
    ], 'v562-relay-cross-2', { liveActivity: { active: true, phase: 'thinking', label: '思考中', model: 'gemini-4-neon', isHostRunning: true } });
    const tCrossRow = hCross.getDynamicRows().find((r) => r.dataset.rowType === 'thinking');
    const tCrossElapsed = parseFloat(tCrossRow?.style.getPropertyValue('--flow-elapsed') || '0');
    assert.ok(tCrossElapsed < 0, `cross-batch thinking must still wait behind active user card (got ${tCrossElapsed})`);
    assert.equal(tCrossElapsed, -(Math.round(uCrossCardOff) + 100 - 300), 'cross-batch thinking must wait remaining user cardOffsetMs + 100');

    // 3c. Thinking already active when user sends another message -> re-choreo behind new user
    const hThinkUsr = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: true, phase: 'thinking', label: '思考中', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [
        { id: 'u_tu0', kind: 'user', stepIndex: 1, timestamp: '02:02:00', content: '第一句' }
      ]
    });
    hThinkUsr.advanceNow(2000);
    await hThinkUsr.pushNodes([
      { id: 'u_tu0', kind: 'user', stepIndex: 1, timestamp: '02:02:00', content: '第一句' },
      { id: 'u_tu1', kind: 'user', stepIndex: 2, timestamp: '02:02:04', content: '思考中追发一句' }
    ], 'v562-relay-tu', { liveActivity: { active: true, phase: 'thinking', label: '重新理解追发消息', model: 'gemini-4-neon', isHostRunning: true } });
    const tuThinkRow = hThinkUsr.getDynamicRows().find((r) => r.dataset.rowType === 'thinking');
    assert.equal(tuThinkRow?.classList.contains('is-node-choreo'), true, 'thinking row must re-enter choreo when user sends message mid-thinking');
    assert.ok(parseFloat(tuThinkRow?.style.getPropertyValue('--flow-elapsed') || '0') < 0, 'relayed thinking behind new user must start with negative --flow-elapsed');
  }

  // 4. Float bubble: no 「」 quotes, no forced minWidth, .float-bubble-dot as first child; standalone .speech-bubble retains 「」; R1 #1 ack dismisses cleanly
  {
    const hBub = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [
        { id: 'u_b', kind: 'user', stepIndex: 1, timestamp: '02:03:00', content: '气泡样式测试' }
      ]
    });
    await hBub.pushNodes([
      { id: 'u_b', kind: 'user', stepIndex: 1, timestamp: '02:03:00', content: '气泡样式测试' },
      {
        id: 'p_b',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '02:03:02',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_dot', lane: 'subagent', providerLabel: 'Scout · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '摸底' }
        ]
      }
    ], 'v562-bub-1');
    hBub.advanceNow(3000);
    hBub.runDueTimeouts();
    const ackBub = hBub.getFloatBubbles().find((b) => b.dataset.bubbleKey === 'branch:br_dot');
    assert.ok(ackBub, 'drawer ack floating bubble must appear');
    assert.equal(ackBub.dataset.bubbleText.includes('「') || ackBub.dataset.bubbleText.includes('」'), false, 'float bubble must NOT contain corner quotes');
    assert.equal(ackBub.style.getPropertyValue('minWidth') || ackBub.style.minWidth || '', '', 'float bubble must NOT force large minWidth');
    assert.equal(ackBub.children[0]?.className, 'float-bubble-dot', 'float bubble first child must be .float-bubble-dot');

    // R1 #1: flip br_dot ok (schedules pendingUpdate on ackBub, clears fadeTimer) -> flip back to running (cancels pendingUpdate) -> ack must still dismiss after BUBBLE_HOLD_MS
    await hBub.pushNodes([
      { id: 'u_b', kind: 'user', stepIndex: 1, timestamp: '02:03:00', content: '气泡样式测试' },
      {
        id: 'p_b',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '02:03:02',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_dot', lane: 'subagent', providerLabel: 'Scout · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1.1, briefSummary: '瞬时回执' }
        ]
      }
    ], 'v562-bub-brief-ok');
    await hBub.pushNodes([
      { id: 'u_b', kind: 'user', stepIndex: 1, timestamp: '02:03:00', content: '气泡样式测试' },
      {
        id: 'p_b',
        kind: 'planner',
        stepIndex: 2,
        timestamp: '02:03:02',
        model: 'gemini-4-neon',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_dot', lane: 'subagent', providerLabel: 'Scout · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '继续运行' }
        ]
      }
    ], 'v562-bub-back-run');
    hBub.advanceNow(7600);
    hBub.runDueTimeouts();
    assert.equal(ackBub.classList.contains('is-fading-out'), true, 'R1 #1: ack bubble must resume dismiss timer and fade out after pendingUpdate is cancelled');

    // Standalone (non-drawer) .speech-bubble keeps 「」 quotes
    const { ids: wideIds } = createAppTestSandbox({
      isDrawer: false,
      innerWidth: 1080,
      initialTimelines: [{
        id: 'conv_v562_wide_quotes',
        title: '独立版保留书名号',
        summary: { rounds: 1, branches: 1, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
        lineage: [],
        nodes: [{
          id: 'p_wq',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '02:03:00',
          model: 'gemini-4-neon',
          hasRealText: false,
          conclusion: '调度了 1 路并发协作',
          branches: [
            { id: 'br_wq', lane: 'subagent', providerLabel: 'Scout · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 1, briefSummary: '完成' }
          ]
        }]
      }]
    });
    await new Promise((r) => setTimeout(r, 40));
    assert.match(wideIds.get('timelineCanvas').innerHTML, /class="speech-text">「[^<]+」<\/span>/, 'standalone .speech-bubble must retain 「」 quotes');
  }

  // 5. True-completion-order yMerge & organic crossings + >4 lane cap + running holds + R1 #2 mid-wave active spine
  {
    const getMergeDotsByBranch = (h) => {
      const curveGroup = h.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-stroke-group');
      const haloGroup = h.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-halo-group');
      const map = new Map();
      for (const g of h.collectNodes(curveGroup, (n) => n.attrs?.class === 'svg-branch-group')) {
        const bid = g.attrs['data-branch-id'];
        const paths = g.children.filter((n) => n.tag === 'path' && n.attrs?.d);
        for (const p of paths) {
          const m = p.attrs.d.match(/,\s*([-\d.]+)\s+([-\d.]+)$/);
          if (m && Number(m[1]) < 20) {
            map.set(bid, Number(m[2]));
          }
        }
      }
      const halosByBranch = new Map();
      for (const g of h.collectNodes(haloGroup, (n) => n.attrs?.class === 'svg-branch-group')) {
        halosByBranch.set(g.attrs['data-branch-id'], g.children.filter((n) => n.attrs?.class === 'svg-curve-halo').length);
      }
      return { map, halosByBranch };
    };

    // 5a. In-order completion -> monotonic yMerge, 0 overpass halos on return curves
    const hOrder = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [{
        id: 'p_ord',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '02:04:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'ord_0', lane: 'subagent', providerLabel: 'S0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '0 先完' },
          { id: 'ord_1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: '1 中完' },
          { id: 'ord_2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 12, briefSummary: '2 后完' }
        ]
      }]
    });
    const ordHtml = hOrder.getHtml();
    assert.ok(ordHtml.indexOf('data-branch-id="ord_0"') < ordHtml.indexOf('data-branch-id="ord_1"') && ordHtml.indexOf('data-branch-id="ord_1"') < ordHtml.indexOf('data-branch-id="ord_2"'));
    const ordInfo = getMergeDotsByBranch(hOrder);
    assert.ok(ordInfo.map.get('ord_0') < ordInfo.map.get('ord_1') && ordInfo.map.get('ord_1') < ordInfo.map.get('ord_2'), 'in-order completion must have monotonic yMerge');
    const ordReturnHalos = (bid) => {
      const haloGroup = hOrder.svgChildren.find((c) => c.attrs?.class === 'svg-curve-layer')?.children?.find((c) => c.attrs?.class === 'svg-curve-halo-group');
      const g = hOrder.collectNodes(haloGroup, (n) => n.attrs?.class === 'svg-branch-group' && n.attrs?.['data-branch-id'] === bid)[0];
      return (g?.children || []).filter((n) => {
        if (n.attrs?.class !== 'svg-curve-halo') return false;
        const m = String(n.attrs.d || '').match(/,\s*([-\d.]+)\s+[-\d.]+$/);
        return m && Number(m[1]) < 30;
      }).length;
    };
    assert.equal(ordReturnHalos('ord_0') + ordReturnHalos('ord_1') + ordReturnHalos('ord_2'), 0, 'in-order completion must emit 0 return curve halos');

    // 5b. Reverse completion -> DOM locked origIdx, yMerge(rev_2) < yMerge(rev_1) < yMerge(rev_0) === mergeRow.axis.cy, even dot spacing, overpass halos emitted
    const hRev = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [{
        id: 'p_rev',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '02:05:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'rev_0', lane: 'subagent', providerLabel: 'S0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 12, briefSummary: '0 最后完' },
          { id: 'rev_1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: '1 中间完' },
          { id: 'rev_2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '2 最先完' }
        ]
      }]
    });
    const revHtml = hRev.getHtml();
    assert.ok(revHtml.indexOf('data-branch-id="rev_0"') < revHtml.indexOf('data-branch-id="rev_1"') && revHtml.indexOf('data-branch-id="rev_1"') < revHtml.indexOf('data-branch-id="rev_2"'), 'reverse completion must NOT reorder DOM cards');
    const revMergeRow = hRev.getDynamicRows().find((r) => r.dataset.rowType === 'merge');
    const revMergeAnchor = revMergeRow?.querySelector?.('.drawer-merge-anchor')?.getBoundingClientRect?.();
    const revMergeCy = revMergeAnchor ? (revMergeAnchor.top + revMergeAnchor.height / 2) : NaN;
    const revInfo = getMergeDotsByBranch(hRev);
    const y2 = revInfo.map.get('rev_2');
    const y1 = revInfo.map.get('rev_1');
    const y0 = revInfo.map.get('rev_0');
    assert.ok(y2 < y1 && y1 < y0, `reverse completion must merge in completion order (y2=${y2}, y1=${y1}, y0=${y0})`);
    assert.equal(y0, revMergeCy, 'true last-completed branch rev_0 must land on mergeRow.axis.cy');
    assert.ok(y1 - y2 >= 4 && y0 - y1 >= 4, `reverse-stacked merge dots must maintain clear spacing (gaps=${y1 - y2}, ${y0 - y1})`);
    assert.ok((revInfo.halosByBranch.get('rev_2') || 0) >= 1 && (revInfo.halosByBranch.get('rev_1') || 0) >= 1, 'reverse completion crossing inner rails must emit svg-curve-halo overpasses');
    const revCp1 = hRev.getDynamicRows().find((r) => r.dataset.checkpointId === 'cp:p_rev:rev_2');
    const revCp2 = hRev.getDynamicRows().find((r) => r.dataset.checkpointId === 'cp:p_rev:rev_1');
    assert.ok(revCp1 && revCp2, 'reverse completion must emit progressive wave_checkpoint rows for rev_2 and rev_1');
    assert.equal(revCp1.dataset.maxLane, '2', 'cp1 must hold staircase maxLane=2');
    assert.equal(revCp2.dataset.maxLane, '1', 'cp2 must hold staircase maxLane=1');
    assert.equal(revMergeRow.dataset.maxLane, '0', 'merge row must hold staircase maxLane=0');
    const revCp1Av = revCp1.querySelector('.rail-avatar').getBoundingClientRect();
    const revCp2Av = revCp2.querySelector('.rail-avatar').getBoundingClientRect();
    assert.ok(revCp1Av.top - y2 >= 10, `cp1 avatar clearance must be >=10px (got ${revCp1Av.top - y2})`);
    assert.ok(revCp2Av.top - y1 >= 10, `cp2 avatar clearance must be >=10px (got ${revCp2Av.top - y1})`);

    // 5c. >4 lanes expanded (5 branches, allocLane reuses lane 3 for cap_3 and cap_4) -> cap_3 late completion capped <= cap_4.rowBox.top - 2
    const hFive = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [{
        id: 'p_five',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '02:06:00',
        hasRealText: false,
        conclusion: '调度了 5 路并发协作',
        branches: [
          { id: 'cap_0', lane: 'subagent', providerLabel: 'S0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 20, briefSummary: '0 早完' },
          { id: 'cap_1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 21, briefSummary: '1 中完' },
          { id: 'cap_2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 22, briefSummary: '2 次完' },
          { id: 'cap_3', lane: 'subagent', providerLabel: 'S3 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 25, briefSummary: '3 最晚但受同轨封顶' },
          { id: 'cap_4', lane: 'subagent', providerLabel: 'S4 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 23, briefSummary: '4 同轨下方' }
        ]
      }]
    });
    const bundleCard = hFive.ids.get('timelineCanvas').querySelectorAll('[data-action]').find((c) => c.dataset.action === 'toggle-bundle');
    assert.ok(bundleCard, '5-branch wave must expose toggle-bundle');
    hFive.emit(bundleCard, 'click', { target: { closest: () => null } });
    const cap4Row = hFive.getDynamicRows().find((r) => r.dataset.branchId === 'cap_4');
    const cap4Top = cap4Row?.getBoundingClientRect?.().top;
    const fiveMergeRow = hFive.getDynamicRows().find((r) => r.dataset.rowType === 'merge');
    const fiveMergeAnchor = fiveMergeRow?.querySelector?.('.drawer-merge-anchor')?.getBoundingClientRect?.();
    const fiveMergeCy = fiveMergeAnchor ? (fiveMergeAnchor.top + fiveMergeAnchor.height / 2) : NaN;
    const fiveInfo = getMergeDotsByBranch(hFive);
    assert.ok(fiveInfo.map.get('cap_3') <= cap4Top - 2, `cap_3 yMerge (${fiveInfo.map.get('cap_3')}) must stay <= cap_4.rowBox.top - 2 (${cap4Top - 2})`);
    assert.equal(fiveInfo.map.get('cap_4'), fiveMergeCy, 'cap_4 (no nextSameLane) must receive wave merge anchor instead of capped cap_3');

    // 5d. Running branch holds cleanly at its own card (no return curve)
    const hRunHold = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [{
        id: 'p_rh',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '02:07:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'rh_run', lane: 'subagent', providerLabel: 'S0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '还在跑' },
          { id: 'rh_done', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '已先完' }
        ]
      }]
    });
    const rhInfo = getMergeDotsByBranch(hRunHold);
    assert.equal(rhInfo.map.has('rh_run'), false, 'running branch must stay stopped at its own card with no return merge curve');
    assert.equal(rhInfo.map.has('rh_done'), true, 'completed sibling branch must still draw its return merge curve');

    // 5e. R1 #2 semantic check: mid-wave planner row -> slot2 dot -> merge keeps active purple gradient
    const hMid = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialNodes: [
        {
          id: 'p_mw',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '02:08:00',
          timestampMs: 5000,
          hasRealText: false,
          conclusion: '调度了 2 路并发协作',
          branches: [
            { id: 'mw_1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 5, startMs: 5000, completedMs: 6000, briefSummary: '槽1' },
            { id: 'mw_2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 15, startMs: 5000, completedMs: 9000, briefSummary: '槽2' }
          ]
        },
        { id: 'p_mw_mid', kind: 'planner', stepIndex: 10, timestamp: '02:08:03', timestampMs: 8000, hasRealText: true, conclusion: '中间主控步骤' }
      ]
    });
    const midSpine = hMid.svgChildren.find((c) => c.attrs?.class === 'svg-spine-layer');
    const midPlannerRow = hMid.getDynamicRows().find((r) => r.dataset.rowId === 'p_mw_mid');
    const midPlannerCy = midPlannerRow.getBoundingClientRect().top + 20;
    const midAfterLines = hMid.collectNodes(midSpine, (n) => n.tag === 'line' && Number(n.attrs?.y1 || 0) >= midPlannerCy - 12);
    assert.ok(midAfterLines.length > 0 && midAfterLines.every((l) => String(l.attrs?.stroke || '') === 'url(#agy-spine-gradient)'), 'R1 #2: spine segments after non-fork mid-wave planner row must remain active purple gradient');
  }
});

test('V5.6.4 co-point return coalesce, 0px scale drift, drawer checkpoint parity & tight pacing', async () => {
  const getMergeDotsByBranch = (h) => {
    const anchorLayer = h.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer');
    const map = new Map();
    for (const g of h.collectNodes(anchorLayer, (n) => n.attrs?.class === 'svg-branch-group')) {
      const dot = g.children.find((n) => n.tag === 'circle' && n.classList?.contains?.('svg-merge-dot'));
      if (dot) map.set(g.attrs['data-branch-id'], Number(dot.attrs.cy));
    }
    return map;
  };
  const getRipplesAtY = (h, targetY) => {
    const anchorLayer = h.svgChildren.find((c) => c.attrs?.class === 'svg-anchor-layer');
    return h.collectNodes(anchorLayer, (n) => n.classList?.contains?.('svg-merge-impact-ripple'))
      .filter((r) => Math.round(Number(r.attrs?.cy)) === Math.round(targetY));
  };

  // 1. 2s live coalesce window: holds single return, merges 2nd return without extending deadline, emits 1 co-point & 1 ripple
  {
    const h = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_coal',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:00:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'b0', lane: 'subagent', providerLabel: 'B0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红轨' },
          { id: 'b1', lane: 'subagent', providerLabel: 'B1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '蓝轨' },
          { id: 'b2', lane: 'subagent', providerLabel: 'B2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '黄轨' }
        ]
      }]
    });
    // t=0: b1 finishes (no checkinNote, b0 & b2 still running)
    await h.pushNodes([{
      id: 'p_coal',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:00:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 'b0', lane: 'subagent', providerLabel: 'B0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红轨' },
        { id: 'b1', lane: 'subagent', providerLabel: 'B1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '蓝轨先回' },
        { id: 'b2', lane: 'subagent', providerLabel: 'B2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '黄轨' }
      ]
    }], 'v564-c1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/3 路，正在等待其余 2 路', model: 'gemini-4-neon', isHostRunning: true } });
    assert.equal(h.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 0, 'first return must be held during 2s coalesce window');
    assert.doesNotMatch(h.getHtml(), /data-row-type="thinking"/, 'coalesce hold must NOT flash bottom thinking card');

    // t=1000ms: b2 finishes -> still held, deadline NOT extended past t=2000ms
    h.advanceNow(1000);
    await h.pushNodes([{
      id: 'p_coal',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:00:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 'b0', lane: 'subagent', providerLabel: 'B0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红轨' },
        { id: 'b1', lane: 'subagent', providerLabel: 'B1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '蓝轨先回' },
        { id: 'b2', lane: 'subagent', providerLabel: 'B2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: '黄轨1s内跟回' }
      ]
    }], 'v564-c2', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 2/3 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    assert.equal(h.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 0, '2nd return inside 2s window must stay held');

    // t=1999ms: still 1ms before deadline
    h.advanceNow(999);
    h.runDueTimeouts();
    assert.equal(h.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 0, 'hold must NOT flush before 2000ms deadline');

    // t=2000ms: deadline hits (no extension from t=1000ms) -> single checkpoint 2/3, shared co-point, 1 ripple
    h.advanceNow(1);
    h.runDueTimeouts();
    const cps = h.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint');
    assert.equal(cps.length, 1, 'coalesced b1+b2 must emit exactly 1 wave_checkpoint');
    assert.equal(cps[0].dataset.checkpointId, 'cp:p_coal:b1+b2');
    assert.equal(cps[0].style.getPropertyValue('--merge-band-extra'), '', 'co-point checkpoint must NOT carry --merge-band-extra');
    assert.match(h.getHtml(), /已收回 2\/3 路/);
    const dots = getMergeDotsByBranch(h);
    assert.ok(Number.isFinite(dots.get('b1')) && Number.isFinite(dots.get('b2')));
    assert.equal(dots.get('b1'), dots.get('b2'), 'coalesced b1 and b2 must land on exact same yMerge');
    assert.equal(getRipplesAtY(h, dots.get('b1')).length, 1, 'co-point arrival must deduplicate impact ripple to exactly 1');
  }

  // 2. >2s separated returns -> strict sequential 1/3 -> 2/3 -> merge, settled dots never move
  {
    const hSeq = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_seq',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:05:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 't0', lane: 'subagent', providerLabel: 'T0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红' },
          { id: 't1', lane: 'subagent', providerLabel: 'T1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '蓝' },
          { id: 't2', lane: 'subagent', providerLabel: 'T2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '黄' }
        ]
      }]
    });
    await hSeq.pushNodes([{
      id: 'p_seq',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:05:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 't0', lane: 'subagent', providerLabel: 'T0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红' },
        { id: 't1', lane: 'subagent', providerLabel: 'T1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '蓝' },
        { id: 't2', lane: 'subagent', providerLabel: 'T2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '黄先完' }
      ]
    }], 'v564-s1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/3 路，正在等待其余 2 路', model: 'gemini-4-neon', isHostRunning: true } });
    hSeq.advanceNow(2000);
    hSeq.runDueTimeouts();
    const yT2_1 = getMergeDotsByBranch(hSeq).get('t2');
    assert.ok(Number.isFinite(yT2_1));
    assert.equal(hSeq.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 1);

    hSeq.advanceNow(500);
    await hSeq.pushNodes([{
      id: 'p_seq',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:05:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 't0', lane: 'subagent', providerLabel: 'T0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红' },
        { id: 't1', lane: 'subagent', providerLabel: 'T1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 14, briefSummary: '蓝次完' },
        { id: 't2', lane: 'subagent', providerLabel: 'T2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '黄先完' }
      ]
    }], 'v564-s2', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 2/3 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    hSeq.advanceNow(2000);
    hSeq.runDueTimeouts();
    const dots2 = getMergeDotsByBranch(hSeq);
    assert.equal(dots2.get('t2'), yT2_1, 'settled t2 dot must stay immovable after t1 arrives');
    assert.ok(dots2.get('t2') < dots2.get('t1'), 'sequential return must satisfy y(t2) < y(t1)');
    assert.equal(hSeq.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 2);

    hSeq.advanceNow(500);
    await hSeq.pushNodes([{
      id: 'p_seq',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:05:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 't0', lane: 'subagent', providerLabel: 'T0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 18, briefSummary: '红压轴' },
        { id: 't1', lane: 'subagent', providerLabel: 'T1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 14, briefSummary: '蓝次完' },
        { id: 't2', lane: 'subagent', providerLabel: 'T2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '黄先完' }
      ]
    }], 'v564-s3', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    const dots3 = getMergeDotsByBranch(hSeq);
    assert.equal(dots3.get('t2'), yT2_1, 'settled t2 dot must stay immovable at final merge');
    assert.ok(dots3.get('t2') < dots3.get('t1') && dots3.get('t1') < dots3.get('t0'), 'final dots must preserve y(t2) < y(t1) < y(t0)');
  }

  // 3a. All branches finish -> immediate flush without waiting full 2s, shared receiveY, data-empty-merge="1"
  {
    const hAll = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_all',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:10:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'f0', lane: 'subagent', providerLabel: 'F0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路0' },
          { id: 'f1', lane: 'subagent', providerLabel: 'F1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' }
        ]
      }]
    });
    await hAll.pushNodes([{
      id: 'p_all',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:10:00',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'f0', lane: 'subagent', providerLabel: 'F0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '先回' },
        { id: 'f1', lane: 'subagent', providerLabel: 'F1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' }
      ]
    }], 'v564-a1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/2 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    assert.equal(hAll.getDynamicRows().filter((r) => r.dataset.rowType === 'merge').length, 0);

    hAll.advanceNow(800);
    await hAll.pushNodes([{
      id: 'p_all',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:10:00',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'f0', lane: 'subagent', providerLabel: 'F0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '先回' },
        { id: 'f1', lane: 'subagent', providerLabel: 'F1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: '后回' }
      ]
    }], 'v564-a2', { liveActivity: { active: false, phase: 'idle', label: '', model: 'gemini-4-neon', isHostRunning: false } });
    const mg = hAll.getDynamicRows().find((r) => r.dataset.rowType === 'merge');
    assert.ok(mg, 'remaining === 0 must flush immediately without waiting full 2s');
    assert.match(hAll.getHtml(), /class="tl-row tl-merge-band[^"]*"[^>]*data-empty-merge="1"/, 'merge band without inline follow-up must emit data-empty-merge="1"');
    const aDots = getMergeDotsByBranch(hAll);
    const mgAnchor = mg.querySelector('.drawer-merge-anchor').getBoundingClientRect();
    const receiveCy = mgAnchor.top + mgAnchor.height / 2;
    assert.equal(aDots.get('f0'), receiveCy, 'f0 must merge onto exact receiveY');
    assert.equal(aDots.get('f1'), receiveCy, 'f1 must merge onto exact receiveY');
  }

  // 3b. clearAnimLedgers during coalesce hold cancels timer cleanly (zero leaked flush)
  {
    const hClr = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_clr',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:12:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'c0', lane: 'subagent', providerLabel: 'C0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路0' },
          { id: 'c1', lane: 'subagent', providerLabel: 'C1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' }
        ]
      }]
    });
    await hClr.pushNodes([{
      id: 'p_clr',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:12:00',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'c0', lane: 'subagent', providerLabel: 'C0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '暂扣中' },
        { id: 'c1', lane: 'subagent', providerLabel: 'C1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' }
      ]
    }], 'v564-clr-1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/2 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    // Toggle noise check triggers clearAnimLedgers()
    hClr.emit(hClr.ids.get('toggleNoiseCheck'), 'change', { target: { checked: true } });
    hClr.advanceNow(3000);
    hClr.runDueTimeouts();
    assert.equal(hClr.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 0, 'cleared coalesce hold timer must NEVER fire stale checkpoint');
  }

  // 4. Avatar scale(0.65) -> 0px drift, drawer waiting parity & redundant wait convergence, dark CSS & 180ms compact pacing
  {
    const hScale = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_sc',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:15:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'sc0', lane: 'subagent', providerLabel: 'S0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红' },
          { id: 'sc1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '蓝' },
          { id: 'sc2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, checkinNote: { stepIndex: 11, brief: '第 2 路已回传，正在等第 1 路核完收官。' }, briefSummary: '黄' }
        ]
      }]
    });
    // Push live integrating_partial state so isWaiting=true renders
    await hScale.pushNodes([{
      id: 'p_sc',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:15:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 'sc0', lane: 'subagent', providerLabel: 'S0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '红' },
        { id: 'sc1', lane: 'subagent', providerLabel: 'S1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '蓝' },
        { id: 'sc2', lane: 'subagent', providerLabel: 'S2 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, checkinNote: { stepIndex: 11, brief: '第 2 路已回传，正在等第 1 路核完收官。' }, briefSummary: '黄' }
      ]
    }], 'v564-sc-wait', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/3 路，正在等待其余 2 路', model: 'gemini-4-neon', isHostRunning: true } });
    const waitHtml = hScale.getHtml();
    const waitCardSlice = waitHtml.match(/wing-card main-card thinking-card checkpoint-card is-waiting[\s\S]*?<\/div>\s*<\/div>\s*<div class="wing-axis/)?.[0] || '';
    assert.ok(waitCardSlice.length > 0, 'drawer waiting checkpoint card must render');
    assert.doesNotMatch(waitCardSlice, /class="card-head"/, 'drawer waiting checkpoint card must omit redundant .card-head');
    assert.match(waitCardSlice, /<span class="thinking-label">已收回 1\/3 路<\/span>/, 'redundant waiting label must converge when checkinBrief already states waiting');
    assert.match(waitCardSlice, /thinking-pulse-dots/);

    // 4a. Simulate avatarPopIn scale(0.65) (13x13 box around same center as 20x20 offsetWidth/offsetHeight)
    const cpRow = hScale.getDynamicRows().find((r) => r.dataset.rowType === 'wave_checkpoint');
    const cpAv = cpRow.querySelector('.rail-avatar');
    const baseRect = cpAv.getBoundingClientRect();
    const cx = baseRect.left + baseRect.width / 2;
    const cy = baseRect.top + baseRect.height / 2;
    cpAv.offsetWidth = 20;
    cpAv.offsetHeight = 20;
    cpAv.getBoundingClientRect = () => ({ left: cx - 6.5, top: cy - 6.5, width: 13, height: 13, right: cx + 6.5, bottom: cy + 6.5 });
    for (const fn of hScale.winListeners.get('resize') || []) fn();
    const yDot065 = getMergeDotsByBranch(hScale).get('sc2');
    cpAv.getBoundingClientRect = () => ({ left: cx - 10, top: cy - 10, width: 20, height: 20, right: cx + 10, bottom: cy + 10 });
    for (const fn of hScale.winListeners.get('resize') || []) fn();
    const yDot100 = getMergeDotsByBranch(hScale).get('sc2');
    assert.equal(yDot065, yDot100, `avatar scale(0.65) must produce 0px merge-dot drift (got ${yDot065} vs ${yDot100})`);

    // 4c. CSS contracts
    const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
    assert.match(stylesCss, /:root\[data-resolved-theme="dark"\]\s+body\.is-drawer-mode\s+\.wing-card\.checkpoint-card\.is-settled[\s\S]*?background:\s*transparent;[\s\S]*?border:\s*none;/);
    assert.match(stylesCss, /body\.is-drawer-mode\s+\.tl-merge-band\[data-empty-merge="1"\]\s*\{[\s\S]*?min-height:\s*calc\(10px\s*\+\s*var\(--merge-band-extra,\s*0px\)\);/);

    // 4d. 180ms compactNodeCardAfterAvatarMs for wave_checkpoint and post-merge __live_thinking__
    const hPace = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_pc',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:20:00',
        hasRealText: false,
        conclusion: '调度了 2 路并发协作',
        branches: [
          { id: 'pc0', lane: 'subagent', providerLabel: 'P0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路0' },
          { id: 'pc1', lane: 'subagent', providerLabel: 'P1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' }
        ]
      }]
    });
    hPace.advanceNow(500);
    await hPace.pushNodes([{
      id: 'p_pc',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:20:00',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'pc0', lane: 'subagent', providerLabel: 'P0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, checkinNote: { stepIndex: 11, brief: '阶段回执' }, briefSummary: '路0完' },
        { id: 'pc1', lane: 'subagent', providerLabel: 'P1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' }
      ]
    }], 'v564-pc-1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/2 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    const pcCpRow = hPace.getDynamicRows().find((r) => r.dataset.rowType === 'wave_checkpoint');
    assert.ok(pcCpRow);
    assert.equal(
      parseFloat(pcCpRow.style.getPropertyValue('--card-offset')) - parseFloat(pcCpRow.style.getPropertyValue('--avatar-offset')),
      180,
      'wave_checkpoint card delay after avatar must be tightened to 180ms'
    );
    hPace.advanceNow(2000);
    await hPace.pushNodes([{
      id: 'p_pc',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:20:00',
      hasRealText: false,
      conclusion: '调度了 2 路并发协作',
      branches: [
        { id: 'pc0', lane: 'subagent', providerLabel: 'P0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, checkinNote: { stepIndex: 11, brief: '阶段回执' }, briefSummary: '路0完' },
        { id: 'pc1', lane: 'subagent', providerLabel: 'P1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 15, briefSummary: '路1完' }
      ]
    }], 'v564-pc-2', { liveActivity: { active: true, phase: 'integrating', label: '正在整合回传并思考', model: 'gemini-4-neon', isHostRunning: true } });
    const pcThinkRow = hPace.getDynamicRows().find((r) => r.dataset.rowType === 'thinking');
    assert.ok(pcThinkRow);
    assert.equal(
      parseFloat(pcThinkRow.style.getPropertyValue('--card-offset')) - parseFloat(pcThinkRow.style.getPropertyValue('--avatar-offset')),
      180,
      'post-merge __live_thinking__ card delay after avatar must be tightened to 180ms'
    );
  }

  // 5. R1 Repro (Astra blocker #1): hold + 2nd completion arriving with a new planner flushes as 1 co-point checkpoint
  {
    const hNewPl = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [{
        id: 'p_newpl',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:25:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'nb0', lane: 'subagent', providerLabel: 'NB0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路0' },
          { id: 'nb1', lane: 'subagent', providerLabel: 'NB1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' },
          { id: 'nb2', lane: 'subagent', providerLabel: 'NB2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路2' }
        ]
      }]
    });
    await hNewPl.pushNodes([{
      id: 'p_newpl',
      kind: 'planner',
      stepIndex: 1,
      timestamp: '04:25:00',
      hasRealText: false,
      conclusion: '调度了 3 路并发协作',
      branches: [
        { id: 'nb0', lane: 'subagent', providerLabel: 'NB0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '路0先回' },
        { id: 'nb1', lane: 'subagent', providerLabel: 'NB1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路1' },
        { id: 'nb2', lane: 'subagent', providerLabel: 'NB2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路2' }
      ]
    }], 'v564-nb-1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/3 路，正在等待其余 2 路', model: 'gemini-4-neon', isHostRunning: true } });
    assert.equal(hNewPl.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 0, 'nb0 must be held initially');

    hNewPl.advanceNow(800);
    await hNewPl.pushNodes([
      {
        id: 'p_newpl',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:25:00',
        hasRealText: false,
        conclusion: '调度了 3 路并发协作',
        branches: [
          { id: 'nb0', lane: 'subagent', providerLabel: 'NB0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: '路0先回' },
          { id: 'nb1', lane: 'subagent', providerLabel: 'NB1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: '路1随新planner同批回' },
          { id: 'nb2', lane: 'subagent', providerLabel: 'NB2 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: '路2' }
        ]
      },
      {
        id: 'p_newpl_next',
        kind: 'planner',
        stepIndex: 12,
        timestamp: '04:25:02',
        hasRealText: true,
        conclusion: '主控承接阶段进展'
      }
    ], 'v564-nb-2', { liveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true } });
    const nbCps = hNewPl.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint');
    assert.equal(nbCps.length, 0, 'coalesced nb0+nb1 flushed by new mid-planner must NOT emit a spurious intermediate checkpoint');
    const nbDots = getMergeDotsByBranch(hNewPl);
    assert.ok(Number.isFinite(nbDots.get('nb0')) && Number.isFinite(nbDots.get('nb1')), 'both nb0 and nb1 must commit with valid merge dots');
    assert.match(hNewPl.getHtml(), /data-row-id="p_newpl_next"/, 'new planner p_newpl_next must render');
  }

  // 6. R1 Repro (Astra blocker #2): dual concurrent parentId waves maintain isolated coalesce buffers (2+2 fits 4 lanes)
  {
    const hDual = await createV546FlowHarness({
      isDrawer: true,
      innerWidth: 340,
      initialLiveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true },
      initialNodes: [
        {
          id: 'p_dual_1',
          kind: 'planner',
          stepIndex: 1,
          timestamp: '04:30:00',
          hasRealText: false,
          conclusion: '第一组并发',
          branches: [
            { id: 'da0', lane: 'subagent', providerLabel: 'DA0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'A0' },
            { id: 'da1', lane: 'subagent', providerLabel: 'DA1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'A1' }
          ]
        },
        {
          id: 'p_dual_2',
          kind: 'planner',
          stepIndex: 5,
          timestamp: '04:30:01',
          hasRealText: false,
          conclusion: '第二组并发',
          branches: [
            { id: 'dc0', lane: 'subagent', providerLabel: 'DC0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'C0' },
            { id: 'dc1', lane: 'subagent', providerLabel: 'DC1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'C1' }
          ]
        }
      ]
    });

    // t=0: p_dual_1 da0 finishes -> held despite p_dual_2 sitting behind it
    await hDual.pushNodes([
      {
        id: 'p_dual_1',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:30:00',
        hasRealText: false,
        conclusion: '第一组并发',
        branches: [
          { id: 'da0', lane: 'subagent', providerLabel: 'DA0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: 'A0完' },
          { id: 'da1', lane: 'subagent', providerLabel: 'DA1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'A1' }
        ]
      },
      {
        id: 'p_dual_2',
        kind: 'planner',
        stepIndex: 5,
        timestamp: '04:30:01',
        hasRealText: false,
        conclusion: '第二组并发',
        branches: [
          { id: 'dc0', lane: 'subagent', providerLabel: 'DC0 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'C0' },
          { id: 'dc1', lane: 'subagent', providerLabel: 'DC1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'C1' }
        ]
      }
    ], 'v564-dual-1', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/2 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    assert.equal(hDual.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 0, 'p_dual_1 must hold da0 independently');
    assert.doesNotMatch(hDual.getHtml(), /data-row-type="thinking"/, 'p_dual_1 hold must suppress integrating_partial thinking card');
    assert.equal(hDual.getPendingTimeoutCount(), 1, 'p_dual_1 must register 1 coalesce timer');

    // t=500ms: p_dual_2 dc0 finishes -> independent 2nd timer
    hDual.advanceNow(500);
    await hDual.pushNodes([
      {
        id: 'p_dual_1',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:30:00',
        hasRealText: false,
        conclusion: '第一组并发',
        branches: [
          { id: 'da0', lane: 'subagent', providerLabel: 'DA0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: 'A0完' },
          { id: 'da1', lane: 'subagent', providerLabel: 'DA1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'A1' }
        ]
      },
      {
        id: 'p_dual_2',
        kind: 'planner',
        stepIndex: 5,
        timestamp: '04:30:01',
        hasRealText: false,
        conclusion: '第二组并发',
        branches: [
          { id: 'dc0', lane: 'subagent', providerLabel: 'DC0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: 'C0完' },
          { id: 'dc1', lane: 'subagent', providerLabel: 'DC1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'C1' }
        ]
      }
    ], 'v564-dual-2', { liveActivity: { active: true, phase: 'integrating_partial', label: '已收回 1/2 路，正在等待其余 1 路', model: 'gemini-4-neon', isHostRunning: true } });
    assert.equal(hDual.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint').length, 0, 'both waves must remain held');
    assert.equal(hDual.getPendingTimeoutCount(), 2, 'dual parentIds must hold 2 independent timers');

    // t=900ms: p_dual_2 finishes dc1 and spawns p_dual_3; p_dual_1 stays held with da1 still running
    hDual.advanceNow(400);
    await hDual.pushNodes([
      {
        id: 'p_dual_1',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:30:00',
        hasRealText: false,
        conclusion: '第一组并发',
        branches: [
          { id: 'da0', lane: 'subagent', providerLabel: 'DA0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: 'A0完' },
          { id: 'da1', lane: 'subagent', providerLabel: 'DA1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'A1' }
        ]
      },
      {
        id: 'p_dual_2',
        kind: 'planner',
        stepIndex: 5,
        timestamp: '04:30:01',
        hasRealText: false,
        conclusion: '第二组并发',
        branches: [
          { id: 'dc0', lane: 'subagent', providerLabel: 'DC0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: 'C0完' },
          { id: 'dc1', lane: 'subagent', providerLabel: 'DC1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 13, briefSummary: 'C1完' }
        ]
      },
      {
        id: 'p_dual_3',
        kind: 'planner',
        stepIndex: 15,
        timestamp: '04:30:03',
        hasRealText: true,
        conclusion: '第二组已收口继续'
      }
    ], 'v564-dual-3', { liveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true } });
    const p2Merge = hDual.getDynamicRows().find((r) => r.dataset.rowType === 'merge' && r.dataset.parentId === 'p_dual_2');
    assert.ok(p2Merge, 'p_dual_2 must flush and merge immediately when remainingRunning === 0');
    const dualDotsMid = getMergeDotsByBranch(hDual);
    assert.equal(dualDotsMid.get('dc0'), dualDotsMid.get('dc1'), 'p_dual_2 dc0/dc1 must share exact yMerge');
    assert.ok(!dualDotsMid.has('da0'), 'p_dual_1 held branch must not commit while held');
    assert.match(hDual.getHtml(), /data-row-id="p_dual_3"/, 'p_dual_3 must render');
    assert.equal(
      hDual.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint' && r.dataset.parentId === 'p_dual_1').length,
      0,
      'p_dual_1 must stay independently held when p_dual_2 settles and spawns p_dual_3'
    );
    // t=1200ms (mid-window poll after p_dual_3 is already seen): held da0 must NOT be released early by landsBeforeSeenPlanner
    hDual.advanceNow(300);
    await hDual.pushNodes([
      {
        id: 'p_dual_1',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '04:30:00',
        hasRealText: false,
        conclusion: '第一组并发',
        branches: [
          { id: 'da0', lane: 'subagent', providerLabel: 'DA0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 10, briefSummary: 'A0完' },
          { id: 'da1', lane: 'subagent', providerLabel: 'DA1 · Flash', modeTag: 'invoke_subagent', status: 'running', statusLabel: '执行中', briefSummary: 'A1' }
        ]
      },
      {
        id: 'p_dual_2',
        kind: 'planner',
        stepIndex: 5,
        timestamp: '04:30:01',
        hasRealText: false,
        conclusion: '第二组并发',
        branches: [
          { id: 'dc0', lane: 'subagent', providerLabel: 'DC0 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 11, briefSummary: 'C0完' },
          { id: 'dc1', lane: 'subagent', providerLabel: 'DC1 · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', completedStepIndex: 13, briefSummary: 'C1完' }
        ]
      },
      {
        id: 'p_dual_3',
        kind: 'planner',
        stepIndex: 15,
        timestamp: '04:30:03',
        hasRealText: true,
        conclusion: '第二组已收口继续（窗口内增量更新）'
      }
    ], 'v564-dual-4', { liveActivity: { active: false, phase: 'waiting_branches', label: '', model: 'gemini-4-neon', isHostRunning: true } });
    assert.ok(!getMergeDotsByBranch(hDual).has('da0'), 'mid-window poll at t=1200ms after p_dual_3 is seen must NOT release held da0 early');

    // t=1999ms: p_dual_1 must still be held right up to its 2000ms deadline
    hDual.advanceNow(799);
    hDual.runDueTimeouts();
    assert.ok(!getMergeDotsByBranch(hDual).has('da0'), 'p_dual_1 da0 must stay held until exact 2000ms deadline');

    // t=2000ms: p_dual_1 timer fires -> commits da0 cleanly before p_dual_3 with 0 spurious intermediate checkpoints
    hDual.advanceNow(1);
    hDual.runDueTimeouts();
    const p1Cps = hDual.getDynamicRows().filter((r) => r.dataset.rowType === 'wave_checkpoint' && r.dataset.parentId === 'p_dual_1');
    assert.equal(p1Cps.length, 0, 'p_dual_1 da0 flushed before p_dual_3 must NOT emit a spurious intermediate checkpoint');
    const dualDotsEnd = getMergeDotsByBranch(hDual);
    assert.ok(Number.isFinite(dualDotsEnd.get('da0')), 'p_dual_1 da0 must commit after deadline');
  }
});
