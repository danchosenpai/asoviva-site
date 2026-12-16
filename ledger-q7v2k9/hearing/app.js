/* =========================================================
   ASOVIVA Group. ボイトレ ヒアリングシートの回答一覧
   回答：Supabase のキー asv_hear_*（フォーム https://asoviva.online/voice-hearing-k4r8/ から送信）
   対応状況：キー asv_hearing_meta
   ========================================================= */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, app = document.getElementById("app");
  var META = "asv_hearing_meta", FORM = location.origin + "/voice-hearing-k4r8/";
  var LIST = [], M = { done: {}, memo: {} }, S = { show: "open" };
  var Q = [["contact", "ご連絡先"], ["worry", "現状の悩み"], ["learn", "一番学びたいこと・強化したいこと"], ["ideal", "理想のボーカル像"], ["genre", "よく歌うジャンル・好きなアーティスト"], ["easy", "歌いやすいアーティスト・曲名"], ["exp", "ボイトレ経験"], ["expDetail", "受講していた期間と内容"], ["memo", "備考"], ["data", "歌唱データ"]];
  function initM(v) { v = v && typeof v === "object" ? v : {}; v.done = v.done || {}; v.memo = v.memo || {}; return v; }
  function dt(s) { var d = new Date(s); return isNaN(d) ? "" : d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate() + " " + A.pad(d.getHours()) + ":" + A.pad(d.getMinutes()); }
  function val(r, k) {
    var v = r.value[k] || "";
    if (k === "exp" && r.value.expOther) v += "（" + r.value.expOther + "）";
    if (k === "data" && /^https?:\/\//i.test(v)) return "<a href='" + esc(v) + "' target='_blank' rel='noopener noreferrer'>" + esc(v) + "</a>";
    return v ? esc(v).replace(/\n/g, "<br>") : "<span class='z'>—</span>";
  }
  function view() {
    var open = LIST.filter(function (r) { return !M.done[r.key]; }), rows = S.show === "open" ? open : LIST;
    app.innerHTML = A.bar("hearing", "ヒアリングシート") + (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "") + "<section class='wrap'>" +
      "<div class='kpi'><div class='hl'><p>未対応</p><b>" + open.length + "件</b></div><div><p>回答の総数</p><b>" + LIST.length + "件</b></div><div><p>回答フォーム</p><b style='font-size:13px;font-weight:500;word-break:break-all'><a href='" + FORM + "' target='_blank' rel='noopener'>" + FORM.replace(/^https?:\/\//, "") + "</a> <button type='button' class='ghost' data-a='copy' style='margin-left:6px;padding:2px 10px;font-size:11px'>コピー</button></b></div></div>" +
      "<div class='tabs' style='padding-left:0;margin-bottom:16px'><a href='#' data-a='show' data-v='open'" + (S.show === "open" ? " class='on'" : "") + ">未対応（" + open.length + "）</a><a href='#' data-a='show' data-v='all'" + (S.show === "all" ? " class='on'" : "") + ">すべて（" + LIST.length + "）</a></div>" +
      (rows.length ? rows.map(function (r) {
        var d = !!M.done[r.key];
        return "<details class='hcard' style='margin-bottom:12px'" + (d ? "" : " open") + "><summary style='cursor:pointer;display:flex;gap:12px;align-items:baseline;flex-wrap:wrap'><b style='font-size:16px'>" + esc(r.value.name || "（名前なし）") + "</b><span class='muted small'>" + dt(r.value.at) + "</span>" + (d ? "<span class='tag'>対応済み</span>" : "<span class='tag inc'>未対応</span>") + "</summary>" +
          "<table class='mini' style='margin-top:12px;width:100%'>" + Q.map(function (q) { return "<tr><th style='text-align:left;vertical-align:top;width:34%;white-space:normal'>" + q[1] + "</th><td style='text-align:left;white-space:normal'>" + val(r, q[0]) + "</td></tr>"; }).join("") + "</table>" +
          "<p style='margin-top:12px'><textarea data-a='memo' data-k='" + r.key + "' placeholder='社内メモ（回答者には見えません）' style='width:100%;min-height:60px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit'>" + esc(M.memo[r.key] || "") + "</textarea></p>" +
          "<p style='margin-top:10px'><button type='button' class='btn' data-a='done' data-k='" + r.key + "'>" + (d ? "未対応に戻す" : "対応済みにする") + "</button></p></details>";
      }).join("") : "<p class='muted'>" + (S.show === "open" ? "未対応の回答はありません。" : "まだ回答はありません。") + "</p>") +
      "<p class='note'>回答フォームのリンクを受講希望の方に送ると、ここに回答が届きます。フォームは検索には出ません。</p></section>";
  }
  function load() {
    app.innerHTML = "<p class='boot'>読み込み中…</p>";
    Promise.all([A.loadPrefix("asv_hear_"), A.load(META).catch(function () { return null; })]).then(function (r) {
      LIST = (r[0] || []).filter(function (x) { return x.value && typeof x.value === "object"; }).sort(function (a, b) { return String(b.value.at).localeCompare(String(a.value.at)); });
      M = initM(r[1]); view();
    }).catch(function () { LIST = []; view(); });
  }
  function route() { if (!A.loggedIn()) return A.loginView(app, "ヒアリングシート", route); load(); }
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t) return;
    var a = t.getAttribute("data-a"), k = t.getAttribute("data-k");
    if (a === "show") { e.preventDefault(); S.show = t.getAttribute("data-v"); view(); }
    if (a === "copy") { (navigator.clipboard ? navigator.clipboard.writeText(FORM) : Promise.reject()).then(function () { A.toast("リンクをコピーしました"); }).catch(function () { A.toast(FORM); }); }
    if (a === "done") A.mutate(META, initM, function (m) { if (m.done[k]) delete m.done[k]; else m.done[k] = new Date().toISOString(); }).then(function (m) { M = m; view(); A.toast("保存しました"); }).catch(function () { A.toast("保存できませんでした"); });
  });
  document.addEventListener("change", function (e) {
    var t = e.target; if (!t.matches || !t.matches("textarea[data-a=memo]")) return;
    var k = t.getAttribute("data-k"), v = t.value.trim();
    A.mutate(META, initM, function (m) { if (v) m.memo[k] = v; else delete m.memo[k]; }).then(function (m) { M = m; A.toast("メモを保存しました"); }).catch(function () { A.toast("保存できませんでした"); });
  });
  document.addEventListener("DOMContentLoaded", route);
})();
