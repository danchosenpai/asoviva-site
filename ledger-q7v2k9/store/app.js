/* =========================================================
   ASOVIVA Group. 収支表（スプレッドシート「R7年分」アーティスト別シートのサイト版）
   画面：集計（#/）・記録（#/records）・設定（#/settings）
   計算：その月の（収益−経費）× 各取り分の比率。半期（1–6月／7–12月）ごとに小計と源泉徴収の目安を出す
   保存場所：Supabase（キー asv_ledger の1件）
   ========================================================= */
(function () {
  "use strict";
  var C = window.LEDGER_CONFIG;
  var REST = C.supabaseUrl + "/rest/v1/" + C.table;
  var HEAD = { "Content-Type": "application/json", apikey: C.anonKey, Authorization: "Bearer " + C.anonKey };
  var app = document.getElementById("app"), modal = document.getElementById("modal"), toastEl = document.getElementById("toast");
  var SKEY = "asv_ledger_session", SESSION_MS = 30 * 24 * 3600 * 1000;

  /* ---------- 小道具 ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function yen(n) { n = Math.round(n || 0); return (n < 0 ? "-¥" : "¥") + Math.abs(n).toLocaleString("ja-JP"); }
  function num(n) { n = Math.round(n || 0); return n === 0 ? "<span class='z'>0</span>" : (n < 0 ? "<span class='neg'>-" + Math.abs(n).toLocaleString("ja-JP") + "</span>" : n.toLocaleString("ja-JP")); }
  function sum(a, f) { return a.reduce(function (x, y) { return x + f(y); }, 0); }
  function whOf(x) { return x > 0 ? Math.round(x * D.wh) : 0; }
  function afterWh(x) { return x - whOf(x); }
  function whOn(p, ym) { return !!p.wh && (!p.whFrom || ym >= p.whFrom); }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function nowYm() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
  function toast(m) { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.hidden = true; }, 2400); }
  function openModal(h) { modal.innerHTML = "<div class='mbox'>" + h + "</div>"; modal.hidden = false; var f = modal.querySelector("input,select"); if (f) f.focus(); }
  function closeModal() { modal.hidden = true; modal.innerHTML = ""; }
  modal.addEventListener("click", function (e) { if (e.target === modal) closeModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) closeModal(); });

  /* ---------- 保存場所 ---------- */
  var status = { ok: null, error: "" };
  function req(url, opt, label, retry) {
    return fetch(url, opt).then(function (r) {
      if (!r.ok) throw new Error(label + "に失敗しました（" + r.status + "）");
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    }).then(function (d) { status.ok = true; status.error = ""; return d; }).catch(function (e) {
      if (retry > 0) return new Promise(function (res) { setTimeout(res, 700); }).then(function () { return req(url, opt, label, retry - 1); });
      status.ok = false; status.error = e.message || String(e); throw e;
    });
  }
  function load() {
    return req(REST + "?key=eq." + encodeURIComponent(C.key) + "&select=value", { headers: HEAD }, "読み込み", 2).then(function (rows) {
      return rows && rows.length ? rows[0].value : null;
    });
  }
  function save(v) {
    return req(REST, { method: "POST", headers: Object.assign({}, HEAD, { Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify({ key: C.key, value: v }) }, "保存", 1);
  }
  var EMPTY = { v: 1, wh: 0.1021, payers: ["ちゃんみつ", "児山"], artists: [], entries: [] };
  var D = null;
  function normalize(v) {
    v = v && typeof v === "object" ? v : JSON.parse(JSON.stringify(EMPTY));
    if (!Array.isArray(v.artists)) v.artists = [];
    if (!Array.isArray(v.entries)) v.entries = [];
    if (!Array.isArray(v.payers)) v.payers = EMPTY.payers.slice();
    if (v.wh == null) v.wh = EMPTY.wh;
    if (!v.baseMap || typeof v.baseMap !== "object") v.baseMap = {};
    return v;
  }
  function loadKey(k) {
    return req(REST + "?key=eq." + encodeURIComponent(k) + "&select=value", { headers: HEAD }, "読み込み", 2).then(function (rows) { return rows && rows.length ? rows[0].value : null; });
  }
  function saveKey(k, v) {
    return req(REST, { method: "POST", headers: Object.assign({}, HEAD, { Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify({ key: k, value: v }) }, "保存", 1);
  }
  var B = {}, Q = [];   // BASE の商品・在庫（GitHub Actions が15分ごとに更新）と、在庫変更の順番待ち
  function refresh() {
    return Promise.all([load(), loadKey("asv_base"), loadKey("asv_stock_req")]).then(function (r) { D = normalize(r[0]); B = r[1] || {}; Q = Array.isArray(r[2]) ? r[2] : []; });
  }
  // 変更は「最新を読み直す → 変更を当てる → 保存」の順で行い、ほかの端末の入力を消さない
  function mutate(fn) {
    return refresh().then(function () { fn(D); return save(D); }).then(function () { return refresh(); });
  }

  /* ---------- ログイン ---------- */
  function loggedIn() { try { var x = JSON.parse(localStorage.getItem(SKEY) || "null"); if (x && x.exp > Date.now()) return true; } catch (e) {} return false; }
  function setLogin(on) { try { if (on) localStorage.setItem(SKEY, JSON.stringify({ exp: Date.now() + SESSION_MS })); else localStorage.removeItem(SKEY); } catch (e) {} }

  /* ---------- 状態 ---------- */
  var S = { artist: null, year: null, recMonth: "" };
  function artist() { return D.artists.filter(function (a) { return a.id === S.artist; })[0] || D.artists[0] || null; }
  function entriesOf(a) { return D.entries.filter(function (e) { return e.a === a.id; }); }
  function yearsOf(a) {
    var ys = {}; entriesOf(a).forEach(function (e) { ys[+e.ym.slice(0, 4)] = 1; }); ys[new Date().getFullYear()] = 1;
    return Object.keys(ys).map(Number).sort();
  }
  function pickDefaults() {
    var a = artist(); if (!a) return; S.artist = a.id;
    if (!S.year) { var es = entriesOf(a); S.year = es.length ? Math.max.apply(null, es.map(function (e) { return +e.ym.slice(0, 4); })) : new Date().getFullYear(); }
  }

  /* ---------- 計算 ---------- */
  function monthTotals(a, y, m) {
    var k = y + "-" + pad(m), l = entriesOf(a).filter(function (e) { return e.ym === k; });
    var inc = sum(l.filter(function (e) { return e.kind === "inc"; }), function (e) { return +e.amount || 0; });
    var exp = sum(l.filter(function (e) { return e.kind === "exp"; }), function (e) { return +e.amount || 0; });
    var paid = {}; D.payers.forEach(function (p) { paid[p] = 0; });
    l.filter(function (e) { return e.kind === "exp" && e.who; }).forEach(function (e) { paid[e.who] = (paid[e.who] || 0) + (+e.amount || 0); });
    return { inc: inc, exp: exp, net: inc - exp, paid: paid };
  }
  function half(a, y, h) {
    var ms = h === 1 ? [1, 2, 3, 4, 5, 6] : [7, 8, 9, 10, 11, 12];
    var cols = ms.map(function (m) { return monthTotals(a, y, m); });
    var tot = { inc: sum(cols, function (c) { return c.inc; }), exp: sum(cols, function (c) { return c.exp; }) };
    tot.net = tot.inc - tot.exp;
    return { ms: ms, cols: cols, tot: tot };
  }

  /* ---------- 画面の部品 ---------- */
  function header(sub) {
    var a = artist();
    var tabs = [["dash", "#/", "集計"], ["records", "#/records", "記録"], ["stock", "#/stock", "在庫（BASE）"], ["settings", "#/settings", "設定"]];
    return window.ASV.bar("store", "ASOVIVA Store 収支表") +
      "<nav class='artists'>" + D.artists.map(function (x) { return "<button type='button' data-a='artist' data-id='" + esc(x.id) + "'" + (a && x.id === a.id ? " class='on'" : "") + ">" + esc(x.name) + "</button>"; }).join("") +
      "<button type='button' class='add' data-a='addArtist'>＋ アーティスト</button></nav>" +
      "<nav class='tabs'>" + tabs.map(function (t) { return "<a href='" + t[1] + "'" + (t[0] === sub ? " class='on'" : "") + ">" + t[2] + "</a>"; }).join("") + "</nav>" +
      (status.ok === false ? "<p class='err'>" + esc(status.error) + " <button type='button' data-a='reload'>再読み込み</button></p>" : "");
  }
  function yearBar(a) {
    var ys = yearsOf(a);
    return "<div class='ybar'><button type='button' data-a='year' data-d='-1' aria-label='前の年'>‹</button><b>" + S.year + "年</b><button type='button' data-a='year' data-d='1' aria-label='次の年'>›</button>" +
      "<span class='muted'>" + (ys.length > 1 ? "記録がある年：" + ys.join("・") : "") + "</span></div>";
  }

  /* ---------- 集計 ---------- */
  function viewDash() {
    var a = artist();
    if (!a) return viewEmpty();
    var h1 = half(a, S.year, 1), h2 = half(a, S.year, 2);
    var yInc = h1.tot.inc + h2.tot.inc, yExp = h1.tot.exp + h2.tot.exp;
    var html = header("dash") + "<section class='wrap'>" + yearBar(a) +
      "<div class='kpi'><div><p>収益</p><b>" + yen(yInc) + "</b></div><div><p>経費</p><b>" + yen(yExp) + "</b></div>" +
      "<div class='hl'><p>収支（収益−経費）</p><b class='" + (yInc - yExp < 0 ? "neg" : "") + "'>" + yen(yInc - yExp) + "</b></div></div>" +
      "<div class='ratio'>" + a.parties.map(function (p) { return "<span><b>" + esc(p.name) + "</b>" + esc(p.role) + "<i>" + Math.round(p.rate * 1000) / 10 + "%</i></span>"; }).join("") + "</div>" +
      poolBlock(a) + payBlock(a) + halfTable(a, h1, "1–6月", "6月") + halfTable(a, h2, "7–12月", "12月") + soldTable(a) +
      "<p class='note'>各取り分＝その月の（収益−経費）×比率。マイナスは、まだ経費を回収できていない分です。源泉ありの人は、取り分がプラスのときに" + Math.round(D.wh * 10000) / 100 + "%の源泉徴収を引いた金額（源泉後）を出しています。引いた額は右端の「源泉徴収」に出ます。</p></section>";
    app.innerHTML = html;
  }
  /* 支払い（精算）：月ごと（月末締め）か半期ごとに、支払い先への金額と支払い済みかを出す */
  function periods(a) {
    if (a.settle === "monthly") { var r = []; for (var m = 1; m <= 12; m++) r.push({ key: S.year + "-" + pad(m), label: m + "月分", ms: [m] }); return r; }
    return [{ key: S.year + "-H1", label: "1–6月分", ms: [1, 2, 3, 4, 5, 6] }, { key: S.year + "-H2", label: "7–12月分", ms: [7, 8, 9, 10, 11, 12] }];
  }
  // プール（積み立て）の取り分は、これまでの全期間の合計を出す
  function poolBlock(a) {
    var pools = a.parties.filter(function (p) { return /プール/.test(p.name); });
    if (!pools.length) return "";
    // calcFrom（例 2026-01）があれば、それより前（清算済み）は合計に入れない
    var from = a.calcFrom || "", es = entriesOf(a).filter(function (e) { return e.ym >= from; }), byY = {};
    es.forEach(function (e) { var y = e.ym.slice(0, 4); byY[y] = (byY[y] || 0) + (e.kind === "inc" ? 1 : -1) * (+e.amount || 0); });
    var ys = Object.keys(byY).sort(), all = sum(ys, function (y) { return byY[y]; });
    return pools.map(function (p) {
      return "<div class='half'><div class='hh'><h2>" + esc(p.name) + "の合計（" + (from ? (+from.slice(0, 4)) + "年" + (+from.slice(5)) + "月から" : "これまで全部") + "）</h2><span class='muted'>（収益−経費）×" + Math.round(p.rate * 1000) / 10 + "%</span></div>" +
        "<div class='tbl'><table class='pay'><tr><th></th>" + ys.map(function (y) { return "<th>" + y + "年</th>"; }).join("") + "<th class='sub'>合計</th></tr>" +
        "<tr class='pt'><th>" + esc(p.name) + "</th>" + ys.map(function (y) { return "<td>" + num(Math.round(byY[y] * p.rate)) + "</td>"; }).join("") + "<td class='sub'><b>" + num(Math.round(all * p.rate)) + "</b></td></tr></table></div></div>";
    }).join("");
  }
  function payBlock(a) {
    var payees = a.parties.filter(function (p) { return p.pay; });
    if (!payees.length) return "";
    var paid = (D.paid || {})[a.id] || {}, nowKey = nowYm();
    var rows = periods(a).map(function (pd) {
      var net = sum(pd.ms, function (m) { return monthTotals(a, S.year, m).net; });
      var lastK = S.year + "-" + pad(pd.ms[pd.ms.length - 1]);
      var amts = payees.map(function (p) { var x = Math.round(net * p.rate); return whOn(p, lastK) ? afterWh(x) : x; });
      if (!amts.some(function (x) { return x; })) return "";
      var lastYm = S.year + "-" + pad(pd.ms[pd.ms.length - 1]), open = lastYm >= nowKey, st = paid[pd.key];
      var status = st ? "<span class='paid'>支払い済み " + esc(st.at || "") + "</span><button type='button' class='ghost sm' data-a='unpay' data-k='" + pd.key + "'>取り消す</button>"
        : (open ? "<span class='muted'>締め前（途中経過）</span>" : "") + "<button type='button' class='btn sm' data-a='pay' data-k='" + pd.key + "'>支払い済みにする</button>";
      return "<tr class='" + (st ? "done" : "") + "'><th>" + pd.label + "</th>" + amts.map(function (x) { return "<td>" + num(x) + "</td>"; }).join("") + "<td class='st'>" + status + "</td></tr>";
    }).join("");
    if (!rows) return "";
    var unpaid = periods(a).filter(function (pd) { return !paid[pd.key]; }).reduce(function (t, pd) { var net = sum(pd.ms, function (m) { return monthTotals(a, S.year, m).net; }); var lk = S.year + "-" + pad(pd.ms[pd.ms.length - 1]); return t + payees.reduce(function (u, p) { var x = Math.max(0, Math.round(net * p.rate)); return u + (whOn(p, lk) ? afterWh(x) : x); }, 0); }, 0);
    // 源泉を引かずに払ってしまった分（支払い済みに gross:true の印がある期間）は、次の支払いから差し引く
    var owed = payees.map(function (p) {
      if (!p.wh) return 0;
      return periods(a).filter(function (pd) { return paid[pd.key] && paid[pd.key].gross && whOn(p, S.year + "-" + pad(pd.ms[pd.ms.length - 1])); }).reduce(function (t, pd) { var net = sum(pd.ms, function (m) { return monthTotals(a, S.year, m).net; }); return t + whOf(Math.round(net * p.rate)); }, 0);
    });
    var owedSum = sum(owed, function (x) { return x; });
    if (owedSum) rows += "<tr class='adj'><th>源泉の引き忘れ</th>" + owed.map(function (x) { return "<td>" + num(-x) + "</td>"; }).join("") + "<td class='st'><span class='muted'>源泉を引かずに払った分。次の支払いから差し引きます</span></td></tr>";
    var left = unpaid - owedSum;
    var head = owedSum ? (left >= 0 ? "差し引き後の未払い " + yen(left) : "払いすぎ " + yen(-left) + "（次回以降の支払いで差し引き）") : "未払いの合計 " + yen(unpaid);
    return "<div class='half'><div class='hh'><h2>" + S.year + "年の支払い（" + (a.settle === "monthly" ? "月末締め" : "半期ごと") + "）</h2><span class='muted'>" + head + "</span></div>" +
      "<div class='tbl'><table class='pay'><tr><th></th>" + payees.map(function (p) { return "<th>" + esc(p.name) + "</th>"; }).join("") + "<th></th></tr>" + rows + "</table></div></div>";
  }
  function soldTable(a) {
    var y = ((B.sold || {})[String(S.year)]) || {}, names = {};
    (B.items || []).forEach(function (it) { names[String(it.id)] = it.name; });
    var rows = Object.keys(y).filter(function (id) { return D.baseMap[id] === a.id; }).map(function (id) { return { id: id, v: y[id] }; })
      .sort(function (p, q) { return q.v.total - p.v.total; });
    if (!rows.length) return "";
    var tc = sum(rows, function (r) { return r.v.count; }), tt = sum(rows, function (r) { return r.v.total; });
    return "<div class='half'><div class='hh'><h2>" + S.year + "年 ASOVIVA Storeの販売数</h2><span class='muted'>キャンセルを除く</span></div><div class='tbl'><table class='sold'>" +
      "<tr><th>商品</th><th>販売数</th><th>売上</th></tr>" + rows.map(function (r) {
        var vs = Object.keys(r.v.vars || {}).map(function (k) { return esc(k) + " " + r.v.vars[k]; }).join("・");
        return "<tr><th>" + esc(names[r.id] || r.v.title) + (vs ? "<small class='vs'>" + vs + "</small>" : "") + "</th><td>" + r.v.count.toLocaleString("ja-JP") + "</td><td>" + num(r.v.total) + "</td></tr>";
      }).join("") + "<tr class='inc'><th>合計</th><td>" + tc.toLocaleString("ja-JP") + "</td><td>" + num(tt) + "</td></tr></table></div></div>";
  }
  function halfTable(a, h, label, payMonth) {
    var th = "<tr><th></th>" + h.ms.map(function (m) { return "<th>" + m + "月</th>"; }).join("") + "<th class='sub'>小計</th><th class='wh'>源泉徴収</th></tr>";
    function row(name, vals, total, cls, wh) { return "<tr class='" + (cls || "") + "'><th>" + name + "</th>" + vals.map(function (v) { return "<td>" + num(v) + "</td>"; }).join("") + "<td class='sub'>" + num(total) + "</td><td class='wh'>" + (wh == null ? "" : wh) + "</td></tr>"; }
    // 収益・経費の数字は押すと中身（どの記録か）が出る
    function crow(name, kind, vals, total) {
      var cell = function (v, ym) { return "<td>" + (v ? "<button type='button' class='cellbtn' data-a='cell' data-kind='" + kind + "' data-ym='" + ym + "'>" + num(v) + "</button>" : num(v)) + "</td>"; };
      return "<tr class='" + kind + "'><th>" + name + "</th>" + vals.map(function (v, i) { return cell(v, S.year + "-" + pad(h.ms[i])); }).join("") +
        "<td class='sub'>" + (total ? "<button type='button' class='cellbtn' data-a='cell' data-kind='" + kind + "' data-ym='" + S.year + "-H" + (h.ms[0] === 1 ? 1 : 2) + "'>" + num(total) + "</button>" : num(total)) + "</td><td class='wh'></td></tr>";
    }
    var body = crow("収益", "inc", h.cols.map(function (c) { return c.inc; }), h.tot.inc) +
      crow("経費", "exp", h.cols.map(function (c) { return -c.exp; }), -h.tot.exp) +
      "<tr class='sep'><td colspan='" + (h.ms.length + 3) + "'>取り分</td></tr>" +
      a.parties.map(function (p) {
        var gross = h.cols.map(function (c) { return c.net * p.rate; }), gt = h.tot.net * p.rate;
        if (!p.wh) return row(esc(p.name) + "<small>" + Math.round(p.rate * 1000) / 10 + "%</small>", gross, gt, "pt", "");
        // 源泉ありの人は、源泉徴収を引いたあとの金額を出す（月末締めは月ごと、半期ごとは半期の合計で引く）
        gross = gross.map(function (v) { return Math.round(v); }); gt = Math.round(gt);
        var yms = h.ms.map(function (m) { return S.year + "-" + pad(m); });
        var vals = gross.map(function (v, i) { return whOn(p, yms[i]) ? afterWh(v) : v; }), t, cut;
        if (a.settle === "monthly") { t = sum(vals, function (v) { return v; }); cut = gross.reduce(function (u, v, i) { return u + (whOn(p, yms[i]) ? whOf(v) : 0); }, 0); }
        else if (whOn(p, yms[yms.length - 1])) { t = afterWh(gt); cut = whOf(gt); }
        else { t = gt; cut = 0; }
        return row(esc(p.name) + "<small>" + Math.round(p.rate * 1000) / 10 + "%・" + (p.whFrom ? (+p.whFrom.slice(0, 4)) + "年" + (+p.whFrom.slice(5)) + "月から源泉後" : "源泉後") + "</small>", vals, t, "pt", cut ? "-" + Math.round(cut).toLocaleString("ja-JP") : "—");
      }).join("") +
      "<tr class='sep'><td colspan='" + (h.ms.length + 3) + "'>経費を払った人（立替）</td></tr>" +
      // 立替は、このアーティストで実際に経費を払った人だけ出す（いなければ1人目＝ちゃんみつだけ）
      D.payers.filter(function (p, i) { return i === 0 || h.cols.some(function (c) { return c.paid[p]; }); }).map(function (p) { var vals = h.cols.map(function (c) { return c.paid[p] || 0; }); return row(esc(p), vals, sum(vals, function (v) { return v; }), "payer"); }).join("");
    var empty = !h.tot.inc && !h.tot.exp;
    return "<div class='half'><div class='hh'><h2>" + S.year + "年 " + label + "</h2><span class='muted'>" + payMonth + "精算</span></div>" +
      (empty ? "<p class='muted empty'>この期間の記録はありません</p>" : "<div class='tbl'><table>" + th + body + "</table></div>") + "</div>";
  }

  function showCell(kind, ym) {
    var ar = artist(), m = /-H(\d)$/.exec(ym), y = ym.slice(0, 4);
    var inRange = function (e) { if (!m) return e.ym === ym; var mo = +e.ym.slice(5); return e.ym.slice(0, 4) === y && (m[1] === "1" ? mo <= 6 : mo >= 7); };
    var list = entriesOf(ar).filter(function (e) { return e.kind === kind && inRange(e); });
    // 名目ごとにまとめる（BASEの売上・経費は「：」の前の種類でまとめて、商品ごとの内訳も出す）
    var groups = {};
    list.forEach(function (e) {
      var parts = String(e.title).split("："), key = e.src === "base" ? parts[0] : e.title;
      var g = groups[key] = groups[key] || { total: 0, n: 0, items: {} };
      g.total += +e.amount; g.n++;
      var sub = e.src === "base" ? (parts.slice(1).join("：").replace(/ ×\d+$/, "")) : (e.who || "");
      if (sub) g.items[sub] = (g.items[sub] || 0) + (+e.amount);
    });
    var keys = Object.keys(groups).sort(function (p, q) { return groups[q].total - groups[p].total; });
    var label = m ? y + "年 " + (m[1] === "1" ? "1–6月" : "7–12月") : y + "年" + (+ym.slice(5)) + "月";
    openModal("<h2>" + label + "の" + (kind === "inc" ? "収益" : "経費") + "</h2><p class='muted small'>" + esc(ar.name) + "　合計 " + yen(sum(list, function (e) { return +e.amount; })) + "（" + list.length + "件）</p>" +
      "<ul class='brk'>" + keys.map(function (k) {
        var g = groups[k], its = Object.keys(g.items).sort(function (p, q) { return g.items[q] - g.items[p]; });
        return "<li><div class='bh'><b>" + esc(k) + "</b><span>" + yen(g.total) + "</span></div>" +
          (its.length ? "<ul>" + its.map(function (i) { return "<li><span>" + esc(i) + "</span><span>" + yen(g.items[i]) + "</span></li>"; }).join("") + "</ul>" : "") + "</li>";
      }).join("") + "</ul><div class='mfoot'><button type='button' class='btn' data-a='close'>閉じる</button></div>");
    modal.querySelector(".mbox").classList.add("wide");
  }

  /* ---------- 記録 ---------- */
  function viewRecords() {
    var a = artist();
    if (!a) return viewEmpty();
    var list = entriesOf(a).filter(function (e) { return +e.ym.slice(0, 4) === S.year && (!S.recMonth || e.ym === S.recMonth); })
      .sort(function (x, y) { return x.ym < y.ym ? 1 : x.ym > y.ym ? -1 : (x.c || 0) < (y.c || 0) ? 1 : -1; });
    var months = []; for (var m = 1; m <= 12; m++) months.push(S.year + "-" + pad(m));
    var groups = {}; list.forEach(function (e) { (groups[e.ym] = groups[e.ym] || []).push(e); });
    var html = header("records") + "<section class='wrap'>" + yearBar(a) +
      "<div class='rtools'><select data-a='recMonth'><option value=''>すべての月</option>" + months.map(function (k) { return "<option value='" + k + "'" + (k === S.recMonth ? " selected" : "") + ">" + (+k.slice(5)) + "月</option>"; }).join("") + "</select>" +
      "<button type='button' class='btn' data-a='new'>＋ 記録する</button></div>" +
      (list.length ? Object.keys(groups).sort().reverse().map(function (k) {
        var g = groups[k], inc = sum(g.filter(function (e) { return e.kind === "inc"; }), function (e) { return +e.amount; }), exp = sum(g.filter(function (e) { return e.kind === "exp"; }), function (e) { return +e.amount; });
        return "<div class='mgroup'><div class='mh'><h3>" + (+k.slice(5)) + "月</h3><span>収益 " + yen(inc) + "　経費 " + yen(exp) + "</span></div><ul class='rec'>" +
          g.map(function (e) {
            return "<li><button type='button' data-a='edit' data-id='" + esc(e.id) + "'><span class='tag " + e.kind + "'>" + (e.src === "base" ? "BASE" : e.kind === "inc" ? "収益" : "経費") + "</span>" +
              "<span class='t'>" + esc(e.title) + (e.who ? "<small>" + esc(e.who) + "</small>" : "") + "</span><b class='" + (e.kind === "exp" ? "neg" : "") + "'>" + (e.kind === "exp" ? "-" : "") + yen(e.amount).replace("-", "") + "</b></button></li>";
          }).join("") + "</ul></div>";
      }).join("") : "<p class='muted empty'>記録はまだありません</p>") + "</section>";
    app.innerHTML = html;
  }
  function entryForm(e) {
    var isNew = !e; e = e || { ym: S.recMonth || (S.year === new Date().getFullYear() ? nowYm() : S.year + "-01"), kind: "exp", title: "", amount: "", who: "" };
    var whoOpts = "<option value=''>—（なし）</option>" + D.payers.map(function (p) { return "<option" + (p === e.who ? " selected" : "") + ">" + esc(p) + "</option>"; }).join("") +
      (isNew && D.payers.length > 1 ? "<option value='__split'>" + esc(D.payers.join("・")) + "で折半</option>" : "");
    openModal("<h2>" + (isNew ? "記録する" : "記録を直す") + "</h2><form data-f='entry' data-id='" + esc(e.id || "") + "'>" +
      "<div class='seg'><label><input type='radio' name='kind' value='inc'" + (e.kind === "inc" ? " checked" : "") + "><span>収益</span></label><label><input type='radio' name='kind' value='exp'" + (e.kind === "exp" ? " checked" : "") + "><span>経費</span></label></div>" +
      "<label>年月<input type='month' name='ym' value='" + esc(e.ym) + "' required></label>" +
      "<label>名目<input name='title' value='" + esc(e.title) + "' placeholder='例：アクスタ製造、MV制作費、グッズ売上' required></label>" +
      "<label>金額（円）<input name='amount' inputmode='numeric' value='" + esc(e.amount) + "' required></label>" +
      "<label>払った人（経費のとき）<select name='who'>" + whoOpts + "</select></label>" +
      "<p class='muted small'>「折半」を選ぶと、金額を人数で割って1人ずつ記録します（スプレッドシートと同じ形）。</p>" +
      "<div class='mfoot'>" + (isNew ? "" : "<button type='button' class='danger' data-a='del' data-id='" + esc(e.id) + "'>削除</button>") +
      "<button type='button' class='ghost' data-a='close'>やめる</button><button type='submit' class='btn'>保存</button></div></form>");
  }

  function pc(v, d) { return Math.round((v == null ? d : v) * 1000) / 10; }
  /* ---------- 在庫（BASE） ---------- */
  function hm(iso) { if (!iso) return ""; var d = new Date(iso); return (d.getMonth() + 1) + "/" + d.getDate() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function pendingOf(itemId, varId) { return Q.filter(function (q) { return String(q.item_id) === String(itemId) && String(q.variation_id || "") === String(varId || ""); }).slice(-1)[0]; }
  function stockCell(it, v) {
    var cur = v ? v.stock : it.stock, p = pendingOf(it.id, v && v.id);
    return "<form class='stk' data-f='stock' data-item='" + it.id + "' data-var='" + (v ? v.id : "") + "'>" +
      "<span class='vn'>" + (v ? esc(v.name || "（名前なし）") : "在庫") + "</span>" +
      "<b class='" + (cur <= 0 ? "neg" : "") + "'>" + cur + "</b>" +
      "<input name='count' inputmode='numeric' value='" + (p ? p.count : cur) + "' aria-label='新しい在庫数'>" +
      "<button type='submit' class='ghost'>変更</button>" + (p ? "<em>反映待ち（" + p.count + "）</em>" : "") + "</form>";
  }
  function viewStock() {
    var items = B.items || [], opts = function (sel) {
      return "<option value=''>— 未割り当て</option>" + D.artists.map(function (a) { return "<option value='" + esc(a.id) + "'" + (a.id === sel ? " selected" : "") + ">" + esc(a.name) + "</option>"; }).join("") +
        "<option value='__none'" + (sel === "__none" ? " selected" : "") + ">対象外（収支表に入れない）</option>";
    };
    var info = B.synced_at ? "最終同期 " + hm(B.synced_at) + "（15分ごとに自動）" : "まだ同期していません。BASEのトークンを登録すると、15分以内に商品が表示されます。";
    var html = header("stock") + "<section class='wrap'><div class='sync'><span class='muted'>" + esc(info) + "</span>" +
      (D.baseSince ? "<span class='muted'>売上の取り込み：" + esc(D.baseSince) + " 以降の注文</span>" : "<span class='muted'>売上の取り込み：停止中（設定で開始日を入れると始まります）</span>") + "</div>" +
      ((B.errors || []).length ? "<p class='err'>" + B.errors.map(esc).join("<br>") + "</p>" : "") +
      ((B.unassigned || []).length ? "<div class='card warn'><h2>アーティストが決まっていない売上</h2>" + B.unassigned.map(function (u) { return "<p>" + esc(u.title) + "　" + u.count + "個・" + yen(u.total) + "</p>"; }).join("") + "<p class='muted small'>下の一覧で商品にアーティストを割り当てると、次の同期で収益に入ります。</p></div>" : "") +
      (items.length ? "<ul class='items'>" + items.map(function (it) {
        var sel = D.baseMap[String(it.id)] || "";
        return "<li><div class='ih'>" + (it.image ? "<img src='" + esc(it.image) + "' alt='' loading='lazy'>" : "<span class='noimg'></span>") +
          "<div class='in'><b>" + esc(it.name) + "</b><span class='muted'>" + (it.price != null ? yen(it.price) : "") + (it.visible === false ? "・非公開" : "") + "</span>" +
          "<select data-a='map' data-item='" + it.id + "'>" + opts(sel) + "</select>" +
          (function () { var uc = (D.baseItemCost || {})[String(it.id)];
            if (uc && typeof uc === "object") return "<p class='uc'>経費：売値の" + Math.round(uc.rate * 1000) / 10 + "%" + (uc.add ? "＋1個" + (+uc.add).toLocaleString("ja-JP") + "円" : "") + "</p></div></div>";
            return "<form class='uc' data-f='unitcost' data-item='" + it.id + "'><span>1個あたりの経費</span><input name='uc' inputmode='numeric' placeholder='—' value='" + esc(uc || "") + "'><span>円</span><button type='submit' class='ghost'>保存</button></form></div></div>"; })() +
          "<div class='stks'>" + (it.variations && it.variations.length ? it.variations.map(function (v) { return stockCell(it, v); }).join("") : stockCell(it, null)) + "</div></li>";
      }).join("") + "</ul>" : "<p class='muted empty'>商品はまだ表示できません</p>") +
      ((B.log || []).length ? "<h3 class='lh'>最近の在庫変更</h3><ul class='log'>" + B.log.slice().reverse().slice(0, 10).map(function (l) {
        var it = items.filter(function (x) { return String(x.id) === String(l.item_id); })[0];
        return "<li>" + esc(hm(l.at)) + "　" + esc(it ? it.name : l.item_id) + " → " + l.count + "　" + (l.ok ? "反映済み" : "<span class='neg'>" + esc(l.msg) + "</span>") + "</li>";
      }).join("") + "</ul>" : "") +
      "<p class='note'>在庫は「新しい在庫数」を入れて変更を押すと、次の同期（最大15分後）でBASEに反映されます。売上は注文の商品をアーティストに割り当てたものだけ、その月の収益に自動で入ります（BASEの手数料は引いていない、お客様が払った金額です）。</p></section>";
    app.innerHTML = html;
  }

  /* ---------- 設定 ---------- */
  function viewSettings() {
    var a = artist();
    if (!a) return viewEmpty();
    var tot = Math.round(sum(a.parties, function (p) { return p.rate; }) * 1000) / 10;
    app.innerHTML = header("settings") + "<section class='wrap'>" +
      "<form data-f='artist' class='card'><h2>アーティスト</h2><label>名前<input name='name' value='" + esc(a.name) + "' required></label>" +
      "<label>自動割り当てのことば（読点「、」区切り）<input name='kw' value='" + esc((a.keywords || []).join("、")) + "' placeholder='例：たくぱん'></label>" +
      "<p class='muted small'>BASEに新しい商品が出たとき、商品名にこのことばが入っていれば自動でこのアーティストに割り当てます。</p>" +
      "<label>支払いの締め<select name='settle'><option value='half'" + (a.settle !== "monthly" ? " selected" : "") + ">半期ごと（6月・12月）</option><option value='monthly'" + (a.settle === "monthly" ? " selected" : "") + ">月末締め</option></select></label>" +
      "<h3>BASEで売れたときに自動で入れる経費</h3><div class='rates'>" +
      "<label>グッズの経費（売値の%）<input name='cost' inputmode='decimal' value='" + pc(a.baseCostRate, 0.4) + "'></label>" +
      "<label>サイト手数料（売値の%）<input name='fee' inputmode='decimal' value='" + pc(a.baseFeeRate, 0.05) + "'></label>" +
      "<label>販売手数料（販売委託のとき・売値の%）<input name='consign' inputmode='decimal' value='" + pc(a.commissionRate, 0) + "'></label></div>" +
      "<p class='muted small'>商品ごとに「1個あたりの経費」を決めた商品は、グッズの経費の%ではなくその金額を使います（在庫タブで設定）。販売委託でなければ、販売手数料は0%にしてください。次の同期（15分以内）から反映されます。</p>" +
      "<h3>取り分の比率</h3><div class='parties'>" + a.parties.map(function (p, i) {
        return "<div class='party'><input name='pn" + i + "' value='" + esc(p.name) + "' aria-label='名前'><input name='pr" + i + "' value='" + esc(p.role) + "' aria-label='役割'>" +
          "<span class='pct'><input name='pp" + i + "' inputmode='decimal' value='" + Math.round(p.rate * 1000) / 10 + "' aria-label='比率'>%</span>" +
          "<label class='chk'><input type='checkbox' name='pw" + i + "'" + (p.wh ? " checked" : "") + ">源泉あり</label>" +
          "<label class='chk'><input type='checkbox' name='py" + i + "'" + (p.pay ? " checked" : "") + ">支払い先</label></div>";
      }).join("") + "</div><p class='muted small'>合計 " + tot + "%（100%にしてください）</p>" +
      "<div class='mfoot'><button type='button' class='danger' data-a='delArtist'>このアーティストを削除</button><button type='submit' class='btn'>保存</button></div></form>" +
      "<form data-f='common' class='card'><h2>共通</h2><label>経費を払う人（読点「、」区切り）<input name='payers' value='" + esc(D.payers.join("、")) + "'></label>" +
      "<label>源泉徴収の率（%）<input name='wh' inputmode='decimal' value='" + Math.round(D.wh * 10000) / 100 + "'></label>" +
      "<label>BASEの売上を取り込む開始日<input type='date' name='since' value='" + esc(D.baseSince || "") + "'></label>" +
      "<p class='muted small'>この日以降の注文だけを、収益として自動で入れます（それより前は手入力の記録と重ならないように取り込みません）。空にすると取り込みを止めます。</p>" +
      "<div class='mfoot'><button type='submit' class='btn'>保存</button></div></form></section>";
  }
  function viewEmpty() {
    app.innerHTML = header("") + "<section class='wrap'><p class='muted empty'>アーティストがまだいません。上の「＋ アーティスト」から追加してください。</p></section>";
  }
  function viewLogin() {
    app.innerHTML = "<div class='login'><b class='logo'>ASOVIVA Group.</b><h1>ASOVIVA Store 収支表</h1><form data-f='login'><input type='password' name='pw' placeholder='パスワード' aria-label='パスワード' autofocus>" +
      "<p class='err' hidden>パスワードが正しくありません</p><button type='submit' class='btn'>入る</button></form></div>";
  }

  /* ---------- 画面の切り替え ---------- */
  function route() {
    if (!loggedIn()) return viewLogin();
    if (!D) { app.innerHTML = "<p class='boot'>読み込み中…</p>"; return refresh().then(route, function () { app.innerHTML = "<div class='login'><p>読み込みに失敗しました</p><p class='err'>" + esc(status.error) + "</p><button type='button' class='btn' data-a='reload'>再読み込み</button></div>"; }); }
    pickDefaults();
    var h = location.hash || "#/";
    if (h.indexOf("#/records") === 0) viewRecords(); else if (h.indexOf("#/stock") === 0) viewStock(); else if (h.indexOf("#/settings") === 0) viewSettings(); else viewDash();
  }
  window.addEventListener("hashchange", route);

  /* ---------- 操作 ---------- */
  function busy(btn, on) { if (btn) { btn.disabled = on; } }
  app.addEventListener("click", onClick); modal.addEventListener("click", onClick);
  function onClick(ev) {
    var t = ev.target.closest("[data-a]"); if (!t || t.tagName === "SELECT") return;
    var a = t.getAttribute("data-a");
    if (a === "logout") { setLogin(false); route(); }
    else if (a === "reload") { D = null; route(); }
    else if (a === "artist") { S.artist = t.getAttribute("data-id"); S.year = null; S.recMonth = ""; route(); }
    else if (a === "year") { S.year += +t.getAttribute("data-d"); S.recMonth = ""; route(); }
    else if (a === "new") entryForm(null);
    else if (a === "edit") { var e = D.entries.filter(function (x) { return x.id === t.getAttribute("data-id"); })[0]; if (e && e.src === "base") toast("BASEの売上は自動で入ります（注文がキャンセルされると自動で外れます）"); else if (e) entryForm(e); }
    else if (a === "close") closeModal();
    else if (a === "cell") showCell(t.getAttribute("data-kind"), t.getAttribute("data-ym"));
    else if (a === "pay" || a === "unpay") {
      var pk = t.getAttribute("data-k"), aid = S.artist, dd = new Date(), stamp = dd.getFullYear() + "/" + (dd.getMonth() + 1) + "/" + dd.getDate();
      if (a === "unpay" && !confirmInline(t, "取り消す")) return;
      busy(t, true);
      mutate(function (d) { d.paid = d.paid || {}; d.paid[aid] = d.paid[aid] || {}; if (a === "pay") d.paid[aid][pk] = { at: stamp }; else delete d.paid[aid][pk]; })
        .then(function () { toast(a === "pay" ? "支払い済みにしました" : "取り消しました"); route(); }, function () { busy(t, false); toast(status.error); });
    }
    else if (a === "del") {
      if (!confirmInline(t, "本当に削除")) return;
      var id = t.getAttribute("data-id"); busy(t, true);
      mutate(function (d) { d.entries = d.entries.filter(function (x) { return x.id !== id; }); }).then(function () { closeModal(); toast("削除しました"); route(); }, function () { busy(t, false); toast(status.error); });
    }
    else if (a === "addArtist") {
      openModal("<h2>アーティストを追加</h2><form data-f='newArtist'><label>名前<input name='name' required></label><p class='muted small'>取り分の比率は、追加したあと「設定」で決められます（最初はたくぱんと同じ 10・30・30・30%）。</p>" +
        "<div class='mfoot'><button type='button' class='ghost' data-a='close'>やめる</button><button type='submit' class='btn'>追加</button></div></form>");
    }
    else if (a === "delArtist") {
      var ar = artist(); if (!ar) return;
      if (entriesOf(ar).length) { toast("記録が残っているアーティストは削除できません"); return; }
      if (!confirmInline(t, "本当に削除")) return;
      mutate(function (d) { d.artists = d.artists.filter(function (x) { return x.id !== ar.id; }); }).then(function () { S.artist = null; S.year = null; toast("削除しました"); location.hash = "#/"; route(); });
    }
  }
  // 確認ダイアログを出さずに、ボタンを2回押して確定する
  function confirmInline(btn, label) {
    if (btn.getAttribute("data-armed")) return true;
    btn.setAttribute("data-armed", "1"); var old = btn.textContent; btn.textContent = label + "（もう一度押す）";
    setTimeout(function () { btn.removeAttribute("data-armed"); btn.textContent = old; }, 3000);
    return false;
  }
  app.addEventListener("change", function (ev) {
    var t = ev.target; if (t.getAttribute("data-a") === "recMonth") { S.recMonth = t.value; route(); }
    if (t.getAttribute("data-a") === "map") {
      var item = t.getAttribute("data-item"), val = t.value; t.disabled = true;
      mutate(function (d) { if (!d.baseMap) d.baseMap = {}; if (val) d.baseMap[item] = val; else delete d.baseMap[item]; })
        .then(function () { toast("割り当てました（売上は次の同期で反映）"); route(); }, function () { toast(status.error); route(); });
    }
  });
  document.addEventListener("submit", function (ev) {
    var f = ev.target, k = f.getAttribute("data-f"); if (!k) return; ev.preventDefault();
    var btn = f.querySelector("button[type=submit]");
    if (k === "login") {
      if (f.pw.value === C.password) { setLogin(true); route(); } else { f.querySelector(".err").hidden = false; f.pw.value = ""; }
      return;
    }
    busy(btn, true);
    var fail = function () { busy(btn, false); toast(status.error || "保存できませんでした"); };
    if (k === "unitcost") {
      var iid = f.getAttribute("data-item"), v = String(f.uc.value).replace(/[^\d]/g, "");
      mutate(function (d) { if (!d.baseItemCost) d.baseItemCost = {}; if (v) d.baseItemCost[iid] = +v; else delete d.baseItemCost[iid]; })
        .then(function () { toast(v ? "1個 " + (+v).toLocaleString("ja-JP") + "円で保存しました（次の同期から反映）" : "1個あたりの経費を外しました"); route(); }, fail);
      return;
    }
    if (k === "stock") {
      var cnt = parseInt(String(f.count.value).replace(/[^\d]/g, ""), 10);
      if (isNaN(cnt) || cnt < 0 || cnt > 100000) { busy(btn, false); toast("0〜100000の数を入れてください"); return; }
      var rq = { id: newId(), item_id: +f.getAttribute("data-item"), variation_id: f.getAttribute("data-var") ? +f.getAttribute("data-var") : null, count: cnt, at: new Date().toISOString() };
      loadKey("asv_stock_req").then(function (q) {
        q = Array.isArray(q) ? q : [];
        q = q.filter(function (x) { return !(x.item_id === rq.item_id && String(x.variation_id || "") === String(rq.variation_id || "")); });
        q.push(rq); return saveKey("asv_stock_req", q).then(function () { Q = q; });
      }).then(function () { toast("次の同期（最大15分後）でBASEに反映します"); route(); }, fail);
      return;
    }
    if (k === "entry") {
      var amt = Math.round(+String(f.amount.value).replace(/[^\d.\-]/g, ""));
      if (!amt) { busy(btn, false); toast("金額を入れてください"); return; }
      var id = f.getAttribute("data-id"), kind = f.kind.value, rec = { a: S.artist, ym: f.ym.value, title: f.title.value.trim(), kind: kind, amount: amt, who: kind === "exp" ? f.who.value : "" };
      mutate(function (d) {
        if (id) { d.entries.forEach(function (x) { if (x.id === id) Object.assign(x, rec); }); return; }
        if (rec.who === "__split") {
          var n = d.payers.length, each = Math.floor(amt / n), rest = amt - each * n;
          d.payers.forEach(function (p, i) { d.entries.push(Object.assign({}, rec, { id: newId(), who: p, amount: each + (i === 0 ? rest : 0), c: Date.now() + i })); });
        } else d.entries.push(Object.assign({}, rec, { id: newId(), c: Date.now() }));
      }).then(function () { S.year = +rec.ym.slice(0, 4); closeModal(); toast("保存しました"); route(); }, fail);
    }
    else if (k === "newArtist") {
      var nm = f.name.value.trim(), nid = newId();
      mutate(function (d) {
        d.artists.push({ id: nid, name: nm, baseCostRate: 0.4, parties: [
          { name: nm, role: "アーティスト", rate: 0.1, wh: true },
          { name: "児山", role: "作詞作曲・REC・MIX・アレンジ", rate: 0.3, wh: true },
          { name: "ASOVEAT", role: "プロデューサー・レーベル業務", rate: 0.3, wh: false },
          { name: "プール", role: "アーティストプール", rate: 0.3, wh: false }] });
      }).then(function () { S.artist = nid; S.year = null; closeModal(); location.hash = "#/settings"; route(); }, fail);
    }
    else if (k === "artist") {
      var ar = artist(), ps = ar.parties.map(function (p, i) { return { name: f["pn" + i].value.trim(), role: f["pr" + i].value.trim(), rate: (+String(f["pp" + i].value).replace(/[^\d.]/g, "") || 0) / 100, wh: f["pw" + i].checked, pay: f["py" + i].checked }; });
      var tot = Math.round(sum(ps, function (p) { return p.rate; }) * 1000) / 10;
      if (tot !== 100) { busy(btn, false); toast("比率の合計が" + tot + "%です。100%にしてください"); return; }
      var name = f.name.value.trim(), rd = function (el) { return (+String(el.value).replace(/[^\d.]/g, "") || 0) / 100; };
      var settle = f.settle.value, cost = rd(f.cost), fee = rd(f.fee), consign = rd(f.consign), kw = f.kw.value.split(/[、,，]/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (cost > 1 || fee > 1 || consign > 1) { busy(btn, false); toast("割合は100%以下にしてください"); return; }
      mutate(function (d) { d.artists.forEach(function (x) { if (x.id === ar.id) { x.name = name; x.parties = ps; x.baseCostRate = cost; x.baseFeeRate = fee; x.commissionRate = consign; x.keywords = kw; x.settle = settle; } }); }).then(function () { toast("保存しました"); route(); }, fail);
    }
    else if (k === "common") {
      var payers = f.payers.value.split(/[、,，]/).map(function (s) { return s.trim(); }).filter(Boolean), wh = (+String(f.wh.value).replace(/[^\d.]/g, "") || 0) / 100;
      var since = f.since.value;
      mutate(function (d) { d.payers = payers; d.wh = wh; d.baseSince = since; }).then(function () { toast("保存しました"); route(); }, fail);
    }
  });

  // ほかの端末の入力を拾う（画面を開いているあいだ、入力中でなければ30秒ごと）
  setInterval(function () {
    if (!loggedIn() || !D || !modal.hidden || document.hidden) return;
    var before = JSON.stringify(D);
    refresh().then(function () { if (JSON.stringify(D) !== before) route(); }, function () {});
  }, 30000);

  route();
})();
