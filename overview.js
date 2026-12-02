/* ============ 总览页：四模块速览 ============ */
"use strict";

/* ---------- 渲染 ---------- */
function renderOverview() {
  const page = $("page-overview");
  const t = todayStr();
  const hour = new Date().getHours();
  const greet = hour < 6 ? "夜深了" : hour < 12 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";

  /* --- 任务顺延 --- */
  rolloverTasks();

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
