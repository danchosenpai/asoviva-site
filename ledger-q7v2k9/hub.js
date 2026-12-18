/* ASOVIVA Group. 総合管理ページ（ASOVIVA Store・映像部門・音楽部門をまとめて見る） */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, yen = A.yen, sum = A.sum, pad = A.pad;
  var app = document.getElementById("app"), S = { year: new Date().getFullYear(), open: {} }, L = null, V = null, M = null, G = null, C32 = null, HR = null, HM = null, OR = null, OM = null, SH = null;

  function store(y) {
    if (!L) return null;
    var rows = (L.artists || []).map(function (a) {
      var es = (L.entries || []).filter(function (e) { return e.a === a.id && e.ym.slice(0, 4) === String(y); });
      var inc = sum(es.filter(function (e) { return e.kind === "inc"; }), function (e) { return +e.amount; }), exp = sum(es.filter(function (e) { return e.kind === "exp"; }), function (e) { return +e.amount; });
      return { name: a.name, inc: inc, exp: exp, net: inc - exp };
    }).filter(function (r) { return r.inc || r.exp; });
    return { rows: rows, inc: sum(rows, function (r) { return r.inc; }), exp: sum(rows, function (r) { return r.exp; }) };
  }
  function video(y) {
    if (!V) return null;
    var c = A.videoCalc(V), ms = []; for (var i = 1; i <= 12; i++) ms.push(y + "-" + pad(i));
    var s = ms.map(function (m) { return c.monthSummary(m); });
    var r = { rev: sum(s, function (x) { return x.rev; }), exp: sum(s, function (x) { return x.exp; }), pay: sum(s, function (x) { return x.pay; }), profit: sum(s, function (x) { return x.profit; }) };
    // 未払い：振込予定日を過ぎていない分も含めて、支払い済みでない明細
    var unpaid = 0, keys = Object.keys(V.months || {});
    keys.forEach(function (m) { var k = A.shiftYm(m, 1); c.payees().forEach(function (p) { if (!((V.paid || {})[k] || {})[p]) unpaid += Math.max(0, c.statement(m, p).total); }); });
    r.unpaid = unpaid; r.last = keys.sort().slice(-1)[0];
    return r;
  }
  function music(y) {
    if (!M) return null;
    var js = (M.jobs || []).filter(function (j) { return (j.date || "").slice(0, 4) === String(y); });
    return { total: sum(js, function (j) { return +j.amount; }), n: js.length, open: js.filter(function (j) { return !j.closed; }).length };
  }
  function goods() {
    if (!G) return null;
    var ps = (G.projects || []).filter(function (p) { return p.status !== "見送り" && p.status !== "頓挫"; }), billed = ps.filter(function (p) { return p.invoicedAt; });
    var b = sum(billed, function (p) { return +p.amount || 0; }), paid = sum(ps.filter(function (p) { return p.paidAt; }), function (p) { return +p.amount || 0; });
    var cost = sum(ps, function (p) { return sum(p.costs || [], function (c) { return +c.amount || 0; }); }) + sum(G.costs || [], function (c) { return +c.amount || 0; });
    var y = String(S.year), sales = sum(ps.filter(function (p) { return ((p.invoicedAt || p.due || "").slice(0, 4) || y) === y; }), function (p) { return +p.amount || 0; });
    return { sales: sales, billed: b, unpaid: b - paid, cost: cost, open: ps.filter(function (p) { return p.status !== "完了"; }).length, pipe: sum(ps.filter(function (p) { return !p.invoicedAt; }), function (p) { return +p.amount || 0; }) };
  }
  function chan(y) {
    if (!C32) return null;
    var ms = []; for (var i = 1; i <= 12; i++) ms.push(y + "-" + pad(i));
    var f = function (k) { return sum(ms, function (m) { return +((C32.months || {})[m] || {})[k] || 0; }); };
    // 個人案件は入金日の年の利益（金額−外注費など）
    var jb = sum((C32.jobs || []).filter(function (j) { return (j.paidAt || "").slice(0, 4) === String(y); }), function (j) { return (+j.amount || 0) - (+j.cost || 0); });
    var r = { tc: f("tunecore") + f("tunecore_voice"), vo: f("voice"), me: f("chan32"), tw: f("twitch"), jb: jb }; r.total = r.tc + r.vo + r.me + r.tw + r.jb; return r;
  }
  // アトリエ：入金確認以降の注文を、注文日の年で集計（計算は order/acct.js）
  function atelier(y) { return OR && A.atelier ? A.atelier.report(OR, OM, SH, y, "") : null; }
  // 金額は部門ごとにタップしたときだけ表示する
  function cell(k, label, val) { return "<div><p>" + label + "</p><b>" + val + "</b></div>"; }
  function card(k, href, title, body) {
    return "<div class='hcard'><div class='hh'><h2>" + title + "</h2><a href='" + href + "'>開く →</a></div>" + body + "</div>";
  }
  function view() {
    var y = S.year, st = store(y), vd = video(y), mu = music(y), gd = goods(), cm = chan(y), at = atelier(y);
    var totalRev = (st ? st.inc : 0) + (gd ? gd.sales : 0) + (at ? at.total.sales : 0) + (vd ? vd.rev : 0) + (mu ? mu.total : 0) + (cm ? cm.total : 0);
    app.innerHTML = A.bar("hub", "総合管理") + "<section class='wrap'>" +
      "<div class='ybar'><button type='button' data-a='y' data-d='-1'>‹</button><b>" + y + "年</b><button type='button' data-a='y' data-d='1'>›</button></div>" +
      "<div class='kpi k7 kpitap'><div class='hl'>" + "<p>売上の合計</p><b>" + yen(totalRev) + "</b>" + "</div>" + cell("store", "ASOVIVA Store", st ? yen(st.inc) : "—") + cell("goods", "GOODS LIST", gd ? yen(gd.sales) : "—") + cell("order", "アトリエ", at ? yen(at.total.sales) : "—") + cell("video", "映像部門", vd ? yen(vd.rev) : "—") + cell("music", "音楽部門", mu ? yen(mu.total) : "—") + cell("chan32", "ちゃんみつ", cm ? yen(cm.total) : "—") + "</div>" +
      "<div class='hgrid'>" +
      card("store", "store/", "ASOVIVA Store", st ? "<div class='hk'><span>売上</span><b>" + yen(st.inc) + "</b><span>経費</span><b>" + yen(st.exp) + "</b><span>収支</span><b>" + yen(st.inc - st.exp) + "</b></div>" +
        "<table class='mini'>" + st.rows.map(function (r) { return "<tr><th>" + esc(r.name) + "</th><td>" + yen(r.inc) + "</td><td class='" + (r.net < 0 ? "neg" : "") + "'>" + yen(r.net) + "</td></tr>"; }).join("") + "</table>" : "<p class='muted'>読み込めませんでした</p>") +
      card("goods", "goods/", "GOODS LIST", gd ? "<div class='hk'><span>売上</span><b>" + yen(gd.sales) + "</b><span>経費（記録分）</span><b>" + yen(gd.cost) + "</b><span>粗利</span><b>" + yen(gd.sales - gd.cost) + "</b></div><p class='muted small'>進行中の案件 " + gd.open + "件（全期間）</p>" : "<p class='muted'>読み込めませんでした</p>") +
      card("video", "video/", "映像部門", vd ? "<div class='hk'><span>売上</span><b>" + yen(vd.rev) + "</b><span>支払い（外注）</span><b>" + yen(vd.pay) + "</b><span>残り</span><b>" + yen(vd.profit) + "</b></div><p class='muted small'>最新の各費用：" + (vd.last ? A.ymLabel(vd.last) + "の収益" : "なし") + "</p>" : "<p class='muted'>読み込めませんでした</p>") +
      card("music", "music/", "音楽部門", mu ? "<div class='hk'><span>案件の売上</span><b>" + yen(mu.total) + "</b><span>案件数</span><b>" + mu.n + "件</b><span>未集計</span><b>" + mu.open + "件</b></div>" : "<p class='muted'>読み込めませんでした</p>") +
      card("chan32", "chan32/", "ちゃんみつ（個人）", cm ? "<div class='hk'><span>TuneCore（2アカウント）</span><b>" + yen(cm.tc) + "</b><span>voice軍団 YouTube</span><b>" + yen(cm.vo) + "</b><span>ちゃんみつ YouTube</span><b>" + yen(cm.me) + "</b><span>Twitch</span><b>" + yen(cm.tw) + "</b><span>個人案件（利益）</span><b>" + yen(cm.jb) + "</b></div><p class='muted small'>合計 " + yen(cm.total) + "</p>" : "<p class='muted'>まだ記録がありません</p>") +
      "<div class='hcard'><div class='hh'><h2>アトリエ（GOODS LIST Atelier）</h2><a href='order/'>開く →</a></div>" + (OR ? (function () {
        var stt = function (k) { return ((OM || {}).status || {})[k] || "新規"; }, nw = OR.filter(function (r) { return stt(r.key) === "新規"; }), op = OR.filter(function (r) { var s2 = stt(r.key); return s2 !== "完了" && s2 !== "キャンセル"; });
        var T = at.total, s3 = at.settings;
        return "<div class='hk'><span>新規の注文</span><b>" + nw.length + "件</b><span>対応中</span><b>" + op.length + "件</b><span>売上（税別・入金確認以降）</span><b>" + yen(T.sales) + "</b><span>分配額</span><b>" + yen(T.base) + "</b></div>" +
          "<table class='mini'><tr><th>会社プール " + s3.sharePool + "%</th><td>" + yen(T.pool) + "</td></tr><tr><th>優希 " + s3.shareYuki + "%</th><td>" + yen(T.yuki) + "</td></tr><tr><th>三井 " + s3.shareMitsui + "%＋デザイン費</th><td><b>" + yen(T.mitsuiTotal) + "</b></td></tr>" + (T.outsource ? "<tr><th>外部デザイナー</th><td>" + yen(T.outsource) + "</td></tr>" : "") + "</table>" +
          "<p class='muted small'>" + at.rows.length + "件　決済手数料 " + yen(T.fee) + "・原価 " + yen(T.cost) + "・デザイン費 " + yen(T.design) + (at.estimated ? "<br>原価が見込みの注文が" + at.estimated + "件あります" : "") + "</p>" +
          (nw.length ? "<table class='mini'>" + nw.slice(0, 5).map(function (r) { return "<tr><th>" + esc((r.value.customer || {}).name || "（名前なし）") + "</th><td>" + yen((+r.value.total || 0) - (+r.value.discount || 0)) + "</td></tr>"; }).join("") + "</table>" : "") +
          "<p style='margin:8px 0 0'><a href='order/#acct-" + y + "'>経理の明細を見る →</a></p>";
      })() : "<p class='muted'>読み込めませんでした。<a href='order/'>アトリエのページ</a>でログインすると表示されます。</p>") + "</div>" +
      "<div class='hcard'><div class='hh'><h2>ボイトレ ヒアリングシート</h2><a href='hearing/'>開く →</a></div>" + (HR ? (function () { var open = HR.filter(function (r) { return !((HM || {}).done || {})[r.key]; }); return "<div class='hk'><span>未対応</span><b>" + open.length + "件</b><span>回答の総数</span><b>" + HR.length + "件</b></div>" + (open.length ? "<table class='mini'>" + open.slice(0, 5).map(function (r) { return "<tr><th>" + esc(r.value.name || "（名前なし）") + "</th><td>" + esc(String(r.value.at || "").slice(0, 10).replace(/-/g, "/")) + "</td></tr>"; }).join("") + "</table>" : "<p class='muted small'>未対応の回答はありません</p>"); })() : "<p class='muted'>読み込めませんでした</p>") + "</div>" +
      "</div><p class='note'>売上は入金されたかどうかに関係なく、売上の金額で集計しています（ASOVIVA Store＝注文日、GOODS LIST＝請求日か納期、アトリエ＝入金確認以降の注文の注文日、映像部門＝収益の月、音楽部門＝依頼日、ちゃんみつ＝収益の月）。</p></section>";
  }
  function route() {
    if (!A.loggedIn()) return A.loginView(app, "総合管理", route);
    app.innerHTML = "<p class='boot'>読み込み中…</p>";
    Promise.all([A.load("asv_ledger"), A.load("asv_video"), A.load("asv_music"), A.load("asv_goods"), A.load("asv_chan32"), A.loadPrefix("asv_hear_"), A.load("asv_hearing_meta"), A.loadPrefix("asv_order_"), A.load("asv_shop")].map(function (p) { return p.catch(function () { return null; }); })).then(function (r) {
      L = r[0]; V = r[1] ? Object.assign({ channels: [], months: {}, paid: {} }, r[1]) : null; M = r[2]; G = r[3]; C32 = r[4]; HR = (r[5] || []).filter(function (x) { return x.value && typeof x.value === "object"; }).sort(function (a, b) { return String(b.value.at).localeCompare(String(a.value.at)); }); HM = r[6]; OR = (r[7] || []).filter(function (x) { return x.value && x.value.items; }).sort(function (a, b) { return String(b.value.at).localeCompare(String(a.value.at)); }); OM = ((r[7] || []).filter(function (x) { return x.key === "asv_order_meta"; })[0] || {}).value || {}; SH = r[8] || window.SHOP_DEFAULT || null; view();
    });
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a=y]"); if (t) { S.year += +t.getAttribute("data-d"); view(); return; }
    var g = e.target.closest("[data-a=t]"); if (g) { var k = g.getAttribute("data-k"); S.open[k] = !S.open[k]; view(); }
  });
  document.addEventListener("DOMContentLoaded", route);
})();
