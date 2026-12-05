/* Councildex GAS 同步核心：暫存先出、背景更新、樂觀寫入與佇列重試 */
(function (global) {
  const DEFAULT_ENDPOINT_URL =
    "https://script.google.com/macros/s/AKfycbwSM93F_kgCCtMhK1nIiIMZd-4QSwOiWLHY1EF0HYxLMDeeHQ258htc6935NJNMsdSiqA/exec";

  let endpointUrl = DEFAULT_ENDPOINT_URL;
  let isFlushingQueue = false;

  function configure(options = {}) {
    if (typeof options.endpointUrl === "string") {
      endpointUrl = options.endpointUrl.trim();
    }
  }

  function getEndpointUrl() {
    return endpointUrl;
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

  /**
   * Stale-While-Revalidate：
   * 1. 先從暫存讀取並立即呼叫 onCached(cachedRecord)
   * 2. 啟動抬頭底緣進度條，背景向 GAS 抓最新資料
   * 3. 成功後寫入暫存並呼叫 onSynced(freshData)
   */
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

    if (cached && cached.data !== undefined && typeof onCached === "function") {
      onCached(cached.data, cached);
      updateStatusBadge("暫存已載入 · 同步中", "syncing");
    } else if (fallbackData !== null && typeof onCached === "function") {
      onCached(fallbackData, { data: fallbackData, source: "fallback", pendingSync: false });
      updateStatusBadge("本機示範資料", "demo");
    } else {
      updateStatusBadge("載入中...", "syncing");
    }

    if (loader) loader.start();

    try {
      const freshData = await remoteFetch(action, params);
      if (store) {
        store.write(cacheKey, freshData, { source: "gas", pendingSync: false });
      }
      updateStatusBadge("雲端已同步", "synced");
      if (typeof onSynced === "function") {
        onSynced(freshData);
      }
      if (store && store.getQueue().length > 0) {
        flushQueue();
      }
      return freshData;
    } catch (err) {
      const hasLocal = Boolean(cached && cached.data !== undefined) || fallbackData !== null;
      if (err && err.message === "GAS_ENDPOINT_NOT_CONFIGURED") {
        updateStatusBadge(hasLocal ? "暫存模式（未綁定 GAS）" : "未綁定 GAS", "cache");
      } else {
        updateStatusBadge(hasLocal ? "沿用暫存（同步失敗）" : "同步失敗", "error");
      }
      if (typeof onError === "function") {
        onError(err);
      }
      return cached ? cached.data : fallbackData;
    } finally {
      if (loader) loader.done();
    }
  }

  /**
   * 樂觀寫入：
   * 1. 立即更新本地暫存並觸發 onOptimistic(nextData)
   * 2. 將變更放入待同步佇列，嘗試送往 GAS
   * 3. 成功則移出佇列；失敗則保留佇列供後續重試
   */
  async function mutateOptimistic(options = {}) {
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
    const currentRecord = store ? store.read(cacheKey) : null;
    const currentData = currentRecord ? currentRecord.data : null;

    const nextData = typeof applyOptimistic === "function"
      ? applyOptimistic(currentData, payload)
      : currentData;

    if (store && nextData !== undefined) {
      store.write(cacheKey, nextData, { source: "optimistic", pendingSync: true });
    }

    if (typeof onOptimistic === "function") {
      onOptimistic(nextData);
    }

    const queuedItem = store
      ? store.enqueueMutation({ cacheKey, action, payload })
      : { id: null, action, payload };

    updateStatusBadge("待同步寫入", "pending");
    if (loader) loader.start();

    try {
      const result = await remoteMutate(action, payload);
      if (store && queuedItem.id) {
        store.dequeueMutation(queuedItem.id);
      }
      if (store && nextData !== undefined) {
        store.write(cacheKey, nextData, { source: "gas", pendingSync: false });
      }
      updateStatusBadge("已寫入雲端", "synced");
      if (typeof onCommitted === "function") {
        onCommitted(result, nextData);
      }
      return { ok: true, result, data: nextData };
    } catch (err) {
      updateStatusBadge("已存暫存 · 待重試", "pending");
      if (typeof onQueued === "function") {
        onQueued(err, queuedItem, nextData);
      }
      return { ok: false, error: err, queued: queuedItem, data: nextData };
    } finally {
      if (loader) loader.done();
    }
  }

  async function flushQueue() {
    const store = global.CdxCacheStore;
    if (!store || !endpointUrl || isFlushingQueue) return;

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
      updateStatusBadge(
        remaining.length > 0 ? "尚有待同步項目" : "雲端已同步",
        remaining.length > 0 ? "pending" : "synced"
      );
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