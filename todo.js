/* ============ 模块一：待办任务清单 ============
 * 结构：时间轴（多选日期） → 主任务与子任务 → 未来倒计时 → 奖励清单 → 专注统计(当日) → 年度清单(可折叠)
 */
"use strict";

let TIMER = null; // {id, startTs}
let timerTick = null;
let tlDate = null;      // 时间轴当前查看的日期（null = 今天）
let fCalCursor = null;  // 弹窗多选日期月历游标 YYYY-MM
let fSelDates = [];     // 弹窗多选日期集合

/* ---------- 数据迁移与查找 ---------- */
function migrateTodo() {
  DB.mtasks = DB.mtasks || [];
  DB.countdowns = DB.countdowns || [];
  DB.rewards = DB.rewards || [];
  DB.ylist = DB.ylist || { read: [], wish: [] };
  DB.ylist.read = DB.ylist.read || [];
  DB.ylist.wish = DB.ylist.wish || [];
  const moved = DB.tasks.filter(t => (t.sub || []).length > 0);
  if (moved.length) {
    moved.forEach(t => {
      t.sub.forEach(s => { s.need = s.need || 1; s.cnt = s.done ? s.need : (s.progress ? Math.round(s.progress / 100 * (s.need || 1)) : 0); });
      DB.mtasks.push(t);
    });
    DB.tasks = DB.tasks.filter(t => !(t.sub || []).length);
    save();
  }
}

function findTask(id) {
  for (const t of DB.tasks) if (t.id === id) return t;
  for (const m of DB.mtasks) {
    if (m.id === id) return m;
    const s = (m.sub || []).find(x => x.id === id);
    if (s) return s;
  }
  const mem = (DB.memory || []).find(x => x.id === id);
  if (mem) return mem;
  return null;
}
function parentOf(id) { return DB.mtasks.find(m => (m.sub || []).some(s => s.id === id)) || null; }

/* ---------- 任务排期：自选多日期 或 起始日+预计天数 ---------- */
function scheduleIncludes(t, d) {
  if (t.dates && t.dates.length) return t.dates.indexOf(d) >= 0;
  return d >= t.date && d <= rangeEnd(t);
}
function scheduleDays(t) {
  if (t.dates && t.dates.length) return t.dates.slice().sort();
  const arr = [];
  for (let i = 0; i < (t.estDays || 1); i++) arr.push(addDays(t.date, i));
  return arr;
}
function rangeEnd(t) { return addDays(t.date, (t.estDays || 1) - 1); }
function visibleOn(t, d) { return scheduleIncludes(t, d) && !t.archived; }

function rolloverTasks() {
  const today = todayStr();
  let changed = false;
  DB.tasks.forEach(t => {
    if (t.dates && t.dates.length) {
      const future = t.dates.filter(x => x >= today);
      if (!future.length && !allDaysDone(t)) {
        delete t.dates; t.date = today; t.done = false; t.progress = 0;
        delete t.days; changed = true;
      } else if (future.length !== t.dates.length && !allDaysDone(t)) { t.dates = future; changed = true; }
      // 已全部完成的任务：保留全部原定日期，条目留在对应历史时间轴上不消失
    } else if (rangeEnd(t) < today && !t.finished && !allDaysDone(t)) {
      // 范围已全部过去且未完成 → 顺延到今天重新开始
      t.date = today; t.done = false; t.progress = 0;
      delete t.days; changed = true;
    }
  });
  if (changed) save();
}

/* ---------- 按天状态 ---------- */
function dayDone(t, d) { return d === t.date ? !!t.done : !!(t.days && t.days[d] && t.days[d].done); }
function dayProgress(t, d) {
  if (d === t.date) return t.done ? 100 : (t.progress || 0);
  const inst = t.days && t.days[d];
  if (inst) return inst.done ? 100 : (inst.progress || 0);
  return t.done ? 100 : (t.progress || 0); // 新的一天延续之前的进度
}
function allDaysDone(t) { return scheduleDays(t).every(d => dayDone(t, d)); }

/* ---------- 预计完成天数：剩余天数 ---------- */
function remainDays(startDate, estDays) {
  if (!estDays || !startDate) return null;
  return daysBetween(addDays(startDate, estDays - 1), todayStr());
}
function remainChip(startDate, estDays) {
  const r = remainDays(startDate, estDays);
  if (r === null) return "";
  return r >= 0 ? '<span class="chip b">剩 ' + r + ' 天</span>' : '<span class="chip r">逾期 ' + (-r) + ' 天</span>';
}

/* ---------- 进度计算 ---------- */
function subProgress(s) {
  const need = s.need || 1;
  return Math.min(100, Math.round((s.cnt || 0) / need * 100));
}
function mainProgress(m) {
  if (m.sub && m.sub.length) {
    return Math.round(m.sub.reduce((a, s) => a + subProgress(s), 0) / m.sub.length);
  }
  return m.done ? 100 : (m.progress || 0);
}

/* ---------- 渲染 ---------- */
function renderTodo() {
  migrateTodo();
  rolloverTasks();
  const page = $("page-todo");

  /* --- 时间轴 --- */
  const today = todayStr();
  const cur = tlDate || today;
  const isToday = cur === today;
  const todays = DB.tasks.filter(t => visibleOn(t, cur)).sort((a, b) => a.time.localeCompare(b.time));
  const doneCount = todays.filter(t => t.finished || dayDone(t, cur)).length;
  const byHour = {};
  todays.forEach(t => { const h = parseInt(t.time.slice(0, 2), 10); (byHour[h] = byHour[h] || []).push(t); });
  /* --- 艾宾浩斯复习任务汇入时间轴 --- */
  const memInsts = (typeof memInstancesFor === "function") ? memInstancesFor(cur, isToday) : [];
  memInsts.forEach(inst => { const h = parseInt((inst.m.time || "20:00").slice(0, 2), 10); (byHour[h] = byHour[h] || []).push({ __mem: inst }); });
  let tl = "";
  for (let h = 0; h < 24; h++) {
    const list = byHour[h] || [];
    tl += '<div class="tl-item ' + (list.length ? "has-task" : "") + '">' +
      '<div class="tl-time">' + pad(h) + ':00</div><div class="tl-dot"></div>';
    list.forEach(item => { tl += item.__mem ? memTimelineHTML(item.__mem, cur) : timelineTaskHTML(item, cur); });
    tl += '<button class="tlink" style="font-size:.72rem;padding:2px 0 6px 2px" onclick="editTask(null,' + h + ')">＋ 新增</button>';
    tl += "</div>";
  }
  const dateNav = '<span class="row" style="gap:0">' +
    '<button class="icon-btn" style="font-size:1.1rem" onclick="tlShift(-1)">‹</button>' +
    '<b style="font-weight:600;color:var(--ink);font-size:.82rem;min-width:76px;text-align:center">' + cur + "</b>" +
    '<button class="icon-btn" style="font-size:1.1rem" onclick="tlShift(1)">›</button>' +
    (isToday ? "" : '<button class="tlink" style="margin-left:4px" onclick="tlGoToday()">回今天</button>') + "</span>";

  /* --- 主任务与子任务 --- */
  const mtHTML = DB.mtasks.length
    ? DB.mtasks.map(mainTaskHTML).join("")
    : '<div class="empty-tip">还没有主任务</div>';

  /* --- 未来倒计时 --- */
  const cdHTML = DB.countdowns.length
    ? DB.countdowns.map(c => {
        const d = daysBetween(c.target, today);
        const y = c.target.slice(0, 4), mo = +c.target.slice(5, 7), dd = +c.target.slice(8, 10);
        return '<div class="cd-row">' +
          '<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:.95rem">' + esc(c.title) + "</div>" +
          '<div class="muted" style="font-size:.78rem">' + y + "年" + mo + "月" + dd + "日</div></div>" +
          '<div class="cd-days">' + (d >= 0 ? d : 0) + '<span style="font-size:.72rem;font-weight:600;color:var(--ink-2)"> 天</span></div>' +
          '<button class="icon-btn" style="font-size:.78rem" onclick="editCountdown(\'' + c.id + '\')">编辑</button>' +
          '<button class="icon-btn" onclick="deleteCountdown(\'' + c.id + '\')">✕</button>' +
        "</div>";
      }).join("")
    : '<div class="empty-tip">添加重要日子，倒数每一天</div>';

  /* --- 奖励清单 --- */
  const rwHTML = DB.rewards.length
    ? DB.rewards.map(r => {
        const pct = r.target > 0 ? Math.min(100, Math.round(r.count / r.target * 100)) : 0;
        const full = r.count >= r.target;
        return '<div class="reward-row ' + (r.redeemed ? "redeemed" : "") + '">' +
          '<div class="row between">' +
            '<div style="flex:1;min-width:0"><div class="t-title" style="font-size:.9rem">' + esc(r.title) + "</div>" +
            '<div class="muted" style="font-size:.72rem">' + (r.auto === "task" ? "每完成一项任务自动计数" : "手动累计") + "</div></div>" +
            '<span class="row" style="gap:0;flex-shrink:0">' +
              (r.auto === "task" ? "" : '<button class="icon-btn" title="计一次" onclick="rewardInc(\'' + r.id + '\',1)">＋</button>') +
              '<button class="icon-btn" title="编辑" onclick="editReward(\'' + r.id + '\')">✎</button>' +
              '<button class="icon-btn" title="删除" onclick="deleteReward(\'' + r.id + '\')">✕</button>' +
            "</span>" +
          "</div>" +
          '<div class="row between" style="margin-top:6px">' +
            '<div class="bar ' + (full ? "" : "amber") + '" style="flex:1;margin-top:0"><i style="width:' + pct + '%"></i></div>' +
            '<b style="font-size:.78rem;white-space:nowrap">' + r.count + "/" + r.target + "</b>" +
            (full && !r.redeemed ? '<button class="btn sm solid" onclick="rewardRedeem(\'' + r.id + '\')">兑换</button>' : "") +
            (r.redeemed ? '<span class="chip p">已兑换 ✓</span>' : "") +
          "</div>" +
        "</div>";
      }).join("")
    : '<div class="empty-tip">设置一个心愿奖励，攒够次数就兑换</div>';

  /* --- 专注时长统计（跟随时间轴当前查看日期 cur） --- */
  const dayOf = x => ((x.focusLog || {})[cur]) || 0;
  const focusEntries = [];
  DB.tasks.forEach(t => { const v = dayOf(t); if (v > 0) focusEntries.push({ label: t.title, v }); });
  DB.mtasks.forEach(m => {
    const v = dayOf(m) + (m.sub || []).reduce((a, s) => a + dayOf(s), 0);
    if (v > 0) focusEntries.push({ label: m.title, v });
  });
  /* 复习表专注：整张表共用一个总专注，按所选日期计入 */
  if (typeof memFocusState === "function") memFocusState(); // 首次渲染前先完成迁移
  const memV = ((DB.memFocus || {}).log || {})[cur] || 0;
  if (memV > 0) focusEntries.push({ label: "艾宾浩斯复习", v: memV });
  const focusTotal = focusEntries.reduce((a, e) => a + e.v, 0);
  const statsHTML = focusTotal > 0
    ? '<div class="chart-wrap"><canvas id="todoPie" height="200"></canvas></div>' +
      legendHTML(focusEntries.map(e => e.label), focusEntries.map(e => e.v), fmtHM)
    : '<div class="empty-tip">' + (isToday ? "今天" : cur) + ' 还没有专注记录，点任务上的 ▶ 开始计时</div>';

  /* --- 年度清单（读书 / 愿望，可折叠） --- */
  const ylBlock = (kind, name) => {
    const list = DB.ylist[kind];
    return '<div class="yl-block"><div class="row between"><b style="font-size:.88rem">' + name + '</b>' +
      '<button class="tlink" style="font-size:.74rem" onclick="ylAdd(\'' + kind + '\')">＋ 添加</button></div>' +
      (list.length ? list.map(it =>
        '<div class="yl-item ' + (it.done ? "done" : "") + '">' +
          '<span class="check ' + (it.done ? "on" : "") + '" style="width:19px;height:19px" onclick="ylToggle(\'' + kind + '\',\'' + it.id + '\')">' + (it.done ? "✓" : "") + "</span>" +
          '<span class="yl-t">' + esc(it.title) + "</span>" +
          '<button class="icon-btn" style="font-size:.82rem" onclick="ylDel(\'' + kind + '\',\'' + it.id + '\')">✕</button>' +
        "</div>").join("") : '<div class="muted small" style="padding:6px 0">还没有条目</div>') + "</div>";
  };
  const ylHTML = ylBlock("read", "📖 读书清单") + ylBlock("wish", "🌟 愿望清单");

  page.innerHTML =
    secCard("todo-tl", (isToday ? "今日时间轴" : "时间轴"), dateNav,
      '<div class="muted small" style="margin:-4px 0 8px">' + doneCount + " 项已完成 · " + todays.length + " 项进行中" + (memInsts.length ? " · " + memInsts.length + " 条待复习" : "") + (isToday ? "" : " · 查看历史日期，新增任务将记入当天") + "</div>" +
      '<div class="timeline">' + tl + "</div>") +
    secCard("todo-mem", "艾宾浩斯复习表", '<button class="tlink" onclick="memSettings()">间隔设置</button><button class="tlink" onclick="editMemory()" style="margin-left:8px">＋ 记忆任务</button>', '<div id="memList"></div>') +
    secCard("todo-mt", "主任务与子任务", '<button class="tlink" onclick="editMainTask()">＋ 主任务</button>', mtHTML) +
    secCard("todo-cd", "未来倒计时", '<button class="tlink" onclick="editCountdown()">＋ 添加</button>', cdHTML) +
    secCard("todo-rw", "奖励清单", '<button class="tlink" onclick="editReward()">＋ 规则</button>', rwHTML) +
    secCard("todo-focus", "专注时长统计 · " + (isToday ? "当日" : cur), (focusTotal > 0 ? '<span class="more" style="margin-right:4px">' + (isToday ? "今日" : cur.slice(5)) + " " + fmtHM(focusTotal) + "</span>" : ""), statsHTML) +
    secCard("todo-yl", "年度清单", "", ylHTML);

  if (typeof renderMemoryList === "function") renderMemoryList();
  if (focusTotal > 0) {
    drawChart("todoPie", donut(fmtHM(focusTotal) + "\n" + (isToday ? "今日专注" : cur.slice(5) + " 专注"), focusEntries.map(e => e.label), focusEntries.map(e => e.v)));
  }
}

/* --- 时间轴任务卡片 --- */
function timelineTaskHTML(t, d) {
  const remain = t.mode === "down" && t.target ? daysBetween(t.target, todayStr()) : null;
  const days = scheduleDays(t);
  const est = days.length;
  const dayN = days.indexOf(d) + 1;
  const chips =
    '<span class="chip p">' + (t.mode === "down" ? "倒计时" : "正计时") + "</span>" +
    (t.dates && t.dates.length
      ? '<span class="chip a">自选 ' + est + " 天</span>" + (dayN > 0 ? '<span class="chip a">第 ' + dayN + "/" + est + " 天</span>" : "")
      : est > 1 ? '<span class="chip a">第 ' + dayN + "/" + est + " 天</span><span class=\"chip b\">至 " + days[est - 1].slice(5) + "</span>" : "") +
    (t.target ? '<span class="chip b">' + t.target + (remain !== null ? " · 剩" + remain + "天" : "") + "</span>" : "") +
    remainChip(t.date, t.estDays);
  const done = t.finished || dayDone(t, d);
  const icons = timerIcons(t.id) +
    '<button class="icon-btn" title="专注统计" onclick="taskStats(\'' + t.id + '\')">◔</button>' +
    '<button class="icon-btn" title="编辑" onclick="editTask(\'' + t.id + '\')">✎</button>' +
    '<button class="icon-btn" title="删除" onclick="deleteTask(\'' + t.id + '\')">✕</button>';
  const dayFocus = (t.focusLog && t.focusLog[d]) || 0;
  return '<div class="task-card ' + (done ? "done" : "") + '" id="tc-' + t.id + '">' +
    '<div class="row between">' +
      '<div class="row" style="flex:1;min-width:0">' +
        '<span class="check ' + (done ? "on" : "") + '" onclick="toggleTask(\'' + t.id + '\',\'' + d + '\')">' + (done ? "✓" : "") + "</span>" +
        '<div style="flex:1;min-width:0"><div class="t-title">' + esc(t.title) + "</div></div>" +
      "</div>" +
      '<span class="row" style="gap:0;flex-shrink:0">' + icons + "</span>" +
    "</div>" +
    '<div class="t-meta">' + chips + "</div>" +
    '<div class="row between" style="margin-top:5px">' +
      '<span class="muted" style="font-size:.72rem">' + esc(t.time || "") + "</span>" +
      '<span class="timer-face" style="font-size:.8rem" id="tf-' + t.id + '">' + timerFace(t) + "</span>" +
    "</div>" +
    '<div class="muted" style="font-size:.72rem;margin-top:4px">' + (d === todayStr() ? "今日专注 " : d.slice(5) + " 专注 ") + fmtHM(dayFocus) + " · 累计 " + fmtHM(t.focusSec || 0) + "</div>" +
  "</div>";
}

/* --- 主任务卡片 --- */
function mainTaskHTML(m) {
  const prog = mainProgress(m);
  return '<div class="task-card" style="margin-bottom:10px" id="tc-' + m.id + '">' +
    '<div class="row between">' +
      '<div class="row" style="flex:1;min-width:0">' +
        '<span class="check ' + (prog >= 100 ? "on" : "") + '">' + (prog >= 100 ? "✓" : "") + "</span>" +
        '<div style="flex:1;min-width:0"><div class="t-title">' + esc(m.title) + "</div></div>" +
      "</div>" +
      '<span class="row" style="gap:0;flex-shrink:0">' + timerIcons(m.id) +
        '<button class="icon-btn" title="统计" onclick="taskStats(\'' + m.id + '\')">◔</button>' +
        '<button class="icon-btn" title="编辑" onclick="editMainTask(\'' + m.id + '\')">✎</button>' +
        '<button class="icon-btn" title="删除" onclick="deleteMainTask(\'' + m.id + '\')">✕</button>' +
      "</span>" +
    "</div>" +
    '<div class="t-meta">' + remainChip(m.startDate || todayStr(), m.estDays) + "</div>" +
    '<div class="row between" style="margin-top:5px">' +
      '<span class="muted" style="font-size:.72rem">' + (m.sub || []).length + " 个子任务</span>" +
      '<span class="row" style="gap:10px"><span class="timer-face" style="font-size:.8rem" id="tf-' + m.id + '">' + timerFace(m) + "</span><b style='font-size:.8rem'>" + prog + "%</b></span>" +
    "</div>" +
    '<div class="bar"><i style="width:' + Math.min(100, prog) + '%"></i></div>' +
    (m.sub || []).map(subTaskHTML).join("") +
    '<button class="tlink" style="font-size:.74rem;margin-top:8px" onclick="editSubTask(null,\'' + m.id + '\')">＋ 添加子任务</button>' +
  "</div>";
}

/* --- 子任务：进度 = 完成次数 / 目标次数 --- */
function subTaskHTML(s) {
  const p = subProgress(s);
  const done = p >= 100;
  return '<div class="subtask ' + (done ? "done" : "") + '" id="tc-' + s.id + '">' +
    '<div style="flex:1;min-width:0">' +
      '<div class="row between">' +
        '<span class="t-title" style="flex:1">' + (done ? '<span class="check on" style="width:18px;height:18px;font-size:.65rem;margin-right:5px">✓</span>' : "") + esc(s.title) + "</span>" +
        '<span class="row" style="gap:0;flex-shrink:0">' + timerIcons(s.id) +
          '<button class="icon-btn" title="专注统计" onclick="taskStats(\'' + s.id + '\')">◔</button>' +
          '<button class="icon-btn" title="编辑" onclick="editSubTask(\'' + s.id + '\')">✎</button>' +
          '<button class="icon-btn" title="删除" onclick="deleteSubTask(\'' + s.id + '\')">✕</button>' +
        "</span>" +
      "</div>" +
      '<div class="t-meta">' + remainChip(s.startDate || todayStr(), s.estDays) + "</div>" +
      '<div class="row between" style="margin-top:5px;flex-wrap:wrap;gap:6px">' +
        '<span class="stepper"><button onclick="subStep(\'' + s.id + '\',-1)">−</button><b>' + (s.cnt || 0) + "/" + (s.need || 1) + ' 次</b><button onclick="subStep(\'' + s.id + '\',1)">＋</button></span>' +
        '<span class="row" style="gap:8px"><span class="timer-face" style="font-size:.76rem" id="tf-' + s.id + '">' + timerFace(s) + "</span><b style='font-size:.78rem'>" + p + "%</b></span>" +
      "</div>" +
      '<div class="bar" style="margin-top:6px"><i style="width:' + p + '%"></i></div>' +
    "</div>" +
  "</div>";
}

function timerIcons(id) {
  return (TIMER && TIMER.id === id
    ? '<button class="icon-btn" title="停止计时" onclick="stopTimer()">⏹</button>'
    : '<button class="icon-btn" title="专注计时" onclick="startTimer(\'' + id + '\')">▶</button>');
}

function timerFace(t) {
  if (TIMER && TIMER.id === t.id) {
    const el = Math.floor((Date.now() - TIMER.startTs) / 1000);
    return t.mode === "down" ? "-" + fmtHM(Math.max(0, (t.focusTargetSec || 0) - el)) : fmtHM((t.focusSec || 0) + el);
  }
  return t.mode === "down" ? "-" + fmtHM(t.focusTargetSec || 0) : fmtHM(t.focusSec || 0);
}

/* ---------- 计时 ---------- */
function startTimer(id) {
  stopTimer();
  const t = findTask(id); if (!t) return;
  TIMER = { id, startTs: Date.now() };
  timerTick = setInterval(() => {
    const el = $("tf-" + id); const task = findTask(id);
    if (!el || !task || !TIMER) { stopTimer(true); return; }
    el.textContent = timerFace(task);
  }, 1000);
  renderTodo();
}
function stopTimer(silent) {
  if (TIMER) {
    const t = findTask(TIMER.id);
    if (t) {
      const sec = Math.floor((Date.now() - TIMER.startTs) / 1000);
      if ((DB.memory || []).indexOf(t) >= 0) {
        memAddFocus(sec, todayStr()); // 复习计时统一汇总到复习表总专注
      } else {
        t.focusSec = (t.focusSec || 0) + sec; // 累计专注
        const d = todayStr();
        t.focusLog = t.focusLog || {};
        t.focusLog[d] = (t.focusLog[d] || 0) + sec; // 当日专注
      }
      save();
    }
  }
  TIMER = null;
  clearInterval(timerTick);
  if (!silent) renderTodo();
}

/* ---------- 时间轴日期切换 ---------- */
function tlShift(n) {
  tlDate = addDays(tlDate || todayStr(), n);
  renderTodo();
}
function tlGoToday() {
  tlDate = null;
  renderTodo();
}

/* ---------- 时间轴任务 增删改查 ---------- */
function toggleTask(id, d) {
  const t = findTask(id); if (!t || parentOf(id)) return;
  d = d || t.date;
  let justDone = false;
  if (d === t.date) {
    justDone = !t.done;
    t.done = !t.done;
    t.progress = t.done ? 100 : Math.min(t.progress || 0, 99);
  } else {
    t.days = t.days || {};
    const inst = t.days[d] = t.days[d] || { done: false, progress: t.progress || 0 };
    justDone = !inst.done;
    inst.done = !inst.done;
    inst.progress = inst.done ? 100 : Math.min(inst.progress || 0, 99);
  }
  if (!t.finished && allDaysDone(t)) {
    t.finished = true; t.progress = 100;
    toast("任务已全部完成 🎉");
  } else if (t.finished && !allDaysDone(t)) {
    t.finished = false; // 取消某天完成 → 任务重新激活
  }
  if (justDone) {
    DB.rewards.forEach(r => { if (r.auto === "task" && !r.redeemed && r.count < r.target) r.count++; });
  }
  save(); renderTodo();
}

function deleteTask(id) {
  openModal("删除任务", "<p class='muted'>确定删除该任务？专注记录将一并删除。</p>" + formActions("删除"),
    () => bindForm(() => {
      DB.tasks = DB.tasks.filter(t => t.id !== id);
      if (TIMER && TIMER.id === id) stopTimer(true);
      save(); closeModal(); renderTodo(); toast("已删除");
    }));
}

/* 弹窗内多选日期月历 */
function renderFCal() {
  const wrap = $("fCal"); if (!wrap) return;
  const [y, m] = fCalCursor.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const startDow = (first.getDay() + 6) % 7;
  const dim = new Date(y, m, 0).getDate();
  const today = todayStr();
  let cells = ["一", "二", "三", "四", "五", "六", "日"].map(d => '<div class="fdow">' + d + "</div>").join("");
  for (let i = 0; i < startDow; i++) cells += "<div></div>";
  for (let d = 1; d <= dim; d++) {
    const ds = fCalCursor + "-" + pad(d);
    const on = fSelDates.indexOf(ds) >= 0 ? " on" : "";
    const past = ds < today ? " past" : "";
    cells += '<button class="fday' + on + past + '" onclick="toggleSelDate(\'' + ds + '\')">' + d + "</button>";
  }
  wrap.innerHTML = '<div class="fcal-head"><button class="icon-btn" onclick="fCalNav(-1)">‹</button><span>' + y + " 年 " + m + ' 月</span><button class="icon-btn" onclick="fCalNav(1)">›</button></div><div class="fcal">' + cells + "</div>" +
    '<div class="date-chips">' + (fSelDates.length
      ? fSelDates.slice().sort().map(ds => '<span class="chip p" onclick="toggleSelDate(\'' + ds + '\')">' + ds.slice(5) + " ✕</span>").join("")
      : '<span class="muted small">点选日期可跳选、多选安排任务</span>') + "</div>";
}
function fCalNav(n) {
  let [y, m] = fCalCursor.split("-").map(Number);
  m += n; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
  fCalCursor = y + "-" + pad(m);
  renderFCal();
}
function toggleSelDate(ds) {
  const i = fSelDates.indexOf(ds);
  if (i >= 0) fSelDates.splice(i, 1); else fSelDates.push(ds);
  renderFCal();
}

function editTask(id, hour) {
  const t = id ? findTask(id) : null;
  const vd = tlDate || todayStr();
  fSelDates = t && t.dates ? t.dates.slice() : [];
  fCalCursor = (t ? t.date : (tlDate || todayStr())).slice(0, 7);
  openModal(t ? "编辑任务" : "新增任务",
    '<label class="fld">任务名称</label><input id="fTitle" placeholder="要做的事…" value="' + esc(t ? t.title : "") + '">' +
    '<div class="grid2">' +
      '<div><label class="fld">开始日期</label><input id="fDate" type="date" value="' + esc(t ? t.date : (tlDate || todayStr())) + '"></div>' +
      '<div><label class="fld">时间轴位置（24小时制）</label><input id="fTime" type="time" value="' + esc(t ? t.time : pad(hour == null ? new Date().getHours() : hour) + ":00") + '"></div>' +
    "</div>" +
    '<div class="grid2">' +
      '<div><label class="fld">计时模式</label><select id="fMode">' +
        '<option value="up"' + (t && t.mode === "down" ? "" : " selected") + ">正计时</option>" +
        '<option value="down"' + (t && t.mode === "down" ? " selected" : "") + ">倒计时</option></select></div>" +
      '<div><label class="fld">任务目标日（可选）</label><input id="fTarget" type="date" value="' + esc(t && t.target ? t.target : "") + '"></div>' +
    "</div>" +
    '<div class="grid2">' +
      '<div><label class="fld">预计完成天数（连续）</label><input id="fEst" type="number" min="0" step="1" value="' + (t && t.estDays ? t.estDays : "") + '" placeholder="如 3"></div>' +
      '<div><label class="fld">倒计时时长（分钟）</label><input id="fFocusMin" type="number" min="0" value="' + (t && t.focusTargetSec ? Math.round(t.focusTargetSec / 60) : 25) + '"></div>' +
    "</div>" +
    '<label class="fld">自选执行日期（跳选 / 多选，优先于连续天数）</label><div id="fCal"></div>' +
    (t ? '<label class="fld">完成进度' + (scheduleDays(t).length > 1 ? "（" + (vd === t.date ? "首日" : vd.slice(5)) + " 当天）" : "") + '</label><input id="fProg" type="range" min="0" max="100" value="' + dayProgress(t, vd) + '">' : "") +
    formActions(t ? "保存修改" : "创建任务"),
    () => {
      renderFCal();
      bindForm(() => {
        const title = $("fTitle").value.trim();
        if (!title) { toast("请填写任务名称"); return; }
        if (t) {
          t.title = title;
          t.date = $("fDate").value || todayStr();
          t.time = $("fTime").value || "09:00";
          t.mode = $("fMode").value;
          t.target = $("fTarget").value || null;
          t.estDays = parseInt($("fEst").value, 10) || 0;
          t.focusTargetSec = (parseInt($("fFocusMin").value, 10) || 25) * 60;
          if (fSelDates.length) { t.dates = fSelDates.slice().sort(); t.date = t.dates[0]; }
          else delete t.dates;
          if ($("fProg")) {
            const p = parseInt($("fProg").value, 10);
            if (vd === t.date) t.progress = p;
            else { t.days = t.days || {}; (t.days[vd] = t.days[vd] || { done: false, progress: 0 }).progress = p; }
          }
        } else {
          const nt = { id: uid(), title, done: false, mode: $("fMode").value,
            target: $("fTarget").value || null, estDays: parseInt($("fEst").value, 10) || 0,
            progress: 0, focusSec: 0, focusTargetSec: (parseInt($("fFocusMin").value, 10) || 25) * 60,
            sub: [], date: $("fDate").value || todayStr(), time: $("fTime").value || "09:00" };
          if (fSelDates.length) { nt.dates = fSelDates.slice().sort(); nt.date = nt.dates[0]; }
          DB.tasks.push(nt);
        }
        save(); closeModal(); renderTodo(); toast("已保存");
      });
    });
}

/* ---------- 主任务 增删改查 ---------- */
function editMainTask(id) {
  const m = id ? DB.mtasks.find(x => x.id === id) : null;
  openModal(m ? "编辑主任务" : "新增主任务",
    '<label class="fld">主任务名称</label><input id="mTitle" value="' + esc(m ? m.title : "") + '" placeholder="如 毕业论文、考研复习…">' +
    '<div class="grid2">' +
      '<div><label class="fld">计时模式</label><select id="mMode">' +
        '<option value="up"' + (m && m.mode === "down" ? "" : " selected") + ">正计时</option>" +
        '<option value="down"' + (m && m.mode === "down" ? " selected" : "") + ">倒计时</option></select></div>" +
      '<div><label class="fld">倒计时时长（分钟）</label><input id="mFocusMin" type="number" min="0" value="' + (m && m.focusTargetSec ? Math.round(m.focusTargetSec / 60) : 25) + '"></div>' +
    "</div>" +
    '<div class="grid2">' +
      '<div><label class="fld">开始日期</label><input id="mStart" type="date" value="' + esc(m && m.startDate ? m.startDate : todayStr()) + '"></div>' +
      '<div><label class="fld">预计完成天数</label><input id="mEst" type="number" min="1" value="' + (m && m.estDays ? m.estDays : "") + '" placeholder="如 30"></div>' +
    "</div>" +
    '<div class="muted small">主任务完成进度 = 所有子任务进度的平均值；子任务进度 = 完成次数 ÷ 目标次数。</div>' +
    formActions(m ? "保存修改" : "创建"),
    () => bindForm(() => {
      const title = $("mTitle").value.trim();
      if (!title) { toast("请填写主任务名称"); return; }
      const est = parseInt($("mEst").value, 10) || 0;
      if (m) {
        m.title = title; m.mode = $("mMode").value;
        m.focusTargetSec = (parseInt($("mFocusMin").value, 10) || 25) * 60;
        m.startDate = $("mStart").value || todayStr();
        m.estDays = est;
      } else {
        DB.mtasks.push({ id: uid(), title, mode: $("mMode").value, startDate: $("mStart").value || todayStr(), estDays: est,
          focusSec: 0, focusTargetSec: (parseInt($("mFocusMin").value, 10) || 25) * 60, sub: [] });
      }
      save(); closeModal(); renderTodo(); toast("已保存");
    }));
}
function deleteMainTask(id) {
  openModal("删除主任务", "<p class='muted'>确定删除该主任务及其全部子任务？专注记录将一并删除。</p>" + formActions("删除"),
    () => bindForm(() => {
      DB.mtasks = DB.mtasks.filter(m => m.id !== id);
      if (TIMER && TIMER.id === id) stopTimer(true);
      save(); closeModal(); renderTodo(); toast("已删除");
    }));
}

/* ---------- 子任务：按完成次数结算 ---------- */
function editSubTask(id, parentId) {
  const m = parentId ? DB.mtasks.find(x => x.id === parentId) : parentOf(id);
  const s = id ? m.sub.find(x => x.id === id) : null;
  openModal(s ? "编辑子任务" : "新增子任务 · " + m.title,
    '<label class="fld">子任务名称</label><input id="sTitle" value="' + esc(s ? s.title : "") + '" placeholder="如 背 100 个单词">' +
    '<div class="grid2">' +
      '<div><label class="fld">目标完成次数</label><input id="sNeed" type="number" min="1" value="' + (s ? (s.need || 1) : 10) + '"></div>' +
      '<div><label class="fld">已完成次数</label><input id="sCnt" type="number" min="0" value="' + (s ? (s.cnt || 0) : 0) + '"></div>' +
    "</div>" +
    '<div class="grid2">' +
      '<div><label class="fld">计时模式</label><select id="sMode">' +
        '<option value="up"' + (s && s.mode === "down" ? "" : " selected") + ">正计时</option>" +
        '<option value="down"' + (s && s.mode === "down" ? " selected" : "") + ">倒计时</option></select></div>" +
      '<div><label class="fld">倒计时时长（分钟）</label><input id="sFocusMin" type="number" min="0" value="' + (s && s.focusTargetSec ? Math.round(s.focusTargetSec / 60) : 25) + '"></div>' +
    "</div>" +
    '<div class="grid2">' +
      '<div><label class="fld">开始日期</label><input id="sStart" type="date" value="' + esc(s && s.startDate ? s.startDate : todayStr()) + '"></div>' +
      '<div><label class="fld">预计完成天数</label><input id="sEst" type="number" min="1" value="' + (s && s.estDays ? s.estDays : "") + '" placeholder="如 14"></div>' +
    "</div>" +
    '<div class="muted small">每完成一次点「＋」，进度 = 完成次数 ÷ 目标次数。</div>' +
    formActions(s ? "保存修改" : "创建"),
    () => bindForm(() => {
      const title = $("sTitle").value.trim();
      if (!title) { toast("请填写子任务名称"); return; }
      const need = Math.max(1, parseInt($("sNeed").value, 10) || 1);
      const cnt = Math.max(0, parseInt($("sCnt").value, 10) || 0);
      if (s) {
        s.title = title; s.need = need; s.cnt = cnt; s.mode = $("sMode").value;
        s.focusTargetSec = (parseInt($("sFocusMin").value, 10) || 25) * 60;
        s.startDate = $("sStart").value || todayStr();
        s.estDays = parseInt($("sEst").value, 10) || 0;
        s.done = subProgress(s) >= 100;
      } else {
        const ns = { id: uid(), title, need, cnt, mode: $("sMode").value, focusSec: 0,
          startDate: $("sStart").value || todayStr(), estDays: parseInt($("sEst").value, 10) || 0,
          focusTargetSec: (parseInt($("sFocusMin").value, 10) || 25) * 60, done: false };
        ns.done = subProgress(ns) >= 100;
        m.sub.push(ns);
      }
      save(); closeModal(); renderTodo(); toast("已保存");
    }));
}
function subStep(id, delta) {
  const m = parentOf(id); if (!m) return;
  const s = m.sub.find(x => x.id === id); if (!s) return;
  s.cnt = Math.max(0, Math.min(s.need || 1, (s.cnt || 0) + delta));
  s.done = subProgress(s) >= 100;
  save(); renderTodo();
}
function deleteSubTask(id) {
  const m = parentOf(id); if (!m) return;
  m.sub = m.sub.filter(s => s.id !== id);
  if (TIMER && TIMER.id === id) stopTimer(true);
  save(); renderTodo(); toast("已删除");
}

/* ---------- 未来倒计时 ---------- */
function editCountdown(id) {
  const c = id ? DB.countdowns.find(x => x.id === id) : null;
  openModal(c ? "编辑倒计时" : "添加倒计时",
    '<label class="fld">名称</label><input id="cTitle" value="' + esc(c ? c.title : "") + '" placeholder="如 考研、生日、旅行…">' +
    '<label class="fld">目标日期</label><input id="cTarget" type="date" value="' + esc(c ? c.target : "") + '">' + formActions(c ? "保存" : "添加"),
    () => bindForm(() => {
      const title = $("cTitle").value.trim(), target = $("cTarget").value;
      if (!title || !target) { toast("请填写名称和目标日期"); return; }
      if (c) { c.title = title; c.target = target; }
      else DB.countdowns.push({ id: uid(), title, target });
      save(); closeModal(); renderTodo(); toast("已保存");
    }));
}
function deleteCountdown(id) {
  DB.countdowns = DB.countdowns.filter(c => c.id !== id);
  save(); renderTodo(); toast("已删除");
}

/* ---------- 奖励清单 ---------- */
function editReward(id) {
  const r = id ? DB.rewards.find(x => x.id === id) : null;
  openModal(r ? "编辑奖励规则" : "新增奖励规则",
    '<label class="fld">奖励名称</label><input id="rwTitle" value="' + esc(r ? r.title : "") + '" placeholder="如 兑换一袋零食、买新书…">' +
    '<div class="grid2">' +
      '<div><label class="fld">需要次数</label><input id="rwTarget" type="number" min="1" value="' + (r ? r.target : 10) + '"></div>' +
      '<div><label class="fld">已积累</label><input id="rwCount" type="number" min="0" value="' + (r ? r.count : 0) + '"></div>' +
    "</div>" +
    '<label class="row" style="margin-top:10px;font-size:.85rem;color:var(--ink-2)"><input id="rwAuto" type="checkbox" style="width:auto"' + (r && r.auto === "task" ? " checked" : "") + '> 每完成一项任务自动 +1（如「完成 10 项任务兑换零食」）</label>' +
    formActions(r ? "保存" : "创建"),
    () => bindForm(() => {
      const title = $("rwTitle").value.trim();
      const target = Math.max(1, parseInt($("rwTarget").value, 10) || 1);
      if (!title) { toast("请填写奖励名称"); return; }
      const data = { title, target, count: Math.max(0, parseInt($("rwCount").value, 10) || 0), auto: $("rwAuto").checked ? "task" : null };
      if (r) Object.assign(r, data);
      else DB.rewards.push(Object.assign({ id: uid(), redeemed: false }, data));
      save(); closeModal(); renderTodo(); toast("已保存");
    }));
}
function rewardInc(id, delta) {
  const r = DB.rewards.find(x => x.id === id); if (!r) return;
  r.count = Math.max(0, Math.min(r.target, r.count + delta));
  save(); renderTodo();
}
function rewardRedeem(id) {
  const r = DB.rewards.find(x => x.id === id); if (!r) return;
  if (r.count < r.target) { toast("还没攒够次数"); return; }
  r.redeemed = true;
  save(); renderTodo(); toast("🎉 奖励已兑换：" + r.title);
}
function deleteReward(id) {
  DB.rewards = DB.rewards.filter(r => r.id !== id);
  save(); renderTodo(); toast("已删除");
}

/* ---------- 年度清单（读书 / 愿望） ---------- */
function ylAdd(kind) {
  openModal(kind === "read" ? "添加读书清单条目" : "添加愿望清单条目",
    '<label class="fld">条目名称</label><input id="ylTitle" placeholder="如 《活着》、去冰岛看极光…">' + formActions("添加"),
    () => bindForm(() => {
      const title = $("ylTitle").value.trim();
      if (!title) { toast("请填写名称"); return; }
      DB.ylist[kind].push({ id: uid(), title, done: false });
      save(); closeModal(); renderTodo(); toast("已添加");
    }));
}
function ylToggle(kind, id) {
  const it = DB.ylist[kind].find(x => x.id === id); if (!it) return;
  it.done = !it.done;
  save(); renderTodo();
}
function ylDel(kind, id) {
  DB.ylist[kind] = DB.ylist[kind].filter(x => x.id !== id);
  save(); renderTodo(); toast("已删除");
}

/* ---------- 专注统计（◔）：累计 + 饼图 + 手动修改 ---------- */
function adjustFocus(id, sec) {
  const t = findTask(id); if (!t) return;
  if ((DB.memory || []).indexOf(t) >= 0) { memAddFocus(sec, todayStr()); save(); return; }
  t.focusSec = Math.max(0, (t.focusSec || 0) + sec);
  const d = todayStr();
  t.focusLog = t.focusLog || {};
  t.focusLog[d] = Math.max(0, (t.focusLog[d] || 0) + sec);
  save(); taskStats(id);
}
function setFocusMin(id) {
  const t = findTask(id); if (!t) return;
  const min = parseFloat($("fMin").value);
  if (isNaN(min) || min < 0) { toast("请输入有效分钟数"); return; }
  adjustFocus(id, Math.round(min * 60) - (t.focusSec || 0));
}

function taskStats(id) {
  const t = findTask(id); if (!t) return;
  const today = todayStr();
  const dayOf = x => ((x.focusLog && x.focusLog[today]) || 0);
  const units = [{ name: t.title + ((t.sub || []).length ? "（本体）" : ""), t }]
    .concat((t.sub || []).map(s => ({ name: s.title, t: s })));
  const totalAll = units.reduce((a, u) => a + (u.t.focusSec || 0), 0);
  const todayAll = units.reduce((a, u) => a + dayOf(u.t), 0);
  const row = u => '<div class="li"><span style="flex:1;min-width:0">' + esc(u.name) + "</span>" +
    '<span class="muted" style="font-size:.76rem;margin-right:10px">今日 ' + fmtHM(dayOf(u.t)) + "</span>" +
    "<b>" + fmtHM(u.t.focusSec || 0) + "</b></div>";
  // 饼图：多单位按单位分；单单位按 今日/历史 分
  let pieLabels, pieValues, pieCenter;
  if (units.length > 1) {
    pieLabels = units.map(u => u.name);
    pieValues = units.map(u => u.t.focusSec || 0);
    pieCenter = fmtHM(totalAll) + "\n累计专注";
  } else {
    pieLabels = ["今日", "历史累计"];
    pieValues = [todayAll, Math.max(0, totalAll - todayAll)];
    pieCenter = fmtHM(totalAll) + "\n累计专注";
  }
  // 近 7 日：主任务聚合子任务，其余看本体
  const agg = (t.sub || []).length
    ? d => units.reduce((a, u) => a + (((u.t.focusLog || {})[d]) || 0), 0)
    : d => ((t.focusLog || {})[d]) || 0;
  const days = [], vals = [];
  for (let i = 6; i >= 0; i--) { const d = addDays(today, -i); days.push(d.slice(5)); vals.push(agg(d)); }

  openModal("专注统计 · " + t.title,
    '<div class="legend-list" style="margin-bottom:4px">' + units.map(row).join("") + "</div>" +
    '<div class="kv"><span>合计（今日 ' + fmtHM(todayAll) + "）</span><b>" + fmtHM(totalAll) + "</b></div>" +
    '<div class="chart-wrap" style="margin-top:8px"><canvas id="statPie" height="170"></canvas></div>' +
    (pieValues.some(v => v > 0) ? legendHTML(pieLabels, pieValues, fmtHM) : "") +
    '<label class="fld" style="margin-top:12px">近 7 日专注分布</label>' +
    '<div class="chart-wrap"><canvas id="statBar" height="140"></canvas></div>' +
    '<label class="fld" style="margin-top:12px">手动调整（番茄钟 25 分钟）</label>' +
    '<div class="row" style="gap:6px;flex-wrap:wrap">' +
      '<button class="btn sm solid" onclick="adjustFocus(\'' + id + '\',1500)">＋25 分</button>' +
      '<button class="btn sm" onclick="adjustFocus(\'' + id + '\',300)">＋5 分</button>' +
      '<button class="btn sm warn" onclick="adjustFocus(\'' + id + '\',-300)">−5 分</button>' +
    "</div>" +
    '<div class="row" style="gap:6px;margin-top:8px"><input id="fMin" type="number" min="0" placeholder="直接设定累计分钟数" style="flex:1">' +
    '<button class="btn blue sm" onclick="setFocusMin(\'' + id + '\')">设定</button></div>',
    () => {
      if (pieValues.some(v => v > 0)) drawChart("statPie", donut(pieCenter, pieLabels, pieValues));
      drawChart("statBar", {
        type: "bar",
        data: { labels: days, datasets: [{ data: vals, backgroundColor: "#7fb69e", borderRadius: 4, maxBarThickness: 26 }] },
        options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => " 专注 " + fmtHM(ctx.parsed.y) } } },
          scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: "#eef2f0" }, ticks: { callback: v => fmtHM(v) } } } }
      });
    });
}

renderers.todo = renderTodo;
