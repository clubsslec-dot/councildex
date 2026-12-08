/* 會議準備流程區塊互動：精簡承辦人欄位、阻止自動建議、點開右側下拉選單才顯示各單位人員、支援多位承辦人與再次點選取消指派 */
(function () {
  const ROSTER_CACHE_KEY = "council_roster_items";
  let openPickerKey = "";

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function extractThreeDigitClassCode(label) {
    const str = String(label || "").trim();
    const match = /(?:^|[^\d])([1-9]\d{2})(?!\d)/.exec(str);
    return match ? Number(match[1]) : null;
  }

  function compareAssigneeSort(a, b) {
    const nameA = String(a || "").trim();
    const nameB = String(b || "").trim();
    const classA = extractThreeDigitClassCode(nameA);
    const classB = extractThreeDigitClassCode(nameB);

    if (classA !== null && classB !== null) {
      if (classA !== classB) return classA - classB;
      return nameA.localeCompare(nameB, "zh-Hant");
    }
    if (classA !== null) return -1;
    if (classB !== null) return 1;
    return nameA.localeCompare(nameB, "zh-Hant");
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
      /議長|秘書長|副秘書長|秘書/.test(combinedText) ||
      concurrents.some(
        (c) =>
          /議長|秘書長|副秘書長|秘書/.test(c) ||
          deptNames.some((d) => c.includes(d))
      );

    return belongsToDept || hasTargetConcurrentOrRole;
  }

  function getGroupedAssigneeCandidates() {
    const deptNames = getActiveDepartmentNames();
    const groupsMap = new Map();

    function ensureGroup(groupName) {
      const label = String(groupName || "其他單位").trim() || "其他單位";
      if (!groupsMap.has(label)) {
        groupsMap.set(label, { label, members: [], seen: new Set() });
      }
      return groupsMap.get(label);
    }

    function addMemberToGroup(groupName, rawName) {
      const clean = String(rawName || "").trim();
      if (!clean || clean === "未指派" || clean === "待指派") return;
      const g = ensureGroup(groupName);
      const key = clean.toLowerCase();
      if (g.seen.has(key)) return;
      g.seen.add(key);
      g.members.push(clean);
    }

    if (window.CdxCacheStore && typeof window.CdxCacheStore.read === "function") {
      const rosterCache = window.CdxCacheStore.read(ROSTER_CACHE_KEY);
      const rosterRows = Array.isArray(rosterCache && rosterCache.data) ? rosterCache.data : [];
      rosterRows.forEach((member) => {
        if (!isEligibleAssigneeMember(member, deptNames)) return;
        const unitLabel =
          String(member.department || "").trim() ||
          String(member.committee || "").trim() ||
          String(member.roleTitle || "").trim() ||
          "秘書與議事人員";
        addMemberToGroup(unitLabel, member.name);
      });
    }

    if (!groupsMap.size) {
      ["林冠宇", "陳姿穎", "張哲瑋", "黃佩珊", "吳承翰"].forEach((name) =>
        addMemberToGroup("秘書與議事人員", name)
      );
    }

    return Array.from(groupsMap.values())
      .map((grp) => ({
        label: grp.label,
        members: grp.members.slice().sort(compareAssigneeSort)
      }))
      .sort((a, b) => compareAssigneeSort(a.label, b.label));
  }

  function parseAssigneeList(rawVal) {
    return String(rawVal || "")
      .split(/[,，、;；/／\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function toggleAssigneeInValue(currentRaw, personName) {
    const target = String(personName || "").trim();
    if (!target) return String(currentRaw || "").trim();
    const list = parseAssigneeList(currentRaw);
    const idx = list.findIndex((item) => item.toLowerCase() === target.toLowerCase());
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.push(target);
    }
    return list.sort(compareAssigneeSort).join("、");
  }

  function formatMeetingOptionLabel(m) {
    const datePart = m.dates && m.dates.length ? m.dates.join("、") : "未定日期";
    return `${m.title}（${datePart}）`;
  }

  function renderAssigneeDropdown(pickerKey, currentAssigneeVal) {
    if (openPickerKey !== pickerKey) return "";
    const selectedList = parseAssigneeList(currentAssigneeVal);
    const groups = getGroupedAssigneeCandidates();

    const groupsHtml = groups
      .map(
        (grp) => `
          <div class="cdx-prep-dropdown-group">
            <div class="cdx-prep-dropdown-group-title">${escapeHtml(grp.label)}</div>
            <div class="cdx-prep-dropdown-options">
              ${grp.members
                .map((person) => {
                  const active = selectedList.some(
                    (s) => s.toLowerCase() === person.toLowerCase()
                  );
                  return `
                    <button
                      type="button"
                      class="cdx-prep-dropdown-option${active ? " is-selected" : ""}"
                      data-prep-select-person="${escapeHtml(person)}"
                    >
                      <span>${escapeHtml(person)}</span>
                      <span class="cdx-prep-dropdown-check">${active ? "已指派" : ""}</span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
        `
      )
      .join("");

    return `
      <div class="cdx-prep-dropdown-menu" role="listbox" aria-label="選擇承辦人">
        ${groupsHtml || `<div class="cdx-prep-dropdown-empty">目前沒有可選取的單位人員</div>`}
      </div>
    `;
  }

  function syncPickerButtonsByEl(pickerEl, currentVal) {
    if (!pickerEl) return;
    const selectedList = parseAssigneeList(currentVal);
    pickerEl.querySelectorAll("[data-prep-select-person]").forEach((btn) => {
      const person = btn.getAttribute("data-prep-select-person") || "";
      const isSel = selectedList.some((s) => s.toLowerCase() === person.toLowerCase());
      btn.classList.toggle("is-selected", isSel);
      const checkSpan = btn.querySelector(".cdx-prep-dropdown-check");
      if (checkSpan) checkSpan.textContent = isSel ? "已指派" : "";
    });
  }

  function syncActivePickerSelection(container) {
    if (!openPickerKey) return;
    const pickers = container.querySelectorAll(".cdx-prep-assignee-picker");
    pickers.forEach((pickerEl) => {
      if (pickerEl.getAttribute("data-picker-key") !== openPickerKey) return;
      const inputEl = pickerEl.querySelector("input");
      syncPickerButtonsByEl(pickerEl, inputEl ? inputEl.value : "");
    });
  }

  function renderPrepSection() {
    const container = document.querySelector("[data-meeting-prep-mount]");
    if (!container || !window.CdxMeetingPrep) return;

    const ctx = window.CdxMeetingPrep.getContext();
    const wf = ctx.workflow;
    const activeLabel = ctx.meeting
      ? `${ctx.meeting.title}（${ctx.meeting.dates.join("、") || "未定日期"}）`
      : ctx.selectedMeetingId === "DEFAULT_COMMITTEE"
        ? "常委會預設範本"
        : "大會預設範本";

    const autoHint =
      ctx.selectedMeetingId === "AUTO" && ctx.meeting
        ? `已自動對應最近且尚未召開的會議：${activeLabel}`
        : `目前獨立表格：${activeLabel}`;

    const meetingOptionsHtml = [
      `<option value="AUTO" ${ctx.selectedMeetingId === "AUTO" ? "selected" : ""}>自動對應（最近未召開會議）</option>`,
      ...(ctx.meetings || []).map(
        (m) =>
          `<option value="${escapeHtml(m.id)}" ${ctx.selectedMeetingId === m.id ? "selected" : ""}>${escapeHtml(formatMeetingOptionLabel(m))}</option>`
      ),
      `<option value="DEFAULT_PLENARY" ${ctx.selectedMeetingId === "DEFAULT_PLENARY" ? "selected" : ""}>大會預設範本</option>`,
      `<option value="DEFAULT_COMMITTEE" ${ctx.selectedMeetingId === "DEFAULT_COMMITTEE" ? "selected" : ""}>常委會預設範本</option>`
    ].join("");

    const stagesHtml = wf.stages
      .map((stage) => {
        const doneCount = stage.items.filter((it) => it.done).length;

        const stepsHtml = stage.items
          .map((it) => {
            const pickerKey = `step:${stage.id}:${it.id}`;
            const isOpen = openPickerKey === pickerKey;
            return `
              <li class="cdx-prep-step-item${it.done ? " is-done" : ""}${isOpen ? " is-menu-open" : ""}" data-prep-item-id="${escapeHtml(it.id)}">
                <div class="cdx-prep-step-main">
                  <label class="cdx-prep-check-label">
                    <input
                      type="checkbox"
                      data-prep-toggle
                      data-stage-id="${escapeHtml(stage.id)}"
                      data-item-id="${escapeHtml(it.id)}"
                      ${it.done ? "checked" : ""}
                    />
                    <span class="cdx-prep-step-badge">${escapeHtml(it.stepLabel)}</span>
                    <span class="cdx-prep-step-text">${escapeHtml(it.text)}</span>
                  </label>
                  <button
                    type="button"
                    class="cdx-prep-remove-btn"
                    data-prep-remove
                    data-stage-id="${escapeHtml(stage.id)}"
                    data-item-id="${escapeHtml(it.id)}"
                    title="刪除此步驟"
                  >移除</button>
                </div>

                <div class="cdx-prep-assignee-picker" data-picker-key="${escapeHtml(pickerKey)}">
                  <div class="cdx-prep-assignee-row">
                    <span class="cdx-prep-assignee-label">承辦人</span>
                    <div class="cdx-prep-combo-box">
                      <input
                        type="text"
                        class="cdx-input cdx-prep-assignee-input"
                        autocomplete="off"
                        autocorrect="off"
                        autocapitalize="off"
                        spellcheck="false"
                        placeholder="可輸入多位承辦人（以、分隔）"
                        value="${escapeHtml(it.assignee || "")}"
                        data-prep-assignee
                        data-stage-id="${escapeHtml(stage.id)}"
                        data-item-id="${escapeHtml(it.id)}"
                      />
                      <button
                        type="button"
                        class="cdx-prep-dropdown-toggle"
                        data-prep-toggle-dropdown
                        data-picker-key="${escapeHtml(pickerKey)}"
                        aria-expanded="${isOpen ? "true" : "false"}"
                        title="展開各單位人員選單"
                      >▾</button>
                    </div>
                  </div>
                  ${renderAssigneeDropdown(pickerKey, it.assignee || "")}
                </div>
              </li>
            `;
          })
          .join("");

        const addPickerKey = `add:${stage.id}`;
        const isAddOpen = openPickerKey === addPickerKey;

        return `
          <article class="cdx-phase-card cdx-prep-phase-card${isAddOpen ? " is-menu-open" : ""}" data-stage-id="${escapeHtml(stage.id)}">
            <div class="cdx-phase-head">
              <span class="cdx-phase-title">${escapeHtml(stage.phase)}</span>
              <span class="cdx-type-config-meta">${doneCount}/${stage.items.length} 完成</span>
            </div>
            <div class="cdx-phase-desc">${escapeHtml(stage.summary)}</div>

            <ul class="cdx-prep-step-list">
              ${stepsHtml || `<li class="cdx-agenda-meta">此階段目前尚無步驟，可於下方手動新增。</li>`}
            </ul>

            <form class="cdx-prep-add-form" data-prep-add-form="${escapeHtml(stage.id)}">
              <input
                type="text"
                class="cdx-input"
                name="stepText"
                autocomplete="off"
                placeholder="新增此階段步驟..."
                required
              />
              <div class="cdx-prep-assignee-picker cdx-prep-add-picker" data-picker-key="${escapeHtml(addPickerKey)}">
                <div class="cdx-prep-combo-box">
                  <input
                    type="text"
                    class="cdx-input cdx-prep-assignee-input"
                    name="assignee"
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="off"
                    spellcheck="false"
                    placeholder="承辦人（可多位）"
                    data-prep-add-assignee
                  />
                  <button
                    type="button"
                    class="cdx-prep-dropdown-toggle"
                    data-prep-toggle-dropdown
                    data-picker-key="${escapeHtml(addPickerKey)}"
                    aria-expanded="${isAddOpen ? "true" : "false"}"
                    title="展開各單位人員選單"
                  >▾</button>
                </div>
                ${renderAssigneeDropdown(addPickerKey, "")}
              </div>
              <button type="submit" class="cdx-btn-secondary">新增步驟</button>
            </form>
          </article>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="cdx-section-head">
        <div>
          <h2 class="cdx-section-title">會議準備流程</h2>
          <p class="cdx-phase-desc" style="margin-top: 4px;">${escapeHtml(autoHint)}</p>
        </div>

        <div class="cdx-prep-toolbar">
          <select class="cdx-select cdx-prep-meeting-select" data-prep-meeting-select aria-label="選擇會議準備表格">
            ${meetingOptionsHtml}
          </select>
          <button type="button" class="cdx-btn-secondary" data-prep-reset>還原此表預設</button>
          <button type="button" class="cdx-btn-primary" data-prep-upload-gas>上傳至 GAS</button>
        </div>
      </div>

      <div class="cdx-lifecycle-grid cdx-prep-grid-top">
        ${stagesHtml}
      </div>

      <p class="cdx-prep-footnote">${escapeHtml(wf.note)}</p>
    `;

    syncActivePickerSelection(container);
  }

  function bindPrepEvents() {
    const container = document.querySelector("[data-meeting-prep-mount]");
    if (!container || !window.CdxMeetingPrep) return;

    document.addEventListener("mousedown", (e) => {
      if (!openPickerKey) return;
      if (e.target.closest(".cdx-prep-assignee-picker")) return;
      openPickerKey = "";
      renderPrepSection();
    });

    container.addEventListener("mousedown", (e) => {
      const toggleBtn = e.target.closest("[data-prep-toggle-dropdown]");
      if (toggleBtn) {
        e.preventDefault();
        e.stopPropagation();
        const key = toggleBtn.getAttribute("data-picker-key") || "";
        openPickerKey = openPickerKey === key ? "" : key;
        renderPrepSection();
        return;
      }

      const personBtn = e.target.closest("[data-prep-select-person]");
      if (personBtn) {
        e.preventDefault();
        e.stopPropagation();
        const person = personBtn.getAttribute("data-prep-select-person") || "";
        const pickerEl = personBtn.closest(".cdx-prep-assignee-picker");
        const inputEl = pickerEl ? pickerEl.querySelector("input") : null;
        if (!inputEl) return;

        const nextVal = toggleAssigneeInValue(inputEl.value, person);
        inputEl.value = nextVal;
        syncPickerButtonsByEl(pickerEl, nextVal);

        if (inputEl.hasAttribute("data-prep-assignee")) {
          const stageId = inputEl.getAttribute("data-stage-id");
          const itemId = inputEl.getAttribute("data-item-id");
          window.CdxMeetingPrep.updateAssignee(stageId, itemId, nextVal);
        }
      }
    });

    container.addEventListener("change", (e) => {
      const sel = e.target.closest("[data-prep-meeting-select]");
      if (sel) {
        openPickerKey = "";
        window.CdxMeetingPrep.setSelectedMeeting(sel.value);
        renderPrepSection();
        return;
      }

      const cb = e.target.closest("[data-prep-toggle]");
      if (cb) {
        window.CdxMeetingPrep.toggleItemDone(
          cb.getAttribute("data-stage-id"),
          cb.getAttribute("data-item-id"),
          cb.checked
        );
        return;
      }

      const assigneeInput = e.target.closest("[data-prep-assignee]");
      if (assigneeInput) {
        window.CdxMeetingPrep.updateAssignee(
          assigneeInput.getAttribute("data-stage-id"),
          assigneeInput.getAttribute("data-item-id"),
          assigneeInput.value
        );
      }
    });

    container.addEventListener("focusout", (e) => {
      const assigneeInput = e.target.closest("[data-prep-assignee]");
      if (!assigneeInput) return;
      window.CdxMeetingPrep.updateAssignee(
        assigneeInput.getAttribute("data-stage-id"),
        assigneeInput.getAttribute("data-item-id"),
        assigneeInput.value
      );
    });

    container.addEventListener("submit", (e) => {
      const form = e.target.closest("[data-prep-add-form]");
      if (!form) return;
      e.preventDefault();
      const stageId = form.getAttribute("data-prep-add-form");
      const fd = new FormData(form);
      const stepText = String(fd.get("stepText") || "").trim();
      const assignee = String(fd.get("assignee") || "").trim();
      if (!stepText) return;

      openPickerKey = "";
      window.CdxMeetingPrep.addStep(stageId, { text: stepText, assignee });
      form.reset();
    });

    container.addEventListener("click", async (e) => {
      if (e.target.closest("[data-prep-toggle-dropdown], [data-prep-select-person]")) {
        e.preventDefault();
        return;
      }

      const removeBtn = e.target.closest("[data-prep-remove]");
      if (removeBtn) {
        openPickerKey = "";
        window.CdxMeetingPrep.removeStep(
          removeBtn.getAttribute("data-stage-id"),
          removeBtn.getAttribute("data-item-id")
        );
        return;
      }

      const resetBtn = e.target.closest("[data-prep-reset]");
      if (resetBtn) {
        openPickerKey = "";
        await window.CdxMeetingPrep.resetCurrentTable();
        renderPrepSection();
        return;
      }

      const uploadBtn = e.target.closest("[data-prep-upload-gas]");
      if (uploadBtn) {
        const originText = uploadBtn.textContent;
        uploadBtn.disabled = true;
        uploadBtn.textContent = "上傳中...";
        if (window.CdxLoadingBar) window.CdxLoadingBar.start();
        try {
          await window.CdxMeetingPrep.uploadToGas();
          uploadBtn.textContent = "已上傳 GAS";
        } catch (err) {
          console.error("上傳會議準備流程至 GAS 失敗:", err);
          uploadBtn.textContent = "上傳失敗（已暫存）";
        } finally {
          if (window.CdxLoadingBar) window.CdxLoadingBar.done();
          window.setTimeout(() => {
            uploadBtn.disabled = false;
            uploadBtn.textContent = originText;
          }, 1500);
        }
      }
    });

    window.addEventListener("cdx:meeting-prep-changed", () => {
      if (!openPickerKey) {
        renderPrepSection();
      }
    });

    window.addEventListener("cdx:org-structure-changed", () => {
      renderPrepSection();
    });
  }

  renderPrepSection();
  bindPrepEvents();
})();
