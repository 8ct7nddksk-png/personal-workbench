/* ============ 备份：本地导出 / 导入 ============ */
"use strict";

// 清理旧版云端同步配置（令牌等），本版本仅使用本地备份
localStorage.removeItem("personal_workbench_sync_v1");

function exportData(silent) {
  const raw = localStorage.getItem(DB_KEY) || "{}";
  const blob = new Blob([raw], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "工作台备份-" + todayStr() + "-" + nowHM().replace(":", "") + ".json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  if (!silent) toast("备份文件已导出 ✓");
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let data;
    try {
      data = JSON.parse(reader.result);
      if (!data || typeof data !== "object" || !("fin" in data)) throw new Error("bad");
    } catch (e) { toast("文件格式不正确，请选择导出的备份文件"); return; }
    exportData(true); // 覆盖前先自动导出当前数据，防误操作
    localStorage.setItem(DB_KEY, JSON.stringify(data));
    toast("导入成功，正在刷新…");
    setTimeout(() => location.reload(), 800);
  };
  reader.readAsText(file);
}

/* ---------- 设置弹窗（仅本地备份） ---------- */
function openSyncModal() {
  const html =
    '<div class="sync-card"><h4>📱 本地备份</h4>' +
    '<div class="sync-row">' +
    '<button class="btn solid" id="btnExport">导出备份文件</button>' +
    '<button class="btn ghost" id="btnImport">导入备份文件</button>' +
    '</div>' +
    '<div class="sync-note">数据仅保存在本浏览器中，清缓存或换设备前请务必先「导出备份文件」。导出的 JSON 可存到微信「文件传输助手」、邮箱、iCloud、网盘等，换设备后打开本应用「导入备份文件」即可完整恢复。导入前会自动把当前数据再导出一份，防止误覆盖。</div></div>';
  openModal("数据备份", html, () => {
    $("btnExport").onclick = () => exportData(false);
    $("btnImport").onclick = () => $("importFile").click();
    $("importFile").onchange = e => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ""; };
  });
}

$("btnSettings").addEventListener("click", openSyncModal);
