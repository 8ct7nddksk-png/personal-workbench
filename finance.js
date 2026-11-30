/* ============ 模块二：财务记录 ============
 * 结构：统计卡 → 记一笔 → 支出占比 → 储蓄卡 → 预算(含每日可花) → 小荷包(多目标) → 最近账目 → 周月年汇总
 */
"use strict";

const FIN_TYPES = {
  income: { label: "收入", cls: "in", color: "#7fb69e", soft: "var(--primary-soft)", cats: { "奖金": "🏅", "生活费": "🏠", "意外来钱": "🎁", "兼职": "💼", "利息": "📈" } },
  expense: { label: "支出", cls: "out", color: "#e3a7a0", soft: "var(--rose-soft)", cats: {
    "食品饮料": { icon: "🍚", subs: ["早午晚餐", "奶茶咖啡", "水果零食"] },
    "交通": { icon: "🚌", subs: ["公共交通", "打车", "租车"] },
    "生活用品": { icon: "🧻", subs: ["日常用品", "快递费", "洗衣机", "吹风机"] },
    "学习用品": { icon: "📚", subs: ["书本文具", "打印", "网课"] },
    "衣服饰品": { icon: "👔", subs: ["衣服裤子", "鞋帽包包", "化妆饰品", "护肤品"] },
    "休闲娱乐": { icon: "🎮", subs: ["旅游度假", "休闲玩乐", "运动健身"] },
    "医疗保健": { icon: "💊", subs: ["药品费", "检查费"] },
    "人情往来": { icon: "🎀", subs: ["送礼请客", "孝敬长辈", "慈善捐助"] } } },
  invest: { label: "投资", cls: "out", color: "#b9a8dd", soft: "var(--violet-soft)", cats: { "理财投资": "📊", "未来物品投资": "🛍" } },
  save: { label: "储蓄", cls: "in", color: "#a9c4e8", soft: "var(--blue-soft)", cats: { "储蓄": "🏦" } }
};

let finSeg = "week";

function recSum(list) { return list.reduce((a, r) => a + r.amount, 0); }
function monthRecs(type) {
  const m = todayStr().slice(0, 7);
  return DB.fin.records.filter(r => r.date.slice(0, 7) === m && (!type || r.type === type));
}
function budgetRemain() {
  const b = DB.fin.budget; if (!b) return null;
  const spent = recSum(DB.fin.records.filter(r => r.type === "expense" && r.date >= b.start && r.date <= b.end));
  // 每日可花：预算剩余 ÷ 剩余天数（含今天）
  const today = todayStr();
  let daily = null;
  if (today <= b.end) {
    const daysLeft = daysBetween(b.end, today) + 1;
    daily = (b.amount - spent) / daysLeft;
  }
  return { total: b.amount, used: spent, left: b.amount - spent, start: b.start, end: b.end, daily };
}

function renderFinance() {
  const page = $("page-finance");
  const mi = recSum(monthRecs("income")), mo = recSum(monthRecs("expense"));
  const bud = budgetRemain();
  const totalSave = DB.fin.cards.reduce((a, c) => a + (c.amount || 0), 0);

  // 本月支出分类饼图
  const expCats = {};
  monthRecs("expense").forEach(r => { expCats[r.cat] = (expCats[r.cat] || 0) + r.amount; });
  const eLabels = Object.keys(expCats), eValues = eLabels.map(k => expCats[k]);
  const eTotal = eValues.reduce((a, b) => a + b, 0);

  const recent = DB.fin.records.slice(-8).reverse();

  // 储蓄卡
  const cardsHTML = DB.fin.cards.length
    ? DB.fin.cards.map(c =>
        '<div class="kv" style="align-items:center"><span>💳 ' + esc(c.name) + "</span>" +
        '<span class="row" style="gap:0"><b>' + fmtMoney(c.amount) + "</b>" +
        '<button class="icon-btn" title="编辑" onclick="editCard(\'' + c.id + '\')">✎</button>' +
        '<button class="icon-btn" title="删除" onclick="deleteCard(\'' + c.id + '\')">✕</button></span></div>').join("") +
      '<div class="kv" style="border-top:1px solid var(--line);margin-top:4px;padding-top:9px"><span><b>总储蓄</b></span><b style="color:#4a6ea0;font-size:1.02rem">' + fmtMoney(totalSave) + "</b></div>"
    : '<div class="empty-tip">添加每张银行卡的储蓄金额，自动汇总总储蓄</div>';

  // 小荷包（多目标）
  const pocketsHTML = DB.fin.pockets.length
    ? DB.fin.pockets.map(p => {
        const pct = p.goal > 0 ? Math.min(100, Math.round(p.saved / p.goal * 100)) : 0;
        return '<div style="padding:8px 0;border-bottom:1px solid var(--line)">' +
          '<div class="row between">' +
            '<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:.9rem">' + esc(p.name) + '</div>' +
            '<div class="muted" style="font-size:.72rem">' + fmtMoney(p.saved) + " / " + fmtMoney(p.goal) + "</div></div>" +
            '<div style="text-align:right"><b style="font-size:1.05rem">' + pct + '%</b>' +
            '<div class="row" style="gap:0;justify-content:flex-end">' +
              '<button class="icon-btn" title="存入/取出" onclick="editPocket(\'' + p.id + '\')">✎</button>' +
              '<button class="icon-btn" title="删除" onclick="deletePocket(\'' + p.id + '\')">✕</button>' +
            "</div></div>" +
          "</div>" +
          '<div class="bar amber"><i style="width:' + pct + '%"></i></div>' +
          (p.logs && p.logs.length ? '<div class="muted" style="font-size:.7rem;margin-top:4px">最近：' + p.logs.slice(-2).reverse().map(l => esc(l.time.slice(5)) + (l.amount > 0 ? " ＋" : " −") + fmtMoney(Math.abs(l.amount))).join("，") + "</div>" : "") +
        "</div>";
      }).join("")
    : '<div class="empty-tip">为旅行、购置物品等专项目标存钱</div>';

  page.innerHTML =
    '<div class="stat-cards">' +
      '<div class="stat-card"><div class="k">本月收入</div><div class="v" style="color:#3f7a5f">' + fmtMoney(mi) + "</div></div>" +
      '<div class="stat-card"><div class="k">本月支出</div><div class="v" style="color:#b06057">' + fmtMoney(mo) + "</div></div>" +
      '<div class="stat-card"><div class="k">预算剩余</div><div class="v" style="color:' + (bud && bud.left < 0 ? "#b06057" : "#4a6ea0") + '">' + (bud ? fmtMoney(bud.left) : "未设置") + "</div></div>" +
      '<div class="stat-card"><div class="k">总储蓄</div><div class="v" style="color:#4a6ea0">' + fmtMoney(totalSave) + "</div></div>" +
    "</div>" +
    '<button class="btn solid block" style="margin-bottom:13px" onclick="editRecord()">＋ 记一笔</button>' +

    secCard("fin-pie", "支出分类占比", '<span class="more" style="margin-right:4px">本月</span>',
      eTotal > 0
        ? '<div class="chart-wrap"><canvas id="finPie" height="210"></canvas></div>' + legendHTML(eLabels, eValues, fmtMoney)
        : '<div class="empty-tip">本月暂无支出记录</div>') +

    secCard("fin-cards", "储蓄卡", '<button class="tlink" onclick="editCard()">＋ 添加</button>', cardsHTML) +

    secCard("fin-budget", "花销预算", '<button class="tlink" onclick="editBudget()">' + (bud ? "调整" : "设置预算") + "</button>",
      bud ?
        '<div class="kv"><span>' + bud.start + " ~ " + bud.end + "</span><b>" + fmtMoney(bud.used) + " / " + fmtMoney(bud.total) + "</b></div>" +
        '<div class="bar ' + (bud.left < 0 ? "rose" : "blue") + '"><i style="width:' + Math.min(100, bud.used / bud.total * 100) + '%"></i></div>' +
        '<div class="muted small" style="margin-top:6px">剩余 ' + fmtMoney(bud.left) + (bud.left < 0 ? "，已超出预算" : "") + "</div>" +
        (bud.daily !== null ?
          '<div class="row" style="margin-top:10px;background:var(--blue-soft);border-radius:12px;padding:10px 12px">' +
            '<div style="flex:1"><div class="muted" style="font-size:.72rem">每日可花费（剩余预算 ÷ 剩余天数）</div>' +
            '<b style="font-size:1.15rem;color:#4a6ea0">' + fmtMoney(bud.daily) + "</b></div>" +
            '<div style="text-align:right"><div class="muted" style="font-size:.72rem">剩余天数</div><b>' + (daysBetween(bud.end, todayStr()) + 1) + " 天</b></div>" +
          "</div>" : '<div class="muted small" style="margin-top:8px">预算周期已结束</div>') :
        '<div class="empty-tip">设置任意时间段的花销预算，支出将自动扣减，并给出每日可花金额</div>') +

    secCard("fin-pocket", "小荷包 · 定向存钱", '<button class="tlink" onclick="editPocket()">＋ 目标</button>', pocketsHTML) +

    secCard("fin-recent", "最近账目", "", recent.length ? recent.map(recRowHTML).join("") : '<div class="empty-tip">暂无账目，点击上方「记一笔」开始</div>') +

    secCard("fin-sum", "财务汇总（周 / 月 / 年）", '<span class="seg" style="width:150px">' +
      ["week", "month", "year"].map(s => '<button class="' + (finSeg === s ? "on" : "") + '" onclick="finSeg=\'' + s + '\';renderFinance()">' + ({ week: "周", month: "月", year: "年" })[s] + "</button>").join("") + "</span>",
      '<div class="muted small" id="finSumTitle"></div>' +
      '<div class="chart-wrap" style="margin-top:6px"><canvas id="finTrend" height="180"></canvas></div>' +
      '<div class="section-title" style="margin-top:14px">支出构成</div>' +
      '<div class="chart-wrap"><canvas id="finCat" height="200"></canvas></div>');

  renderFinCharts();
  if (eTotal > 0) {
    drawChart("finPie", donut(fmtMoney(eTotal) + "\n本月支出", eLabels, eValues));
  }
}

function recRowHTML(r) {
  const T = FIN_TYPES[r.type];
  const icon = r.type === "expense" ? T.cats[r.cat].icon : T.cats[r.cat];
  return '<div class="rec-row">' +
    '<div class="rec-ico" style="background:' + T.soft + '">' + icon + "</div>" +
    '<div style="flex:1;min-width:0"><div style="font-size:.88rem;font-weight:600">' + esc(r.cat) + (r.sub ? " · " + esc(r.sub) : "") + "</div>" +
    '<div class="muted" style="font-size:.72rem">' + r.date + (r.note ? " · " + esc(r.note) : "") + "</div></div>" +
    '<div style="text-align:right"><div class="amt ' + T.cls + '">' + (r.type === "expense" || r.type === "invest" ? "-" : "+") + fmtMoney(r.amount) + "</div>" +
    '<button class="icon-btn" style="font-size:.8rem" onclick="deleteRecord(\'' + r.id + '\')">✕</button></div>' +
  "</div>";
}

function renderFinCharts() {
  const today = todayStr();
  let labels = [], inc = [], exp = [], catMap = {}, title = "";
  if (finSeg === "week") {
    for (let i = 6; i >= 0; i--) {
      const d = todayStr(-i);
      labels.push(d.slice(5));
      inc.push(recSum(DB.fin.records.filter(r => r.date === d && r.type === "income")));
      exp.push(recSum(DB.fin.records.filter(r => r.date === d && r.type === "expense")));
    }
    title = "近 7 天收支（" + todayStr(-6) + " ~ " + today + "）";
    catMap = catSum(r => r.date >= todayStr(-6));
  } else if (finSeg === "month") {
    const m = today.slice(0, 7);
    const dim = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
    for (let d = 1; d <= dim; d++) {
      const ds = m + "-" + pad(d);
      labels.push(d + "日");
      inc.push(recSum(DB.fin.records.filter(r => r.date === ds && r.type === "income")));
      exp.push(recSum(DB.fin.records.filter(r => r.date === ds && r.type === "expense")));
    }
    title = "本月每日收支（" + m + "）";
    catMap = catSum(r => r.date.slice(0, 7) === m);
  } else {
    const y = today.slice(0, 4);
    for (let m = 1; m <= 12; m++) {
      const ms = y + "-" + pad(m);
      labels.push(m + "月");
      inc.push(recSum(DB.fin.records.filter(r => r.date.slice(0, 7) === ms && r.type === "income")));
      exp.push(recSum(DB.fin.records.filter(r => r.date.slice(0, 7) === ms && r.type === "expense")));
    }
    title = "年度月度收支（" + y + "）";
    catMap = catSum(r => r.date.slice(0, 4) === y);
  }
  $("finSumTitle").textContent = title;
  drawChart("finTrend", {
    type: "bar",
    data: { labels, datasets: [
      { label: "收入", data: inc, backgroundColor: "#7fb69e", borderRadius: 4, barPercentage: .7, categoryPercentage: .6 },
      { label: "支出", data: exp, backgroundColor: "#e3a7a0", borderRadius: 4, barPercentage: .7, categoryPercentage: .6 }] },
    options: { responsive: true, plugins: { legend: { position: "top", labels: { boxWidth: 10 } },
      tooltip: { callbacks: { label: ctx => " " + ctx.dataset.label + "：" + fmtMoney(ctx.parsed.y) } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } }, y: { grid: { color: "#eef2f0" }, ticks: { callback: v => "¥" + v } } } },
    plugins: [{
      id: "barValues",
      afterDatasetsDraw(chart) {
        const { ctx } = chart;
        chart.data.datasets.forEach((ds, di) => {
          const meta = chart.getDatasetMeta(di);
          meta.data.forEach((bar, i) => {
            const v = ds.data[i];
            if (!v || v <= 0) return;
            ctx.save();
            ctx.fillStyle = di === 0 ? "#3f7a5f" : "#b06057";
            ctx.font = "9px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(v >= 100 ? "¥" + Math.round(v) : v.toFixed(2) + "", bar.x, bar.y - 3);
            ctx.restore();
          });
        });
      }
    }]
  });
  const cats = Object.keys(catMap).filter(k => catMap[k] > 0);
  if (cats.length) hBar("finCat", cats, cats.map(c => catMap[c]), "#e3a7a0", fmtMoney);
  else { const c = $("finCat"); if (c) { const ctx = c.getContext("2d"); ctx.clearRect(0, 0, c.width, c.height); } }
}
function catSum(filterFn) {
  const m = {};
  DB.fin.records.filter(r => r.type === "expense" && filterFn(r)).forEach(r => { m[r.cat] = (m[r.cat] || 0) + r.amount; });
  return m;
}

/* ---------- 记账 ---------- */
function editRecord() {
  const typeOpts = Object.keys(FIN_TYPES).map(k => '<option value="' + k + '">' + FIN_TYPES[k].label + "</option>").join("");
  openModal("记一笔",
    '<div class="grid2">' +
      '<div><label class="fld">日期</label><input id="rDate" type="date" value="' + todayStr() + '"></div>' +
      '<div><label class="fld">大类</label><select id="rType">' + typeOpts + "</select></div>" +
    "</div>" +
    '<label class="fld">分类</label><select id="rCat"></select>' +
    '<div id="rSubWrap" style="display:none"><label class="fld">二级分类</label><select id="rSub"></select></div>' +
    '<div class="grid2">' +
      '<div><label class="fld">金额（元）</label><input id="rAmt" type="number" min="0" step="0.01" placeholder="0.00"></div>' +
      '<div><label class="fld">备注（选填）</label><input id="rNote" placeholder="具体用途…"></div>' +
    "</div>" + formActions("保存"),
    () => {
      const fillCats = () => {
        const ty = FIN_TYPES[$("rType").value];
        $("rCat").innerHTML = Object.keys(ty.cats).map(c => '<option value="' + esc(c) + '">' + (ty.cats[c].icon || "") + " " + esc(c) + "</option>").join("");
        fillSubs();
      };
      const fillSubs = () => {
        const ty = FIN_TYPES[$("rType").value], cat = ty.cats[$("rCat").value];
        if (cat && cat.subs) {
          $("rSubWrap").style.display = "block";
          $("rSub").innerHTML = cat.subs.map(s => '<option value="' + esc(s) + '">' + esc(s) + "</option>").join("");
        } else $("rSubWrap").style.display = "none";
      };
      $("rType").onchange = fillCats; $("rCat").onchange = fillSubs;
      fillCats();
      bindForm(() => {
        const amount = parseFloat($("rAmt").value);
        if (!amount || amount <= 0) { toast("请输入有效金额"); return; }
        const ty = $("rType").value, cat = $("rCat").value;
        DB.fin.records.push({ id: uid(), date: $("rDate").value || todayStr(), type: ty, cat,
          sub: $("rSubWrap").style.display !== "none" ? $("rSub").value : null,
          amount: Math.round(amount * 100) / 100, note: $("rNote").value.trim() });
        save(); closeModal(); renderFinance(); toast("已记账");
      });
    });
}
function deleteRecord(id) {
  DB.fin.records = DB.fin.records.filter(r => r.id !== id);
  save(); renderFinance(); toast("已删除");
}

/* ---------- 储蓄卡 ---------- */
function editCard(id) {
  const c = id ? DB.fin.cards.find(x => x.id === id) : null;
  openModal(c ? "编辑储蓄卡" : "添加储蓄卡",
    '<label class="fld">卡片名称</label><input id="cdName" value="' + esc(c ? c.name : "") + '" placeholder="如 招商银行卡、工资卡…">' +
    '<label class="fld">储蓄金额（元）</label><input id="cdAmt" type="number" min="0" step="0.01" value="' + (c ? c.amount : "") + '" placeholder="0.00">' + formActions(c ? "保存" : "添加"),
    () => bindForm(() => {
      const name = $("cdName").value.trim();
      const amount = parseFloat($("cdAmt").value) || 0;
      if (!name) { toast("请填写卡片名称"); return; }
      if (c) { c.name = name; c.amount = amount; }
      else DB.fin.cards.push({ id: uid(), name, amount });
      save(); closeModal(); renderFinance(); toast("已保存");
    }));
}
function deleteCard(id) {
  openModal("删除储蓄卡", "<p class='muted'>确定删除该卡片记录？</p>" + formActions("删除"),
    () => bindForm(() => {
      DB.fin.cards = DB.fin.cards.filter(c => c.id !== id);
      save(); closeModal(); renderFinance(); toast("已删除");
    }));
}

/* ---------- 预算 ---------- */
function editBudget() {
  const b = DB.fin.budget || { start: todayStr().slice(0, 7) + "-01", end: todayStr(), amount: "" };
  openModal("设置花销预算",
    '<div class="grid2">' +
      '<div><label class="fld">开始日期</label><input id="bStart" type="date" value="' + b.start + '"></div>' +
      '<div><label class="fld">结束日期</label><input id="bEnd" type="date" value="' + b.end + '"></div>' +
    "</div>" +
    '<label class="fld">预算金额（元）</label><input id="bAmt" type="number" min="0" value="' + b.amount + '">' + formActions("保存"),
    () => bindForm(() => {
      const amt = parseFloat($("bAmt").value);
      if (!amt || amt <= 0) { toast("请输入有效金额"); return; }
      DB.fin.budget = { start: $("bStart").value, end: $("bEnd").value, amount: amt };
      save(); closeModal(); renderFinance(); toast("预算已设置");
    }));
}

/* ---------- 小荷包（多目标） ---------- */
function editPocket(id) {
  const p = id ? DB.fin.pockets.find(x => x.id === id) : null;
  openModal(p ? "编辑小荷包 · " + p.name : "新建存钱目标",
    '<label class="fld">目标名称</label><input id="pName" value="' + esc(p ? p.name : "") + '" placeholder="如 日本旅行、换新手机…">' +
    '<label class="fld">目标金额（元）</label><input id="pGoal" type="number" min="0" value="' + (p ? p.goal : "") + '" placeholder="如 8000">' +
    (p ? '<div class="grid2">' +
      '<div><label class="fld">存入金额（元）</label><input id="pIn" type="number" min="0" placeholder="本次存入"></div>' +
      '<div><label class="fld">取出金额（元）</label><input id="pOut" type="number" min="0" placeholder="本次取出"></div>' +
    "</div>" : "") +
    (p && p.logs && p.logs.length ? '<div class="muted small" style="margin-top:6px">已存 ' + fmtMoney(p.saved) + " · " + p.logs.length + " 笔流水</div>" : "") +
    formActions(p ? "保存" : "创建"),
    () => bindForm(() => {
      const name = $("pName").value.trim();
      const goal = parseFloat($("pGoal").value) || 0;
      if (!name || !goal) { toast("请填写目标名称和金额"); return; }
      if (p) {
        p.name = name; p.goal = goal;
        const tin = parseFloat($("pIn").value) || 0, tout = parseFloat($("pOut").value) || 0;
        if (tin > 0) { p.saved += tin; p.logs.push({ time: todayStr() + " " + nowHM(), amount: tin }); }
        if (tout > 0) { p.saved = Math.max(0, p.saved - tout); p.logs.push({ time: todayStr() + " " + nowHM(), amount: -tout }); }
      } else {
        DB.fin.pockets.push({ id: uid(), name, goal, saved: 0, logs: [] });
      }
      save(); closeModal(); renderFinance(); toast("已保存");
    }));
}
function deletePocket(id) {
  openModal("删除存钱目标", "<p class='muted'>确定删除该目标及其流水记录？</p>" + formActions("删除"),
    () => bindForm(() => {
      DB.fin.pockets = DB.fin.pockets.filter(p => p.id !== id);
      save(); closeModal(); renderFinance(); toast("已删除");
    }));
}

renderers.finance = renderFinance;
