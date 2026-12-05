/* 議會會議類型定義：支援真正刪除、預設保底、本機暫存與後端動態設定 */
(function (global) {
  const CONFIG_CACHE_KEY = "meeting_types_config";
  const FW_SPACE = "\u3000";

  const DEFAULT_CATEGORIES = [
    {
      key: "PLENARY_ASSEMBLY",
      label: "大會",
      codePrefix: "ASM",
      order: 1,
      active: true
    },
    {
      key: "STANDING_COMMITTEE",
      label: "常務委員會",
      codePrefix: "STM",
      order: 2,
      active: true
    }
  ];

  const DEFAULT_MEETING_TYPES = [
    {
      key: "PLENARY_PRELIMINARY",
      categoryKey: "PLENARY_ASSEMBLY",
      categoryLabel: "大會",
      subLabel: "預備會議",
      label: `大會${FW_SPACE}預備會議`,
      codePrefix: "ASM-PRE",
      order: 1,
      active: true
    },
    {
      key: "PLENARY_REGULAR",
      categoryKey: "PLENARY_ASSEMBLY",
      categoryLabel: "大會",
      subLabel: "定期會議",
      label: `大會${FW_SPACE}定期會議`,
      codePrefix: "ASM-REG",
      order: 2,
      active: true
    },
    {
      key: "PLENARY_SPECIAL",
      categoryKey: "PLENARY_ASSEMBLY",
      categoryLabel: "大會",
      subLabel: "臨時會議",
      label: `大會${FW_SPACE}臨時會議`,
      codePrefix: "ASM-SPC",
      order: 3,
      active: true
    },
    {
      key: "STANDING_COMMITTEE",
      categoryKey: "STANDING_COMMITTEE",
      categoryLabel: "常務委員會",
      subLabel: "常務委員會",
      label: "常務委員會",
      codePrefix: "STM",
      order: 4,
      active: true
    }
  ];

  let categories = DEFAULT_CATEGORIES.map((c) => Object.assign({}, c));
  let meetingTypes = DEFAULT_MEETING_TYPES.map((t) => Object.assign({}, t));
  let typeMap = {};

  function toFullwidthSep(text) {
    return String(text ?? "")
      .replace(/[\u0020\t]+/g, FW_SPACE)
      .replace(/\u3000+/g, FW_SPACE)
      .trim();
  }

  function normalizeCategory(raw, index = 0) {
    const key = String(raw && raw.key ? raw.key : `CAT_${index + 1}`).trim();
    const label = toFullwidthSep(raw && raw.label ? raw.label : key);
    const codePrefix = String(raw && raw.codePrefix ? raw.codePrefix : "MTG").trim();
    return {
      key,
      label,
      codePrefix,
      order: typeof raw?.order === "number" ? raw.order : index + 1,
      active: raw?.active !== false
    };
  }

  function normalizeMeetingType(raw, catLookup, index = 0) {
    const categoryKey = String(
      raw && raw.categoryKey ? raw.categoryKey : "PLENARY_ASSEMBLY"
    ).trim();
    const matchedCat = catLookup[categoryKey] || {
      key: categoryKey,
      label: raw?.categoryLabel || categoryKey,
      codePrefix: "MTG"
    };
    const categoryLabel = toFullwidthSep(
      raw && raw.categoryLabel ? raw.categoryLabel : matchedCat.label
    );
    const subLabel = toFullwidthSep(
      raw && raw.subLabel ? raw.subLabel : raw?.label || `類型${FW_SPACE}${index + 1}`
    );
    const rawLabel = toFullwidthSep(raw && raw.label ? raw.label : "");
    const label = rawLabel
      ? rawLabel
      : categoryLabel === subLabel
        ? subLabel
        : `${categoryLabel}${FW_SPACE}${subLabel}`;
    const key = String(
      raw && raw.key ? raw.key : `${matchedCat.codePrefix || "MTG"}_${index + 1}`
    ).trim();
    const codePrefix = String(
      raw && raw.codePrefix ? raw.codePrefix : matchedCat.codePrefix || "MTG"
    ).trim();

    return {
      key,
      categoryKey,
      categoryLabel,
      subLabel,
      label,
      codePrefix,
      order: typeof raw?.order === "number" ? raw.order : index + 1,
      active: raw?.active !== false
    };
  }

  function rebuildIndex() {
    categories.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    meetingTypes.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

    const catLookup = {};
    categories.forEach((c) => {
      catLookup[c.key] = c;
    });

    meetingTypes = meetingTypes.map((t, idx) => normalizeMeetingType(t, catLookup, idx));

    const nextMap = {};
    meetingTypes.forEach((item) => {
      nextMap[item.key] = item;
      nextMap[item.label] = item;
      if (item.subLabel) {
        nextMap[item.subLabel] = item;
      }
    });
    typeMap = nextMap;
  }

  function applyConfig(nextConfig = {}) {
    const hasCustomCats = Array.isArray(nextConfig.categories);
    const hasCustomTypes = Array.isArray(nextConfig.meetingTypes);

    const rawCats = hasCustomCats ? nextConfig.categories : DEFAULT_CATEGORIES;
    const rawTypes = hasCustomTypes ? nextConfig.meetingTypes : DEFAULT_MEETING_TYPES;

    categories = rawCats.map((c, idx) => normalizeCategory(c, idx));
    meetingTypes = rawTypes.map((t, idx) => normalizeMeetingType(t, {}, idx));
    rebuildIndex();
    return getConfig();
  }

  function getConfig() {
    return {
      categories: categories.map((c) => Object.assign({}, c)),
      meetingTypes: meetingTypes.map((t) => Object.assign({}, t))
    };
  }

  function emitConfigChanged(savedConfig) {
    if (typeof global.dispatchEvent === "function" && typeof global.CustomEvent === "function") {
      global.dispatchEvent(
        new global.CustomEvent("cdx:meeting-types-changed", {
          detail: { config: savedConfig }
        })
      );
    }
  }

  function persistConfigToGas(savedConfig) {
    const gas = global.CdxGasSync;
    if (!gas || typeof gas.mutateOptimistic !== "function") return null;

    return gas.mutateOptimistic({
      cacheKey: CONFIG_CACHE_KEY,
      action: "saveMeetingTypesConfig",
      payload: savedConfig,
      applyOptimistic: () => savedConfig
    });
  }

  function setConfig(nextConfig = {}, options = {}) {
    const saved = applyConfig(nextConfig);
    const store = global.CdxCacheStore;
    const shouldSyncGas = options.syncGas !== false;

    if (store && typeof store.write === "function") {
      store.write(CONFIG_CACHE_KEY, saved, {
        source: options.source || "admin-config",
        pendingSync: shouldSyncGas
      });
    }

    if (shouldSyncGas) {
      persistConfigToGas(saved);
    }

    emitConfigChanged(saved);
    return saved;
  }

  function removeMeetingType(typeKey) {
    const currentCfg = getConfig();
    const nextTypes = currentCfg.meetingTypes.filter((item) => item.key !== typeKey);
    return setConfig({
      categories: currentCfg.categories,
      meetingTypes: nextTypes
    });
  }

  function removeCategory(categoryKey, options = {}) {
    const deleteTypes = options.deleteTypes !== false;
    const currentCfg = getConfig();
    const nextCats = currentCfg.categories.filter((cat) => cat.key !== categoryKey);
    const nextTypes = deleteTypes
      ? currentCfg.meetingTypes.filter((item) => item.categoryKey !== categoryKey)
      : currentCfg.meetingTypes;

    return setConfig({
      categories: nextCats,
      meetingTypes: nextTypes
    });
  }

  function resetConfig(options = {}) {
    return setConfig(
      {
        categories: DEFAULT_CATEGORIES,
        meetingTypes: DEFAULT_MEETING_TYPES
      },
      Object.assign({ source: "default-reset", syncGas: true }, options)
    );
  }

  function loadFromCache() {
    const store = global.CdxCacheStore;
    if (store && typeof store.read === "function") {
      const cached = store.read(CONFIG_CACHE_KEY);
      if (cached && cached.data && typeof cached.data === "object") {
        applyConfig(cached.data);
        return getConfig();
      }
    }
    rebuildIndex();
    return getConfig();
  }

  async function syncFromGas() {
    const gas = global.CdxGasSync;
    if (!gas || typeof gas.loadWithCache !== "function") {
      return loadFromCache();
    }
    return gas.loadWithCache({
      cacheKey: CONFIG_CACHE_KEY,
      action: "getMeetingTypesConfig",
      fallbackData: getConfig(),
      onCached: (data) => {
        if (data && typeof data === "object") {
          applyConfig(data);
          emitConfigChanged(getConfig());
        }
      },
      onSynced: (data) => {
        if (data && typeof data === "object") {
          applyConfig(data);
          emitConfigChanged(getConfig());
        }
      }
    });
  }

  function getCategories(options = {}) {
    const includeInactive = Boolean(options.includeInactive);
    return categories
      .filter((c) => includeInactive || c.active !== false)
      .map((c) => Object.assign({}, c));
  }

  function getAll(options = {}) {
    const includeInactive = Boolean(options.includeInactive);
    return meetingTypes
      .filter((t) => includeInactive || t.active !== false)
      .map((t) => Object.assign({}, t));
  }

  function getByCategory(categoryKey, options = {}) {
    const includeInactive = Boolean(options.includeInactive);
    return meetingTypes
      .filter(
        (item) =>
          item.categoryKey === categoryKey &&
          (includeInactive || item.active !== false)
      )
      .map((item) => Object.assign({}, item));
  }

  function getByKeyOrLabel(value) {
    if (!value) {
      return Object.assign({}, meetingTypes[1] || DEFAULT_MEETING_TYPES[1]);
    }
    const normalizedVal = toFullwidthSep(value);
    if (typeMap[value]) {
      return Object.assign({}, typeMap[value]);
    }
    if (typeMap[normalizedVal]) {
      return Object.assign({}, typeMap[normalizedVal]);
    }
    const matched = meetingTypes.find(
      (item) =>
        item.key === normalizedVal ||
        item.label === normalizedVal ||
        item.subLabel === normalizedVal
    );
    if (matched) {
      return Object.assign({}, matched);
    }
    return {
      key: normalizedVal,
      categoryKey: "CUSTOM",
      categoryLabel: `自訂${FW_SPACE}歷史類型`,
      subLabel: normalizedVal,
      label: normalizedVal,
      codePrefix: "CUS",
      active: false
    };
  }

  rebuildIndex();
  loadFromCache();

  global.CdxMeetingTypes = {
    getCategories,
    getAll,
    getByCategory,
    getByKeyOrLabel,
    getConfig,
    setConfig,
    removeMeetingType,
    removeCategory,
    resetConfig,
    loadFromCache,
    syncFromGas
  };
})(window);