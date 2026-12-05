/* 議事錄五階段狀態定義（單一來源） */
(function (global) {
  const STATUS_LIST = [
    {
      key: "NOT_STARTED",
      label: "未開始製作",
      shortLabel: "未開始",
      cssVar: "var(--status-todo)",
      isPublic: false
    },
    {
      key: "IN_PROGRESS",
      label: "未製作完成",
      shortLabel: "製作中",
      cssVar: "var(--status-doing)",
      isPublic: false
    },
    {
      key: "UPLOADED_INTERNAL",
      label: "已上傳內部",
      shortLabel: "已傳內部",
      cssVar: "var(--status-internal)",
      isPublic: false
    },
    {
      key: "CONFIRMED",
      label: "已確認完畢",
      shortLabel: "已確認",
      cssVar: "var(--status-confirmed)",
      isPublic: false
    },
    {
      key: "PUBLISHED_EXTERNAL",
      label: "已上傳外部",
      shortLabel: "已公開",
      cssVar: "var(--status-external)",
      isPublic: true
    }
  ];

  const STATUS_MAP = STATUS_LIST.reduce((acc, item) => {
    acc[item.key] = item;
    acc[item.label] = item;
    return acc;
  }, {});

  function getAll() {
    return STATUS_LIST.slice();
  }

  function getByKeyOrLabel(value) {
    if (!value) return STATUS_LIST[0];
    return STATUS_MAP[value] || STATUS_LIST[0];
  }

  function canViewPublicly(statusValue) {
    return Boolean(getByKeyOrLabel(statusValue).isPublic);
  }

  global.CdxMinutesStatus = {
    getAll,
    getByKeyOrLabel,
    canViewPublicly
  };
})(window);