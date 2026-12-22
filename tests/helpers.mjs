import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const HOST_DRAWER_PATH = path.join(ROOT_DIR, 'drawer', 'host-drawer.js');

export function createMockHostEnv() {
  const attributes = new Map();
  const styles = new Map();
  const classes = new Set(['dark']);

  class MockElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {
        setProperty: (k, v) => {
          this._styleProps.set(k, String(v));
        },
        removeProperty: (k) => {
          this._styleProps.delete(k);
        },
        getPropertyValue: (k) => this._styleProps.get(k) || ''
      };
      this._styleProps = new Map();
      this.hidden = false;
      this.textContent = '';
      this.className = '';
      this.id = '';
      this.src = '';
      this.contentWindow = { postMessage: () => {} };
      this._rect = { left: 0, top: 0, right: 363, bottom: 1392, width: 363, height: 1392 };
    }
    get firstElementChild() {
      return this.children[0] || null;
    }
    get isConnected() {
      return Boolean(this.parentElement);
    }
    appendChild(child) {
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatchEvent(evt) {
      const ev = {
        preventDefault: () => {},
        stopPropagation: () => {},
        button: 0,
        clientX: 100,
        clientY: 100,
        target: this,
        ...evt
      };
      for (const fn of this.listeners.get(ev.type) || []) fn(ev);
    }
    click() {
      this.dispatchEvent({ type: 'click' });
    }
    closest(selector) {
      if (selector === 'button' && this.tagName === 'BUTTON') return this;
      return null;
    }
    getBoundingClientRect() {
      return this._rect;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    querySelectorAll(selector) {
      const results = [];
      const parts = selector.split(',').map((s) => s.trim());
      const matchesOne = (node, sel) => {
        if (sel === '[data-testid="sidebar-split"]') return node.getAttribute('data-testid') === 'sidebar-split';
        if (sel === '[data-testid="aux-pane-split"]') return node.getAttribute('data-testid') === 'aux-pane-split';
        if (sel === '[data-main-content-header="true"]') return node.getAttribute('data-main-content-header') === 'true';
        if (sel === '[data-main-content-body="true"]') return node.getAttribute('data-main-content-body') === 'true';
        if (sel === '[data-testid="conversation-view"]') return node.getAttribute('data-testid') === 'conversation-view';
        if (sel === '[data-testid="conversation-row-sidebar"][data-selected="true"]') {
          return (
            node.getAttribute('data-testid') === 'conversation-row-sidebar' &&
            node.getAttribute('data-selected') === 'true'
          );
        }
        if (sel === '[data-selected="true"][data-cascade-id]') {
          return node.getAttribute('data-selected') === 'true' && node.hasAttribute('data-cascade-id');
        }
        if (sel === '[data-ag-tl-drawer-owned="1"]') return node.getAttribute('data-ag-tl-drawer-owned') === '1';
        if (sel === '.ag-tl-drawer-tab[data-ag-tl-drawer-owned="1"]') {
          return (
            node.className.split(/\s+/).includes('ag-tl-drawer-tab') &&
            node.getAttribute('data-ag-tl-drawer-owned') === '1'
          );
        }
        if (sel === '.ag-tl-drawer-root[data-ag-tl-drawer-owned="1"]') {
          return (
            node.className.split(/\s+/).includes('ag-tl-drawer-root') &&
            node.getAttribute('data-ag-tl-drawer-owned') === '1'
          );
        }
        const cascadeMatch = sel.match(/^\[data-testid="conversation-row-sidebar"\]\[data-cascade-id="([^"]+)"\]$/);
        if (cascadeMatch) {
          return (
            node.getAttribute('data-testid') === 'conversation-row-sidebar' &&
            node.getAttribute('data-cascade-id') === cascadeMatch[1]
          );
        }
        return false;
      };
      const walk = (node) => {
        for (const ch of node.children) {
          if (parts.some((p) => matchesOne(ch, p))) results.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return results;
    }
  }

  const head = new MockElement('head');
  const body = new MockElement('body');
  const htmlEl = {
    className: 'dark',
    children: [head, body],
    setAttribute(k, v) {
      const oldValue = attributes.has(k) ? attributes.get(k) : null;
      const val = String(v);
      attributes.set(k, val);
      for (const obs of mutationObservers) {
        if (!obs.filter || obs.filter.includes(k)) {
          obs.cb([{ type: 'attributes', attributeName: k, oldValue }]);
        }
      }
    },
    getAttribute(k) {
      return attributes.has(k) ? attributes.get(k) : null;
    },
    hasAttribute(k) {
      return attributes.has(k);
    },
    removeAttribute(k) {
      attributes.delete(k);
    },
    style: {
      setProperty: (k, v) => styles.set(k, String(v)),
      removeProperty: (k) => styles.delete(k),
      getPropertyValue: (k) => styles.get(k) || ''
    }
  };

  const mutationObservers = [];
  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.filter = null;
      mutationObservers.push(this);
    }
    observe(_target, opts = {}) {
      this.filter = Array.isArray(opts.attributeFilter) ? opts.attributeFilter : null;
    }
    disconnect() {
      const idx = mutationObservers.indexOf(this);
      if (idx !== -1) mutationObservers.splice(idx, 1);
    }
  }

  const resizeObservers = [];
  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      resizeObservers.push(this);
    }
    observe(el) {
      this.observed.add(el);
    }
    disconnect() {
      this.observed.clear();
    }
    trigger() {
      this.cb([]);
    }
  }

  const sidebarSplit = new MockElement('div');
  sidebarSplit.setAttribute('data-testid', 'sidebar-split');
  sidebarSplit._rect = { left: 0, top: 0, right: 3440, bottom: 1392, width: 3440, height: 1392 };
  const sidebarChild = new MockElement('div');
  sidebarChild._rect = { left: 0, top: 0, right: 363, bottom: 1392, width: 363, height: 1392 };
  sidebarSplit.appendChild(sidebarChild);
  body.appendChild(sidebarSplit);

  const auxSplit = new MockElement('div');
  auxSplit.setAttribute('data-testid', 'aux-pane-split');
  auxSplit._rect = { left: 364, top: 0, right: 3440, bottom: 1392, width: 3076, height: 1392 };

  const auxLeft = new MockElement('div');
  auxLeft.setAttribute('data-split-fill-edge', 'right');
  auxLeft._rect = { left: 364, top: 0, right: 2182, bottom: 1392, width: 1818, height: 1392 };
  auxSplit.appendChild(auxLeft);

  const mainHeader = new MockElement('div');
  mainHeader.setAttribute('data-main-content-header', 'true');
  mainHeader._rect = { left: 364, top: 0, right: 2182, bottom: 46, width: 1818, height: 46 };
  auxLeft.appendChild(mainHeader);

  const convView = new MockElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', 'conv_view_archived_01');
  auxLeft.appendChild(convView);

  const col4Pane = new MockElement('div');
  col4Pane._rect = { left: 2182, top: 0, right: 3440, bottom: 1392, width: 1258, height: 1392 };
  auxSplit.appendChild(col4Pane);
  body.appendChild(auxSplit);

  const convRow = new MockElement('div');
  convRow.setAttribute('data-testid', 'conversation-row-sidebar');
  convRow.setAttribute('data-cascade-id', 'conv_target_12345');
  let convRowClicks = 0;
  convRow.addEventListener('click', () => {
    convRowClicks++;
  });
  body.appendChild(convRow);

  const opRow = new MockElement('div');
  opRow.setAttribute('data-selected', 'true');
  opRow.setAttribute('data-cascade-id', 'conv_op_selected_02');
  body.appendChild(opRow);

  const winListeners = new Map();
  const storageMap = new Map();
  const fetchCalls = [];
  const win = {
    innerWidth: 3440,
    innerHeight: 1392,
    location: { pathname: '/c/conv_init_123456' },
    history: { pushState: () => {} },
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    getComputedStyle: () => ({
      getPropertyValue: (k) => {
        if (k === '--sidebar') return '#111114';
        if (k === '--ag-cs-panel-bg') return 'color-mix(in srgb,#131317 96%,#0000)';
        if (k === '--border') return 'rgb(255 255 255 / 0.06)';
        return '';
      }
    }),
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v))
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatchWindowMessage(evt) {
      for (const fn of winListeners.get('message') || []) fn(evt);
    },
    dispatchPointer(type, extra = {}) {
      for (const fn of winListeners.get(type) || []) fn({ preventDefault: () => {}, ...extra });
    },
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (id) => clearInterval(id),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    matchMedia: () => ({ matches: classes.has('dark') })
  };

  const doc = {
    documentElement: htmlEl,
    head,
    body,
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    getElementById: (id) => {
      for (const container of [head, body]) {
        const hit = container.children.find((c) => c.id === id);
        if (hit) return hit;
      }
      return null;
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => {
      const a = head.querySelectorAll(sel);
      const b = body.querySelectorAll(sel);
      return [...a, ...b];
    }
  };
  win.document = doc;

  const mockFetch = async (url, opts = {}) => {
    fetchCalls.push({ url, opts });
    return {
      ok: true,
      json: async () => ({ ok: true, source: 'default', prefs: { collapsed: true, mode: 'docked', dockedWidth: 320 } })
    };
  };

  return {
    win,
    doc,
    htmlEl,
    styles,
    attributes,
    auxSplit,
    auxLeft,
    convView,
    convRow,
    opRow,
    resizeObservers,
    fetchCalls,
    mockFetch,
    getCounts: () => ({ convRowClicks })
  };
}

export function createAppTestSandbox({ isDrawer = true, innerWidth = 320, initialTimelines = [], onSetTimeout = null } = {}) {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const ids = new Map();
  const makeNode = (id = '', initialClasses = []) => {
    const cls = new Set(initialClasses);
    const listeners = new Map();
    const styleProps = new Map();
    const attrs = new Map();
    let htmlVal = '';
    const node = {
      id,
      value: '',
      textContent: '',
      title: '',
      checked: false,
      dataset: {},
      children: [],
      parentNode: null,
      get innerHTML() { return htmlVal; },
      set innerHTML(v) {
        htmlVal = String(v || '');
        if (!htmlVal) node.children.length = 0;
      },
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
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      appendChild: (ch) => {
        if (ch) {
          ch.parentNode = node;
          ch.isConnected = true;
          node.children.push(ch);
        }
        return ch;
      },
      remove: () => {
        if (node.parentNode?.children) {
          const idx = node.parentNode.children.indexOf(node);
          if (idx >= 0) node.parentNode.children.splice(idx, 1);
        }
        node.isConnected = false;
      },
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      _listeners: listeners,
      querySelectorAll: () => [],
      querySelector: (sel) => {
        if (typeof sel === 'string' && sel.startsWith('#')) {
          const targetId = sel.slice(1);
          return node.children.find((ch) => ch?.id === targetId) || null;
        }
        return null;
      },
      contains: () => false,
      isConnected: true
    };
    return node;
  };
  for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const clsM = m[0].match(/\bclass="([^"]*)"/);
    const initCls = clsM ? clsM[1].split(/\s+/).filter(Boolean) : [];
    ids.set(m[1], makeNode(m[1], initCls));
  }

  const winListeners = new Map();
  const storageMap = new Map();
  const firstId = initialTimelines[0]?.id || 'conv_test_v52_0001';
  const search = isDrawer ? `?drawer=1&conversationId=${encodeURIComponent(firstId)}` : '';
  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeNode('body'),
    visibilityState: 'visible',
    activeElement: null,
    currentScript: null,
    baseURI: `file:///index.html${search}`,
    getElementById: (id) => ids.get(id) || makeNode(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  let nextTimerId = 1;
  const wrappedSetTimeout = (fn, ms, ...rest) => {
    const tid = nextTimerId++;
    if (onSetTimeout) {
      onSetTimeout({ tid, fn, ms, rest });
      return tid;
    }
    return setTimeout(fn, ms, ...rest);
  };
  const wrappedClearTimeout = (tid) => {
    if (onSetTimeout) {
      onSetTimeout({ cleared: tid });
      return;
    }
    clearTimeout(tid);
  };

  const mockWin = {
    innerWidth,
    location: { origin: 'null', protocol: 'file:', search, href: `file:///index.html${search}` },
    parent: isDrawer ? { postMessage: () => {} } : null,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v))
    },
    matchMedia: (q) => ({ matches: !/prefers-reduced-motion/i.test(String(q || '')), addEventListener: () => {} }),
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    requestAnimationFrame: (cb) => { cb(); return 1; },
    cancelAnimationFrame: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: wrappedSetTimeout,
    clearTimeout: wrappedClearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: { conversations: initialTimelines }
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
  return { ids, mockDoc, mockWin, winListeners, storageMap, sandbox, indexHtml, appJs };
}

export async function createV546FlowHarness({ reducedMotion = false, scrollable = false, initialNodes = null, initialLiveActivity = null, isDrawer = true, innerWidth = 320 } = {}) {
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
  const fakeClearTimeout = (id) => {
    pendingTimeouts.delete(id);
  };
  const runDueTimeouts = () => {
    let safety = 20;
    while (safety-- > 0) {
      const due = [...pendingTimeouts.values()]
        .filter((t) => t.runAt <= fakeNow)
        .sort((a, b) => a.runAt - b.runAt || a.id - b.id);
      if (due.length === 0) break;
      for (const t of due) {
        if (pendingTimeouts.delete(t.id)) {
          t.fn();
        }
      }
    }
  };

  const ids = new Map();
  const makeNode = (id = '', initialClasses = []) => {
    const cls = new Set(initialClasses);
    const listeners = new Map();
    const styleProps = new Map();
    const attrs = new Map();
    let htmlVal = '';
    const node = {
      id,
      value: '',
      textContent: '',
      title: '',
      checked: false,
      dataset: {},
      children: [],
      parentNode: null,
      get innerHTML() { return htmlVal; },
      set innerHTML(v) {
        htmlVal = String(v || '');
        if (!htmlVal) node.children.length = 0;
      },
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
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      appendChild: (ch) => {
        if (ch) {
          ch.parentNode = node;
          ch.isConnected = true;
          node.children.push(ch);
        }
        return ch;
      },
      remove: () => {
        if (node.parentNode?.children) {
          const idx = node.parentNode.children.indexOf(node);
          if (idx >= 0) node.parentNode.children.splice(idx, 1);
        }
        node.isConnected = false;
      },
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      _listeners: listeners,
      querySelectorAll: () => [],
      querySelector: (sel) => {
        if (typeof sel === 'string' && sel.startsWith('#')) {
          const targetId = sel.slice(1);
          return node.children.find((ch) => ch?.id === targetId) || null;
        }
        return null;
      },
      contains: () => false,
      isConnected: true
    };
    return node;
  };

  for (const m of indexHtml.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const clsM = m[0].match(/\bclass="([^"]*)"/);
    const initCls = clsM ? clsM[1].split(/\s+/).filter(Boolean) : [];
    ids.set(m[1], makeNode(m[1], initCls));
  }

  const timelineScroll = ids.get('timelineScroll');
  let computedScrollHeight = 0;
  let nextRenderScrollHeight = null;
  if (scrollable) {
    timelineScroll.scrollTop = 0;
    timelineScroll.clientHeight = 300;
    timelineScroll.clientWidth = 320;
    Object.defineProperty(timelineScroll, 'scrollHeight', {
      get: () => computedScrollHeight,
      set: (v) => { computedScrollHeight = Number(v) || 0; }
    });
  }

  class FlowMockSvgNode {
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
    getTotalLength() { return 60; }
  }

  const svgChildren = [];
  const graphSvg = ids.get('graphSvg');
  Object.defineProperty(graphSvg, 'innerHTML', {
    get: () => '',
    set: () => { svgChildren.length = 0; }
  });
  graphSvg.appendChild = (ch) => { svgChildren.push(ch); return ch; };

  const makeBoxEl = (box, dataset = {}, cls = []) => {
    const styleProps = new Map();
    const clsSet = new Set(cls);
    const listeners = new Map();
    return {
      dataset,
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        removeProperty: (k) => styleProps.delete(k),
        getPropertyValue: (k) => styleProps.get(k) || ''
      },
      classList: {
        add: (...c) => c.forEach((x) => clsSet.add(x)),
        remove: (...c) => c.forEach((x) => clsSet.delete(x)),
        toggle: (c, force) => (force === undefined ? (clsSet.has(c) ? clsSet.delete(c) : clsSet.add(c)) : (force ? clsSet.add(c) : clsSet.delete(c))),
        contains: (c) => clsSet.has(c)
      },
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      _listeners: listeners,
      getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
      querySelector: () => null,
      querySelectorAll: () => []
    };
  };

  const timelineCanvas = ids.get('timelineCanvas');
  let canvasHtml = '';
  let dynamicRows = [];
  let parsedCards = [];
  let choreoNodes = [];
  let retractAvatarNodes = [];
  const laneXCoords = isDrawer ? [30, 46, 62, 76] : [318, 342, 366, 390];
  const syncStyleFromAttr = (node, styleAttr) => {
    if (!styleAttr) return;
    for (const part of String(styleAttr).split(';')) {
      const idx = part.indexOf(':');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) node.style.setProperty(k, v);
    }
  };
  const buildDynamicRowsFromHtml = (html) => {
    const rows = [];
    const rowRegex = /<div class="tl-row\b[^"]*"[^>]*>/g;
    const matches = [...html.matchAll(rowRegex)];
    let yCursor = 16;
    for (const m of matches) {
      const tag = m[0];
      const attr = (name) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] || '';
      const rawCls = attr('class').split(/\s+/).filter(Boolean);
      const rowType = attr('data-row-type');
      const parentId = attr('data-parent-id');
      const styleAttr = attr('style');
      let row = null;
      if (rowType === 'main') {
        const av = isDrawer
          ? makeBoxEl({ left: 8, top: yCursor + 12, width: 16, height: 16 })
          : makeBoxEl({ left: 220, top: yCursor + 8, width: 40, height: 40 });
        const card = isDrawer
          ? makeBoxEl({ left: 36, top: yCursor, width: 260, height: 48 })
          : makeBoxEl({ left: 20, top: yCursor, width: 180, height: 48 });
        row = makeBoxEl({ left: 0, top: yCursor, width: innerWidth, height: 52 }, {
          rowType, parentId, rowId: attr('data-row-id'), rowRole: attr('data-row-role'),
          kind: attr('data-kind') || 'planner',
          color: attr('data-color') || '#4285F4', hlGroup: attr('data-hl-group') || 'planner'
        }, [...new Set([...rawCls, 'tl-row', 'tl-main-row'])]);
        row.querySelector = (sel) => (sel.includes('rail-avatar') || sel.includes('rail-dot') ? av : (sel.includes('main-card') ? card : null));
        yCursor += isDrawer ? 68 : 76;
      } else if (rowType === 'thinking') {
        const av = isDrawer
          ? makeBoxEl({ left: 8, top: yCursor + 12, width: 20, height: 20 })
          : makeBoxEl({ left: 220, top: yCursor + 8, width: 40, height: 40 });
        const card = isDrawer
          ? makeBoxEl({ left: 36, top: yCursor, width: 260, height: 44 })
          : makeBoxEl({ left: 20, top: yCursor, width: 180, height: 44 });
        row = makeBoxEl({ left: 0, top: yCursor, width: innerWidth, height: 48 }, {
          rowType: 'thinking', parentId, rowId: attr('data-row-id') || '__live_thinking__',
          kind: 'thinking', color: attr('data-color') || '#4285F4', hlGroup: 'planner'
        }, [...new Set([...rawCls, 'tl-row', 'tl-main-row', 'is-planner-row', 'is-thinking-row'])]);
        row.querySelector = (sel) => (sel.includes('rail-avatar') ? av : ((sel.includes('main-card') || sel.includes('thinking-card')) ? card : null));
        yCursor += isDrawer ? 64 : 72;
      } else if (rowType === 'fork') {
        const anchor = isDrawer
          ? makeBoxEl({ left: 8, top: yCursor + 6, width: 8, height: 8 })
          : makeBoxEl({ left: 220, top: yCursor, width: 40, height: 40 });
        row = makeBoxEl({ left: 0, top: yCursor, width: innerWidth, height: isDrawer ? 24 : 44 }, {
          rowType, parentId, rowId: attr('data-row-id'), kind: 'planner', color: '#4285F4',
          mainConcurrent: attr('data-main-concurrent') || '0', allBlocked: attr('data-all-blocked') || '0'
        }, [...new Set([...rawCls, 'tl-row', 'tl-fork-row'])]);
        row.querySelector = (sel) => (sel.includes(isDrawer ? 'drawer-fork-anchor' : 'wing-axis-dispatch') ? anchor : null);
        yCursor += isDrawer ? 36 : 56;
      } else if (rowType === 'branch') {
        const laneIdx = Number(attr('data-lane-index') || '0');
        const cx = laneXCoords[Math.max(0, Math.min(3, laneIdx))];
        const status = attr('data-status') || 'ok';
        const av = isDrawer
          ? makeBoxEl({ left: cx - 10, top: yCursor + 12, width: 20, height: 20 })
          : makeBoxEl({ left: cx - 18, top: yCursor + 6, width: 36, height: 36 });
        const botAv = (!isDrawer && status !== 'running' && status !== 'blocked')
          ? makeBoxEl({ left: cx - 16, top: yCursor + 88, width: 32, height: 32 })
          : null;
        const card = isDrawer
          ? makeBoxEl({ left: 96, top: yCursor, width: 200, height: 52 })
          : makeBoxEl({ left: 410, top: yCursor + 34, width: 640, height: 52 });
        row = makeBoxEl({ left: 0, top: yCursor, width: innerWidth, height: isDrawer ? 52 : 116 }, {
          rowType, parentId, branchId: attr('data-branch-id'), laneIndex: String(laneIdx),
          status, color: attr('data-color') || '#1A73E8', lastCompleted: attr('data-last-completed') || '0'
        }, [...new Set([...rawCls, 'tl-row', 'tl-branch-row', 'branch-item'])]);
        row.querySelector = (sel) => {
          if (status === 'blocked' && sel.includes('branch-blocked-anchor')) return av;
          if (status !== 'blocked' && sel.includes(isDrawer ? 'branch-node-avatar' : 'branch-ack-avatar')) return av;
          if (botAv && sel.includes('branch-deliver-avatar')) return botAv;
          if (sel.includes('branch-card') || sel.includes('wing-card')) return card;
          return null;
        };
        yCursor += isDrawer ? 74 : 140;
      } else if (rowType === 'wave_checkpoint') {
        const extraPx = Number(styleAttr.match(/--merge-band-extra:\s*(\d+)px/)?.[1] || 0);
        const padTop = 20 + extraPx;
        const isWaiting = attr('data-checkpoint-state') === 'waiting';
        const av = isDrawer
          ? makeBoxEl({ left: 8, top: yCursor + padTop + 6, width: 20, height: 20 })
          : makeBoxEl({ left: 220, top: yCursor + padTop + 8, width: 40, height: 40 });
        const cardH = (isDrawer || !isWaiting) ? 28 : 44;
        const card = isDrawer
          ? makeBoxEl({ left: 36, top: yCursor + padTop, width: 260, height: cardH })
          : makeBoxEl({ left: 20, top: yCursor + padTop, width: 180, height: cardH });
        const rowH = padTop + cardH + 4;
        row = makeBoxEl({ left: 0, top: yCursor, width: innerWidth, height: rowH }, {
          rowType: 'wave_checkpoint',
          parentId,
          rowId: attr('data-row-id') || attr('data-checkpoint-id'),
          checkpointId: attr('data-checkpoint-id'),
          checkpointState: attr('data-checkpoint-state'),
          checkpointBranches: attr('data-checkpoint-branches'),
          kind: 'checkpoint',
          color: attr('data-color') || '#4285F4',
          hlGroup: 'planner',
          maxLane: attr('data-max-lane')
        }, [...new Set([...rawCls, 'tl-row', 'tl-main-row', 'tl-checkpoint-row', 'is-planner-row', 'is-checkpoint-row'])]);
        row.querySelector = (sel) => (sel.includes('rail-avatar') ? av : ((sel.includes('main-card') || sel.includes('checkpoint-card')) ? card : null));
        yCursor += rowH + (isDrawer ? 14 : 16);
      } else if (rowType === 'merge') {
        const extraPx = Number(styleAttr.match(/--merge-band-extra:\s*(\d+)px/)?.[1] || 0);
        const anchor = isDrawer
          ? makeBoxEl({ left: 8, top: yCursor + 6 + extraPx, width: 8, height: 8 })
          : makeBoxEl({ left: 221, top: yCursor + extraPx, width: 38, height: 38 });
        row = makeBoxEl({ left: 0, top: yCursor, width: innerWidth, height: (isDrawer ? 24 : 42) + extraPx }, {
          rowType,
          parentId,
          mergeBranches: attr('data-merge-branches'),
          maxLane: attr('data-max-lane'),
          kind: 'merge',
          color: '#4285F4'
        }, [...new Set([...rawCls, 'tl-row', 'tl-merge-band'])]);
        row.querySelector = (sel) => (sel.includes(isDrawer ? 'drawer-merge-anchor' : 'wing-axis-receive') ? anchor : null);
        yCursor += (isDrawer ? 36 : 56) + extraPx;
      }
      if (row) {
        const cBatch = attr('data-choreo-batch');
        if (cBatch) {
          row.dataset.choreoBatch = cBatch;
          row.dataset.choreoType = attr('data-choreo-type');
          row.dataset.choreoId = attr('data-choreo-id');
        }
        syncStyleFromAttr(row, styleAttr);
        rows.push(row);
      }
    }
    return rows;
  };

  Object.defineProperty(timelineCanvas, 'innerHTML', {
    get: () => canvasHtml,
    set: (html) => {
      canvasHtml = String(html || '');
      dynamicRows = buildDynamicRowsFromHtml(canvasHtml);
      if (nextRenderScrollHeight !== null) {
        computedScrollHeight = nextRenderScrollHeight;
        nextRenderScrollHeight = null;
      } else {
        computedScrollHeight = dynamicRows.length > 0 ? dynamicRows.length * 200 : 80;
      }
      parsedCards = [];
      for (const m of canvasHtml.matchAll(/data-action="(toggle-row|toggle-noise|toggle-bundle)"\s+data-(?:row|noise|bundle)-id="([^"]+)"/g)) {
        const cardNode = makeNode();
        cardNode.dataset = { action: m[1], rowId: m[2], noiseId: m[2], bundleId: m[2] };
        cardNode.closest = () => null;
        parsedCards.push(cardNode);
      }
      choreoNodes = dynamicRows.filter((r) => Boolean(r.dataset?.choreoBatch));
      const rowStarts = [...canvasHtml.matchAll(/<div class="tl-row\b[^"]*"[^>]*>/g)].map((rm) => {
        const tag = rm[0];
        const getAttr = (k) => tag.match(new RegExp(`${k}="([^"]*)"`))?.[1] || '';
        return {
          index: rm.index,
          choreoId: getAttr('data-choreo-id'),
          branchId: getAttr('data-branch-id'),
          rowId: getAttr('data-row-id')
        };
      });
      retractAvatarNodes = [];
      for (const m of canvasHtml.matchAll(/<span\s+class="([^"]*\brail-avatar\b[^"]*\bis-ring-retracting\b[^"]*)"[^>]*>/g)) {
        const avNode = makeNode('', m[1].split(/\s+/).filter(Boolean));
        avNode.isConnected = true;
        let ownerMeta = null;
        for (let ri = rowStarts.length - 1; ri >= 0; ri--) {
          if (rowStarts[ri].index < m.index) {
            ownerMeta = rowStarts[ri];
            break;
          }
        }
        const hostRow = ownerMeta
          ? (dynamicRows.find((r) =>
              (ownerMeta.choreoId && r.dataset?.choreoId === ownerMeta.choreoId) ||
              (ownerMeta.branchId && r.dataset?.branchId === ownerMeta.branchId) ||
              (ownerMeta.rowId && r.dataset?.rowId === ownerMeta.rowId)
            ) || null)
          : null;
        avNode.closest = (sel) => {
          if (!hostRow) return null;
          if (sel === '[data-choreo-id]') return hostRow.dataset?.choreoId ? hostRow : null;
          return hostRow;
        };
        retractAvatarNodes.push(avNode);
      }
    }
  });
  timelineCanvas.querySelectorAll = (sel) => {
    if (sel === '.tl-row') return dynamicRows;
    if (sel === '[data-action]') return parsedCards;
    if (sel === '.rail-avatar.is-ring-retracting') {
      return retractAvatarNodes.filter((n) => n.classList.contains('is-ring-retracting'));
    }
    const batchM = String(sel || '').match(/^\[data-choreo-batch="([^"]+)"\]$/);
    if (batchM) return choreoNodes.filter((n) => n.dataset.choreoBatch === batchM[1]);
    return [];
  };
  timelineCanvas.querySelector = (sel) => {
    const s = String(sel || '');
    const brM = s.match(/^\.tl-branch-row\[data-branch-id="([^"]+)"\]$/);
    if (brM) return dynamicRows.find((r) => r.dataset?.rowType === 'branch' && r.dataset?.branchId === brM[1]) || null;
    const fkM = s.match(/^\.tl-fork-row\[data-parent-id="([^"]+)"\]$/);
    if (fkM) return dynamicRows.find((r) => r.dataset?.rowType === 'fork' && r.dataset?.parentId === fkM[1]) || null;
    const preM = s.match(/^\.tl-main-row\[data-row-role="prework"\]\[data-parent-id="([^"]+)"\]\s+\.main-card$/);
    if (preM) {
      const preRow = dynamicRows.find((r) => r.dataset?.rowType === 'main' && r.dataset?.rowRole === 'prework' && r.dataset?.parentId === preM[1]);
      return preRow?.querySelector?.('.main-card') || null;
    }
    const mainM = s.match(/^\.tl-main-row\[data-row-id="([^"]+)"\]$/);
    if (mainM) return dynamicRows.find((r) => r.dataset?.rowType === 'main' && r.dataset?.rowId === mainM[1]) || null;
    const mgM = s.match(/^\.tl-merge-band\[data-parent-id="([^"]+)"\]$/);
    if (mgM) return dynamicRows.find((r) => r.dataset?.rowType === 'merge' && r.dataset?.parentId === mgM[1]) || null;
    return null;
  };

  let currentEtag = 'W/"flow-0"';
  let currentTimeline = {
    id: 'conv_flow_111111',
    title: '双向流水测试',
    summary: { rounds: 1, branches: 1, totalCostCny: 0, totalCostUsd: 0, cacheRate: 0 },
    lineage: [],
    ...(initialLiveActivity ? { liveActivity: initialLiveActivity } : {}),
    nodes: initialNodes || [
      {
        id: 'p_flow',
        kind: 'planner',
        stepIndex: 1,
        timestamp: '10:00:00',
        hasRealText: false,
        conclusion: '调度了 1 路并发协作',
        branches: [
          { id: 'br_hist', lane: 'subagent', providerLabel: 'Hist · Flash', modeTag: 'invoke_subagent', status: 'ok', statusLabel: '已完成', durationSec: 2, briefSummary: '历史已完成分支' }
        ]
      }
    ]
  };

  const timers = [];
  const winListeners = new Map();
  const mockDoc = {
    documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } },
    body: makeNode('body'),
    visibilityState: 'visible',
    activeElement: null,
    currentScript: { src: 'http://127.0.0.1:4199/app.js' },
    baseURI: 'http://127.0.0.1:4199/?drawer=1&conversationId=conv_flow_111111',
    getElementById: (id) => ids.get(id) || makeNode(id),
    querySelector: (sel) => (sel === 'meta[name="agy-sidecar-token"]' ? { content: 'tok-flow' } : null),
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
    createElement: (_tag) => makeNode('', []),
    createElementNS: (_ns, tag) => new FlowMockSvgNode(tag)
  };

  let timelineStatus = 200;
  const search = isDrawer ? '?drawer=1&conversationId=conv_flow_111111' : '?conversationId=conv_flow_111111';
  mockDoc.baseURI = `http://127.0.0.1:4199/${search}`;
  const mockWin = {
    innerWidth,
    location: { origin: 'http://127.0.0.1:4199', protocol: 'http:', search, href: `http://127.0.0.1:4199/${search}` },
    parent: { postMessage: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    matchMedia: (q) => ({ matches: /prefers-reduced-motion/i.test(String(q || '')) ? reducedMotion : true, addEventListener: () => {} }),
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
      rafQueue.delete(id);
    },
    setInterval: (fn, ms) => {
      const entry = { id: timers.length + 1, fn, ms, cleared: false };
      timers.push(entry);
      return entry.id;
    },
    clearInterval: (id) => {
      const hit = timers.find((t) => t.id === id);
      if (hit) hit.cleared = true;
    },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    document: mockDoc,
    AGY_TIMELINE_MOCK: { conversations: [] },
    fetch: async (rawUrl) => {
      const u = new URL(rawUrl, 'http://127.0.0.1:4199');
      if (u.pathname === '/api/health') return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) };
      if (u.pathname === '/api/conversations') {
        return {
          ok: true,
          status: 200,
          headers: { get: () => '' },
          json: async () => ({
            conversations: [{ id: 'conv_flow_111111', title: '双向流水测试', lanes: ['subagent'] }],
            activeHint: { id: 'conv_flow_111111', updatedAt: fakeNow }
          })
        };
      }
      if (u.pathname === '/api/timeline') {
        if (timelineStatus === 404) {
          return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({ error: 'Not found' }) };
        }
        return { ok: true, status: 200, headers: { get: () => currentEtag }, json: async () => ({ timeline: currentTimeline }) };
      }
      return { ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) };
    }
  };
  mockWin.window = mockWin;
  mockWin.globalThis = mockWin;

  ids.get('timelineStage').getBoundingClientRect = () => ({ left: 0, top: 0, width: innerWidth, height: 800, right: innerWidth, bottom: 800 });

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
  await new Promise((r) => setTimeout(r, 30));

  const collectNodes = (root, pred, out = []) => {
    for (const ch of root?.children || []) {
      if (pred(ch)) out.push(ch);
      collectNodes(ch, pred, out);
    }
    return out;
  };

  return {
    window: mockWin,
    ids,
    timelineScroll,
    timers,
    winListeners,
    svgChildren,
    collectNodes,
    getHtml: () => canvasHtml,
    getParsedCards: () => parsedCards,
    getChoreoNodes: () => choreoNodes,
    getRetractAvatars: () => retractAvatarNodes,
    setNextScrollHeight: (h) => { nextRenderScrollHeight = h == null ? null : Number(h); },
    advanceNow: (ms) => { fakeNow += ms; },
    runDueTimeouts,
    setAsyncRaf: (v) => {
      asyncRaf = Boolean(v);
      if (!asyncRaf) rafQueue.clear();
    },
    stepRaf: () => {
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of entries) cb();
    },
    emit: (el, type, evt = {}) => {
      for (const fn of el._listeners.get(type) || []) fn(evt);
    },
    getDynamicRows: () => dynamicRows,
    getPendingRafCount: () => rafQueue.size,
    getPendingTimeoutCount: () => pendingTimeouts.size,
    getPendingTimeoutDelays: () => [...pendingTimeouts.values()].map((t) => Math.max(0, t.runAt - fakeNow)),
    getBubbleOverlay: () => ids.get('timelineStage').children.find((c) => c.id === 'bubbleOverlay') || null,
    getFloatBubbles: () => (ids.get('timelineStage').children.find((c) => c.id === 'bubbleOverlay')?.children || []),
    triggerResizeObserver: () => {
      for (const cb of roCallbacks) cb();
    },
    pushBranches: async (branches, etagTag, statusCode = 200) => {
      timelineStatus = statusCode;
      currentEtag = `W/"${etagTag}"`;
      currentTimeline = {
        ...currentTimeline,
        nodes: [{ ...currentTimeline.nodes[0], branches }]
      };
      const activeTimer = [...timers].reverse().find((t) => !t.cleared);
      await activeTimer.fn();
    },
    pushNodes: async (nodes, etagTag, statusCodeOrOpts = 200, extraTimeline = null) => {
      const opts = (statusCodeOrOpts && typeof statusCodeOrOpts === 'object') ? statusCodeOrOpts : (extraTimeline || {});
      const statusCode = typeof statusCodeOrOpts === 'number' ? statusCodeOrOpts : (opts.statusCode ?? 200);
      timelineStatus = statusCode;
      currentEtag = `W/"${etagTag}"`;
      const nextTl = {
        ...currentTimeline,
        nodes
      };
      if (Object.prototype.hasOwnProperty.call(opts, 'liveActivity')) {
        nextTl.liveActivity = opts.liveActivity;
      }
      currentTimeline = nextTl;
      const activeTimer = [...timers].reverse().find((t) => !t.cleared);
      await activeTimer.fn();
    }
  };
}

export async function waitForFileJson(filePath, predicate, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          if (!predicate || predicate(parsed)) return parsed;
        }
      }
    } catch {
      // Wait for atomic rename completion
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for JSON state at ${filePath}`);
}

export function waitForChildExit(child, timeoutMs = 8000) {
  if (child.exitCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      reject(new Error(`Timed out waiting for child PID ${child.pid} to exit`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

export function sandboxRun(sandbox, source, cfg) {
  sandbox.__AGY_TIMELINE_DRAWER_CONFIG__ = cfg;
  vm.runInNewContext(source, sandbox, { filename: HOST_DRAWER_PATH });
}
