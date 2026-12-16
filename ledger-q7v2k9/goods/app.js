/* =========================================================
   ASOVIVA Group. GOODS LIST 収支表（Discord「GOODS LIST」サーバーの案件・請求・経費のサイト版）
   案件ごとに 売上（請求額）・入金・経費（工場への支払い・送料など）を管理する
   保存場所：Supabase（キー asv_goods）
   ========================================================= */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, yen = A.yen, num = A.num, sum = A.sum;
  var KEY = "asv_goods", app = document.getElementById("app");
  var STATUS = ["見積もり中", "制作中", "納品済み", "完了", "見送り"];
  function live(p) { return p.status !== "見送り"; } // 見送った案件は売上・経費の集計に入れない

  var SEED = {
    v: 1,
    projects: [
      { id: "g1", client: "風間さん", item: "ストール 70×70 ソフトサテン（ラベンダー）", qty: 200, unit: 1720, amount: 344000, status: "制作中", due: "2027-02-01",
        invoice: "26_47", invoicedAt: "2026-11-16", payDue: "2026-11-24", paidAt: "", costs: [], note: "デザイン制作中（A案 v06・B案 v12 を12/16に共有）。205〜210枚送れたら良いとのこと。", check: "入金の確認" },
      { id: "g2", client: "風間さん", item: "刺繍キャップ", qty: null, unit: null, amount: null, status: "制作中", due: "", invoice: "", invoicedAt: "", payDue: "", paidAt: "",
        costs: [], note: "送料は今回こちらで負担（前回のバッグ・帽子の件の回収分があるため無料）。", check: "金額が記録にない" },
      { id: "g3", client: "極美さん（CLUB Shin）", item: "公演バッグ＋和風チャーム（カスタムカラー・個別包装）", qty: 380, unit: 2516, amount: 956080, status: "制作中", due: "2027-03-31",
        invoice: "26_48", invoicedAt: "2026-11-16", payDue: "", paidAt: "", costs: [], note: "バッグ単価1,774円＋チャーム単価742円（最初の案）。「金額少し割引ました」とあるので、請求額は請求書の金額に直してください。チャームはAlibabaで進行、色は12月のポスター撮影後に決定。", check: "請求額（割引後）" },
      { id: "g4", client: "和希さん（株式会社vie.）", item: "タッセルキーホルダー 510個（レザーストラップ）", qty: 510, unit: null, amount: null, status: "制作中", due: "2026-12-18",
        invoice: "", invoicedAt: "", payDue: "", paidAt: "", costs: [{ id: "c1", label: "円形レザーを厚みのある素材に変更（こちら負担）", amount: null }], note: "UPSで発送済み（1Z6922TT6791926749）。SKIYAKIの倉庫へ入庫番号 PF_DC_AB_27475 で納品。納品リミット12/18。", check: "本体の請求額・素材変更の負担額" },
      { id: "g5", client: "和希さん（株式会社vie.）", item: "カラビナ追加（最終追加費用）", qty: null, unit: null, amount: 20000, status: "制作中", due: "2026-12-18",
        invoice: "26_49_2", invoicedAt: "2026-11-22", payDue: "", paidAt: "", costs: [], note: "", check: "" },
      { id: "g6", client: "金田さん（かなたさん）", item: "アクスタ120個＋送料", qty: 120, unit: null, amount: null, status: "納品済み", due: "",
        invoice: "26/50", invoicedAt: "2026-12", payDue: "", paidAt: "", costs: [], note: "12/5 発送済み。", check: "請求額" },
      { id: "g7", client: "吉武さん", item: "サロンコンサートのライブ撮影（美竹サロン）", qty: 1, unit: 200000, amount: 200000, status: "見積もり中", due: "2027-01-30",
        invoice: "", invoicedAt: "", payDue: "", paidAt: "", costs: [], note: "撮影費20万円で了承済み。会場担当者の連絡先待ち。（映像の単発案件）", check: "" },
      { id: "g8", client: "波輝さん", item: "ステンレスタンブラー 再制作（530mlに近いもの）", qty: null, unit: null, amount: 0, status: "見積もり中", due: "2027-03-31",
        invoice: "", invoicedAt: "", payDue: "", paidAt: "", costs: [], note: "再制作はクライアントから追加費用をいただかない方向（制作費はこちら負担）。単価は共有する。", check: "再制作の費用" },
      { id: "g9", client: "星風さん", item: "オリジナルキャップ（刺繍）4色", qty: null, unit: null, amount: null, status: "見積もり中", due: "2027-08-31",
        invoice: "", invoicedAt: "", payDue: "", paidAt: "", costs: [], note: "50〜250個で見積もり中。", check: "見積もり" }
    ],
    costs: [
      { id: "x1", date: "2026-11-22", label: "Alibaba（hao feng）注文 30189653501036567", usd: 45.9, amount: null, project: "" },
      { id: "x2", date: "2026-11-25", label: "Alibaba（hao feng）注文 30305325001036567（送料USD 26込み）", usd: 98, amount: null, project: "" },
      { id: "x3", date: "2026-12-08", label: "Alibaba（hao feng）注文 30504345501036567", usd: 33, amount: null, project: "" }
    ]
  };
  function init(v) { v = v && typeof v === "object" ? v : JSON.parse(JSON.stringify(SEED)); v.projects = v.projects || []; v.costs = v.costs || []; v.projects.forEach(function (p) { if (p.status === "頓挫") p.status = "見送り"; if (p.addon === undefined && /カラビナ追加|追加費用/.test(p.item || "")) p.addon = true; }); return v; }
  var D = null, S = { filter: "open", sort: { k: "due", d: 1 }, csort: { k: "sales", d: -1 } };
  // クライアント名を「極美さん（CLUB Shin）」→「極美さん」のようにまとめる
  function who(p) { return String(p.client || "").split(/[（(]/)[0].trim() || "（未設定）"; }
  function sorter(key, dir, get) { return function (a, b) { var x = get(a, key), y = get(b, key); var ex = x == null || x === "", ey = y == null || y === ""; if (ex && ey) return 0; if (ex) return 1; if (ey) return -1; return (x < y ? -1 : x > y ? 1 : 0) * dir; }; }
  function pval(p, k) {
    if (k === "client") return who(p); if (k === "status") return STATUS.indexOf(p.status); if (k === "due") return p.due || ""; if (k === "amount") return p.amount;
    if (k === "inv") return p.invoicedAt || ""; if (k === "paid") return p.paidAt || ""; if (k === "cost") return pCost(p); if (k === "gross") return p.amount != null && live(p) ? p.amount - pCost(p) : null; return "";
  }
  function sth(k, label, cur, tag) { var on = cur.k === k; return "<th><button type='button' class='sortbtn" + (on ? " on" : "") + "' data-a='" + tag + "' data-k='" + k + "'>" + label + "<i>" + (on ? (cur.d > 0 ? "▲" : "▼") : "↕") + "</i></button></th>"; }

  function pCost(p) { return sum(p.costs || [], function (c) { return +c.amount || 0; }) + sum(D.costs.filter(function (c) { return c.project === p.id; }), function (c) { return +c.amount || 0; }); }
  function totals() {
    var ps = D.projects.filter(live), billed = ps.filter(function (p) { return p.invoicedAt; });
    var amt = sum(billed, function (p) { return +p.amount || 0; }), got = sum(ps.filter(function (p) { return p.paidAt; }), function (p) { return +p.amount || 0; });
    var cost = sum(ps, pCost) + sum(D.costs.filter(function (c) { return !c.project; }), function (c) { return +c.amount || 0; });
    var pipe = sum(ps.filter(function (p) { return !p.invoicedAt; }), function (p) { return +p.amount || 0; });
    var sales = sum(ps, function (p) { return +p.amount || 0; });
    return { sales: sales, billed: amt, paid: got, unpaid: amt - got, cost: cost, pipe: pipe, check: ps.filter(function (p) { return p.check; }).length + D.costs.filter(function (c) { return c.amount == null; }).length };
  }

  function tabs(sub) {
    var t = [["list", "#/", "案件"], ["clients", "#/clients", "クライアント別"], ["costs", "#/costs", "経費"]];
    return A.bar("goods", "GOODS LIST 収支表") + "<nav class='tabs'>" + t.map(function (x) { return "<a href='" + x[1] + "'" + (x[0] === sub ? " class='on'" : "") + ">" + x[2] + "</a>"; }).join("") + "</nav>" +
      (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "");
  }
  function viewList() {
    var t = totals(), list = D.projects.filter(function (p) { return S.filter === "all" || (S.filter === "lost" ? p.status === "見送り" : p.status !== "完了" && p.status !== "見送り"); }).slice().sort(sorter(S.sort.k, S.sort.d, pval));
    app.innerHTML = tabs("list") + "<section class='wrap'>" +
      "<div class='kpi'><div><p>売上</p><b>" + yen(t.sales) + "</b></div><div><p>経費（記録分）</p><b>" + yen(t.cost) + "</b></div><div class='hl'><p>粗利</p><b class='" + (t.sales - t.cost < 0 ? "neg" : "") + "'>" + yen(t.sales - t.cost) + "</b></div></div>" +
      (t.check ? "<p class='warnline'>金額が分からない項目が " + t.check + " 件あります（オレンジの「要確認」）。請求書やfreeeの金額を入れてください。</p>" : "") +
      "<div class='rtools'><select data-a='filter'><option value='open'" + (S.filter === "open" ? " selected" : "") + ">進行中だけ</option><option value='all'" + (S.filter === "all" ? " selected" : "") + ">すべて</option><option value='lost'" + (S.filter === "lost" ? " selected" : "") + ">見送った案件</option></select><button type='button' class='btn' data-a='new'>＋ 案件を追加</button></div>" +
      "<div class='tbl'><table class='gl'><tr>" + sth("client", "クライアント・商品", S.sort, "sort") + sth("status", "状態", S.sort, "sort") + sth("due", "納期", S.sort, "sort") + sth("amount", "売上（請求額）", S.sort, "sort") + sth("inv", "請求書", S.sort, "sort") + sth("paid", "入金", S.sort, "sort") + sth("cost", "経費", S.sort, "sort") + sth("gross", "粗利", S.sort, "sort") + "</tr>" +
      list.map(function (p) {
        var c = pCost(p), gross = p.amount != null && live(p) ? p.amount - c : null;
        return "<tr" + (live(p) ? "" : " class='lostrow'") + "><th><button type='button' class='linkbtn' data-a='edit' data-id='" + p.id + "'>" + esc(p.client) + "</button>" + (p.addon ? " <span class='tag' style='font-size:10px;padding:1px 6px;vertical-align:2px'>追加費用</span>" : "") + "<small>" + esc(p.item) + (p.qty ? "　" + p.qty + "個" + (p.unit ? " × " + yen(p.unit) : "") : "") + "</small>" + (p.check ? "<em class='chk2'>要確認：" + esc(p.check) + "</em>" : "") + "</th>" +
          "<td><span class='st st" + STATUS.indexOf(p.status) + "'>" + esc(p.status) + "</span>" + (p.status === "見積もり中" ? "<button type='button' class='lostbtn' data-a='lost' data-id='" + p.id + "'>見送りにする</button>" : p.status === "見送り" ? "<button type='button' class='lostbtn' data-a='revive' data-id='" + p.id + "'>見積もり中に戻す</button>" : "") + "</td><td>" + esc(p.due || "—") + "</td>" +
          "<td>" + (p.amount != null ? "<b>" + num(p.amount) + "</b>" : "<span class='muted'>未記録</span>") + "</td>" +
          "<td>" + (p.invoicedAt ? esc(p.invoice || "") + "<small>" + esc(p.invoicedAt) + "</small>" : "<span class='muted'>未請求</span>") + "</td>" +
          "<td>" + (p.paidAt ? "済<small>" + esc(p.paidAt) + "</small>" : p.invoicedAt ? "<button type='button' class='btn sm' data-a='paid' data-id='" + p.id + "'>入金済みにする</button>" : "—") + "</td>" +
          "<td>" + num(-c) + "</td><td>" + (gross != null ? num(gross) : "—") + "</td></tr>";
      }).join("") + "</table></div><p class='note'>案件名を押すと、金額・請求書・経費・メモを直せます。Discordの「GOODS LIST」の各クライアントのチャンネルと「請求書」チャンネルの内容から作っています。</p></section>";
  }
  function viewClients() {
    var m = {};
    D.projects.filter(live).forEach(function (p) {
      var k = who(p), r = m[k] || (m[k] = { name: k, n: 0, sales: 0, billed: 0, paid: 0, cost: 0, open: 0, last: "" });
      var a = +p.amount || 0, c = pCost(p); r.n++; r.sales += a; r.cost += c;
      if (p.invoicedAt) r.billed += a; if (p.paidAt) r.paid += a; if (p.status !== "完了" && p.status !== "納品済み") r.open++;
      var d = p.invoicedAt || p.due || ""; if (d > r.last) r.last = d;
    });
    var rows = Object.keys(m).map(function (k) { var r = m[k]; r.gross = r.sales - r.cost; return r; });
    var total = sum(rows, function (r) { return r.sales; }) || 1;
    rows.sort(sorter(S.csort.k, S.csort.d, function (r, k) { return k === "name" ? r.name : r[k]; }));
    app.innerHTML = tabs("clients") + "<section class='wrap'>" +
      "<div class='tbl'><table class='gl cl'><tr>" + sth("name", "クライアント", S.csort, "csort") + sth("n", "案件数", S.csort, "csort") + sth("sales", "売上", S.csort, "csort") + "<th>割合</th>" + sth("cost", "経費", S.csort, "csort") + sth("gross", "粗利", S.csort, "csort") + sth("open", "進行中", S.csort, "csort") + sth("last", "最新の請求・納期", S.csort, "csort") + "</tr>" +
      rows.map(function (r) {
        var pct = r.sales / total * 100;
        return "<tr><th>" + esc(r.name) + "</th><td>" + r.n + "件</td><td><b>" + num(r.sales) + "</b></td><td><span class='bar'><span style='width:" + pct.toFixed(1) + "%'></span></span><small>" + pct.toFixed(1) + "%</small></td><td>" + num(-r.cost) + "</td><td>" + num(r.gross) + "</td><td>" + (r.open ? r.open + "件" : "—") + "</td><td>" + esc(r.last || "—") + "</td></tr>";
      }).join("") +
      "<tr class='tot'><th>合計</th><td>" + sum(rows, function (r) { return r.n; }) + "件</td><td><b>" + num(sum(rows, function (r) { return r.sales; })) + "</b></td><td></td><td>" + num(-sum(rows, function (r) { return r.cost; })) + "</td><td>" + num(sum(rows, function (r) { return r.gross; })) + "</td><td></td><td></td></tr>" +
      "</table></div><p class='note'>見送った案件は入れていません。「極美さん（CLUB Shin）」のようなカッコ付きの名前は、カッコの前の名前でまとめています。列の見出しを押すと並べ替えられます。</p></section>";
  }
  function viewCosts() {
    var opts = function (sel) { return "<option value=''>— 案件未定</option>" + D.projects.map(function (p) { return "<option value='" + p.id + "'" + (p.id === sel ? " selected" : "") + ">" + esc(p.client + "：" + p.item).slice(0, 40) + "</option>"; }).join(""); };
    app.innerHTML = tabs("costs") + "<section class='wrap'><div class='half'><div class='hh'><h2>経費（工場への支払い・送料など）</h2></div><div class='tbl'><table class='gl'><tr><th>日付</th><th>内容</th><th>USD</th><th>円</th><th>案件</th><th></th></tr>" +
      D.costs.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (c) {
        return "<tr><td>" + esc(c.date) + "</td><th>" + esc(c.label) + "</th><td>" + (c.usd != null ? "$" + c.usd : "") + "</td>" +
          "<td><form data-f='cyen' data-id='" + c.id + "' class='inl'><input name='v' inputmode='numeric' value='" + (c.amount != null ? c.amount : "") + "' placeholder='円'><button class='ghost sm'>保存</button></form></td>" +
          "<td><select data-a='cproj' data-id='" + c.id + "'>" + opts(c.project) + "</select></td><td><button type='button' class='x' data-a='cdel' data-id='" + c.id + "'>×</button></td></tr>";
      }).join("") + "</table></div>" +
      "<form data-f='cadd' class='card addrow'><b>経費を追加</b><input type='date' name='date' required><input name='label' placeholder='内容（例：ヤマト送料 和希さん分）' required><input name='amount' inputmode='numeric' placeholder='円'><input name='usd' inputmode='decimal' placeholder='USD（任意）'><select name='project'>" + opts("") + "</select><button class='btn sm'>追加</button></form>" +
      "<p class='note'>Alibabaの支払いはメールの通知から入れています（ドル建て）。カードの請求額（円）が分かったら入れて、どの案件の分かを選んでください。</p></div></section>";
  }
  function form(p) {
    var isNew = !p; p = p || { client: "", item: "", qty: "", unit: "", amount: "", status: "見積もり中", due: "", invoice: "", invoicedAt: "", payDue: "", paidAt: "", costs: [], note: "", check: "" };
    A.openModal("<h2>" + (isNew ? "案件を追加" : esc(p.client)) + "</h2><form data-f='proj' data-id='" + (p.id || "") + "'>" +
      "<div class='g2'><label>クライアント<input name='client' value='" + esc(p.client) + "' required></label><label>状態<select name='status'>" + STATUS.map(function (s) { return "<option" + (s === p.status ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label></div>" +
      "<label>商品・内容<input name='item' value='" + esc(p.item) + "'></label>" +
      "<label class='chk' style='display:flex;gap:8px;align-items:center;margin:0 0 10px'><input type='checkbox' name='addon'" + (p.addon ? " checked" : "") + " style='width:auto'> 追加費用（元の案件への追加請求）</label>" +
      "<div class='g3'><label>個数<input name='qty' inputmode='numeric' value='" + esc(p.qty == null ? "" : p.qty) + "'></label><label>単価<input name='unit' inputmode='numeric' value='" + esc(p.unit == null ? "" : p.unit) + "'></label><label>売上（請求額）<input name='amount' inputmode='numeric' value='" + esc(p.amount == null ? "" : p.amount) + "' placeholder='個数×単価なら空でOK'></label></div>" +
      "<div class='g3'><label>納期<input type='date' name='due' value='" + esc(p.due) + "'></label><label>請求書番号<input name='invoice' value='" + esc(p.invoice) + "'></label><label>請求日<input name='invoicedAt' value='" + esc(p.invoicedAt) + "' placeholder='2026-11-16'></label></div>" +
      "<div class='g2'><label>支払期限<input name='payDue' value='" + esc(p.payDue) + "'></label><label>入金日<input name='paidAt' value='" + esc(p.paidAt) + "' placeholder='空＝未入金'></label></div>" +
      "<label>案件の経費（1行に「内容 金額」）<textarea name='costs' rows='3'>" + esc((p.costs || []).map(function (c) { return c.label + " " + (c.amount == null ? "" : c.amount); }).join("\n")) + "</textarea></label>" +
      "<label>メモ<textarea name='note' rows='3'>" + esc(p.note) + "</textarea></label>" +
      "<label>要確認（解決したら空に）<input name='check' value='" + esc(p.check) + "'></label>" +
      "<div class='mfoot'>" + (isNew ? "" : "<button type='button' class='danger' data-a='del' data-id='" + p.id + "'>削除</button>") + "<button type='button' class='ghost' onclick='ASV.closeModal()'>やめる</button><button type='submit' class='btn'>保存</button></div></form>", true);
  }

  function route() {
    if (!A.loggedIn()) return A.loginView(app, "GOODS LIST 収支表", route);
    if (!D) { app.innerHTML = "<p class='boot'>読み込み中…</p>"; return A.load(KEY).then(function (v) { var fresh = !v; D = init(v); if (fresh) return A.save(KEY, D); }).then(route, function () { app.innerHTML = "<p class='err'>" + esc(A.status.error) + "</p>"; }); }
    if (location.hash.indexOf("#/costs") === 0) viewCosts(); else if (location.hash.indexOf("#/clients") === 0) viewClients(); else viewList();
  }
  window.addEventListener("hashchange", route);
  function change(fn, msg) { return A.mutate(KEY, init, fn).then(function (v) { D = v; A.closeModal(); if (msg) A.toast(msg); route(); }, function () { A.toast(A.status.error); }); }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t || t.tagName === "SELECT") return;
    var a = t.getAttribute("data-a"), id = t.getAttribute("data-id");
    if (a === "sort" || a === "csort") { var st = a === "sort" ? S.sort : S.csort, k = t.getAttribute("data-k"); if (st.k === k) st.d = -st.d; else { st.k = k; st.d = (k === "client" || k === "name" || k === "status" || k === "due") ? 1 : -1; } route(); return; }
    if (a === "new") form(null);
    else if (a === "edit") form(D.projects.filter(function (p) { return p.id === id; })[0]);
    else if (a === "paid") change(function (v) { v.projects.forEach(function (p) { if (p.id === id) p.paidAt = new Date().toISOString().slice(0, 10); }); }, "入金済みにしました");
    else if (a === "lost") { if (!t.getAttribute("data-armed")) { t.setAttribute("data-armed", "1"); t.textContent = "見送りで確定（もう一度押す）"; return; } change(function (v) { v.projects.forEach(function (p) { if (p.id === id) { p.status = "見送り"; p.lostAt = new Date().toISOString().slice(0, 10); } }); }, "見送りにしました（売上から外れます）"); }
    else if (a === "revive") change(function (v) { v.projects.forEach(function (p) { if (p.id === id) { p.status = "見積もり中"; delete p.lostAt; } }); }, "見積もり中に戻しました");
    else if (a === "del") { if (!t.getAttribute("data-armed")) { t.setAttribute("data-armed", "1"); t.textContent = "本当に削除（もう一度押す）"; return; } change(function (v) { v.projects = v.projects.filter(function (p) { return p.id !== id; }); }, "削除しました"); }
    else if (a === "cdel") { if (!t.getAttribute("data-armed")) { t.setAttribute("data-armed", "1"); t.textContent = "削除？"; return; } change(function (v) { v.costs = v.costs.filter(function (c) { return c.id !== id; }); }, "削除しました"); }
  });
  document.addEventListener("change", function (e) {
    var t = e.target, a = t.getAttribute("data-a");
    if (a === "filter") { S.filter = t.value; route(); }
    if (a === "cproj") { var id = t.getAttribute("data-id"), val = t.value; change(function (v) { v.costs.forEach(function (c) { if (c.id === id) c.project = val; }); }, "案件を割り当てました"); }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target, k = f.getAttribute("data-f"); if (!k || k === "login") return; e.preventDefault();
    var n = function (x) { var s = String(x).trim(); return s === "" ? null : A.toInt(s); };
    if (k === "proj") {
      var id = f.getAttribute("data-id"), qty = n(f.qty.value), unit = n(f.unit.value), amt = n(f.amount.value);
      if (amt == null && qty != null && unit != null) amt = qty * unit;
      var costs = f.costs.value.split("\n").map(function (l) { l = l.trim(); if (!l) return null; var m = /^(.*?)[\s　]+([\-\d,]+)$/.exec(l); return m ? { id: A.newId(), label: m[1], amount: A.toInt(m[2]) } : { id: A.newId(), label: l, amount: null }; }).filter(Boolean);
      var rec = { client: f.client.value.trim(), item: f.item.value.trim(), qty: qty, unit: unit, amount: amt, status: f.status.value, due: f.due.value, invoice: f.invoice.value.trim(), invoicedAt: f.invoicedAt.value.trim(), payDue: f.payDue.value.trim(), paidAt: f.paidAt.value.trim(), costs: costs, note: f.note.value, addon: f.addon.checked, check: f.check.value.trim() };
      change(function (v) { if (id) v.projects.forEach(function (p) { if (p.id === id) Object.assign(p, rec); }); else v.projects.unshift(Object.assign({ id: A.newId() }, rec)); }, "保存しました");
    } else if (k === "cyen") { var cid = f.getAttribute("data-id"), val = n(f.v.value); change(function (v) { v.costs.forEach(function (c) { if (c.id === cid) c.amount = val; }); }, "保存しました"); }
    else if (k === "cadd") { var rec2 = { id: A.newId(), date: f.date.value, label: f.label.value.trim(), amount: n(f.amount.value), usd: f.usd.value ? +f.usd.value : null, project: f.project.value }; change(function (v) { v.costs.push(rec2); }, "追加しました"); }
  });
  document.addEventListener("DOMContentLoaded", route);
})();
