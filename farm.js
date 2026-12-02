/* ============ 待办页 · 小鸡农场可视化 ============
 * 规则：只统计「当天」完成任务获得的玉米碴，不累计历史，次日自动清零；
 * 小鸡只在农场区域内跑动，靠近并啄食农场内的玉米碴。
 */
"use strict";

const CORN_PER_TASK = 3; // 每完成一项任务发放的玉米碴数量

let farmTimer = null;      // 动画循环
let farmGrits = [];        // 场上玉米碴 [{id,x,y,el}]（% 坐标，跨渲染保留）
let farmPos = { x: 50, y: 68 }; // 小鸡位置（%）
let farmPecking = false;

/* ---------- 当日玉米碴数据（次日清零） ---------- */
function dayFarm() {
  DB.dayFarm = DB.dayFarm || { date: todayStr(), earned: 0 };
  if (DB.dayFarm.date !== todayStr()) {
    DB.dayFarm = { date: todayStr(), earned: 0 };
    farmGrits = []; // 跨天清空场上残留
  }
  return DB.dayFarm;
}

/* 完成任务时调用：累计今日数量 + 在农场弹出对应数量玉米碴 */
function farmEarn(n) {
  n = n || CORN_PER_TASK;
  const df = dayFarm();
  df.earned = (df.earned || 0) + n;
  for (let i = 0; i < n; i++) {
    farmGrits.push({ id: uid(), x: 8 + Math.random() * 84, y: 42 + Math.random() * 48 });
  }
}

/* 全身形象（避免只显示头部） */
const FARM_FULLBODY = { chick: "🐥", duck: "🦆", rabbit: "🐰", cat: "🐈", dog: "🐕", fox: "🦊", owl: "🦉", panda: "🐼", deer: "🦌", squirrel: "🐿️", frog: "🐸", penguin: "🐧" };
function farmFace() {
  const key = (DB.farm && DB.farm.current) ? DB.farm.current.sp : "chick";
  const sp = (typeof FARM_SPECIES !== "undefined") ? FARM_SPECIES[key] : null;
  if (!sp) return "🐥";
  return FARM_FULLBODY[key] || sp.adult || sp.emoji;
}

/* ---------- 挂载农场（每次渲染总览后调用） ---------- */
function mountFarm() {
  const area = $("farmArea");
  if (!area) return;
  const df = dayFarm();
  area.innerHTML =
    '<div class="farm-stat">🌽 今日 +' + (df.earned || 0) +
    '<span>完成一项任务 +' + CORN_PER_TASK + ' 颗 · 每日清零</span></div>' +
    '<div class="farm-ground"></div>' +
    '<div class="farm-chick' + (DB.farm && DB.farm.alive === false ? " asleep" : "") + '" id="farmChick">' + farmFace() + "</div>";
  farmGrits.forEach(g => {
    const el = document.createElement("div");
    el.className = "farm-grit";
    el.textContent = "🌽";
    el.style.left = g.x + "%";
    el.style.top = g.y + "%";
    el.onclick = () => feedGrit(g); // 点击喂食
    area.appendChild(el);
    g.el = el;
  });
  positionChick();
  startFarmLoop();
}

function positionChick() {
  const c = $("farmChick");
  if (!c) return;
  c.style.left = farmPos.x + "%";
  c.style.top = farmPos.y + "%";
}

function startFarmLoop() {
  if (farmTimer) clearInterval(farmTimer);
  farmTimer = setInterval(farmTick, 340);
}

/* ---------- 动画循环：有碴吃碴，无碴散步 ---------- */
function farmTick() {
  const chick = $("farmChick");
  if (!$("farmArea") || !chick) { clearInterval(farmTimer); farmTimer = null; return; }
  if (farmPecking) return;
  farmGrits = farmGrits.filter(g => !g.el || g.el.isConnected); // 只清理已被移除的，保留待挂载的
  if (farmGrits.length) {
    const prios = farmGrits.filter(g => g.prio); // 被点名的优先
    const pool = prios.length ? prios : farmGrits;
    let best = null, bd = 1e9;
    pool.forEach(g => {
      const d = (g.x - farmPos.x) * (g.x - farmPos.x) + (g.y - farmPos.y) * (g.y - farmPos.y);
      if (d < bd) { bd = d; best = g; }
    });
    const step = prios.length ? 8 : 5; // 点名喂食时小跑过去
    if (Math.sqrt(bd) < 6) { farmPeck(best); return; }
    moveToward(best.x, best.y, step);
    chick.classList.toggle("flip", best.x < farmPos.x - 1);
  } else if (Math.random() < 0.22) {
    moveToward(10 + Math.random() * 80, 40 + Math.random() * 46, 5);
    chick.classList.remove("flip");
  }
}

/* 点击玉米碴 → 小鸡优先跑去吃掉它 */
function feedGrit(g) {
  if (!g || (g.el && !g.el.isConnected)) return;
  g.prio = true;
  if (g.el) g.el.classList.add("picked");
}

function moveToward(x, y, step) {
  const dx = x - farmPos.x, dy = y - farmPos.y;
  const d = Math.hypot(dx, dy) || 1;
  const s = Math.min(step, d);
  farmPos.x += dx / d * s;
  farmPos.y += dy / d * s;
  positionChick();
}

/* 啄食：点头动画 → 玉米碴消失 */
function farmPeck(g) {
  farmPecking = true;
  const chick = $("farmChick");
  if (chick) chick.classList.add("pecking");
  setTimeout(() => {
    if (g.el && g.el.isConnected) {
      g.el.classList.add("eaten");
      setTimeout(() => g.el.remove(), 360);
    }
    farmGrits = farmGrits.filter(x => x !== g);
    if (chick) chick.classList.remove("pecking");
    farmPecking = false;
  }, 520);
}
