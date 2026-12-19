/* =========================================================
   GOODS LIST Atelier スタッフ用ページ
   注文内容・添付・デザイン案・お客様とのメッセージを扱い、売上と分配（会社プール・優希・三井）・デザイン費を見られる。お客様のメール/住所/電話は出さない（サーバー側で外している）
   入るにはスタッフ用パスワード（管理画面「クーポン・入場」で設定）。読み書きはすべてサーバー関数 order-api の st_* で行う
   ========================================================= */
(function () {
  "use strict";
  var C = window.LEDGER_CONFIG, FN = C.supabaseUrl + "/functions/v1/order-api", TKEY = "asv_staff_token";
  var HEAD = { "Content-Type": "application/json", apikey: C.anonKey, Authorization: "Bearer " + C.anonKey };
  var app = document.getElementById("app"), toastEl = document.getElementById("toast");
  var S = { show: "open", year: String(new Date().getFullYear()), month: "" }, D = null;
  var B = "padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit";

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function toast(m) { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.hidden = true; }, 2600); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dt(s) { var d = new Date(s); return isNaN(d) ? "" : d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function token() { try { var t = localStorage.getItem(TKEY) || "", p = JSON.parse(atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))); if (p.exp > Date.now()) return t; } catch (e) {} return ""; }
  function setToken(t) { try { if (t) localStorage.setItem(TKEY, t); else localStorage.removeItem(TKEY); } catch (e) {} }
  function api(action, body) {
    return fetch(FN, { method: "POST", headers: HEAD, body: JSON.stringify(Object.assign({ action: action, token: token() }, body || {})) }).then(function (r) {
      return r.text().then(function (t) {
        var j = {}; try { j = t ? JSON.parse(t) : {}; } catch (e) {}
        if (!r.ok) { var x = new Error(j.error || "エラー（" + r.status + "）"); x.status = r.status; if (r.status === 401) setToken(""); throw x; }
        return j;
      });
    });
  }
  function st(k) { return (D.status || {})[k] || "新規"; }
  function isOpen(k) { var s = st(k); return s !== "完了" && s !== "キャンセル"; }
  function sfx(k) { return k.slice(10); }
  var PAID = ["入金確認", "デザイン中", "製作中", "発送済み", "完了"]; // 売上として数える状況（管理画面の経理と同じ）
  function yen(n) { n = Math.round(n || 0); return (n < 0 ? "-¥" : "¥") + Math.abs(n).toLocaleString("ja-JP"); }
  function counted(r) { return PAID.indexOf(st(r.key)) >= 0; }
  function jst(s) { return new Date(new Date(s).getTime() + 9 * 3600000).toISOString(); } // 日本時間の年月で数える
  // 売上と分配（管理画面の経理と同じ数え方。計算はサーバー側で order/acct.js と同じ式）
  function salesView(O) {
    var y = S.year, m = S.month, ys = O.map(function (r) { return jst(r.at).slice(0, 4); }).concat([String(new Date().getFullYear())]).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort().reverse();
    var rs = O.filter(function (r) { var t = jst(r.at); return counted(r) && t.slice(0, 4) === y && (!m || t.slice(5, 7) === m); });
    var T = { sales: 0, base: 0, pool: 0, yuki: 0, mitsui: 0, design: 0, cost: 0 }, est = 0; rs.forEach(function (r) { Object.keys(T).forEach(function (k) { T[k] += r.x[k]; }); if (r.x.estimated) est++; });
    var x0 = (O[0] && O[0].x) || (function (d) { return { pct: [d.sharePool, d.shareYuki, d.shareMitsui], costRatio: d.costRatio, designFee: d.designFee }; })(window.GLPricing.DEF), pc = x0.pct;
    var cell = function (l, v) { return "<div><p>" + l + "</p><b>" + yen(v) + "</b></div>"; };
    return "<div style='display:flex;gap:8px;margin:0 0 12px'><select data-a='year' style='" + B + "'>" + ys.map(function (v) { return "<option" + (v === y ? " selected" : "") + ">" + v + "</option>"; }).join("") + "</select>" +
      "<select data-a='month' style='" + B + "'><option value=''>1年分</option>" + ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map(function (v) { return "<option value='" + v + "'" + (v === m ? " selected" : "") + ">" + (+v) + "月</option>"; }).join("") + "</select></div>" +
      "<div class='kpi'>" + cell("売上（" + rs.length + "件）", T.sales) + "<div class='hl'><p>分配額</p><b>" + yen(T.base) + "</b></div>" + cell("会社プール " + pc[0] + "%", T.pool) + cell("優希 " + pc[1] + "%", T.yuki) + cell("三井 " + pc[2] + "%", T.mitsui) + cell("デザイン費", T.design) + cell("原価の立て替え（三井へ）", T.cost) + "</div>" +
      "<p class='muted small' style='margin:10px 0 18px'>入金確認以降の注文だけを、注文日で数えています（キャンセルは除く）。分配額＝売上（税別・値引き後）−決済手数料−原価−デザイン費（1個" + x0.designFee + "円）。原価は三井が立て替えて払っているので、分配とは別に三井へ返します。送料・消費税は売上に含めません。" +
      (est ? "<br><b>原価が未入力の注文が" + est + "件あり、見込み（サイトの原価の" + x0.costRatio + "%）で計算しています。</b>" : "") + "</p>";
  }
  function lineName(i) { return window.GLPricing ? window.GLPricing.lineName(i) : i.name; }

  /* ---------- 入口 ---------- */
  function loginView(msg) {
    app.innerHTML = "<div class='login'><b class='logo'>GOODS LIST Atelier</b><h1>スタッフ</h1><form data-f='login'><input type='password' name='pw' placeholder='スタッフ用パスワード' aria-label='スタッフ用パスワード' inputmode='numeric' autocomplete='current-password' autofocus>" +
      "<p class='err'" + (msg ? "" : " hidden") + ">" + esc(msg || "") + "</p><button type='submit' class='btn'>入る</button></form></div>";
  }

  /* ---------- 一覧 ---------- */
  function fileTile(f) { return "<a href='#' data-a='file' data-f='" + esc(f.key) + "' data-n='" + esc(f.name) + "' style='display:grid;place-items:center;width:72px;height:72px;border:1px solid var(--line);border-radius:6px;font-size:10px;overflow:hidden;text-align:center;text-decoration:none'>" + esc(String(f.name).slice(-14)) + "</a>"; }
  // 添付・デザイン案の小さい画像を自動で出す（読み込んだものは覚えておき、描き直しても取り直さない）
  var THUMB = {};
  function thumbs() {
    [].forEach.call(app.querySelectorAll("[data-a='file']"), function (t) {
      var k = t.getAttribute("data-f"), n = t.getAttribute("data-n") || "";
      var show = function (src) { if (src) t.innerHTML = "<img src='" + src + "' alt='' style='width:100%;height:100%;object-fit:cover'>"; };
      if (THUMB[k] !== undefined) return show(THUMB[k]);
      THUMB[k] = "";
      api("st_get", { key: k }).then(function (j) { return j.value; }).then(function (v) {
        if (!v) return;
        var src = v.thumb || (/^image\//.test(v.type || "") ? (v.data || v.url) : "");
        if (src) { THUMB[k] = src; return show(src); }
        if (window.AIView && AIView.isVector(n) && (v.data || v.url)) return AIView.render(v.data || v.url, { max: 300, name: n }).then(function (r) { THUMB[k] = r.canvas.toDataURL("image/png"); show(THUMB[k]); });
      }).catch(function () {});
    });
  }
  function view() {
    var O = D.orders.slice().sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    var rows = S.show === "open" ? O.filter(function (r) { return isOpen(r.key); }) : O, nOpen = O.filter(function (r) { return isOpen(r.key); }).length;
    var h = "<header class='bar'><span class='brand'><b>GOODS LIST Atelier</b>　<span class='muted small'>スタッフ</span></span><nav class='sect'></nav><button type='button' class='ghost' data-a='logout'>ログアウト</button></header><section class='wrap'>" +
      salesView(O) + "<div class='tabs' style='padding-left:0;margin-bottom:14px;font-size:13px'><a href='#' data-a='show' data-v='open'" + (S.show === "open" ? " class='on'" : "") + ">対応中（" + nOpen + "）</a><a href='#' data-a='show' data-v='all'" + (S.show === "all" ? " class='on'" : "") + ">すべて（" + O.length + "）</a></div>";
    if (!rows.length) h += "<p class='muted'>" + (S.show === "open" ? "対応中の注文はありません。" : "まだ注文はありません。") + "</p>";
    h += rows.map(card).join("");
    app.innerHTML = h + "</section>";
    [].forEach.call(app.querySelectorAll("[data-chatbox]"), function (b) { b.scrollTop = b.scrollHeight; });
    thumbs();
  }
  function card(r) {
    var k = r.key, s = st(k), m = D.msgs[sfx(k)] || [], pr = D.proof[k], ap = D.appr[sfx(k)], tr = D.track[k];
    if (ap && pr && ap.v !== pr.v) ap = null;
    var lastC = m.length && m[m.length - 1].f === "c";
    var h = "<details class='hcard' style='margin-bottom:12px' data-k='" + k + "'" + (S.opened === k ? " open" : "") + "><summary style='cursor:pointer;display:flex;gap:12px;align-items:baseline;flex-wrap:wrap'>" +
      "<b style='font-size:16px'>" + esc(r.name || "（名前なし）") + "</b><span class='muted small'>" + esc(r.no || "") + "　" + dt(r.at) + "</span><b>" + yen(r.x.sales) + "</b>" + r.items.map(function (i) { return "<span class='small'>" + esc(i.name) + "　" + i.qty + "個 × " + (i.unit == null ? "見積もり中" : yen(i.unit)) + "</span>"; }).join("") + "<span class='tag" + (s === "新規" ? " inc" : "") + "'>" + esc(s) + "</span>" +
      (ap ? (ap.ok ? "<span class='tag inc'>デザインOK</span>" : "<span class='tag' style='color:#b3261e'>修正のお願い</span>") : "") + (lastC ? "<span class='tag inc'>お客様からメッセージ</span>" : "") + "</summary>";
    h += "<table class='mini' style='margin-top:12px;width:100%'>" + [["所属", r.kumi], ["お受け取り希望日", r.due ? r.due.replace(/-/g, "/") : "未定"], ["用途", r.use], ["全体のご要望", r.memo]].map(function (x) { return "<tr><th style='text-align:left;width:30%;white-space:normal'>" + x[0] + "</th><td style='text-align:left;white-space:normal'>" + (x[1] ? esc(x[1]).replace(/\n/g, "<br>") : "<span class='z'>—</span>") + "</td></tr>"; }).join("") + "</table>";
    h += "<table class='mini' style='margin-top:12px;width:100%'><tr><th style='text-align:left'>アイテム</th><th>数量</th></tr>" + r.items.map(function (i) {
      return "<tr><td style='text-align:left;white-space:normal'><b>" + esc(lineName(i)) + "</b>" + (i.lead ? "<br><span class='muted small'>納期目安 " + esc(i.lead) + "</span>" : "") + (i.note ? "<br><span class='small'>ご要望：" + esc(i.note).replace(/\n/g, "<br>") + "</span>" : "") +
        (i.files.length ? "<div style='display:flex;gap:8px;flex-wrap:wrap;margin-top:8px'>" + i.files.map(fileTile).join("") + "</div>" : "") + "</td><td>" + i.qty + "</td></tr>";
    }).join("") + "</table>";
    // デザイン案
    h += "<div style='margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:8px'><p class='small' style='margin:0 0 8px'><b>デザイン案</b>" + (pr ? "　第" + pr.v + "版（" + dt(pr.at) + "）" : "　まだ送っていません") + "</p>";
    if (pr) {
      h += "<div style='display:flex;gap:8px;flex-wrap:wrap'>" + pr.files.map(fileTile).join("") + "</div>";
      if (pr.note) h += "<p class='small' style='margin:8px 0 0;white-space:pre-wrap'>添えたメッセージ：" + esc(pr.note) + "</p>";
      h += ap ? "<p class='small' style='margin:8px 0 0'>" + (ap.ok ? "<span class='tag inc'>お客様OK</span>" : "<span class='tag' style='color:#b3261e'>修正のお願い</span>") + "　" + dt(ap.at) + (ap.comment ? "<br>" + esc(ap.comment).replace(/\n/g, "<br>") : "") + "</p>" : "<p class='muted small' style='margin:8px 0 0'>お客様の返事待ち</p>";
    }
    h += "<div style='margin:10px 0 0;padding:10px;background:#f7f7f5;border-radius:6px'><p class='small' style='margin:0 0 6px'><b>" + (pr ? "新しい版を送る" : "デザイン案を送る") + "</b>（画像とメッセージがお客様のマイページに届き、メールでもお知らせします）</p>" +
      "<textarea data-pnote='" + k + "' placeholder='デザインについてのメッセージ（例：文字を金色にしました。背景は2案あります）' style='" + B + ";width:100%;min-height:60px'></textarea>" +
      "<p style='margin:6px 0 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center'><input type='file' accept='" + window.ImgConv.accept + "' multiple data-pfiles='" + k + "' style='width:auto;border:0;padding:0'><button type='button' class='btn' data-a='proof' data-k='" + k + "'>デザイン案を送る</button></p></div></div>";
    // メッセージ
    h += "<div style='margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:8px'><p class='small' style='margin:0 0 8px'><b>メッセージ</b>（お客様のマイページに表示され、メールでもお知らせします）</p>" +
      "<div data-chatbox style='max-height:320px;overflow:auto;display:flex;flex-direction:column;gap:6px;margin-bottom:8px'>" + (m.length ? m.map(function (x) { return "<div style='align-self:" + (x.f === "a" ? "flex-end" : "flex-start") + ";max-width:80%;padding:8px 10px;border-radius:8px;background:" + (x.f === "a" ? "#111;color:#fff" : "#f1f1ef") + ";white-space:pre-wrap;font-size:13px'>" + esc(x.t) + "<div style='font-size:10px;opacity:.6;margin-top:2px'>" + (x.f === "a" ? "こちら" : "お客様") + "　" + dt(x.at) + "</div></div>"; }).join("") : "<p class='muted small' style='margin:0'>まだメッセージはありません</p>") + "</div>" +
      "<p style='display:flex;gap:8px;margin:0'><textarea data-msg='" + k + "' placeholder='お客様へのメッセージ' style='flex:1;min-height:44px;" + B + "'></textarea><button type='button' class='btn' data-a='msg' data-k='" + k + "'>送る</button></p></div>";
    // 状況
    var opts = D.statuses.indexOf(s) < 0 ? [s].concat(D.statuses) : D.statuses;
    h += "<p style='margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center'><span class='small'>状況</span><select data-a='status' data-k='" + k + "' style='" + B + "'>" + opts.map(function (x) { return "<option" + (x === s ? " selected" : "") + (D.statuses.indexOf(x) < 0 ? " disabled" : "") + ">" + esc(x) + "</option>"; }).join("") + "</select>" +
      (tr && tr.no ? "<span class='muted small'>配送：" + esc(tr.carrier) + " " + esc(tr.no) + "</span>" : "") + "</p>";
    return h + "</details>";
  }

  /* ---------- 画像（デザイン案は縮小してJPEGにする） ---------- */
  var jpeg = window.ImgConv.toJpeg; // PNG・JPG・SVG・AI・PDF → JPEG（/lib/imgconv.js）

  function load() {
    if (!token()) return loginView();
    app.innerHTML = "<p class='boot'>読み込み中…</p>";
    api("st_data").then(function (j) { D = j; view(); }).catch(function (x) { if (x.status === 401) return loginView(); app.innerHTML = "<p class='boot'>" + esc(x.message) + "</p>"; });
  }

  document.addEventListener("submit", function (e) {
    var f = e.target; if (f.getAttribute("data-f") !== "login") return; e.preventDefault();
    var b = f.querySelector("button"); b.disabled = true;
    api("staff_login", { password: f.pw.value }).then(function (j) { setToken(j.token); load(); }).catch(function (x) { loginView(x.message); });
  });
  document.addEventListener("toggle", function (e) { var d = e.target; if (d.tagName === "DETAILS" && d.open) S.opened = d.getAttribute("data-k"); }, true);
  document.addEventListener("change", function (e) {
    var t = e.target; if (t.getAttribute("data-a") === "year") { S.year = t.value; return view(); }
    if (t.getAttribute("data-a") === "month") { S.month = t.value; return view(); }
    if (t.getAttribute("data-a") !== "status") return;
    var k = t.getAttribute("data-k"), v = t.value; t.disabled = true;
    api("st_status", { order: k, status: v }).then(function () { D.status[k] = v; S.opened = k; view(); toast("状況を「" + v + "」にしました"); }).catch(function (x) { t.disabled = false; toast(x.message); });
  });
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t) return;
    var a = t.getAttribute("data-a"), k = t.getAttribute("data-k");
    if (a === "logout") { setToken(""); loginView(); }
    if (a === "show") { e.preventDefault(); S.show = t.getAttribute("data-v"); view(); }
    if (a === "file") {
      e.preventDefault(); var fk = t.getAttribute("data-f");
      if (t.dataset.url) return window.FileViewer.open({ data: t.dataset.url, name: t.getAttribute("data-n"), type: t.dataset.type });
      t.textContent = "読み込み中…";
      api("st_get", { key: fk }).then(function (j) {
        var v = j.value; if (!v) throw 0;
        if (v.data) return v;
        if (v.url) return fetch(v.url).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) { return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { v.data = fr.result; res(v); }; fr.readAsDataURL(b); }); });
        if (v.archived && v.thumb) { toast("原本は保管庫にあります（納品から半年たったため）。縮小版を表示します"); v.data = v.thumb; v.type = "image/jpeg"; return v; }
        throw 0;
      }).then(function (v) {
        t.dataset.url = v.data; t.dataset.type = v.type || ""; t.innerHTML = /^image\//.test(v.type) ? "<img src='" + v.data + "' alt='' style='width:100%;height:100%;object-fit:cover'>" : esc(v.name.slice(-14)); window.FileViewer.open({ data: v.data, name: v.name, type: v.type });
        if (!/^image\//.test(v.type) && window.AIView && AIView.isVector(v.name)) AIView.render(v.data, { max: 300, name: v.name }).then(function (r) { t.innerHTML = "<img src='" + r.canvas.toDataURL("image/png") + "' alt='' style='width:100%;height:100%;object-fit:contain;background:#fff'>"; }).catch(function () {});
      }).catch(function () { t.textContent = "読み込めません"; });
    }
    if (a === "proof") {
      var inp = app.querySelector("[data-pfiles='" + k + "']"), files = inp ? [].slice.call(inp.files, 0, 10) : [];
      if (!files.length) return toast("デザイン案の画像を選んでください");
      var cur = D.proof[k], ver = cur ? cur.v + 1 : 1, base = "asv_oproof_" + sfx(k) + "_" + ver + "_", note = ((app.querySelector("[data-pnote='" + k + "']") || {}).value || "").trim();
      t.disabled = true; toast("デザイン案を送っています…");
      files.reduce(function (p, f, n) {
        return p.then(function (list) { return Promise.all([jpeg(f, 2000, 0.88), jpeg(f, 600, 0.8)]).then(function (u) { var key = base + (n + 1); return api("st_proof_file", { order: k, key: key, name: f.name, data: u[0], thumb: u[1] }).then(function () { return list.concat([{ key: key, name: f.name }]); }); }); });
      }, Promise.resolve([]))
        .then(function (list) { return api("st_proof", { order: k, v: ver, files: list, note: note }); })
        .then(function (j) { D.proof[k] = j.proof; D.msgs[sfx(k)] = j.m; S.opened = k; view(); toast("第" + ver + "版を送り、お客様にお知らせしました"); })
        .catch(function (x) { t.disabled = false; toast(x.message || "デザイン案を送れませんでした"); });
    }
    if (a === "msg") {
      var ta = app.querySelector("[data-msg='" + k + "']"), txt = ta ? ta.value.trim() : "";
      if (!txt) return toast("メッセージを入力してください");
      t.disabled = true; api("st_msg", { order: k, text: txt }).then(function (j) { D.msgs[sfx(k)] = j.m; S.opened = k; view(); toast("送りました"); }).catch(function (x) { t.disabled = false; toast(x.message); });
    }
  });
  load();
})();
