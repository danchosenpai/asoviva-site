/* =========================================================
   ASOVIVA Group. 素材（ロゴやデザインのデータ置き場）
   AI・EPS・PDF・SVG・PNG・JPGを上げると、スマホでも絵として見られる。元データとPNGで保存できる。
   保存場所：Supabase　情報 asv_asset_<id>／見本の画像 asv_assetpv_<id>／元データ asv_assetf_<id>
   表示の部品：/lib/aiview/aiview.js
   ========================================================= */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, app = document.getElementById("app");
  var MAX_MB = 25;
  var S = { tag: "", q: "", bg: "check" }, LIST = [], PV = {}, BUSY = 0;

  function size(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB"; }
  function ext(n) { return (String(n).split(".").pop() || "").toUpperCase(); }
  function dt(s) { var d = new Date(s); return isNaN(d) ? "" : d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate(); }
  function tags() { var m = {}; LIST.forEach(function (r) { if (r.value.tag) m[r.value.tag] = (m[r.value.tag] || 0) + 1; }); return Object.keys(m).sort(); }
  function bgStyle(bg) { return bg === "white" ? "background:#fff" : bg === "black" ? "background:#111" : "background-color:#fff;background-image:linear-gradient(45deg,#e6e6e6 25%,transparent 25%,transparent 75%,#e6e6e6 75%),linear-gradient(45deg,#e6e6e6 25%,transparent 25%,transparent 75%,#e6e6e6 75%);background-size:16px 16px;background-position:0 0,8px 8px"; }
  function dataURL(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = rej; r.readAsDataURL(blob); }); }
  function pvURL(canvas) { var u = canvas.toDataURL("image/webp", 0.9); return u.indexOf("data:image/webp") === 0 ? u : canvas.toDataURL("image/png"); }

  function view() {
    var tg = tags(), q = S.q.trim().toLowerCase();
    var rows = LIST.filter(function (r) { return (!S.tag || r.value.tag === S.tag) && (!q || (r.value.name + " " + (r.value.tag || "")).toLowerCase().indexOf(q) >= 0); });
    app.innerHTML = A.bar("assets", "素材") + (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "") + "<section class='wrap'>" +
      "<label class='asv-drop' id='drop'><input type='file' id='up' multiple accept='.ai,.eps,.ps,.pdf,.svg,.png,.jpg,.jpeg,.webp,.gif' style='display:none'>" +
      "<b>ファイルを選ぶ、またはここにドロップ</b><span>AI・EPS・PDF・SVG・PNG・JPG（1つ" + MAX_MB + "MBまで）。上げるとスマホでも中身が見られます</span>" +
      "<span class='asv-tagin'>分類：<input id='newtag' list='taglist' placeholder='例：御結び、GOODS LIST' value='" + esc(S.tag) + "'></span></label>" +
      "<datalist id='taglist'>" + tg.map(function (t) { return "<option value='" + esc(t) + "'>"; }).join("") + "</datalist>" +
      (BUSY ? "<p class='muted small' style='margin:8px 0'>アップロード中… 残り " + BUSY + " 件</p>" : "") +
      "<div class='asv-tools'><div class='asv-chips'><button type='button' data-a='tag' data-v=''" + (!S.tag ? " class='on'" : "") + ">すべて（" + LIST.length + "）</button>" +
      tg.map(function (t) { var n = LIST.filter(function (r) { return r.value.tag === t; }).length; return "<button type='button' data-a='tag' data-v='" + esc(t) + "'" + (S.tag === t ? " class='on'" : "") + ">" + esc(t) + "（" + n + "）</button>"; }).join("") +
      "</div><input type='search' id='q' placeholder='名前で探す' value='" + esc(S.q) + "'></div>" +
      (rows.length ? "<div class='asv-grid'>" + rows.map(function (r) {
        var v = r.value, id = r.key.slice(10);
        return "<button type='button' class='asv-card' data-a='open' data-id='" + id + "'><span class='asv-pv' style='" + bgStyle("check") + "'>" +
          (PV[id] ? "<img src='" + PV[id] + "' alt=''>" : "<i>" + esc(ext(v.name)) + "</i>") + "</span>" +
          "<span class='asv-n'>" + esc(v.name) + "</span><span class='asv-m'>" + esc(ext(v.name)) + "・" + size(v.size || 0) + (v.tag ? "・" + esc(v.tag) : "") + "</span></button>";
      }).join("") + "</div>" : "<p class='muted' style='margin-top:20px'>" + (LIST.length ? "当てはまる素材がありません。" : "まだ素材がありません。上からファイルを追加してください。") + "</p>") +
      "<p class='note'>AIファイルは、Illustratorで「PDF互換ファイルを作成」にチェックを入れて保存したものが表示できます（初期設定はチェックあり）。</p></section>";
  }

  function openItem(id) {
    var r = LIST.filter(function (x) { return x.key === "asv_asset_" + id; })[0]; if (!r) return;
    var v = r.value;
    A.openModal("<div class='asv-modal'><div class='asv-big' id='big' style='" + bgStyle(S.bg) + "'>" + (PV[id] ? "<img id='bigimg' src='" + PV[id] + "' alt=''>" : "<p class='muted'>読み込み中…</p>") + "</div>" +
      "<div class='asv-side'><h2 style='word-break:break-all'>" + esc(v.name) + "</h2><p class='muted small'>" + esc(ext(v.name)) + "・" + size(v.size || 0) + "・" + dt(v.at) + (v.w ? "・" + Math.round(v.w) + "×" + Math.round(v.h) + "pt" : "") + "</p>" +
      "<p class='small' style='margin:12px 0 4px'>背景</p><div class='asv-seg'>" + [["check", "透明"], ["white", "白"], ["black", "黒"]].map(function (b) { return "<button type='button' data-a='bg' data-v='" + b[0] + "'" + (S.bg === b[0] ? " class='on'" : "") + ">" + b[1] + "</button>"; }).join("") + "</div>" +
      "<div class='asv-acts'><button type='button' class='btn' data-a='dl' data-id='" + id + "'>元データを保存（" + esc(ext(v.name)) + "）</button><button type='button' class='ghost' data-a='png' data-id='" + id + "'>PNGで保存（2048px）</button></div>" +
      "<form data-f='meta' data-id='" + id + "' style='margin-top:16px'><label class='small'>名前<input name='name' value='" + esc(v.name) + "' style='width:100%;padding:8px;border:1px solid var(--line);border-radius:6px;font:inherit'></label>" +
      "<label class='small' style='display:block;margin-top:8px'>分類<input name='tag' list='taglist2' value='" + esc(v.tag || "") + "' style='width:100%;padding:8px;border:1px solid var(--line);border-radius:6px;font:inherit'></label><datalist id='taglist2'>" + tags().map(function (t) { return "<option value='" + esc(t) + "'>"; }).join("") + "</datalist>" +
      "<div style='display:flex;gap:8px;justify-content:space-between;margin-top:12px'><button type='button' class='ghost danger' data-a='del' data-id='" + id + "'>削除</button><span><button type='button' class='ghost' data-a='close'>閉じる</button> <button type='submit' class='btn'>保存</button></span></div></form></div></div>", true);
  }

  function getFile(id) { return A.load("asv_assetf_" + id).then(function (f) { if (!f || !f.data) throw new Error("元データが見つかりません"); return f; }); }
  function download(url, name) { var a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }

  function upload(files) {
    var tag = (document.getElementById("newtag") || {}).value || S.tag || "";
    tag = String(tag).trim();
    var list = [].slice.call(files);
    list.forEach(function (file) {
      if (file.size > MAX_MB * 1048576) { A.toast(file.name + " は" + MAX_MB + "MBを超えています"); return; }
      BUSY++; view();
      var id = A.newId(), meta;
      AIView.render(file, { max: 1200 }).then(function (r) {
        var pv = pvURL(r.canvas);
        meta = { name: file.name, size: file.size, type: file.type || "", tag: tag, at: new Date().toISOString(), kind: r.kind, w: r.width, h: r.height };
        return dataURL(file).then(function (d) {
          return A.save("asv_assetf_" + id, { name: file.name, type: file.type || "application/octet-stream", data: d });
        }).then(function () { return A.save("asv_assetpv_" + id, { data: pv }); })
          .then(function () { return A.save("asv_asset_" + id, meta); })
          .then(function () { PV[id] = pv; LIST.unshift({ key: "asv_asset_" + id, value: meta }); A.toast(file.name + " を追加しました"); });
      }).catch(function (e) { A.toast(file.name + "：" + (e && e.message || "追加できませんでした")); })
        .then(function () { BUSY--; view(); });
    });
  }

  function load() {
    app.innerHTML = "<p class='boot'>読み込み中…</p>";
    Promise.all([A.loadPrefix("asv_asset_"), A.loadPrefix("asv_assetpv_")].map(function (p) { return p.catch(function () { return []; }); })).then(function (r) {
      LIST = (r[0] || []).filter(function (x) { return x.value && x.value.name; }).sort(function (a, b) { return String(b.value.at).localeCompare(String(a.value.at)); });
      PV = {}; (r[1] || []).forEach(function (x) { if (x.value && x.value.data) PV[x.key.slice(12)] = x.value.data; });
      view();
    });
  }
  function route() { if (!A.loggedIn()) return A.loginView(app, "素材", route); load(); }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t) return;
    var a = t.getAttribute("data-a"), id = t.getAttribute("data-id");
    if (a === "tag") { S.tag = t.getAttribute("data-v"); view(); }
    if (a === "open") openItem(id);
    if (a === "close") A.closeModal();
    if (a === "bg") { S.bg = t.getAttribute("data-v"); var big = document.getElementById("big"); if (big) big.setAttribute("style", bgStyle(S.bg)); [].forEach.call(t.parentNode.children, function (b) { b.classList.toggle("on", b === t); }); }
    if (a === "dl") { t.disabled = true; t.textContent = "準備中…"; getFile(id).then(function (f) { download(f.data, f.name); }).catch(function (x) { A.toast(x.message); }).then(function () { t.disabled = false; t.textContent = "元データを保存"; }); }
    if (a === "png") {
      t.disabled = true; t.textContent = "書き出し中…";
      getFile(id).then(function (f) { return AIView.render(f.data, { max: 2048, name: f.name }).then(function (r) { download(r.canvas.toDataURL("image/png"), f.name.replace(/\.[^.]+$/, "") + "_2048.png"); }); })
        .catch(function (x) { A.toast(x.message); }).then(function () { t.disabled = false; t.textContent = "PNGで保存（2048px）"; });
    }
    if (a === "del") {
      if (!t.getAttribute("data-armed")) { t.setAttribute("data-armed", "1"); t.textContent = "本当に削除（もう一度押す）"; return; }
      Promise.all([A.del("asv_asset_" + id), A.del("asv_assetpv_" + id), A.del("asv_assetf_" + id)]).then(function () {
        LIST = LIST.filter(function (x) { return x.key !== "asv_asset_" + id; }); delete PV[id]; A.closeModal(); view(); A.toast("削除しました");
      }).catch(function () { A.toast("削除できませんでした"); });
    }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target; if (f.getAttribute("data-f") !== "meta") return; e.preventDefault();
    var id = f.getAttribute("data-id"), r = LIST.filter(function (x) { return x.key === "asv_asset_" + id; })[0];
    var v = Object.assign({}, r.value, { name: f.name.value.trim() || r.value.name, tag: f.tag.value.trim() });
    A.save("asv_asset_" + id, v).then(function () { r.value = v; A.closeModal(); view(); A.toast("保存しました"); }).catch(function () { A.toast("保存できませんでした"); });
  });
  document.addEventListener("change", function (e) { if (e.target.id === "up") { upload(e.target.files); e.target.value = ""; } });
  document.addEventListener("input", function (e) { if (e.target.id === "q") { S.q = e.target.value; var p = e.target.selectionStart; view(); var q = document.getElementById("q"); q.focus(); q.setSelectionRange(p, p); } });
  document.addEventListener("dragover", function (e) { var d = e.target.closest && e.target.closest("#drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
  document.addEventListener("dragleave", function (e) { var d = e.target.closest && e.target.closest("#drop"); if (d) d.classList.remove("over"); });
  document.addEventListener("drop", function (e) { var d = e.target.closest && e.target.closest("#drop"); if (d) { e.preventDefault(); d.classList.remove("over"); upload(e.dataTransfer.files); } });
  document.addEventListener("DOMContentLoaded", route);
})();
