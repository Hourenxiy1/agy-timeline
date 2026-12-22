(function (G) {
  'use strict';

  const STORAGE_KEY = 'agy_timeline_drawer_state_v1';
  const STYLE_ID = 'ag-tl-drawer-style';
  const OWNED_ATTR = 'data-ag-tl-drawer-owned';
  const STATE_ATTR = 'data-ag-tl-drawer-state';
  const MODE_ATTR = 'data-ag-tl-drawer-mode';
  const DEFAULT_DOCKED_W = 320;
  const MIN_DOCKED_W = 260;
  const MAX_DOCKED_W = 480;
  const MIN_CHAT_AVAIL_W = 520;
  const DEFAULT_FLOAT_W = 360;
  const DEFAULT_FLOAT_H = 620;
  const MIN_FLOAT_W = 280;
  const MAX_FLOAT_W = 680;
  const MIN_FLOAT_H = 360;
  const MAX_FLOAT_H = 2400;
  const VALID_CONV_RE = /^[a-zA-Z0-9_-]{8,64}$/;
  const DEFERRED_POLL_MS = 100;
  const DEFERRED_MAX_WAIT_MS = 5000;
  const DEFERRED_MAX_ATTEMPTS = 50;

  const CSS_TEXT = [
    '.ag-tl-drawer-root,.ag-tl-drawer-tab{--ag-tl-bg:var(--ag-cs-panel-bg,var(--sidebar,#111114));--ag-tl-bd:var(--border,rgb(255 255 255 / 0.06));--ag-tl-fg:var(--foreground,#f2f2f5);--ag-tl-muted:var(--muted-foreground,#87888f);--ag-tl-hover:var(--ag-cs-hover-wash,rgba(255,255,255,.07));--ag-tl-accent:var(--primary,#2F71E3);--ag-tl-sh:0 8px 24px -8px rgba(0,0,0,.42);--ag-tl-tab-bg:var(--ag-cs-panel-bg,var(--sidebar,#131317));}',
    'html[data-ag-cs-theme="light"] :is(.ag-tl-drawer-root,.ag-tl-drawer-tab),html.theme-light :is(.ag-tl-drawer-root,.ag-tl-drawer-tab),html[data-ag-cs-style]>body:is(.theme-light,.light-theme,.light) :is(.ag-tl-drawer-root,.ag-tl-drawer-tab){--ag-tl-bg:var(--ag-cs-panel-bg,var(--sidebar,#f7f8fa));--ag-tl-bd:var(--border,rgba(15,23,42,.09));--ag-tl-fg:var(--foreground,#18181b);--ag-tl-muted:var(--muted-foreground,#6b7280);--ag-tl-hover:rgba(15,23,42,.05);--ag-tl-accent:var(--primary,#2563eb);--ag-tl-sh:0 8px 22px -10px rgba(15,23,42,.16);--ag-tl-tab-bg:var(--ag-cs-panel-bg,rgba(255,255,255,.96));}',
    '.ag-tl-drawer-tab{position:fixed;z-index:29;top:var(--ag-tl-tab-top,52px);left:var(--ag-tl-tab-left,0px);height:28px;padding:0 9px 0 7px;border-radius:0 9px 9px 0;border:1px solid var(--ag-tl-bd);border-left:0;background:var(--ag-tl-tab-bg);color:var(--ag-tl-muted);box-shadow:var(--ag-tl-sh);display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-family:var(--font-sans,inherit);font-size:11.5px;font-weight:500;line-height:1;user-select:none;transition:background-color 120ms ease,color 120ms ease,border-color 120ms ease;}',
    '.ag-tl-drawer-root[hidden],.ag-tl-drawer-tab[hidden]{display:none !important;}',
    '.ag-tl-drawer-tab:hover{background:var(--ag-tl-hover);color:var(--ag-tl-fg);}',
    '.ag-tl-drawer-tab svg{color:var(--ag-tl-accent);flex-shrink:0;}',
    '.ag-tl-drawer-root{position:fixed;z-index:30;display:flex;flex-direction:column;background:var(--ag-tl-bg);color:var(--ag-tl-fg);border:1px solid var(--ag-tl-bd);font-family:var(--font-sans,inherit);box-sizing:border-box;overflow:hidden;user-select:none;}',
    '.ag-tl-drawer-root[data-mode="docked"]{top:var(--ag-tl-top,0px);bottom:0;left:var(--ag-tl-left,0px);width:var(--ag-tl-w,320px);border-top:0;border-bottom:0;border-left:0;border-right:1px solid var(--ag-tl-bd);border-radius:0;box-shadow:none;}',
    '.ag-tl-drawer-root[data-mode="floating"]{z-index:48;border-radius:11px;box-shadow:0 18px 46px -10px rgba(0,0,0,.58),0 0 0 1px rgba(255,255,255,.06);}',
    '.ag-tl-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:6px;height:40px;min-height:40px;padding:0 8px 0 12px;border-bottom:1px solid var(--ag-tl-bd);box-sizing:border-box;flex-shrink:0;}',
    '.ag-tl-drawer-root[data-mode="floating"] .ag-tl-drawer-head{cursor:grab;}',
    '.ag-tl-drawer-root[data-mode="floating"][data-dragging="1"] .ag-tl-drawer-head{cursor:grabbing;}',
    '.ag-tl-drawer-title-wrap{display:inline-flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;}',
    '.ag-tl-drawer-icon{display:inline-flex;align-items:center;justify-content:center;color:var(--ag-tl-accent);flex-shrink:0;}',
    '.ag-tl-drawer-title{font-size:12px;font-weight:600;color:var(--ag-tl-fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ag-tl-drawer-acts{display:inline-flex;align-items:center;gap:2px;flex-shrink:0;}',
    '.ag-tl-act-btn{position:relative;width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--ag-tl-muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;transition:background-color 120ms ease,color 120ms ease;}',
    '.ag-tl-act-btn:hover{background:var(--ag-tl-hover);color:var(--ag-tl-fg);}',
    '.ag-tl-act-btn[data-active="1"]{color:var(--ag-tl-accent);background:color-mix(in srgb,var(--ag-tl-accent) 16%,transparent);}',
    '.ag-tl-settings-dot{position:absolute;top:3px;right:3px;width:6px;height:6px;border-radius:50%;background:#e5534b;box-shadow:0 0 0 1.5px var(--ag-tl-bg);pointer-events:none;}',
    '.ag-tl-settings-dot[hidden]{display:none !important;}',
    '.ag-tl-drawer-body{position:relative;flex:1 1 auto;min-height:0;width:100%;display:flex;background:transparent;}',
    '.ag-tl-drawer-iframe{width:100%;height:100%;border:0;display:block;flex:1 1 auto;background:transparent;}',
    '.ag-tl-drawer-root[data-dragging="1"] .ag-tl-drawer-iframe{pointer-events:none !important;}',
    '.ag-tl-drawer-resizer{position:absolute;top:0;right:-3px;bottom:0;width:6px;cursor:ew-resize;z-index:6;touch-action:none;}',
    '.ag-tl-drawer-resizer::after{content:"";position:absolute;top:0;bottom:0;left:2px;width:2px;border-radius:999px;background:transparent;transition:background-color 120ms ease;}',
    '.ag-tl-drawer-resizer:hover::after,.ag-tl-drawer-resizer[data-dragging="1"]::after{background:var(--ag-tl-accent);}',
    '.ag-tl-float-se-resizer{position:absolute;right:0;bottom:0;width:14px;height:14px;cursor:nwse-resize;z-index:7;touch-action:none;display:none;}',
    '.ag-tl-drawer-root[data-mode="floating"] .ag-tl-float-se-resizer{display:block;}',
    'html[data-ag-tl-drawer-state="open"][data-ag-tl-drawer-mode="docked"] [data-testid="aux-pane-split"] > [data-split-fill-edge="right"]{padding-left:var(--ag-tl-drawer-shift,0px) !important;box-sizing:border-box !important;}'
  ].join('\n');

  function safe(fn, fallback = undefined) {
    try {
      return fn();
    } catch {
      return fallback;
    }
  }

  function clamp(num, min, max, fallback) {
    const n = Number(num);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function defaultState() {
    return {
      collapsed: true,
      mode: 'docked',
      dockedWidth: DEFAULT_DOCKED_W,
      floatLeft: 320,
      floatTop: 84,
      floatWidth: DEFAULT_FLOAT_W,
      floatHeight: DEFAULT_FLOAT_H
    };
  }

  function sanitizeState(raw, base = defaultState()) {
    const d = base || defaultState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ...d };
    }
    return {
      collapsed: typeof raw.collapsed === 'boolean' ? raw.collapsed : d.collapsed,
      mode: raw.mode === 'floating' ? 'floating' : (raw.mode === 'docked' ? 'docked' : d.mode),
      dockedWidth: typeof raw.dockedWidth === 'number' && Number.isFinite(raw.dockedWidth)
        ? clamp(raw.dockedWidth, MIN_DOCKED_W, MAX_DOCKED_W, d.dockedWidth)
        : d.dockedWidth,
      floatLeft: typeof raw.floatLeft === 'number' && Number.isFinite(raw.floatLeft)
        ? clamp(raw.floatLeft, 8, 4000, d.floatLeft)
        : d.floatLeft,
      floatTop: typeof raw.floatTop === 'number' && Number.isFinite(raw.floatTop)
        ? clamp(raw.floatTop, 4, 4000, d.floatTop)
        : d.floatTop,
      floatWidth: typeof raw.floatWidth === 'number' && Number.isFinite(raw.floatWidth)
        ? clamp(raw.floatWidth, MIN_FLOAT_W, MAX_FLOAT_W, d.floatWidth)
        : d.floatWidth,
      floatHeight: typeof raw.floatHeight === 'number' && Number.isFinite(raw.floatHeight)
        ? clamp(raw.floatHeight, MIN_FLOAT_H, MAX_FLOAT_H, d.floatHeight)
        : d.floatHeight
    };
  }

  function createSvgIcon(doc, kind, size = 14) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const add = (tag, attrs) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      svg.appendChild(node);
    };

    if (kind === 'branch') {
      add('circle', { cx: 6, cy: 5.5, r: 2.2 });
      add('circle', { cx: 6, cy: 18.5, r: 2.2 });
      add('circle', { cx: 17.5, cy: 12, r: 2.2 });
      add('path', { d: 'M6 7.7v8.6' });
      add('path', { d: 'M6 8.5c0 3.2 11.5 0 11.5 3.5' });
    } else if (kind === 'float') {
      add('rect', { x: 8, y: 8, width: 12, height: 11, rx: 2 });
      add('path', { d: 'M4 15V6a2 2 0 0 1 2-2h10' });
    } else if (kind === 'dock') {
      add('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 });
      add('path', { d: 'M9 4v16' });
    } else if (kind === 'collapse') {
      add('polyline', { points: '15 18 9 12 15 6' });
    } else if (kind === 'settings') {
      add('circle', { cx: 12, cy: 12, r: 3 });
      add('path', {
        d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'
      });
    }
    return svg;
  }

  function isPlainObject(val) {
    return Boolean(val && typeof val === 'object' && !Array.isArray(val));
  }

  function mergePendingConfig(prev, next) {
    const base = isPlainObject(prev) ? prev : {};
    const patch = isPlainObject(next) ? next : {};
    const nextOrigin = String(patch.serverOrigin || '').trim();
    const nextBoot = String(patch.bootToken || '').trim();
    const nextPrefsToken = String(patch.prefsToken || '').trim();
    const merged = {
      serverOrigin: nextOrigin || String(base.serverOrigin || '').trim(),
      bootToken: nextBoot || String(base.bootToken || '').trim(),
      prefsToken: nextPrefsToken || String(base.prefsToken || '').trim()
    };
    if (isPlainObject(patch.initialPrefs)) {
      merged.initialPrefs = { ...patch.initialPrefs };
    } else if (isPlainObject(base.initialPrefs)) {
      merged.initialPrefs = { ...base.initialPrefs };
    }
    return merged;
  }

  function isDrawerDomMounted(doc) {
    if (!doc || !doc.head || !doc.body) return false;
    const hasStyle = Boolean(doc.getElementById?.(STYLE_ID));
    if (!hasStyle) return false;
    const hasTab =
      typeof doc.querySelector === 'function'
        ? Boolean(doc.querySelector(`.ag-tl-drawer-tab[${OWNED_ATTR}="1"]`))
        : Boolean(doc.querySelectorAll?.(`.ag-tl-drawer-tab[${OWNED_ATTR}="1"]`)?.length);
    const hasRoot =
      typeof doc.querySelector === 'function'
        ? Boolean(doc.querySelector(`.ag-tl-drawer-root[${OWNED_ATTR}="1"]`))
        : Boolean(doc.querySelectorAll?.(`.ag-tl-drawer-root[${OWNED_ATTR}="1"]`)?.length);
    return hasTab || hasRoot;
  }

  function setInstallStatus(status) {
    const info = {
      ok: Boolean(status?.ok),
      state: String(status?.state || 'unknown'),
      mounted: Boolean(status?.mounted),
      reason: String(status?.reason || '')
    };
    G.__AGY_TIMELINE_DRAWER_STATUS__ = info;
    return info;
  }

  function cancelPendingMount() {
    const pending = G.__AGY_TIMELINE_DRAWER_PENDING__;
    if (pending && typeof pending.cancel === 'function') {
      safe(() => pending.cancel());
    }
    if (G.__AGY_TIMELINE_DRAWER_PENDING__ === pending) {
      delete G.__AGY_TIMELINE_DRAWER_PENDING__;
    }
  }

  function installDrawer(rawConfig = {}, envOverrides = {}) {
    const win = envOverrides.window || G;
    const doc = envOverrides.document || win?.document;
    const fetchFn = envOverrides.fetch || win?.fetch || G?.fetch;
    if (!win || !doc) {
      setInstallStatus({
        ok: false,
        state: 'unavailable',
        mounted: false,
        reason: 'missing-window-or-document'
      });
      return null;
    }

    if (G.__AGY_TIMELINE_DRAWER__ && typeof G.__AGY_TIMELINE_DRAWER__.updateConfig === 'function') {
      cancelPendingMount();
      G.__AGY_TIMELINE_DRAWER__.updateConfig(rawConfig);
      return G.__AGY_TIMELINE_DRAWER__;
    }

    if (!doc.documentElement || !doc.head || !doc.body) {
      const existingPending = G.__AGY_TIMELINE_DRAWER_PENDING__;
      if (existingPending && !existingPending.cancelled) {
        existingPending.update(rawConfig, envOverrides);
        setInstallStatus({
          ok: true,
          state: 'deferred',
          mounted: false,
          reason: 'dom-not-ready'
        });
        return null;
      }

      const startedAt = Date.now();
      let attempts = 0;
      let latestConfig = mergePendingConfig({}, rawConfig);
      let latestEnvOverrides = envOverrides;
      let pollId = 0;
      const clearInt = win.clearInterval || clearInterval;
      const setInt = win.setInterval || setInterval;

      const controller = {
        cancelled: false,
        update(nextCfg, nextEnv) {
          if (this.cancelled) return;
          latestConfig = mergePendingConfig(latestConfig, nextCfg);
          if (nextEnv && typeof nextEnv === 'object') {
            latestEnvOverrides = nextEnv;
          }
        },
        cancel() {
          if (this.cancelled) return;
          this.cancelled = true;
          if (pollId) {
            safe(() => clearInt(pollId));
            pollId = 0;
          }
          safe(() => doc.removeEventListener?.('DOMContentLoaded', onReady));
          if (G.__AGY_TIMELINE_DRAWER_PENDING__ === controller) {
            delete G.__AGY_TIMELINE_DRAWER_PENDING__;
          }
        }
      };

      const tryMount = (fromTimeoutCheck) => {
        if (controller.cancelled) return;
        const targetWin = latestEnvOverrides?.window || G;
        const targetDoc = latestEnvOverrides?.document || targetWin?.document;
        if (targetDoc && targetDoc.documentElement && targetDoc.head && targetDoc.body) {
          controller.cancel();
          try {
            installDrawer(latestConfig, latestEnvOverrides);
          } catch (err) {
            setInstallStatus({
              ok: false,
              state: 'error',
              mounted: false,
              reason: err?.message || 'deferred-install-error'
            });
          }
          return;
        }
        if (fromTimeoutCheck) {
          attempts++;
          if (attempts >= DEFERRED_MAX_ATTEMPTS || (Date.now() - startedAt) >= DEFERRED_MAX_WAIT_MS) {
            controller.cancel();
            setInstallStatus({
              ok: false,
              state: 'timeout',
              mounted: false,
              reason: 'dom-ready-timeout'
            });
          }
        }
      };

      function onReady() {
        tryMount(false);
      }

      G.__AGY_TIMELINE_DRAWER_PENDING__ = controller;
      safe(() => doc.addEventListener?.('DOMContentLoaded', onReady));
      pollId = setInt(() => tryMount(true), DEFERRED_POLL_MS);
      if (pollId && typeof pollId.unref === 'function') {
        pollId.unref();
      }
      setInstallStatus({
        ok: true,
        state: 'deferred',
        mounted: false,
        reason: 'dom-not-ready'
      });
      return null;
    }

    cancelPendingMount();

    let config = {
      serverOrigin: String(rawConfig.serverOrigin || '').trim(),
      bootToken: String(rawConfig.bootToken || '').trim(),
      prefsToken: String(rawConfig.prefsToken || '').trim()
    };

    let destroyed = false;
    let lastSyncedConvId = '';
    let lastSyncedTheme = '';
    let lastSyncedVisible = null;
    let lastSyncedCssSig = '';
    let iframeReady = false;
    let activeDragCleanup = null;
    let syncTimer = 0;
    let prefsSaveTimer = 0;
    let prefsPostInFlight = false;
    let pendingPrefsPayload = null;
    let localPrefsSeq = 0;
    let prefsHydratedOnce = false;
    const clickSyncTimers = new Set();
    const navTimers = new Set();
    let ro = null;
    let mo = null;
    let convMo = null;
    let observedSidebarEl = null;
    let observedSidebarSplit = null;
    let observedAuxSplit = null;
    let observedAuxLeft = null;
    let observedConvView = null;
    let observedConvAuxLeft = null;
    let observedMainBody = null;
    let tabEl = null;
    let rootEl = null;
    let iframeEl = null;
    let dockToggleBtn = null;
    let settingsBtnEl = null;
    let settingsDotEl = null;
    let settingsOpen = false;
    let lineageOpen = false;
    let filterActive = false;
    let cachedHostRouter = null;
    let navSeq = 0;

    function isDescendantOrSelf(node, ancestor) {
      let cur = node || null;
      while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parentElement || null;
      }
      return false;
    }

    function updateSettingsButton() {
      if (settingsBtnEl) {
        settingsBtnEl.setAttribute('data-active', settingsOpen ? '1' : '0');
        settingsBtnEl.setAttribute('aria-expanded', String(settingsOpen));
      }
      if (settingsDotEl) {
        settingsDotEl.hidden = !filterActive;
      }
    }

    function postToggleSettings(explicitOpen) {
      if (destroyed || !iframeEl || !iframeEl.contentWindow || !config.serverOrigin) return;
      const msg = typeof explicitOpen === 'boolean'
        ? { type: 'agy-timeline:toggle-settings', open: explicitOpen }
        : { type: 'agy-timeline:toggle-settings' };
      safe(() => {
        iframeEl.contentWindow.postMessage(msg, config.serverOrigin);
      });
    }

    function postClosePopovers() {
      if (destroyed || !iframeEl || !iframeEl.contentWindow || !config.serverOrigin) return;
      safe(() => {
        iframeEl.contentWindow.postMessage({ type: 'agy-timeline:close-popovers' }, config.serverOrigin);
      });
    }

    function postOpenConvResult(requestId, conversationId, result) {
      if (destroyed || !iframeEl || !iframeEl.contentWindow || !config.serverOrigin) return;
      safe(() => {
        iframeEl.contentWindow.postMessage(
          {
            type: 'agy-timeline:open-conv-result',
            requestId: String(requestId || ''),
            conversationId: String(conversationId || ''),
            ok: Boolean(result?.ok),
            method: result?.method || 'none',
            reason: result?.reason || ''
          },
          config.serverOrigin
        );
      });
    }

    function loadInitialState() {
      const defaults = defaultState();
      if (rawConfig.initialPrefs && typeof rawConfig.initialPrefs === 'object') {
        const fromDisk = sanitizeState(rawConfig.initialPrefs, defaults);
        safe(() => win.localStorage?.setItem(STORAGE_KEY, JSON.stringify(fromDisk)));
        return fromDisk;
      }
      try {
        const raw = win.localStorage?.getItem(STORAGE_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        return sanitizeState(parsed, defaults);
      } catch {
        return defaults;
      }
    }

    const state = loadInitialState();

    function getPrefsPayload() {
      return {
        collapsed: Boolean(state.collapsed),
        mode: state.mode === 'floating' ? 'floating' : 'docked',
        dockedWidth: clamp(state.dockedWidth, MIN_DOCKED_W, MAX_DOCKED_W, DEFAULT_DOCKED_W),
        floatLeft: clamp(state.floatLeft, 8, 4000, 320),
        floatTop: clamp(state.floatTop, 4, 4000, 84),
        floatWidth: clamp(state.floatWidth, MIN_FLOAT_W, MAX_FLOAT_W, DEFAULT_FLOAT_W),
        floatHeight: clamp(state.floatHeight, MIN_FLOAT_H, MAX_FLOAT_H, DEFAULT_FLOAT_H)
      };
    }

    function flushPrefsQueue() {
      if (destroyed || prefsPostInFlight || !pendingPrefsPayload) return;
      if (!config.serverOrigin || !config.prefsToken || typeof fetchFn !== 'function') {
        pendingPrefsPayload = null;
        return;
      }
      const nextPayload = pendingPrefsPayload;
      pendingPrefsPayload = null;
      prefsPostInFlight = true;
      let req = null;
      safe(() => {
        req = fetchFn(`${config.serverOrigin}/api/drawer/prefs`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Drawer-Token': config.prefsToken
          },
          body: JSON.stringify(nextPayload)
        });
      });
      if (req && typeof req.then === 'function') {
        Promise.resolve(req)
          .catch(() => {})
          .finally(() => {
            prefsPostInFlight = false;
            if (!destroyed && pendingPrefsPayload) {
              flushPrefsQueue();
            }
          });
      } else {
        prefsPostInFlight = false;
      }
    }

    function postPrefsToDisk(payload) {
      if (destroyed || !config.serverOrigin || !config.prefsToken || typeof fetchFn !== 'function') return;
      pendingPrefsPayload = payload;
      flushPrefsQueue();
    }

    function saveState({ immediate = false } = {}) {
      localPrefsSeq++;
      const snapshot = getPrefsPayload();
      safe(() => win.localStorage?.setItem(STORAGE_KEY, JSON.stringify(snapshot)));
      if (prefsSaveTimer) {
        (win.clearTimeout || clearTimeout)(prefsSaveTimer);
        prefsSaveTimer = 0;
      }
      pendingPrefsPayload = null;
      if (!config.serverOrigin || !config.prefsToken) return;
      if (immediate) {
        postPrefsToDisk(snapshot);
        return;
      }
      prefsSaveTimer = (win.setTimeout || setTimeout)(() => {
        prefsSaveTimer = 0;
        if (!destroyed) postPrefsToDisk(getPrefsPayload());
      }, 120);
      if (prefsSaveTimer && typeof prefsSaveTimer.unref === 'function') {
        prefsSaveTimer.unref();
      }
    }

    function hydratePrefsFromDisk() {
      if (destroyed || !config.serverOrigin || !config.prefsToken || typeof fetchFn !== 'function') return;
      const startSeq = localPrefsSeq;
      safe(() => {
        const req = fetchFn(`${config.serverOrigin}/api/drawer/prefs`, {
          method: 'GET',
          headers: {
            'X-Drawer-Token': config.prefsToken
          }
        });
        if (!req || typeof req.then !== 'function') return;
        req
          .then((res) => (res && res.ok ? res.json() : null))
          .then((data) => {
            if (destroyed || localPrefsSeq !== startSeq) return;
            if (!data || data.source === 'default' || !data.prefs || typeof data.prefs !== 'object') return;
            const clean = sanitizeState(data.prefs, state);
            let changed = false;
            for (const k of Object.keys(clean)) {
              if (state[k] !== clean[k]) {
                state[k] = clean[k];
                changed = true;
              }
            }
            safe(() => win.localStorage?.setItem(STORAGE_KEY, JSON.stringify(getPrefsPayload())));
            if (changed) {
              syncGeometry();
              if (iframeReady) postHostSync(true);
            }
          })
          .catch(() => {});
      });
    }

    function detectHostTheme() {
      const htmlEl = doc.documentElement;
      const csTheme = htmlEl.getAttribute('data-ag-cs-theme');
      if (csTheme === 'light' || csTheme === 'dark') return csTheme;
      const cls = `${htmlEl.className || ''} ${doc.body?.className || ''}`.toLowerCase();
      if (/\b(theme-light|light-theme|vscode-light|light)\b/.test(cls) && !/\bdark\b/.test(cls)) {
        return 'light';
      }
      if (/\b(theme-dark|dark-theme|vscode-dark|dark)\b/.test(cls)) {
        return 'dark';
      }
      return safe(() => (win.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), 'dark');
    }

    function detectHostCssVars() {
      const cs = safe(() => win.getComputedStyle?.(doc.documentElement), null);
      if (!cs || typeof cs.getPropertyValue !== 'function') return null;
      const sidebar = String(cs.getPropertyValue('--sidebar') || '').trim();
      const panelBg = String(cs.getPropertyValue('--ag-cs-panel-bg') || '').trim();
      const border = String(cs.getPropertyValue('--border') || '').trim();
      if (!sidebar && !panelBg && !border) return null;
      return { sidebar, panelBg, border };
    }

    function detectActiveConversationId() {
      const m = String(win.location?.pathname || '').match(/\/c\/([^/?#]+)/);
      if (m && m[1]) {
        const decoded = safe(() => decodeURIComponent(m[1]), m[1]);
        if (VALID_CONV_RE.test(decoded)) return decoded;
      }
      const convView = doc.querySelector?.('[data-testid="conversation-view"]');
      const viewId = String(convView?.getAttribute?.('data-cascade-id') || '').trim();
      if (VALID_CONV_RE.test(viewId)) return viewId;

      const nativeRow = doc.querySelector?.('[data-testid="conversation-row-sidebar"][data-selected="true"]');
      const nativeId = String(nativeRow?.getAttribute?.('data-cascade-id') || '').trim();
      if (VALID_CONV_RE.test(nativeId)) return nativeId;

      const selectedRow = doc.querySelector?.('[data-selected="true"][data-cascade-id]');
      const selectedId = String(selectedRow?.getAttribute?.('data-cascade-id') || '').trim();
      return VALID_CONV_RE.test(selectedId) ? selectedId : '';
    }

    function findAuxSplitElements() {
      const auxSplit = doc.querySelector?.('[data-testid="aux-pane-split"]') || null;
      let auxLeft = null;
      if (auxSplit && auxSplit.children) {
        for (const ch of auxSplit.children) {
          if (ch?.getAttribute?.('data-split-fill-edge') === 'right') {
            auxLeft = ch;
            break;
          }
        }
      }
      return { auxSplit, auxLeft };
    }

    function getLayoutBounds() {
      const sidebarSplit = doc.querySelector?.('[data-testid="sidebar-split"]') || null;
      const sidebarEl =
        sidebarSplit?.firstElementChild ||
        doc.querySelector?.('div[role="navigation"][aria-label="Sidebar"]') ||
        null;
      const sbCollapsed = doc.documentElement.getAttribute('data-ag-cs-sidebar-collapsed') === '1';
      const sbRect = sidebarEl?.getBoundingClientRect ? sidebarEl.getBoundingClientRect() : null;
      const { auxSplit, auxLeft } = findAuxSplitElements();
      const auxLeftRect = auxLeft?.getBoundingClientRect ? auxLeft.getBoundingClientRect() : null;
      const auxSplitRect = auxSplit?.getBoundingClientRect ? auxSplit.getBoundingClientRect() : null;

      let left = 0;
      if (auxLeftRect && Number.isFinite(auxLeftRect.left) && auxLeftRect.width > 0) {
        left = Math.max(0, Math.round(auxLeftRect.left));
      } else if (sbRect && sbRect.width > 4 && sbRect.right > 4) {
        if (!(sbCollapsed && !sidebarSplit)) left = Math.round(sbRect.right);
      }

      let top = 0;
      for (const r of [
        auxLeftRect,
        auxSplitRect,
        sidebarSplit?.getBoundingClientRect ? sidebarSplit.getBoundingClientRect() : null,
        sbRect
      ]) {
        if (r && Number.isFinite(r.top) && r.top >= 0 && r.top < 200) {
          top = Math.round(r.top);
          break;
        }
      }

      let tabTop = top + 52;
      const mainHeader = doc.querySelector?.('[data-main-content-header="true"]');
      const mhRect = mainHeader?.getBoundingClientRect ? mainHeader.getBoundingClientRect() : null;
      if (mhRect && Number.isFinite(mhRect.bottom) && mhRect.bottom > top && mhRect.bottom < 160) {
        tabTop = Math.round(mhRect.bottom + 6);
      }

      const vw = Number(win.innerWidth) || 1280;
      const vh = Number(win.innerHeight) || 800;
      const col3OuterWidth =
        auxLeftRect && Number.isFinite(auxLeftRect.width) && auxLeftRect.width > 0
          ? auxLeftRect.width
          : Math.max(0, vw - left);
      const desiredDrawerW = clamp(state.dockedWidth, MIN_DOCKED_W, MAX_DOCKED_W, DEFAULT_DOCKED_W);
      const chatAvailWidth = col3OuterWidth - desiredDrawerW;
      const tooNarrow = chatAvailWidth < MIN_CHAT_AVAIL_W;
      const tabTooNarrow = col3OuterWidth < 260;

      return {
        sidebarSplit,
        sidebarEl,
        auxSplit,
        auxLeft,
        left,
        top,
        tabTop,
        vw,
        vh,
        col3OuterWidth,
        chatAvailWidth,
        tooNarrow,
        tabTooNarrow,
        renderWidth: desiredDrawerW
      };
    }

    function setRootCssVar(name, value) {
      const style = doc.documentElement.style;
      if (style.getPropertyValue(name) !== value) {
        style.setProperty(name, value);
      }
    }

    function ensureStyleSheet() {
      let styleEl = doc.getElementById(STYLE_ID);
      if (!styleEl) {
        styleEl = doc.createElement('style');
        styleEl.id = STYLE_ID;
        styleEl.setAttribute(OWNED_ATTR, '1');
        styleEl.textContent = CSS_TEXT;
        doc.head.appendChild(styleEl);
      }
    }

    function buildIframeSrc() {
      if (!config.serverOrigin) return 'about:blank';
      const u = new URL('/', config.serverOrigin);
      u.searchParams.set('drawer', '1');
      if (config.bootToken) u.searchParams.set('bt', config.bootToken);
      const cid = detectActiveConversationId();
      if (cid) u.searchParams.set('conversationId', cid);
      return u.toString();
    }

    function postHostSync(force = false) {
      if (destroyed || !iframeEl || !iframeEl.contentWindow || !config.serverOrigin) return;
      const bounds = getLayoutBounds();
      const visible = !state.collapsed && !(state.mode === 'docked' && bounds.tooNarrow);
      const theme = detectHostTheme();
      const conversationId = detectActiveConversationId();
      const hostCssVars = detectHostCssVars();
      const cssSig = hostCssVars ? `${hostCssVars.sidebar}|${hostCssVars.panelBg}|${hostCssVars.border}` : '';
      if (
        !force &&
        visible === lastSyncedVisible &&
        theme === lastSyncedTheme &&
        conversationId === lastSyncedConvId &&
        cssSig === lastSyncedCssSig
      ) {
        return;
      }
      lastSyncedVisible = visible;
      lastSyncedTheme = theme;
      lastSyncedConvId = conversationId;
      lastSyncedCssSig = cssSig;
      safe(() => {
        iframeEl.contentWindow.postMessage(
          {
            type: 'agy-timeline:host-sync',
            payload: {
              visible,
              theme,
              conversationId,
              ...(hostCssVars ? { hostCssVars } : {})
            }
          },
          config.serverOrigin
        );
      });
    }

    function scheduleClickSyncChecks() {
      if (destroyed || !iframeReady) return;
      for (const delay of [60, 280]) {
        const tid = (win.setTimeout || setTimeout)(() => {
          clickSyncTimers.delete(tid);
          if (!destroyed && iframeReady) postHostSync();
        }, delay);
        if (tid && typeof tid.unref === 'function') tid.unref();
        clickSyncTimers.add(tid);
      }
    }

    function cssEsc(s) {
      const str = String(s ?? '');
      const cssApi = win.CSS || G.CSS;
      if (cssApi && typeof cssApi.escape === 'function') {
        return cssApi.escape(str);
      }
      return str.replace(/["\\]/g, '\\$&');
    }

    function extractConvIdFromPath(pathname) {
      const m = String(pathname || '').match(/\/c\/([^/?#]+)/);
      if (!m || !m[1]) return '';
      const decoded = safe(() => decodeURIComponent(m[1]), m[1]);
      return VALID_CONV_RE.test(decoded) ? decoded : '';
    }

    function isAtConversation(cascadeId, router = null) {
      if (detectActiveConversationId() === cascadeId) return true;
      const routerPathId = extractConvIdFromPath(router?.state?.location?.pathname);
      return routerPathId === cascadeId;
    }

    function findHostRouter() {
      if (cachedHostRouter && typeof cachedHostRouter.navigate === 'function') {
        return cachedHostRouter;
      }
      cachedHostRouter = null;
      const rootNode = doc.getElementById?.('root') || doc.body?.firstElementChild || null;
      if (!rootNode) return null;
      let fk = null;
      const keys = safe(() => Object.keys(rootNode), null);
      if (Array.isArray(keys)) {
        fk = keys.find((k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$')) || null;
      }
      if (!fk) return null;
      const raw = rootNode[fk];
      const start = raw?.current || raw?.stateNode?.current || raw;
      if (!start || typeof start !== 'object') return null;

      const seen = new Set();
      const q = [start];
      for (let i = 0; i < q.length && i < 9000; i++) {
        const f = q[i];
        if (!f || typeof f !== 'object' || seen.has(f)) continue;
        seen.add(f);
        const mp = f.memoizedProps;
        const v = mp?.value;
        if (v && typeof v.navigate === 'function' && v.state?.location) {
          cachedHostRouter = v;
          return v;
        }
        if (mp?.router && typeof mp.router.navigate === 'function') {
          cachedHostRouter = mp.router;
          return mp.router;
        }
        if (f.child) q.push(f.child);
        if (f.sibling) q.push(f.sibling);
      }
      return null;
    }

    function tryDomClickConversation(cascadeId, href) {
      const escapedId = cssEsc(cascadeId);
      const isClickable = (el) =>
        Boolean(el && typeof el.click === 'function' && !el.disabled && el.getAttribute?.('aria-disabled') !== 'true');
      const sidebarRow = doc.querySelector?.(
        `[data-testid="conversation-row-sidebar"][data-cascade-id="${escapedId}"]`
      );
      if (isClickable(sidebarRow)) {
        sidebarRow.click();
        return { clicked: true };
      }
      const anyRowBtn = doc.querySelector?.(`button[data-cascade-id="${escapedId}"]`);
      if (isClickable(anyRowBtn)) {
        anyRowBtn.click();
        return { clicked: true };
      }
      const existingLink = doc.querySelector?.(`a[href="${cssEsc(href)}"]`);
      if (isClickable(existingLink)) {
        existingLink.click();
        return { clicked: true };
      }
      return null;
    }

    function waitNavMs(ms) {
      return new Promise((resolve) => {
        const tid = (win.setTimeout || setTimeout)(() => {
          navTimers.delete(tid);
          resolve();
        }, ms);
        if (tid && typeof tid.unref === 'function') tid.unref();
        navTimers.add(tid);
      });
    }

    async function verifyDomClickNavigation(cascadeId, maxWaitMs = 60, isStale = () => destroyed) {
      if (isStale()) return { ok: false, method: 'none', reason: destroyed ? 'destroyed' : 'superseded' };
      if (isAtConversation(cascadeId)) {
        return { ok: true, method: 'dom' };
      }
      if (maxWaitMs > 0) {
        await waitNavMs(maxWaitMs);
      }
      if (isStale()) return { ok: false, method: 'none', reason: destroyed ? 'destroyed' : 'superseded' };
      if (isAtConversation(cascadeId)) {
        return { ok: true, method: 'dom' };
      }
      return { ok: false, method: 'none', reason: 'dom-click-unverified' };
    }

    async function navigateViaRouter(cascadeId, href, initialRouter, expectedNavSeq = navSeq) {
      const deadlineMs = Date.now() + 1600;
      const routerCutoffMs = deadlineMs - 120;
      const remainingMs = () => Math.max(0, deadlineMs - Date.now());
      const routerRemainingMs = () => Math.max(0, routerCutoffMs - Date.now());
      const isStale = () => destroyed || expectedNavSeq !== navSeq;

      const attemptNavigate = async (r, arg) => {
        const left = routerRemainingMs();
        if (isStale() || left <= 0) {
          return { threw: false, matched: false };
        }
        let navResult;
        try {
          navResult = r.navigate(arg);
        } catch {
          return { threw: true, matched: false };
        }
        if (navResult && typeof navResult.then === 'function') {
          let tid = 0;
          try {
            const raceWait = Math.min(550, routerRemainingMs());
            if (raceWait > 0) {
              await Promise.race([
                navResult,
                new Promise((resolve) => {
                  tid = (win.setTimeout || setTimeout)(() => {
                    navTimers.delete(tid);
                    resolve();
                  }, raceWait);
                  if (tid && typeof tid.unref === 'function') tid.unref();
                  navTimers.add(tid);
                })
              ]);
            }
          } catch {
            return { threw: true, matched: false };
          } finally {
            if (tid) {
              navTimers.delete(tid);
              (win.clearTimeout || clearTimeout)(tid);
            }
          }
        }
        if (isStale()) return { threw: false, matched: false };
        if (isAtConversation(cascadeId, r)) {
          return { threw: false, matched: true };
        }
        const settleMs = Math.min(50, routerRemainingMs());
        if (settleMs > 0) {
          await waitNavMs(settleMs);
        }
        if (isStale()) return { threw: false, matched: false };
        return { threw: false, matched: isAtConversation(cascadeId, r) };
      };

      const tryArgs = async (r) => {
        const argsList = [
          { to: '/c/$cascadeId', params: { cascadeId } },
          { to: href }
        ];
        let anyThrew = false;
        for (const arg of argsList) {
          if (isStale() || routerRemainingMs() <= 0) break;
          const step = await attemptNavigate(r, arg);
          if (step.matched) return { ok: true, threw: false };
          if (step.threw) anyThrew = true;
        }
        return { ok: false, threw: anyThrew };
      };

      let outcome = await tryArgs(initialRouter);
      if (outcome.ok) {
        return { ok: true, method: 'router' };
      }
      if (outcome.threw && !isStale() && routerRemainingMs() > 80) {
        cachedHostRouter = null;
        const freshRouter = findHostRouter();
        if (freshRouter && freshRouter !== initialRouter) {
          outcome = await tryArgs(freshRouter);
          if (outcome.ok) {
            return { ok: true, method: 'router' };
          }
        }
      }
      if (!isStale() && remainingMs() >= 80) {
        const domClicked = tryDomClickConversation(cascadeId, href);
        if (domClicked) {
          return verifyDomClickNavigation(cascadeId, Math.min(60, remainingMs()), isStale);
        }
      }
      return {
        ok: false,
        method: 'none',
        reason: destroyed ? 'destroyed' : (expectedNavSeq !== navSeq ? 'superseded' : (remainingMs() < 80 ? 'navigation-timeout' : 'navigation-unverified'))
      };
    }

    function navigateHostConversation(cascadeId) {
      const myNavSeq = ++navSeq;
      if (!VALID_CONV_RE.test(cascadeId)) {
        return { ok: false, method: 'none', reason: 'invalid-id' };
      }
      if (detectActiveConversationId() === cascadeId) {
        return { ok: true, method: 'already-active' };
      }
      const href = `/c/${encodeURIComponent(cascadeId)}`;
      const router = findHostRouter();
      if (!router) {
        const domClicked = tryDomClickConversation(cascadeId, href);
        if (!domClicked) {
          return { ok: false, method: 'none', reason: 'host-router-unavailable' };
        }
        if (isAtConversation(cascadeId)) {
          return { ok: true, method: 'dom' };
        }
        return verifyDomClickNavigation(cascadeId, 60, () => destroyed || myNavSeq !== navSeq);
      }
      return navigateViaRouter(cascadeId, href, router, myNavSeq);
    }

    function clampFloatingRect(bounds) {
      const vw = bounds.vw;
      const vh = bounds.vh;
      const minTop = Math.max(4, bounds.top + 4);
      const maxW = Math.max(MIN_FLOAT_W, Math.min(MAX_FLOAT_W, vw - 16));
      const maxH = Math.max(MIN_FLOAT_H, vh - minTop - 8);
      state.floatWidth = clamp(state.floatWidth, MIN_FLOAT_W, maxW, DEFAULT_FLOAT_W);
      state.floatHeight = clamp(state.floatHeight, MIN_FLOAT_H, maxH, Math.min(DEFAULT_FLOAT_H, maxH));
      const maxLeft = Math.max(8, vw - state.floatWidth - 8);
      const maxTop = Math.max(minTop, vh - state.floatHeight - 8);
      state.floatLeft = clamp(state.floatLeft, 8, maxLeft, Math.min(Math.max(12, bounds.left + 12), maxLeft));
      state.floatTop = clamp(state.floatTop, minTop, maxTop, Math.min(minTop + 8, maxTop));
    }

    function ensureTab() {
      if (tabEl && tabEl.isConnected) return tabEl;
      doc.querySelectorAll?.(`.ag-tl-drawer-tab[${OWNED_ATTR}="1"]`)?.forEach?.((n) => safe(() => n.remove()));
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-tl-drawer-tab';
      btn.setAttribute(OWNED_ATTR, '1');
      btn.setAttribute('data-ag-tl-drawer-tab', '1');
      btn.title = '展开协作时间线';
      btn.setAttribute('aria-label', '展开协作时间线');
      btn.appendChild(createSvgIcon(doc, 'branch', 13));
      const lbl = doc.createElement('span');
      lbl.textContent = '时间线';
      btn.appendChild(lbl);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const bounds = getLayoutBounds();
        if (state.mode === 'docked' && bounds.tooNarrow && bounds.vw >= MIN_FLOAT_W + 32) {
          state.mode = 'floating';
          state.collapsed = false;
          clampFloatingRect(bounds);
          saveState({ immediate: true });
          syncGeometry();
          if (iframeReady) postHostSync(true);
          return;
        }
        setCollapsed(false);
      });
      doc.body.appendChild(btn);
      tabEl = btn;
      return btn;
    }

    function ensureRoot() {
      if (rootEl && rootEl.isConnected && iframeEl && iframeEl.isConnected) return rootEl;
      doc.querySelectorAll?.(`.ag-tl-drawer-root[${OWNED_ATTR}="1"]`)?.forEach?.((n) => safe(() => n.remove()));

      const root = doc.createElement('aside');
      root.className = 'ag-tl-drawer-root';
      root.setAttribute(OWNED_ATTR, '1');
      root.setAttribute('data-ag-tl-drawer', '1');
      root.setAttribute('aria-label', 'AGY Timeline 协作时间线');

      const head = doc.createElement('div');
      head.className = 'ag-tl-drawer-head';
      head.setAttribute('data-ag-tl-head', '1');

      const titleWrap = doc.createElement('div');
      titleWrap.className = 'ag-tl-drawer-title-wrap';
      const iconWrap = doc.createElement('span');
      iconWrap.className = 'ag-tl-drawer-icon';
      iconWrap.appendChild(createSvgIcon(doc, 'branch', 14));
      titleWrap.appendChild(iconWrap);
      const titleSpan = doc.createElement('span');
      titleSpan.className = 'ag-tl-drawer-title';
      titleSpan.textContent = '协作时间线';
      titleWrap.appendChild(titleSpan);
      head.appendChild(titleWrap);

      const acts = doc.createElement('div');
      acts.className = 'ag-tl-drawer-acts';

      const settingsBtn = doc.createElement('button');
      settingsBtn.type = 'button';
      settingsBtn.className = 'ag-tl-act-btn';
      settingsBtn.setAttribute('data-ag-tl-settings', '1');
      settingsBtn.title = '视图设置与筛选';
      settingsBtn.setAttribute('aria-label', '视图设置与筛选');
      settingsBtn.setAttribute('aria-haspopup', 'true');
      settingsBtn.setAttribute('aria-expanded', String(settingsOpen));
      settingsBtn.setAttribute('data-active', settingsOpen ? '1' : '0');
      settingsBtn.appendChild(createSvgIcon(doc, 'settings', 13));
      const settingsDot = doc.createElement('span');
      settingsDot.className = 'ag-tl-settings-dot';
      settingsDot.setAttribute('data-ag-tl-settings-dot', '1');
      settingsDot.hidden = !filterActive;
      settingsBtn.appendChild(settingsDot);
      settingsBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        postToggleSettings();
      });
      acts.appendChild(settingsBtn);
      settingsBtnEl = settingsBtn;
      settingsDotEl = settingsDot;

      const modeBtn = doc.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'ag-tl-act-btn';
      modeBtn.setAttribute('data-ag-tl-mode-toggle', '1');
      modeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleMode();
      });
      acts.appendChild(modeBtn);
      dockToggleBtn = modeBtn;

      const collapseBtn = doc.createElement('button');
      collapseBtn.type = 'button';
      collapseBtn.className = 'ag-tl-act-btn';
      collapseBtn.setAttribute('data-ag-tl-collapse', '1');
      collapseBtn.title = '收起时间线';
      collapseBtn.setAttribute('aria-label', '收起时间线');
      collapseBtn.appendChild(createSvgIcon(doc, 'collapse', 14));
      collapseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setCollapsed(true);
      });
      acts.appendChild(collapseBtn);
      head.appendChild(acts);
      head.addEventListener('click', (e) => {
        if (!settingsOpen && !lineageOpen) return;
        if (e.target?.closest?.('button') || isDescendantOrSelf(e.target, settingsBtnEl)) return;
        if (lineageOpen) {
          lineageOpen = false;
          postClosePopovers();
        }
        if (settingsOpen) {
          postToggleSettings(false);
        }
      });
      root.appendChild(head);

      const body = doc.createElement('div');
      body.className = 'ag-tl-drawer-body';
      const ifr = doc.createElement('iframe');
      ifr.className = 'ag-tl-drawer-iframe';
      ifr.setAttribute('data-ag-tl-iframe', '1');
      ifr.setAttribute('referrerpolicy', 'no-referrer');
      ifr.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
      ifr.src = buildIframeSrc();
      ifr.addEventListener('load', () => {
        postHostSync(true);
      });
      body.appendChild(ifr);
      root.appendChild(body);
      iframeEl = ifr;

      const rightResizer = doc.createElement('div');
      rightResizer.className = 'ag-tl-drawer-resizer';
      rightResizer.setAttribute('data-ag-tl-resizer', 'right');
      rightResizer.title = '拖拽调整宽度（双击复位）';
      root.appendChild(rightResizer);

      const seResizer = doc.createElement('div');
      seResizer.className = 'ag-tl-float-se-resizer';
      seResizer.setAttribute('data-ag-tl-resizer', 'se');
      seResizer.title = '拖拽调整浮窗大小';
      root.appendChild(seResizer);

      bindDragHandlers(head, rightResizer, seResizer);

      doc.body.appendChild(root);
      rootEl = root;
      return root;
    }

    function beginDragSession(startEv, onMoveFn, onEndFn) {
      if (destroyed || startEv.button !== 0) return;
      startEv.preventDefault();
      startEv.stopPropagation();
      if (activeDragCleanup) {
        safe(activeDragCleanup);
        activeDragCleanup = null;
      }
      rootEl?.setAttribute?.('data-dragging', '1');
      doc.documentElement.setAttribute('data-ag-tl-drawer-dragging', '1');

      const cleanup = () => {
        rootEl?.removeAttribute?.('data-dragging');
        doc.documentElement.removeAttribute('data-ag-tl-drawer-dragging');
        win.removeEventListener?.('pointermove', handleMove, true);
        win.removeEventListener?.('pointerup', finish, true);
        win.removeEventListener?.('pointercancel', finish, true);
        win.removeEventListener?.('blur', finish, true);
      };
      const handleMove = (ev) => {
        if (destroyed) {
          finish();
          return;
        }
        onMoveFn(ev);
      };
      const finish = () => {
        if (activeDragCleanup) {
          const fn = activeDragCleanup;
          activeDragCleanup = null;
          fn();
        }
        if (typeof onEndFn === 'function') onEndFn();
        saveState({ immediate: true });
        syncGeometry();
      };
      activeDragCleanup = cleanup;
      win.addEventListener?.('pointermove', handleMove, true);
      win.addEventListener?.('pointerup', finish, true);
      win.addEventListener?.('pointercancel', finish, true);
      win.addEventListener?.('blur', finish, true);
    }

    function bindDragHandlers(head, rightResizer, seResizer) {
      rightResizer.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (state.mode === 'docked') {
          state.dockedWidth = DEFAULT_DOCKED_W;
        } else {
          state.floatWidth = DEFAULT_FLOAT_W;
        }
        saveState({ immediate: true });
        syncGeometry();
      });

      rightResizer.addEventListener('pointerdown', (e) => {
        const startX = e.clientX;
        const startW = state.mode === 'docked' ? state.dockedWidth : state.floatWidth;
        rightResizer.setAttribute('data-dragging', '1');
        beginDragSession(
          e,
          (ev) => {
            const dx = ev.clientX - startX;
            if (state.mode === 'docked') {
              const bounds = getLayoutBounds();
              const safeMaxW = Math.min(
                MAX_DOCKED_W,
                Math.max(MIN_DOCKED_W, Math.floor(bounds.col3OuterWidth - MIN_CHAT_AVAIL_W))
              );
              state.dockedWidth = clamp(startW + dx, MIN_DOCKED_W, safeMaxW, DEFAULT_DOCKED_W);
            } else {
              state.floatWidth = clamp(startW + dx, MIN_FLOAT_W, MAX_FLOAT_W, DEFAULT_FLOAT_W);
            }
            syncGeometry();
          },
          () => {
            rightResizer.removeAttribute('data-dragging');
          }
        );
      });

      seResizer.addEventListener('pointerdown', (e) => {
        if (state.mode !== 'floating') return;
        const startX = e.clientX;
        const startY = e.clientY;
        const startW = state.floatWidth;
        const startH = state.floatHeight;
        beginDragSession(e, (ev) => {
          const bounds = getLayoutBounds();
          const minTop = Math.max(4, bounds.top + 4);
          const maxW = Math.max(MIN_FLOAT_W, Math.min(MAX_FLOAT_W, bounds.vw - 16));
          const maxH = Math.max(MIN_FLOAT_H, bounds.vh - minTop - 8);
          state.floatWidth = clamp(startW + (ev.clientX - startX), MIN_FLOAT_W, maxW, DEFAULT_FLOAT_W);
          state.floatHeight = clamp(startH + (ev.clientY - startY), MIN_FLOAT_H, maxH, DEFAULT_FLOAT_H);
          syncGeometry();
        });
      });

      head.addEventListener('pointerdown', (e) => {
        if (state.mode !== 'floating') return;
        if (e.target?.closest?.('button')) return;
        const startX = e.clientX;
        const startY = e.clientY;
        const startLeft = state.floatLeft;
        const startTop = state.floatTop;
        beginDragSession(e, (ev) => {
          const bounds = getLayoutBounds();
          const minTop = Math.max(4, bounds.top + 4);
          const maxLeft = Math.max(8, bounds.vw - state.floatWidth - 8);
          const maxTop = Math.max(minTop, bounds.vh - state.floatHeight - 8);
          state.floatLeft = clamp(startLeft + (ev.clientX - startX), 8, maxLeft, state.floatLeft);
          state.floatTop = clamp(startTop + (ev.clientY - startY), minTop, maxTop, state.floatTop);
          syncGeometry();
        });
      });
    }

    function updateModeToggleButton() {
      if (!dockToggleBtn) return;
      while (dockToggleBtn.firstChild) dockToggleBtn.removeChild(dockToggleBtn.firstChild);
      if (state.mode === 'docked') {
        dockToggleBtn.title = '切为窗内自由浮窗';
        dockToggleBtn.setAttribute('aria-label', '切为窗内自由浮窗');
        dockToggleBtn.setAttribute('data-active', '0');
        dockToggleBtn.appendChild(createSvgIcon(doc, 'float', 13));
      } else {
        dockToggleBtn.title = '停靠回左边栏旁';
        dockToggleBtn.setAttribute('aria-label', '停靠回左边栏旁');
        dockToggleBtn.setAttribute('data-active', '1');
        dockToggleBtn.appendChild(createSvgIcon(doc, 'dock', 13));
      }
    }

    function refreshConvObserver() {
      const MO = win.MutationObserver;
      if (typeof MO !== 'function') return;
      const { auxLeft } = findAuxSplitElements();
      const mainBody = doc.querySelector?.('[data-main-content-body="true"]') || null;
      const convView = doc.querySelector?.('[data-testid="conversation-view"]') || null;
      if (
        convMo &&
        convView === observedConvView &&
        auxLeft === observedConvAuxLeft &&
        mainBody === observedMainBody
      ) {
        return;
      }
      if (!convMo) {
        convMo = new MO((mutations) => {
          if (destroyed) return;
          let shouldSyncConv = false;
          let shouldRebind = false;
          for (const m of mutations) {
            if (m.type === 'attributes') {
              shouldSyncConv = true;
            } else if (m.type === 'childList') {
              shouldRebind = true;
              shouldSyncConv = true;
            }
          }
          if (shouldRebind) refreshConvObserver();
          if (shouldSyncConv && iframeReady) postHostSync();
        });
      } else {
        safe(() => convMo.disconnect());
      }
      if (convView) {
        safe(() => convMo.observe(convView, { attributes: true, attributeFilter: ['data-cascade-id'] }));
      }
      if (auxLeft) {
        safe(() => convMo.observe(auxLeft, { childList: true }));
      }
      if (mainBody && mainBody !== auxLeft) {
        safe(() => convMo.observe(mainBody, { childList: true }));
      }
      observedConvView = convView;
      observedConvAuxLeft = auxLeft;
      observedMainBody = mainBody;
    }

    function ensureObservers(bounds) {
      const RO = win.ResizeObserver;
      if (typeof RO === 'function') {
        if (!ro) {
          ro = new RO(() => {
            if (!destroyed) syncGeometry();
          });
        }
        if (
          bounds.sidebarEl !== observedSidebarEl ||
          bounds.sidebarSplit !== observedSidebarSplit ||
          bounds.auxSplit !== observedAuxSplit ||
          bounds.auxLeft !== observedAuxLeft
        ) {
          safe(() => ro.disconnect());
          const targets = new Set(
            [bounds.sidebarEl, bounds.sidebarSplit, bounds.auxSplit, bounds.auxLeft].filter(Boolean)
          );
          for (const el of targets) {
            const observed = safe(() => {
              ro.observe(el, { box: 'border-box' });
              return true;
            }, false);
            if (!observed) safe(() => ro.observe(el));
          }
          observedSidebarEl = bounds.sidebarEl;
          observedSidebarSplit = bounds.sidebarSplit;
          observedAuxSplit = bounds.auxSplit;
          observedAuxLeft = bounds.auxLeft;
        }
      }

      const MO = win.MutationObserver;
      if (typeof MO === 'function' && !mo) {
        mo = new MO((mutations) => {
          if (destroyed) return;
          let hostStateChanged = false;
          for (const m of mutations) {
            const attr = m.attributeName;
            if (
              attr === 'data-ag-cs-sidebar-collapsed' ||
              attr === 'data-ag-cs-sidebar' ||
              attr === 'data-ag-cs-theme' ||
              attr === 'class'
            ) {
              hostStateChanged = true;
            }
          }
          if (hostStateChanged) {
            syncGeometry();
            if (iframeReady) postHostSync();
          }
        });
        safe(() =>
          mo.observe(doc.documentElement, {
            attributes: true,
            attributeFilter: [
              'data-ag-cs-sidebar-collapsed',
              'data-ag-cs-sidebar',
              'data-ag-cs-theme',
              'class'
            ]
          })
        );
      }

      refreshConvObserver();
    }

    function syncGeometry() {
      if (destroyed) return;
      ensureStyleSheet();
      const bounds = getLayoutBounds();
      ensureObservers(bounds);

      const effectiveCollapsed = Boolean(state.collapsed || (state.mode === 'docked' && bounds.tooNarrow));
      const htmlEl = doc.documentElement;
      const nextStateAttr = effectiveCollapsed ? 'collapsed' : 'open';
      if (htmlEl.getAttribute(STATE_ATTR) !== nextStateAttr) {
        htmlEl.setAttribute(STATE_ATTR, nextStateAttr);
      }
      if (htmlEl.getAttribute(MODE_ATTR) !== state.mode) {
        htmlEl.setAttribute(MODE_ATTR, state.mode);
      }
      setRootCssVar('--ag-tl-top', `${bounds.top}px`);
      setRootCssVar('--ag-tl-left', `${bounds.left}px`);
      setRootCssVar('--ag-tl-w', `${bounds.renderWidth}px`);
      setRootCssVar(
        '--ag-tl-drawer-shift',
        !effectiveCollapsed && state.mode === 'docked' ? `${bounds.renderWidth}px` : '0px'
      );

      if (effectiveCollapsed) {
        if (rootEl) rootEl.hidden = true;
        const tab = ensureTab();
        tab.hidden = bounds.tabTooNarrow;
        setRootCssVar('--ag-tl-tab-left', `${bounds.left}px`);
        setRootCssVar('--ag-tl-tab-top', `${bounds.tabTop}px`);
      } else {
        if (tabEl) tabEl.hidden = true;
        const root = ensureRoot();
        root.hidden = false;
        root.setAttribute('data-mode', state.mode);
        updateModeToggleButton();

        if (state.mode === 'floating') {
          clampFloatingRect(bounds);
          root.style.left = `${state.floatLeft}px`;
          root.style.top = `${state.floatTop}px`;
          root.style.width = `${state.floatWidth}px`;
          root.style.height = `${state.floatHeight}px`;
          root.style.bottom = '';
        } else {
          root.style.left = '';
          root.style.top = '';
          root.style.width = '';
          root.style.height = '';
          root.style.bottom = '';
        }
      }

      if (iframeReady) postHostSync();
    }

    function setCollapsed(nextCollapsed) {
      const next = Boolean(nextCollapsed);
      if (next) {
        if (lineageOpen) {
          lineageOpen = false;
          postClosePopovers();
        }
        if (settingsOpen) {
          postToggleSettings(false);
          settingsOpen = false;
          updateSettingsButton();
        }
      }
      state.collapsed = next;
      saveState({ immediate: true });
      syncGeometry();
      if (iframeReady) postHostSync(true);
    }

    function toggleMode() {
      const bounds = getLayoutBounds();
      if (state.mode === 'docked') {
        state.mode = 'floating';
        state.floatLeft = Math.max(12, bounds.left + 12);
        state.floatTop = bounds.top + 12;
        state.floatWidth = clamp(state.dockedWidth, MIN_FLOAT_W, MAX_FLOAT_W, DEFAULT_FLOAT_W);
        clampFloatingRect(bounds);
      } else {
        state.mode = 'docked';
      }
      saveState({ immediate: true });
      syncGeometry();
      if (iframeReady) postHostSync(true);
    }

    function onWindowMessage(event) {
      if (destroyed || !iframeEl || event.source !== iframeEl.contentWindow) return;
      if (config.serverOrigin && event.origin !== config.serverOrigin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'agy-timeline:drawer-ready') {
        iframeReady = true;
        postHostSync(true);
        return;
      }
      if (data.type === 'agy-timeline:settings-state') {
        settingsOpen = Boolean(data.open);
        filterActive = Boolean(data.filterActive);
        updateSettingsButton();
        return;
      }
      if (data.type === 'agy-timeline:lineage-state') {
        lineageOpen = Boolean(data.open);
        return;
      }
      if (data.type === 'agy-timeline:open-conv') {
        const cid = String(data.conversationId || '').trim();
        const reqId = typeof data.requestId === 'string' ? data.requestId.slice(0, 64) : '';
        if (!VALID_CONV_RE.test(cid)) {
          postOpenConvResult(reqId, cid, { ok: false, method: 'none', reason: 'invalid-id' });
          return;
        }
        const reqNavSeq = navSeq + 1;
        const finalize = (res) => {
          if (destroyed) return;
          postOpenConvResult(reqId, cid, res);
          if (res?.ok && reqNavSeq === navSeq) {
            postHostSync(true);
            scheduleClickSyncChecks();
          }
        };
        const resOrPromise = navigateHostConversation(cid);
        if (resOrPromise && typeof resOrPromise.then === 'function') {
          resOrPromise.then(finalize, () => finalize({ ok: false, method: 'none', reason: 'router-error' }));
        } else {
          finalize(resOrPromise);
        }
      }
    }

    function onWindowResize() {
      if (!destroyed) syncGeometry();
    }

    function onPopState() {
      if (!destroyed && iframeReady) postHostSync();
    }

    function onDocClick(e) {
      if ((settingsOpen || lineageOpen) && !isDescendantOrSelf(e?.target, rootEl)) {
        if (lineageOpen) {
          lineageOpen = false;
          postClosePopovers();
        }
        if (settingsOpen) {
          postToggleSettings(false);
        }
      }
      scheduleClickSyncChecks();
    }

    win.addEventListener('message', onWindowMessage);
    win.addEventListener('resize', onWindowResize);
    win.addEventListener('popstate', onPopState);
    win.addEventListener('hashchange', onPopState);
    doc.addEventListener?.('click', onDocClick, true);

    syncTimer = win.setInterval(() => {
      if (destroyed) return;
      syncGeometry();
      if (iframeReady && !state.collapsed) {
        postHostSync();
      }
    }, 900);
    if (syncTimer && typeof syncTimer.unref === 'function') {
      syncTimer.unref();
    }

    ensureStyleSheet();
    syncGeometry();
    if (!rawConfig.initialPrefs && config.serverOrigin && config.prefsToken) {
      prefsHydratedOnce = true;
      hydratePrefsFromDisk();
    }
    const mountedAfterInstall = isDrawerDomMounted(doc);
    setInstallStatus(
      mountedAfterInstall
        ? { ok: true, state: 'mounted', mounted: true, reason: 'installed' }
        : { ok: false, state: 'failed', mounted: false, reason: 'dom-mount-verification-failed' }
    );

    function updateConfig(nextConfig = {}) {
      if (destroyed) return;
      const nextOrigin = String(nextConfig.serverOrigin || '').trim();
      const nextBoot = String(nextConfig.bootToken || '').trim();
      const nextPrefsToken = String(nextConfig.prefsToken || '').trim();
      const changed =
        nextOrigin !== config.serverOrigin ||
        nextBoot !== config.bootToken ||
        nextPrefsToken !== config.prefsToken;
      config = {
        serverOrigin: nextOrigin || config.serverOrigin,
        bootToken: nextBoot || config.bootToken,
        prefsToken: nextPrefsToken || config.prefsToken
      };
      if (nextConfig.initialPrefs && typeof nextConfig.initialPrefs === 'object') {
        const clean = sanitizeState(nextConfig.initialPrefs, state);
        Object.assign(state, clean);
        safe(() => win.localStorage?.setItem(STORAGE_KEY, JSON.stringify(getPrefsPayload())));
      } else if (!prefsHydratedOnce && config.serverOrigin && config.prefsToken) {
        prefsHydratedOnce = true;
        hydratePrefsFromDisk();
      }
      if (changed && iframeEl) {
        iframeReady = false;
        settingsOpen = false;
        lineageOpen = false;
        updateSettingsButton();
        iframeEl.src = buildIframeSrc();
      }
      syncGeometry();
      const mountedAfterUpdate = isDrawerDomMounted(doc);
      setInstallStatus(
        mountedAfterUpdate
          ? { ok: true, state: 'updated', mounted: true, reason: 'config-updated' }
          : { ok: false, state: 'failed', mounted: false, reason: 'dom-missing-after-update' }
      );
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelPendingMount();
      if (activeDragCleanup) {
        safe(activeDragCleanup);
        activeDragCleanup = null;
      }
      if (prefsSaveTimer) {
        (win.clearTimeout || clearTimeout)(prefsSaveTimer);
        prefsSaveTimer = 0;
      }
      pendingPrefsPayload = null;
      for (const tid of clickSyncTimers) {
        (win.clearTimeout || clearTimeout)(tid);
      }
      clickSyncTimers.clear();
      for (const tid of navTimers) {
        (win.clearTimeout || clearTimeout)(tid);
      }
      navTimers.clear();
      if (syncTimer) {
        (win.clearInterval || clearInterval)(syncTimer);
        syncTimer = 0;
      }
      if (ro) {
        safe(() => ro.disconnect());
        ro = null;
      }
      if (mo) {
        safe(() => mo.disconnect());
        mo = null;
      }
      if (convMo) {
        safe(() => convMo.disconnect());
        convMo = null;
      }
      win.removeEventListener('message', onWindowMessage);
      win.removeEventListener('resize', onWindowResize);
      win.removeEventListener('popstate', onPopState);
      win.removeEventListener('hashchange', onPopState);
      doc.removeEventListener?.('click', onDocClick, true);

      doc.querySelectorAll?.(`[${OWNED_ATTR}="1"]`)?.forEach?.((node) => safe(() => node.remove()));
      const htmlEl = doc.documentElement;
      htmlEl.removeAttribute(STATE_ATTR);
      htmlEl.removeAttribute(MODE_ATTR);
      htmlEl.removeAttribute('data-ag-tl-drawer-dragging');
      htmlEl.style.removeProperty('--ag-tl-top');
      htmlEl.style.removeProperty('--ag-tl-left');
      htmlEl.style.removeProperty('--ag-tl-w');
      htmlEl.style.removeProperty('--ag-tl-drawer-shift');
      htmlEl.style.removeProperty('--ag-tl-tab-left');
      htmlEl.style.removeProperty('--ag-tl-tab-top');
      settingsBtnEl = null;
      settingsDotEl = null;
      settingsOpen = false;
      lineageOpen = false;
      filterActive = false;
      cachedHostRouter = null;

      if (G.__AGY_TIMELINE_DRAWER__ === api) {
        delete G.__AGY_TIMELINE_DRAWER__;
        delete G.__AGY_TIMELINE_DRAWER_INSTALL__;
        delete G.__AGY_TIMELINE_DRAWER_CONFIG__;
        delete G.__AGY_TIMELINE_DRAWER_PENDING__;
        delete G.__AGY_TIMELINE_DRAWER_STATUS__;
      }
    }

    const api = {
      updateConfig,
      setCollapsed,
      toggleMode,
      destroy,
      getState: () => ({ ...state }),
      getStatus: () => (G.__AGY_TIMELINE_DRAWER_STATUS__ ? { ...G.__AGY_TIMELINE_DRAWER_STATUS__ } : null),
      getLayoutBounds: () => {
        const b = getLayoutBounds();
        return {
          left: b.left,
          top: b.top,
          tabTop: b.tabTop,
          col3OuterWidth: b.col3OuterWidth,
          chatAvailWidth: b.chatAvailWidth,
          tooNarrow: b.tooNarrow,
          renderWidth: b.renderWidth
        };
      }
    };
    G.__AGY_TIMELINE_DRAWER__ = api;
    return api;
  }

  if (!G.__AGY_TIMELINE_DRAWER__) {
    G.__AGY_TIMELINE_DRAWER_INSTALL__ = installDrawer;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = { installDrawer, sanitizeState };
  }
  if (G.__AGY_TIMELINE_DRAWER_CONFIG__) {
    if (G.__AGY_TIMELINE_DRAWER__ && typeof G.__AGY_TIMELINE_DRAWER__.updateConfig === 'function') {
      G.__AGY_TIMELINE_DRAWER__.updateConfig(G.__AGY_TIMELINE_DRAWER_CONFIG__);
    } else {
      installDrawer(G.__AGY_TIMELINE_DRAWER_CONFIG__);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
