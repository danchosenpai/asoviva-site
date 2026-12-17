/* GOODS LIST Atelier ― 価格の計算（ここが唯一の計算場所）
   注文ページ・マイページ・管理画面（<script src>）と、サーバー関数（import）の両方が同じこのファイルを使う。
   サーバー側へは、反映のときに supabase/functions/_shared/ へ写して使う（.github/workflows/supabase-functions.yml） */
(function (root) {
  "use strict";
  var DEF = { brand: "GOODS LIST Atelier", margin: 800, min: 50, step: 10, shipping: 1200, feeRate: 3.6, leadDays: 30, designDays: 7, volStep: 50, volDisc: 10, consultFrom: 300, taxRate: 10, couponCap: 5000, refPct: 5, refDays: 180 };

  // 設定の初期値を補う
  function settings(st) { var s = {}, k; for (k in DEF) s[k] = DEF[k]; for (k in st || {}) if (st[k] != null && st[k] !== "") s[k] = st[k]; return s; }

  // 1個あたりの卸値（まとめ割の前）：（原価＋仕様の増減＋上乗せ）を決済手数料込みにして10円単位で切り上げ、仕様の「価格の増減」を足す
  function basePrice(item, vi, st) {
    if (item.consult) return 0;
    var v = item.v && vi >= 0 ? item.v[vi] : null;
    var b = (+item.cost || 0) + (v ? +v[1] || 0 : 0) + (+st.margin || 0);
    var fee = Math.min(20, Math.max(0, +st.feeRate || 0));
    return (fee > 0 ? Math.ceil(b / (1 - fee / 100) / 10) * 10 : b) + (v ? Math.round(+v[2] || 0) : 0);
  }
  // まとめ割：最小ロットから volStep 個ごとに1個 volDisc 円引き
  function volumeDiscount(qty, st) { return qty ? Math.max(0, +st.volDisc || 0) * Math.floor(Math.max(0, qty - (+st.min || 50)) / Math.max(1, +st.volStep || 50)) : 0; }
  function unitPrice(item, vi, qty, st) { return item.consult ? 0 : basePrice(item, vi, st) - volumeDiscount(qty, st); }

  // 数量が受け付けられるか（オーダー相談は1個から。それ以外は最小ロット・刻み・オーダー相談の境目）
  function qtyError(item, qty, st) {
    if (!(qty >= 1 && qty <= 100000 && Math.floor(qty) === qty)) return "数量が正しくありません";
    if (item.consult) return "";
    if (qty < st.min || (qty - st.min) % st.step !== 0) return "数量が正しくありません";
    if (+st.consultFrom > 0 && qty >= +st.consultFrom) return st.consultFrom + "個以上は「その他のアイテム（オーダー相談）」からご相談ください";
    return "";
  }

  // クーポンの値引き額（商品の小計に対して。上限あり）。coupon: { pct, cap }
  function couponDiscount(subtotal, coupon, st) {
    if (!coupon || !(coupon.pct > 0)) return 0;
    var cap = coupon.cap != null ? +coupon.cap : +st.couponCap || 0;
    var d = Math.floor((subtotal * Math.min(100, coupon.pct)) / 100);
    return cap > 0 ? Math.min(d, cap) : d;
  }

  // 合計：商品の小計−値引き＋送料、に消費税
  function totals(subtotal, discount, st) {
    var ship = Math.max(0, Math.floor(+st.shipping || 0)), base = Math.max(0, subtotal - discount) + ship;
    var tax = Math.floor((base * (+st.taxRate || 0)) / 100);
    return { subtotal: subtotal, discount: discount, ship: ship, tax: tax, total: base + tax };
  }

  function leadText(item, st) {
    var d = +(item.days || st.leadDays || 30);
    return d >= 28 && d <= 31 ? "約1ヶ月" : d % 30 === 0 ? "約" + d / 30 + "ヶ月" : d % 7 === 0 ? "約" + d / 7 + "週間" : "約" + d + "日";
  }

  root.GLPricing = { DEF: DEF, settings: settings, basePrice: basePrice, volumeDiscount: volumeDiscount, unitPrice: unitPrice, qtyError: qtyError, couponDiscount: couponDiscount, totals: totals, leadText: leadText };
})(typeof window !== "undefined" ? window : globalThis);
