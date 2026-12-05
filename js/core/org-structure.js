/* 議會組織架構設定：支援自訂單位（如秘書處）、本機暫存與 GAS 同步 */
(function (global) {
  const ORG_CACHE_KEY = "org_structure_config";
  const FW_SPACE = "\u3000";

  const DEFAULT_UNITS = [
    {
      id: "org-secretariat",
      name: "秘書處",
      code: "SEC",
      order: 1,
      active: true
    },
    {
      id: "org-proceedings",
      name: "議事組",
      code: "PRO",
      order: 2,
      active: true
    },
    {
      id: "org-standing-committee",
      name: "常務委員會",
      code: "STM",
      order: 3,
      active: true
    }
  ];

  let units = DEFAULT_UNITS.map((u) => Object.assign({}, u));

  function cleanText(val) {
    return String(val ?? "")
      .replace(/[\u0020\t]+/g, FW_SPACE)
      .replace(/\u3000+/g, FW_SPACE)
      .trim();
  }

  function normalizeUnit(raw, index = 0) {
    const name = cleanText(raw && raw.name ? raw.name : `單位${FW_SPACE}${index + 1}`);
    const id = String(raw && raw.id ? raw.id : `org-${index + 1}`).trim();
    const code = String(raw && raw.code ? raw.code : "ORG").trim().toUpperCase();
    return {
      id,
      name,
      code,
      order: typeof raw?.order === "number" ? raw.order : index + 1,
      active: raw?.active !== false
    };
  }

  function rebuild() {
    units.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    units = units.map((u, idx) => normalizeUnit(u, idx));
  }

  function getConfig() {
    return {
      units: units.map((u) => Object.assign({}, u))
    };
  }

  function emitChanged() {
    if (typeof global.dispatchEvent === "function" && typeof global.CustomEvent === "function") {
      global.dispatchEvent(
        new global.CustomEvent("cdx:org-structure-changed", {
          detail: { config: getConfig() }
        })
      );
    }
  }

  function applyConfig(nextConfig = {}) {
    const list = Array.isArray(nextConfig.units) ? nextConfig.units : DEFAULT_UNITS;
    units = list.map((u, idx) => normalizeUnit(u, idx));
    rebuild();
    return getConfig();
  }

  function persistToGas(saved) {
    const gas = global.CdxGasSync;
    if (!gas || typeof gas.mutateOptimistic !== "function") return null;
    return gas.mutateOptimistic({
      cacheKey: ORG_CACHE_KEY,
      action: "saveOrgStructureConfig",
      payload: saved,
      applyOptimistic: () => saved
    });
  }

  function setConfig(nextConfig = {}, options = {}) {
    const saved = applyConfig(nextConfig);
    const store = global.CdxCacheStore;
    const shouldSyncGas = options.syncGas !== false;

    if (store && typeof store.write === "function") {
      store.write(ORG_CACHE_KEY, saved, {
        source: options.source || "org-config",
        pendingSync: shouldSyncGas
      });
    }

    if (shouldSyncGas) {
      persistToGas(saved);
    }

    emitChanged();
    return saved;
  }

  function addUnit(input = {}) {
    const name = cleanText(input.name);
    if (!name) return getConfig();
    const code = String(input.code || "ORG").trim().toUpperCase() || "ORG";
    const current = getConfig().units;
    current.push({
      id: `org-${Date.now()}`,
      name,
      code,
      order: current.length + 1,
      active: input.active !== false
    });
    return setConfig({ units: current });
  }

  function toggleUnit(id) {
    const current = getConfig().units.map((u) =>
      u.id === id ? Object.assign({}, u, { active: u.active === false }) : u
    );
    return setConfig({ units: current });
  }

  function removeUnit(id) {
    const current = getConfig().units.filter((u) => u.id !== id);
    return setConfig({ units: current });
  }

  function resetConfig(options = {}) {
    return setConfig(
      { units: DEFAULT_UNITS },
      Object.assign({ source: "org-reset", syncGas: true }, options)
    );
  }

  function getUnits(options = {}) {
    const includeInactive = Boolean(options.includeInactive);
    return units
      .filter((u) => includeInactive || u.active !== false)
      .map((u) => Object.assign({}, u));
  }

  function loadFromCache() {
    const store = global.CdxCacheStore;
    if (store && typeof store.read === "function") {
      const cached = store.read(ORG_CACHE_KEY);
      if (cached && cached.data && typeof cached.data === "object") {
        applyConfig(cached.data);
        return getConfig();
      }
    }
    rebuild();
    return getConfig();
  }

  async function syncFromGas() {
    const gas = global.CdxGasSync;
    if (!gas || typeof gas.loadWithCache !== "function") {
      return loadFromCache();
    }
    return gas.loadWithCache({
      cacheKey: ORG_CACHE_KEY,
      action: "getOrgStructureConfig",
      fallbackData: getConfig(),
      onCached: (data) => {
        if (data && typeof data === "object") {
          applyConfig(data);
          emitChanged();
        }
      },
      onSynced: (data) => {
        if (data && typeof data === "object") {
          applyConfig(data);
          emitChanged();
        }
      }
    });
  }

  rebuild();
  loadFromCache();

  global.CdxOrgStructure = {
    getConfig,
    setConfig,
    addUnit,
    toggleUnit,
    removeUnit,
    resetConfig,
    getUnits,
    loadFromCache,
    syncFromGas
  };
})(window);