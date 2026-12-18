/* 議事錄分配看板頁邏輯：第 15 屆學生議會、保留各類別區段且區段內由新到舊排序、停用類型議事錄仍完整顯示、依類型智慧推算會議次數、多日非連續開會日期、新增表單選日期/類型/承辦人、去重承辦人名單、身分權限控管 */
(async function () {
  const CACHE_KEY = "minutes_board_items";
  const ROSTER_CACHE_KEY = "council_roster_items";
  const TERM_LABEL = "第 15 屆";
  const FW_SPACE = "\u3000";
  const HW_SPACE = "\u0020";

  const FALLBACK_ITEMS = [
    {
      id: "min-15-01",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}1${HW_SPACE}次預備會議`,
      meetingType: "PLENARY_PRELIMINARY",
      meetingDate: "2026-10-08",
      meetingDates: ["2026-10-08"],
      assignee: "林冠宇",
      status: "PUBLISHED_EXTERNAL",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "min-15-02",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}1${HW_SPACE}次定期會議`,
      meetingType: "PLENARY_REGULAR",
      meetingDate: "2026-10-12",
      meetingDates: ["2026-10-12", "2026-10-15"],
      assignee: "陳姿穎",
      status: "CONFIRMED",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "min-15-03",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}1${HW_SPACE}次臨時會議`,
      meetingType: "PLENARY_SPECIAL",
      meetingDate: "2026-10-29",
      meetingDates: ["2026-10-29"],
      assignee: "張哲瑋",
      status: "UPLOADED_INTERNAL",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "min-15-04",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}2${HW_SPACE}次常務委員會`,
      meetingType: "STANDING_COMMITTEE",
      meetingDate: "2026-11-14",
      meetingDates: ["2026-11-14"],
      assignee: "黃佩珊",
      status: "IN_PROGRESS",
      createdAt: "",
      updatedAt: ""
    },
    {
      id: "min-15-05",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}3${HW_SPACE}次常務委員會`,
      meetingType: "STANDING_COMMITTEE",
      meetingDate: "2026-12-04",
      meetingDates: ["2026-12-04"],
      assignee: "吳承翰",
      status: "NOT_STARTED",
      createdAt: "",
      updatedAt: ""
    }
  ];

  let items = [];
  let filterType = "ALL";
  let filterStatus = "ALL";
  let filterKeyword = "";
  let editingId = null;
  let editDraftDates = [];
  let createDraftDates = [];
  let orgPanelOpen = false;
  let createPanelOpen = false;
  let createTitleTouched = false;
  let createSessionTouched = false;

  try {
    if (window.CdxLayoutLoader && typeof window.CdxLayoutLoader.loadHeader === "function") {
      await window.CdxLayoutLoader.loadHeader("#header-mount", "../html/components/header.html");
    }
  } catch (err) {
    console.error("載入抬頭時發生錯誤:", err);
  }

  function formatDateISO(dateObj) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "";
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatTimestampDisplay(rawTs) {
    if (!rawTs) return "";
    const d = rawTs instanceof Date ? rawTs : new Date(String(rawTs));
    if (Number.isNaN(d.getTime())) return String(rawTs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${y}/${m}/${day} ${hh}:${mm}`;
  }

  function normalizeMeetingDate(rawDate) {
    if (!rawDate) return "";
    if (rawDate instanceof Date) {
      return formatDateISO(rawDate);
    }
    const str = String(rawDate).trim();
    if (!str) return "";

    const directMatch = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/.exec(str);
    if (directMatch) {
      const y = Number(directMatch[1]);
      const m = Number(directMatch[2]);
      const d = Number(directMatch[3]);
      const candidate = new Date(y, m - 1, d);
      if (
        candidate.getFullYear() === y &&
        candidate.getMonth() === m - 1 &&
        candidate.getDate() === d
      ) {
        return formatDateISO(candidate);
      }
    }

    const rocMatch = /^(\d{2,3})[\/\-](\d{1,2})[\/\-](\d{1,2})$/.exec(str);
    if (rocMatch) {
      const y = Number(rocMatch[1]) + 1911;
      const m = Number(rocMatch[2]);
      const d = Number(rocMatch[3]);
      const candidate = new Date(y, m - 1, d);
      if (
        candidate.getFullYear() === y &&
        candidate.getMonth() === m - 1 &&
        candidate.getDate() === d
      ) {
        return formatDateISO(candidate);
      }
    }

    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
      return formatDateISO(parsed);
    }
    return str;
  }

  function normalizeDateList(rawDates, fallbackSingleDate) {
    const list = [];
    const seen = new Set();

    function addIso(val) {
      const norm = normalizeMeetingDate(val);
      if (!norm || !/^\d{4}-\d{2}-\d{2}$/.test(norm)) return;
      if (seen.has(norm)) return;
      seen.add(norm);
      list.push(norm);
    }

    if (Array.isArray(rawDates)) {
      rawDates.forEach(addIso);
    } else if (typeof rawDates === "string" && rawDates.trim()) {
      const trimmed = rawDates.trim();
      if (trimmed.startsWith("[")) {
        try {
          const arr = JSON.parse(trimmed);
          if (Array.isArray(arr)) {
            arr.forEach(addIso);
          }
        } catch (_e) {
          trimmed.split(/[,，、;\s]+/).forEach(addIso);
        }
      } else {
        trimmed.split(/[,，、;\s]+/).forEach(addIso);
      }
    }

    if (!list.length && fallbackSingleDate) {
      addIso(fallbackSingleDate);
    }

    list.sort();
    return list;
  }

  function getItemMeetingDates(item) {
    if (!item || typeof item !== "object") return [];
    return normalizeDateList(item.meetingDates, item.meetingDate);
  }

  function formatMeetingDatesDisplay(item) {
    const dates = getItemMeetingDates(item);
    if (!dates.length) return "未填寫";
    if (dates.length === 1) return dates[0];
    return `${dates.join("、")}（共 ${dates.length} 天）`;
  }

  function getItemSortTimestamp(item) {
    const dates = getItemMeetingDates(item);
    const latestIso = dates.length
      ? dates[dates.length - 1]
      : normalizeMeetingDate(item?.meetingDate);
    if (!latestIso) return 0;
    const parsed = new Date(`${latestIso}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
  }

  function compareItemsNewestFirst(a, b) {
    const diff = getItemSortTimestamp(b) - getItemSortTimestamp(a);
    if (diff !== 0) return diff;
    return String(b?.id || "").localeCompare(String(a?.id || ""));
  }

  function normalizeMinuteRecord(row) {
    if (!row || typeof row !== "object") return row;
    const primaryNorm = normalizeMeetingDate(row.meetingDate);
    const dateList = normalizeDateList(row.meetingDates, primaryNorm);
    const createdAt = row.createdAt || row.updatedAt || "";
    const updatedAt = row.updatedAt || createdAt || "";
    return Object.assign({}, row, {
      meetingDate: dateList[0] || primaryNorm || "",
      meetingDates: dateList,
      createdAt,
      updatedAt
    });
  }

  function stripAssemblyWord(text) {
    const raw = String(text || "");
    if (!raw) return "";
    return raw
      .replace(/大會\s*定期會議/g, "定期會議")
      .replace(/大會\s*定期會/g, "定期會議")
      .replace(/大會\s*預備會議/g, "預備會議")
      .replace(/大會\s*臨時會議/g, "臨時會議")
      .replace(/\s*大會\s*/g, FW_SPACE)
      .replace(/\u3000{2,}/g, FW_SPACE)
      .trim();
  }

  function shortenTypeText(text) {
    return stripAssemblyWord(text || "").trim();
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

  function normalizeTypeLabel(rawLabel, subLabel) {
    const cleanedSub = shortenTypeText(subLabel || "");
    if (cleanedSub) return cleanedSub;
    const cleaned = shortenTypeText(rawLabel || "");
    return cleaned || "定期會議";
  }

  function getMeetingType(value) {
    const base =
      window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getByKeyOrLabel === "function"
        ? window.CdxMeetingTypes.getByKeyOrLabel(value)
        : {
            key: "PLENARY_REGULAR",
            categoryKey: "PLENARY_ASSEMBLY",
            categoryLabel: "議事會務",
            subLabel: "定期會議",
            label: "定期會議",
            active: true
          };

    const cleanLabel = normalizeTypeLabel(base.label, base.subLabel);
    return Object.assign({}, base, {
      subLabel: cleanLabel,
      label: cleanLabel
    });
  }

  function getEnabledMeetingTypes() {
    const list =
      window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getAll === "function"
        ? window.CdxMeetingTypes.getAll({ includeInactive: false })
        : [getMeetingType("PLENARY_REGULAR")];

    return list
      .filter((tp) => tp && tp.active !== false)
      .map((tp) => {
        const cleanLabel = normalizeTypeLabel(tp.label, tp.subLabel);
        return Object.assign({}, tp, {
          subLabel: cleanLabel,
          label: cleanLabel
        });
      });
  }

  function getAllCategoriesForDisplay() {
    const baseCats =
      window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getCategories === "function"
        ? window.CdxMeetingTypes.getCategories({ includeInactive: true })
        : [
            { key: "PLENARY_ASSEMBLY", label: "議事會務" },
            { key: "STANDING_COMMITTEE", label: "常務委員會" }
          ];

    const normalized = baseCats.map((cat) => {
      const cleaned = shortenTypeText(cat.label);
      return Object.assign({}, cat, {
        label: cleaned === "大會" ? "議事會務" : cleaned || cat.label
      });
    });

    const hasCustom = items.some(
      (it) => getMeetingType(it.meetingType).categoryKey === "CUSTOM"
    );
    if (hasCustom && !normalized.some((c) => c.key === "CUSTOM")) {
      normalized.push({ key: "CUSTOM", label: `自訂${FW_SPACE}歷史類型` });
    }
    return normalized;
  }

  function extractConcurrentList(member) {
    if (!member) return [];
    if (Array.isArray(member.concurrentList)) {
      return member.concurrentList.map((x) => String(x || "").trim()).filter(Boolean);
    }
    if (typeof member.concurrentList === "string" && member.concurrentList.trim()) {
      const raw = member.concurrentList.trim();
      if (raw.startsWith("[")) {
        try {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            return arr.map((x) => String(x || "").trim()).filter(Boolean);
          }
        } catch (_e) {
          return raw.split(/[,，、;；\u3000]+/).map((s) => s.trim()).filter(Boolean);
        }
      }
      return raw.split(/[,，、;；\u3000]+/).map((s) => s.trim()).filter(Boolean);
    }
    return [];
  }

  function getActiveDepartmentNames() {
    const names = new Set(["秘書處", "議事處", "議事組"]);
    if (window.CdxOrgStructure && typeof window.CdxOrgStructure.getUnits === "function") {
      window.CdxOrgStructure.getUnits().forEach((u) => {
        if (u && u.name) names.add(String(u.name).trim());
      });
    }
    return Array.from(names).filter(Boolean);
  }

  function isEligibleAssigneeMember(member, deptNames) {
    if (!member || typeof member !== "object") return false;
    const personName = String(member.name || "").trim();
    if (!personName) return false;

    const dept = String(member.department || "").trim();
    const committee = String(member.committee || "").trim();
    const roleTitle = String(member.roleTitle || "").trim();
    const concurrents = extractConcurrentList(member);
    const combinedText = [dept, committee, roleTitle, concurrents.join(" ")].join(" ");

    const belongsToDept =
      (dept && deptNames.includes(dept)) ||
      (committee && deptNames.includes(committee)) ||
      deptNames.some((d) => combinedText.includes(d));

    const hasTargetConcurrentOrRole =
      /議長|秘書長|副秘書長/.test(combinedText) ||
      concurrents.some(
        (c) =>
          /議長|秘書長|副秘書長/.test(c) ||
          deptNames.some((d) => c.includes(d))
      );

    return belongsToDept || hasTargetConcurrentOrRole;
  }

  function getAssigneeCandidates() {
    const result = [];
    const seen = new Set();

    function addPerson(rawName) {
      const clean = String(rawName || "").trim();
      if (!clean || clean === "未指派" || clean === "待指派") return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      result.push(clean);
    }

    const deptNames = getActiveDepartmentNames();

    if (window.CdxCacheStore && typeof window.CdxCacheStore.read === "function") {
      const rosterCache = window.CdxCacheStore.read(ROSTER_CACHE_KEY);
      const rosterRows = Array.isArray(rosterCache?.data) ? rosterCache.data : [];
      rosterRows.forEach((member) => {
        if (isEligibleAssigneeMember(member, deptNames)) {
          addPerson(member.name);
        }
      });
    }

    if (!result.length) {
      ["林冠宇", "陳姿穎", "張哲瑋", "黃佩珊", "吳承翰"].forEach(addPerson);
    }

    return result;
  }

  function renderAssigneeCandidates() {
    const datalistEl = document.querySelector("#assignee-candidates");
    const candidates = getAssigneeCandidates();

    if (datalistEl) {
      datalistEl.innerHTML = candidates
        .map((name) => `<option value="${escapeHtml(name)}"></option>`)
        .join("");
    }

    const createChipsEl = document.querySelector("[data-create-assignee-chips]");
    if (createChipsEl) {
      createChipsEl.innerHTML = candidates
        .slice(0, 12)
        .map(
          (name) =>
            `<button type="button" class="cdx-chip-btn" data-create-pick-assignee="${escapeHtml(name)}">${escapeHtml(name)}</button>`
        )
        .join("");
    }
  }

  function normalizeSessionNo(rawVal) {
    const num = parseInt(String(rawVal ?? "").trim(), 10);
    if (!Number.isFinite(num) || num < 1) return 1;
    return num;
  }

  function extractSessionNumberFromItem(item) {
    if (!item || typeof item !== "object") return 0;
    if (item.sessionNo !== undefined && item.sessionNo !== null && item.sessionNo !== "") {
      const direct = parseInt(String(item.sessionNo).replace(/[^\d]/g, ""), 10);
      if (Number.isFinite(direct) && direct > 0) return direct;
    }
    const cleanTitle = stripAssemblyWord(item.title || "");
    const match = /第\s*(\d+)\s*次/.exec(cleanTitle);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

  function getTypeMatchSignature(typeValOrObj) {
    const info =
      typeValOrObj && typeof typeValOrObj === "object"
        ? typeValOrObj
        : getMeetingType(typeValOrObj);
    const key = String(info?.key || "").trim().toUpperCase();
    const label = shortenTypeText(String(info?.label || info?.subLabel || "")).trim();
    return { key, label };
  }

  function itemMatchesMeetingType(item, targetTypeKeyOrLabel) {
    if (!item || typeof item !== "object") return false;
    const targetInfo = getMeetingType(targetTypeKeyOrLabel);
    const targetSig = getTypeMatchSignature(targetInfo);
    const itemInfo = getMeetingType(item.meetingType);
    const itemSig = getTypeMatchSignature(itemInfo);
    const cleanTitle = shortenTypeText(String(item.title || ""));

    if (targetSig.key && itemSig.key && targetSig.key === itemSig.key) {
      return true;
    }
    if (targetSig.label && itemSig.label && targetSig.label === itemSig.label) {
      return true;
    }
    if (targetSig.label && cleanTitle.includes(targetSig.label)) {
      return true;
    }
    return false;
  }

  function getNextSessionNoForType(typeKeyOrLabel) {
    let maxSeq = 0;
    let matchedCount = 0;

    items.forEach((item) => {
      if (!itemMatchesMeetingType(item, typeKeyOrLabel)) return;
      matchedCount += 1;
      const seq = extractSessionNumberFromItem(item);
      if (seq > maxSeq) {
        maxSeq = seq;
      }
    });

    if (maxSeq > 0) {
      return maxSeq + 1;
    }
    return matchedCount + 1;
  }

  function buildSuggestedTitle(typeKey, sessionNo) {
    const seq = normalizeSessionNo(sessionNo);
    const chosenType = getMeetingType(typeKey);
    return `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}${seq}${HW_SPACE}次${chosenType.label}`;
  }

  function renderCreateDateChips() {
    const chipsEl = document.querySelector("[data-create-date-chips]");
    if (!chipsEl) return;
    if (!createDraftDates.length) {
      chipsEl.innerHTML = "";
      return;
    }
    chipsEl.innerHTML = createDraftDates
      .map(
        (d) =>
          `<button type="button" class="cdx-chip-btn" data-create-remove-date="${escapeHtml(d)}" title="點擊移除此日期">${escapeHtml(d)} ×</button>`
      )
      .join("");
  }

  function addCreateDraftDate(rawDateStr) {
    const iso = normalizeMeetingDate(rawDateStr);
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    createDraftDates = normalizeDateList(createDraftDates.concat([iso]), "");
    renderCreateDateChips();
    return true;
  }

  function populateCreateFormOptions() {
    const sessionInput = document.querySelector("[data-create-session-no]");
    const typeSelect = document.querySelector("[data-create-type]");
    const statusSelect = document.querySelector("[data-create-status]");
    const dateInput = document.querySelector("[data-create-date]");
    const titleInput = document.querySelector("#create-title");

    const enabledTypes = getEnabledMeetingTypes();
    const defaultType = resolveDefaultNewType(enabledTypes);
    const activeTypeKey =
      typeSelect && enabledTypes.some((t) => t.key === typeSelect.value)
        ? typeSelect.value
        : defaultType.key;

    if (typeSelect) {
      typeSelect.innerHTML = enabledTypes
        .map(
          (tp) =>
            `<option value="${escapeHtml(tp.key)}" ${tp.key === activeTypeKey ? "selected" : ""}>${escapeHtml(tp.label)}</option>`
        )
        .join("");
    }

    const chosenTypeKey = typeSelect ? typeSelect.value : activeTypeKey;

    if (sessionInput && !createSessionTouched) {
      sessionInput.value = String(getNextSessionNoForType(chosenTypeKey));
    }

    const currentSessionNo = normalizeSessionNo(
      sessionInput ? sessionInput.value : getNextSessionNoForType(chosenTypeKey)
    );

    if (statusSelect && window.CdxMinutesStatus) {
      statusSelect.innerHTML = window.CdxMinutesStatus
        .getAll()
        .map(
          (st, idx) =>
            `<option value="${st.key}" ${idx === 0 ? "selected" : ""}>${escapeHtml(st.label)}</option>`
        )
        .join("");
    }

    if (dateInput && !dateInput.value) {
      dateInput.value = formatDateISO(new Date());
    }

    renderCreateDateChips();

    if (titleInput && !createTitleTouched) {
      titleInput.value = buildSuggestedTitle(chosenTypeKey, currentSessionNo);
    }
  }

  function renderCreatePanel() {
    const panelEl = document.querySelector("[data-create-panel]");
    if (!panelEl) return;
    const show = createPanelOpen && canCreateMinutes();
    panelEl.classList.toggle("is-hidden", !show);
    if (show) {
      populateCreateFormOptions();
    }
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
      listEl.innerHTML = `<div class="cdx-org-empty">尚未設定組織單位，可於上方新增，例如：秘書處</div>`;
      return;
    }

    listEl.innerHTML = units
      .map((u) => {
        const isInactive = u.active === false;
        return `
          <div class="cdx-org-item${isInactive ? " is-inactive" : ""}" data-org-id="${escapeHtml(u.id)}">
            <div class="cdx-org-item-main">
              <span class="cdx-org-name">${escapeHtml(u.name)}</span>
              <span class="cdx-org-meta">代碼：${escapeHtml(u.code || "ORG")}，狀態：${isInactive ? "已停用" : "啟用中"}</span>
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
      const enabledTypes = getEnabledMeetingTypes();

      typeSelect.innerHTML =
        `<option value="ALL">全部類型</option>` +
        enabledTypes
          .map(
            (tp) =>
              `<option value="${escapeHtml(tp.key)}">${escapeHtml(tp.label)}</option>`
          )
          .join("");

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

    if (createPanelOpen) {
      populateCreateFormOptions();
    }
  }

  function updatePermissionUI() {
    const toggleCreateBtn = document.querySelector('[data-action="toggle-create-panel"]');
    const allowCreate = canCreateMinutes();
    const allowEdit = canEditMinutes();

    if (!allowEdit) {
      editingId = null;
      editDraftDates = [];
    }

    if (!allowCreate) {
      createPanelOpen = false;
    }

    if (toggleCreateBtn) {
      toggleCreateBtn.disabled = !allowCreate;
    }

    renderCreatePanel();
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

  function renderEditForm(item) {
    const currentType = getMeetingType(item.meetingType);
    const currentSt = window.CdxMinutesStatus.getByKeyOrLabel(item.status);
    const enabledTypes = getEnabledMeetingTypes();
    const hasCurrentType = enabledTypes.some((tp) => tp.key === currentType.key);
    const optionTypes = hasCurrentType ? enabledTypes : [currentType].concat(enabledTypes);
    const allStatuses = window.CdxMinutesStatus.getAll();
    const candidates = getAssigneeCandidates();
    const activeDates = editDraftDates.length ? editDraftDates : getItemMeetingDates(item);
    const primaryDate = activeDates[0] || "";
    const todayStr = formatDateISO(new Date());
    const cleanTitle = stripAssemblyWord(item.title);
    const updatedText = formatTimestampDisplay(item.updatedAt);

    const typeOptions = optionTypes
      .map((tp) => {
        const suffix = tp.active === false ? "（已停用）" : "";
        return `<option value="${escapeHtml(tp.key)}" ${tp.key === currentType.key ? "selected" : ""}>${escapeHtml(tp.label + suffix)}</option>`;
      })
      .join("");

    const statusOptions = allStatuses
      .map(
        (st) =>
          `<option value="${st.key}" ${st.key === currentSt.key ? "selected" : ""}>${escapeHtml(st.label)}</option>`
      )
      .join("");

    const chipsHtml = candidates
      .slice(0, 12)
      .map(
        (name) =>
          `<button type="button" class="cdx-chip-btn" data-pick-assignee="${escapeHtml(name)}">${escapeHtml(name)}</button>`
      )
      .join("");

    const dateChipsHtml = activeDates
      .map(
        (d) =>
          `<button type="button" class="cdx-chip-btn" data-edit-remove-date="${escapeHtml(d)}" title="點擊移除此日期">${escapeHtml(d)} ×</button>`
      )
      .join("");

    return `
      <form class="cdx-edit-grid" data-edit-form="${escapeHtml(item.id)}">
        <div class="cdx-edit-field cdx-edit-field--full">
          <label class="cdx-edit-label">會議名稱（${escapeHtml(TERM_LABEL)}）</label>
          <input type="text" class="cdx-input" name="title" value="${escapeHtml(cleanTitle)}" required />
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
          <label class="cdx-edit-label">會議日期（支援多日、非連續，輸入 YYYY-MM-DD 後可按「加入日期」）</label>
          <div style="display: flex; gap: 6px; align-items: center;">
            <input
              type="text"
              class="cdx-input"
              name="meetingDate"
              inputmode="numeric"
              placeholder="例如：2026-12-06"
              style="flex: 1;"
              value="${escapeHtml(primaryDate)}"
            />
            <button type="button" class="cdx-chip-btn" data-edit-add-date>加入日期</button>
            <button type="button" class="cdx-chip-btn" data-pick-date="${escapeHtml(todayStr)}">今天</button>
          </div>
          <div class="cdx-chip-row">${dateChipsHtml}</div>
        </div>
        <div class="cdx-edit-field">
          <label class="cdx-edit-label">承辦人，可選取或自行輸入</label>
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
          <span class="cdx-minute-meta">編號：${escapeHtml(item.id)}${updatedText ? ` · 更新：${escapeHtml(updatedText)}` : ""}</span>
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
    const isTypeInactive = currentType.active === false;
    const typeBadgeText = isTypeInactive
      ? `${currentType.label}（已停用）`
      : currentType.label;
    const currentSt = window.CdxMinutesStatus.getByKeyOrLabel(item.status);
    const displayDate = formatMeetingDatesDisplay(item);
    const displayTitle = stripAssemblyWord(item.title);
    const createdText = formatTimestampDisplay(item.createdAt);
    const updatedText = formatTimestampDisplay(item.updatedAt);
    const tsParts = [];
    if (updatedText) tsParts.push(`更新：${updatedText}`);
    if (createdText && createdText !== updatedText) tsParts.push(`建立：${createdText}`);
    const tsSuffix = tsParts.length ? ` · ${tsParts.join(" · ")}` : "";

    const optionsHtml = allStatuses
      .map(
        (st) =>
          `<option value="${st.key}" ${st.key === currentSt.key ? "selected" : ""}>${escapeHtml(st.label)}</option>`
      )
      .join("");

    return `
      <article class="cdx-minute-card" data-minute-id="${escapeHtml(item.id)}">
        <div class="cdx-minute-top cdx-minute-top--safe">
          <div class="cdx-minute-main">
            <h3 class="cdx-minute-title">${escapeHtml(displayTitle)}</h3>
            <div class="cdx-minute-meta cdx-minute-dates">會議日期：${escapeHtml(displayDate)}，編號：${escapeHtml(item.id)}${escapeHtml(tsSuffix)}</div>
          </div>
          <div class="cdx-minute-badges cdx-minute-badges--nowrap">
            <span class="cdx-type-pill">${escapeHtml(typeBadgeText)}</span>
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
              aria-label="變更 ${escapeHtml(displayTitle)} 狀態"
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
    const filtered = items
      .filter((item) => {
        if (!canViewMinuteItem(item)) return false;
        const tp = getMeetingType(item.meetingType);
        const st = window.CdxMinutesStatus.getByKeyOrLabel(item.status);
        const cleanTitle = stripAssemblyWord(item.title);
        const allDatesText = getItemMeetingDates(item).join(" ");
        const matchType = filterType === "ALL" || tp.key === filterType;
        const matchStatus = filterStatus === "ALL" || st.key === filterStatus;
        const matchKeyword =
          !keyword ||
          cleanTitle.toLowerCase().includes(keyword) ||
          String(item.assignee || "").toLowerCase().includes(keyword) ||
          String(tp.label || "").toLowerCase().includes(keyword) ||
          allDatesText.includes(keyword);
        return matchType && matchStatus && matchKeyword;
      })
      .slice()
      .sort(compareItemsNewestFirst);

    if (!filtered.length) {
      listEl.innerHTML = `<div class="cdx-empty-box">目前沒有符合篩選條件，或目前身分可檢視的議事錄紀錄</div>`;
      return;
    }

    const allStatuses = window.CdxMinutesStatus.getAll();
    const categories = getAllCategoriesForDisplay();
    const allowEdit = canEditMinutes();

    listEl.innerHTML = categories
      .map((cat) => {
        const groupItems = filtered
          .filter((item) => getMeetingType(item.meetingType).categoryKey === cat.key)
          .slice()
          .sort(compareItemsNewestFirst);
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
    items = Array.isArray(nextItems) ? nextItems.map(normalizeMinuteRecord) : [];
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

  function resolveDefaultNewType(enabledTypes) {
    const list =
      Array.isArray(enabledTypes) && enabledTypes.length
        ? enabledTypes
        : getEnabledMeetingTypes();
    if (filterType !== "ALL" && list.some((t) => t.key === filterType)) {
      return getMeetingType(filterType);
    }
    return list[0] || getMeetingType("PLENARY_REGULAR");
  }

  function bindEvents() {
    const typeSelect = document.querySelector("[data-filter-type]");
    const statusSelect = document.querySelector("[data-filter-status]");
    const keywordInput = document.querySelector("[data-filter-keyword]");
    const listEl = document.querySelector("[data-minutes-list]");
    const toggleCreateBtn = document.querySelector('[data-action="toggle-create-panel"]');
    const createPanel = document.querySelector("[data-create-panel]");
    const createForm = document.querySelector("[data-create-form]");
    const createSessionInput = document.querySelector("[data-create-session-no]");
    const createTypeSelect = document.querySelector("[data-create-type]");
    const createTitleInput = document.querySelector("#create-title");
    const createAddDateBtn = document.querySelector("[data-create-add-date]");
    const createTodayBtn = document.querySelector("[data-create-today]");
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

    if (toggleCreateBtn) {
      toggleCreateBtn.addEventListener("click", () => {
        if (!canCreateMinutes()) return;
        createPanelOpen = !createPanelOpen;
        if (createPanelOpen) {
          orgPanelOpen = false;
          createTitleTouched = false;
          createSessionTouched = false;
          renderOrgPanel();
        }
        renderCreatePanel();
      });
    }

    if (createPanel) {
      createPanel.addEventListener("click", (e) => {
        const cancelBtn = e.target.closest('[data-action="cancel-create"]');
        if (cancelBtn) {
          createPanelOpen = false;
          createTitleTouched = false;
          createSessionTouched = false;
          createDraftDates = [];
          renderCreatePanel();
          return;
        }

        const removeDateBtn = e.target.closest("[data-create-remove-date]");
        if (removeDateBtn) {
          const targetDate = removeDateBtn.getAttribute("data-create-remove-date") || "";
          createDraftDates = createDraftDates.filter((d) => d !== targetDate);
          renderCreateDateChips();
          return;
        }

        const pickAssigneeBtn = e.target.closest("[data-create-pick-assignee]");
        if (pickAssigneeBtn) {
          const pickedName = pickAssigneeBtn.getAttribute("data-create-pick-assignee") || "";
          const assigneeInput = createPanel.querySelector("[data-create-assignee]");
          if (assigneeInput) {
            assigneeInput.value = pickedName;
            assigneeInput.focus();
          }
        }
      });
    }

    if (createAddDateBtn) {
      createAddDateBtn.addEventListener("click", () => {
        const dateInput = document.querySelector("[data-create-date]");
        if (!dateInput) return;
        if (addCreateDraftDate(dateInput.value)) {
          dateInput.value = "";
          dateInput.focus();
        }
      });
    }

    if (createTodayBtn) {
      createTodayBtn.addEventListener("click", () => {
        const dateInput = document.querySelector("[data-create-date]");
        const todayIso = formatDateISO(new Date());
        if (dateInput) {
          dateInput.value = todayIso;
          dateInput.focus();
        }
        if (createDraftDates.length > 0) {
          addCreateDraftDate(todayIso);
        }
      });
    }

    if (createTitleInput) {
      createTitleInput.addEventListener("input", () => {
        createTitleTouched = true;
      });
    }

    if (createSessionInput) {
      createSessionInput.addEventListener("input", () => {
        createSessionTouched = true;
        if (createTitleInput) {
          const currentTypeVal = createTypeSelect ? createTypeSelect.value : "PLENARY_REGULAR";
          createTitleInput.value = buildSuggestedTitle(currentTypeVal, createSessionInput.value);
        }
      });
    }

    if (createTypeSelect) {
      createTypeSelect.addEventListener("change", () => {
        const nextTypeKey = createTypeSelect.value || "PLENARY_REGULAR";
        const nextSeq = getNextSessionNoForType(nextTypeKey);
        if (createSessionInput) {
          createSessionInput.value = String(nextSeq);
          createSessionTouched = false;
        }
        if (createTitleInput) {
          createTitleInput.value = buildSuggestedTitle(nextTypeKey, nextSeq);
          createTitleTouched = false;
        }
      });
    }

    if (createForm) {
      createForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!canCreateMinutes()) return;

        const fd = new FormData(createForm);
        const sessionNo = normalizeSessionNo(fd.get("sessionNo"));
        const rawTitle = stripAssemblyWord(String(fd.get("title") || "").trim());
        const chosenType = getMeetingType(String(fd.get("meetingType") || "PLENARY_REGULAR"));
        const chosenStatus = String(fd.get("status") || "NOT_STARTED");
        const rawDate = String(fd.get("meetingDate") || "").trim();
        const combinedDates = normalizeDateList(
          createDraftDates.concat(rawDate ? [rawDate] : []),
          rawDate ? rawDate : formatDateISO(new Date())
        );
        const primaryDate = combinedDates[0] || formatDateISO(new Date());
        const chosenAssignee = String(fd.get("assignee") || "").trim() || "未指派";
        const nowIso = new Date().toISOString();

        const newItem = {
          id: `min-15-${sessionNo}-${Math.floor(Math.random() * 90 + 10)}`,
          title: rawTitle || buildSuggestedTitle(chosenType.key, sessionNo),
          meetingType: chosenType.key,
          meetingDate: primaryDate,
          meetingDates: combinedDates,
          assignee: chosenAssignee,
          status: chosenStatus,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        createPanelOpen = false;
        createTitleTouched = false;
        createSessionTouched = false;
        createDraftDates = [];
        createForm.reset();
        renderCreatePanel();

        persistMutation("createMinute", newItem, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : items;
          return [newItem, ...base];
        });
      });
    }

    if (toggleOrgBtn) {
      toggleOrgBtn.addEventListener("click", () => {
        orgPanelOpen = !orgPanelOpen;
        if (orgPanelOpen) {
          createPanelOpen = false;
          renderCreatePanel();
        }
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
        const editAddBtn = e.target.closest("[data-edit-add-date]");
        if (editAddBtn) {
          const form = editAddBtn.closest("[data-edit-form]");
          const dateInput = form ? form.querySelector('input[name="meetingDate"]') : null;
          if (dateInput) {
            const iso = normalizeMeetingDate(dateInput.value);
            if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
              editDraftDates = normalizeDateList(editDraftDates.concat([iso]), "");
              dateInput.value = editDraftDates[0] || "";
              renderList();
            }
          }
          return;
        }

        const editRemoveBtn = e.target.closest("[data-edit-remove-date]");
        if (editRemoveBtn) {
          const targetDate = editRemoveBtn.getAttribute("data-edit-remove-date") || "";
          editDraftDates = editDraftDates.filter((d) => d !== targetDate);
          renderList();
          return;
        }

        const dateChip = e.target.closest("[data-pick-date]");
        if (dateChip) {
          const pickedDate = dateChip.getAttribute("data-pick-date") || "";
          const form = dateChip.closest("[data-edit-form]");
          const dateInput = form ? form.querySelector('input[name="meetingDate"]') : null;
          if (dateInput) {
            dateInput.value = pickedDate;
            dateInput.focus();
          }
          if (pickedDate) {
            editDraftDates = normalizeDateList(editDraftDates.concat([pickedDate]), "");
            renderList();
          }
          return;
        }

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
          const targetRow = items.find((r) => r.id === targetId);
          editDraftDates = targetRow ? getItemMeetingDates(targetRow) : [];
          renderList();
        } else if (actionName === "cancel-edit") {
          editingId = null;
          editDraftDates = [];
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
        const rawDateVal = String(formData.get("meetingDate") || "").trim();
        const combinedDates = normalizeDateList(
          editDraftDates.concat(rawDateVal ? [rawDateVal] : []),
          rawDateVal
        );
        const primaryDate = combinedDates[0] || (rawDateVal ? normalizeMeetingDate(rawDateVal) : "");
        const nowIso = new Date().toISOString();

        const patch = {
          title: stripAssemblyWord(String(formData.get("title") || "").trim()) || "未命名會議",
          meetingType: String(formData.get("meetingType") || "PLENARY_REGULAR"),
          status: String(formData.get("status") || "NOT_STARTED"),
          meetingDate: primaryDate,
          meetingDates: combinedDates,
          assignee: String(formData.get("assignee") || "").trim() || "未指派",
          updatedAt: nowIso
        };

        editingId = null;
        editDraftDates = [];
        persistMutation("updateMinuteItem", { id: targetId, ...patch }, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : items;
          return base.map((row) => {
            if (row.id !== targetId) return row;
            const preservedCreatedAt = row.createdAt || row.updatedAt || nowIso;
            return { ...row, ...patch, createdAt: preservedCreatedAt, updatedAt: nowIso };
          });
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
        const nowIso = new Date().toISOString();

        persistMutation("updateMinuteStatus", { id: targetId, status: nextStatus }, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : items;
          return base.map((row) => {
            if (row.id !== targetId) return row;
            const preservedCreatedAt = row.createdAt || row.updatedAt || nowIso;
            return {
              ...row,
              status: nextStatus,
              createdAt: preservedCreatedAt,
              updatedAt: nowIso
            };
          });
        });
      });
    }
  }

  renderOrgPanel();
  renderCreatePanel();
  renderAssigneeCandidates();
  populateFilters();
  updatePermissionUI();
  bindEvents();

  const cachedMinutes =
    window.CdxCacheStore && typeof window.CdxCacheStore.read === "function"
      ? window.CdxCacheStore.read(CACHE_KEY)
      : null;

  if (cachedMinutes && Array.isArray(cachedMinutes.data) && cachedMinutes.data.length > 0) {
    setItems(cachedMinutes.data);
  } else {
    setItems(FALLBACK_ITEMS);
  }

  if (window.CdxMeetingTypes && typeof window.CdxMeetingTypes.syncFromGas === "function") {
    window.CdxMeetingTypes.syncFromGas().catch((err) => {
      console.warn("背景同步會議種類設定失敗，沿用長期暫存:", err);
    });
  }

  if (window.CdxOrgStructure && typeof window.CdxOrgStructure.syncFromGas === "function") {
    window.CdxOrgStructure.syncFromGas().catch((err) => {
      console.warn("背景同步組織架構設定失敗，沿用長期暫存:", err);
    });
  }

  if (window.CdxGasSync && typeof window.CdxGasSync.loadWithCache === "function") {
    await window.CdxGasSync.loadWithCache({
      cacheKey: CACHE_KEY,
      action: "getMinutesBoard",
      fallbackData:
        cachedMinutes && Array.isArray(cachedMinutes.data) && cachedMinutes.data.length > 0
          ? cachedMinutes.data.map(normalizeMinuteRecord)
          : FALLBACK_ITEMS.map(normalizeMinuteRecord),
      onCached: (data) => setItems(data),
      onSynced: (freshData) => {
        if (Array.isArray(freshData) && freshData.length > 0) {
          setItems(freshData);
        }
      }
    });
  }
})();
