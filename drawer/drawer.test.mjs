import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createTimelineServer } from '../server.mjs';
import { discoverActivePort, discoverCandidatePorts, isEligibleTarget } from './cdp-client.mjs';
import {
  acquireDaemonMutex,
  buildInjectExpression,
  CHECK_MOUNT_EXPRESSION,
  cleanupStaleFilesIfOwnerDead,
  createConfigEnabledWatcher,
  DESTROY_EXPRESSION,
  isDrawerDaemonCommandLine,
  removeOwnedFile,
  runDaemon,
  validateInjectResult
} from './daemon.mjs';
import { installDrawer } from './host-drawer.js';
import {
  ROOT_DIR,
  HOST_DRAWER_PATH,
  createMockHostEnv,
  waitForFileJson,
  waitForChildExit,
  sandboxRun
} from '../tests/helpers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('createTimelineServer enforces bootToken, isolates dual instances, keeps prefs disabled by default, and stops cleanly', async () => {
  const srvA = createTimelineServer({
    host: '127.0.0.1',
    port: 0,
    bootToken: 'boot-secret-a',
    sessionToken: 'sess-token-a',
    serviceName: 'agy-timeline-drawer-test-a'
  });
  const srvB = createTimelineServer({
    host: '127.0.0.1',
    port: 0,
    sessionToken: 'sess-token-b',
    serviceName: 'agy-timeline-drawer-test-b'
  });

  const infoA = await srvA.start();
  const infoB = await srvB.start();
  try {
    assert.ok(infoA.port > 0);
    assert.ok(infoB.port > 0);
    assert.notEqual(infoA.port, infoB.port);

    // bootToken gate on srvA
    const noBootRes = await fetch(`${infoA.origin}/?drawer=1`);
    assert.equal(noBootRes.status, 403);

    const badBootRes = await fetch(`${infoA.origin}/?drawer=1&bt=wrong`);
    assert.equal(badBootRes.status, 403);

    const okBootRes = await fetch(`${infoA.origin}/?drawer=1&bt=boot-secret-a`);
    assert.equal(okBootRes.status, 200);
    const csp = okBootRes.headers.get('content-security-policy') || '';
    assert.match(csp, /frame-ancestors\s+'self'\s+vscode-webview:\s+vscode-file:/i);
    const html = await okBootRes.text();
    assert.match(html, /<meta name="agy-sidecar-token" content="sess-token-a">/);
    assert.doesNotMatch(html, /boot-secret-a/);

    // srvB without bootToken stays open to normal GET /
    const openResB = await fetch(`${infoB.origin}/`);
    assert.equal(openResB.status, 200);
    const htmlB = await openResB.text();
    assert.match(htmlB, /<meta name="agy-sidecar-token" content="sess-token-b">/);

    // /api/health auth isolation
    const unauthApi = await fetch(`${infoA.origin}/api/health`);
    assert.equal(unauthApi.status, 401);

    const crossTokenApi = await fetch(`${infoA.origin}/api/health`, {
      headers: { 'X-Sidecar-Token': 'sess-token-b' }
    });
    assert.equal(crossTokenApi.status, 401);

    const authApi = await fetch(`${infoA.origin}/api/health`, {
      headers: { 'X-Sidecar-Token': 'sess-token-a' }
    });
    assert.equal(authApi.status, 200);
    const healthJson = await authApi.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.service, 'agy-timeline-drawer-test-a');
    assert.equal(healthJson.port, infoA.port);

    // Without prefsPath, /api/drawer/prefs stays disabled (GET -> 404, POST -> 405)
    const prefsGetDisabled = await fetch(`${infoB.origin}/api/drawer/prefs`, {
      headers: { 'X-Sidecar-Token': 'sess-token-b' }
    });
    assert.equal(prefsGetDisabled.status, 404);

    const prefsPostDisabled = await fetch(`${infoB.origin}/api/drawer/prefs`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': 'sess-token-b', 'Content-Type': 'application/json' },
      body: JSON.stringify({ collapsed: false })
    });
    assert.equal(prefsPostDisabled.status, 405);
  } finally {
    await srvA.stop();
    await srvB.stop();
  }
});

test('createTimelineServer /api/drawer/prefs enforces auth, origin, strict validation, atomic persistence, BOM tolerance, and junction safety', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-prefs-'));
  const prefsDir = path.join(tmpDir, 'store');
  const prefsPath = path.join(prefsDir, 'prefs.json');

  const srv = createTimelineServer({
    host: '127.0.0.1',
    port: 0,
    sessionToken: 'sess-secret-1',
    prefsToken: 'prefs-secret-1',
    prefsPath,
    serviceName: 'agy-timeline-prefs-test'
  });
  const info = await srv.start();
  try {
    // Missing or wrong token (including sessionToken!) -> 401
    assert.equal((await fetch(`${info.origin}/api/drawer/prefs`)).status, 401);
    assert.equal(
      (await fetch(`${info.origin}/api/drawer/prefs`, { headers: { 'X-Sidecar-Token': 'sess-secret-1' } })).status,
      401
    );

    // ENOENT returns default 320px prefs
    const getInit = await fetch(`${info.origin}/api/drawer/prefs`, {
      headers: { 'X-Drawer-Token': 'prefs-secret-1' }
    });
    assert.equal(getInit.status, 200);
    const initJson = await getInit.json();
    assert.equal(initJson.ok, true);
    assert.equal(initJson.source, 'default');
    assert.equal(initJson.prefs.collapsed, true);
    assert.equal(initJson.prefs.dockedWidth, 320);

    // Origin: null and untrusted Origin blocked on POST
    const nullOriginPost = await fetch(`${info.origin}/api/drawer/prefs`, {
      method: 'POST',
      headers: {
        'X-Drawer-Token': 'prefs-secret-1',
        'Content-Type': 'application/json',
        Origin: 'null'
      },
      body: JSON.stringify({ collapsed: false })
    });
    assert.equal(nullOriginPost.status, 403);

    const evilOriginPost = await fetch(`${info.origin}/api/drawer/prefs`, {
      method: 'POST',
      headers: {
        'X-Drawer-Token': 'prefs-secret-1',
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.com'
      },
      body: JSON.stringify({ collapsed: false })
    });
    assert.equal(evilOriginPost.status, 403);

    // Invalid types and empty object rejected with 400; >4096 bytes rejected with 413
    for (const badBody of [{ collapsed: 'false' }, { dockedWidth: '300' }, {}, { mode: 'invalid' }]) {
      const badRes = await fetch(`${info.origin}/api/drawer/prefs`, {
        method: 'POST',
        headers: { 'X-Drawer-Token': 'prefs-secret-1', 'Content-Type': 'application/json' },
        body: JSON.stringify(badBody)
      });
      assert.equal(badRes.status, 400);
    }

    const hugeRes = await fetch(`${info.origin}/api/drawer/prefs`, {
      method: 'POST',
      headers: { 'X-Drawer-Token': 'prefs-secret-1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ collapsed: false, pad: 'x'.repeat(5000) })
    });
    assert.equal(hugeRes.status, 413);

    // Valid POST strips unknown keys, clamps bounds, writes atomically without .tmp residue
    const saveRes = await fetch(`${info.origin}/api/drawer/prefs`, {
      method: 'POST',
      headers: {
        'X-Drawer-Token': 'prefs-secret-1',
        'Content-Type': 'application/json',
        Origin: 'vscode-file://vscode-app'
      },
      body: JSON.stringify({ collapsed: false, dockedWidth: 999, extraField: 'should-drop' })
    });
    assert.equal(saveRes.status, 200);
    const savedJson = await saveRes.json();
    assert.equal(savedJson.ok, true);
    assert.equal(savedJson.prefs.collapsed, false);
    assert.equal(savedJson.prefs.dockedWidth, 480);
    assert.equal('extraField' in savedJson.prefs, false);

    const files = fs.readdirSync(prefsDir);
    assert.deepEqual(files, ['prefs.json']);

    // Prepend UTF-8 BOM and verify persistence across restart
    const diskRaw = fs.readFileSync(prefsPath, 'utf8');
    fs.writeFileSync(prefsPath, `\uFEFF${diskRaw}`, 'utf8');
  } finally {
    await srv.stop();
  }

  const srv2 = createTimelineServer({
    host: '127.0.0.1',
    port: 0,
    prefsToken: 'prefs-secret-2',
    prefsPath,
    serviceName: 'agy-timeline-prefs-test-2'
  });
  const info2 = await srv2.start();
  try {
    const getReloaded = await fetch(`${info2.origin}/api/drawer/prefs`, {
      headers: { 'X-Drawer-Token': 'prefs-secret-2' }
    });
    assert.equal(getReloaded.status, 200);
    const reloadedJson = await getReloaded.json();
    assert.equal(reloadedJson.source, 'disk');
    assert.equal(reloadedJson.prefs.collapsed, false);
    assert.equal(reloadedJson.prefs.dockedWidth, 480);

    // Corrupt JSON on disk fails with 500 and preserves disk content instead of overwriting
    fs.writeFileSync(prefsPath, '{corrupt json', 'utf8');
    const getCorrupt = await fetch(`${info2.origin}/api/drawer/prefs`, {
      headers: { 'X-Drawer-Token': 'prefs-secret-2' }
    });
    assert.equal(getCorrupt.status, 500);
    assert.equal(fs.readFileSync(prefsPath, 'utf8'), '{corrupt json');
  } finally {
    await srv2.stop();
  }

  // Symlink / Windows directory junction refusal
  const realTargetDir = path.join(tmpDir, 'real-dir');
  const junctionDir = path.join(tmpDir, 'junction-dir');
  fs.mkdirSync(realTargetDir, { recursive: true });
  fs.symlinkSync(realTargetDir, junctionDir, process.platform === 'win32' ? 'junction' : 'dir');
  const junctionPrefsPath = path.join(junctionDir, 'prefs.json');

  const srv3 = createTimelineServer({
    host: '127.0.0.1',
    port: 0,
    prefsToken: 'prefs-secret-3',
    prefsPath: junctionPrefsPath,
    serviceName: 'agy-timeline-prefs-junction'
  });
  const info3 = await srv3.start();
  try {
    const getJunc = await fetch(`${info3.origin}/api/drawer/prefs`, {
      headers: { 'X-Drawer-Token': 'prefs-secret-3' }
    });
    assert.equal(getJunc.status, 500);

    const postJunc = await fetch(`${info3.origin}/api/drawer/prefs`, {
      method: 'POST',
      headers: { 'X-Drawer-Token': 'prefs-secret-3', 'Content-Type': 'application/json' },
      body: JSON.stringify({ collapsed: false })
    });
    assert.equal(postJunc.status, 500);
    assert.equal(fs.existsSync(path.join(realTargetDir, 'prefs.json')), false);
  } finally {
    await srv3.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('discoverActivePort handles valid, missing, malformed, oversized files and overrides', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-cdp-'));
  try {
    const portFile = path.join(tmpDir, 'DevToolsActivePort');
    assert.equal(discoverActivePort(null, portFile, {}), null);

    fs.writeFileSync(portFile, '\uFEFF9229\n/devtools/browser/abc\n', 'utf8');
    assert.equal(discoverActivePort(null, portFile, {}), 9229);

    assert.equal(discoverActivePort(9333, portFile, { AG_CDP_PORT: '9444' }), 9333);
    assert.equal(discoverActivePort(null, portFile, { AG_CDP_PORT: '9444' }), 9229);
    assert.deepEqual(discoverCandidatePorts(null, portFile, { AG_CDP_PORT: '9444' }), [9229, 9444]);
    assert.deepEqual(discoverCandidatePorts(9229, portFile, { AG_CDP_PORT: '9229' }), [9229]);

    fs.writeFileSync(portFile, 'not-a-port\n', 'utf8');
    assert.equal(discoverActivePort(null, portFile, {}), null);
    assert.equal(discoverActivePort(null, portFile, { AG_CDP_PORT: '9444' }), 9444);

    fs.writeFileSync(portFile, '70000\n', 'utf8');
    assert.equal(discoverActivePort(null, portFile, {}), null);

    fs.writeFileSync(portFile, '9222\n' + 'x'.repeat(3000), 'utf8');
    assert.equal(discoverActivePort(null, portFile, {}), null);
    assert.deepEqual(discoverCandidatePorts(null, portFile, { AG_CDP_PORT: '9444' }), [9444]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('isEligibleTarget filters Antigravity main page targets safely', () => {
  const ws = 'ws://127.0.0.1:9229/devtools/page/123';
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'vscode-file://vscode-app/workbench.html', title: 'Antigravity', webSocketDebuggerUrl: ws }),
    true
  );
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'app://antigravity/index.html', title: 'Workspace', webSocketDebuggerUrl: ws }),
    true
  );
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'file:///C:/app/workbench.html', title: 'Main', webSocketDebuggerUrl: ws }),
    true
  );
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'devtools://devtools/bundled/inspector.html', title: 'DevTools', webSocketDebuggerUrl: ws }),
    false
  );
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'plugin://agy-timeline/', title: 'Timeline', webSocketDebuggerUrl: ws }),
    false
  );
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'vscode-file://vscode-app/launchpad.html', title: 'Launchpad', webSocketDebuggerUrl: ws }),
    false
  );
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'http://127.0.0.1:4188/viewer/index.html', title: 'Antigravity', webSocketDebuggerUrl: ws }),
    false
  );
  assert.equal(
    isEligibleTarget({ type: 'iframe', url: 'vscode-file://vscode-app/workbench.html', title: 'Antigravity', webSocketDebuggerUrl: ws }),
    false
  );
  assert.equal(
    isEligibleTarget({ type: 'page', url: 'vscode-file://vscode-app/workbench.html', title: 'Antigravity', webSocketDebuggerUrl: 'ws://192.168.1.5:9229/devtools/page/1' }),
    false
  );
});

test('host-drawer.js V5 layout, 520px safety valve, 4-tier conv detection, prefs sync, and zero OP coupling', () => {
  const source = fs.readFileSync(HOST_DRAWER_PATH, 'utf8');
  assert.doesNotThrow(() => new vm.Script(source, { filename: HOST_DRAWER_PATH }));
  assert.doesNotMatch(source, /ag-prism-desk|conversation-navigator|data-ag-prism-desk-state/);

  const env = createMockHostEnv();
  const syncMessages = [];
  const drawer = installDrawer(
    {
      serverOrigin: 'http://127.0.0.1:4199',
      bootToken: 'bt-123',
      prefsToken: 'pt-456',
      initialPrefs: { collapsed: true, mode: 'docked', dockedWidth: 320 }
    },
    { window: env.win, document: env.doc, fetch: env.mockFetch }
  );

  try {
    // Collapsed tab positioned at auxLeft.left (364px), below mainHeader (46 + 6 = 52px)
    assert.equal(env.attributes.get('data-ag-tl-drawer-state'), 'collapsed');
    assert.equal(env.styles.get('--ag-tl-top'), '0px');
    assert.equal(env.styles.get('--ag-tl-tab-top'), '52px');
    assert.equal(env.styles.get('--ag-tl-tab-left'), '364px');
    assert.equal(env.styles.get('--ag-tl-drawer-shift'), '0px');

    // ResizeObserver observes auxLeft and auxSplit
    const ro = env.resizeObservers[0];
    assert.ok(ro);
    assert.equal(ro.observed.has(env.auxLeft), true);
    assert.equal(ro.observed.has(env.auxSplit), true);

    // Displacement CSS targets [data-split-fill-edge="right"] padding-left and never sets transition
    const styleNode = env.doc.getElementById('ag-tl-drawer-style');
    assert.ok(styleNode);
    assert.match(
      styleNode.textContent,
      /\[data-testid="aux-pane-split"\]\s*>\s*\[data-split-fill-edge="right"\]\{padding-left:var\(--ag-tl-drawer-shift,0px\)\s*!important;box-sizing:border-box\s*!important;\}/
    );
    assert.doesNotMatch(
      styleNode.textContent,
      /\[data-split-fill-edge="right"\][^}]*transition\s*:/
    );
    assert.match(
      styleNode.textContent,
      /\.ag-tl-drawer-root\[hidden\],\.ag-tl-drawer-tab\[hidden\]\{display:none !important;\}/
    );

    // Expand drawer -> 320px shift + immediate POST /api/drawer/prefs
    drawer.setCollapsed(false);
    assert.equal(env.attributes.get('data-ag-tl-drawer-state'), 'open');
    assert.equal(env.styles.get('--ag-tl-w'), '320px');
    assert.equal(env.styles.get('--ag-tl-drawer-shift'), '320px');
    assert.ok(env.fetchCalls.some((c) => c.url === 'http://127.0.0.1:4199/api/drawer/prefs' && c.opts.method === 'POST'));

    const rootEl = env.doc.querySelector('.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]');
    const iframeEl = rootEl.children[1].children[0];
    iframeEl.contentWindow.postMessage = (msg) => syncMessages.push(msg);

    // Trigger drawer-ready -> receives URL conv + hostCssVars
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:drawer-ready' }
    });
    assert.equal(syncMessages.at(-1)?.payload?.conversationId, 'conv_init_123456');
    assert.equal(syncMessages.at(-1)?.payload?.hostCssVars?.sidebar, '#111114');

    // 520px safety valve: shrink auxLeft to 800px (800 - 320 = 480 < 520) -> auto-collapses without mutating state.collapsed
    env.auxLeft._rect.width = 800;
    ro.trigger();
    assert.equal(env.attributes.get('data-ag-tl-drawer-state'), 'collapsed');
    assert.equal(env.styles.get('--ag-tl-drawer-shift'), '0px');
    assert.equal(drawer.getState().collapsed, false);

    // Restore auxLeft to 1200px -> auto-reopens
    env.auxLeft._rect.width = 1200;
    ro.trigger();
    assert.equal(env.attributes.get('data-ag-tl-drawer-state'), 'open');
    assert.equal(env.styles.get('--ag-tl-drawer-shift'), '320px');

    // Double-click resizer resets width to 320px
    const rightResizer = rootEl.children[2];
    rightResizer.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 684 });
    env.win.dispatchPointer('pointermove', { clientX: 744 });
    env.win.dispatchPointer('pointerup', {});
    assert.equal(drawer.getState().dockedWidth, 380);
    rightResizer.dispatchEvent({ type: 'dblclick' });
    assert.equal(drawer.getState().dockedWidth, 320);

    // 4-tier conversation detection fallback chain
    env.win.location.pathname = '/';
    env.win.dispatchEvent?.({ type: 'popstate' });
    // Explicitly dispatch popstate via listener map
    for (const fn of []) fn();
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:drawer-ready' }
    });
    assert.equal(syncMessages.at(-1)?.payload?.conversationId, 'conv_view_archived_01');

    env.convView.removeAttribute('data-cascade-id');
    env.convRow.setAttribute('data-selected', 'true');
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:drawer-ready' }
    });
    assert.equal(syncMessages.at(-1)?.payload?.conversationId, 'conv_target_12345');

    env.convRow.removeAttribute('data-selected');
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:drawer-ready' }
    });
    assert.equal(syncMessages.at(-1)?.payload?.conversationId, 'conv_op_selected_02');

    // Switch to floating and verify dragging sets and clears data-dragging
    drawer.toggleMode();
    assert.equal(drawer.getState().mode, 'floating');
    const headEl = rootEl.children[0];
    headEl.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 100, clientY: 100 });
    assert.equal(rootEl.getAttribute('data-dragging'), '1');
    env.win.dispatchPointer('pointermove', { clientX: 150, clientY: 130 });
    env.win.dispatchPointer('pointerup', {});
    assert.equal(rootEl.getAttribute('data-dragging'), null);

    // Origin check on postMessage
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://evil.example.com',
      data: { type: 'agy-timeline:open-conv', conversationId: 'conv_target_12345' }
    });
    assert.equal(env.getCounts().convRowClicks, 0);

    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', conversationId: 'conv_target_12345' }
    });
    assert.equal(env.getCounts().convRowClicks, 1);

    // V5.1 host-drawer [⚙] button, red dot, and bidirectional toggle-settings sync
    const actsEl = headEl.children[1];
    const settingsBtn = actsEl.children.find((ch) => ch.getAttribute('data-ag-tl-settings') === '1');
    const settingsDot = settingsBtn?.children?.find((ch) => ch.getAttribute('data-ag-tl-settings-dot') === '1');
    assert.ok(settingsBtn, 'settings button should exist in drawer head');
    assert.ok(settingsDot, 'settings filter dot should exist inside settings button');
    assert.equal(settingsDot.hidden, true);

    settingsBtn.click();
    assert.deepEqual(syncMessages.at(-1), { type: 'agy-timeline:toggle-settings' });

    // Reject untrusted origin settings-state
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://evil.example.com',
      data: { type: 'agy-timeline:settings-state', open: true, filterActive: true }
    });
    assert.equal(settingsBtn.getAttribute('data-active'), '0');
    assert.equal(settingsDot.hidden, true);

    // Accept trusted origin settings-state
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:settings-state', open: true, filterActive: true }
    });
    assert.equal(settingsBtn.getAttribute('data-active'), '1');
    assert.equal(settingsBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(settingsDot.hidden, false);

    // Clicking drawer head blank area closes settings popover
    headEl.dispatchEvent({ type: 'click', target: headEl });
    assert.deepEqual(syncMessages.at(-1), { type: 'agy-timeline:toggle-settings', open: false });

    // Collapsing drawer closes open settings popover
    drawer.setCollapsed(true);
    assert.equal(
      syncMessages.some((m) => m.type === 'agy-timeline:toggle-settings' && m.open === false),
      true
    );
    assert.equal(settingsBtn.getAttribute('data-active'), '0');

    // Destroy cleans up all owned DOM, attributes, CSS variables, and global hooks
    drawer.destroy();
    assert.equal(env.doc.querySelectorAll('[data-ag-tl-drawer-owned="1"]').length, 0);
    assert.equal(env.attributes.has('data-ag-tl-drawer-state'), false);
    assert.equal(env.styles.has('--ag-tl-drawer-shift'), false);
    assert.equal('__AGY_TIMELINE_DRAWER__' in globalThis, false);
    assert.equal('__AGY_TIMELINE_DRAWER_INSTALL__' in globalThis, false);
    assert.equal('__AGY_TIMELINE_DRAWER_CONFIG__' in globalThis, false);
  } finally {
    drawer.destroy();
  }
});

test('host-drawer.js serializes POST /api/drawer/prefs with latest-wins coalescing', async () => {
  const env = createMockHostEnv();
  const postCalls = [];
  let inFlightPosts = 0;
  let maxInFlightPosts = 0;
  const resolvers = [];
  const seqFetch = (url, opts = {}) => {
    if (opts.method === 'POST') {
      inFlightPosts++;
      maxInFlightPosts = Math.max(maxInFlightPosts, inFlightPosts);
      const body = JSON.parse(opts.body);
      postCalls.push(body);
      return new Promise((resolve) => {
        resolvers.push(() => {
          inFlightPosts--;
          resolve({ ok: true, json: async () => ({ ok: true, prefs: body }) });
        });
      });
    }
    return Promise.resolve({
      ok: true,
      json: async () => ({ ok: true, source: 'default', prefs: { collapsed: true, mode: 'docked', dockedWidth: 320 } })
    });
  };
  const drawer = installDrawer(
    {
      serverOrigin: 'http://127.0.0.1:4199',
      bootToken: 'bt-1',
      prefsToken: 'pt-1',
      initialPrefs: { collapsed: true, mode: 'docked', dockedWidth: 320 }
    },
    { window: env.win, document: env.doc, fetch: seqFetch }
  );
  try {
    drawer.setCollapsed(false);
    drawer.setCollapsed(true);
    // Second POST must wait until first resolves (never concurrent)
    assert.equal(postCalls.length, 1);
    assert.equal(maxInFlightPosts, 1);
    assert.equal(postCalls[0].collapsed, false);

    resolvers.shift()();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(postCalls.length, 2);
    assert.equal(maxInFlightPosts, 1);
    assert.equal(postCalls[1].collapsed, true);

    resolvers.shift()();
    await new Promise((r) => setTimeout(r, 10));
  } finally {
    drawer.destroy();
  }
});

test('host-drawer.js preserves localStorage prefs when GET /api/drawer/prefs returns source: default', async () => {
  const env = createMockHostEnv();
  env.win.localStorage.setItem(
    'agy_timeline_drawer_state_v1',
    JSON.stringify({ collapsed: false, mode: 'docked', dockedWidth: 400 })
  );
  const drawer = installDrawer(
    { serverOrigin: 'http://127.0.0.1:4199', bootToken: 'bt-1', prefsToken: 'pt-1' },
    { window: env.win, document: env.doc, fetch: env.mockFetch }
  );
  try {
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(drawer.getState().collapsed, false);
    assert.equal(drawer.getState().dockedWidth, 400);
  } finally {
    drawer.destroy();
  }
});

test('host-drawer.js reinjection reuses single instance and destroy leaves zero global residue', () => {
  const source = fs.readFileSync(HOST_DRAWER_PATH, 'utf8');
  const env = createMockHostEnv();
  const sandbox = Object.assign(env.win, {
    document: env.doc,
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    URL,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map
  });
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  try {
    sandbox.__AGY_TIMELINE_DRAWER_CONFIG__ = { serverOrigin: 'http://127.0.0.1:4201', bootToken: 'bt-a' };
    vm.runInNewContext(source, sandbox, { filename: HOST_DRAWER_PATH });
    const firstInstallRef = sandbox.__AGY_TIMELINE_DRAWER_INSTALL__;
    assert.equal(typeof firstInstallRef, 'function');
    assert.equal(env.doc.querySelectorAll('.ag-tl-drawer-tab[data-ag-tl-drawer-owned="1"]').length, 1);

    // Reinject full script with updated config
    sandbox.__AGY_TIMELINE_DRAWER_CONFIG__ = { serverOrigin: 'http://127.0.0.1:4202', bootToken: 'bt-b' };
    vm.runInNewContext(source, sandbox, { filename: HOST_DRAWER_PATH });
    assert.equal(sandbox.__AGY_TIMELINE_DRAWER_INSTALL__, firstInstallRef);
    assert.equal(env.doc.querySelectorAll('.ag-tl-drawer-tab[data-ag-tl-drawer-owned="1"]').length, 1);

    sandbox.__AGY_TIMELINE_DRAWER__.destroy();
    assert.equal(env.doc.querySelectorAll('[data-ag-tl-drawer-owned="1"]').length, 0);
    assert.equal('__AGY_TIMELINE_DRAWER__' in sandbox, false);
    assert.equal('__AGY_TIMELINE_DRAWER_INSTALL__' in sandbox, false);
    assert.equal('__AGY_TIMELINE_DRAWER_CONFIG__' in sandbox, false);
  } finally {
    sandbox.__AGY_TIMELINE_DRAWER__?.destroy?.();
  }
});

test('host-drawer.js V5.3 TanStack Router navigation, honest failure without pushState, and close-popovers', async () => {
  // 1. No router, DOM fallback verifies actual active conversation change; ineffective/disabled click returns honest failure
  {
    const env = createMockHostEnv();
    let pushStateCount = 0;
    env.win.history.pushState = () => { pushStateCount++; };
    env.convRow.addEventListener('click', () => {
      env.win.location.pathname = '/c/conv_target_12345';
      env.convView.setAttribute('data-cascade-id', 'conv_target_12345');
    });
    const drawer = installDrawer(
      {
        serverOrigin: 'http://127.0.0.1:4199',
        bootToken: 'bt-123',
        prefsToken: 'pt-456',
        initialPrefs: { collapsed: true, mode: 'docked', dockedWidth: 320 }
      },
      { window: env.win, document: env.doc, fetch: env.mockFetch }
    );
    drawer.setCollapsed(false);

    const rootEl = env.doc.querySelector('.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]');
    const iframeEl = rootEl.children[1].children[0];
    const posted = [];
    iframeEl.contentWindow.postMessage = (msg) => posted.push(msg);

    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', requestId: 'req_dom_1', conversationId: 'conv_target_12345' }
    });
    assert.equal(env.getCounts().convRowClicks, 1);
    const resMsg = posted.find((m) => m.type === 'agy-timeline:open-conv-result');
    assert.equal(resMsg?.ok, true);
    assert.equal(resMsg?.method, 'dom');
    assert.equal(resMsg?.requestId, 'req_dom_1');

    // Ineffective DOM click (row exists but click doesn't switch view) -> honest failure after verification
    const deadRow = env.doc.createElement('div');
    deadRow.setAttribute('data-testid', 'conversation-row-sidebar');
    deadRow.setAttribute('data-cascade-id', 'conv_dead_row_7777');
    env.doc.body.appendChild(deadRow);
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', requestId: 'req_dead_1', conversationId: 'conv_dead_row_7777' }
    });
    await new Promise((r) => setTimeout(r, 90));
    const deadMsg = posted.filter((m) => m.type === 'agy-timeline:open-conv-result').at(-1);
    assert.equal(deadMsg?.ok, false);
    assert.equal(deadMsg?.method, 'none');
    assert.equal(deadMsg?.reason, 'dom-click-unverified');
    assert.equal(deadMsg?.requestId, 'req_dead_1');

    // Missing conversation with neither router nor DOM row -> honest failure, NEVER pushState
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', requestId: 'req_miss_1', conversationId: 'conv_missing_8888' }
    });
    assert.equal(pushStateCount, 0, 'must NOT fake navigation via history.pushState');
    const missMsg = posted.filter((m) => m.type === 'agy-timeline:open-conv-result').at(-1);
    assert.equal(missMsg?.ok, false);
    assert.equal(missMsg?.method, 'none');
    assert.equal(missMsg?.reason, 'host-router-unavailable');
    assert.equal(missMsg?.requestId, 'req_miss_1');

    // lineage-state -> collapse posts close-popovers
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:lineage-state', open: true }
    });
    drawer.setCollapsed(true);
    assert.equal(posted.some((m) => m.type === 'agy-timeline:close-popovers'), true);

    drawer.destroy();
  }

  // 2. React Fiber TanStack Router navigation succeeds for archived conversation absent from sidebar DOM
  {
    const env = createMockHostEnv();
    const routerCalls = [];
    const mockRouter = {
      state: { location: { pathname: '/c/conv_init_123456' } },
      navigate: async (arg) => {
        routerCalls.push(arg);
        if (arg?.params?.cascadeId) {
          mockRouter.state.location.pathname = `/c/${arg.params.cascadeId}`;
          env.win.location.pathname = `/c/${arg.params.cascadeId}`;
          env.convView.setAttribute('data-cascade-id', arg.params.cascadeId);
        }
      }
    };
    const rootAppEl = env.doc.createElement('div');
    rootAppEl.id = 'root';
    rootAppEl['__reactContainer$test'] = {
      current: {
        memoizedProps: {},
        child: {
          memoizedProps: { value: mockRouter },
          child: null,
          sibling: null
        },
        sibling: null
      }
    };
    env.doc.body.appendChild(rootAppEl);

    const drawer = installDrawer(
      {
        serverOrigin: 'http://127.0.0.1:4199',
        bootToken: 'bt-123',
        prefsToken: 'pt-456',
        initialPrefs: { collapsed: true, mode: 'docked', dockedWidth: 320 }
      },
      { window: env.win, document: env.doc, fetch: env.mockFetch }
    );
    drawer.setCollapsed(false);

    const rootEl = env.doc.querySelector('.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]');
    const iframeEl = rootEl.children[1].children[0];
    const posted = [];
    iframeEl.contentWindow.postMessage = (msg) => posted.push(msg);

    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', requestId: 'req_router_1', conversationId: 'conv_archived_9999' }
    });
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(routerCalls.length, 1);
    assert.deepEqual(routerCalls[0], { to: '/c/$cascadeId', params: { cascadeId: 'conv_archived_9999' } });
    const ack = posted.find((m) => m.type === 'agy-timeline:open-conv-result');
    assert.equal(ack?.ok, true);
    assert.equal(ack?.method, 'router');
    assert.equal(ack?.requestId, 'req_router_1');
    assert.equal(ack?.conversationId, 'conv_archived_9999');
    assert.equal(posted.some((m) => m.type === 'agy-timeline:host-sync' && m.payload?.conversationId === 'conv_archived_9999'), true);

    drawer.destroy();
  }

  // 3. Destroy mid-navigation must cancel subsequent navigate() attempts
  {
    const env = createMockHostEnv();
    const callsAfterDestroyTest = [];
    const slowRouter = {
      state: { location: { pathname: '/c/conv_init_123456' } },
      navigate: (arg) => {
        callsAfterDestroyTest.push(arg);
        return new Promise((resolve) => setTimeout(resolve, 40));
      }
    };
    const rootAppEl = env.doc.createElement('div');
    rootAppEl.id = 'root';
    rootAppEl['__reactContainer$test'] = {
      current: { memoizedProps: {}, child: { memoizedProps: { value: slowRouter }, child: null, sibling: null }, sibling: null }
    };
    env.doc.body.appendChild(rootAppEl);

    const drawer = installDrawer(
      {
        serverOrigin: 'http://127.0.0.1:4199',
        bootToken: 'bt-123',
        prefsToken: 'pt-456',
        initialPrefs: { collapsed: true, mode: 'docked', dockedWidth: 320 }
      },
      { window: env.win, document: env.doc, fetch: env.mockFetch }
    );
    drawer.setCollapsed(false);
    const rootEl = env.doc.querySelector('.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]');
    const iframeEl = rootEl.children[1].children[0];
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', requestId: 'req_destroy_1', conversationId: 'conv_archived_9999' }
    });
    drawer.destroy();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(callsAfterDestroyTest.length, 1, 'must NOT call navigate() a second time after destroy()');
  }

  // 4. Superseded navigation request: A then B -> A must NOT retry or emit ok:true
  {
    const env = createMockHostEnv();
    const calls = [];
    const raceRouter = {
      state: { location: { pathname: '/c/conv_init_123456' } },
      navigate: async (arg) => {
        calls.push(arg);
        if (arg?.params?.cascadeId === 'conv_req_aaaa_1111') {
          await new Promise((r) => setTimeout(r, 60));
          return;
        }
        if (arg?.params?.cascadeId === 'conv_req_bbbb_2222') {
          raceRouter.state.location.pathname = '/c/conv_req_bbbb_2222';
          env.win.location.pathname = '/c/conv_req_bbbb_2222';
          env.convView.setAttribute('data-cascade-id', 'conv_req_bbbb_2222');
        }
      }
    };
    const rootAppEl = env.doc.createElement('div');
    rootAppEl.id = 'root';
    rootAppEl['__reactContainer$test'] = {
      current: { memoizedProps: {}, child: { memoizedProps: { value: raceRouter }, child: null, sibling: null }, sibling: null }
    };
    env.doc.body.appendChild(rootAppEl);

    const drawer = installDrawer(
      {
        serverOrigin: 'http://127.0.0.1:4199',
        bootToken: 'bt-123',
        prefsToken: 'pt-456',
        initialPrefs: { collapsed: true, mode: 'docked', dockedWidth: 320 }
      },
      { window: env.win, document: env.doc, fetch: env.mockFetch }
    );
    drawer.setCollapsed(false);
    const rootEl = env.doc.querySelector('.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]');
    const iframeEl = rootEl.children[1].children[0];
    const posted = [];
    iframeEl.contentWindow.postMessage = (msg) => posted.push(msg);

    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', requestId: 'req_a', conversationId: 'conv_req_aaaa_1111' }
    });
    env.win.dispatchWindowMessage({
      source: iframeEl.contentWindow,
      origin: 'http://127.0.0.1:4199',
      data: { type: 'agy-timeline:open-conv', requestId: 'req_b', conversationId: 'conv_req_bbbb_2222' }
    });
    await new Promise((r) => setTimeout(r, 100));

    const resA = posted.find((m) => m.type === 'agy-timeline:open-conv-result' && m.requestId === 'req_a');
    const resB = posted.find((m) => m.type === 'agy-timeline:open-conv-result' && m.requestId === 'req_b');
    assert.equal(resB?.ok, true);
    assert.equal(resA?.ok, false);
    assert.equal(resA?.reason, 'superseded');
    assert.equal(calls.some((c) => c?.to === '/c/conv_req_aaaa_1111'), false, 'superseded request A must not run second navigate arg');
    drawer.destroy();
  }
});

// =========================================================================
// Spec 6: Sidecar resident drawer, single-instance lock, takeover, nudge off
// =========================================================================

test('Spec 6.1: server.mjs /health exposes pid, service, port while /api/health keeps auth gate', async () => {
  const srv = createTimelineServer({
    host: '127.0.0.1',
    port: 0,
    sessionToken: 'spec6-health-token',
    serviceName: 'agy-timeline-spec6-health'
  });
  const info = await srv.start();
  try {
    const pub = await fetch(`${info.origin}/health`);
    assert.equal(pub.status, 200);
    const pubJson = await pub.json();
    assert.equal(pubJson.ok, true);
    assert.equal(pubJson.service, 'agy-timeline-spec6-health');
    assert.equal(pubJson.port, info.port);
    assert.equal(pubJson.pid, process.pid);

    const apiNoAuth = await fetch(`${info.origin}/api/health`);
    assert.equal(apiNoAuth.status, 401);

    const apiAuth = await fetch(`${info.origin}/api/health`, {
      headers: { 'X-Sidecar-Token': 'spec6-health-token' }
    });
    assert.equal(apiAuth.status, 200);
  } finally {
    await srv.stop();
  }
});

test('Spec 6.2: daemon mutex enforces cross-process exclusion, reclaims dead PID, never steals old live PID', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-spec6-lock-'));
  const acquirePath = path.join(tmpDir, 'daemon.lock.acquire');
  const daemonUrl = new URL('./daemon.mjs', import.meta.url).href;
  try {
    // 1. Live holder lock with ancient acquiredAt=0 must NEVER be stolen by age
    fs.writeFileSync(
      acquirePath,
      JSON.stringify({ pid: process.pid, ownerToken: 'live-ancient-holder', acquiredAt: 0 }),
      'utf8'
    );
    await assert.rejects(
      () => acquireDaemonMutex(acquirePath, 'intruder-token', { timeoutMs: 180, pollMs: 25, pid: process.pid + 99999 }),
      (err) => err && err.code === 'ELOCKTIMEOUT'
    );
    const intact = JSON.parse(fs.readFileSync(acquirePath, 'utf8'));
    assert.equal(intact.ownerToken, 'live-ancient-holder');
    fs.unlinkSync(acquirePath);

    // 2. Confirmed dead PID lock is reclaimed cleanly
    fs.writeFileSync(
      acquirePath,
      JSON.stringify({ pid: 99999991, ownerToken: 'dead-holder', acquiredAt: Date.now() }),
      'utf8'
    );
    const reclaimed = await acquireDaemonMutex(acquirePath, 'reclaimer-token', {
      timeoutMs: 1000,
      pollMs: 20,
      isPidAliveFn: () => false
    });
    const afterReclaim = JSON.parse(fs.readFileSync(acquirePath, 'utf8'));
    assert.equal(afterReclaim.ownerToken, 'reclaimer-token');
    reclaimed.release();
    assert.equal(fs.existsSync(acquirePath), false);

    // 3. Real dual child processes competing for mutex never overlap critical section
    const workerCode = `
      import fs from 'node:fs';
      import { acquireDaemonMutex } from ${JSON.stringify(daemonUrl)};
      const acquirePath = process.argv[1];
      const tracePath = process.argv[2];
      const id = process.argv[3];
      const lock = await acquireDaemonMutex(acquirePath, 'tok-' + id, { timeoutMs: 4000, pollMs: 15 });
      fs.appendFileSync(tracePath, 'ENTER:' + id + '\\n', 'utf8');
      await new Promise((r) => setTimeout(r, 120));
      fs.appendFileSync(tracePath, 'EXIT:' + id + '\\n', 'utf8');
      lock.release();
    `;
    const tracePath = path.join(tmpDir, 'trace.log');
    const p1 = spawn(process.execPath, ['--input-type=module', '-e', workerCode, acquirePath, tracePath, 'A'], { stdio: 'inherit' });
    const p2 = spawn(process.execPath, ['--input-type=module', '-e', workerCode, acquirePath, tracePath, 'B'], { stdio: 'inherit' });
    const [r1, r2] = await Promise.all([waitForChildExit(p1), waitForChildExit(p2)]);
    assert.equal(r1.code, 0);
    assert.equal(r2.code, 0);
    const events = fs.readFileSync(tracePath, 'utf8').trim().split(/\r?\n/);
    assert.equal(events.length, 4);
    assert.equal(events[0].replace('ENTER:', ''), events[1].replace('EXIT:', ''), 'critical section must not interleave');
    assert.equal(events[2].replace('ENTER:', ''), events[3].replace('EXIT:', ''), 'second holder must run cleanly after release');
    assert.equal(fs.existsSync(acquirePath), false);

    // 4. Real dual processes racing to reclaim the SAME confirmed dead-PID lock must serialize cleanly
    const deadTracePath = path.join(tmpDir, 'dead-reclaim-trace.log');
    fs.writeFileSync(
      acquirePath,
      JSON.stringify({ pid: 99999991, ownerToken: 'dead-race-holder', acquiredAt: Date.now() }),
      'utf8'
    );
    const d1 = spawn(process.execPath, ['--input-type=module', '-e', workerCode, acquirePath, deadTracePath, 'X'], { stdio: 'inherit' });
    const d2 = spawn(process.execPath, ['--input-type=module', '-e', workerCode, acquirePath, deadTracePath, 'Y'], { stdio: 'inherit' });
    const [dr1, dr2] = await Promise.all([waitForChildExit(d1), waitForChildExit(d2)]);
    assert.equal(dr1.code, 0);
    assert.equal(dr2.code, 0);
    const deadEvents = fs.readFileSync(deadTracePath, 'utf8').trim().split(/\r?\n/);
    assert.equal(deadEvents.length, 4);
    assert.equal(deadEvents[0].replace('ENTER:', ''), deadEvents[1].replace('EXIT:', ''), 'dead-lock reclaimers must never enter critical section concurrently');
    assert.equal(deadEvents[2].replace('ENTER:', ''), deadEvents[3].replace('EXIT:', ''));
    assert.equal(fs.existsSync(acquirePath), false);

    // 5. cleanupStaleFilesIfOwnerDead refuses to delete files when mutex is held
    const rtLocked = path.join(tmpDir, 'rt-locked.json');
    const lkLocked = path.join(tmpDir, 'daemon.lock');
    fs.writeFileSync(rtLocked, JSON.stringify({ pid: 99999992, ownerToken: 'dead-rt' }), 'utf8');
    fs.writeFileSync(lkLocked, JSON.stringify({ pid: 99999992, ownerToken: 'dead-lk' }), 'utf8');
    const heldMutex = await acquireDaemonMutex(`${lkLocked}.acquire`, 'holder-for-cleanup', { timeoutMs: 1000 });
    try {
      const cleaned = await cleanupStaleFilesIfOwnerDead(rtLocked, lkLocked, { timeoutMs: 150 });
      assert.equal(cleaned, false);
      assert.equal(fs.existsSync(rtLocked), true, 'must not delete runtime file without holding mutex');
      assert.equal(fs.existsSync(lkLocked), true, 'must not delete lock file without holding mutex');
    } finally {
      heldMutex.release();
    }
    const cleanedAfter = await cleanupStaleFilesIfOwnerDead(rtLocked, lkLocked, { timeoutMs: 1000, isPidAliveFn: () => false });
    assert.equal(cleanedAfter, true);
    assert.equal(fs.existsSync(rtLocked), false);
    assert.equal(fs.existsSync(lkLocked), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Spec 6.3: dual daemon takeover retires previous owner silently without removing new files, removeOwnedFile checks ownership', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-spec6-takeover-'));
  const runtimePath = path.join(tmpDir, 'runtime.json');
  const lockPath = path.join(tmpDir, 'daemon.lock');
  const prefsPath = path.join(tmpDir, 'prefs.json');
  const daemonScript = path.join(__dirname, 'daemon.mjs');
  const isolatedEnv = {
    ...process.env,
    APPDATA: tmpDir,
    LOCALAPPDATA: tmpDir,
    AG_CDP_PORT: '',
    AGY_TIMELINE_DRAWER_RUNTIME_PATH: runtimePath,
    AGY_TIMELINE_DRAWER_LOCK_PATH: lockPath,
    AGY_TIMELINE_DRAWER_PREFS_PATH: prefsPath,
    AGY_TIMELINE_CONFIG_PATH: path.join(tmpDir, 'config.json')
  };

  let procA = null;
  let procB = null;
  try {
    // Direct ownership test
    const testOwned = path.join(tmpDir, 'owned.json');
    fs.writeFileSync(testOwned, JSON.stringify({ pid: process.pid, ownerToken: 'tok-owner' }), 'utf8');
    assert.equal(removeOwnedFile(testOwned, 'tok-wrong', process.pid), false);
    assert.equal(removeOwnedFile(testOwned, 'tok-owner', process.pid + 1), false);
    assert.equal(fs.existsSync(testOwned), true);
    assert.equal(removeOwnedFile(testOwned, 'tok-owner', process.pid), true);
    assert.equal(fs.existsSync(testOwned), false);

    // Real process A -> B takeover
    procA = spawn(process.execPath, [daemonScript], { env: isolatedEnv, stdio: 'pipe' });
    const rtA = await waitForFileJson(runtimePath, (d) => d.pid === procA.pid && d.ownerToken);
    assert.ok(rtA.port > 0);

    procB = spawn(process.execPath, [daemonScript], { env: isolatedEnv, stdio: 'pipe' });
    const exitA = await waitForChildExit(procA, 8000);
    assert.equal(exitA.code, 0, 'superseded daemon A must exit cleanly with code 0');

    const rtB = await waitForFileJson(runtimePath, (d) => d.pid === procB.pid && d.ownerToken !== rtA.ownerToken);
    const lockB = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    assert.equal(rtB.pid, procB.pid);
    assert.equal(lockB.ownerToken, rtB.ownerToken);
    const healthB = await fetch(`http://127.0.0.1:${rtB.port}/health`);
    assert.equal(healthB.status, 200);
    const hb = await healthB.json();
    assert.equal(hb.pid, procB.pid);

    procB.kill('SIGTERM');
    await waitForChildExit(procB, 6000);
    procB = null;

    // Legacy lockless daemon (distinct live dummy PID) that refuses to exit MUST abort takeover without overwriting runtime/lock
    const dummy = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' });
    let handleIfBuggy = null;
    try {
      fs.writeFileSync(runtimePath, JSON.stringify({ service: 'agy-timeline-drawer', pid: dummy.pid, port: 0 }), 'utf8');
      if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
      await assert.rejects(
        async () => {
          handleIfBuggy = await runDaemon({
            runtimePath,
            lockPath,
            prefsPath,
            configPath: path.join(tmpDir, 'config.json'),
            env: isolatedEnv,
            verifyOldProcess: () => true,
            terminatePid: () => false,
            skipSignals: true,
            exitFn: () => {}
          });
        },
        /Refusing takeover: legacy drawer daemon/
      );
      const preserved = JSON.parse(fs.readFileSync(runtimePath, 'utf8'));
      assert.equal(preserved.pid, dummy.pid, 'failed legacy takeover must leave original runtime.json intact');
      assert.equal(fs.existsSync(lockPath), false, 'failed legacy takeover must not create new daemon.lock');
    } finally {
      await handleIfBuggy?.shutdown?.('test-cleanup', { cleanDom: false });
      if (dummy.exitCode === null) dummy.kill('SIGKILL');
      await waitForChildExit(dummy, 4000).catch(() => {});
    }

    // Active drawer /health WITHOUT pid + verifyOldProcess=false MUST refuse takeover (prevent dual instance)
    const dummyUnverified = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' });
    const fakeHealthSrv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'agy-timeline-drawer' }));
    });
    let unverifiedHandle = null;
    try {
      await new Promise((resolve) => fakeHealthSrv.listen(0, '127.0.0.1', resolve));
      const fakePort = fakeHealthSrv.address().port;
      fs.writeFileSync(runtimePath, JSON.stringify({ service: 'agy-timeline-drawer', pid: dummyUnverified.pid, port: fakePort }), 'utf8');
      if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
      await assert.rejects(
        async () => {
          unverifiedHandle = await runDaemon({
            runtimePath,
            lockPath,
            prefsPath,
            configPath: path.join(tmpDir, 'config.json'),
            env: isolatedEnv,
            verifyOldProcess: () => false,
            terminatePid: () => false,
            skipSignals: true,
            exitFn: () => {}
          });
        },
        /Refusing takeover: active drawer service/
      );
      const preservedUnverified = JSON.parse(fs.readFileSync(runtimePath, 'utf8'));
      assert.equal(preservedUnverified.pid, dummyUnverified.pid, 'unverified active service must preserve original runtime.json');
      assert.equal(fs.existsSync(lockPath), false, 'unverified active service must not create new daemon.lock');
    } finally {
      await unverifiedHandle?.shutdown?.('test-cleanup', { cleanDom: false });
      await new Promise((resolve) => fakeHealthSrv.close(() => resolve()));
      if (dummyUnverified.exitCode === null) dummyUnverified.kill('SIGKILL');
      await waitForChildExit(dummyUnverified, 4000).catch(() => {});
    }
  } finally {
    if (procA && procA.exitCode === null) procA.kill('SIGKILL');
    if (procB && procB.exitCode === null) procB.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Spec 6.4: --sidecar watches config.json (BOM, transient malformed JSON, strict false exit)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-spec6-sidecar-'));
  const runtimePath = path.join(tmpDir, 'runtime.json');
  const lockPath = path.join(tmpDir, 'daemon.lock');
  const configPath = path.join(tmpDir, 'config.json');
  const daemonScript = path.join(__dirname, 'daemon.mjs');

  // Unit test watcher cache & strict boolean semantics
  fs.writeFileSync(configPath, '\uFEFF{"plugins":{"agy-timeline":{"enabled":true}}}', 'utf8');
  const watcher = createConfigEnabledWatcher(configPath);
  const first = watcher.check();
  assert.equal(first.disabled, false);
  assert.equal(first.transientError, false);
  const second = watcher.check();
  assert.equal(second.cached, true);

  // String "false" must NOT be treated as disabled boolean false
  fs.writeFileSync(configPath, '{"plugins":{"agy-timeline":{"enabled":"false"}}}', 'utf8');
  const futureTime = new Date(Date.now() + 2000);
  fs.utimesSync(configPath, futureTime, futureTime);
  assert.equal(watcher.check().disabled, false);

  // Malformed JSON is transient error, never false kill
  fs.writeFileSync(configPath, '{broken json', 'utf8');
  const futureTime2 = new Date(Date.now() + 4000);
  fs.utimesSync(configPath, futureTime2, futureTime2);
  const mal = watcher.check();
  assert.equal(mal.disabled, false);
  assert.equal(mal.transientError, true);

  // Real --sidecar child process lifecycle
  fs.writeFileSync(configPath, '\uFEFF{"plugins":{"agy-timeline":{"enabled":true}}}', 'utf8');
  const proc = spawn(process.execPath, [daemonScript, '--sidecar'], {
    env: {
      ...process.env,
      APPDATA: tmpDir,
      LOCALAPPDATA: tmpDir,
      AG_CDP_PORT: '',
      AGY_TIMELINE_DRAWER_RUNTIME_PATH: runtimePath,
      AGY_TIMELINE_DRAWER_LOCK_PATH: lockPath,
      AGY_TIMELINE_DRAWER_PREFS_PATH: path.join(tmpDir, 'prefs.json'),
      AGY_TIMELINE_CONFIG_PATH: configPath
    },
    stdio: 'pipe'
  });
  try {
    const rt = await waitForFileJson(runtimePath, (d) => d.pid === proc.pid && d.sidecar === true);
    assert.ok(rt.port > 0);

    // Malformed config must NOT kill sidecar daemon
    fs.writeFileSync(configPath, '{"plugins": {', 'utf8');
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(proc.exitCode, null, 'malformed config.json must not kill sidecar');

    // Switching enabled strictly to false (with BOM) triggers graceful exit 0 and owned cleanup
    fs.writeFileSync(configPath, '\uFEFF{"plugins":{"agy-timeline":{"enabled":false}}}', 'utf8');
    const exitInfo = await waitForChildExit(proc, 8000);
    assert.equal(exitInfo.code, 0, 'sidecar must exit 0 when plugin is disabled');
    assert.equal(fs.existsSync(runtimePath), false, 'runtime.json should be cleaned on self-shutdown');
    assert.equal(fs.existsSync(lockPath), false, 'daemon.lock should be cleaned on self-shutdown');
  } finally {
    if (proc.exitCode === null) proc.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Spec 6.5: host-drawer.js deferred mount merges config idempotently, cancels on destroy, and times out cleanly', () => {
  const source = fs.readFileSync(HOST_DRAWER_PATH, 'utf8');
  const createPendingSandbox = () => {
    const env = createMockHostEnv();
    const docListeners = new Map();
    const intervals = new Map();
    let nextIntId = 1;
    let fakeNow = 1000;
    const savedHead = env.doc.head;
    const savedBody = env.doc.body;
    const coldDoc = {
      ...env.doc,
      head: null,
      body: null,
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        docListeners.get(type)?.delete(fn);
      },
      dispatch(type) {
        for (const fn of [...(docListeners.get(type) || [])]) fn();
      }
    };
    const sandbox = Object.assign(env.win, {
      document: coldDoc,
      setInterval: (fn, ms) => {
        const id = nextIntId++;
        intervals.set(id, { fn, ms });
        return id;
      },
      clearInterval: (id) => intervals.delete(id),
      setTimeout,
      clearTimeout,
      Date: Object.assign(function (...a) { return new Date(...a); }, { now: () => fakeNow }),
      Math, JSON, URL, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map
    });
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    return { env, coldDoc, savedHead, savedBody, docListeners, intervals, sandbox, advanceNow: (ms) => { fakeNow += ms; } };
  };

  // Case A: double deferred inject merges latest config, single listener & interval, mounts on DOMContentLoaded
  const a = createPendingSandbox();
  sandboxRun(a.sandbox, source, { serverOrigin: 'http://127.0.0.1:4101', bootToken: 'old-bt' });
  assert.equal(a.sandbox.__AGY_TIMELINE_DRAWER_STATUS__.state, 'deferred');
  assert.equal(a.sandbox.__AGY_TIMELINE_DRAWER_STATUS__.mounted, false);
  assert.equal(a.docListeners.get('DOMContentLoaded')?.size || 0, 1);
  assert.equal(a.intervals.size, 1);

  sandboxRun(a.sandbox, source, { serverOrigin: 'http://127.0.0.1:4102', bootToken: 'new-bt', prefsToken: 'pt-2' });
  assert.equal(a.docListeners.get('DOMContentLoaded')?.size || 0, 1, 'must not duplicate DOMContentLoaded listener');
  assert.equal(a.intervals.size, 1, 'must not duplicate poll interval');

  a.coldDoc.head = a.savedHead;
  a.coldDoc.body = a.savedBody;
  a.coldDoc.dispatch('DOMContentLoaded');
  assert.equal([...a.intervals.values()].some((it) => it.ms === 100), false, 'deferred 100ms poll timer must be cleared after mount');
  assert.equal(a.docListeners.get('DOMContentLoaded')?.size || 0, 0);
  assert.equal(a.sandbox.__AGY_TIMELINE_DRAWER_STATUS__.state, 'mounted');
  assert.equal(a.sandbox.__AGY_TIMELINE_DRAWER_STATUS__.mounted, true);
  a.sandbox.__AGY_TIMELINE_DRAWER__.setCollapsed(false);
  const iframe = a.coldDoc.querySelector('iframe.ag-tl-drawer-iframe') || a.coldDoc.querySelectorAll('.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]')[0]?.children?.[1]?.children?.[0];
  assert.match(String(iframe?.src || ''), /4102/);
  assert.match(String(iframe?.src || ''), /new-bt/);
  a.sandbox.__AGY_TIMELINE_DRAWER__.destroy();
  assert.equal(a.intervals.size, 0, 'all intervals must be cleared on destroy');
  assert.equal('__AGY_TIMELINE_DRAWER_STATUS__' in a.sandbox, false);
  assert.equal('__AGY_TIMELINE_DRAWER_PENDING__' in a.sandbox, false);

  // Case B: DESTROY_EXPRESSION cancels pending mount cleanly
  const b = createPendingSandbox();
  sandboxRun(b.sandbox, source, { serverOrigin: 'http://127.0.0.1:4103', bootToken: 'bt-c' });
  assert.equal(b.intervals.size, 1);
  vm.runInNewContext(DESTROY_EXPRESSION, b.sandbox);
  assert.equal(b.intervals.size, 0);
  assert.equal(b.docListeners.get('DOMContentLoaded')?.size || 0, 0);
  assert.equal('__AGY_TIMELINE_DRAWER_PENDING__' in b.sandbox, false);

  // Case C: times out cleanly after 5s budget
  const c = createPendingSandbox();
  sandboxRun(c.sandbox, source, { serverOrigin: 'http://127.0.0.1:4104', bootToken: 'bt-d' });
  c.advanceNow(5100);
  for (const it of [...c.intervals.values()]) it.fn();
  assert.equal(c.intervals.size, 0);
  assert.equal(c.sandbox.__AGY_TIMELINE_DRAWER_STATUS__.ok, false);
  assert.equal(c.sandbox.__AGY_TIMELINE_DRAWER_STATUS__.state, 'timeout');
});

test('Spec 6.6: buildInjectExpression, validateInjectResult, CHECK_MOUNT_EXPRESSION, and Page.loadEventFired guard', () => {
  const hostScript = fs.readFileSync(HOST_DRAWER_PATH, 'utf8');
  const expr = buildInjectExpression(hostScript, {
    serverOrigin: 'http://127.0.0.1:4300',
    bootToken: 'bt-check',
    prefsToken: 'pt-check'
  });
  const env = createMockHostEnv();
  const sandbox = Object.assign(env.win, {
    document: env.doc,
    setInterval, clearInterval, setTimeout, clearTimeout,
    Date, Math, JSON, URL, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map
  });
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const res = vm.runInNewContext(expr, sandbox);
  assert.equal(res.ok, true);
  assert.equal(res.state, 'mounted');
  assert.equal(res.mounted, true);
  assert.doesNotThrow(() => validateInjectResult(res));

  const mountCheck = vm.runInNewContext(CHECK_MOUNT_EXPRESSION, sandbox);
  assert.equal(mountCheck.mounted, true);
  assert.equal(mountCheck.pending, false);

  assert.throws(() => validateInjectResult(null), /invalid non-object/);
  assert.throws(() => validateInjectResult({ ok: false, state: 'failed', mounted: false, reason: 'boom' }), /rejected/);
  assert.throws(() => validateInjectResult({ ok: true, state: 'mounted', mounted: false, reason: 'ghost' }), /not verified/);
  assert.doesNotThrow(() => validateInjectResult({ ok: true, state: 'deferred', mounted: false, reason: 'dom-not-ready' }));

  vm.runInNewContext(DESTROY_EXPRESSION, sandbox);

  // Ensure daemon.mjs Page.loadEventFired never swallows inject errors silently
  const daemonSrc = fs.readFileSync(path.join(__dirname, 'daemon.mjs'), 'utf8');
  assert.doesNotMatch(daemonSrc, /Page\.loadEventFired[\s\S]{0,120}\.catch\(\(\) => \{\}\)/);
});

test('Spec 6.8: sidecar.json, hooks.json, and deploy-plugin.ps1 match Spec 6 contract', () => {
  const sidecar = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'plugin-manifest', 'sidecar.json'), 'utf8'));
  assert.equal(sidecar.command, 'node');
  assert.deepEqual(sidecar.args, ['../../drawer/daemon.mjs', '--sidecar']);
  assert.equal(sidecar.restart_policy, 'on-failure');
  assert.equal(sidecar.has_web_ui, false);
  assert.equal('ui_config' in sidecar, false);
  assert.equal('agent_permissions' in sidecar, false);

  const hooks = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'plugin-manifest', 'hooks.json'), 'utf8'));
  assert.ok(Array.isArray(hooks['agy-timeline-nudge']?.PreInvocation));
  assert.equal('PostToolUse' in (hooks['agy-timeline-nudge'] || {}), false);

  const deployPs1 = fs.readFileSync(path.join(ROOT_DIR, 'deploy-plugin.ps1'), 'utf8');
  for (const required of [
    'server.mjs', 'index.html', 'styles.css', 'app.js', 'mock-data.js',
    'drawer\\daemon.mjs', 'drawer\\cdp-client.mjs', 'drawer\\host-drawer.js',
    'drawer\\start-drawer.ps1', 'drawer\\stop-drawer.ps1',
    'sidecars", "drawer"', 'sidecar.json'
  ]) {
    assert.ok(deployPs1.includes(required), `deploy-plugin.ps1 must reference ${required}`);
  }
  assert.match(deployPs1, /sidecars[\s\S]*timeline/);
  assert.match(deployPs1, /\$remaining\.Count -eq 0/);
  assert.doesNotMatch(deployPs1, /(?:Set-Content|Copy-Item|Out-File|Add-Content|Move-Item)[^\r\n]*config\.json/i);
});

test('Spec 6.9: daemon command-line matcher & PS scripts match node/Antigravity daemons strictly without false hits', async () => {
  const repoDaemonPath = path.join(__dirname, 'daemon.mjs');
  const jsCases = [
    { cmd: `"C:\\Program Files\\nodejs\\node.exe" "${repoDaemonPath}"`, expect: true },
    { cmd: '"C:\\Users\\x\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe" ../../drawer/daemon.mjs --sidecar', expect: true },
    { cmd: '"C:\\Users\\x\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe"', expect: false },
    { cmd: '"C:\\Users\\x\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe" --type=renderer ../../drawer/daemon.mjs --sidecar', expect: false },
    { cmd: 'node.exe D:\\repo\\drawer\\daemon.mjs --remove', expect: false },
    { cmd: 'node.exe -e "console.log(\'drawer/daemon.mjs\')"', expect: false },
    { cmd: 'node.exe C:\\other\\script.mjs drawer/daemon.mjs', expect: false }
  ];
  for (const c of jsCases) {
    assert.equal(isDrawerDaemonCommandLine(c.cmd), c.expect, `JS matcher mismatch for: ${c.cmd}`);
  }

  const psCases = [
    { name: 'node.exe', cmd: `"C:\\Program Files\\nodejs\\node.exe" "${repoDaemonPath}"`, pid: 101, verifiedPid: 0, expect: true },
    { name: 'node.exe', cmd: '"C:\\Program Files\\nodejs\\node.exe" "D:\\other-project\\drawer\\daemon.mjs"', pid: 108, verifiedPid: 0, expect: false },
    { name: 'node.exe', cmd: '"C:\\Program Files\\nodejs\\node.exe" "D:\\other-project\\drawer\\daemon.mjs"', pid: 109, verifiedPid: 109, expect: true },
    { name: 'Antigravity.exe', cmd: '"C:\\Users\\x\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe" ../../drawer/daemon.mjs --sidecar', pid: 102, verifiedPid: 0, expect: false },
    { name: 'Antigravity.exe', cmd: '"C:\\Users\\x\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe" ../../drawer/daemon.mjs --sidecar', pid: 102, verifiedPid: 102, expect: true },
    { name: 'Antigravity.exe', cmd: '"C:\\Users\\x\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe"', pid: 103, verifiedPid: 103, expect: false },
    { name: 'Antigravity.exe', cmd: '"C:\\Users\\x\\AppData\\Local\\Programs\\antigravity\\Antigravity.exe" --type=renderer ../../drawer/daemon.mjs --sidecar', pid: 104, verifiedPid: 104, expect: false },
    { name: 'node.exe', cmd: `node.exe "${repoDaemonPath}" --remove`, pid: 105, verifiedPid: 105, expect: false },
    { name: 'node.exe', cmd: 'node.exe -e "console.log(\'drawer/daemon.mjs\')"', pid: 106, verifiedPid: 0, expect: false },
    { name: 'node.exe', cmd: 'node.exe C:\\other\\script.mjs drawer/daemon.mjs', pid: 107, verifiedPid: 0, expect: false }
  ];

  if (process.platform === 'win32') {
    for (const psFile of ['start-drawer.ps1', 'stop-drawer.ps1']) {
      const fullPs = path.join(__dirname, psFile);
      const checkCmd = `
        $env:AGY_TIMELINE_DRAWER_TEST_LOAD_ONLY = '1';
        . '${fullPs.replace(/'/g, "''")}';
        $cases = $env:SPEC6_CASES_JSON | ConvertFrom-Json;
        $out = @();
        foreach ($c in $cases) {
          $got = Test-IsDrawerDaemonProcess -ProcessName $c.name -CommandLine $c.cmd -ProcessId $c.pid -VerifiedRuntimePid $c.verifiedPid;
          $out += @{ cmd = $c.cmd; pid = $c.pid; vpid = $c.verifiedPid; expect = [bool]$c.expect; got = [bool]$got };
        }
        $out | ConvertTo-Json -Compress
      `;
      const raw = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-Command', checkCmd], {
        env: { ...process.env, SPEC6_CASES_JSON: JSON.stringify(psCases) },
        encoding: 'utf8',
        windowsHide: true
      }).replace(/^\uFEFF/, '').trim();
      const results = JSON.parse(raw);
      for (const r of results) {
        assert.equal(r.got, r.expect, `${psFile} Test-IsDrawerDaemonProcess mismatch (pid=${r.pid}, vpid=${r.vpid}) for: ${r.cmd}`);
      }
    }

    // Real Get-VerifiedRuntimePid verification against loopback /health (match / missing pid / mismatch pid)
    const tmpRtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-spec6-vpid-'));
    const rtPath = path.join(tmpRtDir, 'runtime.json');
    let currentHealthBody = { ok: true, service: 'agy-timeline-drawer', pid: 4242 };
    const healthSrv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(currentHealthBody));
    });
    try {
      await new Promise((resolve) => healthSrv.listen(0, '127.0.0.1', resolve));
      const hPort = healthSrv.address().port;
      fs.writeFileSync(rtPath, JSON.stringify({ service: 'agy-timeline-drawer', pid: 4242, port: hPort }), 'utf8');

      for (const psFile of ['start-drawer.ps1', 'stop-drawer.ps1']) {
        const fullPs = path.join(__dirname, psFile);
        const callGetVerified = () => new Promise((resolve, reject) => {
          const cmd = `
            $env:AGY_TIMELINE_DRAWER_TEST_LOAD_ONLY = '1';
            . '${fullPs.replace(/'/g, "''")}';
            [int](Get-VerifiedRuntimePid -RtPath '${rtPath.replace(/'/g, "''")}')
          `;
          execFile(
            'powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-Command', cmd],
            { encoding: 'utf8', windowsHide: true, timeout: 8000 },
            (err, stdout) => {
              if (err) return reject(err);
              resolve(Number.parseInt(String(stdout || '').replace(/^\uFEFF/, '').trim(), 10));
            }
          );
        });

        currentHealthBody = { ok: true, service: 'agy-timeline-drawer', pid: 4242 };
        assert.equal(await callGetVerified(), 4242, `${psFile} must accept exact matching positive integer health.pid`);

        currentHealthBody = { ok: true, service: 'agy-timeline-drawer' };
        assert.equal(await callGetVerified(), 0, `${psFile} must reject /health missing pid`);

        currentHealthBody = { ok: true, service: 'agy-timeline-drawer', pid: 9999 };
        assert.equal(await callGetVerified(), 0, `${psFile} must reject mismatched health.pid`);
      }
    } finally {
      await new Promise((resolve) => healthSrv.close(() => resolve()));
      fs.rmSync(tmpRtDir, { recursive: true, force: true });
    }
  }
});
