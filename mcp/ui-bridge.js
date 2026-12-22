(function () {
  function parseRgbChannel(token) {
    const s = String(token || '').trim();
    if (s.endsWith('%')) {
      const pct = parseFloat(s);
      return Number.isFinite(pct) ? Math.max(0, Math.min(255, (pct / 100) * 255)) : NaN;
    }
    const num = parseFloat(s);
    return Number.isFinite(num) ? Math.max(0, Math.min(255, num)) : NaN;
  }

  function parseAlphaChannel(token) {
    if (token == null) return 1;
    const s = String(token).trim();
    if (s.endsWith('%')) {
      const pct = parseFloat(s);
      return Number.isFinite(pct) ? Math.max(0, Math.min(1, pct / 100)) : 1;
    }
    const num = parseFloat(s);
    return Number.isFinite(num) ? Math.max(0, Math.min(1, num)) : 1;
  }

  function srgbToTheme(r, g, b) {
    if (![r, g, b].every(Number.isFinite)) return null;
    const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const lum = 0.2126 * toLinear(r / 255) + 0.7152 * toLinear(g / 255) + 0.0722 * toLinear(b / 255);
    return lum < 0.2 ? 'dark' : 'light';
  }

  function inferThemeFromColor(rawColor) {
    if (typeof rawColor !== 'string') return null;
    const trimmed = rawColor.trim().toLowerCase();
    if (!trimmed) return null;

    const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    if (hexMatch) {
      const hex = hexMatch[1];
      if (hex.length === 3 || hex.length === 4) {
        const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
        if (a === 0) return null;
        return srgbToTheme(
          parseInt(hex[0] + hex[0], 16),
          parseInt(hex[1] + hex[1], 16),
          parseInt(hex[2] + hex[2], 16)
        );
      }
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if (a === 0) return null;
      return srgbToTheme(
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16)
      );
    }

    const rgbMatch = trimmed.match(/^rgba?\(\s*([^)]+)\)$/);
    if (rgbMatch) {
      const parts = rgbMatch[1].replace(/\s*\/\s*/, ' ').split(/[\s,]+/).filter(Boolean);
      if (parts.length < 3) return null;
      if (parts.length >= 4 && parseAlphaChannel(parts[3]) === 0) return null;
      return srgbToTheme(parseRgbChannel(parts[0]), parseRgbChannel(parts[1]), parseRgbChannel(parts[2]));
    }

    const hslMatch = trimmed.match(/^hsla?\(\s*([^)]+)\)$/);
    if (hslMatch) {
      const parts = hslMatch[1].replace(/\s*\/\s*/, ' ').split(/[\s,]+/).filter(Boolean);
      if (parts.length < 3) return null;
      if (parts.length >= 4 && parseAlphaChannel(parts[3]) === 0) return null;
      const hRaw = parseFloat(parts[0]);
      const s = Math.max(0, Math.min(1, parseFloat(parts[1]) / 100));
      const l = Math.max(0, Math.min(1, parseFloat(parts[2]) / 100));
      if (![hRaw, s, l].every(Number.isFinite)) return null;
      const h = ((hRaw % 360) + 360) % 360;
      const c = (1 - Math.abs(2 * l - 1)) * s;
      const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
      const m = l - c / 2;
      let r1 = 0;
      let g1 = 0;
      let b1 = 0;
      if (h < 60) [r1, g1, b1] = [c, x, 0];
      else if (h < 120) [r1, g1, b1] = [x, c, 0];
      else if (h < 180) [r1, g1, b1] = [0, c, x];
      else if (h < 240) [r1, g1, b1] = [0, x, c];
      else if (h < 300) [r1, g1, b1] = [x, 0, c];
      else [r1, g1, b1] = [c, 0, x];
      return srgbToTheme((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
    }

    const okMatch = trimmed.match(/^ok(?:lch|lab)\(\s*([^)]+)\)$/);
    if (okMatch) {
      const parts = okMatch[1].replace(/\s*\/\s*/, ' ').split(/[\s,]+/).filter(Boolean);
      if (parts.length < 3) return null;
      if (parts.length >= 4 && parseAlphaChannel(parts[3]) === 0) return null;
      const rawL = parts[0];
      const l = rawL.endsWith('%') ? parseFloat(rawL) / 100 : parseFloat(rawL);
      if (!Number.isFinite(l)) return null;
      return l < 0.55 ? 'dark' : 'light';
    }

    return null;
  }

  function inferThemeFromContext(ctx) {
    if (!ctx || typeof ctx !== 'object') return null;
    if (ctx.theme === 'dark' || ctx.theme === 'light') {
      return ctx.theme;
    }
    const vars = ctx.styles && typeof ctx.styles === 'object' ? ctx.styles.variables : null;
    if (!vars || typeof vars !== 'object') return null;
    return (
      inferThemeFromColor(vars['--color-background-primary']) ||
      inferThemeFromColor(vars['--color-background-secondary'])
    );
  }

  function applyStyleVariables(vars) {
    if (!vars || typeof vars !== 'object' || typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!root || !root.style || typeof root.style.setProperty !== 'function') return;
    for (const [k, v] of Object.entries(vars)) {
      if (typeof v === 'string' && k.startsWith('--')) {
        root.style.setProperty(k, v);
      }
    }
  }

  function mergeHostContext(prev, next) {
    if (!next || typeof next !== 'object') return prev;
    return {
      ...prev,
      ...next,
      styles: next.styles
        ? {
            ...(prev.styles || {}),
            ...next.styles,
            variables: {
              ...((prev.styles && prev.styles.variables) || {}),
              ...(next.styles.variables || {}),
            },
          }
        : prev.styles,
      containerDimensions: next.containerDimensions
        ? { ...(prev.containerDimensions || {}), ...next.containerDimensions }
        : prev.containerDimensions,
    };
  }

  function createResponseShim(status, bodyObj, headersObj = {}) {
    const normalizedHeaders = new Map();
    if (headersObj && typeof headersObj === 'object') {
      for (const [k, v] of Object.entries(headersObj)) {
        if (v !== undefined && v !== null) {
          normalizedHeaders.set(String(k).toLowerCase(), String(v));
        }
      }
    }
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: {
        get(name) {
          return normalizedHeaders.get(String(name || '').toLowerCase()) ?? null;
        },
      },
      async json() {
        return bodyObj;
      },
    };
  }

  function createBridge(options = {}) {
    const {
      appName = 'AGY Timeline',
      appVersion = '0.3.0',
      maxConcurrentToolCalls = 4,
      onToolInput = null,
      onToolResult = null,
      onToolCancelled = null,
      onHostContext = null,
    } = options;

    let rpcId = 1;
    let connected = false;
    let disposed = false;
    const teardownCallbacks = new Set();
    const teardownError = () => new Error('界面资源已卸载');
    let hostCapabilities = {};
    let hostContext = {};
    const pending = new Map();
    const maxInFlight = Math.max(
      1,
      Number.isInteger(maxConcurrentToolCalls) ? maxConcurrentToolCalls : 4
    );
    let inFlightToolCalls = 0;
    const toolQueue = [];
    let lastSize = { width: -1, height: -1 };

    function postToHost(payload) {
      if (window.parent && typeof window.parent.postMessage === 'function') {
        window.parent.postMessage(payload, '*');
      }
    }

    function sendRequest(method, params, requestOptions = {}) {
      if (disposed) return Promise.reject(teardownError());
      const id = rpcId++;
      const timeoutMs =
        Number.isFinite(requestOptions?.timeoutMs) && requestOptions.timeoutMs > 0
          ? requestOptions.timeoutMs
          : 15000;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`MCP 请求超时: ${method}`));
        }, timeoutMs);
        pending.set(id, {
          resolve: (res) => {
            clearTimeout(timer);
            resolve(res);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });
        postToHost({ jsonrpc: '2.0', id, method, params: params || {} });
      });
    }

    function drainToolQueue() {
      while (!disposed && inFlightToolCalls < maxInFlight && toolQueue.length > 0) {
        const next = toolQueue.shift();
        inFlightToolCalls += 1;
        sendRequest('tools/call', { name: next.name, arguments: next.args }, next.options)
          .then(next.resolve, next.reject)
          .finally(() => {
            inFlightToolCalls -= 1;
            drainToolQueue();
          });
      }
    }

    function callServerTool(name, args, callOptions = {}) {
      if (disposed) return Promise.reject(teardownError());
      return new Promise((resolve, reject) => {
        toolQueue.push({
          name,
          args: args || {},
          options: callOptions || {},
          resolve,
          reject,
        });
        drainToolQueue();
      });
    }

    function onTeardown(callback) {
      if (typeof callback !== 'function') return;
      if (disposed) callback();
      else teardownCallbacks.add(callback);
    }

    function reportSize(width, height) {
      if (!connected || disposed) return;
      const w = Math.max(0, Math.round(Number(width) || 0));
      const h = Math.max(0, Math.round(Number(height) || 0));
      if (w === lastSize.width && h === lastSize.height) return;
      lastSize = { width: w, height: h };
      postToHost({
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { width: w, height: h },
      });
    }

    function getMaxInlineHeight(fallback = 600) {
      const raw = hostContext && hostContext.containerDimensions && hostContext.containerDimensions.maxHeight;
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 150) {
        return Math.min(fallback, Math.floor(raw));
      }
      return fallback;
    }

    function createSizeReporter({
      observeEl = null,
      minHeight = 136,
      fallbackMaxHeight = 520,
    } = {}) {
      const OSC_WINDOW_MS = 600;
      const OSC_HOLD_MS = 1200;
      let lastReportedH = -1;
      let lastObservedDir = 0;
      let lastObservedAt = 0;
      let holdHeight = 0;
      let holdUntil = 0;
      let observedRafId = 0;
      let observedRafSeq = 0;
      let observedDirty = false;

      function cancelObservedFrame() {
        observedRafSeq += 1;
        observedDirty = false;
        if (observedRafId && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(observedRafId);
        }
        observedRafId = 0;
      }

      function clearOscillationHold() {
        lastObservedDir = 0;
        lastObservedAt = 0;
        holdHeight = 0;
        holdUntil = 0;
      }

      function measureHeight() {
        const maxH = getMaxInlineHeight(fallbackMaxHeight);
        const effectiveMin = Math.min(minHeight, maxH);
        const targetEl = observeEl || (typeof document !== 'undefined' ? document.body : null);
        let measured = 0;
        if (targetEl) {
          const scrollH = typeof targetEl.scrollHeight === 'number' ? targetEl.scrollHeight : 0;
          const offsetH = typeof targetEl.offsetHeight === 'number' ? targetEl.offsetHeight : 0;
          const rectH = typeof targetEl.getBoundingClientRect === 'function'
            ? (targetEl.getBoundingClientRect()?.height || 0)
            : 0;
          measured = Math.max(scrollH, offsetH, Math.ceil(rectH));
        }
        const h = Math.round(Math.min(maxH, Math.max(effectiveMin, measured)));
        const widthEl = targetEl || (typeof document !== 'undefined' ? document.documentElement : null);
        const w = Math.max(
          0,
          Math.round(
            (widthEl && (widthEl.scrollWidth || widthEl.clientWidth)) ||
            (typeof document !== 'undefined' && document.documentElement ? document.documentElement.scrollWidth : 0)
          )
        );
        return { w, maxH, h };
      }

      function report() {
        if (disposed) return;
        cancelObservedFrame();
        clearOscillationHold();
        const { w, h } = measureHeight();
        if (connected) {
          lastReportedH = h;
        }
        reportSize(w, h);
      }

      function flushObserved() {
        if (disposed || !connected) return;
        const { w, maxH, h: rawH } = measureHeight();
        let h = rawH;
        const now = Date.now();
        if (holdHeight > 0 && now >= holdUntil) {
          clearOscillationHold();
        }
        if (holdHeight > 0) {
          const clampedHold = Math.min(maxH, holdHeight);
          if (h < clampedHold) {
            h = clampedHold;
          } else if (h > clampedHold) {
            holdHeight = h;
            holdUntil = now + OSC_HOLD_MS;
          }
        } else if (lastReportedH >= 0 && h !== lastReportedH) {
          const dir = h > lastReportedH ? 1 : -1;
          if (lastObservedDir !== 0 && dir !== lastObservedDir && now - lastObservedAt <= OSC_WINDOW_MS) {
            holdHeight = Math.max(lastReportedH, h);
            holdUntil = now + OSC_HOLD_MS;
            h = Math.min(maxH, Math.max(h, holdHeight));
            lastObservedDir = 0;
            lastObservedAt = now;
          } else {
            lastObservedDir = dir;
            lastObservedAt = now;
          }
        }
        lastReportedH = h;
        reportSize(w, h);
      }

      function reportObserved() {
        if (disposed) return;
        if (observedRafId) {
          observedDirty = true;
          return;
        }
        flushObserved();
        if (typeof requestAnimationFrame === 'function' && !disposed) {
          const seq = ++observedRafSeq;
          observedRafId = requestAnimationFrame(() => {
            if (seq !== observedRafSeq) return;
            observedRafId = 0;
            if (!observedDirty || disposed) return;
            observedDirty = false;
            flushObserved();
          });
        }
      }

      if (observeEl && typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(reportObserved);
        observer.observe(observeEl);
        onTeardown(() => observer.disconnect());
      }
      onTeardown(cancelObservedFrame);

      return {
        report,
        reportObserved,
      };
    }

    function handleMessage(event) {
      if (window.parent && event.source && event.source !== window.parent) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.jsonrpc !== undefined && msg.jsonrpc !== '2.0') return;
      if (msg.id === undefined && !msg.method) return;

      if (msg.id !== undefined && msg.id !== null && !msg.method) {
        const entry = pending.get(msg.id);
        if (entry) {
          pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          } else {
            entry.resolve(msg.result);
          }
        }
        return;
      }

      if (msg.id !== undefined && msg.id !== null && msg.method) {
        if (msg.method === 'ping') {
          postToHost({ jsonrpc: '2.0', id: msg.id, result: {} });
        } else if (msg.method === 'ui/resource-teardown') {
          disposed = true;
          connected = false;
          const err = teardownError();
          for (const item of toolQueue.splice(0)) item.reject(err);
          for (const entry of pending.values()) entry.reject(err);
          pending.clear();
          window.removeEventListener('message', handleMessage);
          for (const cb of teardownCallbacks) {
            try {
              cb();
            } catch {
              // ignore teardown errors
            }
          }
          teardownCallbacks.clear();
          postToHost({ jsonrpc: '2.0', id: msg.id, result: {} });
        } else {
          postToHost({
            jsonrpc: '2.0',
            id: msg.id,
            error: { code: -32601, message: `Method not found: ${msg.method}` },
          });
        }
        return;
      }

      if (msg.method === 'ui/notifications/host-context-changed') {
        hostContext = mergeHostContext(hostContext, msg.params);
        if (onHostContext) onHostContext(hostContext);
      } else if (msg.method === 'ui/notifications/tool-input') {
        if (onToolInput) onToolInput(msg.params || {});
      } else if (msg.method === 'ui/notifications/tool-result') {
        if (onToolResult) onToolResult(msg.params || {});
      } else if (msg.method === 'ui/notifications/tool-cancelled') {
        if (onToolCancelled) onToolCancelled(msg.params || {});
      }
    }

    window.addEventListener('message', handleMessage);

    async function connect() {
      const initRes = await sendRequest('ui/initialize', {
        protocolVersion: '2026-01-26',
        appInfo: { name: appName, version: appVersion },
        appCapabilities: {},
      });
      if (disposed) throw teardownError();
      if (initRes && initRes.hostCapabilities) {
        hostCapabilities = initRes.hostCapabilities;
      }
      if (initRes && initRes.hostContext) {
        hostContext = mergeHostContext(hostContext, initRes.hostContext);
        if (onHostContext) onHostContext(hostContext);
      }
      postToHost({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} });
      connected = true;
      return initRes;
    }

    return {
      connect,
      callServerTool,
      onTeardown,
      reportSize,
      createSizeReporter,
      getMaxInlineHeight,
      isConnected: () => connected,
      getHostCapabilities: () => hostCapabilities,
      getHostContext: () => hostContext,
    };
  }

  window.AgyTimelineMcpBridge = {
    createBridge,
    inferThemeFromContext,
    applyStyleVariables,
    createResponseShim,
  };
})();
