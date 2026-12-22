import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const HEARTBEAT_TTL_MS = 10000;
export const HEARTBEAT_PRUNE_TTL_MS = 60000;
export const PENDING_OPEN_TTL_MS = 30 * 60 * 1000;
export const MAX_PENDING_RECENT = 8;
export const SYNC_REQUEST_TTL_MS = 60000;
export const MAX_FUTURE_SKEW_MS = 5000;

const BRIDGE_LOCK_TIMEOUT_MS = 2000;
const BRIDGE_LOCK_STALE_MS = 5000;
const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isFreshTimestamp(ts, ttlMs, now = Date.now()) {
  const n = Number(ts);
  if (!Number.isFinite(n)) return false;
  const age = now - n;
  return age >= -MAX_FUTURE_SKEW_MS && age <= ttlMs;
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function atomicWriteJson(targetPath, data) {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const rand = Math.random().toString(36).slice(2, 8);
  const tmpPath = `${targetPath}.${process.pid}.${rand}.tmp`;
  const text = JSON.stringify(data, null, 2);
  try {
    await fs.writeFile(tmpPath, text, 'utf8');
    let lastErr = null;
    for (let attempt = 0; attempt <= 4; attempt += 1) {
      try {
        await fs.rename(tmpPath, targetPath);
        return;
      } catch (err) {
        lastErr = err;
        if (!RETRYABLE_FS_CODES.has(err?.code) || attempt === 4) {
          throw err;
        }
        await sleep(30 * (attempt + 1));
      }
    }
    if (lastErr) throw lastErr;
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function normalizeHeartbeatEntry(raw, fallbackClientId = '', now = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cid = String(raw.clientId || fallbackClientId || '').trim();
  if (!cid) return null;
  if (!isFreshTimestamp(raw.updatedAt, HEARTBEAT_PRUNE_TTL_MS, now)) return null;
  const pid = Number.isInteger(raw.pid) ? raw.pid : 0;
  if (pid > 0 && !isPidAlive(pid)) return null;
  return {
    pid,
    ownerId: String(raw.ownerId || ''),
    clientId: cid,
    visible: Boolean(raw.visible),
    activeConvId: String(raw.activeConvId || '').trim(),
    updatedAt: Number(raw.updatedAt),
  };
}

function normalizeHeartbeatClients(raw, now = Date.now()) {
  const clients = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clients;
  if (raw.clients && typeof raw.clients === 'object' && !Array.isArray(raw.clients)) {
    for (const [key, entry] of Object.entries(raw.clients)) {
      const norm = normalizeHeartbeatEntry(entry, key, now);
      if (norm) {
        clients[norm.clientId] = norm;
      }
    }
    return clients;
  }
  // Backward compatibility with legacy single-object heartbeat.json
  const legacy = normalizeHeartbeatEntry(raw, '', now);
  if (legacy) {
    clients[legacy.clientId] = legacy;
  }
  return clients;
}

function normalizePendingEntry(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const convId = typeof raw.conversationId === 'string' ? raw.conversationId.trim() : '';
  if (!convId) return null;
  const ts = Number(raw.requestedAt);
  if (!isFreshTimestamp(ts, PENDING_OPEN_TTL_MS, now)) return null;
  return {
    requestId: typeof raw.requestId === 'string' && raw.requestId ? raw.requestId : crypto.randomUUID(),
    conversationId: convId,
    reason: String(raw.reason || '').slice(0, 160),
    requestedAt: ts,
  };
}

function mergePendingRecent(entries = []) {
  const byConv = new Map();
  for (const item of entries) {
    if (!item || !item.conversationId) continue;
    const prev = byConv.get(item.conversationId);
    if (!prev || item.requestedAt > prev.requestedAt) {
      byConv.set(item.conversationId, item);
    }
  }
  return [...byConv.values()]
    .sort((a, b) => b.requestedAt - a.requestedAt)
    .slice(0, MAX_PENDING_RECENT);
}

function normalizePendingOpen(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: 2, latest: null, recent: [] };
  }
  if (raw.version === 2 || 'latest' in raw || 'recent' in raw) {
    const latest = normalizePendingEntry(raw.latest, now);
    const rawRecent = Array.isArray(raw.recent) ? raw.recent : [];
    const normalizedRecent = rawRecent.map((item) => normalizePendingEntry(item, now)).filter(Boolean);
    if (latest) normalizedRecent.push(latest);
    return {
      version: 2,
      latest,
      recent: mergePendingRecent(normalizedRecent),
    };
  }
  // Backward compatibility with legacy single-object pending-open.json
  const entry = normalizePendingEntry(raw, now);
  return {
    version: 2,
    latest: entry,
    recent: entry ? [entry] : [],
  };
}

export function createBridge(dataDir) {
  const bridgeDir = path.join(String(dataDir), 'bridge');
  const heartbeatPath = path.join(bridgeDir, 'heartbeat.json');
  const pendingOpenPath = path.join(bridgeDir, 'pending-open.json');
  const syncRequestPath = path.join(bridgeDir, 'sync-request.json');
  const lockPath = path.join(bridgeDir, '.bridge.lock');
  const ownerId = `${process.pid}:${crypto.randomUUID()}`;

  async function withBridgeLock(fn) {
    await fs.mkdir(bridgeDir, { recursive: true });
    const deadline = Date.now() + BRIDGE_LOCK_TIMEOUT_MS;
    const lockToken = crypto.randomUUID();
    let acquired = false;
    let attempt = 0;

    while (Date.now() <= deadline) {
      try {
        await fs.writeFile(
          lockPath,
          JSON.stringify({ token: lockToken, pid: process.pid, createdAt: Date.now() }),
          { encoding: 'utf8', flag: 'wx' }
        );
        acquired = true;
        break;
      } catch (err) {
        if (err?.code === 'EEXIST' || err?.code === 'EPERM' || err?.code === 'EACCES') {
          const st = await fs.stat(lockPath).catch(() => null);
          if (st) {
            const holder = await readJsonSafe(lockPath);
            if (holder && holder.released === true) {
              await fs.unlink(lockPath).catch(() => {});
            } else {
              const ageMs = Date.now() - st.mtimeMs;
              if (ageMs > BRIDGE_LOCK_STALE_MS) {
                const holderAlive = holder && Number.isInteger(holder.pid) ? isPidAlive(holder.pid) : false;
                if ((holder && !holderAlive) || (!holder && ageMs > 30000)) {
                  await fs.unlink(lockPath).catch(() => {});
                }
              }
            }
          }
          attempt += 1;
          await sleep(15 + (attempt % 3) * 5);
          continue;
        }
        throw err;
      }
    }

    if (!acquired) {
      throw new Error('Bridge lock acquisition timed out');
    }

    try {
      return await fn();
    } finally {
      try {
        let current = null;
        for (let readAttempt = 0; readAttempt <= 4; readAttempt += 1) {
          try {
            const raw = await fs.readFile(lockPath, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              current = parsed;
            }
            break;
          } catch (err) {
            if (err?.code === 'ENOENT') {
              current = null;
              break;
            }
            if (!RETRYABLE_FS_CODES.has(err?.code) || readAttempt === 4) {
              break;
            }
            await sleep(20 * (readAttempt + 1));
          }
        }
        if (current && current.token === lockToken) {
          let unlinked = false;
          for (let relAttempt = 0; relAttempt <= 4; relAttempt += 1) {
            try {
              await fs.unlink(lockPath);
              unlinked = true;
              break;
            } catch (err) {
              if (err?.code === 'ENOENT') {
                unlinked = true;
                break;
              }
              if (!RETRYABLE_FS_CODES.has(err?.code) || relAttempt === 4) {
                break;
              }
              await sleep(20 * (relAttempt + 1));
            }
          }
          if (!unlinked) {
            await fs.writeFile(
              lockPath,
              JSON.stringify({ token: lockToken, pid: process.pid, released: true, releasedAt: Date.now() }),
              'utf8'
            ).catch(() => {});
          }
        }
      } catch {
        // Best-effort token-guarded lock release
      }
    }
  }

  async function writeHeartbeat({ clientId, visible, activeConvId = '' }) {
    const cid = String(clientId || '').trim();
    if (!cid) throw new Error('Missing clientId');
    return withBridgeLock(async () => {
      const now = Date.now();
      const existing = await readJsonSafe(heartbeatPath);
      const clients = normalizeHeartbeatClients(existing, now);
      const entry = {
        pid: process.pid,
        ownerId,
        clientId: cid,
        visible: Boolean(visible),
        activeConvId: String(activeConvId || '').trim(),
        updatedAt: now,
      };
      clients[cid] = entry;
      await atomicWriteJson(heartbeatPath, { version: 2, clients });
      return entry;
    });
  }

  async function clearHeartbeatIfOwned() {
    return withBridgeLock(async () => {
      const now = Date.now();
      const existing = await readJsonSafe(heartbeatPath);
      if (!existing) return;
      const clients = normalizeHeartbeatClients(existing, now);
      let changed = false;
      for (const [cid, entry] of Object.entries(clients)) {
        if (entry.ownerId === ownerId) {
          clients[cid] = {
            ...entry,
            visible: false,
            updatedAt: now,
          };
          changed = true;
        }
      }
      if (!changed) return;
      try {
        await atomicWriteJson(heartbeatPath, { version: 2, clients });
      } catch {
        // Best-effort cleanup on shutdown.
      }
    }).catch(() => {});
  }

  async function getActivePanels(ttlMs = HEARTBEAT_TTL_MS) {
    const now = Date.now();
    const raw = await readJsonSafe(heartbeatPath);
    const clients = normalizeHeartbeatClients(raw, now);
    return Object.values(clients).filter(
      (entry) => entry.visible === true && isFreshTimestamp(entry.updatedAt, ttlMs, now)
    );
  }

  async function isHeartbeatActive(ttlMs = HEARTBEAT_TTL_MS) {
    const panels = await getActivePanels(ttlMs);
    return panels.length > 0;
  }

  async function isConvPanelVisible(convId, ttlMs = HEARTBEAT_TTL_MS) {
    const target = String(convId || '').trim();
    if (!target) return false;
    const panels = await getActivePanels(ttlMs);
    return panels.some((panel) => panel.activeConvId === target);
  }

  async function writePendingOpen({ conversationId, reason = '', requestedAt = Date.now() }) {
    const convId = String(conversationId || '').trim();
    if (!convId) throw new Error('Missing conversationId');
    return withBridgeLock(async () => {
      const now = Date.now();
      const existing = await readJsonSafe(pendingOpenPath);
      const normalized = normalizePendingOpen(existing, now);
      const ts = Number(requestedAt);
      const entry = {
        requestId: crypto.randomUUID(),
        conversationId: convId,
        reason: String(reason || '').slice(0, 160),
        requestedAt: Number.isFinite(ts) ? ts : now,
      };
      const recent = mergePendingRecent([entry, ...normalized.recent]);
      await atomicWriteJson(pendingOpenPath, {
        version: 2,
        latest: entry,
        recent,
      });
      return entry;
    });
  }

  async function clearPendingOpenForConv(convId, olderThanMs = Infinity) {
    const target = String(convId || '').trim();
    const cutoff = Number(olderThanMs);
    return withBridgeLock(async () => {
      const existing = await readJsonSafe(pendingOpenPath);
      if (!existing) return false;
      const now = Date.now();
      const data = normalizePendingOpen(existing, now);
      if (!data.latest) return false;
      if (target && data.latest.conversationId !== target) return false;
      if (Number.isFinite(cutoff) && data.latest.requestedAt >= cutoff) return false;

      if (data.recent.length === 0) {
        await fs.unlink(pendingOpenPath).catch((err) => {
          if (err?.code !== 'ENOENT') throw err;
        });
      } else {
        await atomicWriteJson(pendingOpenPath, {
          version: 2,
          latest: null,
          recent: data.recent,
        });
      }
      return true;
    });
  }

  async function clearPendingOpenIfOlderThan(cutoffMs, convId = '') {
    const cutoff = Number(cutoffMs);
    if (!Number.isFinite(cutoff)) return false;
    return clearPendingOpenForConv(convId, cutoff);
  }

  async function consumePendingOpenUnlocked({ dedupeConvId = '', now = Date.now() } = {}) {
    const existing = await readJsonSafe(pendingOpenPath);
    if (!existing) return null;
    const data = normalizePendingOpen(existing, now);
    if (!data.latest) {
      if (data.recent.length === 0) {
        await fs.unlink(pendingOpenPath).catch((err) => {
          if (err?.code !== 'ENOENT') throw err;
        });
      }
      return null;
    }
    const entry = data.latest;
    await atomicWriteJson(pendingOpenPath, {
      version: 2,
      latest: null,
      recent: data.recent,
    });
    const skippedSame = Boolean(dedupeConvId && dedupeConvId === entry.conversationId);
    return {
      ...entry,
      skippedSame,
      recent: data.recent,
    };
  }

  async function consumePendingOpen({ dedupeConvId = '' } = {}) {
    return withBridgeLock(() => consumePendingOpenUnlocked({ dedupeConvId, now: Date.now() }));
  }

  async function getLatestPendingOpen() {
    const raw = await readJsonSafe(pendingOpenPath);
    if (!raw) return null;
    const data = normalizePendingOpen(raw, Date.now());
    if (!data.latest) return null;
    return {
      conversationId: data.latest.conversationId,
      reason: data.latest.reason,
      requestedAt: data.latest.requestedAt,
    };
  }

  async function getRecentPendingOpens() {
    const raw = await readJsonSafe(pendingOpenPath);
    if (!raw) return [];
    const data = normalizePendingOpen(raw, Date.now());
    return data.recent.map((item) => ({
      conversationId: item.conversationId,
      reason: item.reason,
      requestedAt: item.requestedAt,
    }));
  }

  async function writeSyncRequest({
    conversationId,
    reason = 'inline_card_pin',
    requestedAt = Date.now(),
    targetClientIds = [],
  }) {
    const convId = String(conversationId || '').trim();
    if (!convId) throw new Error('Missing conversationId');
    return withBridgeLock(async () => {
      const now = Date.now();
      const ts = Number(requestedAt);
      const targets = Array.isArray(targetClientIds)
        ? [...new Set(targetClientIds.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 16)
        : [];
      const payload = {
        requestId: crypto.randomUUID(),
        conversationId: convId,
        reason: String(reason || 'inline_card_pin').slice(0, 160),
        forceSwitch: true,
        requestedAt: Number.isFinite(ts) ? ts : now,
        targetClientIds: targets,
      };
      await atomicWriteJson(syncRequestPath, payload);
      return payload;
    });
  }

  async function clearSyncRequestIfOlderThan(cutoffMs) {
    const cutoff = Number(cutoffMs);
    if (!Number.isFinite(cutoff)) return false;
    return withBridgeLock(async () => {
      const req = await readJsonSafe(syncRequestPath);
      if (!req) return false;
      const ts = Number(req.requestedAt);
      if (!Number.isFinite(ts) || ts < cutoff) {
        await fs.unlink(syncRequestPath).catch((err) => {
          if (err?.code !== 'ENOENT') throw err;
        });
        return true;
      }
      return false;
    });
  }

  async function peekValidSyncRequestUnlocked({ clientId = '', now = Date.now() } = {}) {
    const req = await readJsonSafe(syncRequestPath);
    if (!req) return null;
    const convId = typeof req.conversationId === 'string' ? req.conversationId.trim() : '';
    if (!convId || !isFreshTimestamp(req.requestedAt, SYNC_REQUEST_TTL_MS, now)) {
      await fs.unlink(syncRequestPath).catch((err) => {
        if (err?.code !== 'ENOENT') throw err;
      });
      return null;
    }
    const cid = String(clientId || '').trim();
    const targets = Array.isArray(req.targetClientIds)
      ? req.targetClientIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (targets.length > 0 && (!cid || !targets.includes(cid))) {
      return null;
    }
    return {
      requestId: String(req.requestId || ''),
      conversationId: convId,
      reason: String(req.reason || 'inline_card_pin'),
      forceSwitch: true,
      requestedAt: Number(req.requestedAt),
      targetClientIds: targets,
    };
  }

  async function consumeSyncRequestUnlocked({ clientId, dedupeConvId = '', now = Date.now() } = {}) {
    const sync = await peekValidSyncRequestUnlocked({ clientId, now });
    if (!sync) return null;
    await fs.unlink(syncRequestPath).catch((err) => {
      if (err?.code !== 'ENOENT') throw err;
    });
    const skippedSame = Boolean(dedupeConvId && dedupeConvId === sync.conversationId);
    return {
      requestId: sync.requestId,
      conversationId: sync.conversationId,
      reason: sync.reason,
      forceSwitch: true,
      requestedAt: sync.requestedAt,
      skippedSame,
    };
  }

  async function consumeSyncRequest({ clientId, dedupeConvId = '' } = {}) {
    return withBridgeLock(() => consumeSyncRequestUnlocked({ clientId, dedupeConvId, now: Date.now() }));
  }

  async function consumeHeartbeatHandoff({
    clientId,
    dedupeConvId = '',
    consumePending = false,
    consumeSync = false,
  } = {}) {
    return withBridgeLock(async () => {
      const now = Date.now();
      let pendingOpen = null;
      let syncRequest = null;

      const syncCandidate = consumeSync
        ? await peekValidSyncRequestUnlocked({ clientId, now })
        : null;
      const shouldReadPending = consumePending || Boolean(syncCandidate);
      const pendingRaw = shouldReadPending ? await readJsonSafe(pendingOpenPath) : null;
      const pendingData = pendingRaw ? normalizePendingOpen(pendingRaw, now) : null;
      const pendingLatest = pendingData?.latest || null;

      const clearSamePendingLatest = async (targetConvId, maxRequestedAt) => {
        if (
          pendingData &&
          pendingLatest &&
          pendingLatest.conversationId === targetConvId &&
          pendingLatest.requestedAt <= maxRequestedAt
        ) {
          await atomicWriteJson(pendingOpenPath, {
            version: 2,
            latest: null,
            recent: pendingData.recent,
          });
        }
      };

      if (syncCandidate && pendingLatest && consumePending && pendingLatest.requestedAt > syncCandidate.requestedAt) {
        // Newer explicit pending_open wins; clear older sync_request
        await fs.unlink(syncRequestPath).catch((err) => {
          if (err?.code !== 'ENOENT') throw err;
        });
        const consumed = await consumePendingOpenUnlocked({ dedupeConvId, now });
        if (consumed && !consumed.skippedSame) pendingOpen = consumed;
      } else if (syncCandidate) {
        const consumedSync = await consumeSyncRequestUnlocked({ clientId, dedupeConvId, now });
        if (consumedSync) {
          await clearSamePendingLatest(consumedSync.conversationId, consumedSync.requestedAt);
          if (!consumedSync.skippedSame) {
            syncRequest = consumedSync;
          }
        }
      } else if (consumePending && pendingLatest) {
        const consumed = await consumePendingOpenUnlocked({ dedupeConvId, now });
        if (consumed && !consumed.skippedSame) {
          pendingOpen = consumed;
        }
      }

      return { pendingOpen, syncRequest };
    });
  }

  return {
    writeHeartbeat,
    clearHeartbeatIfOwned,
    getActivePanels,
    isHeartbeatActive,
    isConvPanelVisible,
    writePendingOpen,
    clearPendingOpenForConv,
    clearPendingOpenIfOlderThan,
    consumePendingOpen,
    getLatestPendingOpen,
    getRecentPendingOpens,
    writeSyncRequest,
    clearSyncRequestIfOlderThan,
    consumeSyncRequest,
    consumeHeartbeatHandoff,
  };
}
