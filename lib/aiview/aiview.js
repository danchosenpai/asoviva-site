/* =========================================================
   AIView ― Illustrator（AI）・EPS・PDF・画像をブラウザだけで絵にする部品
   ・AI / PDF：PDF.js（pdf.min.js）で1ページ目を描く（AIは「PDF互換ファイルを作成」で保存されたもの）
   ・EPS / PostScript：Ghostscript（gs.wasm）で透過PNGにする（EPSのときだけ読み込む）
   ・PNG / JPG / WebP / SVG：そのまま描く
   使い方：AIView.render(File | Blob | dataURL, { max: 1600 }).then(r => r.canvas)
   ライセンス：PDF.js（Apache-2.0）、Ghostscript（AGPL-3.0。ソース：https://github.com/jsscheller/ghostscript-wasm）
   ========================================================= */
(function () {
  "use strict";
  var BASE = (document.currentScript && document.currentScript.src || "").replace(/[^/]*$/, "");
  var pdfP = null, gsScriptP = null;

  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = src; s.async = true;
      s.onload = res; s.onerror = function () { rej(new Error("表示用の部品を読み込めませんでした")); };
      document.head.appendChild(s);
    });
  }
  function pdfLib() {
    return pdfP || (pdfP = loadScript(BASE + "pdf.min.js").then(function () {
      var L = window.pdfjsLib; L.GlobalWorkerOptions.workerSrc = BASE + "pdf.worker.min.js"; return L;
    }));
  }
  function gsFactory() {
    return gsScriptP || (gsScriptP = (function () {
      var prev = window.Module;
      return loadScript(BASE + "gs.js").then(function () { var f = window.Module; window.Module = prev; return f; });
    })());
  }

  function toBytes(input) {
    if (typeof input === "string") { // dataURL
      var b = atob(input.split(",")[1] || ""), u = new Uint8Array(b.length);
      for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
      return Promise.resolve(u);
    }
    if (input instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(input));
    if (input instanceof Uint8Array) return Promise.resolve(input);
    return input.arrayBuffer().then(function (a) { return new Uint8Array(a); });
  }
  function head(u, n) { var s = ""; for (var i = 0; i < Math.min(n, u.length); i++) s += String.fromCharCode(u[i]); return s; }

  // 中身から種類を見分ける（拡張子よりも確実）
  function kindOf(u, name) {
    var h = head(u, 1024), ext = String(name || "").toLowerCase().split(".").pop();
    if (h.indexOf("%PDF") >= 0 && h.indexOf("%PDF") < 1024) return "pdf";
    if (u[0] === 0xC5 && u[1] === 0xD0 && u[2] === 0xD3 && u[3] === 0xC6) return "eps"; // 画像付きEPS
    if (h.slice(0, 4) === "%!PS") return "eps";
    if (/^\s*<(\?xml|svg)/i.test(h) || ext === "svg") return "svg";
    if (u[0] === 0x89 && h.slice(1, 4) === "PNG") return "img";
    if (u[0] === 0xFF && u[1] === 0xD8) return "img";
    if (h.slice(0, 4) === "RIFF" && h.slice(8, 12) === "WEBP") return "img";
    if (h.slice(0, 6) === "GIF87a" || h.slice(0, 6) === "GIF89a") return "img";
    if (ext === "ai") return "ai-old";
    if (ext === "psd") return "psd";
    return "unknown";
  }
  function canvasOf(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function fit(w, h, max) { var s = Math.min(1, max / Math.max(w, h)); return { w: w * s, h: h * s, s: s }; }
  function drawBitmap(src, w, h, max) {
    var f = fit(w, h, max), c = canvasOf(f.w, f.h);
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height); return c;
  }
  function imgFromBlob(blob) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(blob), im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); res(im); };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error("画像を読み込めませんでした")); };
      im.src = url;
    });
  }

  function renderPdf(u, max, pageNo) {
    return pdfLib().then(function (L) {
      return L.getDocument({ data: u, isEvalSupported: false }).promise;
    }).then(function (doc) {
      return doc.getPage(Math.min(pageNo || 1, doc.numPages)).then(function (page) {
        var v1 = page.getViewport({ scale: 1 }), scale = max / Math.max(v1.width, v1.height); // ベクターなので拡大してもきれい
        var vp = page.getViewport({ scale: scale }), c = canvasOf(vp.width, vp.height);
        return page.render({ canvasContext: c.getContext("2d"), viewport: vp, background: "rgba(0,0,0,0)" }).promise.then(function () {
          var r = { canvas: c, kind: "pdf", pages: doc.numPages, width: v1.width, height: v1.height };
          doc.destroy(); return r;
        });
      });
    });
  }

  function renderEps(u, max) {
    return gsFactory().then(function (factory) {
      return factory({ locateFile: function (f) { return BASE + f; }, print: function () {}, printErr: function () {}, noInitialRun: true });
    }).then(function (gs) {
      gs.FS.writeFile("/in.eps", u);
      var run = function (res) {
        try { gs.FS.unlink("/o.png"); } catch (e) {}
        gs.callMain(["-q", "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dEPSCrop", "-sDEVICE=pngalpha", "-r" + res, "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4", "-sOutputFile=/o.png", "/in.eps"]);
        return gs.FS.readFile("/o.png");
      };
      var out = run(150);
      return imgFromBlob(new Blob([out], { type: "image/png" })).then(function (im) {
        // 小さすぎたら解像度を上げてもう一度
        var long = Math.max(im.naturalWidth, im.naturalHeight);
        if (long && long < max * 0.8) {
          var res = Math.min(1200, Math.round(150 * max / long));
          try { out = run(res); return imgFromBlob(new Blob([out], { type: "image/png" })); } catch (e) { return im; }
        }
        return im;
      });
    }).then(function (im) {
      return { canvas: drawBitmap(im, im.naturalWidth, im.naturalHeight, max), kind: "eps", pages: 1, width: im.naturalWidth, height: im.naturalHeight };
    }, function () {
      throw new Error("EPSを表示できませんでした（ファイルが壊れているか、対応していない書き出し方の可能性があります）");
    });
  }

  function renderImg(u, kind, max) {
    var blob = new Blob([u], { type: kind === "svg" ? "image/svg+xml" : "" });
    return imgFromBlob(blob).then(function (im) {
      var w = im.naturalWidth || 1000, h = im.naturalHeight || 1000;
      return { canvas: drawBitmap(im, w, h, max), kind: kind, pages: 1, width: w, height: h };
    });
  }

  function render(input, opt) {
    opt = opt || {}; var max = opt.max || 1600;
    return toBytes(input).then(function (u) {
      var k = kindOf(u, opt.name || (input && input.name));
      if (k === "pdf") return renderPdf(u, max, opt.page);
      if (k === "eps") return renderEps(u, max);
      if (k === "svg" || k === "img") return renderImg(u, k, max);
      if (k === "ai-old") throw new Error("このAIファイルは中身を読み取れません。Illustratorで「PDF互換ファイルを作成」にチェックを入れて保存し直すか、EPS・PDFで書き出してください");
      if (k === "psd") throw new Error("PSDは表示できません。PNGかPDFで書き出してください");
      throw new Error("この形式は表示できません");
    });
  }
  // 表示できる種類か（拡張子で判定）
  function canRender(name) { return /\.(ai|eps|ps|pdf|svg|png|jpe?g|webp|gif)$/i.test(String(name || "")); }
  function isVector(name) { return /\.(ai|eps|ps|pdf)$/i.test(String(name || "")); }

  window.AIView = { render: render, canRender: canRender, isVector: isVector, kindOf: kindOf, base: BASE };
})();
