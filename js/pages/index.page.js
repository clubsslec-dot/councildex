/* 首頁互動邏輯：屆次設定與 GAS 同步、多日非連續開會日期、精簡行事曆會議名稱、議事行事曆完成狀態色彩、會前2工作日發通紅色高亮、會議準備流程連動、當日備忘錄與小點標示、動態會議種類設定 */
(async function () {
  const MINUTES_CACHE_KEY = "minutes_board_items";
  const LIFECYCLE_CACHE_KEY = "meeting_lifecycle_checklist";
  const TERM_CACHE_KEY = "council_term_config";
  const MEMO_CACHE_KEY = "calendar_daily_memos_v1";
  const PREP_STORAGE_KEY = "meeting_prep_workflow_v2";
  const FW_SPACE = "\u3000";
  const HW_SPACE = "\u0020";

  const FALLBACK_MINUTES = [
    {
      id: "min-15-01",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}1${HW_SPACE}次定期會議`,
      meetingType: "PLENARY_REGULAR",
      meetingDate: "2026-12-12",
      meetingDates: ["2026-12-12", "2026-12-15"],
      assignee: "議事組",
      status: "IN_PROGRESS"
    },
    {
      id: "min-15-02",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}3${HW_SPACE}次常務委員會`,
      meetingType: "STANDING_COMMITTEE",
      meetingDate: "2026-12-18",
      meetingDates: ["2026-12-18"],
      assignee: "常務委員會",
      status: "UPLOADED_INTERNAL"
    },
    {
      id: "min-15-03",
      title: `第${HW_SPACE}15${HW_SPACE}屆第${HW_SPACE}1${HW_SPACE}次臨時會議`,
      meetingType: "PLENARY_SPECIAL",
      meetingDate: "2026-12-24",
      meetingDates: ["2026-12-24"],
      assignee: "秘書處",
      status: "CONFIRMED"
    }
  ];

  const DEFAULT_LIFECYCLE_STAGES = [
    {
      id: "pre",
      phase: "會前準備",
      summary: "確認會議種類與排程，彙整議程與提案資料，通知與會人員",
      items: [
        { id: "pre-1", text: `核對會議類別（議事會務${FW_SPACE}常委會）與子類型`, done: false },
        { id: "pre-2", text: "確認議程草案，提案附件與簽到，表決準備", done: false },
        { id: "pre-3", text: "建立對應議事錄工作項目並指派承辦人", done: false }
      ]
    },
    {
      id: "during",
      phase: "會中進行",
      summary: "掌握議程推進，重點發言與決議事項，確保記錄完整可銜接",
      items: [
        { id: "dur-1", text: "記錄動議，附議，表決結果與重要決議文", done: false },
        { id: "dur-2", text: "追蹤出席，請假狀況與臨時提案處理", done: false },
        { id: "dur-3", text: "標記需會後確認或補件的關鍵段落", done: false }
      ]
    },
    {
      id: "post",
      phase: "會後整理與發布",
      summary: "依五階段狀態推進議事錄製作，內部確認與雲端歸檔發布",
      items: [
        { id: "post-1", text: "完成初稿並推進至「已上傳內部」供審核", done: false },
        { id: "post-2", text: "確認完畢後更新為「已確認完畢」與「已上傳外部」", done: false },
        { id: "post-3", text: "歸檔雲端硬碟連結並同步至議事錄分配看板", done: false }
      ]
    }
  ];

  let minutesList = [];
  let lifecycleStages = cloneLifecycle(DEFAULT_LIFECYCLE_STAGES);
  let dailyMemos = {};
  let currentTermNo = 15;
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

  function normalizeTermNumber(rawVal) {
    if (rawVal && typeof rawVal === "object") {
      rawVal = rawVal.termNumber ?? rawVal.term ?? rawVal.value ?? 15;
    }
    const parsed = parseInt(String(rawVal ?? "").replace(/[^\d]/g, ""), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return 15;
    return parsed;
  }

  function formatTermLabel(termNo) {
    return `第 ${normalizeTermNumber(termNo)} 屆`;
  }

  function hideAssemblyText(text) {
    const raw = String(text ?? "");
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

  function shortenCommitteeName(text) {
    return String(text ?? "")
      .replace(/常務委員會/g, "常委會")
      .trim();
  }

  function formatCompactMeetingLabel(item, typeInfo) {
    const typeRaw = hideAssemblyText(typeInfo?.subLabel || typeInfo?.label || item?.meetingType || "");
    const titleRaw = hideAssemblyText(item?.title || "");
    const combined = `${typeRaw} ${titleRaw}`;

    if (/常務委員會|常委會/.test(combined)) return "常委會";
    if (/定期會議|定期會/.test(combined)) return "定期會議";
    if (/臨時會議|臨時會/.test(combined)) return "臨時會議";
    if (/預備會議|預備會/.test(combined)) return "預備會議";

    const withoutTerm = titleRaw
      .replace(/第\s*\d+\s*屆/g, "")
      .replace(/第\s*\d+\s*次/g, "")
      .replace(/\s+/g, " ")
      .trim();

    return shortenCommitteeName(withoutTerm || typeRaw || "會議");
  }

  function formatDisplayCategoryLabel(rawLabel) {
    const cleaned = shortenCommitteeName(hideAssemblyText(rawLabel));
    if (!cleaned || cleaned === "大會") return "議事會務";
    return cleaned;
  }

  function formatDisplayTypeLabel(typeInfo) {
    if (!typeInfo) return "定期會議";
    const sub = shortenCommitteeName(hideAssemblyText(typeInfo.subLabel || ""));
    if (sub) return sub;
    const lbl = shortenCommitteeName(hideAssemblyText(typeInfo.label || ""));
    return lbl || "定期會議";
  }

  function isMinuteCompleted(item) {
    const st = String(item?.status || "").trim();
    return (
      st === "CONFIRMED" ||
      st === "PUBLISHED_EXTERNAL" ||
      st === "已確認完畢" ||
      st === "已上傳外部"
    );
  }

  function isStandingCommitteeMeeting(meetingItem) {
    if (!meetingItem) return false;
    const typeInfo = window.CdxMeetingTypes
      ? window.CdxMeetingTypes.getByKeyOrLabel(meetingItem.meetingType)
      : null;
    if (typeInfo && typeInfo.categoryKey === "STANDING_COMMITTEE") return true;
    return /常務委員會|常委會/i.test(`${meetingItem.meetingType || ""} ${meetingItem.title || ""}`);
  }

  function readPrepStoreRaw() {
    if (window.CdxCacheStore && typeof window.CdxCacheStore.read === "function") {
      const cached = window.CdxCacheStore.read(PREP_STORAGE_KEY);
      if (cached && cached.data && cached.data.tables) return cached.data;
    }
    try {
      const raw = window.localStorage.getItem(PREP_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const data = parsed && parsed.data ? parsed.data : parsed;
        if (data && data.tables) return data;
      }
    } catch (_e) {}
    return null;
  }

  function isNoticeStepDoneForMeeting(meetingItem) {
    if (!meetingItem || !meetingItem.id) return false;
    const storeData = readPrepStoreRaw();
    const tables = storeData && storeData.tables ? storeData.tables : {};
    const isCommittee = isStandingCommitteeMeeting(meetingItem);

    const wf =
      tables[meetingItem.id] ||
      (isCommittee ? tables.DEFAULT_COMMITTEE : tables.DEFAULT_PLENARY);

    if (!wf || !Array.isArray(wf.stages)) return false;

    for (const st of wf.stages) {
      if (!st || !Array.isArray(st.items)) continue;
      const noticeItem = st.items.find(
        (it) => it && /發放會議通知單/.test(String(it.text || ""))
      );
      if (noticeItem) {
        return Boolean(noticeItem.done);
      }
    }

    return false;
  }

  function getNoticeDueDateWorkdays(meetingDateIso) {
    if (!meetingDateIso) return "";
    if (window.CdxGovCalendar && typeof window.CdxGovCalendar.subtractWorkdays === "function") {
      return window.CdxGovCalendar.subtractWorkdays(meetingDateIso, 2);
    }
    const dt = parseISODateLocal(meetingDateIso);
    if (!dt) return "";
    let rem = 2;
    let guard = 0;
    while (rem > 0 && guard < 30) {
      dt.setDate(dt.getDate() - 1);
      const dow = dt.getDay();
      if (dow !== 0 && dow !== 6) rem -= 1;
      guard += 1;
    }
    return rem === 0 ? formatDateISO(dt) : "";
  }

  function renderTermUI() {
    const badgeEl = document.querySelector("[data-current-term-badge]");
    const inputEl = document.querySelector("[data-council-term-input]");
    if (badgeEl) {
      badgeEl.textContent = formatTermLabel(currentTermNo);
    }
    if (inputEl && document.activeElement !== inputEl) {
      inputEl.value = String(currentTermNo);
    }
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

  function normalizeMemosMap(rawMap) {
    const out = {};
    if (!rawMap || typeof rawMap !== "object") return out;
    const src = rawMap.data && typeof rawMap.data === "object" && !Array.isArray(rawMap.data)
      ? rawMap.data
      : rawMap;

    Object.keys(src).forEach((dateKey) => {
      const iso = normalizeMeetingDate(dateKey);
      if (!iso) return;
      const list = Array.isArray(src[dateKey]) ? src[dateKey] : [];
      const cleaned = list
        .map((m, idx) => {
          if (typeof m === "string") {
            const text = m.trim();
            return text ? { id: `memo-${iso}-${idx}`, text } : null;
          }
          if (!m || typeof m !== "object") return null;
          const text = String(m.text || "").trim();
          if (!text) return null;
          return {
            id: String(m.id || `memo-${iso}-${idx}`),
            text
          };
        })
        .filter(Boolean);
      if (cleaned.length) {
        out[iso] = cleaned;
      }
    });
    return out;
  }

  function loadMemosFromCache() {
    if (window.CdxCacheStore && typeof window.CdxCacheStore.read === "function") {
      const cached = window.CdxCacheStore.read(MEMO_CACHE_KEY);
      if (cached && cached.data) {
        dailyMemos = normalizeMemosMap(cached.data);
        return;
      }
    }
    try {
      const raw = window.localStorage.getItem(MEMO_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        dailyMemos = normalizeMemosMap(parsed && parsed.data ? parsed.data : parsed);
      }
    } catch (_e) {}
  }

  function saveMemosToCache(options = {}) {
    const syncGas = options.syncGas !== false;
    const normalized = normalizeMemosMap(dailyMemos);
    dailyMemos = normalized;

    if (window.CdxCacheStore && typeof window.CdxCacheStore.write === "function") {
      window.CdxCacheStore.write(MEMO_CACHE_KEY, normalized, {
        source: "calendar-memo",
        pendingSync: syncGas
      });
    }
    try {
      window.localStorage.setItem(
        MEMO_CACHE_KEY,
        JSON.stringify({ data: normalized, updatedAt: Date.now() })
      );
    } catch (_e) {}

    if (syncGas && window.CdxGasSync && typeof window.CdxGasSync.mutateOptimistic === "function") {
      window.CdxGasSync.mutateOptimistic({
        cacheKey: MEMO_CACHE_KEY,
        action: "saveDailyMemos",
        payload: normalized,
        applyOptimistic: () => normalizeMemosMap(normalized),
        onOptimistic: (nextVal) => {
          dailyMemos = normalizeMemosMap(nextVal);
        },
        onCommitted: (res) => {
          const committed = res && typeof res === "object" ? normalizeMemosMap(res) : normalized;
          if (Object.keys(committed).length > 0 || Object.keys(normalized).length === 0) {
            dailyMemos = committed;
            if (window.CdxCacheStore && typeof window.CdxCacheStore.write === "function") {
              window.CdxCacheStore.write(MEMO_CACHE_KEY, dailyMemos, {
                source: "gas",
                pendingSync: false
              });
            }
            renderCalendar();
          }
        }
      });
    }
  }

  function getMemosForDate(isoStr) {
    const key = normalizeMeetingDate(isoStr);
    if (!key) return [];
    return Array.isArray(dailyMemos[key]) ? dailyMemos[key] : [];
  }

  function addMemoForDate(isoStr, text) {
    const key = normalizeMeetingDate(isoStr);
    const clean = String(text || "").trim();
    if (!key || !clean) return;
    const current = getMemosForDate(key).slice();
    current.push({
      id: `memo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: clean
    });
    dailyMemos[key] = current;
    saveMemosToCache({ syncGas: true });
  }

  function removeMemoForDate(isoStr, memoId) {
    const key = normalizeMeetingDate(isoStr);
    if (!key || !memoId) return;
    const next = getMemosForDate(key).filter((m) => m.id !== memoId);
    if (next.length) {
      dailyMemos[key] = next;
    } else {
      delete dailyMemos[key];
    }
    saveMemosToCache({ syncGas: true });
  }

  function formatDateISO(dateObj) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "";
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseISODateLocal(isoStr) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoStr || "").trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const dt = new Date(year, month - 1, day);
    if (
      dt.getFullYear() !== year ||
      dt.getMonth() !== month - 1 ||
      dt.getDate() !== day
    ) {
      return null;
    }
    return dt;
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
    return "";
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

  function formatItemDatesSummary(item) {
    const dates = getItemMeetingDates(item);
    if (!dates.length) return "";
    if (dates.length === 1) return dates[0];
    return `${dates.join("、")}（共 ${dates.length} 天）`;
  }

  function normalizeMinuteItem(item) {
    if (!item || typeof item !== "object") return item;
    const primaryNorm = normalizeMeetingDate(item.meetingDate);
    const dateList = normalizeDateList(item.meetingDates, primaryNorm);
    return Object.assign({}, item, {
      title: hideAssemblyText(item.title),
      meetingDate: dateList[0] || primaryNorm || "",
      meetingDates: dateList
    });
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

  function activatePrepForMeeting(meetingItem) {
    if (!meetingItem || !meetingItem.id) return;
    if (window.CdxMeetingPrep && typeof window.CdxMeetingPrep.setSelectedMeeting === "function") {
      window.CdxMeetingPrep.setSelectedMeeting(meetingItem.id);
    }
  }

  function syncPrepWithSelectedDate(isoStr) {
    const dayMeetings = getFilteredMinutes().filter((m) =>
      getItemMeetingDates(m).includes(isoStr)
    );
    if (dayMeetings.length > 0) {
      activatePrepForMeeting(dayMeetings[0]);
    }
  }

  function renderCategoryFilterOptions() {
    const filterSelect = document.querySelector("[data-cal-category-filter]");
    if (!filterSelect) return;

    const cats =
      window.CdxMeetingTypes && typeof window.CdxMeetingTypes.getCategories === "function"
        ? window.CdxMeetingTypes.getCategories()
        : [
            { key: "PLENARY_ASSEMBLY", label: "議事會務" },
            { key: "STANDING_COMMITTEE", label: "常委會" }
          ];

    filterSelect.innerHTML =
      `<option value="ALL">全部類別</option>` +
      cats
        .map(
          (c) =>
            `<option value="${escapeHtml(c.key)}" ${c.key === activeCategoryFilter ? "selected" : ""}>${escapeHtml(formatDisplayCategoryLabel(c.label))}</option>`
        )
        .join("");
  }

  function renderKpis() {
    const totalEl = document.querySelector("[data-kpi-total]");
    const inProgressEl = document.querySelector("[data-kpi-progress]");
    const publishedEl = document.querySelector("[data-kpi-published]");
    const typesCountEl = document.querySelector("[data-kpi-types]");

    const allTypes = window.CdxMeetingTypes ? window.CdxMeetingTypes.getAll() : [];
    const doneCount = minutesList.filter((m) => isMinuteCompleted(m)).length;
    const activeWorkCount = minutesList.filter((m) => !isMinuteCompleted(m)).length;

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

    if (window.CdxGovCalendar && typeof window.CdxGovCalendar.syncYear === "function") {
      window.CdxGovCalendar.syncYear(year);
      window.CdxGovCalendar.syncYear(year - 1);
    }

    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = firstDayOfMonth.getDay();
    const gridStartDate = new Date(year, month, 1 - startWeekday);

    const todayStr = formatDateISO(new Date());
    const items = getFilteredMinutes();
    const byDateMap = {};
    const noticeUrgentByDateMap = {};

    items.forEach((m) => {
      const dateKeys = getItemMeetingDates(m);
      dateKeys.forEach((dateKey) => {
        if (!byDateMap[dateKey]) byDateMap[dateKey] = [];
        byDateMap[dateKey].push(m);
      });

      if (!isStandingCommitteeMeeting(m) && !isNoticeStepDoneForMeeting(m) && dateKeys.length > 0) {
        const dueWorkday = getNoticeDueDateWorkdays(dateKeys[0]);
        if (dueWorkday) {
          if (!noticeUrgentByDateMap[dueWorkday]) noticeUrgentByDateMap[dueWorkday] = [];
          noticeUrgentByDateMap[dueWorkday].push({
            meeting: m,
            meetingDate: dateKeys[0]
          });
        }
      }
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
      const dayNotices = noticeUrgentByDateMap[isoStr] || [];
      const hasNoticeUrgent = dayNotices.length > 0;
      const dayMemos = getMemosForDate(isoStr);
      const hasMemo = dayMemos.length > 0;

      const hasPending = dayEvents.some((ev) => !isMinuteCompleted(ev));
      const hasDone = dayEvents.some((ev) => isMinuteCompleted(ev));
      const eventCellCls = hasNoticeUrgent
        ? " has-notice-urgent"
        : hasPending
          ? " has-event-pending"
          : hasDone
            ? " has-event-done"
            : "";

      const noticeTagsHtml = dayNotices.length
        ? `<span class="cdx-cal-tag is-notice-urgent" title="發放會通（不含假日會前2工作日）">發放會通</span>`
        : "";

      const maxMeetingTags = dayNotices.length ? 1 : 2;
      const meetingTagsHtml = dayEvents
        .slice(0, maxMeetingTags)
        .map((ev) => {
          const typeInfo = window.CdxMeetingTypes
            ? window.CdxMeetingTypes.getByKeyOrLabel(ev.meetingType)
            : { label: ev.meetingType || "會議" };
          const done = isMinuteCompleted(ev);
          const completionCls = done ? " is-done" : " is-pending";
          const stateText = done ? "已完成" : "未完成";
          const compactLabel = formatCompactMeetingLabel(ev, typeInfo);
          const fullTitle = hideAssemblyText(ev.title) || compactLabel;
          return `<span class="cdx-cal-tag${completionCls}" title="${escapeHtml(`${fullTitle}（${stateText}）`)}">${escapeHtml(compactLabel)}</span>`;
        })
        .join("");

      const shownMeetings = Math.min(maxMeetingTags, dayEvents.length);
      const extraCount = dayEvents.length - shownMeetings;
      const moreHtml =
        extraCount > 0
          ? `<span class="cdx-cal-tag">+${extraCount}${HW_SPACE}項</span>`
          : "";

      const memoDotHtml = hasMemo
        ? `<span class="cdx-cal-memo-dot" title="${escapeHtml(`有 ${dayMemos.length} 則備忘錄`)}" aria-label="有備忘錄"></span>`
        : "";

      const mobileDotsHtml = [
        ...(hasNoticeUrgent
          ? [`<span class="cdx-cal-mobile-dot is-notice-urgent" title="發放會通"></span>`]
          : []),
        ...dayEvents.slice(0, hasNoticeUrgent ? 3 : 4).map((ev) => {
          const typeInfo = window.CdxMeetingTypes
            ? window.CdxMeetingTypes.getByKeyOrLabel(ev.meetingType)
            : { label: ev.meetingType || "會議" };
          const done = isMinuteCompleted(ev);
          const dotCls = done ? " is-done" : " is-pending";
          const compactLabel = formatCompactMeetingLabel(ev, typeInfo);
          const tip = `${compactLabel}（${done ? "已完成" : "未完成"}）`;
          return `<span class="cdx-cal-mobile-dot${dotCls}" title="${escapeHtml(tip)}"></span>`;
        })
      ]
        .slice(0, 4)
        .join("");

      cellsHtml.push(`
        <button
          type="button"
          class="cdx-cal-cell${isOutside ? " is-outside" : ""}${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}${eventCellCls}"
          data-cal-date="${escapeHtml(isoStr)}"
        >
          <div class="cdx-cal-cell-top">
            <span class="cdx-cal-day-num">${cellDate.getDate()}</span>
            ${memoDotHtml}
          </div>
          <span class="cdx-cal-dots">${noticeTagsHtml}${meetingTagsHtml}${moreHtml}</span>
          <span class="cdx-cal-mobile-dots" aria-hidden="true">${mobileDotsHtml}</span>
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
      titleEl.textContent = `${selectedDateStr}，會議與議事錄明細`;
    }

    const dayItems = getFilteredMinutes().filter((m) =>
      getItemMeetingDates(m).includes(selectedDateStr)
    );

    const dayNoticeReminders = [];
    getFilteredMinutes().forEach((m) => {
      if (isStandingCommitteeMeeting(m) || isNoticeStepDoneForMeeting(m)) return;
      const dates = getItemMeetingDates(m);
      if (!dates.length) return;
      const due = getNoticeDueDateWorkdays(dates[0]);
      if (due === selectedDateStr) {
        dayNoticeReminders.push({
          meeting: m,
          meetingDate: dates[0]
        });
      }
    });

    const noticeReminderCardsHtml = dayNoticeReminders
      .map((n) => {
        const cleanTitle = hideAssemblyText(n.meeting.title) || "未命名會議";
        return `
          <div class="cdx-agenda-item is-clickable is-notice-reminder" data-open-prep-meeting="${escapeHtml(n.meeting.id)}" role="button" tabindex="0">
            <div class="cdx-agenda-top">
              <span class="cdx-agenda-title">發放會通</span>
              <span class="cdx-cal-tag is-notice-urgent">發放會通</span>
            </div>
            <div class="cdx-agenda-meta">
              對應會議：${escapeHtml(cleanTitle)}（開會日：${escapeHtml(n.meetingDate)}，不含假日會前2工作日）。
            </div>
          </div>
        `;
      })
      .join("");

    const agendaCardsHtml = !dayItems.length
      ? noticeReminderCardsHtml ||
        `<div class="cdx-agenda-item"><div class="cdx-agenda-meta">此日期目前沒有排定會議或議事錄項目，可點選其他有標記的日期，或前往「議事錄分配看板」新增</div></div>`
      : noticeReminderCardsHtml +
        dayItems
          .map((item) => {
            const typeInfo = window.CdxMeetingTypes
              ? window.CdxMeetingTypes.getByKeyOrLabel(item.meetingType)
              : { label: item.meetingType || "會議" };
            const statusLabel = getStatusLabel(item.status);
            const done = isMinuteCompleted(item);
            const completionTag = done ? "已完成" : "未完成";
            const completionCls = done ? " is-done" : " is-pending";
            const cleanTitle = hideAssemblyText(item.title) || "未命名會議";
            const compactLabel = formatCompactMeetingLabel(item, typeInfo);
            const datesSummary = formatItemDatesSummary(item);

            return `
              <div class="cdx-agenda-item is-clickable" data-open-prep-meeting="${escapeHtml(item.id)}" role="button" tabindex="0">
                <div class="cdx-agenda-top">
                  <span class="cdx-agenda-title">${escapeHtml(cleanTitle)}</span>
                  <span class="cdx-cal-tag${completionCls}">${escapeHtml(`${completionTag}・${compactLabel}`)}</span>
                </div>
                <div class="cdx-agenda-meta">
                  日期：${escapeHtml(datesSummary)}，承辦：${escapeHtml(item.assignee || "未指派")}，狀態：${escapeHtml(statusLabel)}（點選載入準備流程）
                </div>
              </div>
            `;
          })
          .join("");

    const dayMemos = getMemosForDate(selectedDateStr);
    const memoItemsHtml = !dayMemos.length
      ? `<div class="cdx-memo-empty">此日期尚無備忘錄，可在下方新增。</div>`
      : dayMemos
          .map(
            (m) => `
              <div class="cdx-memo-item">
                <span class="cdx-memo-text">${escapeHtml(m.text)}</span>
                <button
                  type="button"
                  class="cdx-memo-delete-btn"
                  data-memo-delete="${escapeHtml(m.id)}"
                  title="刪除備忘錄"
                >移除</button>
              </div>
            `
          )
          .join("");

    listEl.innerHTML = `
      <div class="cdx-agenda-items-stack">${agendaCardsHtml}</div>
      <div class="cdx-memo-box" data-memo-box>
        <div class="cdx-memo-body">
          <div class="cdx-memo-head">
            <span class="cdx-memo-title">當日備忘錄（${escapeHtml(selectedDateStr)}）</span>
            <span class="cdx-memo-count">${dayMemos.length} 則</span>
          </div>
          <div class="cdx-memo-list">${memoItemsHtml}</div>
        </div>
        <form class="cdx-memo-form" data-memo-form>
          <input
            type="text"
            class="cdx-input"
            name="memoText"
            autocomplete="off"
            placeholder="輸入此日備忘錄事項..."
            required
          />
          <button type="submit" class="cdx-btn-secondary">新增備忘</button>
        </form>
      </div>
    `;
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
            <div class="cdx-phase-desc">${escapeHtml(hideAssemblyText(stage.summary))}</div>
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
                      <span style="${it.done ? "text-decoration: line-through; opacity: 0.65;" : ""}">${escapeHtml(hideAssemblyText(it.text))}</span>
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
        .map(
          (c) =>
            `<option value="${escapeHtml(c.key)}">${escapeHtml(formatDisplayCategoryLabel(c.label))}</option>`
        )
        .join("");
    }

    if (listEl) {
      const allTypes = window.CdxMeetingTypes.getAll({ includeInactive: true });
      listEl.innerHTML = allTypes
        .map((t) => {
          const isInactive = t.active === false;
          const displayLabel = formatDisplayTypeLabel(t);
          return `
            <div class="cdx-type-config-item${isInactive ? " is-inactive" : ""}">
              <div class="cdx-type-config-top">
                <span class="cdx-type-config-name">${escapeHtml(displayLabel)}</span>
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
                代碼前綴：${escapeHtml(t.codePrefix)}，狀態：${isInactive ? "已停用" : "啟用中"}
              </div>
            </div>
          `;
        })
        .join("");
    }

    renderCategoryFilterOptions();
    renderKpis();
  }

  function saveCouncilTerm(nextTermNo) {
    const normalized = normalizeTermNumber(nextTermNo);
    currentTermNo = normalized;
    renderTermUI();

    const payload = {
      termNumber: normalized,
      termLabel: formatTermLabel(normalized)
    };

    if (window.CdxGasSync && typeof window.CdxGasSync.mutateOptimistic === "function") {
      window.CdxGasSync.mutateOptimistic({
        cacheKey: TERM_CACHE_KEY,
        action: "saveCouncilTermConfig",
        payload,
        applyOptimistic: () => payload,
        onOptimistic: (nextVal) => {
          currentTermNo = normalizeTermNumber(nextVal);
          renderTermUI();
        },
        onCommitted: (res) => {
          const committedTerm = normalizeTermNumber(res?.data ?? res ?? payload);
          currentTermNo = committedTerm;
          if (window.CdxCacheStore && typeof window.CdxCacheStore.write === "function") {
            window.CdxCacheStore.write(
              TERM_CACHE_KEY,
              { termNumber: committedTerm, termLabel: formatTermLabel(committedTerm) },
              { source: "gas", pendingSync: false }
            );
          }
          renderTermUI();
        }
      });
    } else if (window.CdxCacheStore && typeof window.CdxCacheStore.write === "function") {
      window.CdxCacheStore.write(TERM_CACHE_KEY, payload, {
        source: "local",
        pendingSync: false
      });
    }
  }

  function bindEvents() {
    const saveTermBtn = document.querySelector('[data-action="save-council-term"]');
    const termInput = document.querySelector("[data-council-term-input]");
    const demoBtn = document.querySelector('[data-action="toggle-demo-sync"]');
    const badge = document.querySelector("[data-sync-status]");
    const prevBtn = document.querySelector('[data-cal-nav="prev"]');
    const nextBtn = document.querySelector('[data-cal-nav="next"]');
    const todayBtn = document.querySelector('[data-cal-nav="today"]');
    const filterSelect = document.querySelector("[data-cal-category-filter]");
    const calGrid = document.querySelector("[data-cal-grid]");
    const agendaList = document.querySelector("[data-agenda-list]");
    const lifecycleGrid = document.querySelector("[data-lifecycle-grid]");
    const typeForm = document.querySelector("[data-type-form]");
    const typeList = document.querySelector("[data-type-config-list]");
    const resetTypesBtn = document.querySelector('[data-action="reset-meeting-types"]');

    if (typeof window.addEventListener === "function") {
      window.addEventListener("cdx:meeting-types-changed", () => {
        renderMeetingTypesAdmin();
        renderCalendar();
      });

      window.addEventListener("cdx:meeting-prep-changed", () => {
        renderCalendar();
      });

      window.addEventListener("cdx:gov-calendar-changed", () => {
        renderCalendar();
      });
    }

    if (saveTermBtn && termInput) {
      saveTermBtn.addEventListener("click", () => {
        saveCouncilTerm(termInput.value);
      });
    }

    if (termInput) {
      termInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          saveCouncilTerm(termInput.value);
        }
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
        syncPrepWithSelectedDate(selectedDateStr);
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
        const pickedIso = normalizeMeetingDate(cell.getAttribute("data-cal-date"));
        if (!pickedIso) return;
        selectedDateStr = pickedIso;
        const clickedDate = parseISODateLocal(pickedIso);
        if (clickedDate) {
          currentMonthDate = new Date(clickedDate.getFullYear(), clickedDate.getMonth(), 1);
        }
        renderCalendar();
        syncPrepWithSelectedDate(pickedIso);
      });
    }

    if (agendaList) {
      agendaList.addEventListener("click", (e) => {
        const delBtn = e.target.closest("[data-memo-delete]");
        if (delBtn) {
          removeMemoForDate(selectedDateStr, delBtn.getAttribute("data-memo-delete"));
          renderCalendar();
          return;
        }

        const openPrepCard = e.target.closest("[data-open-prep-meeting]");
        if (openPrepCard) {
          const meetingId = openPrepCard.getAttribute("data-open-prep-meeting");
          const matched = minutesList.find((m) => String(m.id) === String(meetingId));
          if (matched) {
            activatePrepForMeeting(matched);
            const prepEl = document.querySelector("[data-meeting-prep-mount]");
            if (prepEl) {
              prepEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
          }
        }
      });

      agendaList.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const openPrepCard = e.target.closest("[data-open-prep-meeting]");
        if (!openPrepCard) return;
        e.preventDefault();
        openPrepCard.click();
      });

      agendaList.addEventListener("submit", (e) => {
        const memoForm = e.target.closest("[data-memo-form]");
        if (!memoForm) return;
        e.preventDefault();
        const fd = new FormData(memoForm);
        const text = String(fd.get("memoText") || "").trim();
        if (!text) return;
        addMemoForDate(selectedDateStr, text);
        memoForm.reset();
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
        const subLabel = hideAssemblyText(String(fd.get("subLabel") || "").trim());
        const codePrefix = String(fd.get("codePrefix") || "MTG").trim().toUpperCase();
        if (!subLabel) return;

        const cats = window.CdxMeetingTypes.getCategories({ includeInactive: true });
        const matchedCat = cats.find((c) => c.key === categoryKey) || { label: "議事會務" };
        const cleanCatLabel = formatDisplayCategoryLabel(matchedCat.label);
        const currentCfg = window.CdxMeetingTypes.getConfig();
        const nextTypes = currentCfg.meetingTypes.concat([
          {
            key: `${codePrefix}_${Date.now()}`,
            categoryKey,
            categoryLabel: cleanCatLabel,
            subLabel,
            label: subLabel,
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
          renderMeetingTypesAdmin();
          renderCalendar();
        }
      });
    }

    if (resetTypesBtn && window.CdxMeetingTypes) {
      resetTypesBtn.addEventListener("click", () => {
        window.CdxMeetingTypes.resetConfig();
        renderMeetingTypesAdmin();
        renderCalendar();
      });
    }
  }

  function applyMinutesData(data) {
    if (Array.isArray(data) && data.length > 0) {
      minutesList = data.map(normalizeMinuteItem);
    } else if (!minutesList.length) {
      minutesList = FALLBACK_MINUTES.map(normalizeMinuteItem);
    }
    renderKpis();
    renderCalendar();
  }

  loadLifecycleFromCache();
  loadMemosFromCache();

  const cachedTerm =
    window.CdxCacheStore && typeof window.CdxCacheStore.read === "function"
      ? window.CdxCacheStore.read(TERM_CACHE_KEY)
      : null;
  if (cachedTerm && cachedTerm.data !== undefined && cachedTerm.data !== null) {
    currentTermNo = normalizeTermNumber(cachedTerm.data);
  }

  bindEvents();
  renderTermUI();
  renderLifecycle();
  renderMeetingTypesAdmin();

  const cachedMinutes =
    window.CdxCacheStore && typeof window.CdxCacheStore.read === "function"
      ? window.CdxCacheStore.read(MINUTES_CACHE_KEY)
      : null;

  if (cachedMinutes && Array.isArray(cachedMinutes.data) && cachedMinutes.data.length > 0) {
    applyMinutesData(cachedMinutes.data);
  } else {
    applyMinutesData(FALLBACK_MINUTES);
  }

  if (window.CdxGovCalendar && typeof window.CdxGovCalendar.syncYear === "function") {
    await window.CdxGovCalendar.syncYear(new Date().getFullYear());
    renderCalendar();
  }

  if (window.CdxGasSync && typeof window.CdxGasSync.loadWithCache === "function") {
    window.CdxGasSync
      .loadWithCache({
        cacheKey: MEMO_CACHE_KEY,
        action: "getDailyMemos",
        fallbackData: dailyMemos,
        onCached: (cachedVal) => {
          dailyMemos = normalizeMemosMap(cachedVal);
          renderCalendar();
        },
        onSynced: (freshVal) => {
          if (freshVal && typeof freshVal === "object") {
            const normalizedFresh = normalizeMemosMap(freshVal);
            if (Object.keys(normalizedFresh).length > 0 || Object.keys(dailyMemos).length === 0) {
              dailyMemos = normalizedFresh;
              renderCalendar();
            }
          }
        }
      })
      .catch((err) => {
        console.warn("背景同步當日備忘錄失敗，沿用本機設定:", err);
      });

    window.CdxGasSync
      .loadWithCache({
        cacheKey: TERM_CACHE_KEY,
        action: "getCouncilTermConfig",
        fallbackData: { termNumber: currentTermNo, termLabel: formatTermLabel(currentTermNo) },
        onCached: (val) => {
          currentTermNo = normalizeTermNumber(val);
          renderTermUI();
        },
        onSynced: (freshVal) => {
          if (freshVal !== null && freshVal !== undefined) {
            currentTermNo = normalizeTermNumber(freshVal);
            renderTermUI();
          }
        }
      })
      .catch((err) => {
        console.warn("背景同步屆次設定失敗，沿用本機設定:", err);
      });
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
      cacheKey: MINUTES_CACHE_KEY,
      action: "getMinutesBoard",
      fallbackData:
        cachedMinutes && Array.isArray(cachedMinutes.data) && cachedMinutes.data.length > 0
          ? cachedMinutes.data.map(normalizeMinuteItem)
          : FALLBACK_MINUTES.map(normalizeMinuteItem),
      onCached: (cachedData) => applyMinutesData(cachedData),
      onSynced: (freshData) => applyMinutesData(freshData)
    });
  }
})();
