(() => {
  const VALID_CONV_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
  const POLL_INTERVAL_MS = 3000;

  const els = {
    root: document.getElementById('inlineCardRoot'),
    title: document.getElementById('cardTitle'),
    statusBadge: document.getElementById('cardStatusBadge'),
    refreshBtn: document.getElementById('refreshCardBtn'),
    pinBtn: document.getElementById('pinToPaneBtn'),
    metrics: document.getElementById('cardMetrics'),
    branchList: document.getElementById('cardBranchList'),
    expandBtn: document.getElementById('toggleExpandBtn'),
    pinHint: document.getElementById('cardPinHint'),
    updatedClock: document.getElementById('cardUpdatedClock'),
  };

  const state = {
    convId: '',
    fallbackTitle: '',
    etag: '',
    timeline: null,
    expanded: false,
    pollTimer: null,
    pinResetTimer: null,
    isFetching: false,
    isPinning: false,
    disposed: false,
    pinMessage: '',
    bridge: null,
    sizeReporter: null,
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDuration(sec) {
    if (sec === null || sec === undefined || Number.isNaN(Number(sec))) return '';
    const n = Math.max(0, Number(sec));
    if (n < 10) return `${n.toFixed(1)}s`;
    const total = Math.round(n);
    if (total < 60) return `${total}s`;
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}m${s}s`;
  }

  function formatCost(summary) {
    if (!summary) return '¥0.00';
    const parts = [];
    if (summary.totalCostCny > 0) parts.push(`¥${summary.totalCostCny.toFixed(2)}`);
    if (summary.totalCostUsd > 0) parts.push(`$${summary.totalCostUsd.toFixed(3)}`);
    return parts.length > 0 ? parts.join(' + ') : '¥0.00';
  }

  function nowClockText() {
    const d = new Date();
    return d.toLocaleTimeString('zh-CN', { hour12: false });
  }

  function applyHostTheme(ctx) {
    const bridgeApi = window.AgyTimelineMcpBridge;
    if (ctx?.styles?.variables && typeof bridgeApi?.applyStyleVariables === 'function') {
      bridgeApi.applyStyleVariables(ctx.styles.variables);
    }
    const inferred = bridgeApi?.inferThemeFromContext?.(ctx);
    const fallbackDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const resolved = inferred === 'dark' || inferred === 'light'
      ? inferred
      : (fallbackDark ? 'dark' : 'light');
    document.documentElement.dataset.resolvedTheme = resolved;
  }

  function collectBranches(timeline) {
    const nodes = Array.isArray(timeline?.nodes) ? timeline.nodes : [];
    const items = [];
    let seq = 0;
    for (const node of nodes) {
      if (!node || !Array.isArray(node.branches)) continue;
      for (const br of node.branches) {
        if (!br) continue;
        items.push({ branch: br, seq: seq++ });
      }
    }
    items.sort((a, b) => {
      const aRunning = a.branch.status === 'running' ? 1 : 0;
      const bRunning = b.branch.status === 'running' ? 1 : 0;
      if (aRunning !== bRunning) return bRunning - aRunning;
      return b.seq - a.seq;
    });
    return items.map((it) => it.branch);
  }

  function renderCard() {
    const tl = state.timeline;
    const shortId = state.convId ? state.convId.slice(0, 8) : '--';
    if (!state.convId) {
      els.title.textContent = '未指定对话 ID';
      els.statusBadge.className = 'status-badge';
      els.statusBadge.innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>待绑定</span>';
      els.pinBtn.disabled = true;
      els.metrics.innerHTML = '';
      els.branchList.innerHTML = '<div class="empty-branches">当前调用未携带有效 conversationId。</div>';
      els.expandBtn.classList.add('hidden');
      els.pinHint.textContent = '仅锁定卡片所在对话，不读取其他窗口';
      state.sizeReporter?.report();
      return;
    }

    els.pinBtn.disabled = state.isPinning;
    const summary = tl?.summary || {
      rounds: 0,
      branches: 0,
      runningCount: 0,
      nestedExternalCount: 0,
      totalCostCny: 0,
      totalCostUsd: 0,
      cacheRate: 0,
    };
    const branches = collectBranches(tl);
    const runningCount = Number.isFinite(summary.runningCount)
      ? summary.runningCount
      : branches.filter((b) => b.status === 'running').length;
    const hasWarn = branches.some((b) => b.status === 'warn' || b.status === 'blocked');

    els.title.textContent = tl?.title || state.fallbackTitle || `对话 ${shortId}`;
    if (!tl) {
      els.statusBadge.className = 'status-badge';
      els.statusBadge.innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>同步中</span>';
    } else if (runningCount > 0) {
      els.statusBadge.className = 'status-badge is-running';
      els.statusBadge.innerHTML = `<span class="status-dot" aria-hidden="true"></span><span>${runningCount} 路运行中</span>`;
    } else if (hasWarn) {
      els.statusBadge.className = 'status-badge is-warn';
      els.statusBadge.innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>需关注</span>';
    } else {
      els.statusBadge.className = 'status-badge is-ok';
      els.statusBadge.innerHTML = '<span class="status-dot" aria-hidden="true"></span><span>阶段完成</span>';
    }

    const totalBranches = Number.isFinite(summary.branches) ? summary.branches : branches.length;
    const nestedCount = Number(summary.nestedExternalCount || 0);
    els.metrics.innerHTML = [
      `<span class="metric-pill">${summary.rounds || 0} 轮</span>`,
      `<span class="metric-pill ${runningCount > 0 ? 'is-accent' : ''}">${totalBranches} 路协作</span>`,
      `<span class="metric-pill">${esc(formatCost(summary))}</span>`,
      `<span class="metric-pill">缓存 ${summary.cacheRate || 0}%</span>`,
      nestedCount > 0 ? `<span class="metric-pill is-nested">含外调 ${nestedCount} 次</span>` : '',
    ].join('');

    if (!tl) {
      els.branchList.innerHTML = '<div class="empty-branches">正在增量读取本地时间线…</div>';
      els.expandBtn.classList.add('hidden');
    } else if (branches.length === 0) {
      els.branchList.innerHTML = '<div class="empty-branches">主控独立推进中，暂未派发多路外援。</div>';
      els.expandBtn.classList.add('hidden');
    } else {
      const visibleLimit = state.expanded ? 12 : 2;
      const shown = branches.slice(0, visibleLimit);
      els.branchList.innerHTML = shown
        .map((b) => {
          const st = b.status === 'blocked'
            ? 'is-blocked'
            : b.status === 'running'
              ? 'is-running'
              : b.status === 'warn'
                ? 'is-warn'
                : 'is-ok';
          const provider = String(b.providerLabel || b.laneLabel || '分支');
          const summaryTxt = String(b.briefSummary || b.intentSummary || b.statusLabel || '').trim() || '(执行中)';
          const dur = formatDuration(b.durationSec);
          const metaTxt = dur || b.statusLabel || b.startTimestamp || '';
          const nested = Array.isArray(b.nestedExternal) ? b.nestedExternal : [];
          const nestedTag = nested.length > 0
            ? `<span class="br-nested-tag">外调×${nested.length}</span>`
            : '';
          return `
            <div class="branch-row ${st}">
              <span class="br-dot" aria-hidden="true"></span>
              <span class="br-provider" title="${esc(provider)}">${esc(provider)}</span>
              <div class="br-mid">
                ${nestedTag}
                <span class="br-summary" title="${esc(summaryTxt)}">${esc(summaryTxt)}</span>
              </div>
              <span class="br-meta mono">${esc(metaTxt)}</span>
            </div>
          `;
        })
        .join('');

      if (branches.length > 2) {
        const restCount = branches.length - 2;
        els.expandBtn.classList.remove('hidden');
        els.expandBtn.textContent = state.expanded
          ? '收起分支 ▴'
          : `展开其余 ${restCount} 路分支 ▾`;
      } else {
        els.expandBtn.classList.add('hidden');
      }
    }

    els.pinHint.textContent = state.pinMessage || `已锁定当前对话 (${shortId}) · 每 3 秒轻量增量刷新`;
    els.updatedClock.textContent = nowClockText();
    state.sizeReporter?.report();
  }

  async function fetchTimeline({ force = false } = {}) {
    if (!state.bridge || !state.bridge.isConnected() || !state.convId || state.isFetching) return;
    state.isFetching = true;
    try {
      const args = { id: state.convId, ai: false };
      if (!force && state.etag) {
        args.ifNoneMatch = state.etag;
      }
      const res = await state.bridge.callServerTool('app_get_timeline', args);
      const sc = res?.structuredContent || {};
      if (res?.isError) {
        els.pinHint.textContent = sc.error || '读取时间线失败，等待下一轮重试';
        els.updatedClock.textContent = nowClockText();
        return;
      }
      if (sc.notModified) {
        els.updatedClock.textContent = nowClockText();
        return;
      }
      if (state.disposed) return;
      if (sc.etag) state.etag = sc.etag;
      if (sc.timeline) {
        state.timeline = sc.timeline;
        renderCard();
      }
    } catch {
      // Ignore transient poll errors; next tick retries
    } finally {
      state.isFetching = false;
    }
  }

  function lockConversation(convId, fallbackTitle = '') {
    const clean = String(convId || '').trim();
    if (!VALID_CONV_ID_RE.test(clean)) return;
    if (fallbackTitle && !state.fallbackTitle) {
      state.fallbackTitle = String(fallbackTitle).trim();
    }
    if (state.convId) return; // Never drift once locked
    state.convId = clean;
    renderCard();
    void fetchTimeline({ force: true });
  }

  async function handlePinToPane() {
    if (!state.bridge || !state.convId || state.isPinning) return;
    state.isPinning = true;
    els.pinBtn.disabled = true;
    els.pinBtn.textContent = '同步中…';
    try {
      const res = await state.bridge.callServerTool('app_pin_open', {
        conversationId: state.convId,
        reason: 'inline_card_pin',
      });
      const sc = res?.structuredContent || {};
      if (res?.isError) {
        state.pinMessage = sc.error || '同步失败，请稍后重试';
        els.pinBtn.textContent = '↗ 同步至右侧大屏';
      } else if (sc.alreadyShowing) {
        state.pinMessage = '右侧「协作时间线」已在展示本对话';
        els.pinBtn.textContent = '✓ 右侧已同步';
      } else if (sc.panelOpen) {
        state.pinMessage = '已通知右侧大屏切换至本对话（约 1–4 秒内生效）';
        els.pinBtn.textContent = '✓ 已发送同步';
      } else {
        state.pinMessage = '已置顶交接目标：打开右侧「+ → 协作时间线」即可锁定';
        els.pinBtn.textContent = '✓ 已置顶交接';
      }
    } catch (err) {
      state.pinMessage = err?.message || '同步指令发送失败';
      els.pinBtn.textContent = '↗ 同步至右侧大屏';
    } finally {
      state.isPinning = false;
      if (state.disposed) return;
      renderCard();
      if (state.pinResetTimer) {
        clearTimeout(state.pinResetTimer);
      }
      state.pinResetTimer = setTimeout(() => {
        state.pinResetTimer = null;
        if (!state.disposed && !state.isPinning && els.pinBtn.isConnected) {
          els.pinBtn.textContent = '↗ 同步至右侧大屏';
        }
      }, 2400);
    }
  }

  function startPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && state.convId) {
        void fetchTimeline();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    state.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && state.convId) {
        void fetchTimeline();
      }
    }, POLL_INTERVAL_MS);
    state.bridge?.onTeardown(() => {
      state.disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (state.pollTimer) {
        clearInterval(state.pollTimer);
        state.pollTimer = null;
      }
      if (state.pinResetTimer) {
        clearTimeout(state.pinResetTimer);
        state.pinResetTimer = null;
      }
    });
  }

  els.refreshBtn.addEventListener('click', () => {
    void fetchTimeline({ force: true });
  });

  els.pinBtn.addEventListener('click', () => {
    void handlePinToPane();
  });

  els.expandBtn.addEventListener('click', () => {
    state.expanded = !state.expanded;
    renderCard();
  });

  async function init() {
    const bridgeApi = window.AgyTimelineMcpBridge;
    if (!bridgeApi) return;

    state.bridge = bridgeApi.createBridge({
      appName: 'AGY Timeline Card',
      appVersion: window.__AGY_TIMELINE_VERSION__ || '0.3.0',
      onHostContext: (ctx) => {
        applyHostTheme(ctx);
        state.sizeReporter?.reportObserved();
      },
      onToolInput: (params) => {
        const cid = params?.arguments?.conversationId;
        if (cid) lockConversation(cid);
      },
      onToolResult: (result) => {
        const sc = result?.structuredContent || {};
        if (sc.conversationId) {
          lockConversation(sc.conversationId, sc.title || '');
        }
      },
    });

    state.sizeReporter = state.bridge.createSizeReporter({
      observeEl: els.root,
      minHeight: 140,
      fallbackMaxHeight: 480,
    });

    try {
      const initRes = await state.bridge.connect();
      applyHostTheme(initRes?.hostContext || state.bridge.getHostContext());
      renderCard();
      startPolling();
      if (state.convId) {
        void fetchTimeline({ force: true });
      }
    } catch (err) {
      els.title.textContent = 'MCP 连接未就绪';
      els.pinHint.textContent = err?.message || '初始化失败';
    }
  }

  init();
})();
