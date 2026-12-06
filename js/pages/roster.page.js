/* 議員名單與分工頁邏輯：支援動態處室、多人兼任、議員／秘書分區與身分權限控管 */
(async function () {
  const CACHE_KEY = "council_roster_items";
  const FW_SPACE = "\u3000";
  const HW_SPACE = "\u0020";

  const DEFAULT_COMMITTEES = ["秘書處", "議事處", "公報處"];

  const FALLBACK_ROSTER = [
    {
      id: "mem-114-01",
      name: "林冠宇",
      memberGroup: "SENATOR",
      department: "法律學系三年級",
      committee: "議事處",
      roleTitle: "議事組召集人",
      concurrentList: ["秘書處"]
    },
    {
      id: "mem-114-02",
      name: "陳姿穎",
      memberGroup: "SENATOR",
      department: "公共行政學系三年級",
      committee: "公報處",
      roleTitle: "常務委員",
      concurrentList: ["議事處"]
    },
    {
      id: "mem-114-03",
      name: "張哲瑋",
      memberGroup: "SENATOR",
      department: "政治學系四年級",
      committee: "議事處",
      roleTitle: "委員會召集人",
      concurrentList: []
    },
    {
      id: "mem-114-04",
      name: "黃佩珊",
      memberGroup: "SECRETARY",
      department: "會計學系二年級",
      committee: "秘書處",
      roleTitle: "議事幹事",
      concurrentList: ["公報處", "議事處"]
    },
    {
      id: "mem-114-05",
      name: "吳承翰",
      memberGroup: "SECRETARY",
      department: "資訊管理學系三年級",
      committee: "秘書處",
      roleTitle: "檔案歸檔與同步承辦",
      concurrentList: ["公報處"]
    }
  ];

  let members = [];
  let filterGroup = "ALL";
  let filterCommittee = "ALL";
  let filterKeyword = "";
  let editingId = null;

  try {
    if (window.CdxLayoutLoader && typeof window.CdxLayoutLoader.loadHeader === "function") {
      await window.CdxLayoutLoader.loadHeader("#header-mount", "../html/components/header.html");
    }
  } catch (err) {
    console.error("載入抬頭時發生錯誤:", err);
  }

  function cleanFwText(val) {
    return String(val ?? "")
      .replace(/[\u0020\t]+/g, FW_SPACE)
      .replace(/\u3000+/g, FW_SPACE)
      .trim();
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeGroupKey(rawGroup, roleTitle = "", committee = "") {
    const g = String(rawGroup || "").trim().toUpperCase();
    if (g === "SECRETARY" || g === "秘書") return "SECRETARY";
    if (g === "SENATOR" || g === "議員") return "SENATOR";

    const hint = `${roleTitle}${committee}`;
    if (hint.includes("秘書") || hint.includes("幹事") || hint.includes("承辦")) {
      return "SECRETARY";
    }
    return "SENATOR";
  }

  function normalizeConcurrentList(raw) {
    if (Array.isArray(raw)) {
      return Array.from(
        new Set(raw.map((item) => cleanFwText(item)).filter(Boolean))
      );
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) return [];
      if (trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            return Array.from(
              new Set(parsed.map((item) => cleanFwText(item)).filter(Boolean))
            );
          }
        } catch (_err) {
          // 無法以 JSON 解析時退回一般字串分隔
        }
      }
      const parts = trimmed
        .split(/[,，、;；\n]+/)
        .flatMap((chunk) => chunk.split(/\u3000{2,}|\s{2,}/));
      return Array.from(new Set(parts.map((p) => cleanFwText(p)).filter(Boolean)));
    }
    return [];
  }

  function getCommitteeOptions() {
    if (window.CdxOrgStructure && typeof window.CdxOrgStructure.getUnits === "function") {
      const orgUnits = window.CdxOrgStructure.getUnits();
      const names = orgUnits
        .map((u) => cleanFwText(u && u.name))
        .filter(Boolean);
      if (names.length > 0) {
        return Array.from(new Set(names));
      }
    }
    return DEFAULT_COMMITTEES.slice();
  }

  function normalizeMember(raw, idx = 0) {
    const fallbackCommittee = getCommitteeOptions()[0] || "秘書處";
    const name = cleanFwText(raw && raw.name ? raw.name : `成員${HW_SPACE}${idx + 1}`);
    const department = cleanFwText(raw && raw.department ? raw.department : "未填寫系級");
    const committee = cleanFwText(raw && raw.committee ? raw.committee : fallbackCommittee);
    const roleTitle = cleanFwText(raw && raw.roleTitle ? raw.roleTitle : "未設定");
    const memberGroup = normalizeGroupKey(raw && raw.memberGroup, roleTitle, committee);
    const concurrentList = normalizeConcurrentList(
      raw && raw.concurrentList !== undefined
        ? raw.concurrentList
        : raw && raw.concurrentText !== undefined
          ? raw.concurrentText
          : ""
    ).filter((c) => c !== committee);

    return {
      id: String(raw && raw.id ? raw.id : `mem-${idx + 1}`).trim(),
      name,
      memberGroup,
      department,
      committee,
      roleTitle,
      concurrentList
    };
  }

  function renderConcurrentHelperUI() {
    const options = getCommitteeOptions();
    const datalistEl = document.querySelector("#concurrent-candidates");
    if (datalistEl) {
      datalistEl.innerHTML = options
        .map((c) => `<option value="${escapeHtml(c)}"></option>`)
        .join("");
    }

    const createChipsEl = document.querySelector('[data-concurrent-chips="create"]');
    if (createChipsEl) {
      createChipsEl.innerHTML = options
        .map(
          (c) =>
            `<button type="button" class="cdx-chip-btn" data-add-concurrent="${escapeHtml(c)}" data-target-form="create">${escapeHtml(c)}</button>`
        )
        .join("");
    }
  }

  function populateCommitteeSelects() {
    const options = getCommitteeOptions();
    const filterSelect = document.querySelector("[data-filter-committee]");
    const createSelect = document.querySelector('#new-member-committee, [data-create-form] select[name="committee"]');

    if (filterSelect) {
      const prev = filterCommittee;
      filterSelect.innerHTML =
        `<option value="ALL">全部處室</option>` +
        options
          .map(
            (c) =>
              `<option value="${escapeHtml(c)}" ${c === prev ? "selected" : ""}>${escapeHtml(c)}</option>`
          )
          .join("");
      if (prev !== "ALL" && !options.includes(prev)) {
        filterCommittee = "ALL";
        filterSelect.value = "ALL";
      }
    }

    if (createSelect) {
      const currentVal = createSelect.value;
      createSelect.innerHTML = options
        .map(
          (c) =>
            `<option value="${escapeHtml(c)}" ${c === currentVal ? "selected" : ""}>${escapeHtml(c)}</option>`
        )
        .join("");
    }

    renderConcurrentHelperUI();
  }

  function canManage() {
    if (window.CdxPermission && typeof window.CdxPermission.can === "function") {
      return window.CdxPermission.can("canManageRoster");
    }
    return true;
  }

  function populateRoleSwitcher() {
    const switcher = document.querySelector("[data-role-switcher]");
    if (!switcher || !window.CdxPermission) return;

    const roles = window.CdxPermission.getAllRoles();
    const activeRole = window.CdxPermission.getRole();

    switcher.innerHTML = roles
      .map(
        (r) =>
          `<option value="${escapeHtml(r.key)}" ${r.key === activeRole.key ? "selected" : ""}>身分：${escapeHtml(r.label)}</option>`
      )
      .join("");
  }

  function updatePermissionUI() {
    const hintEl = document.querySelector("[data-permission-hint]");
    const addBtn = document.querySelector('[data-action="toggle-create-form"]');
    const createPanel = document.querySelector("[data-create-panel]");
    const permitted = canManage();

    if (!permitted) {
      editingId = null;
      if (createPanel) createPanel.classList.add("is-hidden");
    }

    if (addBtn) {
      addBtn.disabled = !permitted;
    }

    if (hintEl && window.CdxPermission) {
      const role = window.CdxPermission.getRole();
      hintEl.textContent = permitted
        ? `目前身分「${role.label}」，可新增與編輯議員、秘書名單及兼任分工`
        : `目前身分「${role.label}」，僅限瀏覽名單，如需新增或編輯請切換為「議會同仁」`;
    }
  }

  function hasCommitteeMatch(member, targetCommittee) {
    if (targetCommittee === "ALL") return true;
    if (member.committee === targetCommittee) return true;
    return Array.isArray(member.concurrentList) && member.concurrentList.includes(targetCommittee);
  }

  function getFilteredMembers() {
    const keyword = filterKeyword.trim().toLowerCase();
    return members.filter((m) => {
      const matchGroup = filterGroup === "ALL" || m.memberGroup === filterGroup;
      const matchCommittee = hasCommitteeMatch(m, filterCommittee);
      const concurrentStr = Array.isArray(m.concurrentList) ? m.concurrentList.join(" ") : "";
      const matchKeyword =
        !keyword ||
        String(m.name || "").toLowerCase().includes(keyword) ||
        String(m.department || "").toLowerCase().includes(keyword) ||
        String(m.committee || "").toLowerCase().includes(keyword) ||
        String(m.roleTitle || "").toLowerCase().includes(keyword) ||
        concurrentStr.toLowerCase().includes(keyword);
      return matchGroup && matchCommittee && matchKeyword;
    });
  }

  function renderEditCard(member) {
    const committees = getCommitteeOptions();
    const hasCurrent = committees.includes(member.committee);
    const selectableCommittees = hasCurrent
      ? committees
      : [member.committee].concat(committees).filter(Boolean);

    const optionsHtml = selectableCommittees
      .map(
        (c) =>
          `<option value="${escapeHtml(c)}" ${c === member.committee ? "selected" : ""}>${escapeHtml(c)}</option>`
      )
      .join("");

    const concurrentText = Array.isArray(member.concurrentList)
      ? member.concurrentList.join(`${FW_SPACE}`)
      : "";

    const chipsHtml = committees
      .map(
        (c) =>
          `<button type="button" class="cdx-chip-btn" data-add-concurrent="${escapeHtml(c)}" data-target-id="${escapeHtml(member.id)}">${escapeHtml(c)}</button>`
      )
      .join("");

    return `
      <article class="cdx-member-card" data-member-id="${escapeHtml(member.id)}">
        <form class="cdx-form-grid" data-edit-member-form="${escapeHtml(member.id)}">
          <div class="cdx-form-field">
            <label class="cdx-form-label">姓名</label>
            <input type="text" class="cdx-input" name="name" value="${escapeHtml(member.name)}" required />
          </div>
          <div class="cdx-form-field">
            <label class="cdx-form-label">人員分區</label>
            <select class="cdx-select" name="memberGroup">
              <option value="SENATOR" ${member.memberGroup === "SENATOR" ? "selected" : ""}>議員</option>
              <option value="SECRETARY" ${member.memberGroup === "SECRETARY" ? "selected" : ""}>秘書</option>
            </select>
          </div>
          <div class="cdx-form-field">
            <label class="cdx-form-label">系級${FW_SPACE}選區</label>
            <input type="text" class="cdx-input" name="department" value="${escapeHtml(member.department)}" required />
          </div>
          <div class="cdx-form-field">
            <label class="cdx-form-label">主屬處室</label>
            <select class="cdx-select" name="committee">${optionsHtml}</select>
          </div>
          <div class="cdx-form-field">
            <label class="cdx-form-label">主職稱${FW_SPACE}分工</label>
            <input type="text" class="cdx-input" name="roleTitle" value="${escapeHtml(member.roleTitle)}" required />
          </div>
          <div class="cdx-form-field">
            <label class="cdx-form-label">兼任處室／職務</label>
            <input type="text" class="cdx-input" name="concurrentText" list="concurrent-candidates" value="${escapeHtml(concurrentText)}" placeholder="可點選下方處室，或自行輸入" />
            <div class="cdx-chip-row">${chipsHtml}</div>
          </div>
          <div class="cdx-form-actions">
            <button type="button" class="cdx-btn-secondary" data-action="cancel-edit" data-id="${escapeHtml(member.id)}">取消</button>
            <button type="submit" class="cdx-btn-primary">儲存</button>
          </div>
        </form>
      </article>
    `;
  }

  function renderMemberCard(member, permitted) {
    if (editingId === member.id && permitted) {
      return renderEditCard(member);
    }

    const concurrentBadges =
      Array.isArray(member.concurrentList) && member.concurrentList.length
        ? member.concurrentList
            .map((c) => `<span class="cdx-concurrent-tag">兼任${FW_SPACE}${escapeHtml(c)}</span>`)
            .join("")
        : `<span class="cdx-concurrent-empty">無兼任</span>`;

    return `
      <article class="cdx-member-card" data-member-id="${escapeHtml(member.id)}">
        <div>
          <div class="cdx-member-top">
            <div>
              <h3 class="cdx-member-name">${escapeHtml(member.name)}</h3>
              <div class="cdx-member-dept">${escapeHtml(member.department || "未填寫系級")}</div>
            </div>
            <span class="cdx-committee-badge">${escapeHtml(member.committee || "未分組")}</span>
          </div>
          <div class="cdx-member-role">分工職稱：${escapeHtml(member.roleTitle || "未設定")}</div>
          <div class="cdx-concurrent-row">${concurrentBadges}</div>
        </div>

        <div class="cdx-member-footer">
          <span class="cdx-member-id">編號：${escapeHtml(member.id)}</span>
          <button
            type="button"
            class="cdx-btn-secondary"
            data-action="start-edit"
            data-id="${escapeHtml(member.id)}"
            ${permitted ? "" : "disabled"}
          >
            編輯
          </button>
        </div>
      </article>
    `;
  }

  function renderList() {
    const listEl = document.querySelector("[data-roster-list]");
    const countEl = document.querySelector("[data-roster-count]");
    if (!listEl) return;

    const filtered = getFilteredMembers();
    if (countEl) {
      countEl.textContent = `顯示 ${filtered.length} / ${members.length}${HW_SPACE}位成員`;
    }

    if (!filtered.length) {
      listEl.innerHTML = `<div class="cdx-empty-box">目前沒有符合條件的成員紀錄</div>`;
      return;
    }

    const permitted = canManage();
    const sections = [
      { key: "SENATOR", title: "議員專區" },
      { key: "SECRETARY", title: "秘書專區" }
    ].filter((sec) => filterGroup === "ALL" || filterGroup === sec.key);

    const html = sections
      .map((sec) => {
        const groupMembers = filtered.filter((m) => m.memberGroup === sec.key);
        if (!groupMembers.length) return "";

        return `
          <section class="cdx-group-section" data-group-section="${escapeHtml(sec.key)}">
            <div class="cdx-group-header">
              <h2 class="cdx-group-title">${escapeHtml(sec.title)}</h2>
              <span class="cdx-group-count">${groupMembers.length}${HW_SPACE}人</span>
            </div>
            <div class="cdx-group-grid">
              ${groupMembers.map((m) => renderMemberCard(m, permitted)).join("")}
            </div>
          </section>
        `;
      })
      .join("");

    listEl.innerHTML =
      html || `<div class="cdx-empty-box">目前沒有符合條件的成員紀錄</div>`;
  }

  function setMembers(nextList) {
    const rawArr = Array.isArray(nextList) ? nextList : [];
    members = rawArr.map((row, idx) => normalizeMember(row, idx));
    populateCommitteeSelects();
    renderList();
  }

  function persistMutation(action, payload, applyOptimistic) {
    if (window.CdxGasSync && typeof window.CdxGasSync.mutateOptimistic === "function") {
      window.CdxGasSync.mutateOptimistic({
        cacheKey: CACHE_KEY,
        action,
        payload,
        applyOptimistic,
        onOptimistic: (nextData) => setMembers(nextData)
      });
    } else {
      setMembers(applyOptimistic(members, payload));
    }
  }

  function appendConcurrentValue(inputEl, pickedValue) {
    if (!inputEl || !pickedValue) return;
    const currentList = normalizeConcurrentList(inputEl.value);
    if (!currentList.includes(pickedValue)) {
      currentList.push(pickedValue);
    }
    inputEl.value = currentList.join(`${FW_SPACE}`);
    inputEl.focus();
  }

  function bindEvents() {
    const roleSwitcher = document.querySelector("[data-role-switcher]");
    const groupSelect = document.querySelector("[data-filter-group]");
    const committeeSelect = document.querySelector("[data-filter-committee]");
    const keywordInput = document.querySelector("[data-filter-keyword]");
    const toggleCreateBtn = document.querySelector('[data-action="toggle-create-form"]');
    const cancelCreateBtn = document.querySelector('[data-action="cancel-create"]');
    const createPanel = document.querySelector("[data-create-panel]");
    const createForm = document.querySelector("[data-create-form]");
    const listEl = document.querySelector("[data-roster-list]");

    if (typeof window.addEventListener === "function") {
      window.addEventListener("cdx:org-structure-changed", () => {
        populateCommitteeSelects();
        renderList();
      });
    }

    if (roleSwitcher && window.CdxPermission) {
      roleSwitcher.addEventListener("change", (e) => {
        window.CdxPermission.setRole(e.target.value);
        updatePermissionUI();
        renderList();
      });
    }

    if (groupSelect) {
      groupSelect.addEventListener("change", (e) => {
        filterGroup = e.target.value;
        renderList();
      });
    }

    if (committeeSelect) {
      committeeSelect.addEventListener("change", (e) => {
        filterCommittee = e.target.value;
        renderList();
      });
    }

    if (keywordInput) {
      keywordInput.addEventListener("input", (e) => {
        filterKeyword = e.target.value;
        renderList();
      });
    }

    if (toggleCreateBtn && createPanel) {
      toggleCreateBtn.addEventListener("click", () => {
        if (!canManage()) return;
        populateCommitteeSelects();
        createPanel.classList.toggle("is-hidden");
      });
    }

    if (cancelCreateBtn && createPanel && createForm) {
      cancelCreateBtn.addEventListener("click", () => {
        createForm.reset();
        createPanel.classList.add("is-hidden");
      });
    }

    if (createForm && createPanel) {
      createForm.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-add-concurrent]");
        if (!chip) return;
        const input = createForm.querySelector('input[name="concurrentText"]');
        appendConcurrentValue(input, chip.getAttribute("data-add-concurrent") || "");
      });

      createForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!canManage()) return;

        const fd = new FormData(createForm);
        const name = cleanFwText(fd.get("name"));
        if (!name) return;

        const committee = cleanFwText(fd.get("committee") || getCommitteeOptions()[0] || "秘書處");
        const newMember = normalizeMember(
          {
            id: `mem-114-${String(members.length + 1).padStart(2, "0")}-${Math.floor(Math.random() * 90 + 10)}`,
            name,
            memberGroup: fd.get("memberGroup") || "SENATOR",
            department: cleanFwText(fd.get("department") || "未填寫系級"),
            committee,
            roleTitle: cleanFwText(fd.get("roleTitle") || "未設定"),
            concurrentList: normalizeConcurrentList(fd.get("concurrentText")).filter(
              (c) => c !== committee
            )
          },
          members.length
        );

        createForm.reset();
        createPanel.classList.add("is-hidden");

        persistMutation("createRosterMember", newMember, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : members;
          return [newMember, ...base];
        });
      });
    }

    if (listEl) {
      listEl.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-add-concurrent]");
        if (chip) {
          const form = chip.closest("[data-edit-member-form]");
          const input = form ? form.querySelector('input[name="concurrentText"]') : null;
          appendConcurrentValue(input, chip.getAttribute("data-add-concurrent") || "");
          return;
        }

        const trigger = e.target.closest("[data-action]");
        if (!trigger) return;

        const actionName = trigger.dataset.action;
        const targetId = trigger.dataset.id;

        if (actionName === "start-edit" && canManage()) {
          editingId = targetId;
          renderList();
        } else if (actionName === "cancel-edit") {
          editingId = null;
          renderList();
        }
      });

      listEl.addEventListener("submit", (e) => {
        const form = e.target.closest("[data-edit-member-form]");
        if (!form || !canManage()) return;
        e.preventDefault();

        const targetId = form.dataset.editMemberForm;
        const fd = new FormData(form);
        const committee = cleanFwText(fd.get("committee") || getCommitteeOptions()[0] || "秘書處");
        const patch = {
          name: cleanFwText(fd.get("name")) || "未命名成員",
          memberGroup: normalizeGroupKey(fd.get("memberGroup")),
          department: cleanFwText(fd.get("department")) || "未填寫系級",
          committee,
          roleTitle: cleanFwText(fd.get("roleTitle")) || "未設定",
          concurrentList: normalizeConcurrentList(fd.get("concurrentText")).filter(
            (c) => c !== committee
          )
        };

        editingId = null;
        persistMutation("updateRosterMember", { id: targetId, ...patch }, (currentData) => {
          const base = Array.isArray(currentData) ? currentData : members;
          return base.map((row) => (row.id === targetId ? normalizeMember({ ...row, ...patch }) : row));
        });
      });
    }
  }

  populateRoleSwitcher();
  populateCommitteeSelects();
  updatePermissionUI();
  bindEvents();

  const cachedRoster =
    window.CdxCacheStore && typeof window.CdxCacheStore.read === "function"
      ? window.CdxCacheStore.read(CACHE_KEY)
      : null;

  if (cachedRoster && Array.isArray(cachedRoster.data) && cachedRoster.data.length > 0) {
    setMembers(cachedRoster.data);
  } else {
    setMembers(FALLBACK_ROSTER);
  }

  if (window.CdxOrgStructure && typeof window.CdxOrgStructure.syncFromGas === "function") {
    window.CdxOrgStructure.syncFromGas().catch((err) => {
      console.warn("背景同步組織架構失敗，沿用長期暫存:", err);
    });
  }

  if (window.CdxGasSync && typeof window.CdxGasSync.loadWithCache === "function") {
    await window.CdxGasSync.loadWithCache({
      cacheKey: CACHE_KEY,
      action: "getRoster",
      fallbackData:
        cachedRoster && Array.isArray(cachedRoster.data) && cachedRoster.data.length > 0
          ? cachedRoster.data
          : FALLBACK_ROSTER,
      onCached: (data) => setMembers(data),
      onSynced: (freshData) => {
        if (Array.isArray(freshData) && freshData.length > 0) {
          setMembers(freshData);
        }
      }
    });
  }
})();