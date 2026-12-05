/* 首頁互動邏輯：議事行事曆、可互動會前 會中 會後流程、動態會議種類設定與同步測試 */
(async function () {
  const MINUTES_CACHE_KEY = "minutes_board_items";
  const LIFECYCLE_CACHE_KEY = "meeting_lifecycle_checklist";
  const FW_SPACE = "\u3000";
  const HW_SPACE = "\u0020";

  const FALLBACK_MINUTES = [
    {
      id: "min-114-01",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}1${HW_SPACE}次定期會議`,
      meetingType: "PLENARY_REGULAR",
      meetingDate: "2026-12-12",
      assignee: "議事組",
      status: "IN_PROGRESS"
    },
    {
      id: "min-114-02",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}3${HW_SPACE}次常務委員會`,
      meetingType: "STANDING_COMMITTEE",
      meetingDate: "2026-12-18",
      assignee: "常務委員會",
      status: "UPLOADED_INTERNAL"
    },
    {
      id: "min-114-03",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}1${HW_SPACE}次臨時會議`,
      meetingType: "PLENARY_SPECIAL",
      meetingDate: "2026-12-24",
      assignee: "秘書處",
      status: "NOT_STARTED"
    }
  ];

  const DEFAULT_LIFECYCLE_STAGES = [
    {
      id: "pre",
      phase: "會前準備",
      summary: `確認會議種類與排程${FW_SPACE}彙整議程與提案資料${FW_SPACE}通知與會人員`,
      items: [
        { id: "pre-1", text: `核對會議類別（大會${FW_SPACE}常務委員會）與子類型`, done: false },
        { id: "pre-2", text: `確認議程草案${FW_SPACE}提案附件與簽到${FW_SPACE}表決準備`, done: false },
        { id: "pre-3", text: "建立對應議事錄工作項目並指派承辦人", done: false }
      ]
    },
    {
      id: "during",
      phase: "會中進行",
      summary: `掌握議程推進${FW_SPACE}重點發言與決議事項${FW_SPACE}確保記錄完整可銜接`,
      items: [
        { id: "dur-1", text: `記錄動議${FW_SPACE}附議${FW_SPACE}表決結果與重要決議文`, done: false },
        { id: "dur-2", text: `追蹤出席${FW_SPACE}請假狀況與臨時提案處理`, done: false },
        { id: "dur-3", text: "標記需會後確認或補件的關鍵段落", done: false }
      ]
    },
    {
      id: "post",
      phase: "會後整理與發布",
      summary: `依五階段狀態推進議事錄製作${FW_SPACE}內部確認與雲端歸檔發布`,
      items: [
        { id: "post-1", text: "完成初稿並推進至「已上傳內部」供審核", done: false },
        { id: "post-2", text: "確認完畢後更新為「已確認完畢」與「已上傳外部」", done: false },
        { id: "post-3", text: "歸檔雲端硬碟連結並同步至議事錄分配看板", done: false }
      ]
    }
  ];

  let minutesList = [];
  let lifecycleStages = cloneLifecycle(DEFAULT_LIFECYCLE_STAGES);
  let currentMonthDate = new Date();
  currentMonthDate = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth(), 1);
  let selectedDateStr = formatDateISO(new Date());
  let activeCategoryFilter = "ALL";

  try {
    if (window.CdxLayoutLoader && typeof window.CdxLayoutLoader.loadHeader === "function") {
      await window.CdxLayoutLoader.loadHeader("#header-mount", "./html/components/header.html");
    }
  } catch (err) {
    console.error("載入抬頭時發生錯誤:", err);
  }

  function cloneLifecycle(list) {
    return (Array.isArray(list) ? list : []).map((stage) => ({
      id: stage.id,
      phase: stage.phase,
      summary: stage.summary,
      items: (Array.isArray(stage.items) ? stage.items : []).map((it) => ({
        id: it.id,
        text: it.text,
        done: Boolean(it.done)
      }))
    }));
  }

  function loadLifecycleFromCache() {
    if (!window.CdxCacheStore || typeof window.CdxCacheStore.read !== "function") return;
    const cached = window.CdxCacheStore.read(LIFECYCLE_CACHE_KEY);
    if (cached && Array.isArray(cached.data) && cached.data.length > 0) {
      lifecycleStages = cloneLifecycle(cached.data);
    }
  }

  function saveLifecycleToCache() {
    if (window.CdxCacheStore && typeof window.CdxCacheStore.write === "function") {
      window.CdxCacheStore.write(LIFECYCLE_CACHE_KEY, cloneLifecycle(lifecycleStages), {
        source: "lifecycle-checklist",
        pendingSync: false
      });
    }
  }

  function formatDateISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getStatusLabel(statusValue) {
    if (window.CdxMinutesStatus) {
      if (typeof window.CdxMinutesStatus.getByKeyOrLabel === "function") {
        return window.CdxMinutesStatus.getByKeyOrLabel(statusValue).label;
      }
      if (typeof window.CdxMinutesStatus.getByKey === "function") {
        return window.CdxMinutesStatus.getByKey(statusValue).label;
      }
    }
    return statusValue || "未開始製作";
  }

  function getFilteredMinutes() {
    if (activeCategoryFilter === "ALL") return minutesList.slice();
    return minutesList.filter((item) => {
      const typeInfo = window.CdxMeetingTypes
        ? window.CdxMeetingTypes.getByKeyOrLabel(item.meetingType)
        : null;
      return typeInfo && typeInfo.categoryKey === activeCategoryFilter;
    });
  }

  function renderKpis() {
    const totalEl = document.querySelector("[data-kpi-total]");
    const inProgressEl = document.querySelector("[data-kpi-progress]");
    const publishedEl = document.querySelector("[data-kpi-published]");
    const typesCountEl = document.querySelector("[data-kpi-types]");

    const allTypes = window.CdxMeetingTypes ? window.CdxMeetingTypes.getAll() : [];
    const doneCount = minutesList.filter(
      (m) => m.status === "CONFIRMED" || m.status === "PUBLISHED_EXTERNAL"
    ).length;
    const activeWorkCount = minutesList.filter(
      (m) => m.status !== "PUBLISHED_EXTERNAL"
    ).length;

    if (totalEl) totalEl.textContent = String(minutesList.length);
    if (inProgressEl) inProgressEl.textContent = String(activeWorkCount);
    if (publishedEl) publishedEl.textContent = String(doneCount);
    if (typesCountEl) typesCountEl.textContent = `${allTypes.length}${HW_SPACE}種`;
  }

  function renderCalendar() {
    const labelEl = document.querySelector("[data-cal-month-label]");
    const gridEl = document.querySelector("[data-cal-grid]");
    if (!gridEl) return;

    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    if (labelEl) {
      labelEl.textContent = `${year}${HW_SPACE}年${HW_SPACE}${month + 1}${HW_SPACE}月`;
    }

    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = firstDayOfMonth.getDay();
    const gridStartDate = new Date(year, month, 1 - startWeekday);

    const todayStr = formatDateISO(new Date());
    const items = getFilteredMinutes();
    const byDateMap = {};

    items.forEach((m) => {
      const dateKey = String(m.meetingDate || "").slice(0, 10);
      if (!dateKey) return;
      if (!byDateMap[dateKey]) byDateMap[dateKey] = [];
      byDateMap[dateKey].push(m);
    });

    const cellsHtml = [];
    for (let i = 0; i < 42; i += 1) {
      const cellDate = new Date(
        gridStartDate.getFullYear(),
        gridStartDate.getMonth(),
        gridStartDate.getDate() + i
      );
      const isoStr = formatDateISO(cellDate);
      const isOutside = cellDate.getMonth() !== month;
      const isToday = isoStr === todayStr;
      const isSelected = isoStr === selectedDateStr;
      const dayEvents = byDateMap[isoStr] || [];

      const tagsHtml = dayEvents
        .slice(0, 2)
        .map((ev) => {
          const typeInfo = window.CdxMeetingTypes
            ? window.CdxMeetingTypes.getByKeyOrLabel(ev.meetingType)
            : { categoryKey: "PLENARY_ASSEMBLY", label: ev.meetingType || "會議" };
          const committeeCls =
            typeInfo.categoryKey === "STANDING_COMMITTEE" ? " is-committee" : "";
          return `<span class="cdx-cal-tag${committeeCls}">${escapeHtml(ev.title || typeInfo.label)}</span>`;
        })
        .join("");

      const moreHtml =
        dayEvents.length > 2
          ? `<span class="cdx-cal-tag">+${dayEvents.length - 2}${HW_SPACE}項</span>`
          : "";

      cellsHtml.push(`
        <button
          type="button"
          class="cdx-cal-cell${isOutside ? " is-outside" : ""}${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}"
          data-cal-date="${escapeHtml(isoStr)}"
        >
          <span class="cdx-cal-day-num">${cellDate.getDate()}</span>
          <span class="cdx-cal-dots">${tagsHtml}${moreHtml}</span>
        </button>
      `);
    }

    gridEl.innerHTML = cellsHtml.join("");
    renderSelectedDateAgenda();
  }

  function renderSelectedDateAgenda() {
    const titleEl = document.querySelector("[data-agenda-date-title]");
    const listEl = document.querySelector("[data-agenda-list]");
    if (!listEl) return;

    if (titleEl) {
      titleEl.textContent = `${selectedDateStr}${FW_SPACE}會議與議事錄明細`;
    }

    const dayItems = getFilteredMinutes().filter(
      (m) => String(m.meetingDate || "").slice(0, 10) === selectedDateStr
    );

    if (!dayItems.length) {
      listEl.innerHTML = `<div class="cdx-agenda-item"><div class="cdx-agenda-meta">此日期目前沒有排定會議或議事錄項目${FW_SPACE}可點選其他有標記的日期${FW_SPACE}或前往「議事錄分配看板」新增</div></div>`;
      return;
    }

    listEl.innerHTML = dayItems
      .map((item) => {
        const typeInfo = window.CdxMeetingTypes
          ? window.CdxMeetingTypes.getByKeyOrLabel(item.meetingType)
          : { label: item.meetingType || "會議" };
        const statusLabel = getStatusLabel(item.status);

        return `
          <div class="cdx-agenda-item">
            <div class="cdx-agenda-top">
              <span class="cdx-agenda-title">${escapeHtml(item.title || "未命名會議")}</span>
              <span class="cdx-cal-tag">${escapeHtml(typeInfo.label)}</span>
            </div>
            <div class="cdx-agenda-meta">
              承辦：${escapeHtml(item.assignee || "未指派")}${FW_SPACE}狀態：${escapeHtml(statusLabel)}
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderLifecycle() {
    const container = document.querySelector("[data-lifecycle-grid]");
    if (!container) return;

    container.innerHTML = lifecycleStages
      .map((stage) => {
        const totalCount = stage.items.length;
        const doneCount = stage.items.filter((it) => it.done).length;

        return `
          <div class="cdx-phase-card" data-stage-id="${escapeHtml(stage.id)}">
            <div class="cdx-phase-head">
              <span class="cdx-phase-title">${escapeHtml(stage.phase)}</span>
              <span class="cdx-type-config-meta">${doneCount}/${totalCount}${HW_SPACE}完成</span>
            </div>
            <div class="cdx-phase-desc">${escapeHtml(stage.summary)}</div>
            <div class="cdx-phase-list" style="margin-top: 10px;">
              ${stage.items
                .map(
                  (it) => `
                    <label class="cdx-agenda-meta" style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
                      <input
                        type="checkbox"
                        data-lifecycle-toggle
                        data-stage-id="${escapeHtml(stage.id)}"
                        data-item-id="${escapeHtml(it.id)}"
                        ${it.done ? "checked" : ""}
                      />
                      <span style="${it.done ? "text-decoration: line-through; opacity: 0.65;" : ""}">${escapeHtml(it.text)}</span>
                    </label>
                  `
                )
                .join("")}
            </div>
            <form class="cdx-type-form" data-lifecycle-add-form="${escapeHtml(stage.id)}" style="grid-template-columns: minmax(0, 1fr) auto; margin-top: 10px; margin-bottom: 0;">
              <input type="text" class="cdx-input" name="itemText" placeholder="新增此階段檢核項目..." required />
              <button type="submit" class="cdx-btn-secondary">加入</button>
            </form>
          </div>
        `;
      })
      .join("");
  }

  function renderMeetingTypesAdmin() {
    const catSelect = document.querySelector('[data-type-form] select[name="categoryKey"]');
    const listEl = document.querySelector("[data-type-config-list]");
    if (!window.CdxMeetingTypes) return;

    if (catSelect) {
      const cats = window.CdxMeetingTypes.getCategories({ includeInactive: true });
      catSelect.innerHTML = cats
        .map((c) => `<option value="${escapeHtml(c.key)}">${escapeHtml(c.label)}</option>`)
        .join("");
    }

    if (listEl) {
      const allTypes = window.CdxMeetingTypes.getAll({ includeInactive: true });
      listEl.innerHTML = allTypes
        .map((t) => {
          const isInactive = t.active === false;
          return `
            <div class="cdx-type-config-item${isInactive ? " is-inactive" : ""}">
              <div class="cdx-type-config-top">
                <span class="cdx-type-config-name">${escapeHtml(t.label)}</span>
                <div style="display: flex; gap: 6px;">
                  <button
                    type="button"
                    class="cdx-btn-secondary"
                    data-toggle-type="${escapeHtml(t.key)}"
                  >${isInactive ? "重新啟用" : "停用"}</button>
                  <button
                    type="button"
                    class="cdx-btn-secondary"
                    data-delete-type="${escapeHtml(t.key)}"
                  >刪除</button>
                </div>
              </div>
              <div class="cdx-type-config-meta">
                代碼前綴：${escapeHtml(t.codePrefix)}${FW_SPACE}狀態：${isInactive ? "已停用" : "啟用中"}
              </div>
            </div>
          `;
        })
        .join("");
    }

    renderKpis();
  }

  function bindEvents() {
    const demoBtn = document.querySelector('[data-action="toggle-demo-sync"]');
    const badge = document.querySelector("[data-sync-status]");
    const prevBtn = document.querySelector('[data-cal-nav="prev"]');
    const nextBtn = document.querySelector('[data-cal-nav="next"]');
    const todayBtn = document.querySelector('[data-cal-nav="today"]');
    const filterSelect = document.querySelector("[data-cal-category-filter]");
    const calGrid = document.querySelector("[data-cal-grid]");
    const lifecycleGrid = document.querySelector("[data-lifecycle-grid]");
    const typeForm = document.querySelector("[data-type-form]");
    const typeList = document.querySelector("[data-type-config-list]");
    const resetTypesBtn = document.querySelector('[data-action="reset-meeting-types"]');

    if (typeof window.addEventListener === "function") {
      window.addEventListener("cdx:meeting-types-changed", () => {
        renderMeetingTypesAdmin();
        renderCalendar();
      });
    }

    if (demoBtn) {
      demoBtn.addEventListener("click", () => {
        if (badge) badge.textContent = "同步中...";
        if (window.CdxLoadingBar) window.CdxLoadingBar.start();

        window.setTimeout(() => {
          if (window.CdxLoadingBar) window.CdxLoadingBar.done();
          if (badge) badge.textContent = "暫存已同步";
        }, 1500);
      });
    }

    if (prevBtn) {
      prevBtn.addEventListener("click", () => {
        currentMonthDate = new Date(
          currentMonthDate.getFullYear(),
          currentMonthDate.getMonth() - 1,
          1
        );
        renderCalendar();
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        currentMonthDate = new Date(
          currentMonthDate.getFullYear(),
          currentMonthDate.getMonth() + 1,
          1
        );
        renderCalendar();
      });
    }

    if (todayBtn) {
      todayBtn.addEventListener("click", () => {
        const now = new Date();
        currentMonthDate = new Date(now.getFullYear(), now.getMonth(), 1);
        selectedDateStr = formatDateISO(now);
        renderCalendar();
      });
    }

    if (filterSelect) {
      filterSelect.addEventListener("change", () => {
        activeCategoryFilter = filterSelect.value;
        renderCalendar();
      });
    }

    if (calGrid) {
      calGrid.addEventListener("click", (e) => {
        const cell = e.target.closest("[data-cal-date]");
        if (!cell) return;
        selectedDateStr = cell.getAttribute("data-cal-date") || selectedDateStr;
        const clickedDate = new Date(`${selectedDateStr}T00:00:00`);
        if (!Number.isNaN(clickedDate.getTime())) {
          currentMonthDate = new Date(clickedDate.getFullYear(), clickedDate.getMonth(), 1);
        }
        renderCalendar();
      });
    }

    if (lifecycleGrid) {
      lifecycleGrid.addEventListener("change", (e) => {
        const cb = e.target.closest("[data-lifecycle-toggle]");
        if (!cb) return;
        const stageId = cb.getAttribute("data-stage-id");
        const itemId = cb.getAttribute("data-item-id");
        const stage = lifecycleStages.find((s) => s.id === stageId);
        if (!stage) return;
        const targetItem = stage.items.find((it) => it.id === itemId);
        if (!targetItem) return;
        targetItem.done = Boolean(cb.checked);
        saveLifecycleToCache();
        renderLifecycle();
      });

      lifecycleGrid.addEventListener("submit", (e) => {
        const form = e.target.closest("[data-lifecycle-add-form]");
        if (!form) return;
        e.preventDefault();
        const stageId = form.getAttribute("data-lifecycle-add-form");
        const fd = new FormData(form);
        const text = String(fd.get("itemText") || "").trim();
        if (!text) return;

        const stage = lifecycleStages.find((s) => s.id === stageId);
        if (!stage) return;
        stage.items.push({
          id: `${stageId}-${Date.now()}`,
          text,
          done: false
        });
        form.reset();
        saveLifecycleToCache();
        renderLifecycle();
      });
    }

    if (typeForm && window.CdxMeetingTypes) {
      typeForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(typeForm);
        const categoryKey = String(fd.get("categoryKey") || "PLENARY_ASSEMBLY").trim();
        const subLabel = String(fd.get("subLabel") || "").trim();
        const codePrefix = String(fd.get("codePrefix") || "MTG").trim().toUpperCase();
        if (!subLabel) return;

        const cats = window.CdxMeetingTypes.getCategories({ includeInactive: true });
        const matchedCat = cats.find((c) => c.key === categoryKey) || { label: "大會" };
        const currentCfg = window.CdxMeetingTypes.getConfig();
        const nextTypes = currentCfg.meetingTypes.concat([
          {
            key: `${codePrefix}_${Date.now()}`,
            categoryKey,
            categoryLabel: matchedCat.label,
            subLabel,
            label:
              matchedCat.label === subLabel
                ? subLabel
                : `${matchedCat.label}${FW_SPACE}${subLabel}`,
            codePrefix,
            order: currentCfg.meetingTypes.length + 1,
            active: true
          }
        ]);

        window.CdxMeetingTypes.setConfig({
          categories: currentCfg.categories,
          meetingTypes: nextTypes
        });
        typeForm.reset();
      });
    }

    if (typeList && window.CdxMeetingTypes) {
      typeList.addEventListener("click", (e) => {
        const toggleBtn = e.target.closest("[data-toggle-type]");
        if (toggleBtn) {
          const targetKey = toggleBtn.getAttribute("data-toggle-type");
          const currentCfg = window.CdxMeetingTypes.getConfig();
          const nextTypes = currentCfg.meetingTypes.map((item) =>
            item.key === targetKey
              ? Object.assign({}, item, { active: item.active === false })
              : item
          );
          window.CdxMeetingTypes.setConfig({
            categories: currentCfg.categories,
            meetingTypes: nextTypes
          });
          return;
        }

        const deleteBtn = e.target.closest("[data-delete-type]");
        if (deleteBtn && typeof window.CdxMeetingTypes.removeMeetingType === "function") {
          const targetKey = deleteBtn.getAttribute("data-delete-type");
          window.CdxMeetingTypes.removeMeetingType(targetKey);
        }
      });
    }

    if (resetTypesBtn && window.CdxMeetingTypes) {
      resetTypesBtn.addEventListener("click", () => {
        window.CdxMeetingTypes.resetConfig();
      });
    }
  }

  function applyMinutesData(data) {
    if (Array.isArray(data) && data.length > 0) {
      minutesList = data;
    } else if (!minutesList.length) {
      minutesList = FALLBACK_MINUTES.slice();
    }
    renderKpis();
    renderCalendar();
  }

  loadLifecycleFromCache();
  bindEvents();
  renderLifecycle();
  renderMeetingTypesAdmin();
  applyMinutesData(FALLBACK_MINUTES);

  if (window.CdxMeetingTypes && typeof window.CdxMeetingTypes.syncFromGas === "function") {
    try {
      await window.CdxMeetingTypes.syncFromGas();
    } catch (err) {
      console.warn("同步會議種類設定失敗，沿用本機快取或預設值:", err);
    }
  }

  if (window.CdxGasSync && typeof window.CdxGasSync.loadWithCache === "function") {
    await window.CdxGasSync.loadWithCache({
      cacheKey: MINUTES_CACHE_KEY,
      action: "getMinutesBoard",
      fallbackData: FALLBACK_MINUTES,
      onCached: (cachedData) => applyMinutesData(cachedData),
      onSynced: (freshData) => applyMinutesData(freshData)
    });
  }
})();