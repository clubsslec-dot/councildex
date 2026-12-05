/* Councildex 本地暫存與待同步佇列管理 */
(function (global) {
  const PREFIX = "cdx_cache_v1_";
  const QUEUE_KEY = `${PREFIX}sync_queue`;

  function getStorage() {
    try {
      return global.localStorage;
    } catch (err) {
      return null;
    }
  }

  function makeKey(key) {
    return `${PREFIX}${String(key)}`;
  }

  function read(key) {
    const storage = getStorage();
    if (!storage) return null;

    const raw = storage.getItem(makeKey(key));
    if (!raw) return null;

    try {
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  function write(key, data, meta = {}) {
    const storage = getStorage();
    if (!storage) return null;

    const payload = {
      data,
      updatedAt: new Date().toISOString(),
      source: meta.source || "cache",
      pendingSync: Boolean(meta.pendingSync)
    };

    storage.setItem(makeKey(key), JSON.stringify(payload));
    return payload;
  }

  function remove(key) {
    const storage = getStorage();
    if (!storage) return;
    storage.removeItem(makeKey(key));
  }

  function writeQueueArray(nextQueue) {
    const storage = getStorage();
    const list = Array.isArray(nextQueue) ? nextQueue : [];
    if (storage) {
      storage.setItem(
        QUEUE_KEY,
        JSON.stringify({
          data: list,
          updatedAt: new Date().toISOString(),
          source: "queue",
          pendingSync: list.length > 0
        })
      );
    }
    return list;
  }

  function getQueue() {
    const storage = getStorage();
    if (!storage) return [];

    const raw = storage.getItem(QUEUE_KEY);
    if (!raw) return [];

    try {
      const record = JSON.parse(raw);
      return Array.isArray(record && record.data) ? record.data : [];
    } catch (err) {
      return [];
    }
  }

  function enqueueMutation(mutation) {
    const queue = getQueue();
    const item = {
      id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      retries: 0,
      ...mutation
    };
    queue.push(item);
    writeQueueArray(queue);
    return item;
  }

  function dequeueMutation(mutationId) {
    const nextQueue = getQueue().filter((item) => item.id !== mutationId);
    return writeQueueArray(nextQueue);
  }

  function clearQueue() {
    return writeQueueArray([]);
  }

  function clearAll() {
    const storage = getStorage();
    if (!storage) return;

    const keysToRemove = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => storage.removeItem(k));
  }

  global.CdxCacheStore = {
    read,
    write,
    remove,
    getQueue,
    enqueueMutation,
    dequeueMutation,
    clearQueue,
    clearAll
  };
})(window);