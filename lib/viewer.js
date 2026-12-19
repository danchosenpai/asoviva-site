/* 添付・デザイン案の拡大表示（タップで大きく表示 → 保存ボタン）
   FileViewer.open({ data: dataURL, name: ファイル名, type: MIMEタイプ })
   画像はそのまま、AI・PDF・EPS は AIView で絵にして表示する。保存は元のファイルのまま */
(function () {
  "use strict";
  var el;
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function close() { if (el) { el.remove(); el = null; document.removeEventListener("keydown", onKey); } }
  function onKey(e) { if (e.key === "Escape") close(); }
  // デザイン案はJPEGで保存されているので、元の名前が .svg などでも拡張子を .jpg にして保存する
  function fileName(f) { var n = f.name || "file"; return /^image\/jpeg/.test(f.type || "") && !/\.jpe?g$/i.test(n) ? n.replace(/\.[^.]+$/, "") + ".jpg" : n; }
  function save(f) { var a = document.createElement("a"); a.href = f.data; a.download = fileName(f); document.body.appendChild(a); a.click(); a.remove(); }
  function open(f) {
    close();
    el = document.createElement("div");
    el.setAttribute("role", "dialog"); el.setAttribute("aria-label", f.name || "ファイル");
    el.style.cssText = "position:fixed;inset:0;z-index:50;background:#0a0a0af5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px";
    var isImg = /^image\//.test(f.type || "");
    el.innerHTML = "<div data-v style='flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center'>" +
      (isImg ? "<img src='" + f.data + "' alt='" + esc(f.name) + "' style='max-width:100%;max-height:100%;object-fit:contain;border-radius:6px'>" : "<p style='color:#fff;font-size:13px'>表示しています…</p>") + "</div>" +
      "<p style='color:#fff;font-size:12px;opacity:.75;margin:0;word-break:break-all;text-align:center'>" + esc(f.name) + "</p>" +
      "<div style='display:flex;gap:10px'><button type='button' data-save style='padding:12px 26px;border:0;border-radius:8px;background:#fff;color:#111;font:inherit;font-weight:700'>保存</button>" +
      "<button type='button' data-close style='padding:12px 22px;border:1px solid #fff6;border-radius:8px;background:none;color:#fff;font:inherit'>閉じる</button></div>";
    el.addEventListener("click", function (e) { if (e.target.closest("[data-save]")) return save(f); if (e.target.closest("[data-close]") || e.target === el || e.target.hasAttribute("data-v")) close(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(el);
    if (!isImg) {
      var box = el.querySelector("[data-v]");
      if (window.AIView && AIView.canRender(f.name)) AIView.render(f.data, { max: 1600, name: f.name }).then(function (r) { box.innerHTML = "<img src='" + r.canvas.toDataURL("image/png") + "' alt='' style='max-width:100%;max-height:100%;object-fit:contain;background:#fff;border-radius:6px'>"; }).catch(function (x) { box.innerHTML = "<p style='color:#fff;font-size:13px'>" + esc((x && x.message) || "このファイルは表示できません。保存して開いてください") + "</p>"; });
      else box.innerHTML = "<p style='color:#fff;font-size:13px'>このファイルは表示できません。保存して開いてください</p>";
    }
  }
  window.FileViewer = { open: open, close: close };
})();
