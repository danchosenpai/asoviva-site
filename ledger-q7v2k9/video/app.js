/* =========================================================
   ASOVIVA Group. 映像部門 収支表（Discord「ASOVIVA - 経理」の各費用・精算のサイト版）
   収益の月（例：10月の収益）→ 翌月分の支払い（【11月】、11月末振込）として、担当者ごとの明細を出す
   保存場所：Supabase（キー asv_video）
   ========================================================= */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, yen = A.yen, num = A.num, sum = A.sum, pad = A.pad;
  var KEY = "asv_video", app = document.getElementById("app");

  var SEED = {
    v: 1,
    channels: [
      { id: "mikuroom", name: "MIKUROOM", label: "みく", payee: "むぅあ", rates: [{ from: "2000-01", rate: 0.5 }], fixed: 0, carry: false },
      { id: "muahch", name: "MuahCH", label: "むあ", payee: "むぅあ", rates: [{ from: "2000-01", rate: 0.7 }], fixed: 0, carry: true },
      { id: "aze", name: "アゼモルフォーゼ", label: "あぜ", payee: "大河原", rates: [{ from: "2000-01", rate: 0.49 }, { from: "2026-10", rate: 0.6 }], fixed: 0, carry: false },
      { id: "kosharu", name: "voice軍団（こしゃる担当分）", label: "こしゃる", payee: "こしゃる", rates: [{ from: "2000-01", rate: 0.5 }], fixed: 10000, carry: false }
    ],
    months: {
      "2026-09": { rev: { mikuroom: 40172, muahch: 3606, aze: 24679, kosharu: 1620 }, exp: {}, override: { muahch: 0 },
        adj: [{ id: "a1", payee: "むぅあ", label: "返金（5/20 イラスト依頼 ¥26,075・5/30 追加費用 ¥3,165）", amount: 29240 }], income: [] },
      "2026-10": { rev: { mikuroom: 31471, muahch: 2805, aze: 25420, kosharu: 7008 }, exp: {}, override: { muahch: 0 },
        adj: [{ id: "a2", payee: "むぅあ", label: "案件費：たくぱんデザイン費用", amount: 15000 }], income: [] },
      "2026-11": { rev: { mikuroom: 31064, muahch: 1805, aze: 28007 }, exp: {}, override: {}, adj: [], income: [] }
    },
    paid: { "2026-10": { "むぅあ": { at: "11/30" }, "大河原": { at: "11/30" }, "こしゃる": { at: "11/30" } } }
  };
  function init(v) {
    v = v && typeof v === "object" ? v : JSON.parse(JSON.stringify(SEED));
    v.channels = v.channels || []; v.months = v.months || {}; v.paid = v.paid || {};
    return v;
  }
  var D = null, S = { m: null, year: new Date().getFullYear() };

  /* ---------- 計算（calc.js：総合ページと共通） ---------- */
  var V; function mo(m) { return V.mo(m); } function calc(m) { return V.calc(m); } function payees() { return V.payees(); } function statement(m, w) { return V.statement(m, w); } function monthSummary(m) { return V.monthSummary(m); } function rateAt(c, m) { return V.rateAt(c, m); }
  // 収益の月 m → 【m+1月】分として、m+2月の末日に振込（例：9月の収益 → 【10月】→ 11/30）
  function payLabel(m) { var n = A.shiftYm(m, 1), d = A.shiftYm(m, 2); return { key: n, month: +n.slice(5), due: (+d.slice(5)) + "/" + new Date(+d.slice(0, 4), +d.slice(5), 0).getDate() }; }

  /* ---------- 画面 ---------- */
  function tabs(sub) {
    var t = [["month", "#/", "月ごとの精算"], ["year", "#/year", "年間集計"], ["settings", "#/settings", "設定"]];
    return A.bar("video", "映像部門 収支表") + "<nav class='tabs'>" + t.map(function (x) { return "<a href='" + x[1] + "'" + (x[0] === sub ? " class='on'" : "") + ">" + x[2] + "</a>"; }).join("") + "</nav>" +
      (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "");
  }
  function viewMonth() {
    var m = S.m, c = calc(m), x = mo(m), pl = payLabel(m), sm = monthSummary(m);
    var html = tabs("month") + "<section class='wrap'>" +
      "<div class='ybar'><button type='button' data-a='m' data-d='-1' aria-label='前の月'>‹</button><b>" + A.ymLabel(m) + "の収益</b><button type='button' data-a='m' data-d='1' aria-label='次の月'>›</button><span class='muted'>→ 【" + pl.month + "月】分として " + pl.due + " 振込</span></div>" +
      "<div class='kpi k4'><div><p>売上</p><b>" + yen(sm.rev) + "</b></div><div><p>経費</p><b>" + yen(sm.exp) + "</b></div><div><p>支払い（外注）</p><b>" + yen(sm.pay) + "</b></div><div class='hl'><p>ASOVIVA Group.の残り</p><b class='" + (sm.profit < 0 ? "neg" : "") + "'>" + yen(sm.profit) + "</b></div></div>" +
      // 各費用の入力
      "<div class='half'><div class='hh'><h2>各費用（" + A.ymLabel(m) + "の収益）</h2><span class='muted'>YouTube Studioの推定収益（その月）をそのまま入れる。手数料がある月は自動で引きます</span></div>" +
      "<form data-f='rev' class='card'><div class='tbl flat'><table class='inp'><tr><th>チャンネル</th><th>収益</th><th>経費</th><th>分配</th><th>担当者へ</th></tr>" +
      D.channels.map(function (ch) {
        var r = c[ch.id], ov = x.override[ch.id];
        return "<tr><th>" + esc(ch.name) + "<small>" + esc(ch.payee) + "・" + Math.round(r.rate * 100) + "%" + (ch.fixed ? "＋固定" + yen(ch.fixed) : "") + (ch.carry ? "・繰越あり" : "") + "</small></th>" +
          "<td><input name='rev_" + ch.id + "' inputmode='numeric' value='" + (x.rev[ch.id] != null ? x.rev[ch.id] : "") + "' placeholder='—'></td>" +
          "<td><input name='exp_" + ch.id + "' inputmode='numeric' value='" + (x.exp[ch.id] || "") + "' placeholder='0'></td>" +
          "<td>" + (r.fee ? "<small>手数料" + Math.round(r.feeRate * 100) + "% −" + yen(r.fee) + " → " + yen(r.rev) + "</small>" : "") + (r.base < 0 ? "<span class='neg'>" + yen(r.base) + "（次月へ繰越）</span>" : num(r.base) + " × " + Math.round(r.rate * 100) + "%") + "</td>" +
          "<td><b>" + yen(r.share) + "</b>" + (ov != null && ov !== "" ? "<small>手入力</small>" : "") + "</td></tr>";
      }).join("") + "</table></div>" +
      "<details class='ov'><summary>分配額を手入力で直す（精算どおりにしたいとき）</summary>" + D.channels.map(function (ch) { return "<label>" + esc(ch.name) + "<input name='ov_" + ch.id + "' inputmode='numeric' value='" + (x.override[ch.id] != null ? x.override[ch.id] : "") + "' placeholder='自動'></label>"; }).join("") + "</details>" +
      "<div class='mfoot'><button type='submit' class='btn'>保存</button></div></form></div>" +
      // 支払い明細
      "<div class='half'><div class='hh'><h2>【" + pl.month + "月】支払い明細</h2><span class='muted'>振込予定日 " + pl.due + "</span></div><div class='stmts'>" +
      payees().map(function (p) {
        var st = statement(m, p), paid = (D.paid[pl.key] || {})[p];
        return "<div class='card stmt" + (paid ? " done" : "") + "'><div class='sh'><h3>" + esc(p) + "</h3><b>" + yen(st.total) + "</b></div><ul>" +
          st.lines.map(function (l) { return "<li><span>" + esc(l.label) + "</span><span>" + yen(l.amount) + (l.adj ? " <button type='button' class='x' data-a='deladj' data-id='" + l.adj + "' aria-label='削除'>×</button>" : "") + "</span></li>"; }).join("") + "</ul>" +
          "<div class='sf'>" + (paid ? "<span class='paid'>支払い済み " + esc(paid.at) + "</span><button type='button' class='ghost sm' data-a='unpay' data-p='" + esc(p) + "'>取り消す</button>" : "<button type='button' class='btn sm' data-a='pay' data-p='" + esc(p) + "'>支払い済みにする</button>") +
          "<button type='button' class='ghost sm' data-a='copy' data-p='" + esc(p) + "'>明細をコピー</button></div></div>";
      }).join("") + "</div>" +
      "<form data-f='adj' class='card addrow'><b>案件費・返金などを追加</b><select name='payee'>" + payees().map(function (p) { return "<option>" + esc(p) + "</option>"; }).join("") + "</select>" +
      "<input name='label' placeholder='例：案件費：たくぱんデザイン費用' required><input name='amount' inputmode='numeric' placeholder='金額' required><button type='submit' class='btn sm'>追加</button></form></div>" +
      // その他の売上
      "<div class='half'><div class='hh'><h2>その他の売上（請求など）</h2></div><div class='card'>" +
      (x.income.length ? "<ul class='inc'>" + x.income.map(function (i) { return "<li><span>" + esc(i.label) + "</span><span>" + yen(i.amount) + " <button type='button' class='x' data-a='delinc' data-id='" + i.id + "'>×</button></span></li>"; }).join("") + "</ul>" : "<p class='muted small'>なし（TIGA/SHADEのYouTube運営費などはここ）</p>") +
      "<form data-f='inc' class='addrow'><input name='label' placeholder='例：TIGA YouTubeコンサル・運営費' required><input name='amount' inputmode='numeric' placeholder='金額' required><button type='submit' class='btn sm'>追加</button></form></div></div>" +
      "</section>";
    app.innerHTML = html;
  }
  function viewYear() {
    var y = S.year, ms = []; for (var i = 1; i <= 12; i++) ms.push(y + "-" + pad(i));
    var rows = ms.map(function (m) { return { m: m, s: monthSummary(m), has: !!D.months[m] }; });
    var t = { rev: sum(rows, function (r) { return r.s.rev; }), exp: sum(rows, function (r) { return r.s.exp; }), pay: sum(rows, function (r) { return r.s.pay; }), profit: sum(rows, function (r) { return r.s.profit; }) };
    app.innerHTML = tabs("year") + "<section class='wrap'><div class='ybar'><button type='button' data-a='y' data-d='-1'>‹</button><b>" + y + "年</b><button type='button' data-a='y' data-d='1'>›</button><span class='muted'>収益の月で集計</span></div>" +
      "<div class='kpi k4'><div><p>売上</p><b>" + yen(t.rev) + "</b></div><div><p>経費</p><b>" + yen(t.exp) + "</b></div><div><p>支払い（外注）</p><b>" + yen(t.pay) + "</b></div><div class='hl'><p>ASOVIVA Group.の残り</p><b>" + yen(t.profit) + "</b></div></div>" +
      "<div class='tbl'><table><tr><th>収益の月</th>" + D.channels.map(function (c) { return "<th>" + esc(c.label || c.name) + "</th>"; }).join("") + "<th class='sub'>売上計</th><th>支払い</th><th class='sub'>残り</th></tr>" +
      rows.map(function (r) {
        var c = calc(r.m);
        return "<tr><th><a href='#/' data-a='goto' data-m='" + r.m + "'>" + (+r.m.slice(5)) + "月</a></th>" + D.channels.map(function (ch) { return "<td>" + num(c[ch.id].rev) + "</td>"; }).join("") +
          "<td class='sub'>" + num(r.s.rev) + "</td><td>" + num(-r.s.pay) + "</td><td class='sub'>" + num(r.s.profit) + "</td></tr>";
      }).join("") + "</table></div><p class='note'>月を押すと、その月の各費用と支払い明細を開きます。</p></section>";
  }
  function viewSettings() {
    app.innerHTML = tabs("settings") + "<section class='wrap'><form data-f='ch' class='card'><h2>チャンネルと分配</h2>" +
      D.channels.map(function (ch, i) {
        return "<div class='chrow'><input name='n" + i + "' value='" + esc(ch.name) + "' aria-label='チャンネル名'><input name='l" + i + "' value='" + esc(ch.label || "") + "' placeholder='略称' aria-label='略称'>" +
          "<input name='p" + i + "' value='" + esc(ch.payee) + "' placeholder='担当者' aria-label='担当者'>" +
          "<input name='r" + i + "' value='" + esc((ch.rates || []).map(function (r) { return r.from + ":" + Math.round(r.rate * 1000) / 10; }).join(" ")) + "' aria-label='分配率' title='「開始月:％」を空白区切り。例 2000-01:49 2026-10:60'>" +
          "<input name='fe" + i + "' value='" + esc((ch.fees || []).map(function (r) { return r.from + ":" + Math.round(r.rate * 1000) / 10; }).join(" ")) + "' placeholder='手数料' aria-label='手数料' title='「開始月:％」例 2026-11:5'>" +
          "<input name='f" + i + "' inputmode='numeric' value='" + (ch.fixed || "") + "' placeholder='固定額' aria-label='固定額'>" +
          "<label class='chk'><input type='checkbox' name='c" + i + "'" + (ch.carry ? " checked" : "") + ">繰越</label></div>";
      }).join("") +
      "<p class='muted small'>分配率と手数料は「開始月:％」を空白で区切って書きます（例：2000-01:49 2026-10:60 ＝ 2026年10月の収益から60%）。手数料はYouTubeの収益から先に引く割合です。繰越は、経費が収益を上回った分を次の月に持ち越します。</p>" +
      "<div class='mfoot'><button type='button' class='ghost' data-a='addch'>＋ チャンネルを追加</button><button type='submit' class='btn'>保存</button></div></form></section>";
  }

  function route() {
    if (!A.loggedIn()) return A.loginView(app, "映像部門 収支表", route);
    if (!D) { app.innerHTML = "<p class='boot'>読み込み中…</p>"; return A.load(KEY).then(function (v) { var fresh = !v; D = init(v); V = A.videoCalc(D); if (fresh) return A.save(KEY, D); }).then(route, function () { app.innerHTML = "<p class='err'>" + esc(A.status.error) + "</p>"; }); }
    if (!S.m) { var ks = Object.keys(D.months).sort(); S.m = ks.length ? ks[ks.length - 1] : A.shiftYm(A.ym(), -1); }
    var h = location.hash;
    if (h.indexOf("#/year") === 0) viewYear(); else if (h.indexOf("#/settings") === 0) viewSettings(); else viewMonth();
  }
  window.addEventListener("hashchange", route);
  function change(fn, msg) { return A.mutate(KEY, init, fn).then(function (v) { D = v; V = A.videoCalc(D); if (msg) A.toast(msg); route(); }, function () { A.toast(A.status.error); }); }
  function ensure(v, m) { v.months[m] = v.months[m] || { rev: {}, exp: {}, override: {}, adj: [], income: [] }; ["rev", "exp", "override"].forEach(function (k) { v.months[m][k] = v.months[m][k] || {}; }); ["adj", "income"].forEach(function (k) { v.months[m][k] = v.months[m][k] || []; }); return v.months[m]; }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t) return;
    var a = t.getAttribute("data-a"), m = S.m;
    if (a === "m") { S.m = A.shiftYm(S.m, +t.getAttribute("data-d")); route(); }
    else if (a === "y") { S.year += +t.getAttribute("data-d"); route(); }
    else if (a === "goto") { e.preventDefault(); S.m = t.getAttribute("data-m"); location.hash = "#/"; route(); }
    else if (a === "pay" || a === "unpay") { var p = t.getAttribute("data-p"), k = payLabel(m).key; change(function (v) { v.paid[k] = v.paid[k] || {}; if (a === "pay") v.paid[k][p] = { at: A.today() }; else delete v.paid[k][p]; }, a === "pay" ? "支払い済みにしました" : "取り消しました"); }
    else if (a === "deladj") { var id = t.getAttribute("data-id"); change(function (v) { var x = ensure(v, m); x.adj = x.adj.filter(function (q) { return q.id !== id; }); }, "削除しました"); }
    else if (a === "delinc") { var id2 = t.getAttribute("data-id"); change(function (v) { var x = ensure(v, m); x.income = x.income.filter(function (q) { return q.id !== id2; }); }, "削除しました"); }
    else if (a === "addch") { change(function (v) { v.channels.push({ id: A.newId(), name: "新しいチャンネル", label: "", payee: "", rates: [{ from: "2000-01", rate: 0.5 }], fixed: 0, carry: false }); }); }
    else if (a === "copy") {
      var who = t.getAttribute("data-p"), st = statement(m, who), pl = payLabel(m);
      var txt = who + "\n【" + pl.month + "月】\n" + st.lines.map(function (l) { return l.label + "：" + yen(l.amount); }).join("\n") + "\n\n振込金額：" + yen(st.total) + "(税込)\n振込予定日：" + pl.due;
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { A.toast("明細をコピーしました"); }, function () { A.openModal("<h2>明細</h2><textarea rows='12' style='width:100%'>" + esc(txt) + "</textarea><div class='mfoot'><button type='button' class='btn' onclick='ASV.closeModal()'>閉じる</button></div>"); });
    }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target, k = f.getAttribute("data-f"); if (!k || k === "login") return; e.preventDefault();
    var m = S.m;
    if (k === "rev") change(function (v) {
      var x = ensure(v, m);
      v.channels.forEach(function (ch) {
        var r = f["rev_" + ch.id].value.trim(), ex = f["exp_" + ch.id].value.trim(), ov = f["ov_" + ch.id].value.trim();
        if (r === "") delete x.rev[ch.id]; else x.rev[ch.id] = A.toInt(r);
        if (ex === "") delete x.exp[ch.id]; else x.exp[ch.id] = A.toInt(ex);
        if (ov === "") delete x.override[ch.id]; else x.override[ch.id] = A.toInt(ov);
      });
    }, "保存しました");
    else if (k === "adj") { var it = { id: A.newId(), payee: f.payee.value, label: f.label.value.trim(), amount: A.toInt(f.amount.value) }; change(function (v) { ensure(v, m).adj.push(it); }, "追加しました"); }
    else if (k === "inc") { var it2 = { id: A.newId(), label: f.label.value.trim(), amount: A.toInt(f.amount.value) }; change(function (v) { ensure(v, m).income.push(it2); }, "追加しました"); }
    else if (k === "ch") change(function (v) {
      v.channels = v.channels.map(function (ch, i) {
        var rates = f["r" + i].value.trim().split(/\s+/).map(function (s) { var p = s.split(":"); return { from: p[0], rate: (+p[1] || 0) / 100 }; }).filter(function (r) { return /^\d{4}-\d{2}$/.test(r.from); });
        var fees = f["fe" + i].value.trim().split(/\s+/).map(function (s) { var p = s.split(":"); return { from: p[0], rate: (+p[1] || 0) / 100 }; }).filter(function (r) { return /^\d{4}-\d{2}$/.test(r.from); });
        return Object.assign({}, ch, { fees: fees, name: f["n" + i].value.trim(), label: f["l" + i].value.trim(), payee: f["p" + i].value.trim(), rates: rates.length ? rates : ch.rates, fixed: A.toInt(f["f" + i].value), carry: f["c" + i].checked });
      });
    }, "保存しました");
  });
  document.addEventListener("DOMContentLoaded", route);
})();
