/* 政府行政機關辦公日曆模組：優先讀取人事總處／政府開放資料日曆，支援跨年與 2026 假日備援及工作日回推 */
(function (global) {
  "use strict";

  const CACHE_KEY = "gov_workday_calendar_v1";
  const EVENT_NAME = "cdx:gov-calendar-changed";

  // 政府資料開放平臺「政府行政機關辦公日曆表」常見 JSON 端點清單
  const OPEN_DATA_ENDPOINTS = [
    "https://data.ntpc.gov.tw/api/datasets/308dcd75-6434-45bc-a95f-584da4fed251/json?page=0&size=2000",
    "https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/2026.json"
  ];

  // 2026 年放假／補假日備援（含人事總處公告之連續假期與補假）
  const HOLIDAY_2026_SET = new Set([
    "2026-01-01",
    "2026-02-14", "2026-02-15", "2026-02-16", "2026-02-17", "2026-02-18",
    "2026-02-19", "2026-02-20", "2026-02-21", "2026-02-22",
    "2026-02-27", "2026-02-28",
    "2026-04-03", "2026-04-04", "2026-04-05", "2026-04-06",
    "2026-05-01",
    "2026-06-19",
    "2026-09-25", "2026-09-28",
    "2026-10-09", "2026-10-10", "2026-10-25", "2026-10-26",
    "2026-12-25"
  ]);

  // 2026 年補班日備援（若遇補班則為工作日）
  const MAKEUP_WORKDAY_2026_SET = new Set([]);

  let dayStatusMap = {}; // { "YYYY-MM-DD": boolean (true = 放假日, false = 工作日) }
  let fetchedYears = new Set();

  function formatDateISO(dt) {
    if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return "";
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseISODate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function addDaysISO(iso, deltaDays) {
    const dt = parseISODate(iso);
    if (!dt) return "";
    dt.setDate(dt.getDate() + Number(deltaDays || 0));
    return formatDateISO(dt);
  }

  function normalizeRowDate(raw) {
    if (!raw) return "";
    const str = String(raw).trim();
    const ymd = /^(\d{4})[\/\-]?(\d{2})[\/\-]?(\d{2})$/.exec(str);
    if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
    return "";
  }

  function parseOpenDataRows(rows) {
    if (!Array.isArray(rows)) return 0;
    let count = 0;
    rows.forEach((row) => {
      if (!row || typeof row !== "object") return;
      const iso = normalizeRowDate(
        row.date || row.西元日期 || row.Date || row.ymd || ""
      );
      if (!iso) return;

      const isHolidayFlag =
        row.isHoliday === true ||
        String(row.isHoliday || "").toLowerCase() === "true" ||
        String(row.isHoliday || "").trim() === "1" ||
        String(row.是否放假 || row.放假 || "").trim() === "2" ||
        /放假|休假|假日/.test(String(row.description || row.備註 || row.name || row.節日 || ""));

      const isWorkFlag =
        row.isHoliday === false ||
        String(row.isHoliday || "").toLowerCase() === "false" ||
        String(row.是否放假 || row.放假 || "").trim() === "0" ||
        /補行上班|補班/.test(String(row.description || row.備註 || row.name || row.節日 || ""));

      if (isWorkFlag && !isHolidayFlag) {
        dayStatusMap[iso] = false;
        count += 1;
      } else if (isHolidayFlag) {
        dayStatusMap[iso] = true;
        count += 1;
      }
    });
    return count;
  }

  function readCache() {
    if (global.CdxCacheStore && typeof global.CdxCacheStore.read === "function") {
      const cached = global.CdxCacheStore.read(CACHE_KEY);
      if (cached && cached.data && typeof cached.data === "object") {
        return cached.data;
      }
    }
    try {
      const raw = global.localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return parsed && parsed.data ? parsed.data : parsed;
      }
    } catch (_e) {}
    return null;
  }

  function writeCache() {
    const data = { dayStatusMap: Object.assign({}, dayStatusMap) };
    if (global.CdxCacheStore && typeof global.CdxCacheStore.write === "function") {
      global.CdxCacheStore.write(CACHE_KEY, data, {
        source: "gov-calendar",
        pendingSync: false
      });
    }
    try {
      global.localStorage.setItem(CACHE_KEY, JSON.stringify({ data, updatedAt: Date.now() }));
    } catch (_e) {}
  }

  function emitChanged() {
    if (typeof global.dispatchEvent === "function" && typeof global.CustomEvent === "function") {
      global.dispatchEvent(new global.CustomEvent(EVENT_NAME));
    }
  }

  function isHoliday(iso) {
    const clean = String(iso || "").trim();
    const dt = parseISODate(clean);
    if (!dt) return false;

    if (Object.prototype.hasOwnProperty.call(dayStatusMap, clean)) {
      return Boolean(dayStatusMap[clean]);
    }

    if (MAKEUP_WORKDAY_2026_SET.has(clean)) {
      return false;
    }

    if (HOLIDAY_2026_SET.has(clean)) {
      return true;
    }

    const dow = dt.getDay();
    return dow === 0 || dow === 6;
  }

  function isWorkday(iso) {
    return !isHoliday(iso);
  }

  /**
   * 從 targetIso 往前推算 workdaysCount 個「工作日」（不含六日與國定／補假日）
   */
  function subtractWorkdays(targetIso, workdaysCount) {
    let cursor = String(targetIso || "").trim();
    if (!parseISODate(cursor)) return "";
    let remaining = Math.max(0, parseInt(workdaysCount, 10) || 0);
    let safety = 0;

    while (remaining > 0 && safety < 120) {
      cursor = addDaysISO(cursor, -1);
      if (!cursor) return "";
      if (isWorkday(cursor)) {
        remaining -= 1;
      }
      safety += 1;
    }

    return remaining === 0 ? cursor : "";
  }

  async function syncFromGovOpenData(year) {
    const targetYear = parseInt(year, 10) || new Date().getFullYear();
    if (fetchedYears.has(targetYear)) return;
    fetchedYears.add(targetYear);

    const endpoints = [
      `https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${targetYear}.json`,
      OPEN_DATA_ENDPOINTS[0]
    ];

    for (const url of endpoints) {
      try {
        if (typeof global.fetch !== "function") break;
        const resp = await global.fetch(url, { cache: "no-store" });
        if (!resp || !resp.ok) continue;
        const json = await resp.json();
        const rows = Array.isArray(json)
          ? json
          : Array.isArray(json && json.records)
            ? json.records
            : Array.isArray(json && json.data)
              ? json.data
              : [];
        const added = parseOpenDataRows(rows);
        if (added > 0) {
          writeCache();
          emitChanged();
          break;
        }
      } catch (_err) {
        // 跨域或網路受限時自動沿用內建假日表與快取
      }
    }
  }

  const boot = readCache();
  if (boot && boot.dayStatusMap && typeof boot.dayStatusMap === "object") {
    dayStatusMap = Object.assign({}, boot.dayStatusMap);
  }

  global.CdxGovCalendar = {
    isHoliday: isHoliday,
    isWorkday: isWorkday,
    subtractWorkdays: subtractWorkdays,
    syncYear: syncFromGovOpenData
  };
})(window);