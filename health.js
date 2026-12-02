/* ============ 模块三：健康管理 ============ */
"use strict";

let healthTab = "sleep";
let healthSeg = "week";
let calCursor = null; // 经期日历游标 YYYY-MM
let periodPick = null; // 选择状态 {start}
let hRecDate = {}; // 各录入项自选日期 {tab: YYYY-MM-DD}，默认今天，支持延后补录

function hDateOf(tab) { return hRecDate[tab] || todayStr(); }
function setHDate(tab, v) { hRecDate[tab] = v || todayStr(); renderHealth(); }
function hDateFld(tab, label) {
  return '<div><label class="fld">' + (label || "记录日期") + '</label><input type="date" value="' + hDateOf(tab) + '" onchange="setHDate(\'' + tab + '\',this.value)"></div>';
}

const H_TABS = [["sleep", "睡眠"], ["weight", "体重"], ["period", "经期"], ["poop", "排便"], ["water", "喝水"], ["sport", "运动"], ["diet", "饮食"]];

const POOP_SHAPES = ["硬球状，很难通过", "香肠状，表面有凹凸，较硬", "香肠状，表面有裂痕，柔软", "香蕉状，顺滑，柔软", "柔软块状，断边光滑", "糊状，粗边蓬松块", "水液状，无固体块"];
const POOP_COLORS = [["灰白色", "#e8e6e1"], ["金黄色", "#e6c25e"], ["土黄色", "#c9a86a"], ["褐色", "#8a5a33"], ["深褐色", "#5f3d22"], ["绿色", "#7a9a4e"], ["黑色", "#33302c"], ["红色", "#b03030"]];
const POOP_AMOUNTS = ["50g以内（非常少，约1/3根香蕉）", "100g左右（少量，约1/2根香蕉）", "200g左右（一般量，约1根香蕉）", "300g左右（很多量，约1.5根香蕉）", "350g左右（更多量，约2根香蕉）"];
const POOP_FEELS = ["舒畅", "排不干净、有残便感", "排便困难"];
const WATER_PRESETS = [100, 200, 250, 300, 500];

function hGet(tab) {
  const d = todayStr();
  return DB.health[tab][d];
}

/* 周/月/年 聚合：返回 {labels, keys, title} */
function segRange(seg) {
  const today = todayStr();
  const labels = [], keys = [];
  if (seg === "week") {
    for (let i = 6; i >= 0; i--) { const d = todayStr(-i); keys.push(d); labels.push(d.slice(5)); }
    return { labels, keys, title: "近 7 天" };
  }
  if (seg === "month") {
    const m = today.slice(0, 7);
    const dim = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
    for (let d = 1; d <= dim; d++) { const ds = m + "-" + pad(d); keys.push(ds); labels.push(d + "日"); }
    return { labels, keys, title: "本月" };
  }
  const y = today.slice(0, 4);
  for (let m = 1; m <= 12; m++) keys.push(y + "-" + pad(m));
  return { labels: keys.map(k => +k.slice(5) + "月"), keys, title: "本年" };
}
function segBar(canvasId, labels, values, opts) {
  opts = opts || {};
  drawChart(canvasId, {
    type: "bar",
    data: { labels, datasets: [{ data: values, backgroundColor: opts.color || "#7fb69e", borderRadius: 5, ...(opts.vbar ? {} : { barPercentage: .65 }) }] },
    options: {
      responsive: true,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => " " + (opts.fmt ? opts.fmt(ctx.parsed.y) : ctx.parsed.y) } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10, maxRotation: 0 } }, y: { grid: { color: "#eef2f0" }, ticks: { callback: v => opts.fmt ? opts.fmt(v) : v } } }
    }
  });
}
function segCtrl() {
  return '<div class="seg" style="margin-bottom:10px">' +
    ["week", "month", "year"].map(s => '<button class="' + (healthSeg === s ? "on" : "") + '" onclick="healthSeg=\'' + s + '\';renderHealth()">' + ({ week: "周", month: "月", year: "年" })[s] + "</button>").join("") + "</div>";
}

/* ---------- 图表/热力 视图切换 + 热力日历 ---------- */
let dietView = "chart";   // 饮食汇总：chart | heat
let sportView = "chart";  // 运动汇总：chart | heat
let sportHeat = "min";    // 运动热力指标：min | kcal
function setDietView(v) { dietView = v; renderHealth(); }
function setSportView(v) { sportView = v; renderHealth(); }
function setSportHeat(m) { sportHeat = m; renderHealth(); }
function viewTabs(cur, setFn) {
  return '<div class="seg" style="margin-bottom:10px">' + [["chart", "柱状图"], ["heat", "热力日历"]].map(v =>
    '<button class="' + (cur === v[0] ? "on" : "") + '" onclick="' + setFn + '(\'' + v[0] + '\')">' + v[1] + "</button>").join("") + "</div>";
}
/* 颜色混合：f 为基础色占比（越小越浅） */
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const m = c => Math.round(c * f + 255 * (1 - f));
  return "rgb(" + m(r) + "," + m(g) + "," + m(b) + ")";
}
const HEAT_LEVELS = [.32, .52, .72, .92];
function heatMax(dates, get) {
  const vals = dates.map(d => get(d)).filter(v => v > 0);
  return Math.max.apply(null, vals.concat([1]));
}
/* opts: {get(d)->num, base, unit, onClick, dateFmt} */
function heatCells(dates, max, opts) {
  const t = todayStr();
  return dates.map(d => {
    const v = opts.get(d);
    const lvl = v > 0 ? (v >= max * .75 ? 4 : v >= max * .5 ? 3 : v >= max * .25 ? 2 : 1) : 0;
    const bg = lvl ? ' style="background:' + shade(opts.base, HEAT_LEVELS[lvl - 1]) + ";color:" + (lvl >= 3 ? "#fff" : "") + '"' : "";
    return '<button class="hc' + (lvl ? "" : " empty") + (d > t ? " future" : "") + '"' + bg +
      ' onclick="' + opts.onClick + "('" + d + "')\"><span class=\"hv\">" + (v > 0 ? v + (opts.unit || "") : "—") +
      '</span><span class="hd">' + (opts.dateFmt ? opts.dateFmt(d) : d.slice(5)) + "</span></button>";
  }).join("");
}
function heatLegend(base) {
  return '<div class="heat-legend"><span>少</span>' +
    HEAT_LEVELS.map(f => '<i style="background:' + shade(base, f) + '"></i>').join("") + "<span>多</span></div>";
}
function monthDates(ym) {
  const dim = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
  const out = [];
  for (let d = 1; d <= dim; d++) out.push(ym + "-" + pad(d));
  return out;
}
function heatMonthBlock(ym, max, opts, showDow) {
  const m = +ym.slice(5, 7);
  const startDow = (new Date(+ym.slice(0, 4), m - 1, 1).getDay() + 6) % 7; // 周一=0
  const dow = showDow ? ["一", "二", "三", "四", "五", "六", "日"].map(d => '<div class="heat-dow">' + d + "</div>").join("") : "";
  const blanks = '<span></span>'.repeat(startDow);
  return '<div class="heat-month"><div class="hm-title">' + m + ' 月</div><div class="heat">' + dow + blanks +
    heatCells(monthDates(ym), max, opts) + "</div></div>";
}
/* 周：一排 7 格；月：当月月历；年：12 个月历块（全年统一色阶） */
function heatHTML(seg, opts) {
  if (seg === "week") {
    const dates = [];
    for (let i = 6; i >= 0; i--) dates.push(todayStr(-i));
    return '<div class="heat">' + heatCells(dates, heatMax(dates, opts.get), opts) + "</div>" + heatLegend(opts.base);
  }
  if (seg === "month") {
    const ym = todayStr().slice(0, 7);
    const dates = monthDates(ym);
    return heatMonthBlock(ym, heatMax(dates, opts.get), opts, true) + heatLegend(opts.base);
  }
  const y = todayStr().slice(0, 4);
  let all = [];
  for (let mo = 1; mo <= 12; mo++) all = all.concat(monthDates(y + "-" + pad(mo)));
  const max = heatMax(all, opts.get);
  let out = "";
  for (let mo = 1; mo <= 12; mo++) out += heatMonthBlock(y + "-" + pad(mo), max, opts, false);
  return out + heatLegend(opts.base);
}

/* ---------- 主渲染 ---------- */
function renderHealth() {
  const page = $("page-health");
  page.innerHTML =
    '<div class="h-tabs">' + H_TABS.map(t => '<button class="' + (healthTab === t[0] ? "on" : "") + '" onclick="healthTab=\'' + t[0] + '\';renderHealth()">' + t[1] + "</button>").join("") + "</div>" +
    '<div id="hBody"></div>';
  const body = $("hBody");
  if (healthTab === "sleep") renderSleep(body);
  else if (healthTab === "weight") renderWeight(body);
  else if (healthTab === "period") renderPeriod(body);
  else if (healthTab === "poop") renderPoop(body);
  else if (healthTab === "water") renderWater(body);
  else if (healthTab === "sport") renderSport(body);
  else renderDiet(body);
}

/* ===== 1. 睡眠 ===== */
function sleepDur(sleep, wake) {
  if (!sleep || !wake) return 0;
  let [sh, sm] = sleep.split(":").map(Number), [wh, wm] = wake.split(":").map(Number);
  let mins = (wh * 60 + wm) - (sh * 60 + sm);
  if (mins <= 0) mins += 1440;
  return Math.round(mins / 6) / 10; // 小时，0.1精度
}
function renderSleep(body) {
  const d = hDateOf("sleep"), cur = DB.health.sleep[d] || {};
  body.innerHTML =
    '<div class="card"><h3>睡眠录入' + (d !== todayStr() ? '<span class="more" style="margin-right:4px">补录 ' + d + "</span>" : "") + "</h3>" +
      '<div class="grid2">' + hDateFld("sleep") +
        '<div><label class="fld">入睡时间</label><input id="sSleep" type="time" value="' + (cur.sleep || "23:00") + '"></div>' +
      "</div>" +
      '<div class="grid2">' +
        '<div><label class="fld">起床时间</label><input id="sWake" type="time" value="' + (cur.wake || "07:00") + '"></div>' +
        '<div><label class="fld">&nbsp;</label><div class="kv" style="padding-top:9px"><span>睡眠时长</span><b id="sDur">' + (cur.dur ? cur.dur + " 小时" : "--") + "</b></div></div>" +
      "</div>" +
      '<button class="btn solid block" style="margin-top:10px" onclick="saveSleep()">保存</button></div>' +
    '<div class="card"><h3>睡眠汇总</h3>' + segCtrl() + '<div class="chart-wrap"><canvas id="hChart" height="190"></canvas></div></div>';
  $("sSleep").oninput = $("sWake").oninput = () => {
    const d = sleepDur($("sSleep").value, $("sWake").value);
    $("sDur").textContent = d ? d + " 小时" : "--";
  };
  const r = segRange(healthSeg);
  segBar("hChart", r.labels, r.keys.map(k => (DB.health.sleep[k] || {}).dur || 0), { color: "#a9c4e8", fmt: v => v + "h" });
}
function saveSleep() {
  const sleep = $("sSleep").value, wake = $("sWake").value, dur = sleepDur(sleep, wake);
  if (!sleep || !wake) { toast("请填写入睡与起床时间"); return; }
  DB.health.sleep[hDateOf("sleep")] = { sleep, wake, dur };
  save(); renderHealth(); toast("睡眠已记录");
}

/* ===== 2. 体重 ===== */
function renderWeight(body) {
  const d = hDateOf("weight"), cur = DB.health.weight[d];
  const history = Object.keys(DB.health.weight).sort();
  const last = history.length ? DB.health.weight[history[history.length - 1]] : null;
  body.innerHTML =
    '<div class="card"><h3>体重记录' + (d !== todayStr() ? '<span class="more" style="margin-right:4px">补录 ' + d + "</span>" : "") + "</h3>" +
      '<div class="row">' + hDateFld("weight") + "</div>" +
      '<div class="row" style="margin-top:10px"><input id="wKg" type="number" step="0.1" min="0" placeholder="kg" value="' + (cur || "") + '" style="flex:1">' +
      '<button class="btn solid" onclick="saveWeight()">保存</button></div>' +
      (last ? '<div class="muted small" style="margin-top:8px">最近记录：' + history[history.length - 1] + " · " + last + " kg</div>" : "") + "</div>" +
    '<div class="card"><h3>体重趋势</h3>' + segCtrl() + '<div class="chart-wrap"><canvas id="hChart" height="190"></canvas></div></div>';
  const r = segRange(healthSeg);
  drawChart("hChart", {
    type: "line",
    data: { labels: r.labels, datasets: [{ data: r.keys.map(k => DB.health.weight[k] || null), borderColor: "#7fb69e", backgroundColor: "rgba(127,182,158,.15)", fill: true, tension: .35, spanGaps: true, pointRadius: 2 }] },
    options: { responsive: true, plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => " " + ctx.parsed.y + " kg" } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10, maxRotation: 0 } }, y: { grid: { color: "#eef2f0" } } } }
  });
}
function saveWeight() {
  const v = parseFloat($("wKg").value);
  if (!v || v <= 0) { toast("请输入有效体重"); return; }
  DB.health.weight[hDateOf("weight")] = Math.round(v * 10) / 10;
  save(); renderHealth(); toast("体重已记录");
}

/* ===== 3. 经期 ===== */
function periodPhase(dateStr) {
  const P = DB.health.period;
  if (!P.start || !P.end) return null;
  const bleedLen = daysBetween(P.end, P.start) + 1;
  const cyc = P.cycle || 28;
  const d0 = daysBetween(dateStr, P.start);
  if (d0 >= 0) {
    const dc = d0 % cyc;
    if (dc < bleedLen) return "mens";
    const ov = cyc - 14;
    if (dc < ov - 5) return "foll";
    if (dc <= ov) return "ovu";
    return "lute";
  }
  // 预测往后的周期
  const k = Math.ceil(-d0 / cyc);
  const s2 = addDays(P.start, k * cyc);
  const dc = daysBetween(dateStr, s2);
  if (dc >= 0 && dc < bleedLen) return "mens-pre";
  const ov = cyc - 14;
  if (dc < ov - 5) return "foll";
  if (dc <= ov) return "ovu";
  return "lute";
}
function addDays(ds, n) {
  const d = new Date(ds + "T00:00:00"); d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function renderPeriod(body) {
  const P = DB.health.period;
  if (!calCursor) calCursor = todayStr().slice(0, 7);
  const [y, m] = calCursor.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const startDow = (first.getDay() + 6) % 7; // 周一=0
  const dim = new Date(y, m, 0).getDate();
  const phaseName = { mens: "月经期", "mens-pre": "预测经期", foll: "卵泡期", ovu: "排卵期", lute: "黄体期" };
  let cells = ["一", "二", "三", "四", "五", "六", "日"].map(d => '<div class="dow">' + d + "</div>").join("");
  for (let i = 0; i < startDow; i++) cells += '<div class="day other"></div>';
  for (let d = 1; d <= dim; d++) {
    const ds = calCursor + "-" + pad(d);
    const ph = periodPhase(ds);
    const sel = (P.start === ds || P.end === ds) ? " sel" : "";
    cells += '<div class="day ' + (ph || "") + sel + '" onclick="pickPeriodDay(\'' + ds + '\')">' + d + "</div>";
  }
  body.innerHTML =
    '<div class="card"><h3>经期日历<button class="tlink" onclick="periodSettings()">周期设置</button></h3>' +
      '<div class="cal-head"><button class="icon-btn" onclick="calShift(-1)">‹</button>' +
      '<b>' + y + " 年 " + m + " 月</b>" +
      '<button class="icon-btn" onclick="calShift(1)">›</button></div>' +
      '<div class="cal">' + cells + "</div>" +
      '<div class="cal-legend">' +
        '<span><i style="background:var(--rose)"></i>月经期</span>' +
        '<span><i style="background:#f3d9d5"></i>预测经期</span>' +
        '<span><i style="background:#dce8f8"></i>卵泡期</span>' +
        '<span><i style="background:#e4dcf5"></i>排卵期</span>' +
        '<span><i style="background:#f7e8cf"></i>黄体期</span>' +
      "</div>" +
      '<div class="muted small" style="margin-top:10px">' +
        (P.start ? "本期：" + P.start + " ~ " + P.end + "，周期 " + (P.cycle || 28) + " 天。点击日历先选开始日、再选结束日即可修改。" : "点击日历上的日期，先标记月经开始日，再标记结束日。") +
      "</div></div>";
}
function calShift(n) {
  let [y, m] = calCursor.split("-").map(Number);
  m += n; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
  calCursor = y + "-" + pad(m);
  renderHealth();
}
function pickPeriodDay(ds) {
  const P = DB.health.period;
  if (!periodPick || (periodPick.start && ds < periodPick.start)) {
    periodPick = { start: ds };
    DB.health.period.start = ds; DB.health.period.end = ds;
  } else {
    DB.health.period.end = ds;
    periodPick = null;
    toast("经期已更新");
  }
  save(); renderHealth();
}
function periodSettings() {
  const P = DB.health.period;
  openModal("周期设置",
    '<label class="fld">月经周期长度（天）</label><input id="pCycle" type="number" min="20" max="60" value="' + (P.cycle || 28) + '">' +
    '<label class="fld">本期开始日</label><input id="pStart" type="date" value="' + (P.start || "") + '">' +
    '<label class="fld">本期结束日</label><input id="pEnd" type="date" value="' + (P.end || "") + '">' + formActions("保存"),
    () => bindForm(() => {
      P.cycle = parseInt($("pCycle").value, 10) || 28;
      P.start = $("pStart").value || null; P.end = $("pEnd").value || P.start;
      save(); closeModal(); renderHealth(); toast("已保存");
    }));
}

/* ===== 4. 排便 ===== */
function poopScore(o) {
  const shapeS = [30, 55, 80, 100, 85, 60, 35][o.shape];
  const colorS = [30, 95, 90, 100, 85, 80, 40, 35][o.color];
  const feelS = [100, 70, 40][o.feel];
  return Math.round(shapeS * .45 + colorS * .25 + feelS * .3);
}
function renderPoop(body) {
  const d = hDateOf("poop");
  const todayList = DB.health.poop[d] || [];
  const r = segRange(healthSeg);
  body.innerHTML =
    '<div class="card"><h3>排便记录<span class="more">' + d + " · " + todayList.length + " 次</span></h3>" +
      '<div class="row">' + hDateFld("poop") + "</div>" +
      '<label class="fld">便便形态</label><div class="opt-grid" id="poShape">' +
        POOP_SHAPES.map((s, i) => '<button class="opt" data-i="' + i + '" onclick="pickOpt(this)">' + esc(s) + "</button>").join("") + "</div>" +
      '<label class="fld">便便颜色</label><div class="opt-grid" id="poColor">' +
        POOP_COLORS.map((c, i) => '<button class="opt" data-i="' + i + '" onclick="pickOpt(this)"><span class="swatch" style="background:' + c[1] + '"></span>' + esc(c[0]) + "</button>").join("") + "</div>" +
      '<label class="fld">便便的量</label><div class="opt-grid" id="poAmt">' +
        POOP_AMOUNTS.map((s, i) => '<button class="opt" data-i="' + i + '" onclick="pickOpt(this)">' + esc(s) + "</button>").join("") + "</div>" +
      '<div class="grid2">' +
        '<div><label class="fld">排便时间</label><input id="poTime" type="time" value="' + nowHM() + '"></div>' +
        '<div><label class="fld">便便时长（分钟）</label><input id="poDur" type="number" min="0" value="5"></div>' +
      "</div>" +
      '<label class="fld">过程感受</label><div class="opt-grid" id="poFeel">' +
        POOP_FEELS.map((s, i) => '<button class="opt" data-i="' + i + '" onclick="pickOpt(this)">' + esc(s) + "</button>").join("") + "</div>" +
      '<div class="kv" style="margin-top:8px"><span>本次预估评分</span><b id="poScore">--</b></div>' +
      '<button class="btn solid block" style="margin-top:8px" onclick="savePoop()">保存记录</button></div>' +
    '<div class="card"><h3>排便汇总</h3>' + segCtrl() + '<div class="chart-wrap"><canvas id="hChart" height="190"></canvas></div></div>';
  ["poShape", "poColor", "poAmt", "poFeel"].forEach(id => { $(id).addEventListener("click", updatePoopScore); });
  segBar("hChart", r.labels, r.keys.map(k => {
    const l = DB.health.poop[k] || [];
    return l.length ? Math.round(l.reduce((a, x) => a + x.score, 0) / l.length) : 0;
  }), { color: "#c9a86a" });
}
function pickOpt(btn) {
  btn.parentElement.querySelectorAll(".opt").forEach(o => o.classList.remove("on"));
  btn.classList.add("on");
}
function optVal(id) {
  const on = $(id).querySelector(".opt.on");
  return on ? parseInt(on.dataset.i, 10) : null;
}
function updatePoopScore() {
  const s = optVal("poShape"), c = optVal("poColor"), f = optVal("poFeel");
  $("poScore").textContent = (s === null || c === null || f === null) ? "--" : poopScore({ shape: s, color: c, feel: f }) + " 分";
}
function savePoop() {
  const o = { shape: optVal("poShape"), color: optVal("poColor"), amount: optVal("poAmt"), time: $("poTime").value, dur: parseInt($("poDur").value, 10) || 0, feel: optVal("poFeel") };
  if (o.shape === null || o.color === null || o.amount === null || o.feel === null) { toast("请完整选择形态、颜色、量和感受"); return; }
  o.score = poopScore(o);
  const d = hDateOf("poop");
  DB.health.poop[d] = DB.health.poop[d] || [];
  DB.health.poop[d].push(o);
  save(); renderHealth(); toast("已记录，评分 " + o.score + " 分");
}

/* ===== 5. 喝水 ===== */
function renderWater(body) {
  const d = hDateOf("water");
  const list = DB.health.water[d] || [];
  const total = list.reduce((a, b) => a + b, 0);
  const r = segRange(healthSeg);
  body.innerHTML =
    '<div class="card"><h3>喝水打卡<span class="more">' + d + " · " + total + " ml</span></h3>" +
      '<div class="row">' + hDateFld("water") + "</div>" +
      '<div class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px">' +
        WATER_PRESETS.map(v => '<button class="btn sm" onclick="addWater(' + v + ')">＋' + v + " ml</button>").join("") +
      "</div>" +
      '<div class="row" style="margin-top:10px"><input id="wCustom" type="number" min="0" placeholder="自定义 ml" style="flex:1"><button class="btn blue" onclick="addWaterCustom()">打卡</button></div>' +
      (list.length ? '<div class="muted small" style="margin-top:8px">当日记录：' + list.map(v => v + "ml").join("、") + "</div>" : "") +
    "</div>" +
    '<div class="card"><h3>饮水汇总</h3>' + segCtrl() + '<div class="chart-wrap"><canvas id="hChart" height="190"></canvas></div></div>';
  segBar("hChart", r.labels, r.keys.map(k => (DB.health.water[k] || []).reduce((a, b) => a + b, 0)), { color: "#8fd0c7", fmt: v => v + "ml" });
}
function addWater(v) {
  const d = hDateOf("water");
  DB.health.water[d] = DB.health.water[d] || [];
  DB.health.water[d].push(v);
  save(); renderHealth(); toast("＋" + v + " ml");
}
function addWaterCustom() {
  const v = parseInt($("wCustom").value, 10);
  if (!v || v <= 0) { toast("请输入有效数值"); return; }
  addWater(v);
}

/* ===== 6. 运动 ===== */
const DOW_NAMES = ["一", "二", "三", "四", "五", "六", "日"];
/* 当日运动记录列表（兼容旧版单条对象格式） */
function exList(d) {
  const v = DB.health.exercise[d];
  if (!v) return [];
  return Array.isArray(v) ? v : [v];
}
function exAgg(d) {
  const l = exList(d);
  return { min: l.reduce((a, x) => a + (x.min || 0), 0), kcal: l.reduce((a, x) => a + (x.kcal || 0), 0) };
}
/* 按日期(YYYY-MM-DD)或月份(YYYY-MM)聚合 */
function exAggRange(key) {
  let min = 0, kcal = 0;
  Object.keys(DB.health.exercise).forEach(k => {
    if (k.slice(0, key.length) === key) { const a = exAgg(k); min += a.min; kcal += a.kcal; }
  });
  return { min, kcal };
}
function exRecRow(x, d, i) {
  return '<div class="rec-row"><div class="rec-ico" style="background:var(--rose-soft)">🏃</div>' +
    '<div style="flex:1"><b style="font-size:.86rem">' + (x.moves && x.moves.length ? esc(x.moves.join("、")) : "运动") + '</b>' +
    '<div class="muted small">' + (x.time ? x.time + " · " : "") + (x.min || 0) + ' 分钟 · ' + (x.kcal || 0) + ' 千卡</div></div>' +
    '<button class="icon-btn" onclick="delExDay(\'' + d + '\',' + i + ')">✕</button></div>';
}
function renderSport(body) {
  const d = hDateOf("sport");
  const list = exList(d);
  const agg = exAgg(d);
  const r = segRange(healthSeg);
  const todayDow = (new Date().getDay() + 6) % 7;
  let plan = '<div class="week-plan">';
  for (let i = 0; i < 7; i++) {
    const mv = DB.health.movePlan[i];
    plan += '<div class="wp ' + (mv ? "set" : "") + '" onclick="editMovePlan(' + i + ')"><div class="d">' + DOW_NAMES[i] + (i === todayDow ? "·今" : "") + "</div>" +
      "<div>" + (mv ? esc(mv).replace(/,/g, "<br>") : "休") + "</div></div>";
  }
  plan += "</div>";
  body.innerHTML =
    '<div class="card"><h3>运动记录' + (d !== todayStr() ? '<span class="more" style="margin-right:4px">补录 ' + d + "</span>" : "") + "</h3>" +
      '<div class="grid2">' + hDateFld("sport") +
        '<div><label class="fld">开始时间</label><input id="exTime" type="time" value="' + nowHM() + '"></div>' +
      "</div>" +
      '<div class="grid2">' +
        '<div><label class="fld">运动时长（分钟）</label><input id="exMin" type="number" min="0" inputmode="numeric" placeholder="如 45"></div>' +
        '<div><label class="fld">消耗热量（千卡）</label><input id="exKcal" type="number" min="0" inputmode="numeric" placeholder="如 320"></div>' +
      "</div>" +
      '<label class="fld">练习动作清单（逗号分隔）</label><input id="exMoves" placeholder="如 深蹲,俯卧撑,慢跑">' +
      '<button class="btn solid block" style="margin-top:10px" onclick="saveSport()">添加记录</button>' +
      (list.length ?
        '<label class="fld">' + d + ' 已记 ' + list.length + ' 条 · 共 ' + agg.min + ' 分钟 / ' + agg.kcal + ' 千卡</label>' +
        list.map((x, i) => exRecRow(x, d, i)).join("") : "") +
    "</div>" +
    '<div class="card"><h3>本周练习计划<span class="more">点击某日设置动作</span></h3>' + plan + "</div>" +
    '<div class="card"><h3>运动汇总</h3>' + segCtrl() + viewTabs(sportView, "setSportView") + '<div id="sportSum"></div></div>';
  const sum = $("sportSum");
  if (sportView === "chart") {
    sum.innerHTML = '<div class="chart-wrap"><canvas id="hChart" height="190"></canvas></div>';
    segBar("hChart", r.labels, r.keys.map(k => exAggRange(k).min), { color: "#f0b8c9", fmt: v => v + "min" });
  } else {
    sum.innerHTML =
      '<div class="seg" style="margin-bottom:10px">' + [["min", "时长热力"], ["kcal", "热量热力"]].map(m =>
        '<button class="' + (sportHeat === m[0] ? "on" : "") + '" onclick="setSportHeat(\'' + m[0] + '\')">' + m[1] + "</button>").join("") + "</div>" +
      heatHTML(healthSeg, {
        get: k => exAggRange(k)[sportHeat],
        base: sportHeat === "min" ? "#e0709a" : "#e8974c",
        unit: sportHeat === "min" ? "分" : "卡",
        onClick: "openSportDay",
        dateFmt: healthSeg === "year" ? (d => +d.slice(8)) : undefined
      });
  }
}
function saveSport() {
  const min = parseInt($("exMin").value, 10) || 0, kcal = parseInt($("exKcal").value, 10) || 0;
  if (!min && !kcal) { toast("请填写运动时长或消耗热量"); return; }
  const d = hDateOf("sport");
  const arr = exList(d);
  arr.push({ min, kcal, moves: $("exMoves").value.split(/[,，]/).map(s => s.trim()).filter(Boolean), time: $("exTime").value });
  DB.health.exercise[d] = arr;
  save(); renderHealth(); toast("已添加运动记录");
}
function delEx(d, i) {
  const arr = exList(d);
  arr.splice(i, 1);
  if (arr.length) DB.health.exercise[d] = arr; else delete DB.health.exercise[d];
  save(); renderHealth(); toast("已删除");
}
function delExDay(d, i) { delEx(d, i); closeModal(); }
function openSportDay(d) {
  const l = exList(d), tot = exAgg(d);
  openModal(d + " 运动明细",
    l.length ?
      l.map((x, i) => exRecRow(x, d, i)).join("") +
      '<div class="kv" style="border-top:1px solid var(--line);margin-top:4px;padding-top:8px"><span>合计</span><b>' + tot.min + " 分钟 · " + tot.kcal + " 千卡</b></div>"
      : '<div class="empty-tip">当日无运动记录</div>');
}
function editMovePlan(dow) {
  openModal("周" + DOW_NAMES[dow] + " · 练习动作",
    '<label class="fld">动作清单（逗号分隔，留空为休息日）</label>' +
    '<input id="mpMoves" value="' + esc(DB.health.movePlan[dow] || "") + '" placeholder="如 卧推,哑铃飞鸟">' + formActions("保存"),
    () => bindForm(() => {
      const v = $("mpMoves").value.trim();
      if (v) DB.health.movePlan[dow] = v; else delete DB.health.movePlan[dow];
      save(); closeModal(); renderHealth(); toast("计划已更新");
    }));
}

/* ===== 7. 饮食 ===== */
const DIET_MEALS = [["breakfast", "早餐"], ["lunch", "午餐"], ["dinner", "晚餐"], ["snack", "加餐"]];
function dietDay(d) { return DB.health.diet[d] || {}; }
/* 当日总摄入热量（千卡）：breakfast_k / lunch_k / dinner_k / snack_k 之和 */
function dietTotal(d) {
  const c = dietDay(d);
  return DIET_MEALS.reduce((a, m) => a + (parseInt(c[m[0] + "_k"], 10) || 0), 0);
}
function dietMonthTotal(ym) {
  let t = 0;
  Object.keys(DB.health.diet).forEach(k => { if (k.slice(0, 7) === ym) t += dietTotal(k); });
  return t;
}
function renderDiet(body) {
  const d = hDateOf("diet"), cur = dietDay(d);
  const total = dietTotal(d);
  const r = segRange(healthSeg);
  body.innerHTML =
    '<div class="card"><h3>饮食记录' + (d !== todayStr() ? '<span class="more" style="margin-right:4px">补录 ' + d + "</span>" : "") + "</h3>" +
      '<div class="row">' + hDateFld("diet") + "</div>" +
      '<div class="grid2" style="margin-top:10px">' +
        DIET_MEALS.map(m =>
          '<div><label class="fld">' + m[1] + '</label>' +
          '<input class="diet-in" data-k="' + m[0] + '" value="' + esc(cur[m[0]] || "") + '" placeholder="吃了什么…">' +
          '<input class="diet-k" data-k="' + m[0] + '" type="number" min="0" inputmode="numeric" placeholder="热量（千卡）" style="margin-top:6px" value="' + (cur[m[0] + "_k"] || "") + '"></div>').join("") +
      "</div>" +
      '<div class="kv" style="margin-top:12px"><span>当日总摄入</span><b id="dietTotal">' + (total ? total + " 千卡" : "--") + "</b></div>" +
      '<button class="btn solid block" style="margin-top:8px" onclick="saveDiet()">保存</button></div>' +
    '<div class="card"><h3>' + d + ' 记录</h3>' +
      DIET_MEALS.map(m => {
        const k = parseInt(cur[m[0] + "_k"], 10) || 0;
        return '<div class="kv"><span>' + m[1] + '</span><b>' + (esc(cur[m[0]]) || "—") + (k ? " · " + k + " 千卡" : "") + "</b></div>";
      }).join("") +
      '<div class="kv" style="border-top:1px solid var(--line);margin-top:4px;padding-top:7px"><span>总摄入</span><b>' + (total ? total + " 千卡" : "--") + "</b></div></div>" +
    '<div class="card"><h3>热量汇总</h3>' + segCtrl() + viewTabs(dietView, "setDietView") + '<div id="dietSum"></div></div>';
  document.querySelectorAll(".diet-k").forEach(i => i.addEventListener("input", () => {
    let t = 0;
    document.querySelectorAll(".diet-k").forEach(x => { t += parseInt(x.value, 10) || 0; });
    $("dietTotal").textContent = t ? t + " 千卡" : "--";
  }));
  const sum = $("dietSum");
  if (dietView === "chart") {
    sum.innerHTML = '<div class="chart-wrap"><canvas id="hChart" height="190"></canvas></div>';
    segBar("hChart", r.labels, r.keys.map(k => healthSeg === "year" ? dietMonthTotal(k) : dietTotal(k)), { color: "#7fb69e", fmt: v => v + "kcal" });
  } else {
    sum.innerHTML = heatHTML(healthSeg, { get: dietTotal, base: "#5ea884", unit: "", onClick: "openDietDay", dateFmt: healthSeg === "year" ? (d => +d.slice(8)) : undefined });
  }
}
function saveDiet() {
  const d = hDateOf("diet");
  const day = DB.health.diet[d] = DB.health.diet[d] || {};
  document.querySelectorAll(".diet-in").forEach(i => { day[i.dataset.k] = i.value.trim(); });
  document.querySelectorAll(".diet-k").forEach(i => { day[i.dataset.k + "_k"] = parseInt(i.value, 10) || 0; });
  save(); renderHealth(); toast("饮食已记录");
}
function openDietDay(d) {
  const cur = dietDay(d), total = dietTotal(d);
  openModal(d + " 饮食明细",
    DIET_MEALS.map(m => {
      const k = parseInt(cur[m[0] + "_k"], 10) || 0;
      return '<div class="kv"><span>' + m[1] + '</span><b>' + (esc(cur[m[0]]) || "—") + (k ? " · " + k + " 千卡" : "") + "</b></div>";
    }).join("") +
    '<div class="kv" style="border-top:1px solid var(--line);margin-top:4px;padding-top:8px"><span>总摄入</span><b>' + (total ? total + " 千卡" : "--") + "</b></div>");
}

renderers.health = renderHealth;
