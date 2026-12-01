/* ============ 备份与同步：本地导出/导入 + GitHub Gist 云端同步（AES-256-GCM 加密） ============ */
"use strict";

const SYNC_CFG_KEY = "personal_workbench_sync_v1";
const GIST_FILE = "workbench-data.json";
let syncCfg = {};
try { syncCfg = JSON.parse(localStorage.getItem(SYNC_CFG_KEY)) || {}; } catch (e) { syncCfg = {}; }
function saveSyncCfg() { localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(syncCfg)); }
function loadCfg() { try { syncCfg = JSON.parse(localStorage.getItem(SYNC_CFG_KEY)) || {}; } catch (e) { syncCfg = {}; } }

let sessPwd = null; // 本次会话已解锁的同步密码（仅内存，不落盘）

/* ---------- Base64 工具 ---------- */
function b64(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; bytes.forEach(b => s += String.fromCharCode(b));
  return btoa(s);
}
function unb64(str) {
  const s = atob(str); const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

/* ---------- 密码加密（Web Crypto：PBKDF2 + AES-256-GCM） ---------- */
async function deriveKey(password, saltBytes) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBytes, iterations: 100000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false, ["encrypt", "decrypt"]
  );
}
async function aesEncrypt(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return { iv: b64(iv), data: b64(ct) };
}
async function aesDecrypt(key, ivB64, dataB64) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(ivB64) }, key, unb64(dataB64));
  return new TextDecoder().decode(pt);
}
function isEncryptedPayload(content) {
  try { const o = JSON.parse(content); return !!(o && o.enc === 1 && o.iv && o.data); } catch (e) { return false; }
}

// 设置/修改密码：写入校验值；若已解锁则立即用新密码重新上传
async function setupPassword(newPwd) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(newPwd, salt);
  const check = await aesEncrypt(key, "workbench-ok");
  syncCfg.crypto = { salt: b64(salt), check };
  saveSyncCfg();
  sessPwd = newPwd;
  if (syncCfg.token && syncCfg.gistId) await cloudPush(false);
}

// 解锁：用已存盐派生密钥，解密校验串验证密码
async function tryUnlock(pwd) {
  if (!syncCfg.crypto) { sessPwd = pwd; return true; }
  try {
    const key = await deriveKey(pwd, unb64(syncCfg.crypto.salt));
    const ok = await aesDecrypt(key, syncCfg.crypto.check.iv, syncCfg.crypto.check.data);
    if (ok === "workbench-ok") { sessPwd = pwd; return true; }
  } catch (e) { /* fallthrough */ }
  return false;
}

/* ---------- 状态提示 ---------- */
function syncStatus(text) { const el = $("syncStatus"); if (el) el.textContent = text; }
function cryptoStatusText() {
  if (!syncCfg.crypto) return "未设置同步密码";
  return sessPwd ? "密码已设置，本次会话已解锁 🔓" : "密码已设置，本次会话未锁定状态需解锁";
}
function defaultSyncStatus() {
  let base;
  if (syncCfg.token && syncCfg.gistId) {
    const t = syncCfg.lastPush ? "，上次上传 " + syncCfg.lastPush.slice(0, 19).replace("T", " ") : "";
    base = "已连接云端 ✓（自动同步开启" + t + "）";
  } else if (syncCfg.token) {
    base = "令牌已保存，尚未创建云端备份（点「上传到云端」创建）";
  } else {
    base = "未配置云同步。数据目前仅保存在本浏览器，清缓存会丢失，请至少使用「导出备份文件」。";
  }
  syncStatus(base + "　|　🔐 " + cryptoStatusText());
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

/* ---------- 云同步（GitHub Gist，加密存储） ---------- */
function ghHeaders() {
  return { "Authorization": "Bearer " + syncCfg.token, "Accept": "application/vnd.github+json" };
}

async function cloudPush(silent) {
  if (!syncCfg.token) { if (!silent) toast("请先配置 GitHub 令牌"); return false; }
  const raw = localStorage.getItem(DB_KEY) || "{}";
  let content = raw;
  if (syncCfg.crypto) {
    if (!sessPwd) { if (!silent) toast("请先解锁同步密码"); return false; }
    try {
      const key = await deriveKey(sessPwd, unb64(syncCfg.crypto.salt));
      const enc = await aesEncrypt(key, raw);
      content = JSON.stringify({ enc: 1, salt: syncCfg.crypto.salt, iv: enc.iv, data: enc.data });
    } catch (e) { if (!silent) toast("加密失败"); return false; }
  }
  try {
    let r;
    if (syncCfg.gistId) {
      r = await fetch("https://api.github.com/gists/" + syncCfg.gistId, { method: "PATCH", headers: ghHeaders(), body: JSON.stringify({ files: { [GIST_FILE]: { content } } }) });
    } else {
      r = await fetch("https://api.github.com/gists", { method: "POST", headers: ghHeaders(), body: JSON.stringify({ description: "个人工作台加密数据备份（勿删除）", files: { [GIST_FILE]: { content } }, public: false }) });
    }
    if (!r.ok) {
      const tip = r.status === 401 ? "令牌无效或已过期" : (r.status === 403 || r.status === 404) ? "令牌缺少 gist 权限" : "HTTP " + r.status;
      if (!silent) { toast("云端上传失败：" + tip); syncStatus("云端状态：上传失败（" + tip + "）"); }
      return false;
    }
    const g = await r.json();
    if (!syncCfg.gistId) { syncCfg.gistId = g.id; saveSyncCfg(); }
    syncCfg.lastPush = new Date().toISOString();
    saveSyncCfg();
    if (!silent) toast("已加密上传到云端 ✓");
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
    let raw = f.content, encNote = "";
    if (isEncryptedPayload(f.content)) {
      if (!sessPwd) { toast("请先解锁同步密码"); openUnlockModal(); defaultSyncStatus(); return; }
      try {
        const o = JSON.parse(f.content);
        const key = await deriveKey(sessPwd, unb64(o.salt));
        raw = await aesDecrypt(key, o.iv, o.data);
      } catch (e) { toast("解密失败：密码可能已修改"); defaultSyncStatus(); return; }
      encNote = "（已解密）";
    } else {
      encNote = "（⚠️ 旧备份未加密，建议解锁密码后重新上传）";
    }
    let data;
    try { data = JSON.parse(raw); } catch (e) { toast("云端数据格式错误"); defaultSyncStatus(); return; }
    const cloudTime = (g.updated_at || "").slice(0, 19).replace("T", " ") || "未知";
    openModal("从云端恢复", '<p>云端备份时间：<b>' + esc(cloudTime) + '</b> ' + encNote + '</p>' +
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

/* ---------- 自动推送（保存后防抖 3 秒；加密且未解锁时跳过） ---------- */
let _pushTimer = null;
window.autoPushSync = function () {
  if (!syncCfg.token || !syncCfg.gistId) return;
  if (syncCfg.crypto && !sessPwd) return;
  clearTimeout(_pushTimer);
  _pushTimer = setTimeout(() => cloudPush(true), 3000);
};

/* ---------- 打开应用时检测云端是否有更新的备份 ---------- */
async function checkCloudOnLoad() {
  if (!syncCfg.token || !syncCfg.gistId) return;
  if (syncCfg.crypto && !sessPwd) { openUnlockModal(); return; }
  try {
    const r = await fetch("https://api.github.com/gists/" + syncCfg.gistId, { headers: ghHeaders() });
    if (!r.ok) return;
    const g = await r.json();
    const f = g.files && g.files[GIST_FILE];
    if (!f || !f.content) return;
    const cloudAt = new Date(g.updated_at || 0).getTime();
    const localAt = new Date(syncCfg.lastPush || 0).getTime();
    if (cloudAt - localAt > 60000) {
      openModal("发现云端更新备份", '<p>检测到云端有一份更新的备份（' + esc((g.updated_at || "").slice(0, 19).replace("T", " ")) + '），可能来自其他设备。</p>' +
        '<p class="sync-note">点「恢复」用云端数据覆盖本机；点「取消」继续使用本机数据。</p>' +
        formActions("恢复云端数据"), () => {
          $("mOk").onclick = async () => {
            let raw = f.content;
            if (isEncryptedPayload(f.content)) {
              try {
                const o = JSON.parse(f.content);
                const key = await deriveKey(sessPwd, unb64(o.salt));
                raw = await aesDecrypt(key, o.iv, o.data);
              } catch (e) { toast("解密失败"); return; }
            }
            localStorage.setItem(DB_KEY, raw);
            syncCfg.lastPush = g.updated_at || new Date().toISOString();
            saveSyncCfg();
            toast("恢复成功，正在刷新…");
            setTimeout(() => location.reload(), 800);
          };
        });
    }
  } catch (e) { /* 网络不可用静默跳过 */ }
}

/* ---------- 解锁 / 设置密码弹窗 ---------- */
function openUnlockModal() {
  openModal("解锁同步密码", '<p class="sync-note">云端备份已加密。输入同步密码解锁后，本机数据的自动上传/检测才能工作。</p>' +
    '<input class="sync-input" id="unlockPwd" type="password" placeholder="输入同步密码" autocomplete="off">' +
    formActions("解锁"), (box) => {
      $("unlockPwd").focus();
      $("mOk").onclick = async () => {
        const pwd = $("unlockPwd").value;
        if (!pwd) return;
        const ok = await tryUnlock(pwd);
        if (ok) { closeModal(); toast("已解锁 🔓"); defaultSyncStatus(); if ($("syncStatus")) defaultSyncStatus(); setTimeout(checkCloudOnLoad, 500); }
        else toast("密码不正确");
      };
    });
}

function openPasswordModal() {
  const hasOld = !!syncCfg.crypto;
  openModal(hasOld ? "修改同步密码" : "设置同步密码",
    '<p class="sync-note">密码用于加密云端备份（AES-256-GCM）。<b>密码不会上传到任何服务器</b>，请务必牢记——忘记密码将无法解密云端数据。</p>' +
    (hasOld ? '<input class="sync-input" id="oldPwd" type="password" placeholder="当前密码" autocomplete="off">' : "") +
    '<input class="sync-input" id="newPwd1" type="password" placeholder="新密码（至少 6 位）" autocomplete="off">' +
    '<input class="sync-input" id="newPwd2" type="password" placeholder="再次输入新密码" autocomplete="off">' +
    formActions(hasOld ? "修改并重新上传" : "设置密码"), (box) => {
      const first = hasOld ? $("oldPwd") : $("newPwd1");
      if (first) first.focus();
      $("mOk").onclick = async () => {
        if (hasOld) {
          const old = $("oldPwd").value;
          if (!old) { toast("请输入当前密码"); return; }
          if (!sessPwd || sessPwd !== old) {
            const ok = await tryUnlock(old);
            if (!ok) { toast("当前密码不正确"); return; }
          }
        }
        const p1 = $("newPwd1").value, p2 = $("newPwd2").value;
        if (p1.length < 6) { toast("新密码至少 6 位"); return; }
        if (p1 !== p2) { toast("两次输入的新密码不一致"); return; }
        $("mOk").disabled = true; $("mOk").textContent = "处理中…";
        await setupPassword(p1);
        closeModal();
        toast(syncCfg.gistId ? "密码已更新，数据已重新加密上传 ✓" : "密码已设置 ✓");
        if ($("syncStatus")) defaultSyncStatus();
      };
    });
}

/* ---------- 设置弹窗 ---------- */
function openSyncModal() {
  const html =
    '<div class="sync-card"><h4>📱 本地备份</h4>' +
    '<div class="sync-row">' +
    '<button class="btn solid" id="btnExport">导出备份文件</button>' +
    '<button class="btn ghost" id="btnImport">导入备份文件</button>' +
    '</div><div class="sync-note">导出的 JSON 文件可保存到微信「文件传输助手」、iCloud、网盘等，换设备后随时导入恢复。</div></div>' +
    '<div class="sync-card"><h4>🔐 同步密码</h4>' +
    '<div class="sync-status" id="cryptoStatus">' + esc(cryptoStatusText()) + '</div>' +
    '<div class="sync-row">' +
    (syncCfg.crypto && !sessPwd ? '<button class="btn ghost" id="btnUnlock">解锁密码</button>' : "") +
    '<button class="btn ' + (syncCfg.crypto ? "ghost" : "solid") + '" id="btnPwd">' + (syncCfg.crypto ? "修改密码" : "设置同步密码") + '</button>' +
    '</div><div class="sync-note">设置后云端备份将以 AES-256-GCM 加密，密码只存在您的设备上，任何人拿到云端数据也无法读取。忘记密码将无法恢复云端数据。</div></div>' +
    '<div class="sync-card"><h4>☁️ 云端同步（GitHub）</h4>' +
    '<div class="sync-status" id="syncStatus"></div>' +
    '<input class="sync-input" id="syncToken" type="password" placeholder="粘贴 GitHub 个人令牌（需 gist 权限）" value="' + esc(syncCfg.token || "") + '">' +
    '<div class="sync-row">' +
    '<button class="btn ghost" id="btnSaveToken">保存令牌</button>' +
    '<button class="btn solid" id="btnPush">上传到云端</button>' +
    '<button class="btn ghost" id="btnPull">从云端恢复</button>' +
    '</div>' +
    '<div class="sync-note">配置后：本机数据修改会自动<b>加密</b>上传云端；打开应用时若云端有其他设备上传的新备份会自动提示恢复。清缓存/换设备后只需重新粘贴一次令牌、解锁密码，点「从云端恢复」。<br>令牌创建方法：GitHub → Settings → Developer settings → Personal access tokens（classic）→ Generate new token，勾选 <b>gist</b> 权限。</div></div>';
  openModal("备份与同步", html, () => {
    defaultSyncStatus();
    $("btnExport").onclick = () => exportData(false);
    $("btnImport").onclick = () => $("importFile").click();
    $("importFile").onchange = e => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ""; };
    if ($("btnUnlock")) $("btnUnlock").onclick = openUnlockModal;
    $("btnPwd").onclick = openPasswordModal;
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
      if (syncCfg.crypto && !sessPwd) { toast("请先解锁同步密码"); openUnlockModal(); return; }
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
