/* 載入共用抬頭元件（含路徑自適應、目前分頁高亮與載入保底） */
(function (global) {
    const FALLBACK_HEADER_HTML = `
    <header class="cdx-header" role="banner">
      <div class="cdx-header-inner">
        <a class="cdx-brand" href="./index.html" data-nav-href="index.html" data-nav-key="index">
          <span class="cdx-brand-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2"></rect>
              <line x1="9" y1="4" x2="9" y2="20"></line>
              <line x1="13" y1="9" x2="17" y2="9"></line>
              <line x1="13" y1="13" x2="17" y2="13"></line>
            </svg>
          </span>
          <span class="cdx-brand-name">Councildex</span>
        </a>
        <nav class="cdx-nav" aria-label="主要導覽">
          <a class="cdx-nav-link" href="./index.html" data-nav-href="index.html" data-nav-key="index">總覽預覽</a>
          <a class="cdx-nav-link" href="./html/minutes-board.html" data-nav-href="html/minutes-board.html" data-nav-key="minutes-board">議事錄分配</a>
          <a class="cdx-nav-link" href="./html/roster.html" data-nav-href="html/roster.html" data-nav-key="roster">議員名單</a>
          <a class="cdx-nav-link" href="./html/drive-sync.html" data-nav-href="html/drive-sync.html" data-nav-key="drive-sync">雲端同步</a>
        </nav>
        <div class="cdx-header-actions">
          <span class="cdx-sync-badge" data-sync-status="cache">暫存模式</span>
          <button type="button" class="cdx-btn-ghost" data-action="toggle-demo-sync" title="測試抬頭底緣進度條">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 0 0-15.5-6.36L3 8"></path>
              <polyline points="3 3 3 8 8 8"></polyline>
              <path d="M3 12a9 9 0 0 0 15.5 6.36L21 16"></path>
              <polyline points="21 21 21 16 16 16"></polyline>
            </svg>
            <span>同步測試</span>
          </button>
        </div>
      </div>
      <div class="cdx-progress-track" data-loading-track aria-hidden="true">
        <div class="cdx-progress-bar" data-loading-bar></div>
      </div>
    </header>
  `;

    function getRootPrefix() {
        const pathname = String(global.location && global.location.pathname ? global.location.pathname : "");
        return pathname.includes("/html/") ? "../" : "./";
        if ("serviceWorker" in navigator) {
            window.addEventListener("load", () => {
                const swPath = `${getRootPrefix()}sw.js`;
                navigator.serviceWorker.register(swPath).catch(() => {
                    // 忽略本機非安全來源或註冊失敗
                });
            });
        }
    }

    function detectCurrentPageKey() {
        const pathname = String(global.location && global.location.pathname ? global.location.pathname : "");
        const fileName = pathname.split("/").pop() || "index.html";
        if (!fileName || fileName === "index.html") return "index";
        return fileName.replace(/\.html$/i, "");
    }

    function syncNavigation(mount) {
        if (!mount) return;
        const prefix = getRootPrefix();
        const currentKey = detectCurrentPageKey();

        mount.querySelectorAll("[data-nav-href]").forEach((el) => {
            const relPath = el.getAttribute("data-nav-href");
            if (relPath) {
                el.setAttribute("href", `${prefix}${relPath}`);
            }
        });

        mount.querySelectorAll(".cdx-nav-link[data-nav-key]").forEach((link) => {
            const key = link.getAttribute("data-nav-key");
            link.classList.toggle("is-active", key === currentKey);
        });
    }

    async function loadHeader(mountSelector, headerUrl) {
        const mount = document.querySelector(mountSelector);
        if (!mount) return;

        try {
            const res = await fetch(headerUrl, { cache: "no-cache" });
            if (!res.ok) {
                throw new Error(`HTTP_${res.status}`);
            }
            mount.innerHTML = await res.text();
        } catch (err) {
            mount.innerHTML = FALLBACK_HEADER_HTML;
        }

        syncNavigation(mount);
    }

    global.CdxLayoutLoader = {
        loadHeader,
        syncNavigation
    };
})(window);