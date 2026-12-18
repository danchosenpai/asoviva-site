/* =========================================================
   ASOVIVA Group. ちゃんみつ（個人）
   画面：収益（#/）… TuneCore・YouTube・Twitch を月ごとに記録
         個人案件（#/jobs）… 音姫みつおとして受けた楽曲制作などの依頼と売上
   保存場所：Supabase（キー asv_chan32。months＝月ごとの収益、jobs＝個人案件）
   個人案件は入金日の月に「個人案件」として収益の表にも出る（入力は不要）
   ========================================================= */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, yen = A.yen, num = A.num, sum = A.sum, pad = A.pad;
  var KEY = "asv_chan32", app = document.getElementById("app");
  var SRC = [
    { id: "tunecore", name: "TuneCore（ちゃんみつ）", note: "ちゃんみつのアカウントで、その月に残高に入った金額（反映月）" },
    { id: "tunecore_voice", name: "TuneCore（voice軍団）", note: "voice軍団のアカウントで、その月に残高に入った金額（反映月）" },
    { id: "voice", name: "voice軍団 YouTube", note: "チャンネル全体の収益（こしゃるさんへの支払い前）" },
    { id: "chan32", name: "ちゃんみつ YouTube", note: "チャンネルの収益" },
    { id: "twitch", name: "ちゃんみつ Twitch", note: "クリエイターダッシュボードのその月の推定収益" }
  ];
  var KINDS = ["作曲・編曲", "作詞", "MIX・マスタリング", "歌唱・ボーカル", "ボイトレ・ディレクション", "その他"];
  var STEPS = ["相談中", "進行中", "納品済み", "入金済み"];

  function init(v) { v = v && typeof v === "object" ? v : {}; v.v = 1; v.months = v.months || {}; v.jobs = v.jobs || []; return v; }
  var D = null, S = { year: new Date().getFullYear() };

  /* ---------- 計算 ---------- */
  function months(y) { var a = []; for (var i = 1; i <= 12; i++) a.push(y + "-" + pad(i)); return a; }
  function val(m, s) { var x = (D.months[m] || {})[s]; return x == null || x === "" ? null : +x; }
  function cost(j) { return +j.cost || 0; }
  function profit(j) { return (+j.amount || 0) - cost(j); }
  // 個人案件は入金日の月の収益（外注費などを引いた利益）
  function jobsIn(m) { return sum(D.jobs.filter(function (j) { return (j.paidAt || "").slice(0, 7) === m; }), profit); }
  function monthTotal(m) { return sum(SRC, function (s) { return val(m, s.id) || 0; }) + jobsIn(m); }
  function yearOf(y, f) { return sum(months(y), f); }

  /* ---------- 共通 ---------- */
  function head(sub) {
    var t = [["rev", "#/", "収益"], ["jobs", "#/jobs", "個人案件"]];
    return A.bar("chan32", "ちゃんみつ（個人）") + "<nav class='tabs'>" + t.map(function (x) { return "<a href='" + x[1] + "'" + (x[0] === sub ? " class='on'" : "") + ">" + x[2] + "</a>"; }).join("") + "</nav>" +
      (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "");
  }
  function ybar(ys, label) {
    return "<div class='ybar'><button type='button' data-a='y' data-d='-1'>‹</button><b>" + S.year + "年</b><button type='button' data-a='y' data-d='1'>›</button>" +
      (ys.length ? "<span class='muted'>" + label + "：" + ys.join("・") + "</span>" : "") + "</div>";
  }
  function uniq(a) { var o = {}; a.forEach(function (x) { if (x) o[x] = 1; }); return Object.keys(o).sort(); }

  /* ---------- 収益 ---------- */
  function viewRev() {
    var y = S.year, ms = months(y), jt = yearOf(y, jobsIn), tot = yearOf(y, monthTotal);
    var ys = uniq(Object.keys(D.months).map(function (m) { return m.slice(0, 4); }).concat(D.jobs.map(function (j) { return (j.paidAt || "").slice(0, 4); })));
    app.innerHTML = head("rev") + "<section class='wrap'>" + ybar(ys, "記録がある年") +
      "<div class='kpi k7'><div class='hl'><p>合計</p><b>" + yen(tot) + "</b></div>" + SRC.map(function (s) { return "<div><p>" + esc(s.name) + "</p><b>" + yen(yearOf(y, function (m) { return val(m, s.id) || 0; })) + "</b></div>"; }).join("") +
      "<div><p>個人案件（利益）</p><b>" + yen(jt) + "</b></div></div>" +
      "<div class='tbl'><table class='gl c32'><tr><th>月</th>" + SRC.map(function (s) { return "<th>" + esc(s.name) + "</th>"; }).join("") + "<th>個人案件</th><th>合計</th><th>メモ</th></tr>" +
      ms.map(function (m) {
        var t = monthTotal(m), jm = jobsIn(m), memo = (D.months[m] || {}).memo || "";
        return "<tr><th>" + (+m.slice(5)) + "月</th>" + SRC.map(function (s) { var v = val(m, s.id); return "<td><input class='amt' inputmode='numeric' data-m='" + m + "' data-s='" + s.id + "' value='" + (v == null ? "" : v.toLocaleString("ja-JP")) + "' placeholder='—'></td>"; }).join("") +
          "<td class='jb'>" + (jm ? "<a href='#/jobs'>" + num(jm) + "</a>" : "<span class='z'>—</span>") + "</td>" +
          "<td><b>" + (t ? num(t) : "<span class='z'>—</span>") + "</b></td><td><textarea class='memo' rows='" + (memo.length > 16 ? 2 : 1) + "' data-m='" + m + "' data-s='memo'>" + esc(memo) + "</textarea></td></tr>";
      }).join("") +
      "<tr class='tot'><th>合計</th>" + SRC.map(function (s) { return "<td><b>" + num(yearOf(y, function (m) { return val(m, s.id) || 0; })) + "</b></td>"; }).join("") + "<td><b>" + num(jt) + "</b></td><td><b>" + num(tot) + "</b></td><td></td></tr></table></div>" +
      "<p class='note'>金額の欄に入れると自動で保存されます（空にすると未記録に戻ります）。個人案件は「個人案件」のタブで入力すると、入金日の月に利益（金額−外注費など）が自動で入ります。" + SRC.map(function (s) { return esc(s.name) + "＝" + esc(s.note); }).join("、") + "。</p></section>";
  }
  function saveCell(m, s, raw) {
    var v = s === "memo" ? String(raw).trim() : (String(raw).trim() === "" ? null : A.toInt(raw));
    change(function (d) { var o = d.months[m] || (d.months[m] = {}); if (v == null || v === "") delete o[s]; else o[s] = v; if (!Object.keys(o).length) delete d.months[m]; }, "保存しました");
  }

  /* ---------- 個人案件 ---------- */
  function viewJobs() {
    var y = String(S.year);
    var list = D.jobs.filter(function (j) { return (j.date || "").slice(0, 4) === y; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var unpaid = D.jobs.filter(function (j) { return !j.paidAt && j.step !== "相談中"; });
    var ys = uniq(D.jobs.map(function (j) { return (j.date || "").slice(0, 4); }));
    app.innerHTML = head("jobs") + "<section class='wrap'>" + ybar(ys, "案件がある年（依頼日）") +
      "<div class='kpi k4'><div><p>売上</p><b>" + yen(sum(list, function (j) { return +j.amount || 0; })) + "</b></div><div><p>外注費など</p><b>" + yen(sum(list, cost)) + "</b></div>" +
      "<div class='hl'><p>利益</p><b>" + yen(sum(list, profit)) + "</b></div><div><p>未入金（全期間）</p><b>" + yen(sum(unpaid, function (j) { return +j.amount || 0; })) + "</b><small class='muted'>" + unpaid.length + "件</small></div></div>" +
      "<div class='rtools'><button type='button' class='btn' data-a='new'>＋ 案件を追加</button></div>" +
      (list.length ? "<div class='tbl'><table class='jobs'><tr><th>依頼日</th><th>依頼主</th><th>内容</th><th>金額</th><th>外注費など</th><th>利益</th><th>状況</th><th>入金日</th></tr>" +
        list.map(function (j) {
          return "<tr><th>" + esc(j.date) + "</th><td class='tl'>" + esc(j.client) + "</td><td class='tl'><button type='button' class='linkbtn' data-a='edit' data-id='" + j.id + "'>" + esc(j.title) + "</button><small>" + esc([j.kind, j.memo].filter(Boolean).join("　")) + "</small></td>" +
            "<td><b>" + num(+j.amount || 0) + "</b></td><td>" + (cost(j) ? num(cost(j)) + (j.costNote ? "<small>" + esc(j.costNote) + "</small>" : "") : "<span class='z'>—</span>") + "</td>" +
            "<td><b>" + num(profit(j)) + "</b></td><td>" + esc(j.step || "") + (j.due && !j.paidAt ? "<small>納期 " + esc(j.due) + "</small>" : "") + "</td><td>" + (j.paidAt ? esc(j.paidAt) : "<span class='muted'>—</span>") + "</td></tr>";
        }).join("") + "</table></div>" : "<p class='muted empty'>この年の案件はありません</p>") +
      "<p class='note'>金額は受け取る金額（税込）で入れてください。外注費などは、ココナラでの外注やスタジオ代など、この案件のために払ったお金です。入金日を入れると「入金済み」になり、収益の表のその月に利益が入ります。</p></section>";
  }
  function jobForm(j) {
    var isNew = !j; j = j || { date: A.iso ? A.iso() : new Date().toISOString().slice(0, 10), client: "", title: "", kind: KINDS[0], amount: "", cost: "", costNote: "", due: "", step: "進行中", paidAt: "", memo: "" };
    var opt = function (arr, cur) { return arr.map(function (x) { return "<option" + (x === cur ? " selected" : "") + ">" + esc(x) + "</option>"; }).join(""); };
    A.openModal("<h2>" + (isNew ? "案件を追加" : "案件を直す") + "</h2><form data-f='job' data-id='" + (j.id || "") + "'>" +
      "<label>依頼日<input type='date' name='date' value='" + esc(j.date) + "' required></label>" +
      "<label>依頼主<input name='client' value='" + esc(j.client) + "' placeholder='例：柚乃いずみ' required></label>" +
      "<label>内容・曲名<input name='title' value='" + esc(j.title) + "' placeholder='例：キャラソン「キラキラ★SUNNY DAYS」' required></label>" +
      "<label>種類<select name='kind'>" + opt(KINDS, j.kind) + "</select></label>" +
      "<label>金額（円・税込）<input name='amount' inputmode='numeric' value='" + esc(j.amount) + "' required></label>" +
      "<label>外注費など（円）<input name='cost' inputmode='numeric' value='" + esc(j.cost || "") + "' placeholder='なければ空'></label>" +
      "<label>外注費などの内容<input name='costNote' value='" + esc(j.costNote || "") + "' placeholder='例：ココナラ 音楽工房JOYS（アレンジ）'></label>" +
      "<label>納期<input type='date' name='due' value='" + esc(j.due || "") + "'></label>" +
      "<label>状況<select name='step'>" + opt(STEPS, j.step) + "</select></label>" +
      "<label>入金日<input type='date' name='paidAt' value='" + esc(j.paidAt || "") + "'></label>" +
      "<label>メモ<textarea name='memo' rows='2'>" + esc(j.memo || "") + "</textarea></label>" +
      "<div class='mfoot'>" + (isNew ? "" : "<button type='button' class='danger' data-a='del' data-id='" + j.id + "'>削除</button>") + "<button type='button' class='ghost' onclick='ASV.closeModal()'>やめる</button><button type='submit' class='btn'>保存</button></div></form>");
  }

  /* ---------- 画面の切り替え・保存 ---------- */
  function route() {
    if (!A.loggedIn()) return A.loginView(app, "ちゃんみつ（個人）", route);
    if (!D) { app.innerHTML = "<p class='boot'>読み込み中…</p>"; return A.load(KEY).then(function (v) { D = init(v); }, function () { D = init(null); }).then(route); }
    if (location.hash.indexOf("#/jobs") === 0) viewJobs(); else viewRev();
  }
  function change(fn, msg) {
    return A.mutate(KEY, init, fn).then(function (v) { D = v; A.closeModal(); if (msg) A.toast(msg); route(); }, function () { A.toast("保存できませんでした"); route(); });
  }
  window.addEventListener("hashchange", route);
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t) return;
    var a = t.getAttribute("data-a");
    if (a === "y") { S.year += +t.getAttribute("data-d"); route(); }
    else if (a === "new") jobForm(null);
    else if (a === "edit") { var j = D.jobs.filter(function (x) { return x.id === t.getAttribute("data-id"); })[0]; if (j) jobForm(j); }
    else if (a === "del") {
      if (!t.getAttribute("data-armed")) { t.setAttribute("data-armed", "1"); t.textContent = "本当に削除（もう一度押す）"; return; }
      var id = t.getAttribute("data-id"); change(function (v) { v.jobs = v.jobs.filter(function (x) { return x.id !== id; }); }, "削除しました");
    }
  });
  document.addEventListener("change", function (e) { var t = e.target; if (t.matches && t.matches("input[data-m],textarea[data-m]")) saveCell(t.getAttribute("data-m"), t.getAttribute("data-s"), t.value); });
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && e.target.matches && e.target.matches("input[data-m],textarea[data-m]")) { e.preventDefault(); e.target.blur(); } });
  document.addEventListener("submit", function (e) {
    var f = e.target; if (f.getAttribute("data-f") !== "job") return; e.preventDefault();
    var id = f.getAttribute("data-id"), rec = { date: f.date.value, client: f.client.value.trim(), title: f.title.value.trim(), kind: f.kind.value, amount: A.toInt(f.amount.value),
      cost: f.cost.value.trim() ? A.toInt(f.cost.value) : 0, costNote: f.costNote.value.trim(), due: f.due.value, step: f.step.value, paidAt: f.paidAt.value, memo: f.memo.value.trim() };
    if (rec.paidAt) rec.step = "入金済み"; else if (rec.step === "入金済み") rec.step = "納品済み";
    S.year = +rec.date.slice(0, 4);
    change(function (v) { if (id) v.jobs.forEach(function (x) { if (x.id === id) Object.assign(x, rec); }); else v.jobs.push(Object.assign({ id: A.newId() }, rec)); }, "保存しました");
  });
  document.addEventListener("DOMContentLoaded", route);
})();
