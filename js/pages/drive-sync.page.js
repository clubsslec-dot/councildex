/* 雲端同步與檔案總管頁邏輯 */
(async function () {
  const DRIVE_CACHE_KEY = "council_drive_links";
  const DEFAULT_CATEGORIES = ["大會", "常務委員會"];
  const FW_SPACE = "\u3000";
  const HW_SPACE = "\u0020";

  const DEFAULT_DRIVE_LINKS = [
    {
      id: "drv-01",
      name: `第${HW_SPACE}114${HW_SPACE}學年度大會會議紀錄與議程資料夾`,
      category: "大會",
      url: "https://drive.google.com/"
    },
    {
      id: "drv-02",
      name: `第${HW_SPACE}114${HW_SPACE}學年度常務委員會決議與附件資料夾`,
      category: "常務委員會",
      url: "https://drive.google.com/"
    }
  ];

  let driveLinks = [];

  try {
    if (window.CdxLayoutLoader && typeof window.CdxLayoutLoader.loadHeader === "function") {
      await window.CdxLayoutLoader.loadHeader("#header-mount", "../html/components/header.html");
    }
  } catch (err) {
    console.error("載入抬頭時發生錯誤:", err);
  }

  function cleanFwText(val) {
    return String(val ?? "")
      .replace(/[\u0020\t]+/g, FW_SPACE)
      .replace(/\u3000+/g, FW_SPACE)
      .trim();
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getCategoryOptions() {
    const set = new Set(DEFAULT_CATEGORIES);
    if (window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getCategories === "function") {
      window.CdxMeetingTypes.getCategories({ includeInactive: true }).forEach((cat) => {
        if (cat && cat.label) set.add(cleanFwText(cat.label));
      });
    }
    driveLinks.forEach((entry) => {
      if (entry && entry.category) set.add(cleanFwText(entry.category));
    });
    return Array.from(set).filter(Boolean);
  }

  function populateCategorySelect() {
    const select = document.querySelector('[data-drive-form] select[name="category"]');
    if (!select) return;
    const prev = select.value;
    const options = getCategoryOptions();
    select.innerHTML = options
      .map(
        (c) =>
          `<option value="${escapeHtml(c)}" ${c === prev ? "selected" : ""}>${escapeHtml(c)}</option>`
      )
      .join("");
  }

  function setLastLog(message) {
    const logEl = document.querySelector("[data-last-log]");
    const timeEl = document.querySelector("[data-last-time]");
    if (logEl) logEl.textContent = message;
    if (timeEl) timeEl.textContent = new Date().toLocaleTimeString("zh-Hant");
  }

  function renderStatusAndQueue() {
    const endpointUrl =
      window.CdxGasSync && typeof window.CdxGasSync.getEndpointUrl === "function"
        ? window.CdxGasSync.getEndpointUrl()
        : "";
    const queue =
      window.CdxCacheStore && typeof window.CdxCacheStore.getQueue === "function"
        ? window.CdxCacheStore.getQueue()
        : [];

    const statusEl = document.querySelector("[data-endpoint-status]");
    const urlEl = document.querySelector("[data-endpoint-url]");
    const countEl = document.querySelector("[data-queue-count]");
    const badgeEl = document.querySelector("[data-queue-badge]");
    const listEl = document.querySelector("[data-queue-list]");

    if (statusEl) {
      statusEl.textContent = endpointUrl ? "已綁定 GAS 端點" : "尚未設定端點";
    }
    if (urlEl) {
      urlEl.textContent = endpointUrl || "請於 js/core/gas-sync.js 設定 Web App 網址";
    }
    if (countEl) {
      countEl.textContent = String(queue.length);
    }
    if (badgeEl) {
      badgeEl.textContent = `${queue.length}${HW_SPACE}筆`;
    }

    if (listEl) {
      if (!queue.length) {
        listEl.innerHTML = `<div class="cdx-empty-note">目前沒有待補送的變更項目</div>`;
      } else {
        listEl.innerHTML = queue
          .map(
            (item) => `
              <div class="cdx-queue-item">
                <div class="cdx-queue-top">
                  <span class="cdx-queue-action">${escapeHtml(item.action || "未知動作")}</span>
                  <span class="cdx-panel-badge">${escapeHtml(item.cacheKey || "一般")}</span>
                </div>
                <div class="cdx-queue-meta">${escapeHtml(JSON.stringify(item.payload || {}))}</div>
              </div>
            `
          )
          .join("");
      }
    }
  }

  function renderDriveLinks() {
    const listEl = document.querySelector("[data-drive-list]");
    populateCategorySelect();
    if (!listEl) return;

    if (!driveLinks.length) {
      listEl.innerHTML = `<div class="cdx-empty-note">尚未建立雲端硬碟檔案或資料夾連結</div>`;
      return;
    }

    listEl.innerHTML = driveLinks
      .map(
        (entry) => `
          <div class="cdx-drive-item">
            <div class="cdx-drive-top">
              <span class="cdx-drive-name">${escapeHtml(entry.name)}</span>
              <span class="cdx-drive-tag">${escapeHtml(entry.category || "大會")}</span>
            </div>
            <div class="cdx-drive-meta">${escapeHtml(entry.url)}</div>
            <a class="cdx-drive-link" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer">
              <span>開啟雲端連結</span>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                <polyline points="15 3 21 3 21 9"></polyline>
                <line x1="10" y1="14" x2="21" y2="3"></line>
              </svg>
            </a>
          </div>
        `
      )
      .join("");
  }

  function loadDriveLinks() {
    if (window.CdxCacheStore && typeof window.CdxCacheStore.read === "function") {
      const cached = window.CdxCacheStore.read(DRIVE_CACHE_KEY);
      if (cached && Array.isArray(cached.data) && cached.data.length > 0) {
        driveLinks = cached.data;
        renderDriveLinks();
        return;
      }
    }
    driveLinks = DEFAULT_DRIVE_LINKS.slice();
    if (window.CdxCacheStore && typeof window.CdxCacheStore.write === "function") {
      window.CdxCacheStore.write(DRIVE_CACHE_KEY, driveLinks, { source: "default", pendingSync: false });
    }
    renderDriveLinks();
  }

  function bindEvents() {
    const pingBtn = document.querySelector('[data-action="test-ping"]');
    const flushBtn = document.querySelector('[data-action="flush-queue"]');
    const clearBtn = document.querySelector('[data-action="clear-cache"]');
    const addLinkBtn = document.querySelector('[data-action="add-drive-link"]');
    const cancelLinkBtn = document.querySelector('[data-action="cancel-drive-link"]');
    const driveForm = document.querySelector("[data-drive-form]");

    if (typeof window.addEventListener === "function") {
      window.addEventListener("cdx:meeting-types-changed", () => {
        populateCategorySelect();
      });

      window.addEventListener("online", () => {
        renderStatusAndQueue();
      });
    }

    if (pingBtn) {
      pingBtn.addEventListener("click", async () => {
        const endpointUrl =
          window.CdxGasSync && typeof window.CdxGasSync.getEndpointUrl === "function"
            ? window.CdxGasSync.getEndpointUrl()
            : "";
        if (!endpointUrl) {
          setLastLog("尚未設定 GAS 端點網址");
          return;
        }

        if (window.CdxLoadingBar) window.CdxLoadingBar.start();
        try {
          const url = new URL(endpointUrl);
          url.searchParams.set("action", "ping");
          const res = await fetch(url.toString(), { method: "GET", cache: "no-store" });
          const data = await res.json();
          if (res.ok && data && data.ok) {
            setLastLog("GAS 連線正常");
          } else {
            setLastLog("GAS 回應異常");
          }
        } catch (err) {
          setLastLog("GAS 連線失敗");
        } finally {
          if (window.CdxLoadingBar) window.CdxLoadingBar.done();
          renderStatusAndQueue();
        }
      });
    }

    if (flushBtn) {
      flushBtn.addEventListener("click", async () => {
        if (window.CdxGasSync && typeof window.CdxGasSync.flushQueue === "function") {
          await window.CdxGasSync.flushQueue();
        }
        renderStatusAndQueue();
        setLastLog("已完成待同步佇列補送檢查");
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        if (window.CdxCacheStore && typeof window.CdxCacheStore.clearAll === "function") {
          window.CdxCacheStore.clearAll();
        } else {
          try {
            const keysToRemove = [];
            for (let i = 0; i < window.localStorage.length; i += 1) {
              const k = window.localStorage.key(i);
              if (k && k.startsWith("cdx_cache_v1_")) {
                keysToRemove.push(k);
              }
            }
            keysToRemove.forEach((k) => window.localStorage.removeItem(k));
          } catch (err) {
            // 忽略儲存空間錯誤
          }
        }
        loadDriveLinks();
        renderStatusAndQueue();
        setLastLog("已清除本機暫存資料");
      });
    }

    if (addLinkBtn && driveForm) {
      addLinkBtn.addEventListener("click", () => {
        populateCategorySelect();
        driveForm.classList.toggle("is-hidden");
      });
    }

    if (cancelLinkBtn && driveForm) {
      cancelLinkBtn.addEventListener("click", () => {
        driveForm.reset();
        driveForm.classList.add("is-hidden");
      });
    }

    if (driveForm) {
      driveForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(driveForm);
        const newEntry = {
          id: `drv-${Date.now()}`,
          name: cleanFwText(fd.get("name")),
          category: cleanFwText(fd.get("category") || "大會"),
          url: String(fd.get("url") || "").trim()
        };

        if (!newEntry.name || !newEntry.url) return;

        driveLinks = [newEntry, ...driveLinks];
        if (window.CdxCacheStore && typeof window.CdxCacheStore.write === "function") {
          window.CdxCacheStore.write(DRIVE_CACHE_KEY, driveLinks, { source: "local", pendingSync: false });
        }
        driveForm.reset();
        driveForm.classList.add("is-hidden");
        renderDriveLinks();
        setLastLog(`已新增雲端連結：${newEntry.name}`);
      });
    }
  }

  bindEvents();
  loadDriveLinks();
  renderStatusAndQueue();
})();