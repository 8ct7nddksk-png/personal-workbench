/* ============ 备份与同步：本地导出/导入 + GitHub Gist 云端同步 ============ */
"use strict";

const SYNC_CFG_KEY = "personal_workbench_sync_v1";
const GIST_FILE = "workbench-data.json";
let syncCfg = {};
try { syncCfg = JSON.parse(localStorage.getItem(SYNC_CFG_KEY)) || {}; } catch (e) { syncCfg = {}; }
function saveSyncCfg() { localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(syncCfg)); }

/* ---------- 状态提示 ---------- */
function syncStatus(text) {
  const el = $("syncStatus");
  if (el) el.textContent = text;
}
function defaultSyncStatus() {
  if (syncCfg.token && syncCfg.gistId) {
    const t = syncCfg.lastPush ? "，上次上传 " + syncCfg.lastPush.slice(0, 19).replace("T", " ") : "";
    syncStatus("已连接云端 ✓（自动同步开启" + t + "）");
  } else if (syncCfg.token) {
    syncStatus("令牌已保存，尚未创建云端备份（点「上传到云端」创建）");
  } else {
    syncStatus("未配置云同步。数据目前仅保存在本浏览器，清缓存会丢失，请至少使用「导出备份文件」。");
  }
}

/* ---------- 本地备份：导出 / 导入 ---------- */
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

/* ---------- 云同步（GitHub Gist） ---------- */
function ghHeaders() {
  return { "Authorization": "Bearer " + syncCfg.token, "Accept": "application/vnd.github+json" };
}

async function cloudPush(silent) {
  if (!syncCfg.token) { if (!silent) toast("请先配置 GitHub 令牌"); return false; }
  const content = localStorage.getItem(DB_KEY) || "{}";
  try {
    let r;
    if (syncCfg.gistId) {
      r = await fetch("https://api.github.com/gists/" + syncCfg.gistId, { method: "PATCH", headers: ghHeaders(), body: JSON.stringify({ files: { [GIST_FILE]: { content } } }) });
    } else {
      r = await fetch("https://api.github.com/gists", { method: "POST", headers: ghHeaders(), body: JSON.stringify({ description: "个人工作台数据备份（勿删除）", files: { [GIST_FILE]: { content } }, public: false }) });
    }
    if (!r.ok) {
      const tip = r.status === 401 ? "令牌无效或已过期" : (r.status === 403 || r.status === 404) ? "令牌缺少 gist 权限" : "HTTP " + r.status;
      if (!silent) toast("云端上传失败：" + tip);
      if (!silent) syncStatus("云端状态：上传失败（" + tip + "）");
      return false;
    }
    const g = await r.json();
    if (!syncCfg.gistId) { syncCfg.gistId = g.id; saveSyncCfg(); }
    syncCfg.lastPush = new Date().toISOString();
    saveSyncCfg();
    if (!silent) { toast("已上传到云端 ✓"); }
    if ($("syncStatus")) defaultSyncStatus();
    return true;
  } catch (e) {
    if (!silent) { toast("云端上传失败（网络原因）"); syncStatus("云端状态：上传失败（网络原因）"); }
    return false;
  }
}

async function cloudPull() {
  if (!syncCfg.token) { toast("请先配置 GitHub 令牌"); return; }
  if (!syncCfg.gistId) { toast("云端还没有备份，请先「上传到云端」"); return; }
  syncStatus("正在读取云端…");
  try {
    const r = await fetch("https://api.github.com/gists/" + syncCfg.gistId, { headers: ghHeaders() });
    if (!r.ok) { toast("云端读取失败：HTTP " + r.status); defaultSyncStatus(); return; }
    const g = await r.json();
    const f = g.files && g.files[GIST_FILE];
    if (!f || !f.content) { toast("云端暂无数据"); defaultSyncStatus(); return; }
    let data;
    try { data = JSON.parse(f.content); } catch (e) { toast("云端数据格式错误"); defaultSyncStatus(); return; }
    const cloudTime = (g.updated_at || "").slice(0, 19).replace("T", " ") || "未知";
    openModal("从云端恢复", '<p>云端备份时间：<b>' + esc(cloudTime) + '</b></p>' +
      '<p class="sync-note">将用云端数据覆盖本机数据。为防误操作，覆盖前会自动把本机当前数据导出为一份备份文件。</p>' +
      formActions("确认恢复"), () => {
        $("mOk").onclick = () => {
          exportData(true);
          localStorage.setItem(DB_KEY, JSON.stringify(data));
          syncCfg.lastPush = g.updated_at || new Date().toISOString();
          saveSyncCfg();
          toast("恢复成功，正在刷新…");
          setTimeout(() => location.reload(), 800);
        };
      });
    defaultSyncStatus();
  } catch (e) {
    toast("云端读取失败（网络原因）");
    defaultSyncStatus();
  }
}

/* ---------- 自动推送（保存后防抖 3 秒） ---------- */
let _pushTimer = null;
window.autoPushSync = function () {
  if (!syncCfg.token || !syncCfg.gistId) return;
  clearTimeout(_pushTimer);
  _pushTimer = setTimeout(() => cloudPush(true), 3000);
};

/* ---------- 打开应用时检测云端是否有更新的备份 ---------- */
async function checkCloudOnLoad() {
  if (!syncCfg.token || !syncCfg.gistId) return;
  try {
    const r = await fetch("https://api.github.com/gists/" + syncCfg.gistId, { headers: ghHeaders() });
    if (!r.ok) return;
    const g = await r.json();
    const f = g.files && g.files[GIST_FILE];
    if (!f || !f.content) return;
    const cloudAt = new Date(g.updated_at || 0).getTime();
    const localAt = new Date(syncCfg.lastPush || 0).getTime();
    // 云端比本机记录的最近一次上传更新 → 说明另一台设备上传过
    if (cloudAt - localAt > 60000) {
      openModal("发现云端更新备份", '<p>检测到云端有一份更新的备份（' + esc((g.updated_at || "").slice(0, 19).replace("T", " ")) + '），可能来自其他设备。</p>' +
        '<p class="sync-note">点「恢复」用云端数据覆盖本机；点「取消」继续使用本机数据（本机数据上传后也会保存在云端）。</p>' +
        formActions("恢复云端数据"), () => {
          $("mOk").onclick = () => {
            localStorage.setItem(DB_KEY, f.content);
            syncCfg.lastPush = g.updated_at || new Date().toISOString();
            saveSyncCfg();
            toast("恢复成功，正在刷新…");
            setTimeout(() => location.reload(), 800);
          };
        });
    }
  } catch (e) { /* 网络不可用静默跳过 */ }
}

/* ---------- 设置弹窗 ---------- */
function openSyncModal() {
  const html =
    '<div class="sync-card"><h4>📱 本地备份</h4>' +
    '<div class="sync-row">' +
    '<button class="btn solid" id="btnExport">导出备份文件</button>' +
    '<button class="btn ghost" id="btnImport">导入备份文件</button>' +
    '</div><div class="sync-note">导出的 JSON 文件可保存到微信「文件传输助手」、iCloud、网盘等，换设备后随时导入恢复。</div></div>' +
    '<div class="sync-card"><h4>☁️ 云端同步（GitHub）</h4>' +
    '<div class="sync-status" id="syncStatus"></div>' +
    '<input class="sync-input" id="syncToken" type="password" placeholder="粘贴 GitHub 个人令牌（需 gist 权限）" value="' + esc(syncCfg.token || "") + '">' +
    '<div class="sync-row">' +
    '<button class="btn ghost" id="btnSaveToken">保存令牌</button>' +
    '<button class="btn solid" id="btnPush">上传到云端</button>' +
    '<button class="btn ghost" id="btnPull">从云端恢复</button>' +
    '</div>' +
    '<div class="sync-note">配置后：本机数据修改会自动上传云端；打开应用时若云端有其他设备上传的新备份会自动提示恢复。清缓存/换设备后只需重新粘贴一次令牌并点「从云端恢复」。<br>令牌创建方法：GitHub → Settings → Developer settings → Personal access tokens（classic）→ Generate new token，勾选 <b>gist</b> 权限。</div></div>';
  openModal("备份与同步", html, () => {
    defaultSyncStatus();
    $("btnExport").onclick = () => exportData(false);
    $("btnImport").onclick = () => $("importFile").click();
    $("importFile").onchange = e => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ""; };
    $("btnSaveToken").onclick = () => {
      const t = $("syncToken").value.trim();
      if (!t) { toast("请输入令牌"); return; }
      syncCfg.token = t; saveSyncCfg();
      toast("令牌已保存 ✓");
      defaultSyncStatus();
    };
    $("btnPush").onclick = () => {
      const t = $("syncToken").value.trim();
      if (t && t !== syncCfg.token) { syncCfg.token = t; saveSyncCfg(); }
      cloudPush(false);
    };
    $("btnPull").onclick = () => {
      const t = $("syncToken").value.trim();
      if (t && t !== syncCfg.token) { syncCfg.token = t; saveSyncCfg(); }
      cloudPull();
    };
  });
}

$("btnSettings").addEventListener("click", openSyncModal);

// 延迟一点检测云端，避免与首次渲染冲突
setTimeout(checkCloudOnLoad, 1500);
