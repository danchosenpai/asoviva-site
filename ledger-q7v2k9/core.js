/* ASOVIVA Group. 管理ページ ― 共通（保存場所・ログイン・ヘッダー・小道具） */
(function () {
  "use strict";
  var C = window.LEDGER_CONFIG;
  var REST = C.supabaseUrl + "/rest/v1/" + C.table;
  var HEAD = { "Content-Type": "application/json", apikey: C.anonKey, Authorization: "Bearer " + C.anonKey };
  var SKEY = "asv_ledger_session", SESSION_MS = 30 * 24 * 3600 * 1000;
  var A = window.ASV = {};
  A.C = C;
  A.esc = function (s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); };
  A.pad = function (n) { return (n < 10 ? "0" : "") + n; };
  A.yen = function (n) { n = Math.round(n || 0); return (n < 0 ? "-¥" : "¥") + Math.abs(n).toLocaleString("ja-JP"); };
  A.num = function (n) { n = Math.round(n || 0); return n === 0 ? "<span class='z'>0</span>" : (n < 0 ? "<span class='neg'>-" + Math.abs(n).toLocaleString("ja-JP") + "</span>" : n.toLocaleString("ja-JP")); };
  A.sum = function (a, f) { return a.reduce(function (x, y) { return x + (f ? f(y) : y); }, 0); };
  A.newId = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  A.ym = function (d) { d = d || new Date(); return d.getFullYear() + "-" + A.pad(d.getMonth() + 1); };
  A.shiftYm = function (k, n) { var p = k.split("-"); return A.ym(new Date(+p[0], +p[1] - 1 + n, 1)); };
  A.ymLabel = function (k) { var p = k.split("-"); return p[0] + "年" + (+p[1]) + "月"; };
  A.today = function () { var d = new Date(); return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate(); };
  A.toInt = function (v) { var n = parseInt(String(v == null ? "" : v).replace(/[^\d\-]/g, ""), 10); return isNaN(n) ? 0 : n; };

  var toastEl, modal;
  A.toast = function (m) { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(A.toast.t); A.toast.t = setTimeout(function () { toastEl.hidden = true; }, 2600); };
  A.openModal = function (h, wide) { modal.innerHTML = "<div class='mbox" + (wide ? " wide" : "") + "'>" + h + "</div>"; modal.hidden = false; var f = modal.querySelector("input,select,textarea"); if (f) f.focus(); };
  A.closeModal = function () { modal.hidden = true; modal.innerHTML = ""; };
  document.addEventListener("DOMContentLoaded", function () {
    toastEl = document.getElementById("toast"); modal = document.getElementById("modal");
    modal.addEventListener("click", function (e) { if (e.target === modal) A.closeModal(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) A.closeModal(); });
  });

  /* ---------- 保存場所 ---------- */
  A.status = { ok: null, error: "" };
  function req(url, opt, label, retry) {
    return fetch(url, opt).then(function (r) {
      if (!r.ok) throw new Error(label + "に失敗しました（" + r.status + "）");
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    }).then(function (d) { A.status.ok = true; A.status.error = ""; return d; }).catch(function (e) {
      if (retry > 0) return new Promise(function (res) { setTimeout(res, 700); }).then(function () { return req(url, opt, label, retry - 1); });
      A.status.ok = false; A.status.error = e.message || String(e); throw e;
    });
  }
  /* 注文データ（asv_order_* など）は公開の鍵では読めないため、サーバー関数 order-api 経由で読み書きする */
  var FN = C.supabaseUrl + "/functions/v1/order-api", TKEY = "asv_admin_token";
  var PRIV = /^asv_(order_|ofile_|opay_|opaid_|oproof_|oappr_|omsg_|ocoupon_)/;
  A.token = function () {
    try { var t = localStorage.getItem(TKEY) || "", p = JSON.parse(atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))); if (p.r === "admin" && p.exp > Date.now()) return t; } catch (e) {}
    return "";
  };
  A.setToken = function (t) { try { if (t) localStorage.setItem(TKEY, t); else localStorage.removeItem(TKEY); } catch (e) {} };
  A.api = function (action, body) {
    return fetch(FN, { method: "POST", headers: HEAD, body: JSON.stringify(Object.assign({ action: action, token: A.token() }, body || {})) }).then(function (r) {
      return r.text().then(function (t) {
        var j = {}; try { j = t ? JSON.parse(t) : {}; } catch (e) {}
        if (r.status === 404 && !j.error) { var n = new Error("nofn"); n.nofn = true; throw n; }
        if (!r.ok) { var x = new Error(j.error || "エラー（" + r.status + "）"); x.status = r.status; if (r.status === 401) A.setToken(""); throw x; }
        A.status.ok = true; A.status.error = ""; return j;
      });
    });
  };
  // サーバー関数がまだ反映されていないときは、これまでどおり直接読み書きする
  A.secure = A.api("ping").then(function (j) { A.mailReady = !!j.mail; return !!j.ok; }, function () { return false; });
  function viaFn(k, fn, rest) { return PRIV.test(k) ? A.secure.then(function (on) { return on ? fn().catch(function (e) { A.status.ok = false; A.status.error = e.message; throw e; }) : rest(); }) : rest(); }
  A.load = function (k) { return viaFn(k, function () { return A.api("kv_get", { key: k }).then(function (j) { return j.value == null ? null : j.value; }); }, function () { return loadRest(k); }); };
  A.loadPrefix = function (p) { return viaFn(p, function () { return A.api("kv_list", { prefix: p }).then(function (j) { return j.rows || []; }); }, function () { return prefixRest(p); }); };
  A.save = function (k, v) { return viaFn(k, function () { return A.api("kv_put", { key: k, value: v }); }, function () { return saveRest(k, v); }); };
  A.del = function (k) { return viaFn(k, function () { return A.api("kv_del", { key: k }); }, function () { return delRest(k); }); };
  // 管理者のログイン（登録済みのメールアドレスに届く6桁のコード）
  A.codeLogin = function (app, title, done) {
    app.innerHTML = "<div class='login'><b class='logo'>ASOVIVA Group.</b><h1>" + A.esc(title) + "</h1><p class='muted small' style='margin:0 0 12px'>注文データを守るため、管理用のメールアドレスに届くコードでログインします</p>" +
      "<form data-f='mail'><input type='email' name='em' placeholder='管理用のメールアドレス' aria-label='メールアドレス' autocomplete='email' autofocus required><p class='err' hidden></p><button type='submit' class='btn'>コードを送る</button></form>" +
      "<form data-f='code' hidden><input name='cd' inputmode='numeric' autocomplete='one-time-code' maxlength='6' placeholder='6桁のコード' aria-label='コード' required><p class='err' hidden></p><button type='submit' class='btn'>ログイン</button></form></div>";
    var fm = app.querySelector("[data-f=mail]"), fc = app.querySelector("[data-f=code]"), em = "";
    function err(f, m) { var e = f.querySelector(".err"); e.textContent = m; e.hidden = !m; }
    fm.addEventListener("submit", function (e) {
      e.preventDefault(); em = fm.em.value.trim(); err(fm, ""); fm.querySelector("button").disabled = true;
      A.api("otp_send", { email: em }).then(function () { fm.hidden = true; fc.hidden = false; fc.cd.focus(); }).catch(function (x) { err(fm, x.message); fm.querySelector("button").disabled = false; });
    });
    fc.addEventListener("submit", function (e) {
      e.preventDefault(); err(fc, "");
      A.api("otp_verify", { email: em, code: fc.cd.value }).then(function (j) {
        if (!j.admin) return err(fc, "このメールアドレスは管理者として登録されていません");
        A.setToken(j.token); done();
      }).catch(function (x) { err(fc, x.message); });
    });
  };
  function loadRest(k) { return req(REST + "?key=eq." + encodeURIComponent(k) + "&select=value", { headers: HEAD }, "読み込み", 2).then(function (r) { return r && r.length ? r[0].value : null; }); }
  function prefixRest(p) { return req(REST + "?key=like." + encodeURIComponent(p) + "*&select=key,value&order=key.desc&limit=500", { headers: HEAD }, "読み込み", 2).then(function (r) { return r || []; }); }
  function saveRest(k, v) { return req(REST, { method: "POST", headers: Object.assign({}, HEAD, { Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify({ key: k, value: v }) }, "保存", 1); }
  // 消す（消せない設定のときは中身を空にする）
  function delRest(k) { return req(REST + "?key=eq." + encodeURIComponent(k), { method: "DELETE", headers: HEAD }, "削除", 0).catch(function () { return saveRest(k, {}); }); }
  // 最新を読み直してから変更を当てて保存（ほかの端末の入力を消さない）
  A.mutate = function (k, init, fn) { return A.load(k).then(function (v) { v = init(v); fn(v); return A.save(k, v).then(function () { return v; }); }); };

  /* ---------- ログイン ---------- */
  A.loggedIn = function () { try { var x = JSON.parse(localStorage.getItem(SKEY) || "null"); if (x && x.exp > Date.now()) return true; } catch (e) {} return false; };
  A.setLogin = function (on) { try { if (on) localStorage.setItem(SKEY, JSON.stringify({ exp: Date.now() + SESSION_MS })); else localStorage.removeItem(SKEY); } catch (e) {} };
  A.loginView = function (app, title, done) {
    app.innerHTML = "<div class='login'><b class='logo'>ASOVIVA Group.</b><h1>" + A.esc(title) + "</h1><form data-f='login'><input type='password' name='pw' placeholder='パスワード' aria-label='パスワード' autofocus>" +
      "<p class='err' hidden>パスワードが正しくありません</p><button type='submit' class='btn'>入る</button></form></div>";
    app.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target;
      if (f.pw.value === C.password) { A.setLogin(true); done(); } else { f.querySelector(".err").hidden = false; f.pw.value = ""; }
    });
  };

  /* ---------- ヘッダー（部門の切り替え） ---------- */
  var ROOT = location.pathname.replace(/(store|video|music|goods|order|assets|chan32|hearing)\/[^/]*$/, "").replace(/[^/]*$/, "");
  A.SECTIONS = [["hub", "", "総合"], ["store", "store/", "ASOVIVA Store"], ["goods", "goods/", "GOODS LIST"], ["order", "order/", "小ロット注文"], ["video", "video/", "映像部門"], ["music", "music/", "音楽部門"], ["chan32", "chan32/", "ちゃんみつ"], ["assets", "assets/", "素材"], ["hearing", "hearing/", "ヒアリング"]];
  A.bar = function (active, sub) {
    return "<header class='bar'><a class='brand' href='" + ROOT + "'><b>ASOVIVA Group.</b></a>" +
      "<nav class='sect'>" + A.SECTIONS.map(function (s) { return "<a href='" + ROOT + s[1] + "'" + (s[0] === active ? " class='on'" : "") + ">" + s[2] + "</a>"; }).join("") + "</nav>" +
      "<button type='button' class='ghost' data-logout>ログアウト</button></header>";
  };
  document.addEventListener("click", function (e) { if (e.target.closest("[data-logout]")) { A.setLogin(false); A.setToken(""); location.reload(); } });
  A.root = ROOT;
})();
