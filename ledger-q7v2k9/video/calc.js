/* 映像部門の計算（映像部門ページと総合ページで共通） */
(function () {
  "use strict";
  var A = window.ASV, sum = A.sum;
  A.videoCalc = function (D) {
  function rateAt(ch, m) { var r = 0; (ch.rates || []).slice().sort(function (a, b) { return a.from < b.from ? -1 : 1; }).forEach(function (x) { if (x.from <= m) r = x.rate; }); return r; }
  function feeAt(ch, m) { var r = 0; (ch.fees || []).slice().sort(function (a, b) { return a.from < b.from ? -1 : 1; }).forEach(function (x) { if (x.from <= m) r = x.rate; }); return r; }
  function mo(m) { var x = D.months[m] || {}; return { rev: x.rev || {}, exp: x.exp || {}, override: x.override || {}, adj: x.adj || [], income: x.income || [] }; }
  // 繰り越し（マイナスを次の月へ）を含めて、収益の月 m の各チャンネルの分配を計算する
  function calc(m) {
    var keys = Object.keys(D.months).sort(), res = {};
    D.channels.forEach(function (ch) {
      var carry = 0, out = null;
      keys.filter(function (k) { return k <= m; }).forEach(function (k) {
        // 収益は YouTube の表示額。手数料（例：5%）がある月は、それを引いた額を収益として計上する
        var x = mo(k), raw = +x.rev[ch.id] || 0, fee = Math.round(raw * feeAt(ch, k)), rev = raw - fee, exp = +x.exp[ch.id] || 0, base = rev - exp + (ch.carry ? carry : 0);
        var share = base > 0 ? Math.round(base * rateAt(ch, k)) : 0;
        if (x.override[ch.id] != null && x.override[ch.id] !== "") share = +x.override[ch.id];
        carry = ch.carry && base < 0 ? base : 0;
        if (k === m) out = { raw: raw, fee: fee, feeRate: feeAt(ch, k), rev: rev, exp: exp, base: base, rate: rateAt(ch, k), share: share, fixed: +ch.fixed || 0, carryNext: carry, has: x.rev[ch.id] != null };
      });
      res[ch.id] = out || { raw: 0, fee: 0, feeRate: feeAt(ch, m), rev: 0, exp: 0, base: 0, rate: rateAt(ch, m), share: 0, fixed: +ch.fixed || 0, carryNext: 0, has: false };
    });
    return res;
  }
  function payees() { var s = []; D.channels.forEach(function (c) { if (c.payee && s.indexOf(c.payee) < 0) s.push(c.payee); }); Object.keys(D.months).forEach(function (k) { mo(k).adj.forEach(function (a) { if (a.payee && s.indexOf(a.payee) < 0) s.push(a.payee); }); }); return s; }
  function statement(m, who) {
    var c = calc(m), x = mo(m), lines = [], total = 0;
    D.channels.filter(function (ch) { return ch.payee === who; }).forEach(function (ch) {
      var r = c[ch.id];
      if (r.fixed) { lines.push({ label: "固定編集費", amount: r.fixed }); total += r.fixed; }
      lines.push({ label: ch.fixed ? "収益" : ch.name, amount: r.share, ch: ch.id }); total += r.share;
    });
    x.adj.filter(function (a) { return a.payee === who; }).forEach(function (a) { lines.push({ label: a.label, amount: +a.amount, adj: a.id }); total += +a.amount; });
    return { lines: lines, total: total };
  }
  function monthSummary(m) {
    var c = calc(m), x = mo(m);
    var rev = sum(D.channels, function (ch) { return c[ch.id].rev; }) + sum(x.income, function (i) { return +i.amount; });
    var exp = sum(D.channels, function (ch) { return c[ch.id].exp; });
    var pay = sum(payees(), function (p) { return statement(m, p).total; });
    return { rev: rev, exp: exp, pay: pay, profit: rev - exp - pay };
  }
    return { feeAt: feeAt, rateAt: rateAt, mo: mo, calc: calc, payees: payees, statement: statement, monthSummary: monthSummary };
  };
})();
