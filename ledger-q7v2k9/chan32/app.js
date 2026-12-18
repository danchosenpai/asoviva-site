/* =========================================================
   ASOVIVA Group. ちゃんみつ 収益（TuneCore・voice軍団 YouTube・ちゃんみつ YouTube を月ごとに記録）
   保存場所：Supabase（キー asv_chan32）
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
  function init(v) { v = v && typeof v === "object" ? v : {}; v.v = 1; v.months = v.months || {}; return v; }
  var D = null, S = { year: new Date().getFullYear() };

  function val(m, s) { var x = (D.months[m] || {})[s]; return x == null || x === "" ? null : +x; }
  function months(y) { var a = []; for (var i = 1; i <= 12; i++) a.push(y + "-" + pad(i)); return a; }
  function yearTotal(y, s) { return sum(months(y), function (m) { return val(m, s) || 0; }); }

  function view() {
    var y = S.year, ms = months(y), tot = sum(SRC, function (s) { return yearTotal(y, s.id); });
    var ys = {}; Object.keys(D.months).forEach(function (m) { ys[m.slice(0, 4)] = 1; });
    app.innerHTML = A.bar("chan32", "ちゃんみつ 収益") + (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "") + "<section class='wrap'>" +
      "<div class='ybar'><button type='button' data-a='y' data-d='-1'>‹</button><b>" + y + "年</b><button type='button' data-a='y' data-d='1'>›</button>" + (Object.keys(ys).length ? "<span class='muted'>記録がある年：" + Object.keys(ys).sort().join("・") + "</span>" : "") + "</div>" +
      "<div class='kpi k6'><div class='hl'><p>合計</p><b>" + yen(tot) + "</b></div>" + SRC.map(function (s) { return "<div><p>" + esc(s.name) + "</p><b>" + yen(yearTotal(y, s.id)) + "</b></div>"; }).join("") + "</div>" +
      "<div class='tbl'><table class='gl c32'><tr><th>月</th>" + SRC.map(function (s) { return "<th>" + esc(s.name) + "</th>"; }).join("") + "<th>合計</th><th>メモ</th></tr>" +
      ms.map(function (m) {
        var row = SRC.map(function (s) { return val(m, s.id) || 0; }), t = sum(row), memo = (D.months[m] || {}).memo || "";
        return "<tr><th>" + (+m.slice(5)) + "月</th>" + SRC.map(function (s) { var v = val(m, s.id); return "<td><input class='amt' inputmode='numeric' data-m='" + m + "' data-s='" + s.id + "' value='" + (v == null ? "" : v.toLocaleString("ja-JP")) + "' placeholder='—'></td>"; }).join("") +
          "<td><b>" + (t ? num(t) : "<span class='z'>—</span>") + "</b></td><td><textarea class='memo' rows='" + (memo.length > 16 ? 2 : 1) + "' data-m='" + m + "' data-s='memo'>" + esc(memo) + "</textarea></td></tr>";
      }).join("") +
      "<tr class='tot'><th>合計</th>" + SRC.map(function (s) { return "<td><b>" + num(yearTotal(y, s.id)) + "</b></td>"; }).join("") + "<td><b>" + num(tot) + "</b></td><td></td></tr></table></div>" +
      "<p class='note'>金額の欄に入れると自動で保存されます（空にすると未記録に戻ります）。" + SRC.map(function (s) { return esc(s.name) + "＝" + esc(s.note); }).join("、") + "。</p></section>";
  }
  function save(m, s, raw) {
    var v = s === "memo" ? String(raw).trim() : (String(raw).trim() === "" ? null : A.toInt(raw));
    A.mutate(KEY, init, function (d) { var o = d.months[m] || (d.months[m] = {}); if (v == null || v === "") delete o[s]; else o[s] = v; if (!Object.keys(o).length) delete d.months[m]; })
      .then(function (d) { D = d; view(); A.toast("保存しました"); }).catch(function () { view(); A.toast("保存できませんでした"); });
  }
  function route() {
    if (!A.loggedIn()) return A.loginView(app, "ちゃんみつ 収益", route);
    A.load(KEY).then(function (v) { D = init(v); view(); }).catch(function () { D = init(null); view(); });
  }
  document.addEventListener("click", function (e) { var t = e.target.closest("[data-a=y]"); if (t) { S.year += +t.getAttribute("data-d"); view(); } });
  document.addEventListener("change", function (e) { var t = e.target; if (t.matches && t.matches("input[data-m],textarea[data-m]")) save(t.getAttribute("data-m"), t.getAttribute("data-s"), t.value); });
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && e.target.matches && e.target.matches("input[data-m],textarea[data-m]")) { e.preventDefault(); e.target.blur(); } });
  document.addEventListener("DOMContentLoaded", route);
})();
