/* =========================================================
   ASOVIVA Group. 音楽部門 収支表（スプレッドシート「R7年分」の「音楽」シートのサイト版）
   案件ごとに、担当アーティストの比率で A：アーティスト／B：作詞作曲・REC・MIX・アレンジ／C：プロデューサー・レーベル業務／D：アーティストプール に分ける
   支払いは6月・12月（入金日の半期ごと）
   保存場所：Supabase（キー asv_music）
   ========================================================= */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, yen = A.yen, num = A.num, sum = A.sum;
  var KEY = "asv_music", app = document.getElementById("app");
  var ROLES = ["アーティスト", "作詞作曲・REC・MIX・アレンジ", "プロデューサー・レーベル業務", "アーティストプール"];

  var SEED = {
    v: 1,
    fixedNames: ["", "児山", "ASOVEAT", ""],   // 空＝担当アーティスト本人（Aと、Dのプール）
    artists: [
      { name: "たくぱん", rates: [0.1, 0.3, 0.3, 0.3] }, { name: "天伽", rates: [0.25, 0.2, 0.3, 0.35] },
      { name: "るか", rates: [0.24, 0.28, 0.28, 0.2] }, { name: "NAD", rates: [0.25, 0.2, 0.3, 0.35] },
      { name: "てんむす", rates: [0, 0, 0, 0] }, { name: "児山", rates: [0, 0, 0, 0] }
    ],
    jobs: [
      { id: "j1", date: "2024-08-31", client: "原神", title: "4周年ソング", amount: 15000, artist: "NAD", done: "2024-09-02", payDate: "2024-11-30", closed: true },
      { id: "j2", date: "2024-08-31", client: "原神", title: "4周年ソング", amount: 15000, artist: "るか", done: "2024-09-02", payDate: "2024-11-30", closed: true },
      { id: "j3", date: "2025-01-24", client: "カンゴール", title: "コラボロイヤリティ", amount: 25135, artist: "たくぱん", done: "2025-01-31", payDate: "2025-03-31", closed: true },
      { id: "j4", date: "2025-06-19", client: "NIKKE", title: "サマーソング", amount: 200000, artist: "児山", done: "2025-07-31", payDate: "2025-10-31", closed: false },
      { id: "j5", date: "2025-10-01", client: "NIKKE", title: "2周年アレンジ・MIX・マスタリング", amount: 200000, artist: "児山", done: "2025-10-31", payDate: "2025-12-31", closed: true }
    ],
    paid: {}
  };
  function init(v) { v = v && typeof v === "object" ? v : JSON.parse(JSON.stringify(SEED)); v.artists = v.artists || []; v.jobs = v.jobs || []; v.paid = v.paid || {}; v.fixedNames = v.fixedNames || SEED.fixedNames; return v; }
  var D = null, S = { year: new Date().getFullYear() };

  function artistOf(n) { return D.artists.filter(function (a) { return a.name === n; })[0] || { name: n, rates: [0, 0, 0, 0] }; }
  // 案件の分配：[{role, name, amount}]。比率がすべて0なら分配なし（全額 ASOVEAT）
  function split(j) {
    var a = artistOf(j.artist), r = a.rates || [0, 0, 0, 0];
    if (!sum(r)) return [{ role: "分配なし", name: "ASOVEAT", amount: +j.amount }];
    var out = r.map(function (x, i) { return { role: ROLES[i], name: (D.fixedNames[i] || "") || (i === 3 ? j.artist + "（プール）" : j.artist), amount: Math.round(j.amount * x) }; });
    var diff = +j.amount - sum(out, function (o) { return o.amount; }); out[2].amount += diff;   // 端数は ASOVEAT へ
    return out;
  }
  function halfOf(d) { if (!d) return ""; return d.slice(0, 4) + "-H" + (+d.slice(5, 7) <= 6 ? 1 : 2); }
  function halfLabel(k) { return k.slice(0, 4) + "年" + (k.slice(-1) === "1" ? "1–6月（6月払い）" : "7–12月（12月払い）"); }

  function tabs(sub) {
    var t = [["jobs", "#/", "案件"], ["pay", "#/pay", "支払い"], ["settings", "#/settings", "設定"]];
    return A.bar("music", "音楽部門 収支表") + "<nav class='tabs'>" + t.map(function (x) { return "<a href='" + x[1] + "'" + (x[0] === sub ? " class='on'" : "") + ">" + x[2] + "</a>"; }).join("") + "</nav>" +
      (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "");
  }
  function ybar() { var ys = {}; D.jobs.forEach(function (j) { ys[(j.date || "").slice(0, 4)] = 1; }); return "<div class='ybar'><button type='button' data-a='y' data-d='-1'>‹</button><b>" + S.year + "年</b><button type='button' data-a='y' data-d='1'>›</button><span class='muted'>案件がある年：" + Object.keys(ys).sort().join("・") + "（依頼日）</span></div>"; }

  function viewJobs() {
    var list = D.jobs.filter(function (j) { return (j.date || "").slice(0, 4) === String(S.year); }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var tot = sum(list, function (j) { return +j.amount; }), open = list.filter(function (j) { return !j.closed; });
    app.innerHTML = tabs("jobs") + "<section class='wrap'>" + ybar() +
      "<div class='kpi'><div><p>案件の売上</p><b>" + yen(tot) + "</b></div><div><p>案件数</p><b>" + list.length + "件</b></div><div class='hl'><p>未集計</p><b>" + open.length + "件</b></div></div>" +
      "<div class='rtools'><button type='button' class='btn' data-a='new'>＋ 案件を追加</button></div>" +
      (list.length ? "<div class='tbl'><table class='jobs'><tr><th>依頼日</th><th>案件</th><th>担当</th><th>金額</th><th>A アーティスト</th><th>B 作詞作曲など</th><th>C レーベル</th><th>D プール</th><th>入金日</th><th>集計</th></tr>" +
        list.map(function (j) {
          var sp = split(j), cells = sp.length === 4 ? sp.map(function (o) { return "<td>" + num(o.amount) + "<small>" + esc(o.name) + "</small></td>"; }).join("") : "<td colspan='4' class='muted'>分配なし（全額 ASOVEAT）</td>";
          return "<tr><th>" + esc(j.date) + "</th><td class='tl'><button type='button' class='linkbtn' data-a='edit' data-id='" + j.id + "'>" + esc(j.client) + "　" + esc(j.title) + "</button></td><td>" + esc(j.artist) + "</td><td><b>" + num(j.amount) + "</b></td>" + cells +
            "<td>" + esc(j.payDate || "—") + "</td><td>" + (j.closed ? "〇" : "<span class='muted'>—</span>") + "</td></tr>";
        }).join("") + "</table></div>" : "<p class='muted empty'>この年の案件はありません</p>") + "</section>";
  }
  function viewPay() {
    // 入金日の半期ごとに、人ごとの受け取り額をまとめる
    var halves = {};
    D.jobs.forEach(function (j) {
      var h = halfOf(j.payDate); if (!h || h.slice(0, 4) !== String(S.year)) return;
      split(j).forEach(function (o) { if (o.name === "ASOVEAT") return; var x = (halves[h] = halves[h] || {}); x[o.name] = (x[o.name] || 0) + o.amount; });
    });
    var ks = Object.keys(halves).sort();
    app.innerHTML = tabs("pay") + "<section class='wrap'>" + ybar().replace("（依頼日）", "") +
      (ks.length ? ks.map(function (h) {
        var x = halves[h], paid = D.paid[h] || {};
        return "<div class='half'><div class='hh'><h2>" + halfLabel(h) + "</h2><span class='muted'>入金日がこの期間の案件</span></div><div class='tbl'><table class='pay'><tr><th>受け取る人</th><th>金額</th><th></th></tr>" +
          Object.keys(x).sort().map(function (n) {
            var p = paid[n];
            return "<tr class='" + (p ? "done" : "") + "'><th>" + esc(n) + "</th><td>" + num(x[n]) + "</td><td class='st'>" + (p ? "<span class='paid'>支払い済み " + esc(p.at) + "</span><button type='button' class='ghost sm' data-a='unpay' data-h='" + h + "' data-n='" + esc(n) + "'>取り消す</button>" : "<button type='button' class='btn sm' data-a='pay' data-h='" + h + "' data-n='" + esc(n) + "'>支払い済みにする</button>") + "</td></tr>";
          }).join("") + "</table></div></div>";
      }).join("") : "<p class='muted empty'>この年に入金された案件はありません</p>") +
      "<p class='note'>「プール」はアーティストプール（本人のための積み立て）です。ASOVEATの取り分は支払いに含めていません。</p></section>";
  }
  function viewSettings() {
    app.innerHTML = tabs("settings") + "<section class='wrap'><form data-f='artists' class='card'><h2>アーティストと比率</h2>" +
      "<div class='arow head'><span>名前</span><span>A</span><span>B</span><span>C</span><span>D</span></div>" +
      D.artists.map(function (a, i) { return "<div class='arow'><input name='n" + i + "' value='" + esc(a.name) + "'>" + [0, 1, 2, 3].map(function (k) { return "<input name='r" + i + "_" + k + "' inputmode='decimal' value='" + Math.round(a.rates[k] * 1000) / 10 + "'>"; }).join("") + "</div>"; }).join("") +
      "<div class='arow'><input name='nnew' placeholder='＋ 新しいアーティスト'>" + [0, 1, 2, 3].map(function (k) { return "<input name='rnew_" + k + "' inputmode='decimal' placeholder='%'>"; }).join("") + "</div>" +
      "<p class='muted small'>A：アーティスト　B：作詞作曲・REC・MIX・アレンジ（" + esc(D.fixedNames[1]) + "）　C：プロデューサー・レーベル業務（" + esc(D.fixedNames[2]) + "）　D：アーティストプール。合計100%にしてください（全部0なら分配なし）。</p>" +
      "<div class='mfoot'><button type='submit' class='btn'>保存</button></div></form></section>";
  }
  function jobForm(j) {
    var isNew = !j; j = j || { date: new Date().toISOString().slice(0, 10), client: "", title: "", amount: "", artist: (D.artists[0] || {}).name, done: "", payDate: "", closed: false };
    A.openModal("<h2>" + (isNew ? "案件を追加" : "案件を直す") + "</h2><form data-f='job' data-id='" + (j.id || "") + "'>" +
      "<label>依頼日<input type='date' name='date' value='" + esc(j.date) + "' required></label>" +
      "<label>種類（クライアント）<input name='client' value='" + esc(j.client) + "' placeholder='例：NIKKE'></label>" +
      "<label>内容・タイトル<input name='title' value='" + esc(j.title) + "' required></label>" +
      "<label>金額（円）<input name='amount' inputmode='numeric' value='" + esc(j.amount) + "' required></label>" +
      "<label>担当<select name='artist'>" + D.artists.map(function (a) { return "<option" + (a.name === j.artist ? " selected" : "") + ">" + esc(a.name) + "</option>"; }).join("") + "</select></label>" +
      "<label>完了日<input type='date' name='done' value='" + esc(j.done || "") + "'></label>" +
      "<label>入金日（支払日）<input type='date' name='payDate' value='" + esc(j.payDate || "") + "'></label>" +
      "<label class='chk'><input type='checkbox' name='closed'" + (j.closed ? " checked" : "") + ">集計完了</label>" +
      "<div class='mfoot'>" + (isNew ? "" : "<button type='button' class='danger' data-a='del' data-id='" + j.id + "'>削除</button>") + "<button type='button' class='ghost' onclick='ASV.closeModal()'>やめる</button><button type='submit' class='btn'>保存</button></div></form>");
  }

  function route() {
    if (!A.loggedIn()) return A.loginView(app, "音楽部門 収支表", route);
    if (!D) { app.innerHTML = "<p class='boot'>読み込み中…</p>"; return A.load(KEY).then(function (v) { var fresh = !v; D = init(v); if (fresh) return A.save(KEY, D); }).then(route, function () { app.innerHTML = "<p class='err'>" + esc(A.status.error) + "</p>"; }); }
    if (!S.picked) { S.picked = 1; var ys = D.jobs.map(function (j) { return +(j.date || "0").slice(0, 4); }); if (ys.length && ys.indexOf(S.year) < 0) S.year = Math.max.apply(null, ys); }
    var h = location.hash;
    if (h.indexOf("#/pay") === 0) viewPay(); else if (h.indexOf("#/settings") === 0) viewSettings(); else viewJobs();
  }
  window.addEventListener("hashchange", route);
  function change(fn, msg) { return A.mutate(KEY, init, fn).then(function (v) { D = v; A.closeModal(); if (msg) A.toast(msg); route(); }, function () { A.toast(A.status.error); }); }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t) return;
    var a = t.getAttribute("data-a");
    if (a === "y") { S.year += +t.getAttribute("data-d"); route(); }
    else if (a === "new") jobForm(null);
    else if (a === "edit") { var j = D.jobs.filter(function (x) { return x.id === t.getAttribute("data-id"); })[0]; if (j) jobForm(j); }
    else if (a === "del") { if (!t.getAttribute("data-armed")) { t.setAttribute("data-armed", "1"); t.textContent = "本当に削除（もう一度押す）"; return; } var id = t.getAttribute("data-id"); change(function (v) { v.jobs = v.jobs.filter(function (x) { return x.id !== id; }); }, "削除しました"); }
    else if (a === "pay" || a === "unpay") { var h = t.getAttribute("data-h"), n = t.getAttribute("data-n"); change(function (v) { v.paid[h] = v.paid[h] || {}; if (a === "pay") v.paid[h][n] = { at: A.today() }; else delete v.paid[h][n]; }, a === "pay" ? "支払い済みにしました" : "取り消しました"); }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target, k = f.getAttribute("data-f"); if (!k || k === "login") return; e.preventDefault();
    if (k === "job") {
      var id = f.getAttribute("data-id"), rec = { date: f.date.value, client: f.client.value.trim(), title: f.title.value.trim(), amount: A.toInt(f.amount.value), artist: f.artist.value, done: f.done.value, payDate: f.payDate.value, closed: f.closed.checked };
      change(function (v) { if (id) v.jobs.forEach(function (x) { if (x.id === id) Object.assign(x, rec); }); else v.jobs.push(Object.assign({ id: A.newId() }, rec)); }, "保存しました");
      S.year = +rec.date.slice(0, 4);
    } else if (k === "artists") {
      var pct = function (n) { return (parseFloat(String(f[n] ? f[n].value : "").replace(/[^\d.]/g, "")) || 0) / 100; };
      var list = D.artists.map(function (a, i) { return { name: f["n" + i].value.trim(), rates: [0, 1, 2, 3].map(function (q) { return pct("r" + i + "_" + q); }) }; }).filter(function (a) { return a.name; });
      if (f.nnew.value.trim()) list.push({ name: f.nnew.value.trim(), rates: [0, 1, 2, 3].map(function (q) { return pct("rnew_" + q); }) });
      var bad = list.filter(function (a) { var s = Math.round(sum(a.rates) * 1000) / 10; return s !== 0 && s !== 100; });
      if (bad.length) { A.toast(bad[0].name + " の比率の合計が100%ではありません"); return; }
      change(function (v) { v.artists = list; }, "保存しました");
    }
  });
  document.addEventListener("DOMContentLoaded", route);
})();
