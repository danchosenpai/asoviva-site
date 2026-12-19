/* 画像をJPEGに変換（デザイン案・商品写真の保存用）
   PNG・JPG に加えて、SVG・AI・PDF（AIView）も扱う。iPhoneのSafariは createImageBitmap で SVG を読めないため、SVGは <img> で描く。
   ImgConv.toJpeg(file, 長辺の上限px, 画質0〜1) → dataURL（透明な部分は白。絵が明るいときは黒） */
(function () {
  "use strict";
  var BAD = "この形式は読み込めません（PNG・JPG・SVG・AI・PDFが使えます）";
  function loadImg(url) { return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { rej(new Error(BAD)); }; i.src = url; }); }
  function num(v) { var n = parseFloat(v); return n > 0 ? n : 0; }
  // SVGは拡大しても劣化しないので、長辺が上限ちょうどになる大きさで描く
  function svgSource(file, max) {
    return file.text().then(function (t) {
      var root = (t.match(/<svg\b[^>]*>/i) || [""])[0], vb = (root.match(/viewBox\s*=\s*["']([^"']+)["']/i) || [])[1];
      var w = num((root.match(/\swidth\s*=\s*["']([\d.]+)/i) || [])[1]), h = num((root.match(/\sheight\s*=\s*["']([\d.]+)/i) || [])[1]);
      if (vb) { var p = vb.trim().split(/[\s,]+/).map(parseFloat); if (!(w && h)) { w = p[2]; h = p[3]; } }
      if (!(w > 0 && h > 0)) { w = h = max; }
      var k = max / Math.max(w, h), W = Math.round(w * k), H = Math.round(h * k);
      var fixed = t.replace(root, root.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, "").replace(/>$/, "").replace(/\/$/, "") + (vb ? "" : " viewBox='0 0 " + w + " " + h + "'") + " width='" + W + "' height='" + H + "'>");
      var url = URL.createObjectURL(new Blob([fixed], { type: "image/svg+xml" }));
      return loadImg(url).then(function (img) { URL.revokeObjectURL(url); return { img: img, w: W, h: H }; });
    });
  }
  function source(file, max) {
    var name = file.name || "";
    if (/svg/i.test(file.type) || /\.svg$/i.test(name)) return svgSource(file, max);
    if (window.AIView && AIView.isVector(name)) return AIView.render(file, { max: max, name: name }).then(function (r) { return { img: r.canvas, w: r.canvas.width, h: r.canvas.height }; });
    return (window.createImageBitmap ? createImageBitmap(file) : Promise.reject()).then(function (bm) { return { img: bm, w: bm.width, h: bm.height }; }, function () {
      var url = URL.createObjectURL(file);
      return loadImg(url).then(function (img) { URL.revokeObjectURL(url); return { img: img, w: img.naturalWidth, h: img.naturalHeight }; });
    });
  }
  // 透明な部分の背景色：白いロゴ（クリーム色など）を白に乗せると見えなくなるので、絵が明るいときは黒にする
  function backdrop(g, W, H) {
    var d, step = Math.max(1, Math.floor(Math.sqrt(W * H / 40000))), sum = 0, n = 0, clear = 0;
    try { d = g.getImageData(0, 0, W, H).data; } catch (e) { return "#fff"; }
    for (var y = 0; y < H; y += step) for (var x = 0; x < W; x += step) {
      var i = (y * W + x) * 4; if (d[i + 3] < 32) { clear++; continue; }
      sum += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255; n++;
    }
    return clear > 0 && n && sum / n > 0.75 ? "#111" : "#fff";
  }
  function toJpeg(file, max, q) {
    return source(file, max).then(function (s) {
      if (!(s.w > 0 && s.h > 0)) throw new Error(BAD);
      var k = Math.min(1, max / Math.max(s.w, s.h)), W = Math.round(s.w * k), H = Math.round(s.h * k);
      var c = document.createElement("canvas"); c.width = W; c.height = H;
      var g = c.getContext("2d"); g.drawImage(s.img, 0, 0, W, H);
      var bg = backdrop(g, W, H), out = document.createElement("canvas"); out.width = W; out.height = H;
      var o = out.getContext("2d"); o.fillStyle = bg; o.fillRect(0, 0, W, H); o.drawImage(c, 0, 0);
      return out.toDataURL("image/jpeg", q);
    }).catch(function (e) { throw new Error(e && e.message && /[ぁ-ん]/.test(e.message) ? e.message : BAD); });
  }
  window.ImgConv = { toJpeg: toJpeg, accept: "image/*,.svg,.ai,.pdf,.eps" };
})();
