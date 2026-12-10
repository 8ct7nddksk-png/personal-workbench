/* ============ 艾宾浩斯复习表 ============
 * 录入记忆任务（内容 + 记忆日期）→ 按遗忘曲线自动排定复习轮次
 * 复习任务自动汇入对应日期时间轴；到期未完成保留在原日期（不自动顺延）；支持手动调整
 * 专注：整张复习表共用一个总专注时长（可手动修改），计时自动汇总并按天计入当日专注统计
 */
"use strict";

/* ---------- 复习表全局专注：总时长 + 按天记录 ---------- */
function memFocusState() {
  if (!DB.memFocus) {
    // 一次性迁移：汇总旧版各记忆任务上的零散专注
    let sec = 0; const log = {};
    (DB.memory || []).forEach(m => {
      sec += m.focusSec || 0;
      Object.keys(m.focusLog || {}).forEach(d => { log[d] = (log[d] || 0) + m.focusLog[d]; });
    });
    DB.memFocus = { sec: sec, log: log };
    if (typeof save === "function") save();
  }
  return DB.memFocus;
}
/* 计时产生的专注统一汇总到这里（sec 可为正/负） */
function memAddFocus(sec, d) {
  const mf = memFocusState();
  mf.sec = Math.max(0, mf.sec + sec);
  if (d) mf.log[d] = Math.max(0, (mf.log[d] || 0) + sec);
}
function memAdjustFocus(sec) { memAddFocus(sec, todayStr()); save(); renderTodo(); }
function memSetFocus() {
  const min = parseFloat($("memSetMin").value);
  if (isNaN(min) || min < 0) { toast("请输入有效分钟数"); return; }
  memFocusState().sec = Math.round(min * 60);
  save(); renderTodo(); toast("已设定累计专注时长");
}

function memDefaultIntervals() { return [1, 2, 4, 7, 15]; }
function memCfg() {
  DB.memCfg = DB.memCfg || { intervals: memDefaultIntervals() };
  if (!Array.isArray(DB.memCfg.intervals) || !DB.memCfg.intervals.length) DB.memCfg.intervals = memDefaultIntervals();
  return DB.memCfg;
}
function memRoundsFor(dateStr, intervals) {
  return intervals.map((off, i) => ({ n: i + 1, off: off, date: addDays(dateStr, off), done: false }));
}
function findMem(id) { return (DB.memory || []).find(m => m.id === id); }

/* ---------- 时间轴实例：复习轮只出现在其计划日期（当天过期不顺延） ---------- */
function memInstancesFor(cur, isToday) {
  const out = [];
  (DB.memory || []).forEach(m => {
    if (m.finished) return;
    (m.rounds || []).forEach((r, i) => {
      if (r.done) return;
      if (r.date === cur) out.push({ m: m, r: r, i: i, overdue: false });
    });
  });
  return out.sort((a, b) => (a.m.time || "20:00").localeCompare(b.m.time || "20:00"));
}

/* ---------- 下一次复习日期（不再强制顺延到今天） ---------- */
function memNextRound(m) {
  for (const r of (m.rounds || [])) {
    if (!r.done) return r.date;
  }
  return null;
}

/* ---------- 复习表板块 ---------- */
function renderMemoryList() {
  const wrap = $("memList"); if (!wrap) return;
  const today = todayStr();
  const list = DB.memory || [];
  const mf = memFocusState();
  /* 总专注条：整张复习表共用一个累计专注，支持手动修改 */
  const focusBar =
    '<div style="background:#f7faf8;border-radius:12px;padding:9px 11px;margin-bottom:10px">' +
      '<div class="row between" style="align-items:center">' +
        '<span style="font-size:.74rem;color:var(--ink-2)">复习累计专注<br><b style="font-size:1rem;color:var(--ink)">' + fmtHM(mf.sec) + '</b></span>' +
        '<span class="row" style="gap:4px;flex-wrap:wrap;justify-content:flex-end">' +
          '<button class="btn sm" onclick="memAdjustFocus(1500)">＋25分</button>' +
          '<button class="btn sm" onclick="memAdjustFocus(300)">＋5分</button>' +
          '<button class="btn sm warn" onclick="memAdjustFocus(-300)">−5分</button>' +
          '<span class="row" style="gap:4px"><input id="memSetMin" type="number" min="0" placeholder="分钟" style="width:62px;padding:5px 8px;font-size:.78rem"><button class="btn sm blue" onclick="memSetFocus()">设定</button></span>' +
        "</span>" +
      "</div>" +
      '<div class="muted" style="font-size:.66rem;margin-top:5px">复习计时自动累计到这里，并按天计入「专注时长统计」</div>' +
    "</div>";
  if (!list.length) { wrap.innerHTML = focusBar + '<div class="empty-tip">添加需要记忆的知识点，系统按艾宾浩斯遗忘曲线自动排定复习</div>'; return; }
  wrap.innerHTML = focusBar + list.map(m => {
    const rounds = m.rounds || [];
    const total = rounds.length;
    const doneCnt = rounds.filter(r => r.done).length;
    const pct = total ? Math.round(doneCnt / total * 100) : 0;
    const next = memNextRound(m);
    const chips =
      '<span class="chip p">🧠 记忆 ' + m.date.slice(5) + "</span>" +
      '<span class="chip a">共 ' + total + " 轮</span>" +
      '<span class="chip ' + (total && doneCnt >= total ? "p" : "b") + '">已完成 ' + doneCnt + " 轮</span>" +
      (next && !m.finished ? '<span class="chip ' + (next <= today ? "r" : "b") + '">下次复习 ' + next.slice(5) + (next === today ? "（今天）" : next < today ? "（已逾期）" : "") + "</span>" : "") +
      (m.finished ? '<span class="chip p">全部完成 🎉</span>' : "");
    const dots = rounds.map((r, i) => {
      let cls = "", mark = "", click = "";
      if (r.done) { cls = "done"; mark = "<em>✓</em>"; }
      else if (r.date <= today) { cls = r.date < today ? "over" : "due"; click = ' onclick="toggleMemRound(\'' + m.id + '\',' + i + ')"'; }
      return '<span class="mem-round ' + cls + '"' + click + ' title="第 ' + r.n + ' 轮 · ' + r.date + (r.done ? " · 已复习" : cls === "due" ? " · 今天到期可点划" : cls === "over" ? " · 已逾期未完成" : " · 未到期") + '">' +
        "<b>" + r.n + "</b><i>" + r.date.slice(5) + "</i>" + mark + "</span>";
    }).join("");
    return '<div class="task-card ' + (m.finished ? "done" : "") + '" style="margin-bottom:10px">' +
      '<div class="row between">' +
        '<div class="row" style="flex:1;min-width:0">' +
          '<span class="check ' + (m.finished ? "on" : "") + '" onclick="toggleMemRound(\'' + m.id + '\',-1)">' + (m.finished ? "✓" : "") + "</span>" +
          '<div style="flex:1;min-width:0"><div class="t-title">' + esc(m.title) + "</div></div>" +
        "</div>" +
        '<span class="row" style="gap:0;flex-shrink:0">' +
          '<button class="icon-btn" title="编辑" onclick="editMemory(\'' + m.id + '\')">✎</button>' +
          '<button class="icon-btn" title="删除" onclick="deleteMemory(\'' + m.id + '\')">✕</button>' +
        "</span>" +
      "</div>" +
      '<div class="t-meta">' + chips + "</div>" +
      '<div class="row between" style="margin-top:6px">' +
        '<span class="muted" style="font-size:.72rem">间隔 ' + (rounds.map(r => r.off).join("/") || "-") + " 天</span>" +
        "<b style=\"font-size:.78rem\">" + pct + "%</b>" +
      "</div>" +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="mem-rounds">' + dots + "</div>" +
    "</div>";
  }).join("");
}

/* ---------- 时间轴上的复习卡片 ---------- */
function memTimelineHTML(inst, cur) {
  const m = inst.m, r = inst.r;
  return '<div class="task-card mem-tl">' +
    '<div class="row between">' +
      '<div class="row" style="flex:1;min-width:0">' +
        '<span class="check" onclick="toggleMemRound(\'' + m.id + '\',' + inst.i + ')"></span>' +
        '<div style="flex:1;min-width:0"><div class="t-title">复习：' + esc(m.title) + " · 第 " + r.n + " 次复习</div></div>" +
      "</div>" +
      '<span class="row" style="gap:0;flex-shrink:0">' + timerIcons(m.id) +
        '<button class="icon-btn" title="编辑记忆任务" onclick="editMemory(\'' + m.id + '\')">✎</button>' +
      "</span>" +
    "</div>" +
    '<div class="t-meta"><span class="chip p">艾宾浩斯</span>' +
      '<span class="chip b">第 ' + r.n + "/" + (m.rounds || []).length + " 轮</span>" +
      '<span class="chip a">计划 ' + r.date.slice(5) + "</span>" +
    "</div>" +
    '<div class="row between" style="margin-top:5px">' +
      '<span class="muted" style="font-size:.72rem">' + esc(m.time || "20:00") + "</span>" +
    "</div>" +
  "</div>";
}

/* ---------- 勾选 / 手动标记 ---------- */
function toggleMemRound(id, idx) {
  const m = findMem(id); if (!m) return;
  m.rounds = m.rounds || [];
  let justDone = false;
  if (idx < 0) {
    // 总开关：全部完成 / 全部恢复未完成
    const target = !m.finished;
    m.rounds.forEach(r => r.done = target);
    m.finished = target;
    justDone = target;
    toast(target ? "记忆任务全部复习完成 🎉" : "已恢复为未完成");
  } else {
    const r = m.rounds[idx]; if (!r) return;
    r.done = !r.done;
    m.finished = m.rounds.length > 0 && m.rounds.every(x => x.done);
    justDone = r.done;
    if (m.finished) toast("记忆任务全部复习完成 🎉");
  }
  if (justDone) {
    DB.rewards.forEach(rw => { if (rw.auto === "task" && !rw.redeemed && rw.count < rw.target) rw.count++; });
  }
  save(); renderTodo();
}

/* ---------- 编辑弹窗（含手动调整轮次） ---------- */
let memDraft = [];
function memRenumber() { memDraft.forEach((r, i) => r.n = i + 1); }
function memRenderRoundRows() {
  const wrap = $("memRounds"); if (!wrap) return;
  wrap.innerHTML = memDraft.length ? memDraft.map((r, i) =>
    '<div class="row" style="gap:6px;margin-bottom:6px;align-items:center">' +
      '<span class="chip p" style="flex-shrink:0">第' + r.n + "轮</span>" +
      '<span class="muted small" style="width:48px;flex-shrink:0">+' + r.off + "天</span>" +
      '<input type="date" value="' + r.date + '" onchange="memDraft[' + i + '].date=this.value" style="flex:1;min-width:0;padding:7px 8px">' +
      '<label class="row" style="gap:3px;font-size:.72rem;flex-shrink:0"><input type="checkbox" ' + (r.done ? "checked" : "") + ' onchange="memDraft[' + i + '].done=this.checked">已复习</label>' +
      '<button class="icon-btn" onclick="memDraft.splice(' + i + ',1);memRenumber();memRenderRoundRows()">✕</button>' +
    "</div>").join("")
    : '<div class="muted small" style="padding:4px 0">还没有复习轮次，点下方「＋ 添加一轮」</div>';
}
function memAddRound() {
  const off = parseInt($("memNewOff").value, 10);
  if (!off || off < 1) { toast("请输入有效的间隔天数"); return; }
  const base = $("memDate").value || todayStr();
  memDraft.push({ n: memDraft.length + 1, off: off, date: addDays(base, off), done: false });
  $("memNewOff").value = "";
  memRenderRoundRows();
}
/* 记忆日期改变 → 未完成轮次按各自间隔同步平移 */
function memReschedule(keepDone) {
  const base = $("memDate").value || todayStr();
  if (keepDone) {
    // 按全局间隔重排：未完成轮次重算日期，已完成保留
    const ints = memCfg().intervals;
    memDraft.forEach((r, i) => { if (!r.done) { r.off = ints[Math.min(i, ints.length - 1)]; r.date = addDays(base, r.off); } });
  } else {
    memDraft.forEach(r => { if (!r.done) r.date = addDays(base, r.off); });
  }
  memRenderRoundRows();
}

function editMemory(id) {
  const m = id ? findMem(id) : null;
  memDraft = m ? m.rounds.map(r => Object.assign({}, r)) : memRoundsFor(todayStr(), memCfg().intervals);
  openModal(m ? "编辑记忆任务" : "新增记忆任务",
    '<label class="fld">记忆内容 / 知识点名称</label><input id="memTitle" value="' + esc(m ? m.title : "") + '" placeholder="如 英语单词 Unit 5、生理学的钠钾泵…">' +
    '<div class="grid2">' +
      '<div><label class="fld">记忆日期</label><input id="memDate" type="date" value="' + esc(m ? m.date : todayStr()) + '" onchange="memReschedule(false)"></div>' +
      '<div><label class="fld">时间轴位置（24小时制）</label><input id="memTime" type="time" value="' + esc(m && m.time ? m.time : "20:00") + '"></div>' +
    "</div>" +
    '<div class="row between" style="align-items:center;margin-bottom:6px"><label class="fld" style="margin:0">复习轮次（日期可手动调整）</label>' +
    '<button class="tlink" type="button" style="font-size:.74rem" onclick="memReschedule(true)">按间隔重排</button></div>' +
    '<div id="memRounds"></div>' +
    '<div class="row" style="gap:6px;margin-top:2px">' +
      '<input id="memNewOff" type="number" min="1" placeholder="间隔天数" style="width:110px">' +
      '<button class="btn sm" type="button" onclick="memAddRound()">＋ 添加一轮</button>' +
    "</div>" +
    '<div class="muted small" style="margin-top:8px">默认按艾宾浩斯曲线排定 ' + memCfg().intervals.join("、") + ' 天节点，可逐轮手动改期、补加轮次或勾选已复习。</div>' +
    formActions(m ? "保存修改" : "创建记忆任务"),
    () => {
      memRenderRoundRows();
      bindForm(() => {
        const title = $("memTitle").value.trim();
        if (!title) { toast("请填写记忆内容"); return; }
        const date = $("memDate").value || todayStr();
        const time = $("memTime").value || "20:00";
        memRenumber();
        if (m) {
          m.title = title; m.date = date; m.time = time;
          m.rounds = memDraft.map(r => Object.assign({}, r));
          m.finished = m.rounds.length > 0 && m.rounds.every(r => r.done);
        } else {
          DB.memory.push({ id: uid(), title: title, date: date, time: time,
            rounds: memDraft.map(r => Object.assign({}, r)), finished: false, createdAt: Date.now() });
        }
        save(); closeModal(); renderTodo(); toast("已保存，复习计划已更新");
      });
    });
}
function deleteMemory(id) {
  const m = findMem(id); if (!m) return;
  openModal("删除记忆任务", "<p class='muted'>确定删除「" + esc(m.title) + "」？其复习计划将一并删除。</p>" + formActions("删除"),
    () => bindForm(() => {
      DB.memory = DB.memory.filter(x => x.id !== id);
      save(); closeModal(); renderTodo(); toast("已删除");
    }));
}

/* ---------- 间隔设置 ---------- */
function memSettings() {
  openModal("复习间隔设置",
    '<label class="fld">复习节点（记忆后天数，逗号分隔）</label>' +
    '<input id="memInts" value="' + memCfg().intervals.join(", ") + '" placeholder="如 1, 2, 4, 7, 15">' +
    '<div class="muted small">当前默认节点：第 ' + memCfg().intervals.join("、") + ' 天。修改后只影响之后新建的记忆任务。</div>' +
    '<label class="row" style="margin-top:10px;font-size:.85rem;color:var(--ink-2)"><input id="memReapply" type="checkbox" style="width:auto"> 同时按新间隔重排现有任务（已完成轮次保留状态）</label>' +
    formActions("保存设置"),
    () => bindForm(() => {
      const ints = $("memInts").value.split(/[,，、\s]+/).map(s => parseInt(s, 10)).filter(n => !isNaN(n) && n > 0);
      const uniq = Array.from(new Set(ints)).sort((a, b) => a - b);
      if (!uniq.length) { toast("请至少填写一个有效间隔"); return; }
      memCfg().intervals = uniq;
      if ($("memReapply").checked) {
        DB.memory.forEach(m => {
          (m.rounds || []).forEach((r, i) => {
            if (!r.done) { r.off = uniq[Math.min(i, uniq.length - 1)]; r.date = addDays(m.date, r.off); }
          });
        });
        toast("已按新间隔重排现有任务");
      }
      save(); closeModal(); renderTodo();
    }));
}
