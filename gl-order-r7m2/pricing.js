/* GOODS LIST Atelier ― 価格の計算（ここが唯一の計算場所）
   注文ページ・マイページ・管理画面（<script src>）と、サーバー関数（import）の両方が同じこのファイルを使う。
   サーバー側へは、反映のときに supabase/functions/_shared/ へ写して使う（.github/workflows/supabase-functions.yml） */
(function (root) {
  "use strict";
  var DEF = { brand: "GOODS LIST Atelier", margin: 800, min: 50, step: 1, shipping: 1200, feeRate: 3.6, leadDays: 60, designDays: 7, volStep: 50, volDisc: 10, consultFrom: 300, taxRate: 10, couponCap: 5000, refPct: 5, refDays: 180, refMax: 5,
    // 経理：デザイン費（1個あたり）、分配の割合（%）、実際の原価が未入力のときの見込み（サイトの原価×costRatio%）
    // 送料：100サイズ1箱あたり shipping 円。商品ごとの「1箱に入る数」（item.box）がなければ boxPer 個
    boxPer: 300,
    designFee: 800, sharePool: 30, shareYuki: 40, shareMitsui: 30, costRatio: 50 };

  // 設定の初期値を補う
  function settings(st) { var s = {}, k; for (k in DEF) s[k] = DEF[k]; for (k in st || {}) if (st[k] != null && st[k] !== "") s[k] = st[k]; return s; }

  // サイトの「原価」欄（仕様の増減込み）。実際の工場の原価とは別
  function listCost(item, vi) { var v = item.v && vi >= 0 ? item.v[vi] : null; return (+item.cost || 0) + (v ? +v[1] || 0 : 0); }
  // 1個あたりの卸値（まとめ割の前）：（原価＋仕様の増減＋上乗せ）を決済手数料込みにして10円単位で切り上げ、仕様の「価格の増減」を足す
  function basePrice(item, vi, st) {
    if (item.consult) return 0;
    var v = item.v && vi >= 0 ? item.v[vi] : null;
    var b = listCost(item, vi) + (+st.margin || 0);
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

  // 箱の数：商品ごとに「1箱に入る数」で割って足し、切り上げ（違う商品も同じ箱に詰める見立て）。lines: [{ qty, box }]
  function boxes(lines, st) {
    var f = 0; (lines || []).forEach(function (l) { f += (+l.qty || 0) / Math.max(1, +l.box || +st.boxPer || 300); });
    return f > 0 ? Math.ceil(f - 1e-9) : 0;
  }
  function shipFee(lines, st) { return boxes(lines, st) * Math.max(0, Math.floor(+st.shipping || 0)); }

  // 合計：商品の小計−値引き＋送料、に消費税。ship を省くと1箱分
  function totals(subtotal, discount, st, ship) {
    ship = ship != null ? ship : Math.max(0, Math.floor(+st.shipping || 0)); var base = Math.max(0, subtotal - discount) + ship;
    var tax = Math.floor((base * (+st.taxRate || 0)) / 100);
    return { subtotal: subtotal, discount: discount, ship: ship, tax: tax, total: base + tax };
  }

  /* 経理：1件の注文の分け方
     分配額 ＝ 売上（税別・値引き後）− 経費（決済手数料）− 原価 − デザイン費（1個あたり designFee × 個数）
     決済手数料 ＝ Stripe が実際に引いた額（入金時に stripe-webhook が acct.stripeFee に記録）。
                  まだ入金前なら、お客様が払う額（税込・送料込み）× feeRate% の見込み。Stripe以外で払われた注文は acct.noFee で0
     分配額を 会社プール sharePool% ／ 優希 shareYuki% ／ 三井 shareMitsui% に分ける（端数は三井）
     原価は三井が工場に立て替えて払うので、分配とは別に三井へ返す（cost）。デザイン費も分配とは別の項目（designNet）。外部デザイナーに振った分（1個あたり rate）だけ差し引く。送料・消費税は分配に含めない
     order: 注文データ（items[].unit/qty/listCost, discount）
     acct:  管理画面で入れる { cost: {行番号: 実際の原価(1個)}, designer: 名前, rate: 外注費(1個), noFee: Stripe以外の支払い, stripeFee: 実際の決済手数料（自動） } */
  function split(order, acct, st) {
    acct = acct || {}; var cost = 0, qty = 0, sales = 0, estimated = false;
    (order.items || []).forEach(function (it, i) {
      var q = +it.qty || 0, real = acct.cost && acct.cost[i] != null && acct.cost[i] !== "" ? +acct.cost[i] : null;
      if (real == null) { estimated = true; real = Math.round(((+it.listCost || 0) * (+st.costRatio || 0)) / 100); }
      var made = acct.made && +acct.made[i] > 0 ? +acct.made[i] : q; // 予備を多めに作ったときは、作った数ぶんの原価
      qty += q; sales += (+it.unit || 0) * q; cost += real * made;
    });
    sales -= +order.discount || 0;
    var feeReal = !acct.noFee && acct.stripeFee != null && acct.stripeFee !== "";
    var fee = acct.noFee ? 0 : feeReal ? +acct.stripeFee : Math.round(((sales + (+order.ship || 0) + (+order.tax || 0)) * Math.max(0, +st.feeRate || 0)) / 100);
    var design = (+st.designFee || 0) * qty, outsource = acct.designer ? Math.min(design, (+acct.rate || 0) * qty) : 0;
    var base = sales - fee - cost - design, pool = Math.round((base * (+st.sharePool || 0)) / 100), yuki = Math.round((base * (+st.shareYuki || 0)) / 100);
    var mitsui = base - pool - yuki;
    return { qty: qty, sales: sales, fee: fee, cost: cost, design: design, outsource: outsource, base: base, pool: pool, yuki: yuki, mitsui: mitsui, designNet: design - outsource, estimated: estimated, feeReal: feeReal };
  }

  // 注文の行の表示名：「アクスタ（両面印刷・ホワイト）」
  function lineName(i) { var o = [i.variant, i.color].filter(function (x) { return x; }); return i.name + (o.length ? "（" + o.join("・") + "）" : ""); }

  // お届け先の住所を1行で：住所（番地まで）＋建物名・部屋番号。伝票では2つの欄に分けて使う
  function addrLine(a) { return a ? [a.addr, a.bldg].filter(function (x) { return x; }).join(" ") : ""; }

  // お届けまでの日数の目安：デザイン確定まで（designDays）＋いちばん時間のかかる商品の製作日数（オーダー相談は0）
  function readyDays(items, st) {
    var mx = 0; (items || []).forEach(function (it) { if (it && !it.consult) mx = Math.max(mx, +(it.days || st.leadDays || 60)); });
    return (+st.designDays || 0) + mx;
  }

  function leadText(item, st) {
    var d = +(item.days || st.leadDays || 60);
    return d >= 28 && d <= 31 ? "約1ヶ月" : d % 30 === 0 ? "約" + d / 30 + "ヶ月" : d % 7 === 0 ? "約" + d / 7 + "週間" : "約" + d + "日";
  }

  root.GLPricing = { DEF: DEF, settings: settings, basePrice: basePrice, volumeDiscount: volumeDiscount, unitPrice: unitPrice, qtyError: qtyError, couponDiscount: couponDiscount, totals: totals, leadText: leadText, listCost: listCost, split: split, lineName: lineName, boxes: boxes, shipFee: shipFee, readyDays: readyDays, addrLine: addrLine };
})(typeof window !== "undefined" ? window : globalThis);
