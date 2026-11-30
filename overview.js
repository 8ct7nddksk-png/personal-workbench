/* ============ 总览页：小鸡农场 + 四模块速览 ============
 * 养成规则：
 *  - 完成每日任务获得玉米碴；整周（周一至周日）所有有任务的日期全部完成 → 小动物长大
 *  - 一周内有未完成任务 → 小动物死亡；补完昨天的未完成 + 今天全部任务 → 复活
 *  - 连续两周整周全完成 → 解锁盲盒，开出新的自然小动物（每周最多 1 只），成为下一周饲养对象
 *  - 解锁过的小动物永久陈列在农场
 */
"use strict";

const FARM_SPECIES = {
  chick: { name: "小鸡", emoji: "🐤", adult: "🐔" },
  duck: { name: "小鸭", emoji: "🐥", adult: "🦆" },
  rabbit: { name: "小兔", emoji: "🐰", adult: "🐇" },
  cat: { name: "小猫", emoji: "🐱", adult: "🐈" },
  dog: { name: "小狗", emoji: "🐶", adult: "🐕" },
  fox: { name: "小狐狸", emoji: "🦊", adult: "🦊" },
  owl: { name: "猫头鹰", emoji: "🐣", adult: "🦉" },
  panda: { name: "小熊猫", emoji: "🐼", adult: "🐼" },
  deer: { name: "小鹿", emoji: "🦌", adult: "🦌" },
  squirrel: { name: "小松鼠", emoji: "🐿️", adult: "🐿️" },
  frog: { name: "小青蛙", emoji: "🐸", adult: "🐸" },
  penguin: { name: "小企鹅", emoji: "🐧", adult: "🐧" }
};
const FARM_STAGE_NAMES = { 1: "破壳幼崽", 2: "成长期", 3: "已长大" };

/* ---------- 农场数据 ---------- */
function farmInit() {
  if (!DB.farm) {
    DB.farm = { current: { sp: "chick", stage: 1 }, alive: true, collection: ["chick"], corn: 0,
      weekRes: {}, claimed: [], pendingBox: null, hatched: todayStr() };
    save();
  }
  DB.farm.weekRes = DB.farm.weekRes || {};
  DB.farm.claimed = DB.farm.claimed || [];
  return DB.farm;
}
function farmFeed() { // 完成一项任务 → 一颗玉米碴
  const F = farmInit();
  F.corn = (F.corn || 0) + 1;
  save();
}

/* 周（周一为界）工具 */
function weekKey(ds) { // 返回该周周一的日期
  const dow = (new Date(ds + "T00:00:00").getDay() + 6) % 7;
  return addDays(ds, -dow);
}
function weekDays(wk) { return Array.from({ length: 7 }, (_, i) => addDays(wk, i)); }
/* 当天是否有任务以及是否全部完成 */
function dayTaskStat(d) {
  const req = DB.tasks.filter(t => visibleOn(t, d));
  if (!req.length) return null; // 无任务的日子不计
  return req.every(t => t.finished || dayDone(t, d));
}
/* 评估一周：必须先于 rolloverTasks 调用（顺延会抹掉历史）。
   只评估「最早排期任务所在周」之后的周，避免把无任务的历史周全部标记。 */
function farmEvalWeeks() {
  const F = farmInit();
  const today = todayStr();
  let earliest = null;
  DB.tasks.forEach(t => scheduleDays(t).forEach(d => { if (!earliest || d < earliest) earliest = d; }));
  const bound = addDays(weekKey(earliest || today), -7);
  let cursor = addDays(weekKey(today), -7);
  let guard = 0;
  while (guard++ < 520 && cursor >= bound) {
    if (F.weekRes[cursor] !== undefined) { cursor = addDays(cursor, -7); continue; }
    let hasTask = false, allOk = true;
    for (const d of weekDays(cursor)) {
      if (d > today) break;
      const st = dayTaskStat(d);
      if (st === null) continue;
      hasTask = true;
      if (!st) { allOk = false; break; }
    }
    if (hasTask) {
      F.weekRes[cursor] = allOk ? "ok" : "fail";
      applyWeekResult(cursor, allOk);
    }
    // 无任务的周不持久化：之后补录任务可重新评估
    cursor = addDays(cursor, -7);
  }
  save();
}
function farmStreak() { // 截至最近一个已评估周，连续 ok 的周数
  const F = farmInit();
  let wk = weekKey(todayStr());
  let n = 0, guard = 0;
  while (guard++ < 520) {
    wk = addDays(wk, -7);
    const r = F.weekRes[wk];
    if (r === "ok") n++;
    else break;
  }
  return n;
}
function applyWeekResult(wk, ok) {
  const F = farmInit();
  if (ok) {
    if (F.alive) {
      if (F.current.stage < 3) {
        F.current.stage++;
        toast(FARM_SPECIES[F.current.sp].name + "长大了 ✨");
      }
    }
    // 盲盒：连续两周全完成，且该周未领取过
    if (farmStreak() >= 2 && F.claimed.indexOf(wk) < 0 && !F.pendingBox) {
      F.claimed.push(wk);
      const pool = Object.keys(FARM_SPECIES).filter(sp => F.collection.indexOf(sp) < 0);
      if (pool.length) {
        F.pendingBox = pool[Math.floor(Math.random() * pool.length)];
      }
    }
  } else {
    if (F.alive) {
      F.alive = false;
      toast("这一周有未完成的任务，" + FARM_SPECIES[F.current.sp].name + "离开了… 💔");
    }
  }
}
function farmTryRevive() {
  const F = farmInit();
  if (F.alive) return;
  const today = todayStr(), yd = todayStr(-1);
  const yStat = dayTaskStat(yd), tStat = dayTaskStat(today);
  const yOk = yStat === null || yStat; // 昨天无任务视为无需补
  if (yOk && tStat === true) {
    F.alive = true;
    save();
    toast(FARM_SPECIES[F.current.sp].name + "复活了！🎉 继续加油");
  }
}
function openBox() {
  const F = farmInit();
  if (!F.pendingBox) return;
  const sp = F.pendingBox;
  F.pendingBox = null;
  F.collection.push(sp);
  F.current = { sp, stage: 1 };
  F.alive = true;
  save();
  renderOverview();
  toast("🎁 开出了 " + FARM_SPECIES[sp].name + "！它将成为下一周的饲养对象");
}

/* ---------- 渲染 ---------- */
function renderOverview() {
  const page = $("page-overview");
  const t = todayStr();
  const hour = new Date().getHours();
  const greet = hour < 6 ? "夜深了" : hour < 12 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";

  /* --- 农场结算（先于任务顺延） --- */
  farmEvalWeeks();
  farmTryRevive();
  rolloverTasks();
  const F = farmInit();
  const sp = FARM_SPECIES[F.current.sp] || FARM_SPECIES.chick;
  const stageName = FARM_STAGE_NAMES[F.current.stage] || "";
  // 本周进度
  const wk = weekKey(t);
  let wHas = 0, wDone = 0;
  for (const d of weekDays(wk)) {
    if (d > t) break;
    const req = DB.tasks.filter(x => visibleOn(x, d));
    if (!req.length) continue;
    wHas++;
    if (req.every(x => x.finished || dayDone(x, d))) wDone++;
  }
  const animalEmoji = F.current.stage >= 3 ? (sp.adult || sp.emoji) : sp.emoji;

  /* --- 待办 --- */
  const todays = DB.tasks.filter(x => visibleOn(x, t));
  const doneN = todays.filter(x => x.finished || dayDone(x, t)).length;
  const focusToday = DB.tasks.reduce((a, x) => a + ((x.focusLog || {})[t] || 0), 0);

  /* --- 财务 --- */
  const m = t.slice(0, 7);
  const mRecs = DB.fin.records.filter(r => r.date.slice(0, 7) === m);
  const mIn = recSum(mRecs.filter(r => r.type === "income"));
  const mOut = recSum(mRecs.filter(r => r.type === "expense"));
  const totalSave = DB.fin.cards.reduce((a, c) => a + (c.amount || 0), 0);
  const pk0 = DB.fin.pockets[0];

  /* --- 健康 --- */
  const sl = DB.health.sleep[t];
  const water = (DB.health.water[t] || []).reduce((a, b) => a + b, 0);

  /* --- 习惯 --- */
  const habitLines = DB.habits.slice(0, 5).map(h =>
    '<li><span>' + esc(h.icon || "✦") + " " + esc(h.name) + '</span><span class="streak">连续 ' + habitStreak(h) + " 天</span></li>").join("");

  page.innerHTML =
    '<div class="ov-hello">' + greet + '，<span>今天也一切顺利</span> ✦</div>' +

    /* 农场场景 */
    '<div class="farm-scene"><span class="farm-sun">☀️</span>' +
      '<div class="farm-name">🌽 小鸡农场</div>' +
      (F.pendingBox
        ? '<div class="box-card"><div class="box-emoji">🎁</div>' +
          '<div style="font-weight:700;margin:6px 0">盲盒已解锁！</div>' +
          '<div class="muted small" style="margin-bottom:10px">连续两周全部任务完成，来看看新伙伴</div>' +
          '<button class="btn solid" onclick="openBox()">拆开盲盒</button></div>'
        : '<div class="farm-animal st' + F.current.stage + (F.alive ? "" : " dead") + '">' + animalEmoji + "</div>" +
          '<div class="farm-name">' + esc(sp.name) + (F.alive ? "" : "（离开了…）") + "</div>" +
          '<div class="farm-status">' + stageName + (F.alive ? "" : " · 补完昨天的任务 + 完成今天全部任务可复活") + "</div>") +
      '<div class="farm-meta">' +
        '<span class="fm">🌽 玉米碴 × ' + (F.corn || 0) + "</span>" +
        '<span class="fm">📅 本周任务 ' + wDone + "/" + wHas + "</span>" +
        '<span class="fm">🔥 连续整周 × ' + farmStreak() + "</span>" +
      "</div>" +
    "</div>" +

    secCard("farm-coll", "动物陈列馆 · " + F.collection.length + " 只", "",
      '<div class="farm-coll">' + F.collection.map(cid => {
        const c = FARM_SPECIES[cid];
        const isCur = F.current.sp === cid;
        return '<div class="fc' + (isCur ? (F.alive ? " cur" : " dead-cur") : "") + '">' + (c.adult || c.emoji) + "<span>" + esc(c.name) + (isCur ? "·饲养中" : "") + "</span></div>";
      }).join("") + "</div>" +
      '<div class="muted small" style="margin-top:8px">规则：完成每日任务得玉米碴；整周全完成动物长大；连续两周全完成解锁盲盒新动物；一周有未完成则动物死亡（可复活）。</div>') +

    '<div class="section-title">待办任务</div>' +
    secCard("ov-todo", doneN + " / " + todays.length + " 已完成 · 今日专注 " + (focusToday ? fmtHM(focusToday) : "--"),
      '<button class="tlink" onclick="showPage(\'todo\')">进入 ›</button>',
      '<div class="bar"><i style="width:' + (todays.length ? doneN / todays.length * 100 : 0) + '%"></i></div>') +

    '<div class="section-title">财务记录</div>' +
    secCard("ov-fin", "收入 " + fmtMoney(mIn) + " · 支出 " + fmtMoney(mOut),
      '<button class="tlink" onclick="showPage(\'finance\')">进入 ›</button>',
      '<div class="kv"><span>总储蓄（' + DB.fin.cards.length + ' 张卡）</span><b>' + fmtMoney(totalSave) + "</b></div>" +
      (pk0 ? '<div class="kv"><span>小荷包 · ' + esc(pk0.name) + '</span><b>' + Math.round(pk0.goal ? pk0.saved / pk0.goal * 100 : 0) + "%</b></div>" : "")) +

    '<div class="section-title">健康管理</div>' +
    secCard("ov-health", sl ? "睡眠 " + sl.dur + " 小时" : "今晚记得记录睡眠",
      '<button class="tlink" onclick="showPage(\'health\')">进入 ›</button>',
      '<div class="kv"><span>今日饮水</span><b>' + (water ? water + " ml" : "--") + "</b></div>") +

    '<div class="section-title">习惯打卡</div>' +
    secCard("ov-habit", DB.habits.length + " 个习惯进行中",
      '<button class="tlink" onclick="showPage(\'habit\')">进入 ›</button>',
      DB.habits.length ? '<ul class="list-plain">' + habitLines + "</ul>" : '<div class="empty-tip" style="padding:12px 0">还没有习惯，去创建第一个吧</div>');
}

renderers.overview = renderOverview;

/* ============ 启动 ============ */
showPage("overview");
