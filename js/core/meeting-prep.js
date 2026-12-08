/* 會議準備流程核心模組：依會議 ID 獨立儲存流程與承辦人、自動對應最近未召開會議、本機暫存與 GAS 同步 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "meeting_prep_workflow_v2";
  const MINUTES_CACHE_KEY = "minutes_board_items";
  const GAS_GET_ACTION = "getMeetingPrepWorkflow";
  const GAS_SAVE_ACTION = "saveMeetingPrepWorkflow";
  const EVENT_NAME = "cdx:meeting-prep-changed";
  const FW_SPACE = "\u3000";

  const CHINESE_NUMS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

  function toChineseStep(indexOneBased) {
    const n = Math.max(1, parseInt(indexOneBased, 10) || 1);
    if (n <= 10) return `第${CHINESE_NUMS[n]}步`;
    if (n < 20) return `第十${n === 10 ? "" : CHINESE_NUMS[n - 10]}步`;
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `第${CHINESE_NUMS[tens]}十${ones ? CHINESE_NUMS[ones] : ""}步`;
  }

  function createBaseStages(mode) {
    const isCommittee = mode === "COMMITTEE";
    return [
      {
        id: "pre",
        phase: "一、會議前流程",
        shortLabel: "會前準備",
        summary: "確認時間地點與通知單，公開資料並完成場佈與領物",
        items: [
          { id: "pre-1", stepLabel: "第一步", text: "確認時間地點", assignee: "", done: false },
          { id: "pre-2", stepLabel: "第二步", text: "準備會議通知單", assignee: "", done: false },
          { id: "pre-3", stepLabel: "第三步", text: "發放會議通知單", assignee: "", done: false },
          { id: "pre-4", stepLabel: "第四步", text: "公開會議資料", assignee: "", done: false },
          ...(isCommittee
            ? []
            : [
                {
                  id: "pre-5",
                  stepLabel: "第五步",
                  text: "於開會前幾節下課通知學務處進行廣播",
                  assignee: "",
                  done: false
                },
                {
                  id: "pre-6",
                  stepLabel: "第六步",
                  text: "於開會前幾節下課通知校長秘書將使用大會議室（如果有借用）",
                  assignee: "",
                  done: false
                }
              ]),
          {
            id: isCommittee ? "pre-5" : "pre-7",
            stepLabel: toChineseStep(isCommittee ? 5 : 7),
            text: "領取資訊盒（借用非大會議室）",
            assignee: "",
            done: false
          },
          ...(isCommittee
            ? []
            : [
                {
                  id: "pre-8",
                  stepLabel: "第八步",
                  text: "於學務處領取班級牌",
                  assignee: "",
                  done: false
                }
              ]),
          {
            id: isCommittee ? "pre-6" : "pre-9",
            stepLabel: toChineseStep(isCommittee ? 6 : 9),
            text: "進行場佈（開燈、放置簽到表等）",
            assignee: "",
            done: false
          }
        ]
      },
      {
        id: "during",
        phase: "二、會議中流程",
        shortLabel: "會中進行",
        summary: "掌握議程推進與決議事項，確實記錄開會過程",
        items: [
          {
            id: "dur-1",
            stepLabel: "第一步",
            text: "紀錄開會過程（紀錄組）",
            assignee: "",
            done: false
          }
        ]
      },
      {
        id: "post",
        phase: "三、會議後流程",
        shortLabel: "會後整理",
        summary: "回收與點收簽到表、選票與場地物品，並完成會議紀錄",
        items: [
          { id: "post-1", stepLabel: "第一步", text: "掃描簽到表", assignee: "", done: false },
          ...(isCommittee
            ? []
            : [{ id: "post-2", stepLabel: "第二步", text: "收拾班級牌", assignee: "", done: false }]),
          {
            id: isCommittee ? "post-2" : "post-3",
            stepLabel: toChineseStep(isCommittee ? 2 : 3),
            text: "簽到表送至社團組",
            assignee: "",
            done: false
          },
          {
            id: isCommittee ? "post-3" : "post-4",
            stepLabel: toChineseStep(isCommittee ? 3 : 4),
            text: "選票送至社團組封存（若有選舉）",
            assignee: "",
            done: false
          },
          {
            id: isCommittee ? "post-4" : "post-5",
            stepLabel: toChineseStep(isCommittee ? 4 : 5),
            text: "關燈、關門",
            assignee: "",
            done: false
          },
          {
            id: isCommittee ? "post-5" : "post-6",
            stepLabel: toChineseStep(isCommittee ? 5 : 6),
            text: "製作會議紀錄",
            assignee: "",
            done: false
          }
        ]
      }
    ];
  }

  function normalizeAssigneeText(rawAssignee) {
    const clean = String(rawAssignee || "").trim();
    if (!clean || clean === "紀錄組") return "";
    return clean;
  }

  function normalizeItem(raw, idx) {
    const item = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(item.id || `prep-step-${Date.now()}-${idx}`),
      stepLabel: String(item.stepLabel || toChineseStep(idx + 1)),
      text: String(item.text || "").trim(),
      assignee: normalizeAssigneeText(item.assignee),
      done: Boolean(item.done)
    };
  }

  function normalizeWorkflow(raw, mode) {
    const src = raw && typeof raw === "object" ? raw : {};
    const defaults = createBaseStages(mode);
    const rawStages = Array.isArray(src.stages) ? src.stages : defaults;
    const stages = defaults.map((defStage) => {
      const matched = rawStages.find((s) => s && s.id === defStage.id) || {};
      const list = Array.isArray(matched.items) ? matched.items : defStage.items;
      return {
        id: defStage.id,
        phase: String(matched.phase || defStage.phase),
        shortLabel: String(matched.shortLabel || defStage.shortLabel),
        summary: String(matched.summary || defStage.summary),
        items: list
          .map((it, idx) => normalizeItem(it, idx))
          .filter((it) => it.text.length > 0)
      };
    });
    return {
      stages,
      note: String(src.note || "以上部分流程不一定具有先後之優先順序，可視情況調整。")
    };
  }

  function unwrapStorePayload(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (raw.prepStore && typeof raw.prepStore === "object") return raw.prepStore;
    if (raw.data && typeof raw.data === "object" && raw.data.prepStore) return raw.data.prepStore;
    if (raw.data && typeof raw.data === "object" && raw.data.tables) return raw.data;
    if (raw.tables && typeof raw.tables === "object") return raw;
    return null;
  }

  function normalizeStore(raw) {
    const unwrapped = unwrapStorePayload(raw);
    const src = unwrapped && typeof unwrapped === "object" ? unwrapped : {};
    const selectedMeetingId = String(src.selectedMeetingId || "AUTO").trim() || "AUTO";
    const tables = {};
    const rawTables = src.tables && typeof src.tables === "object" ? src.tables : {};
    Object.keys(rawTables).forEach((key) => {
      const mode = /COMMITTEE/i.test(key) ? "COMMITTEE" : "PLENARY";
      tables[key] = normalizeWorkflow(rawTables[key], mode);
    });
    if (!tables.DEFAULT_PLENARY) {
      tables.DEFAULT_PLENARY = normalizeWorkflow(null, "PLENARY");
    }
    if (!tables.DEFAULT_COMMITTEE) {
      tables.DEFAULT_COMMITTEE = normalizeWorkflow(null, "COMMITTEE");
    }
    return {
      selectedMeetingId,
      tables
    };
  }

  function cloneStore(store) {
    return normalizeStore(JSON.parse(JSON.stringify(store || {})));
  }

  function formatDateISO(dateObj) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "";
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function cleanTitle(rawTitle) {
    return String(rawTitle || "")
      .replace(/大會\s*定期會議/g, "定期會議")
      .replace(/大會\s*預備會議/g, "預備會議")
      .replace(/大會\s*臨時會議/g, "臨時會議")
      .replace(/常務委員會/g, "常委會")
      .replace(/\s*大會\s*/g, FW_SPACE)
      .trim();
  }

  function getMeetingsFromCache() {
    if (!global.CdxCacheStore || typeof global.CdxCacheStore.read !== "function") return [];
    const cached = global.CdxCacheStore.read(MINUTES_CACHE_KEY);
    const list = Array.isArray(cached && cached.data) ? cached.data : [];
    return list.map((m, idx) => {
      const dates = [];
      if (Array.isArray(m.meetingDates)) {
        m.meetingDates.forEach((d) => {
          if (/^\d{4}-\d{2}-\d{2}$/.test(String(d || "").trim())) dates.push(String(d).trim());
        });
      }
      if (!dates.length && /^\d{4}-\d{2}-\d{2}$/.test(String(m.meetingDate || "").trim())) {
        dates.push(String(m.meetingDate).trim());
      }
      dates.sort();
      const t = String(m.meetingType || m.title || "");
      const isCommittee = /COMMITTEE|常務委員會|常委會/i.test(t);
      return {
        id: String(m.id || `meeting-${idx}`),
        title: cleanTitle(m.title) || "未命名會議",
        meetingType: t,
        isCommittee,
        dates,
        primaryDate: dates[0] || "",
        latestDate: dates[dates.length - 1] || dates[0] || "",
        assignee: String(m.assignee || "").trim(),
        status: String(m.status || "").trim()
      };
    });
  }

  function findNearestUpcomingMeeting(meetings) {
    const todayStr = formatDateISO(new Date());
    const upcoming = (Array.isArray(meetings) ? meetings : [])
      .map((m) => {
        const nextDate = m.dates.find((d) => d >= todayStr) || (m.latestDate >= todayStr ? m.latestDate : "");
        return nextDate ? Object.assign({}, m, { upcomingDate: nextDate }) : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.upcomingDate.localeCompare(b.upcomingDate));

    if (upcoming.length > 0) return upcoming[0];

    const sortedAll = (Array.isArray(meetings) ? meetings : [])
      .filter((m) => m.latestDate)
      .sort((a, b) => b.latestDate.localeCompare(a.latestDate));
    return sortedAll[0] || null;
  }

  let store = cloneStore(null);

  function readLocalStore() {
    if (global.CdxCacheStore && typeof global.CdxCacheStore.read === "function") {
      const cached = global.CdxCacheStore.read(STORAGE_KEY);
      if (cached && cached.data) return normalizeStore(cached.data);
    }
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return normalizeStore(parsed && parsed.data ? parsed.data : parsed);
      }
    } catch (_e) {}
    return null;
  }

  function writeLocalStore(nextStore, meta) {
    const normalized = cloneStore(nextStore);
    if (global.CdxCacheStore && typeof global.CdxCacheStore.write === "function") {
      global.CdxCacheStore.write(
        STORAGE_KEY,
        normalized,
        Object.assign({ source: "meeting-prep", pendingSync: false }, meta || {})
      );
    }
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify({ data: normalized, updatedAt: Date.now() }));
    } catch (_e) {}
  }

  function emitChanged(detail) {
    if (typeof global.dispatchEvent === "function" && typeof global.CustomEvent === "function") {
      global.dispatchEvent(new global.CustomEvent(EVENT_NAME, { detail: detail || {} }));
    }
  }

  function ensureTableKey(tableKey, meetings) {
    const key = String(tableKey || "").trim();
    if (!store.tables[key]) {
      const matchedMeeting = (meetings || []).find((m) => m.id === key);
      const mode = matchedMeeting && matchedMeeting.isCommittee ? "COMMITTEE" : "PLENARY";
      store.tables[key] = normalizeWorkflow(null, mode);
    }
    return key;
  }

  function resolveActiveContext() {
    const meetings = getMeetingsFromCache();
    const selected = store.selectedMeetingId || "AUTO";

    if (selected === "DEFAULT_PLENARY" || selected === "DEFAULT_COMMITTEE") {
      const key = ensureTableKey(selected, meetings);
      return {
        mode: "PRESET",
        selectedMeetingId: selected,
        tableKey: key,
        isAutoMatched: false,
        meeting: null,
        meetings,
        workflow: normalizeWorkflow(store.tables[key], selected === "DEFAULT_COMMITTEE" ? "COMMITTEE" : "PLENARY")
      };
    }

    if (selected === "AUTO") {
      const nearest = findNearestUpcomingMeeting(meetings);
      if (nearest) {
        const key = ensureTableKey(nearest.id, meetings);
        return {
          mode: "AUTO",
          selectedMeetingId: "AUTO",
          tableKey: key,
          isAutoMatched: true,
          meeting: nearest,
          meetings,
          workflow: normalizeWorkflow(store.tables[key], nearest.isCommittee ? "COMMITTEE" : "PLENARY")
        };
      }
      const key = ensureTableKey("DEFAULT_PLENARY", meetings);
      return {
        mode: "AUTO",
        selectedMeetingId: "AUTO",
        tableKey: key,
        isAutoMatched: false,
        meeting: null,
        meetings,
        workflow: normalizeWorkflow(store.tables[key], "PLENARY")
      };
    }

    const found = meetings.find((m) => m.id === selected) || null;
    const key = ensureTableKey(selected, meetings);
    return {
      mode: "SPECIFIC",
      selectedMeetingId: selected,
      tableKey: key,
      isAutoMatched: false,
      meeting: found,
      meetings,
      workflow: normalizeWorkflow(store.tables[key], found && found.isCommittee ? "COMMITTEE" : "PLENARY")
    };
  }

  function commitStore(nextStore, options) {
    const opts = Object.assign({ syncGas: true, emit: true }, options || {});
    store = cloneStore(nextStore);
    writeLocalStore(store, { pendingSync: Boolean(opts.syncGas) });
    if (opts.emit) emitChanged({ data: cloneStore(store) });

    if (opts.syncGas && global.CdxGasSync && typeof global.CdxGasSync.mutateOptimistic === "function") {
      return global.CdxGasSync.mutateOptimistic({
        cacheKey: STORAGE_KEY,
        action: GAS_SAVE_ACTION,
        payload: { prepStore: cloneStore(store) },
        applyOptimistic: () => cloneStore(store),
        onOptimistic: (optData) => {
          store = normalizeStore(optData);
        },
        onCommitted: (res) => {
          const committed = unwrapStorePayload(res);
          if (committed && typeof committed === "object" && committed.tables) {
            store = normalizeStore(committed);
          }
          writeLocalStore(store, { source: "gas", pendingSync: false });
          emitChanged({ data: cloneStore(store), synced: true });
        }
      });
    }
    return Promise.resolve(cloneStore(store));
  }

  async function syncFromGas() {
    if (!global.CdxGasSync || typeof global.CdxGasSync.loadWithCache !== "function") {
      return cloneStore(store);
    }
    const synced = await global.CdxGasSync.loadWithCache({
      cacheKey: STORAGE_KEY,
      action: GAS_GET_ACTION,
      fallbackData: cloneStore(store),
      onCached: (cachedVal) => {
        const parsed = unwrapStorePayload(cachedVal);
        if (parsed && parsed.tables) {
          store = normalizeStore(parsed);
          emitChanged({ data: cloneStore(store), fromCache: true });
        }
      },
      onSynced: (freshVal) => {
        const parsed = unwrapStorePayload(freshVal);
        if (parsed && parsed.tables) {
          store = normalizeStore(parsed);
          writeLocalStore(store, { source: "gas", pendingSync: false });
          emitChanged({ data: cloneStore(store), synced: true });
        }
      }
    });
    const parsedFinal = unwrapStorePayload(synced);
    if (parsedFinal && parsedFinal.tables) {
      store = normalizeStore(parsedFinal);
    }
    return cloneStore(store);
  }

  const boot = readLocalStore();
  if (boot) store = boot;

  global.CdxMeetingPrep = {
    getContext: function () {
      return resolveActiveContext();
    },
    setSelectedMeeting: function (meetingId) {
      const next = cloneStore(store);
      next.selectedMeetingId = String(meetingId || "AUTO").trim() || "AUTO";
      store = next;
      writeLocalStore(store, { pendingSync: false });
      emitChanged({ data: cloneStore(store) });
      return resolveActiveContext();
    },
    toggleItemDone: function (stageId, itemId, done) {
      const ctx = resolveActiveContext();
      const next = cloneStore(store);
      const wf = normalizeWorkflow(next.tables[ctx.tableKey], ctx.meeting && ctx.meeting.isCommittee ? "COMMITTEE" : "PLENARY");
      const stage = wf.stages.find((s) => s.id === stageId);
      const target = stage && stage.items.find((it) => it.id === itemId);
      if (target) target.done = Boolean(done);
      next.tables[ctx.tableKey] = wf;
      return commitStore(next);
    },
    updateAssignee: function (stageId, itemId, assignee) {
      const ctx = resolveActiveContext();
      const next = cloneStore(store);
      const wf = normalizeWorkflow(next.tables[ctx.tableKey], ctx.meeting && ctx.meeting.isCommittee ? "COMMITTEE" : "PLENARY");
      const stage = wf.stages.find((s) => s.id === stageId);
      const target = stage && stage.items.find((it) => it.id === itemId);
      if (target) target.assignee = String(assignee || "").trim();
      next.tables[ctx.tableKey] = wf;
      return commitStore(next);
    },
    addStep: function (stageId, payload) {
      const p = payload && typeof payload === "object" ? payload : {};
      const text = String(p.text || "").trim();
      if (!text) return Promise.resolve(cloneStore(store));

      const ctx = resolveActiveContext();
      const next = cloneStore(store);
      const wf = normalizeWorkflow(next.tables[ctx.tableKey], ctx.meeting && ctx.meeting.isCommittee ? "COMMITTEE" : "PLENARY");
      const stage = wf.stages.find((s) => s.id === stageId) || wf.stages[0];
      const stepNo = stage.items.length + 1;
      stage.items.push(
        normalizeItem(
          {
            id: `${stage.id}-${Date.now()}`,
            stepLabel: String(p.stepLabel || "").trim() || toChineseStep(stepNo),
            text,
            assignee: String(p.assignee || "").trim(),
            done: false
          },
          stage.items.length
        )
      );
      next.tables[ctx.tableKey] = wf;
      return commitStore(next);
    },
    removeStep: function (stageId, itemId) {
      const ctx = resolveActiveContext();
      const next = cloneStore(store);
      const wf = normalizeWorkflow(next.tables[ctx.tableKey], ctx.meeting && ctx.meeting.isCommittee ? "COMMITTEE" : "PLENARY");
      const stage = wf.stages.find((s) => s.id === stageId);
      if (stage) {
        stage.items = stage.items
          .filter((it) => it.id !== itemId)
          .map((it, idx) => Object.assign({}, it, { stepLabel: toChineseStep(idx + 1) }));
      }
      next.tables[ctx.tableKey] = wf;
      return commitStore(next);
    },
    resetCurrentTable: function () {
      const ctx = resolveActiveContext();
      const next = cloneStore(store);
      const mode = ctx.meeting && ctx.meeting.isCommittee ? "COMMITTEE" : "PLENARY";
      next.tables[ctx.tableKey] = normalizeWorkflow(null, mode);
      return commitStore(next);
    },
    uploadToGas: function () {
      return commitStore(store, { syncGas: true, emit: true });
    },
    syncFromGas: syncFromGas
  };

  if (typeof global.setTimeout === "function") {
    global.setTimeout(() => {
      syncFromGas().catch(() => {});
    }, 0);
  }
})(window);
