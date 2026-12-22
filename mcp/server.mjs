#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  getConversationSignatureDetails,
  getSharedDataSignature,
  isValidConvId,
  listRecentConversations,
  loadConversationSummaries,
  loadLedgers,
  loadLineage,
  parseConversationTimeline,
  readActiveConversationHint,
} from '../parser.mjs';
import { createBridge } from './bridge.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');

export const APP_URI = 'ui://agy-timeline/app.html';
export const INLINE_URI = 'ui://agy-timeline/inline.html';
export const APP_MIME_TYPE = 'text/html;profile=mcp-app';
const MAX_OPEN_RESULT_BYTES = 5120;
const MAX_REASON_CHARS = 160;
const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-03-26', '2025-06-18', '2024-11-05']);
const DEFAULT_PROTOCOL_VERSION = '2025-03-26';

function clampReason(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return trimmed.length > MAX_REASON_CHARS ? trimmed.slice(0, MAX_REASON_CHARS) : trimmed;
}

function enforceOpenResultBudget(res) {
  if (Buffer.byteLength(JSON.stringify(res), 'utf8') < MAX_OPEN_RESULT_BYTES) {
    return res;
  }
  const withoutRecent = res?.structuredContent && 'recentTargets' in res.structuredContent
    ? {
        ...res,
        structuredContent: {
          ...res.structuredContent,
          recentTargets: Array.isArray(res.structuredContent.recentTargets)
            ? res.structuredContent.recentTargets.slice(0, 2)
            : [],
        },
      }
    : res;
  if (Buffer.byteLength(JSON.stringify(withoutRecent), 'utf8') < MAX_OPEN_RESULT_BYTES) {
    return withoutRecent;
  }
  const trimmed = {
    ...withoutRecent,
    structuredContent: {
      ...withoutRecent.structuredContent,
      reason: '',
      ...(withoutRecent?.structuredContent && 'recentTargets' in withoutRecent.structuredContent
        ? { recentTargets: [] }
        : {}),
    },
  };
  if (Buffer.byteLength(JSON.stringify(trimmed), 'utf8') < MAX_OPEN_RESULT_BYTES) {
    return trimmed;
  }
  return {
    content: [{ type: 'text', text: '已触发「协作时间线」视图。' }],
    structuredContent: {
      ok: true,
      mode: String(res?.structuredContent?.mode || 'mcp-app'),
      conversationId: String(res?.structuredContent?.conversationId || '').slice(0, 64),
      openedAt: Date.now(),
    },
  };
}

function readPluginVersion() {
  for (const rel of ['plugin.json', path.join('plugin-manifest', 'plugin.json')]) {
    try {
      const raw = fs.readFileSync(path.join(PLUGIN_ROOT, rel), 'utf8');
      const parsed = JSON.parse(raw);
      if (typeof parsed.version === 'string' && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      // Try next fallback
    }
  }
  return '0.3.0';
}

export const TOOLS = [
  {
    name: 'open_timeline',
    title: '协作时间线',
    description:
      '在右侧辅助栏自动弹出或刷新纯本地只读「协作时间线」面板，实时查看主控与多路外援进度。所有参数均可选；收到系统提醒或用户想查看时间线时直接调用即可。',
    inputSchema: {
      type: 'object',
      properties: {
        conversationId: {
          type: 'string',
          description: '可选：要锁定展示的对话 ID；省略时自动沿用冷启动交接或最近活跃会话',
        },
        reason: {
          type: 'string',
          description: '可选：触发原因标记（如 go_command、branch:并发子代理、user_request）',
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '协作时间线' },
          { type: 'global', title: '协作时间线' },
        ],
      },
    },
  },
  {
    name: 'show_timeline_card',
    title: '协作进度卡片',
    description:
      '在聊天区直接渲染当前对话的轻量实时协作进度卡（锁定传入 conversationId，自动增量刷新并支持一键同步至右侧大屏）。仅在即将停手等待的边界（如刚派出后台任务/子代理等待唤醒，或用户执行 /tl）时单独调用（最多与 open_timeline 并行，严禁同批夹带其他工具），勿在连续工具步骤中途夹带，调用返回后简短一句收尾并停止继续调用工具以防卡片被折进折叠条。',
    inputSchema: {
      type: 'object',
      properties: {
        conversationId: {
          type: 'string',
          description: '要锁定展示的对话 ID；省略时自动回退至最近交接或活跃对话',
        },
        reason: {
          type: 'string',
          description: '可选：触发原因标记（如 async_yield:后台任务、async_yield:并发子代理、user_request）',
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: INLINE_URI,
      },
    },
  },
  {
    name: 'app_health',
    title: '时间线服务状态',
    description: 'App internal: inspect local MCP timeline service availability.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'app_list_conversations',
    title: '列出最近对话',
    description: 'App internal: list recent Antigravity conversations and active hint.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer' },
        current: { type: 'string' },
      },
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'app_get_timeline',
    title: '获取对话时间线',
    description: 'App internal: parse and return timeline JSON for a conversation with ETag support.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        ai: { type: 'boolean' },
        ifNoneMatch: { type: 'string' },
      },
      required: ['id'],
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'app_heartbeat',
    title: '同步面板心跳',
    description: 'App internal: report aux-pane visibility heartbeat and consume pending/sync handoff.',
    inputSchema: {
      type: 'object',
      properties: {
        clientId: { type: 'string' },
        visible: { type: 'boolean' },
        activeConvId: { type: 'string' },
        consumePending: { type: 'boolean' },
        consumeSync: { type: 'boolean' },
      },
      required: ['clientId', 'visible'],
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'app_pin_open',
    title: '置顶并同步至右侧大屏',
    description: 'App internal: pin conversation in pending-open queue and request active side-pane sync.',
    inputSchema: {
      type: 'object',
      properties: {
        conversationId: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['conversationId'],
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
];

function parseArgs(argv) {
  let dataDir = '';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--data_dir=')) {
      dataDir = arg.slice('--data_dir='.length);
    } else if (arg === '--data_dir' && argv[i + 1]) {
      dataDir = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
    } else if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[i + 1];
      i += 1;
    }
  }
  return { dataDir: String(dataDir || '').trim() };
}

function resolveDataDir(cliDataDir) {
  if (cliDataDir) return cliDataDir;
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  return path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-timeline');
}

function errorResult(message, extraStructured = {}) {
  return {
    content: [{ type: 'text', text: String(message || 'Error') }],
    structuredContent: { ok: false, error: String(message || 'Error'), ...extraStructured },
    isError: true,
  };
}

async function startServer() {
  const { dataDir: cliDataDir } = parseArgs(process.argv.slice(2));
  const DATA_DIR = resolveDataDir(cliDataDir);
  // Set PLUGIN_DATA before dynamically importing summarizer.mjs so summary-cache.json resolves to DATA_DIR.
  process.env.PLUGIN_DATA = DATA_DIR;

  const { defaultSummarizer } = await import('../summarizer.mjs');
  const bridge = createBridge(DATA_DIR);

  const SERVER_INFO = {
    name: 'agy-timeline',
    version: readPluginVersion(),
  };

  const activeHintPath = path.join(DATA_DIR, 'active-conv.json');
  const brainDirOverride = String(process.env.AGY_TIMELINE_BRAIN_DIR || '').trim();
  const lineagePathOverride = String(process.env.AGY_TIMELINE_LINEAGE_PATH || '').trim();
  const apiDataDirOverride = String(process.env.AGY_TIMELINE_API_DATA_DIR || '').trim();
  const summariesDbPathOverride = String(process.env.AGY_TIMELINE_SUMMARIES_DB_PATH || '').trim();

  const parserOpts = {
    ...(brainDirOverride ? { brainDir: brainDirOverride } : {}),
    ...(lineagePathOverride ? { lineagePath: lineagePathOverride } : {}),
    ...(apiDataDirOverride ? { apiDataDir: apiDataDirOverride } : {}),
    ...(summariesDbPathOverride ? { summariesDbPath: summariesDbPathOverride } : {}),
  };

  let cacheState = {
    sharedSig: '',
    lineage: null,
    ledgers: null,
    summaries: null,
  };

  function getCachedSharedData(expectedSig = null) {
    const sharedSig = expectedSig || getSharedDataSignature(parserOpts);
    if (cacheState.sharedSig !== sharedSig || !cacheState.lineage || !cacheState.ledgers || !cacheState.summaries) {
      cacheState = {
        sharedSig,
        lineage: loadLineage(lineagePathOverride || undefined),
        ledgers: loadLedgers(apiDataDirOverride || undefined),
        summaries: loadConversationSummaries(summariesDbPathOverride || undefined),
      };
    }
    return cacheState;
  }

  const RESOURCE_CATALOG = [
    {
      uri: APP_URI,
      name: '协作时间线界面',
      description: 'AGY Timeline 纯本地只读多路 AI 协作时间线面板',
      mimeType: APP_MIME_TYPE,
      envVar: 'AGY_TIMELINE_APP_HTML',
      distFile: 'app.html',
      prefersBorder: false,
    },
    {
      uri: INLINE_URI,
      name: '协作时间线内嵌进度卡',
      description: 'AGY Timeline 聊天区轻量实时协作进度卡',
      mimeType: APP_MIME_TYPE,
      envVar: 'AGY_TIMELINE_INLINE_HTML',
      distFile: 'inline.html',
      prefersBorder: true,
    },
  ];
  const RESOURCE_MAP = new Map(RESOURCE_CATALOG.map((r) => [r.uri, r]));
  const htmlCache = new Map();

  function readResourceHtml(resource) {
    const overridePath = String(process.env[resource.envVar] || '').trim();
    const targetPath = overridePath || path.join(PLUGIN_ROOT, 'dist', resource.distFile);
    const stat = fs.statSync(targetPath);
    const cached = htmlCache.get(targetPath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.text;
    }
    const text = fs.readFileSync(targetPath, 'utf8');
    htmlCache.set(targetPath, { mtimeMs: stat.mtimeMs, size: stat.size, text });
    return text;
  }

  function readFreshActiveHint() {
    const rawHint = readActiveConversationHint(activeHintPath);
    if (!rawHint) return null;
    const ageMs = Date.now() - rawHint.updatedAt;
    if (ageMs >= 0 && ageMs <= 30 * 60 * 1000) {
      return rawHint;
    }
    return null;
  }

  async function handleOpenTimeline(args = {}) {
    const rawConvId = args?.conversationId;
    const hasExplicitConvId = rawConvId !== undefined && rawConvId !== null && String(rawConvId).trim() !== '';
    const reason = clampReason(args?.reason);

    if (hasExplicitConvId) {
      const convId = String(rawConvId).trim();
      if (!isValidConvId(convId)) {
        return errorResult('Invalid conversationId');
      }
      const actionAt = Date.now();
      const wasConvVisible = await bridge.isConvPanelVisible(convId).catch(() => false);
      const anyPanelOpen = wasConvVisible || (await bridge.isHeartbeatActive().catch(() => false));
      let pendingSaved = true;
      if (wasConvVisible) {
        await bridge.clearPendingOpenForConv(convId, actionAt).catch((err) => {
          process.stderr.write(`[agy-timeline-mcp] Failed to clear stale pending-open: ${err?.message || err}\n`);
        });
      } else {
        try {
          await bridge.writePendingOpen({ conversationId: convId, reason, requestedAt: actionAt });
        } catch (err) {
          pendingSaved = false;
          process.stderr.write(`[agy-timeline-mcp] Failed to write pending-open: ${err?.message || err}\n`);
        }
      }
      await bridge.clearSyncRequestIfOlderThan(actionAt).catch(() => {});
      const text = wasConvVisible
        ? '已在右侧「协作时间线」锁定并刷新当前对话。'
        : !pendingSaved
          ? '已准备右侧「协作时间线」面板打开当前对话，但冷启动交接队列写入失败；如未自动切出，请点聊天区进度卡「同步至右侧大屏」或右侧「+ → 协作时间线」后从列表选择。'
          : anyPanelOpen
            ? '右侧「协作时间线」正在查看其他对话，已将本对话写入 30 分钟交接队列（未强行抢切）；可点聊天区进度卡「同步至右侧大屏」或在右侧面板下拉框切换。'
            : '已将当前对话写入 30 分钟交接队列并触发右侧「协作时间线」面板（若宿主因已有其他标签页未自动切出，可点聊天区进度卡「同步至右侧大屏」或右侧「+ → 协作时间线」）。';
      return enforceOpenResultBudget({
        content: [{ type: 'text', text }],
        structuredContent: {
          ok: true,
          mode: 'mcp-app',
          conversationId: convId,
          reason,
          source: 'explicit',
          panelVisible: wasConvVisible,
          anyPanelOpen,
          pendingSaved,
          openedAt: actionAt,
          aiAvailable: defaultSummarizer.isAvailable(),
        },
      });
    }

    let targetConvId = '';
    let resolvedSource = 'default';
    let resolvedReason = reason;
    let pending = null;
    try {
      pending = await bridge.consumePendingOpen();
    } catch (err) {
      process.stderr.write(`[agy-timeline-mcp] Failed to consume pending-open: ${err?.message || err}\n`);
      return errorResult('读取冷启动交接文件失败，请稍后重试。');
    }
    if (pending && isValidConvId(pending.conversationId)) {
      targetConvId = pending.conversationId;
      resolvedSource = 'pending_open';
      if (!resolvedReason && pending.reason) resolvedReason = clampReason(pending.reason);
    } else {
      const hint = readFreshActiveHint();
      if (hint && isValidConvId(hint.id)) {
        targetConvId = hint.id;
        resolvedSource = 'active_hint';
      }
    }

    const rawRecent = pending?.recent || (await bridge.getRecentPendingOpens().catch(() => []));
    const recentTargets = rawRecent
      .filter((it) => it && isValidConvId(it.conversationId))
      .slice(0, 8)
      .map((it) => ({
        conversationId: it.conversationId,
        reason: clampReason(it.reason || ''),
        requestedAt: Number(it.requestedAt) || 0,
      }));

    return enforceOpenResultBudget({
      content: [
        {
          type: 'text',
          text: targetConvId ? '已打开「协作时间线」并定位到目标对话。' : '已打开「协作时间线」。',
        },
      ],
      structuredContent: {
        ok: true,
        mode: 'mcp-app',
        conversationId: targetConvId,
        reason: resolvedReason,
        source: resolvedSource,
        recentTargets,
        openedAt: Date.now(),
        aiAvailable: defaultSummarizer.isAvailable(),
      },
    });
  }

  async function handleShowTimelineCard(args = {}) {
    const rawConvId = args?.conversationId;
    const hasExplicitConvId = rawConvId !== undefined && rawConvId !== null && String(rawConvId).trim() !== '';
    let convId = '';
    if (hasExplicitConvId) {
      convId = String(rawConvId).trim();
      if (!isValidConvId(convId)) {
        return errorResult('Invalid conversationId');
      }
    } else {
      const latestPending = await bridge.getLatestPendingOpen().catch(() => null);
      if (latestPending && isValidConvId(latestPending.conversationId)) {
        convId = latestPending.conversationId;
      } else {
        const hint = readFreshActiveHint();
        if (hint && isValidConvId(hint.id)) {
          convId = hint.id;
        }
      }
    }
    const reason = clampReason(args?.reason);
    const panelVisible = convId ? await bridge.isConvPanelVisible(convId).catch(() => false) : false;
    let title = '';
    if (convId && isValidConvId(convId)) {
      try {
        const shared = getCachedSharedData();
        title = String(
          shared?.summaries?.get(convId)?.title ||
            shared?.lineage?.entries?.[convId]?.title ||
            ''
        ).trim();
      } catch {
        // Ignore lightweight title lookup error
      }
    }
    return enforceOpenResultBudget({
      content: [
        {
          type: 'text',
          text: convId
            ? '已在聊天区渲染当前对话的实时协作进度卡。'
            : '已在聊天区渲染协作进度卡（未指定对话 ID）。',
        },
      ],
      structuredContent: {
        ok: true,
        mode: 'mcp-app-inline',
        conversationId: convId,
        title,
        reason,
        panelVisible,
        openedAt: Date.now(),
      },
    });
  }

  function handleAppHealth() {
    const payload = {
      ok: true,
      service: 'agy-timeline',
      mode: 'mcp-app-readonly',
      version: SERVER_INFO.version,
      aiAvailable: defaultSummarizer.isAvailable(),
    };
    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true }) }],
      structuredContent: payload,
    };
  }

  async function handleAppListConversations(args = {}) {
    const rawLimit = Number.parseInt(String(args?.limit ?? '35'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(80, Math.max(5, rawLimit)) : 35;
    const rawCurrent = typeof args?.current === 'string' ? args.current.trim() : '';
    const includeConvId = isValidConvId(rawCurrent) ? rawCurrent : '';
    const shared = getCachedSharedData();
    const items = listRecentConversations(limit, {
      ...parserOpts,
      lineage: shared.lineage,
      summaries: shared.summaries,
      includeConvId,
    });
    const activeHint = readFreshActiveHint();
    const recentPendingOpens = await bridge.getRecentPendingOpens().catch(() => []);
    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true, count: items.length }) }],
      structuredContent: {
        conversations: items,
        activeHint,
        recentPendingOpens,
      },
    };
  }

  function handleAppGetTimeline(args = {}) {
    const convId = typeof args?.id === 'string' ? args.id.trim() : '';
    if (!isValidConvId(convId)) {
      return errorResult('Invalid conversation id', { status: 400 });
    }
    const sig = getConversationSignatureDetails(convId, parserOpts);
    if (!sig) {
      return errorResult('Timeline not found', { status: 404 });
    }
    const aiArg = args?.ai;
    const enableAi = aiArg !== false && aiArg !== 0 && aiArg !== '0' && aiArg !== 'false';
    const cacheRev = enableAi ? defaultSummarizer.getConvCacheRev(convId) : 0;
    const etag = `W/"${sig.hash}-ai${enableAi ? 1 : 0}-r${cacheRev}"`;

    const ifNoneMatch = typeof args?.ifNoneMatch === 'string' ? args.ifNoneMatch.trim() : '';
    if (ifNoneMatch && ifNoneMatch === etag) {
      return {
        content: [{ type: 'text', text: '{"notModified":true}' }],
        structuredContent: {
          notModified: true,
          etag,
        },
      };
    }

    const shared = getCachedSharedData(sig.sharedSig);
    const timeline = parseConversationTimeline(convId, {
      ...parserOpts,
      lineage: shared.lineage,
      ledgers: shared.ledgers,
      summaries: shared.summaries,
    });
    defaultSummarizer.applyAndEnqueue(convId, timeline, { enableAi });
    return {
      content: [{ type: 'text', text: '{"ok":true}' }],
      structuredContent: {
        notModified: false,
        etag,
        timeline,
      },
    };
  }

  async function handleAppPinOpen(args = {}) {
    const convId = typeof args?.conversationId === 'string' ? args.conversationId.trim() : '';
    if (!isValidConvId(convId)) {
      return errorResult('Invalid conversationId', { status: 400 });
    }
    const reason = clampReason(args?.reason || 'inline_card_pin') || 'inline_card_pin';
    const actionAt = Date.now();
    const activePanels = await bridge.getActivePanels().catch(() => []);
    const panelOpen = activePanels.length > 0;
    const alreadyShowing = activePanels.some((p) => p.activeConvId === convId);
    await bridge.writePendingOpen({ conversationId: convId, reason, requestedAt: actionAt });
    if (panelOpen) {
      await bridge.writeSyncRequest({
        conversationId: convId,
        reason,
        requestedAt: actionAt,
        targetClientIds: activePanels.map((p) => p.clientId),
      });
    } else {
      await bridge.clearSyncRequestIfOlderThan(actionAt).catch(() => {});
    }
    const text = alreadyShowing
      ? '右侧面板已在展示该对话'
      : panelOpen
        ? '已发送同步指令至右侧「协作时间线」大屏'
        : '已置顶为交接目标，打开右侧「协作时间线」即可锁定展示';
    return {
      content: [{ type: 'text', text }],
      structuredContent: {
        ok: true,
        conversationId: convId,
        panelOpen,
        alreadyShowing,
        requestedAt: actionAt,
      },
    };
  }

  async function handleAppHeartbeat(args = {}) {
    const clientId = typeof args?.clientId === 'string' ? args.clientId.trim() : '';
    if (!clientId) {
      return errorResult('Missing clientId', { status: 400 });
    }
    const visible = Boolean(args?.visible);
    const activeConvId = typeof args?.activeConvId === 'string' ? args.activeConvId.trim() : '';
    await bridge.writeHeartbeat({ clientId, visible, activeConvId });
    let pendingOpen = null;
    let syncRequest = null;
    if (visible && (args?.consumePending === true || args?.consumeSync === true)) {
      const handoff = await bridge.consumeHeartbeatHandoff({
        clientId,
        dedupeConvId: activeConvId,
        consumePending: args?.consumePending === true,
        consumeSync: args?.consumeSync === true,
      });
      pendingOpen = handoff.pendingOpen;
      syncRequest = handoff.syncRequest;
    }
    return {
      content: [{ type: 'text', text: '{"ok":true}' }],
      structuredContent: {
        ok: true,
        pendingOpen,
        syncRequest,
      },
    };
  }

  async function handleToolCall(toolName, toolArgs) {
    if (toolName === 'open_timeline') return handleOpenTimeline(toolArgs);
    if (toolName === 'show_timeline_card') return handleShowTimelineCard(toolArgs);
    if (toolName === 'app_health') return handleAppHealth();
    if (toolName === 'app_list_conversations') return handleAppListConversations(toolArgs);
    if (toolName === 'app_get_timeline') return handleAppGetTimeline(toolArgs);
    if (toolName === 'app_heartbeat') return handleAppHeartbeat(toolArgs);
    if (toolName === 'app_pin_open') return handleAppPinOpen(toolArgs);
    return errorResult(`Unknown tool: ${toolName}`);
  }

  let stdoutNeedsDrain = false;
  process.stdout.on('drain', () => {
    stdoutNeedsDrain = false;
  });

  function writeJsonLine(obj) {
    if (process.stdout.destroyed || !process.stdout.writable) return;
    try {
      if (!process.stdout.write(`${JSON.stringify(obj)}\n`)) {
        stdoutNeedsDrain = true;
      }
    } catch {
      // Ignore write failure on closing pipe.
    }
  }

  function sendResponse(id, result) {
    writeJsonLine({ jsonrpc: '2.0', id, result });
  }

  function sendError(id, code, message) {
    writeJsonLine({ jsonrpc: '2.0', id, error: { code, message } });
  }

  function isValidRpcId(id) {
    return id === null || typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      sendError(null, -32600, 'Invalid Request');
      return;
    }
    const hasIdProp = Object.prototype.hasOwnProperty.call(msg, 'id');
    if (hasIdProp && !isValidRpcId(msg.id)) {
      sendError(null, -32600, 'Invalid Request');
      return;
    }
    const { id, method, params, jsonrpc } = msg;
    if (jsonrpc !== '2.0' || typeof method !== 'string' || !method) {
      sendError(hasIdProp ? id : null, -32600, 'Invalid Request');
      return;
    }
    if (Object.prototype.hasOwnProperty.call(msg, 'params') && params !== undefined) {
      if (params === null || typeof params !== 'object' || Array.isArray(params)) {
        sendError(hasIdProp ? id : null, -32600, 'Invalid Request');
        return;
      }
    }

    if (!hasIdProp) {
      return;
    }

    try {
      if (method === 'initialize') {
        const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion.trim() : '';
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
          ? requested
          : DEFAULT_PROTOCOL_VERSION;
        sendResponse(id, {
          protocolVersion,
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: SERVER_INFO,
        });
        return;
      }

      if (method === 'ping') {
        sendResponse(id, {});
        return;
      }

      if (method === 'tools/list') {
        sendResponse(id, { tools: TOOLS });
        return;
      }

      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        const result = await handleToolCall(toolName, toolArgs);
        sendResponse(id, result);
        return;
      }

      if (method === 'resources/list') {
        sendResponse(id, {
          resources: RESOURCE_CATALOG.map((r) => ({
            uri: r.uri,
            name: r.name,
            description: r.description,
            mimeType: r.mimeType,
            _meta: {
              ui: {
                prefersBorder: r.prefersBorder,
              },
            },
          })),
        });
        return;
      }

      if (method === 'resources/read') {
        const uri = params?.uri;
        const resource = RESOURCE_MAP.get(uri);
        if (!resource) {
          sendError(id, -32602, `Resource not found: ${uri}`);
          return;
        }
        sendResponse(id, {
          contents: [
            {
              uri: resource.uri,
              mimeType: resource.mimeType,
              text: readResourceHtml(resource),
              _meta: {
                ui: {
                  prefersBorder: resource.prefersBorder,
                },
              },
            },
          ],
        });
        return;
      }

      sendError(id, -32601, `Method not found: ${method}`);
    } catch (err) {
      if (method === 'tools/call') {
        sendResponse(id, errorResult(err instanceof Error ? err.message : String(err)));
        return;
      }
      sendError(id, -32603, err instanceof Error ? err.message : String(err));
    }
  }

  let shuttingDown = false;
  let flushScheduled = false;
  let eofReceived = false;
  let inFlightCount = 0;

  async function exitCleanly(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    await bridge.clearHeartbeatIfOwned().catch(() => {});
    process.exit(code);
  }

  function maybeExitAfterDrain() {
    if (!eofReceived || inFlightCount > 0 || shuttingDown) return;
    const needsFlush =
      !process.stdout.destroyed &&
      process.stdout.writable &&
      (stdoutNeedsDrain || process.stdout.writableLength > 0);
    if (!needsFlush) {
      void exitCleanly(0);
      return;
    }
    if (flushScheduled) return;
    flushScheduled = true;
    const done = () => {
      clearTimeout(flushTimer);
      void exitCleanly(0);
    };
    const flushTimer = setTimeout(done, 1500);
    flushTimer.unref?.();
    process.stdout.once('drain', done);
    process.stdout.once('close', done);
    process.stdout.once('error', done);
  }

  process.on('SIGINT', () => {
    void exitCleanly(0);
  });
  process.on('SIGTERM', () => {
    void exitCleanly(0);
  });
  process.stdout.on('error', (err) => {
    if (err && err.code === 'EPIPE') {
      void exitCleanly(0);
    }
  });

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('close', () => {
    eofReceived = true;
    if (inFlightCount === 0) {
      maybeExitAfterDrain();
      return;
    }
    const drainTimer = setTimeout(() => {
      void exitCleanly(0);
    }, 5000);
    drainTimer.unref?.();
  });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      process.stderr.write(`[agy-timeline-mcp] Invalid JSON-RPC input: ${err}\n`);
      sendError(null, -32700, 'Parse error');
      return;
    }
    inFlightCount += 1;
    handleMessage(parsed)
      .catch((err) => {
        process.stderr.write(
          `[agy-timeline-mcp] Unhandled message error: ${err instanceof Error ? err.stack : String(err)}\n`,
        );
      })
      .finally(() => {
        inFlightCount -= 1;
        maybeExitAfterDrain();
      });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    process.stderr.write(`[agy-timeline-mcp] Startup failed: ${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
}
