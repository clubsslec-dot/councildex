/* Councildex 身分與權限控管核心（單一來源） */
(function (global) {
  const STORAGE_KEY = "cdx_session_role_v1";

  const ROLES = {
    GUEST: {
      key: "GUEST",
      label: "訪客",
      level: 0,
      canViewInternal: false,
      canEditMinutes: false,
      canCreateMinutes: false,
      canManageRoster: false
    },
    REGISTERED: {
      key: "REGISTERED",
      label: "一般註冊者",
      level: 1,
      canViewInternal: false,
      canEditMinutes: false,
      canCreateMinutes: false,
      canManageRoster: false
    },
    COUNCIL_STAFF: {
      key: "COUNCIL_STAFF",
      label: "議會同仁",
      level: 2,
      canViewInternal: true,
      canEditMinutes: true,
      canCreateMinutes: true,
      canManageRoster: true
    }
  };

  let currentRoleKey = "COUNCIL_STAFF";

  function loadInitialRole() {
    try {
      const saved = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      if (saved && ROLES[saved]) {
        currentRoleKey = saved;
      }
    } catch (err) {
      currentRoleKey = "COUNCIL_STAFF";
    }
  }

  function setRole(roleKey) {
    if (!ROLES[roleKey]) return getRole();
    currentRoleKey = roleKey;
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, roleKey);
      }
    } catch (err) {
      // 忽略儲存空間限制錯誤
    }
    global.dispatchEvent(
      new CustomEvent("cdx:role-changed", {
        detail: { role: getRole() }
      })
    );
    return getRole();
  }

  function getRole() {
    return { ...ROLES[currentRoleKey] };
  }

  function getAllRoles() {
    return Object.keys(ROLES).map((key) => ({ ...ROLES[key] }));
  }

  function can(permissionKey) {
    const role = ROLES[currentRoleKey] || ROLES.GUEST;
    return Boolean(role[permissionKey]);
  }

  function canViewMinute(statusValue) {
    const role = ROLES[currentRoleKey] || ROLES.GUEST;
    if (role.canViewInternal) return true;
    if (global.CdxMinutesStatus && typeof global.CdxMinutesStatus.canViewPublicly === "function") {
      return global.CdxMinutesStatus.canViewPublicly(statusValue);
    }
    return statusValue === "PUBLISHED_EXTERNAL" || statusValue === "已上傳外部";
  }

  loadInitialRole();

  global.CdxPermission = {
    setRole,
    getRole,
    getAllRoles,
    can,
    canViewMinute
  };
})(window);