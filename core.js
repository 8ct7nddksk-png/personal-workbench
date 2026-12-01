/* ============ 核心：数据存储 / 工具 / 弹窗 / 导航 / 折叠板块 ============ */
"use strict";

const DB_KEY = "personal_workbench_v1";

function defaultDB() {
  return {
    tasks: [],
    mtasks: [],   // 主任务+子任务 {id,title,focusSec,sub:[...]}
    countdowns: [], // 未来倒计时 {id,title,target}
    rewards: [],  // 奖励清单 {id,title,target,auto:'task'|null,count,redeemed}
    ylist: { read: [], wish: [] }, // 年度清单（读书/愿望）{id,title,done}
    fin: {
      records: [],
      cards: [],   // 储蓄卡 {id,name,amount}
      pockets: [], // 小荷包（多目标）{id,name,goal,saved,logs:[{time,amount}]}
      budget: null // {start, end, amount}
    },
    health: {
      sleep: {},      // date -> {sleep, wake, dur}
      weight: {},     // date -> kg
      period: { start: null, end: null, cycle: 28 },
      poop: {},       // date -> [ {shape,color,amount,time,dur,feel,score} ]
      water: {},      // date -> [ml,...]
      exercise: {},   // date -> {min, kcal, moves:[]}
      movePlan: {},   // dow 0-6 -> "动作1,动作2"
      diet: {}        // date -> {breakfast, lunch, dinner, snack}
    },
    habits: [],   // {id, name, icon, checks:{date:true}}
    sops: [],     // 个人SOP {id, name, steps:[{id, title, done:{date:true}}]}
    memory: [],   // 艾宾浩斯记忆任务 {id, title, date, time, rounds:[{n,off,date,done}], finished}
    memCfg: { intervals: [1, 2, 4, 7, 15] }, // 复习节点间隔（记忆后天数）
    farm: null,   // 小鸡农场状态（首次进入初始化）
    ui: { collapsed: {} } // 折叠板块状态
  };
}

let DB;
try { DB = JSON.parse(localStorage.getItem(DB_KEY)) || defaultDB(); }
catch (e) { DB = defaultDB(); }
function save() { localStorage.setItem(DB_KEY, JSON.stringify(DB)); if (typeof window.autoPushSync === "function") window.autoPushSync(); }

/* ---------- 数据迁移 ---------- */
function migrateCore() {
  const d = defaultDB();
  DB.fin = DB.fin || {};
  ["records", "cards", "pockets", "budget"].forEach(k => { if (DB.fin[k] === undefined) DB.fin[k] = d.fin[k]; });
  if (DB.fin.pocket && DB.fin.pocket.goal > 0 && !DB.fin.pockets.length) {
    DB.fin.pockets.push({ id: uid(), name: "小荷包", goal: DB.fin.pocket.goal, saved: DB.fin.pocket.saved || 0, logs: DB.fin.pocket.logs || [] });
    delete DB.fin.pocket;
  }
  DB.rewards = DB.rewards || [];
  DB.ylist = DB.ylist || { read: [], wish: [] };
  DB.ylist.read = DB.ylist.read || [];
  DB.ylist.wish = DB.ylist.wish || [];
  DB.sops = DB.sops || [];
  DB.memory = DB.memory || [];
  DB.memCfg = DB.memCfg || { intervals: [1, 2, 4, 7, 15] };
  DB.ui = DB.ui || { collapsed: {} };
  DB.ui.collapsed = DB.ui.collapsed || {};
  save();
}

/* ---------- 工具 ---------- */
function $(id) { return document.getElementById(id); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function pad(n) { return String(n).padStart(2, "0"); }
function todayStr(offset = 0) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function nowHM() { const d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
function addDays(ds, n) {
  const d = new Date(ds + "T00:00:00"); d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function daysBetween(a, b) { // a - b 的天数
  return Math.round((new Date(a + "T00:00:00") - new Date(b + "T00:00:00")) / 86400000);
}
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function fmtMoney(n) { return "¥" + Number(n || 0).toFixed(2).replace(/\.00$/, ""); }
function fmtHM(sec) {
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return (h ? pad(h) + ":" : "") + pad(m) + ":" + pad(s);
}
function monthLabel(ds) { return ds ? ds.slice(0, 7) : ""; }
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.remove("show"), 1800);
}

/* ---------- 弹窗 ---------- */
function openModal(title, bodyHTML, onMount) {
  const mask = $("modalMask"), box = $("modalBox");
  box.innerHTML = '<h2>' + esc(title) + '</h2>' + bodyHTML;
  mask.classList.add("open");
  if (onMount) onMount(box);
}
function closeModal() { $("modalMask").classList.remove("open"); }
$("modalMask").addEventListener("click", e => { if (e.target === $("modalMask")) closeModal(); });

function formActions(okText) {
  return '<div class="form-actions"><button class="btn ghost" id="mCancel">取消</button>' +
         '<button class="btn solid" id="mOk">' + esc(okText || "保存") + "</button></div>";
}
function bindForm(okFn) {
  $("mCancel").onclick = closeModal;
  $("mOk").onclick = okFn;
}

/* ---------- 可折叠板块 ---------- */
function secCard(key, title, right, inner) {
  const closed = DB.ui.collapsed[key] ? " closed" : "";
  const arrow = '<button class="icon-btn collapse-arrow" onclick="toggleSec(\'' + key + '\',event)">▾</button>';
  return '<div class="card collapsible' + closed + '" data-k="' + key + '"><h3><span class="h3-title">' + title + '</span>' +
    '<span class="h3-right">' + (right || "") + arrow + "</span></h3>" + inner + "</div>";
}
function toggleSec(key, e) {
  if (e && e.stopPropagation) e.stopPropagation();
  DB.ui.collapsed[key] = !DB.ui.collapsed[key];
  save();
  const card = document.querySelector('.card[data-k="' + key + '"]');
  if (card) card.classList.toggle("closed", !!DB.ui.collapsed[key]);
}

/* ---------- Chart.js 全局 ---------- */
Chart.defaults.font.size = 11;
Chart.defaults.font.family = "-apple-system,'PingFang SC','Noto Sans SC',sans-serif";
Chart.defaults.color = "#7a8a83";
const CHART_COLORS = ["#7fb69e", "#a9c4e8", "#e8c58f", "#e3a7a0", "#b9a8dd", "#8fd0c7", "#f0b8c9", "#c9d4a3", "#9db8e8", "#e0b98f", "#a8c5b0", "#d4c2e8"];
const charts = {};
function drawChart(canvasId, cfg) {
  const c = $(canvasId); if (!c) return;
  if (charts[canvasId]) { charts[canvasId].destroy(); delete charts[canvasId]; }
  charts[canvasId] = new Chart(c.getContext("2d"), cfg);
}
// 带中心文字的环形图
function donut(centerText, labels, values) {
  return {
    type: "doughnut",
    data: { labels, datasets: [{ data: values, backgroundColor: labels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]), borderWidth: 2, borderColor: "#fff" }] },
    options: {
      cutout: "62%", responsive: true,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              const total = ctx.dataset.data.reduce((a, b) => a + b, 0) || 1;
              return " " + ctx.label + "：" + ctx.parsed.toFixed(2) + "（" + (ctx.parsed / total * 100).toFixed(1) + "%）";
            }
          }
        }
      }
    },
    plugins: [{
      id: "centerText",
      afterDraw(chart) {
        const { ctx, chartArea } = chart;
        const x = (chartArea.left + chartArea.right) / 2, y = (chartArea.top + chartArea.bottom) / 2;
        ctx.save(); ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "#7a8a83"; ctx.font = "11px sans-serif";
        const lines = String(centerText).split("\n");
        lines.forEach((l, i) => ctx.fillText(l, x, y + (i - (lines.length - 1) / 2) * 14));
        ctx.restore();
      }
    }]
  };
}
// 图例（数值 + 百分比）
function legendHTML(labels, values, fmt) {
  const total = values.reduce((a, b) => a + b, 0) || 1;
  return '<div class="legend-list">' + labels.map((l, i) =>
    '<div class="li"><span class="dot" style="background:' + CHART_COLORS[i % CHART_COLORS.length] + '"></span>' +
    '<span style="flex:1">' + esc(l) + '</span><b>' + (fmt ? fmt(values[i]) : values[i]) + '</b>' +
    '<span class="muted" style="width:46px;text-align:right">' + (values[i] / total * 100).toFixed(1) + "%</span></div>").join("") + "</div>";
}
// 横条图（类别对比，统一数值标签）
function hBar(canvasId, labels, values, color, fmtVal) {
  drawChart(canvasId, {
    type: "bar",
    data: { labels, datasets: [{ data: values, backgroundColor: color || CHART_COLORS[0], borderRadius: 6, barThickness: 16 }] },
    options: {
      indexAxis: "y", responsive: true,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => " " + (fmtVal ? fmtVal(ctx.parsed.x) : ctx.parsed.x) } }
      },
      scales: { x: { grid: { color: "#eef2f0" }, ticks: { callback: v => fmtVal ? fmtVal(v) : v } }, y: { grid: { display: false } } }
    }
  });
}

/* ---------- 导航 ---------- */
const PAGE_TITLES = { overview: "小鸡农场", todo: "待办任务", finance: "财务记录", health: "健康管理", habit: "习惯打卡" };
let curPage = "overview";
const renderers = {};
function showPage(name) {
  curPage = name;
  document.querySelectorAll("nav.bottom button").forEach(b => b.classList.toggle("on", b.dataset.page === name));
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  $("page-" + name).classList.add("active");
  $("topTitle").textContent = PAGE_TITLES[name];
  window.scrollTo(0, 0);
  if (renderers[name]) renderers[name]();
}
document.querySelectorAll("nav.bottom button").forEach(b => b.addEventListener("click", () => showPage(b.dataset.page)));

migrateCore();
$("topDate").textContent = new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
