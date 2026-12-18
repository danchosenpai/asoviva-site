/* ASOVIVA Group. アトリエ（GOODS LIST Atelier）の経理 ― 集計の唯一の場所
   アトリエの管理画面（経理タブ）と、総合管理ページの両方がこれを使う。
   1件の分け方そのもの（売上−決済手数料−原価−デザイン費 → 30/35/35）は pricing.js の GLPricing.split */
(function () {
  "use strict";
  var A = window.ASV, G = window.GLPricing;
  var PAID = ["入金確認", "デザイン中", "製作中", "発送済み", "完了"]; // 売上として数える状況（入金確認以降）
  var KEYS = ["sales", "fee", "cost", "design", "outsource", "base", "pool", "yuki", "mitsui", "mitsuiTotal"];

  // 1件の分け方。古い注文にはサイトの原価が記録されていないので、いまの商品データから補う
  function split(r, meta, shop) {
    var v = r.value, items = (shop && shop.items) || [], st = G.settings((shop && shop.settings) || {});
    var o = { discount: v.discount, ship: v.ship, tax: v.tax, items: (v.items || []).map(function (i) {
      if (i.listCost != null) return i;
      var it = items.filter(function (x) { return x.id === i.id; })[0], vi = it && it.v ? it.v.map(function (x) { return x[0]; }).indexOf(i.variant) : -1;
      return { unit: i.unit, qty: i.qty, listCost: it ? G.listCost(it, vi) : 0 };
    }) };
    return G.split(o, ((meta && meta.acct) || {})[r.key], st);
  }
  function counted(r, meta) { return PAID.indexOf(((meta && meta.status) || {})[r.key] || "新規") >= 0; }

  // 期間（年、月は "01"〜"12" か空で1年分）の集計：{ rows: [{ r, x }], total, estimated（原価が見込みの件数） }
  function report(orders, meta, shop, year, month) {
    var T = {}, est = 0; KEYS.forEach(function (k) { T[k] = 0; });
    var rows = (orders || []).filter(function (r) { var at = String(r.value.at); return counted(r, meta) && at.slice(0, 4) === String(year) && (!month || at.slice(5, 7) === month); })
      .map(function (r) { var x = split(r, meta, shop); KEYS.forEach(function (k) { T[k] += x[k]; }); if (x.estimated) est++; return { r: r, x: x }; });
    return { rows: rows, total: T, estimated: est, settings: G.settings((shop && shop.settings) || {}) };
  }

  A.atelier = { PAID: PAID, split: split, counted: counted, report: report };
})();
