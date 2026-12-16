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
  A.load = function (k) { return req(REST + "?key=eq." + encodeURIComponent(k) + "&select=value", { headers: HEAD }, "読み込み", 2).then(function (r) { return r && r.length ? r[0].value : null; }); };
  A.loadPrefix = function (p) { return req(REST + "?key=like." + encodeURIComponent(p) + "*&select=key,value&order=key.desc&limit=500", { headers: HEAD }, "読み込み", 2).then(function (r) { return r || []; }); };
  A.save = function (k, v) { return req(REST, { method: "POST", headers: Object.assign({}, HEAD, { Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify({ key: k, value: v }) }, "保存", 1); };
  // 消す（消せない設定のときは中身を空にする）
  A.del = function (k) { return req(REST + "?key=eq." + encodeURIComponent(k), { method: "DELETE", headers: HEAD }, "削除", 0).catch(function () { return A.save(k, {}); }); };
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
  document.addEventListener("click", function (e) { if (e.target.closest("[data-logout]")) { A.setLogin(false); location.reload(); } });
  A.root = ROOT;
})();
