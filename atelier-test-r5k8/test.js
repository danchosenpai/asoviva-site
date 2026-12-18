/* GOODS LIST Atelier テスト用ページ ― 画面の上の帯・テスト用の受信箱
   データはこのブラウザの中だけ。メールは送らず、右下の「受信箱」に届く */
(function () {
  "use strict";
  var FAKE = "https://atelier-test.invalid", ROOT = "/atelier-test-r5k8/";
  if (!("serviceWorker" in navigator)) { document.documentElement.innerHTML = "<p style='padding:40px'>このブラウザではテスト用ページを動かせません。ChromeかSafariの最新版で開いてください。</p>"; return; }
  // サービスワーカーが動くまでは、ページの読み込みを止めて動き出してから開き直す
  if (!navigator.serviceWorker.controller) {
    document.write("<style>body>*{display:none!important}</style>");
    navigator.serviceWorker.register(ROOT + "sw.js", { scope: ROOT }).then(function () { return navigator.serviceWorker.ready; }).then(function () { setTimeout(function () { location.reload(); }, 300); });
    return;
  }
  var css = ".tst-bar,.tst-box{touch-action:manipulation}.tst-bar{position:relative;z-index:1;background:#ffe14d;color:#222;font:700 12px/1.4 system-ui,sans-serif;padding:7px 12px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}" +
    ".tst-bar a,.tst-bar button{font:inherit;color:#222;background:#fff;border:1px solid #222;border-radius:4px;padding:3px 8px;text-decoration:none;cursor:pointer}" +
    ".tst-box{position:fixed;right:12px;bottom:12px;z-index:201;width:min(380px,calc(100vw - 24px));max-height:60vh;overflow:auto;background:#fff;border:2px solid #222;border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,.25);font:13px/1.6 system-ui,sans-serif;color:#222}" +
    ".tst-box[hidden]{display:none}.tst-box h4{margin:0;padding:10px 12px;border-bottom:1px solid #ddd;display:flex;justify-content:space-between;position:sticky;top:0;background:#fff}" +
    ".tst-m{padding:10px 12px;border-bottom:1px solid #eee}.tst-m b{display:block}.tst-m small{color:#777}.tst-m pre{white-space:pre-wrap;font:12px/1.6 system-ui,sans-serif;margin:6px 0 0;max-height:160px;overflow:auto}" +
    ".tst-code{font:700 22px/1 ui-monospace,monospace;letter-spacing:.15em;background:#ffe14d;padding:6px 10px;border-radius:4px;user-select:all;-webkit-user-select:all}.tst-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px}.tst-row button{font:600 12px system-ui,sans-serif;background:#fff;border:1px solid #222;border-radius:4px;padding:6px 10px;cursor:pointer;color:#222}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  function ui() {
    var bar = document.createElement("div"); bar.className = "tst-bar";
    bar.innerHTML = "<span>テスト用のページです（本物の注文・支払い・メールにはなりません）　入場パスワード：atelier</span><span style='display:flex;gap:6px;flex-wrap:wrap'><a href='" + ROOT + "order/'>注文ページ</a><a href='" + ROOT + "order/mypage/'>マイページ</a><a href='" + ROOT + "admin/order/'>管理画面</a><a href='" + ROOT + "admin/'>総合管理</a><button type='button' id='tstInbox'>受信箱 <span id='tstN'>0</span></button><button type='button' id='tstReset'>テストデータを消す</button></span>";
    document.body.insertBefore(bar, document.body.firstChild);
    var box = document.createElement("div"); box.className = "tst-box"; box.hidden = true; document.body.appendChild(box);
    var seen = -1, sig = "";
    var e = function (x) { return String(x || "").replace(/[&<>]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]; }); };
    // コピー：使えるときはクリップボード、だめなときは選択してコピー（スマホ・古いブラウザ向け）
    function copy(text) {
      var done = function () { toastT("コードをコピーしました：" + text); };
      if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done, function () { legacy(); });
      legacy();
      function legacy() { var t = document.createElement("textarea"); t.value = text; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;top:0;left:0;opacity:0"; document.body.appendChild(t); t.select(); t.setSelectionRange(0, 99); var ok = false; try { ok = document.execCommand("copy"); } catch (x) {} t.remove(); ok ? done() : toastT("コピーできませんでした。コードを長押しして選んでください"); }
    }
    var tt; function toastT(m) { var d = document.getElementById("tstToast"); if (!d) { d = document.createElement("div"); d.id = "tstToast"; d.style.cssText = "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:202;background:#222;color:#fff;font:600 13px system-ui,sans-serif;padding:9px 14px;border-radius:6px"; document.body.appendChild(d); } d.textContent = m; d.hidden = false; clearTimeout(tt); tt = setTimeout(function () { d.hidden = true; }, 2500); }
    box.addEventListener("click", function (ev) {
      var t = ev.target;
      if (t.id === "tstClose") { box.hidden = true; return; }
      var c = t.getAttribute && t.getAttribute("data-copy"); if (c) { copy(c); return; }
      var f = t.getAttribute && t.getAttribute("data-fill");
      if (f) { var inp = document.getElementById("cd") || document.querySelector("input[name=cd]"); if (inp) { inp.value = f; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.focus(); box.hidden = true; } else toastT("コードを入れる欄がこの画面にありません"); }
    });
    function load(open) {
      fetch(FAKE + "/_mails").then(function (r) { return r.json(); }).then(function (m) {
        document.getElementById("tstN").textContent = m.length;
        // ログインコードのメールが届いたときだけ自動で開く
        if (seen >= 0 && m.length > seen && /\d{6}/.test(m[0].subject || "")) open = true; seen = m.length;
        // 中身が変わったときだけ描き直す（スクロール位置・選択中の文字を保つ）
        var now = m.length + "|" + (m[0] ? m[0].at : "");
        if (now !== sig) {
          sig = now;
          box.innerHTML = "<h4>テスト用の受信箱（送ったはずのメール）<button type='button' id='tstClose'>閉じる</button></h4>" + (m.length ? m.map(function (x) {
            var c = /(\d{6})/.exec(x.subject || "");
            return "<div class='tst-m'><small>" + e((x.to || []).join(", ")) + "　" + e(new Date(x.at).toLocaleString("ja-JP")) + "</small><b>" + e(x.subject) + "</b>" +
              (c ? "<div class='tst-row'><span class='tst-code'>" + c[1] + "</span><button type='button' data-copy='" + c[1] + "'>コピー</button><button type='button' data-fill='" + c[1] + "'>入力欄に入れる</button></div>" : "") + "<pre>" + e(x.text) + "</pre></div>";
          }).join("") : "<p style='padding:12px;margin:0'>まだメールはありません</p>");
          if (open) box.scrollTop = 0;
        }
        if (open) box.hidden = false;
      }).catch(function () {});
    }
    document.getElementById("tstInbox").onclick = function () { box.hidden = !box.hidden; load(); };
    document.getElementById("tstReset").onclick = function () {
      if (!confirm("テストの注文・会員・メールをすべて消して、最初の状態に戻します。よろしいですか？")) return;
      fetch(FAKE + "/_reset").then(function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} location.href = ROOT + "order/"; });
    };
    load(); setInterval(load, 2500);
  }
  if (document.body) ui(); else document.addEventListener("DOMContentLoaded", ui);
})();
