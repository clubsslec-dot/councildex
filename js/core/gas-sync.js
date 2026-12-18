/* Councildex GAS 同步核心：暫存先出、背景更新、樂觀寫入防回退與佇列重試 */
(function (global) {
  const DEFAULT_ENDPOINT_URL =
    "https://script.google.com/macros/s/AKfycbz6z5ii1R-yD4XC0jxO7rIwsgntyYTzscoq3B8WNe9HyiKNCYh5Fju9Imc-eoaqXhVwyg/exec";

  let endpointUrl = DEFAULT_ENDPOINT_URL;
  let isFlushingQueue = false;

  const keyMutationState = new Map();

  function getKeyState(cacheKey) {
    const key = String(cacheKey || "__default__");
    if (!keyMutationState.has(key)) {
      keyMutationState.set(key, {
        latestVersion: 0,
        inflightCount: 0,
        chain: Promise.resolve()
      });
    }
    return keyMutationState.get(key);
  }

  function hasInflightMutation(cacheKey) {
    if (cacheKey) {
      return getKeyState(cacheKey).inflightCount > 0;
    }
    for (const st of keyMutationState.values()) {
      if (st.inflightCount > 0) return true;
    }
    return false;
  }

  function configure(options = {}) {
    if (typeof options.endpointUrl === "string") {
      endpointUrl = options.endpointUrl.trim();
    }
  }

  function getEndpointUrl() {
    return endpointUrl;
  }

  function normalizeDateString(rawDate) {
    if (!rawDate) return "";
    if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
      const y = rawDate.getFullYear();
      const m = String(rawDate.getMonth() + 1).padStart(2, "0");
      const d = String(rawDate.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
    const str = String(rawDate).trim();
    if (!str) return "";
    const ymdMatch = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/.exec(str);
    if (ymdMatch) {
      const y = ymdMatch[1];
      const m = String(Number(ymdMatch[2])).padStart(2, "0");
      const d = String(Number(ymdMatch[3])).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
    return str;
  }

  function sanitizeSyncedData(cacheKey, data) {
    if (cacheKey !== "minutes_board_items" || !Array.isArray(data)) {
      return data;
    }
    return data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const createdAt = row.createdAt || row.updatedAt || "";
      const updatedAt = row.updatedAt || createdAt || "";
      return Object.assign({}, row, {
        meetingDate: normalizeDateString(row.meetingDate),
        createdAt,
        updatedAt
      });
    });
  }

  function updateStatusBadge(text, state = "cache") {
    const badge = document.querySelector("[data-sync-status]");
    if (!badge) return;
    badge.textContent = text;
    badge.dataset.syncStatus = state;
  }

  function buildUrl(action, params = {}) {
    const url = new URL(endpointUrl);
    url.searchParams.set("action", action);
    Object.keys(params).forEach((key) => {
      if (params[key] !== undefined && params[key] !== null) {
        url.searchParams.set(key, String(params[key]));
      }
    });
    return url.toString();
  }

  async function remoteFetch(action, params = {}) {
    if (!endpointUrl) {
      throw new Error("GAS_ENDPOINT_NOT_CONFIGURED");
    }
    const res = await fetch(buildUrl(action, params), {
      method: "GET",
      cache: "no-store"
    });
    if (!res.ok) {
      throw new Error(`GAS_HTTP_${res.status}`);
    }
    const json = await res.json();
    if (json && json.ok === false) {
      throw new Error(json.error || "GAS_RESPONSE_NOT_OK");
    }
    return json && Object.prototype.hasOwnProperty.call(json, "data") ? json.data : json;
  }

  async function remoteMutate(action, payload = {}) {
    if (!endpointUrl) {
      throw new Error("GAS_ENDPOINT_NOT_CONFIGURED");
    }
    const res = await fetch(endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action,
        payload
      })
    });
    if (!res.ok) {
      throw new Error(`GAS_HTTP_${res.status}`);
    }
    const json = await res.json();
    if (json && json.ok === false) {
      throw new Error(json.error || "GAS_MUTATE_FAILED");
    }
    return json && Object.prototype.hasOwnProperty.call(json, "data") ? json.data : json;
  }

  function shouldKeepExistingArray(existingData, incomingData) {
    return (
      Array.isArray(existingData) &&
      existingData.length > 0 &&
      Array.isArray(incomingData) &&
      incomingData.length === 0
    );
  }

  async function loadWithCache(options = {}) {
    const {
      cacheKey,
      action,
      params = {},
      fallbackData = null,
      onCached = null,
      onSynced = null,
      onError = null
    } = options;

    const store = global.CdxCacheStore;
    const loader = global.CdxLoadingBar;
    const cached = store ? store.read(cacheKey) : null;
    const normalizedCachedData =
      cached && cached.data !== undefined && cached.data !== null
        ? sanitizeSyncedData(cacheKey, cached.data)
        : null;
    const hasCachedData = Boolean(normalizedCachedData !== null);

    if (hasCachedData && typeof onCached === "function") {
      onCached(normalizedCachedData, Object.assign({}, cached, { data: normalizedCachedData }));
      if (!hasInflightMutation()) {
        updateStatusBadge("暫存已載入 · 背景同步中", "syncing");
      }
    } else if (fallbackData !== null && typeof onCached === "function") {
      const normalizedFallback = sanitizeSyncedData(cacheKey, fallbackData);
      onCached(normalizedFallback, { data: normalizedFallback, source: "fallback", pendingSync: false });
      if (!hasInflightMutation()) {
        updateStatusBadge("本機示範資料 · 背景同步中", "demo");
      }
    } else if (!hasInflightMutation()) {
      updateStatusBadge("載入中...", "syncing");
    }

    if (loader) loader.start();

    try {
      const rawFreshData = await remoteFetch(action, params);
      const freshData = sanitizeSyncedData(cacheKey, rawFreshData);
      const latestRecord = store ? store.read(cacheKey) : null;
      const latestLocalData =
        latestRecord && latestRecord.data !== undefined && latestRecord.data !== null
          ? sanitizeSyncedData(cacheKey, latestRecord.data)
          : hasCachedData
            ? normalizedCachedData
            : fallbackData !== null
              ? sanitizeSyncedData(cacheKey, fallbackData)
              : null;

      const effectiveData =
        freshData === null || freshData === undefined || shouldKeepExistingArray(latestLocalData, freshData)
          ? latestLocalData
          : freshData;

      const isMutationActive = hasInflightMutation(cacheKey);
      const hasPendingLocal = Boolean(latestRecord && latestRecord.pendingSync);

      if (!isMutationActive && !hasPendingLocal) {
        if (store && effectiveData !== undefined && effectiveData !== null) {
          const shouldMarkGas = effectiveData === freshData;
          store.write(cacheKey, effectiveData, {
            source: shouldMarkGas ? "gas" : cached ? cached.source || "cache" : "fallback",
            pendingSync: false
          });
        }

        if (!hasInflightMutation()) {
          updateStatusBadge("雲端已同步", "synced");
        }
        if (typeof onSynced === "function" && effectiveData !== undefined && effectiveData !== null) {
          onSynced(effectiveData);
        }
      }

      if (store && store.getQueue().length > 0 && !hasInflightMutation()) {
        flushQueue();
      }
      return effectiveData;
    } catch (err) {
      const hasLocal = hasCachedData || fallbackData !== null;
      if (!hasInflightMutation()) {
        if (err && err.message === "GAS_ENDPOINT_NOT_CONFIGURED") {
          updateStatusBadge(hasLocal ? "暫存模式（未綁定 GAS）" : "未綁定 GAS", "cache");
        } else {
          updateStatusBadge(hasLocal ? "沿用暫存（背景同步失敗）" : "同步失敗", "error");
        }
      }
      if (typeof onError === "function") {
        onError(err);
      }
      return hasCachedData ? normalizedCachedData : fallbackData;
    } finally {
      if (loader) loader.done();
    }
  }

  function mutateOptimistic(options = {}) {
    const {
      cacheKey,
      action,
      payload = {},
      applyOptimistic,
      onOptimistic = null,
      onCommitted = null,
      onQueued = null
    } = options;

    const store = global.CdxCacheStore;
    const loader = global.CdxLoadingBar;
    const keyState = getKeyState(cacheKey);
    const myVersion = ++keyState.latestVersion;
    keyState.inflightCount += 1;

    const currentRecord = store ? store.read(cacheKey) : null;
    const currentData = currentRecord ? sanitizeSyncedData(cacheKey, currentRecord.data) : null;

    const rawNextData = typeof applyOptimistic === "function"
      ? applyOptimistic(currentData, payload)
      : currentData;
    const nextData = sanitizeSyncedData(cacheKey, rawNextData);

    if (store && nextData !== undefined) {
      store.write(cacheKey, nextData, { source: "optimistic", pendingSync: true });
    }

    if (typeof onOptimistic === "function") {
      onOptimistic(nextData);
    }

    const queuedItem = store
      ? store.enqueueMutation({ cacheKey, action, payload })
      : { id: null, action, payload };

    updateStatusBadge("同步寫入中...", "pending");
    if (loader) loader.start();

    const runTask = keyState.chain.then(async () => {
      try {
        const result = await remoteMutate(action, payload);
        if (store && queuedItem.id) {
          store.dequeueMutation(queuedItem.id);
        }

        const isLatest = myVersion === keyState.latestVersion;
        if (isLatest) {
          const latestRecord = store ? store.read(cacheKey) : null;
          const latestData =
            latestRecord && latestRecord.data !== undefined
              ? sanitizeSyncedData(cacheKey, latestRecord.data)
              : nextData;

          if (store && latestData !== undefined) {
            store.write(cacheKey, latestData, { source: "gas", pendingSync: false });
          }

          if (typeof onCommitted === "function") {
            onCommitted(result, latestData);
          }
        }

        if (!hasInflightMutation()) {
          const remainingQueue = store ? store.getQueue().length : 0;
          updateStatusBadge(
            remainingQueue > 0 ? "尚有待同步項目" : "已寫入雲端",
            remainingQueue > 0 ? "pending" : "synced"
          );
        }
        return { ok: true, result, data: nextData };
      } catch (err) {
        if (!hasInflightMutation()) {
          updateStatusBadge("已存暫存 · 待重試", "pending");
        }
        if (typeof onQueued === "function") {
          onQueued(err, queuedItem, nextData);
        }
        return { ok: false, error: err, queued: queuedItem, data: nextData };
      } finally {
        keyState.inflightCount = Math.max(0, keyState.inflightCount - 1);
        if (loader) loader.done();
      }
    });

    keyState.chain = runTask.catch(() => {});
    return runTask;
  }

  async function flushQueue() {
    const store = global.CdxCacheStore;
    if (!store || !endpointUrl || isFlushingQueue || hasInflightMutation()) return;

    const queue = store.getQueue();
    if (!queue.length) return;

    isFlushingQueue = true;
    const loader = global.CdxLoadingBar;
    if (loader) loader.start();
    updateStatusBadge("補送佇列中...", "syncing");

    try {
      for (const item of queue) {
        try {
          await remoteMutate(item.action, item.payload);
          store.dequeueMutation(item.id);
        } catch (err) {
          break;
        }
      }
      const remaining = store.getQueue();
      if (!hasInflightMutation()) {
        updateStatusBadge(
          remaining.length > 0 ? "尚有待同步項目" : "雲端已同步",
          remaining.length > 0 ? "pending" : "synced"
        );
      }
    } finally {
      isFlushingQueue = false;
      if (loader) loader.done();
    }
  }

  if (typeof global.addEventListener === "function") {
    global.addEventListener("online", () => {
      flushQueue();
    });
  }

  global.CdxGasSync = {
    configure,
    getEndpointUrl,
    loadWithCache,
    mutateOptimistic,
    flushQueue
  };
})(window);
