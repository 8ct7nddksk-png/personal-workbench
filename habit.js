/* ============ 模块四：个人习惯打卡 ============ */
"use strict";

let habitSeg = "week";
let habitDate = null; // 自选打卡日期（默认今天），支持任意日期补打/查看
function habitCurDate() { return habitDate || todayStr(); }
function setHabitDate(v) { habitDate = v || todayStr(); renderHabit(); }

function habitStreak(h) {
  let n = 0, d = todayStr();
  if (!h.checks[d]) d = todayStr(-1); // 今天还没打卡则从昨天起算
  while (h.checks[d]) { n++; d = addDays(d, -1); }
  return n;
}
function habitCheckedInRange(h, keys) {
  return keys.filter(k => h.checks[k]).length;
}

function renderHabit() {
  const page = $("page-habit");
  const t = todayStr();
  const d = habitCurDate();
  const backfill = d !== t;
  page.innerHTML =
    '<button class="btn solid block" style="margin:2px 0 13px" onclick="editHabit()">＋ 添加习惯</button>' +
    '<div class="card"><h3>打卡日期' + (backfill ? '<span class="more">补录模式</span>' : '<span class="more">今天</span>') + "</h3>" +
      '<input type="date" value="' + d + '" onchange="setHabitDate(this.value)">' +
      '<div class="muted small" style="margin-top:8px;line-height:1.6">选择任意日期后，点击下方习惯的 ✓ 即打卡到所选日期；点击各习惯卡片里「近 14 天」的圆点，可快速切换到该日期查看或补打。</div></div>' +
    (DB.habits.length ? DB.habits.map(h => {
      const checked = !!h.checks[d];
      const streak = habitStreak(h);
      const month = t.slice(0, 7);
      const monthCount = Object.keys(h.checks).filter(x => x.slice(0, 7) === month).length;
      return '<div class="card"><div class="habit-row">' +
        '<span style="font-size:1.3rem">' + esc(h.icon || "✦") + "</span>" +
        '<div style="flex:1"><div style="font-weight:600">' + esc(h.name) + (backfill ? ' <span class="chip a">补录 ' + d + "</span>" : "") + "</div>" +
        '<div class="muted small">本月已打卡 ' + monthCount + " 次</div></div>" +
        '<span class="streak">连续 ' + streak + " 天</span>" +
        '<button class="check ' + (checked ? "on" : "") + '" style="width:28px;height:28px;font-size:.9rem" onclick="toggleHabit(\'' + h.id + '\')">' + (checked ? "✓" : "") + "</button>" +
      "</div>" +
      '<div class="row" style="margin-top:10px;gap:6px">' +
        '<button class="btn sm ghost" onclick="editHabit(\'' + h.id + '\')">编辑</button>' +
        '<button class="btn sm warn" onclick="deleteHabit(\'' + h.id + '\')">删除</button>' +
      "</div>" +
      '<div style="margin-top:12px"><div class="muted small" style="margin-bottom:6px">近 14 天（点圆点切换日期）</div>' +
        '<div class="dot-grid">' + Array.from({ length: 14 }, (_, i) => {
          const x = todayStr(-(13 - i));
          return '<i class="' + (h.checks[x] ? "on" : "") + (x === d ? " cur" : "") + '" title="' + x + '" onclick="setHabitDate(\'' + x + '\')"></i>';
        }).join("") + "</div></div>" +
      "</div>";
    }).join("") : '<div class="card"><div class="empty-tip">还没有习惯，点击上方按钮创建第一个打卡习惯</div></div>') +
    (DB.habits.length ?
      '<div class="card"><h3>习惯汇总</h3><div class="seg" style="margin-bottom:12px">' +
        ["week", "month", "year"].map(s => '<button class="' + (habitSeg === s ? "on" : "") + '" onclick="habitSeg=\'' + s + '\';renderHabit()">' + ({ week: "周", month: "月", year: "年" })[s] + "</button>").join("") +
      "</div>" +
      '<div class="chart-wrap"><canvas id="habitChart" height="200"></canvas></div></div>' : "") +

    /* --- 个人 SOP --- */
    secCard("habit-sop", "个人 SOP", '<button class="tlink" onclick="editSop()">＋ 新建</button>',
      DB.sops.length ? DB.sops.map(s => {
        const t = todayStr();
        const doneN = (s.steps || []).filter(st => st.done && st.done[t]).length;
        const total = (s.steps || []).length;
        const pct = total ? Math.round(doneN / total * 100) : 0;
        return '<div style="padding:9px 0;border-bottom:1px solid var(--line)">' +
          '<div class="row between">' +
            '<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:.9rem">' + esc(s.name) + '</div>' +
            '<div class="muted" style="font-size:.72rem">' + total + ' 个步骤 · 今日已完成 ' + doneN + '</div></div>' +
            '<span class="row" style="gap:0;flex-shrink:0">' +
              '<button class="btn sm solid" onclick="runSop(\'' + s.id + '\')">执行</button>' +
              '<button class="icon-btn" title="编辑" onclick="editSop(\'' + s.id + '\')">✎</button>' +
              '<button class="icon-btn" title="删除" onclick="deleteSop(\'' + s.id + '\')">✕</button>' +
            "</span>" +
          "</div>" +
          '<div class="bar ' + (pct >= 100 ? "" : "blue") + '"><i style="width:' + pct + '%"></i></div>' +
        "</div>";
      }).join("") : '<div class="empty-tip">把重复性流程固化成 SOP，每天一键执行勾选</div>');

  if (DB.habits.length && $("habitChart")) {
    const r = segRange(habitSeg);
    const colors = ["#7fb69e", "#a9c4e8", "#e8c58f", "#e3a7a0", "#b9a8dd", "#8fd0c7", "#f0b8c9"];
    /* 按打卡所选日期归类：日键直接查，月键按月统计次数 */
    const cnt = (h, k) => k.length === 7
      ? Object.keys(h.checks).filter(x => x.slice(0, 7) === k).length
      : (h.checks[k] ? 1 : 0);
    drawChart("habitChart", {
      type: "bar",
      data: {
        labels: r.labels,
        datasets: DB.habits.map((h, i) => ({
          label: h.name,
          data: r.keys.map(k => cnt(h, k)),
          backgroundColor: colors[i % colors.length],
          borderRadius: 4, barPercentage: .7, categoryPercentage: .7
        }))
      },
      options: {
        responsive: true,
        plugins: { legend: { position: "top", labels: { boxWidth: 10 } },
          tooltip: { callbacks: { label: ctx => " " + ctx.dataset.label + "：" + ctx.parsed.y + " 次" } } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { maxTicksLimit: 10, maxRotation: 0 } },
                  y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 }, grid: { color: "#eef2f0" } } }
      }
    });
  }
}

function toggleHabit(id) {
  const h = DB.habits.find(x => x.id === id); if (!h) return;
  const d = habitCurDate();
  if (h.checks[d]) delete h.checks[d]; else h.checks[d] = true;
  save(); renderHabit();
  toast(h.checks[d] ? (d === todayStr() ? "打卡成功" : "已补打卡 " + d) : "已取消 " + d + " 的打卡");
}

function editHabit(id) {
  const h = id ? DB.habits.find(x => x.id === id) : null;
  openModal(h ? "编辑习惯" : "添加习惯",
    '<label class="fld">习惯名称</label><input id="hbName" value="' + esc(h ? h.name : "") + '" placeholder="如 早起、阅读、冥想…">' +
    '<label class="fld">图标（Emoji 一个，可选）</label><input id="hbIcon" value="' + esc(h ? h.icon : "") + '" placeholder="✦">' + formActions(h ? "保存" : "创建"),
    () => bindForm(() => {
      const name = $("hbName").value.trim();
      if (!name) { toast("请填写习惯名称"); return; }
      const icon = $("hbIcon").value.trim() || "✦";
      if (h) { h.name = name; h.icon = icon; }
      else DB.habits.push({ id: uid(), name, icon, checks: {} });
      save(); closeModal(); renderHabit(); toast("已保存");
    }));
}
function deleteHabit(id) {
  openModal("删除习惯", "<p class='muted'>确定删除该习惯及其全部打卡记录？</p>" + formActions("删除"),
    () => bindForm(() => {
      DB.habits = DB.habits.filter(h => h.id !== id);
      save(); closeModal(); renderHabit(); toast("已删除");
    }));
}

/* ---------- 个人 SOP ---------- */
function editSop(id) {
  const s = id ? DB.sops.find(x => x.id === id) : null;
  openModal(s ? "编辑 SOP" : "新建 SOP",
    '<label class="fld">SOP 名称</label><input id="spName" value="' + esc(s ? s.name : "") + '" placeholder="如 晚间护肤流程、出门检查清单…">' +
    '<label class="fld">步骤（每行一个）</label><textarea id="spSteps" rows="5" placeholder="洁面\n补水\n精华\n面霜">' +
      esc(s ? (s.steps || []).map(st => st.title).join("\n") : "") + "</textarea>" + formActions(s ? "保存" : "创建"),
    () => bindForm(() => {
      const name = $("spName").value.trim();
      const titles = $("spSteps").value.split("\n").map(x => x.trim()).filter(Boolean);
      if (!name || !titles.length) { toast("请填写名称和至少一个步骤"); return; }
      if (s) {
        // 保留已完成记录：按标题对齐，新步骤新建 done 对象
        const old = {};
        (s.steps || []).forEach(st => { old[st.title] = st.done || {}; });
        s.name = name;
        s.steps = titles.map(tl => ({ id: (old[tl] && Object.keys(old).length && (s.steps.find(x => x.title === tl) || {}).id) || uid(), title: tl, done: old[tl] || {} }));
      } else {
        DB.sops.push({ id: uid(), name, steps: titles.map(tl => ({ id: uid(), title: tl, done: {} })) });
      }
      save(); closeModal(); renderHabit(); toast("已保存");
    }));
}
function deleteSop(id) {
  openModal("删除 SOP", "<p class='muted'>确定删除该 SOP 及其执行记录？</p>" + formActions("删除"),
    () => bindForm(() => {
      DB.sops = DB.sops.filter(s => s.id !== id);
      save(); closeModal(); renderHabit(); toast("已删除");
    }));
}
function runSop(id) {
  const s = DB.sops.find(x => x.id === id); if (!s) return;
  const d = todayStr();
  const doneN = s.steps.filter(st => st.done[d]).length;
  openModal("执行 · " + s.name,
    (s.steps.length ? s.steps.map(st =>
      '<div class="sop-step ' + (st.done[d] ? "done" : "") + '">' +
        '<span class="check ' + (st.done[d] ? "on" : "") + '" style="width:20px;height:20px" onclick="toggleSopStep(\'' + s.id + '\',\'' + st.id + '\')">' + (st.done[d] ? "✓" : "") + "</span>" +
        '<span class="sop-t">' + esc(st.title) + "</span>" +
      "</div>").join("") : '<div class="empty-tip">该 SOP 还没有步骤</div>') +
    '<div class="kv" style="margin-top:8px"><span>今日进度</span><b>' + doneN + " / " + s.steps.length + "</b></div>" +
    '<div class="bar"><i style="width:' + (s.steps.length ? doneN / s.steps.length * 100 : 0) + '%"></i></div>',
    null);
}
function toggleSopStep(sopId, stepId) {
  const s = DB.sops.find(x => x.id === sopId); if (!s) return;
  const st = s.steps.find(x => x.id === stepId); if (!st) return;
  const d = todayStr();
  if (st.done[d]) delete st.done[d]; else st.done[d] = true;
  save(); runSop(sopId); renderHabit();
}

renderers.habit = renderHabit;
