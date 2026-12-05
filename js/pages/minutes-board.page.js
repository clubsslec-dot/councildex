/* 議事錄分配看板頁邏輯（支援動態會議種類、組織架構自訂、承辦人名單快選與手填、身分權限控管） */
(async function () {
  const CACHE_KEY = "minutes_board_items";
  const ROSTER_CACHE_KEY = "council_roster_items";
  const FW_SPACE = "\u3000";
  const HW_SPACE = "\u0020";

  const FALLBACK_ITEMS = [
    {
      id: "min-114-01",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}1${HW_SPACE}次大會預備會議`,
      meetingType: "PLENARY_PRELIMINARY",
      meetingDate: "2026-10-08",
      assignee: "林冠宇",
      status: "PUBLISHED_EXTERNAL"
    },
    {
      id: "min-114-02",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}1${HW_SPACE}次大會定期會議`,
      meetingType: "PLENARY_REGULAR",
      meetingDate: "2026-10-12",
      assignee: "陳姿穎",
      status: "CONFIRMED"
    },
    {
      id: "min-114-03",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}1${HW_SPACE}次大會臨時會議`,
      meetingType: "PLENARY_SPECIAL",
      meetingDate: "2026-10-29",
      assignee: "張哲瑋",
      status: "UPLOADED_INTERNAL"
    },
    {
      id: "min-114-04",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}2${HW_SPACE}次常務委員會`,
      meetingType: "STANDING_COMMITTEE",
      meetingDate: "2026-11-14",
      assignee: "黃佩珊",
      status: "IN_PROGRESS"
    },
    {
      id: "min-114-05",
      title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}3${HW_SPACE}次常務委員會`,
      meetingType: "STANDING_COMMITTEE",
      meetingDate: "2026-12-04",
      assignee: "吳承翰",
      status: "NOT_STARTED"
    }
  ];

  let items = [];
  let filterType = "ALL";
  let filterStatus = "ALL";
  let filterKeyword = "";
  let editingId = null;
  let orgPanelOpen = false;

  try {
    if (window.CdxLayoutLoader && typeof window.CdxLayoutLoader.loadHeader === "function") {
      await window.CdxLayoutLoader.loadHeader("#header-mount", "../html/components/header.html");
    }
  } catch (err) {
    console.error("載入抬頭時發生錯誤:", err);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function canEditMinutes() {
    if (window.CdxPermission && typeof window.CdxPermission.can === "function") {
      return window.CdxPermission.can("canEditMinutes");
    }
    return true;
  }

  function canCreateMinutes() {
    if (window.CdxPermission && typeof window.CdxPermission.can === "function") {
      return window.CdxPermission.can("canCreateMinutes");
    }
    return true;
  }

  function canViewMinuteItem(item) {
    if (!item) return false;
    if (window.CdxPermission && typeof window.CdxPermission.canViewMinute === "function") {
      return window.CdxPermission.canViewMinute(item.status);
    }
    return true;
  }

  function getMeetingType(value) {
    if (window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getByKeyOrLabel === "function") {
      return window.CdxMeetingTypes.getByKeyOrLabel(value);
    }
    return {
      key: "PLENARY_REGULAR",
      categoryKey: "PLENARY_ASSEMBLY",
      categoryLabel: "大會",
      subLabel: "定期會議",
      label: `大會${FW_SPACE}定期會議`
    };
  }

  function getAllMeetingTypes() {
    if (window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getAll === "function") {
      return window.CdxMeetingTypes.getAll();
    }
    return [getMeetingType()];
  }

  function getCategories() {
    const baseCats =
      window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getCategories === "function"
        ? window.CdxMeetingTypes.getCategories()
        : [
            { key: "PLENARY_ASSEMBLY", label: "大會" },
            { key: "STANDING_COMMITTEE", label: "常務委員會" }
          ];

    const hasCustom = items.some((it) => getMeetingType(it.meetingType).categoryKey === "CUSTOM");
    if (hasCustom && !baseCats.some((c) => c.key === "CUSTOM")) {
      return baseCats.concat([{ key: "CUSTOM", label: `自訂${FW_SPACE}歷史類型` }]);
    }
    return baseCats;
  }

  function getAssigneeCandidates() {
    const set = new Set(["秘書處", "議事組", "常務委員會"]);

    if (window.CdxOrgStructure && typeof window.CdxOrgStructure.getUnits === "function") {
      window.CdxOrgStructure.getUnits().forEach((u) => {
        if (u && u.name) set.add(String(u.name).trim());
      });
    }

    if (window.CdxCacheStore && typeof window.CdxCacheStore.read === "function") {
      const rosterCache = window.CdxCacheStore.read(ROSTER_CACHE_KEY);
      const rosterRows = Array.isArray(rosterCache?.data) ? rosterCache.data : [];
      rosterRows.forEach((m) => {
        if (m && m.name) set.add(String(m.name).trim());
        if (m && m.department) set.add(String(m.department).trim());
        if (m && m.committee) set.add(String(m.committee).trim());
      });
    }

    items.forEach((row) => {
      if (row && row.assignee && row.assignee !== "未指派" && row.assignee !== "待指派") {
        set.add(String(row.assignee).trim());
      }
    });

    return Array.from(set).filter(Boolean);
  }

  function renderAssigneeCandidates() {
    const datalistEl = document.querySelector("#assignee-candidates");
    if (!datalistEl) return;
    const candidates = getAssigneeCandidates();
    datalistEl.innerHTML = candidates
      .map((name) => `<option value="${escapeHtml(name)}"></option>`)
      .join("");
  }

  function renderOrgPanel() {
    const panelEl = document.querySelector("[data-org-panel]");
    const listEl = document.querySelector("[data-org-list]");
    if (panelEl) {
      panelEl.classList.toggle("is-hidden", !orgPanelOpen);
    }
    if (!listEl) return;

    const units =
      window.CdxOrgStructure && typeof window.CdxOrgStructure.getUnits === "function"
        ? window.CdxOrgStructure.getUnits({ includeInactive: true })
        : [];

    if (!units.length) {
      listEl.innerHTML = `<div class="cdx-org-empty">尚未設定組織單位${FW_SPACE}可於上方新增（例如：秘書處）</div>`;
      return;
    }

    listEl.innerHTML = units
      .map((u) => {
        const isInactive = u.active === false;
        return `
          <div class="cdx-org-item${isInactive ? " is-inactive" : ""}" data-org-id="${escapeHtml(u.id)}">
            <div class="cdx-org-item-main">
              <span class="cdx-org-name">${escapeHtml(u.name)}</span>
              <span class="cdx-org-meta">代碼：${escapeHtml(u.code || "ORG")}${FW_SPACE}狀態：${isInactive ? "已停用" : "啟用中"}</span>
            </div>
            <div class="cdx-org-item-actions">
              <button type="button" class="cdx-btn-secondary" data-org-action="toggle" data-id="${escapeHtml(u.id)}">
                ${isInactive ? "啟用" : "停用"}
              </button>
              <button type="button" class="cdx-btn-secondary" data-org-action="delete" data-id="${escapeHtml(u.id)}">
                刪除
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function populateFilters() {
    const typeSelect = document.querySelector("[data-filter-type]");
    if (typeSelect) {
      const prevType = filterType;
      typeSelect.innerHTML = `<option value="ALL">全部類型</option>`;

      getCategories().forEach((cat) => {
        const catOpt = document.createElement("option");
        catOpt.value = `CAT:${cat.key}`;
        catOpt.textContent = `全部${cat.label}`;
        typeSelect.appendChild(catOpt);
      });

      getAllMeetingTypes().forEach((tp) => {
        const opt = document.createElement("option");
        opt.value = tp.key;
        opt.textContent = tp.label;
        typeSelect.appendChild(opt);
      });

      const validValues = Array.from(typeSelect.options).map((o) => o.value);
      if (validValues.includes(prevType)) {
        typeSelect.value = prevType;
      } else {
        filterType = "ALL";
        typeSelect.value = "ALL";
      }
    }

    const statusSelect = document.querySelector("[data-filter-status]");
    if (statusSelect && window.CdxMinutesStatus && statusSelect.options.length <= 1) {
      window.CdxMinutesStatus.getAll().forEach((st) => {
        const opt = document.createElement("option");
        opt.value = st.key;
        opt.textContent = st.label;
        statusSelect.appendChild(opt);
      });
    }
  }

  function updatePermissionUI() {
    const addBtn = document.querySelector('[data-action="add-demo-item"]');
    const allowCreate = canCreateMinutes();
    const allowEdit = canEditMinutes();

    if (!allowEdit) {
      editingId = null;
    }

    if (addBtn) {
      addBtn.disabled = !allowCreate;
    }
  }

  function renderSummary() {
    const container = document.querySelector("[data-status-summary]");
    if (!container || !window.CdxMinutesStatus) return;

    const visibleItems = items.filter((item) => canViewMinuteItem(item));
    const statuses = window.CdxMinutesStatus.getAll();

    container.innerHTML = statuses
      .map((st) => {
        const count = visibleItems.filter(
          (item) => window.CdxMinutesStatus.getByKeyOrLabel(item.status).key === st.key
        ).length;

        return `
          <div class="cdx-stat-card">
            <span class="cdx-stat-left">
              <span class="cdx-stat-dot" style="background-color: ${st.cssVar};"></span>
              <span>${escapeHtml(st.label)}</span>
            </span>
            <span class="cdx-stat-count">${count}</span>
          </div>
        `;
      })
      .join("");
  }

  function matchesTypeFilter(tp) {
    if (filterType === "ALL") return true;
    if (filterType.startsWith("CAT:")) {
      const targetCatKey = filterType.slice(4);
      return tp.categoryKey === targetCatKey;
    }
    return tp.key === filterType;
  }

  function renderEditForm(item) {
    const currentType = getMeetingType(item.meetingType);
    const currentSt = window.CdxMinutesStatus.getByKeyOrLabel(item.status);
    const allTypes = getAllMeetingTypes();
    const hasCurrentType = allTypes.some((tp) => tp.key === currentType.key);
    const optionTypes = hasCurrentType ? allTypes : [currentType].concat(allTypes);
    const allStatuses = window.CdxMinutesStatus.getAll();
    const candidates = getAssigneeCandidates();

    const typeOptions = optionTypes
      .map(
        (tp) =>
          `<option value="${escapeHtml(tp.key)}" ${tp.key === currentType.key ? "selected" : ""}>${escapeHtml(tp.label)}</option>`
      )
      .join("");

    const statusOptions = allStatuses
      .map(
        (st) =>
          `<option value="${st.key}" ${st.key === currentSt.key ? "selected" : ""}>${escapeHtml(st.label)}</option>`
      )
      .join("");

    const chipsHtml = candidates
      .slice(0, 10)
      .map(
        (name) =>
          `<button type="button" class="cdx-chip-btn" data-pick-assignee="${escapeHtml(name)}">${escapeHtml(name)}</button>`
      )
      .join("");

    return `
      <form class="cdx-edit-grid" data-edit-form="${escapeHtml(item.id)}">
        <div class="cdx-edit-field cdx-edit-field--full">
          <label class="cdx-edit-label">會議名稱</label>
          <input type="text" class="cdx-input" name="title" value="${escapeHtml(item.title)}" required />
        </div>
        <div class="cdx-edit-field">
          <label class="cdx-edit-label">會議類型</label>
          <select class="cdx-select" name="meetingType">${typeOptions}</select>
        </div>
        <div class="cdx-edit-field">
          <label class="cdx-edit-label">製作狀態</label>
          <select class="cdx-select" name="status">${statusOptions}</select>
        </div>
        <div class="cdx-edit-field">
          <label class="cdx-edit-label">會議日期</label>
          <input type="date" class="cdx-input" name="meetingDate" value="${escapeHtml(item.meetingDate || "")}" />
        </div>
        <div class="cdx-edit-field">
          <label class="cdx-edit-label">承辦人（可選取或自行輸入）</label>
          <input
            type="text"
            class="cdx-input"
            name="assignee"
            list="assignee-candidates"
            value="${escapeHtml(item.assignee || "")}"
            placeholder="輸入或從下方選取承辦人"
          />
          <div class="cdx-chip-row">${chipsHtml}</div>
        </div>
        <div class="cdx-edit-field--full cdx-minute-controls">
          <span class="cdx-minute-meta">編號：${escapeHtml(item.id)}</span>
          <div class="cdx-minute-actions">
            <button type="button" class="cdx-btn-secondary" data-action="cancel-edit" data-id="${escapeHtml(item.id)}">取消</button>
            <button type="submit" class="cdx-btn-primary" data-action="save-edit" data-id="${escapeHtml(item.id)}">儲存變更</button>
          </div>
        </div>
      </form>
    `;
  }

  function renderCard(item, allStatuses, allowEdit) {
    if (editingId === item.id && allowEdit) {
      return `
        <article class="cdx-minute-card" data-minute-id="${escapeHtml(item.id)}">
          ${renderEditForm(item)}
        </article>
      `;
    }

    const currentType = getMeetingType(item.meetingType);
    const currentSt = window.CdxMinutesStatus.getByKeyOrLabel(item.status);
    const optionsHtml = allStatuses
      .map(
        (st) =>
          `<option value="${st.key}" ${st.key === currentSt.key ? "selected" : ""}>${escapeHtml(st.label)}</option>`
      )
      .join("");

    return `
      <article class="cdx-minute-card" data-minute-id="${escapeHtml(item.id)}">
        <div class="cdx-minute-top">
          <div>
            <h3 class="cdx-minute-title">${escapeHtml(item.title)}</h3>
            <div class="cdx-minute-meta">會議日期：${escapeHtml(item.meetingDate || "未填寫")}${FW_SPACE}編號：${escapeHtml(item.id)}</div>
          </div>
          <div class="cdx-minute-badges">
            <span class="cdx-type-pill">${escapeHtml(currentType.label)}</span>
            <span class="cdx-status-pill">
              <span class="cdx-stat-dot" style="background-color: ${currentSt.cssVar};"></span>
              <span>${escapeHtml(currentSt.label)}</span>
            </span>
          </div>
        </div>

        <div class="cdx-minute-controls">
          <span class="cdx-assignee-text">承辦人：${escapeHtml(item.assignee || "未指派")}</span>
          <div class="cdx-minute-actions">
            <select
              class="cdx-select"
              data-role="item-status"
              data-id="${escapeHtml(item.id)}"
              aria-label="變更 ${escapeHtml(item.title)} 狀態"
              ${allowEdit ? "" : "disabled"}
            >
              ${optionsHtml}
            </select>
            <button
              type="button"
              class="cdx-btn-secondary"
              data-action="start-edit"
              data-id="${escapeHtml(item.id)}"
              ${allowEdit ? "" : "disabled"}
            >
              編輯
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function renderList() {
    const listEl = document.querySelector("[data-minutes-list]");
    if (!listEl || !window.CdxMinutesStatus) return;

    const keyword = filterKeyword.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (!canViewMinuteItem(item)) return false;
      const tp = getMeetingType(item.meetingType);
      const st = window.CdxMinutesStatus.getByKeyOrLabel(item.status);
      const matchType = matchesTypeFilter(tp);
      const matchStatus = filterStatus === "ALL" || st.key === filterStatus;
      const matchKeyword =
        !keyword ||
        String(item.title || "").toLowerCase().includes(keyword) ||
        String(item.assignee || "").toLowerCase().includes(keyword) ||
        String(tp.label || "").toLowerCase().includes(keyword);
      return matchType && matchStatus && matchKeyword;
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="cdx-empty-box">目前沒有符合篩選條件或目前身分可檢視的議事錄紀錄。</div>`;
      return;
    }

    const allStatuses = window.CdxMinutesStatus.getAll();
    const categories = getCategories();
    const allowEdit = canEditMinutes();

    listEl.innerHTML = categories
      .map((cat) => {
        const groupItems = filtered.filter(
          (item) => getMeetingType(item.meetingType).categoryKey === cat.key
        );
        if (!groupItems.length) return "";

        return `
          <section class="cdx-group-section" data-category-section="${escapeHtml(cat.key)}">
            <div class="cdx-group-header">
              <h2 class="cdx-group-title">${escapeHtml(cat.label)}</h2>
              <span class="cdx-group-count">${groupItems.length}${HW_SPACE}筆</span>
            </div>
            <div class="cdx-group-grid">
              ${groupItems.map((item) => renderCard(item, allStatuses, allowEdit)).join("")}
            </div>
          </section>
        `;
      })
      .join("");
  }

  function setItems(nextItems) {
    items = Array.isArray(nextItems) ? nextItems : [];
    renderAssigneeCandidates();
    populateFilters();
    renderSummary();
    renderList();
  }

  function persistMutation(action, payload, applyOptimistic) {
    if (window.CdxGasSync && typeof window.CdxGasSync.mutateOptimistic === "function") {
      window.CdxGasSync.mutateOptimistic({
        cacheKey: CACHE_KEY,
        action,
        payload,
        applyOptimistic,
        onOptimistic: (nextData) => setItems(nextData)
      });
    } else {
      const nextData = applyOptimistic(items, payload);
      setItems(nextData);
    }
  }

  function resolveDefaultNewType() {
    if (filterType === "CAT:STANDING_COMMITTEE" || filterType === "STANDING_COMMITTEE") {
      return getMeetingType("STANDING_COMMITTEE");
    }
    if (!filterType.startsWith("CAT:") && filterType !== "ALL") {
      return getMeetingType(filterType);
    }
    const allTypes = getAllMeetingTypes();
    return allTypes[0] || getMeetingType("PLENARY_SPECIAL");
  }

  function bindEvents() {
    const typeSelect = document.querySelector("[data-filter-type]");
    const statusSelect = document.querySelector("[data-filter-status]");
    const keywordInput = document.querySelector("[data-filter-keyword]");
    const listEl = document.querySelector("[data-minutes-list]");
    const addBtn = document.querySelector('[data-action="add-demo-item"]');
    const toggleOrgBtn = document.querySelector('[data-action="toggle-org-panel"]');
    const orgForm = document.querySelector("[data-org-form]");
    const orgList = document.querySelector("[data-org-list]");
    const resetOrgBtn = document.querySelector('[data-action="reset-org-units"]');

    if (typeof window.addEventListener === "function") {
      window.addEventListener("cdx:role-changed", () => {
        updatePermissionUI();
        renderSummary();
        renderList();
      });

      window.addEventListener("cdx:org-structure-changed", () => {
        renderOrgPanel();
        renderAssigneeCandidates();
        if (editingId) renderList();
      });

      window.addEventListener("cdx:meeting-types-changed", () => {
        populateFilters();
        renderList();
      });
    }

    if (toggleOrgBtn) {
      toggleOrgBtn.addEventListener("click", () => {
        orgPanelOpen = !orgPanelOpen;
        renderOrgPanel();
      });
    }

    if (orgForm && window.CdxOrgStructure) {
      orgForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(orgForm);
        const unitName = String(fd.get("unitName") || "").trim();
        const unitCode = String(fd.get("unitCode") || "ORG").trim();
        if (!unitName) return;
        window.CdxOrgStructure.addUnit({ name: unitName, code: unitCode });
        orgForm.reset();
      });
    }

    if (orgList && window.CdxOrgStructure) {
      orgList.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-org-action]");
        if (!btn) return;
        const actionName = btn.getAttribute("data-org-action");
        const targetId = btn.getAttribute("data-id");
        if (!targetId) return;

        if (actionName === "toggle" && typeof window.CdxOrgStructure.toggleUnit === "function") {
          window.CdxOrgStructure.toggleUnit(targetId);
        } else if (actionName === "delete" && typeof window.CdxOrgStructure.removeUnit === "function") {
          window.CdxOrgStructure.removeUnit(targetId);
        }
      });
    }

    if (resetOrgBtn && window.CdxOrgStructure && typeof window.CdxOrgStructure.resetConfig === "function") {
      resetOrgBtn.addEventListener("click", () => {
        window.CdxOrgStructure.resetConfig();
      });
    }

    if (typeSelect) {
      typeSelect.addEventListener("change", (e) => {
        filterType = e.target.value;
        renderList();
      });
    }

    if (statusSelect) {
      statusSelect.addEventListener("change", (e) => {
        filterStatus = e.target.value;
        renderList();
      });
    }

    if (keywordInput) {
      keywordInput.addEventListener("input", (e) => {
        filterKeyword = e.target.value;
        renderList();
      });
    }

    if (listEl) {
      listEl.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-pick-assignee]");
        if (chip) {
          const pickedName = chip.getAttribute("data-pick-assignee") || "";
          const form = chip.closest("[data-edit-form]");
          const input = form ? form.querySelector('input[name="assignee"]') : null;
          if (input) {
            input.value = pickedName;
            input.focus();
          }
          return;
        }

        const trigger = e.target.closest("[data-action]");
        if (!trigger) return;
        if (!canEditMinutes()) return;

        const actionName = trigger.dataset.action;
        const targetId = trigger.dataset.id;

        if (actionName === "start-edit") {
          editingId = targetId;
          renderList();
        } else if (actionName === "cancel-edit") {
          editingId = null;
          renderList();
        }
      });

      listEl.addEventListener("submit", (e) => {
        const form = e.target.closest("[data-edit-form]");
        if (!form) return;
        e.preventDefault();
        if (!canEditMinutes()) return;

        const targetId = form.dataset.editForm;
        const formData = new FormData(form);
        const patch = {
          title: String(formData.get("title") || "").trim() || "未命名會議",
          meetingType: String(formData.get("meetingType") || "PLENARY_REGULAR"),
          status: String(formData.get("status") || "NOT_STARTED"),
          meetingDate: String(formData.get("meetingDate") || "").trim(),
          assignee: String(formData.get("assignee") || "").trim() || "未指派"
        };

        editingId = null;
        persistMutation("updateMinuteItem", { id: targetId, ...patch }, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : items;
          return base.map((row) => (row.id === targetId ? { ...row, ...patch } : row));
        });
      });

      listEl.addEventListener("change", (e) => {
        const target = e.target;
        if (!target || target.dataset.role !== "item-status") return;
        if (!canEditMinutes()) {
          renderList();
          return;
        }

        const targetId = target.dataset.id;
        const nextStatus = target.value;

        persistMutation("updateMinuteStatus", { id: targetId, status: nextStatus }, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : items;
          return base.map((row) => (row.id === targetId ? { ...row, status: nextStatus } : row));
        });
      });
    }

    if (addBtn) {
      addBtn.addEventListener("click", () => {
        if (!canCreateMinutes()) return;

        const seq = items.length + 1;
        const chosenType = resolveDefaultNewType();
        const newItem = {
          id: `min-114-0${seq}-${Math.floor(Math.random() * 90 + 10)}`,
          title: `第${HW_SPACE}114${HW_SPACE}學年度第${HW_SPACE}${seq}${HW_SPACE}次${chosenType.label}`,
          meetingType: chosenType.key,
          meetingDate: "2026-12-05",
          assignee: "待指派",
          status: "NOT_STARTED"
        };

        persistMutation("createMinute", newItem, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : items;
          return [newItem, ...base];
        });
      });
    }
  }

  if (window.CdxMeetingTypes && typeof window.CdxMeetingTypes.syncFromGas === "function") {
    try {
      await window.CdxMeetingTypes.syncFromGas();
    } catch (err) {
      console.warn("同步會議種類設定失敗，沿用本機快取或預設值:", err);
    }
  }

  if (window.CdxOrgStructure && typeof window.CdxOrgStructure.syncFromGas === "function") {
    try {
      await window.CdxOrgStructure.syncFromGas();
    } catch (err) {
      console.warn("同步組織架構設定失敗，沿用本機快取或預設值:", err);
    }
  }

  renderOrgPanel();
  renderAssigneeCandidates();
  populateFilters();
  updatePermissionUI();
  bindEvents();

  if (window.CdxGasSync && typeof window.CdxGasSync.loadWithCache === "function") {
    await window.CdxGasSync.loadWithCache({
      cacheKey: CACHE_KEY,
      action: "getMinutesBoard",
      fallbackData: FALLBACK_ITEMS,
      onCached: (data) => setItems(data),
      onSynced: (freshData) => {
        if (Array.isArray(freshData) && freshData.length > 0) {
          setItems(freshData);
        }
      }
    });
  } else {
    setItems(FALLBACK_ITEMS);
  }
})();