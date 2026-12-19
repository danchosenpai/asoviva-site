(() => {
  // supabase/functions/_shared/pricing.js
  (function(root) {
    "use strict";
    var DEF = {
      brand: "GOODS LIST Atelier",
      margin: 800,
      min: 50,
      step: 1,
      shipping: 1200,
      feeRate: 3.6,
      leadDays: 60,
      designDays: 7,
      volStep: 50,
      volDisc: 10,
      consultFrom: 300,
      taxRate: 10,
      couponCap: 5e3,
      refPct: 5,
      refDays: 180,
      refMax: 5,
      // 経理：デザイン費（1個あたり）、分配の割合（%）、実際の原価が未入力のときの見込み（サイトの原価×costRatio%）
      // 送料：100サイズ1箱あたり shipping 円。商品ごとの「1箱に入る数」（item.box）がなければ boxPer 個
      boxPer: 300,
      designFee: 800,
      sharePool: 30,
      shareYuki: 40,
      shareMitsui: 30,
      costRatio: 50
    };
    function settings(st) {
      var s = {}, k;
      for (k in DEF) s[k] = DEF[k];
      for (k in st || {}) if (st[k] != null && st[k] !== "") s[k] = st[k];
      return s;
    }
    function listCost(item, vi) {
      var v = item.v && vi >= 0 ? item.v[vi] : null;
      return (+item.cost || 0) + (v ? +v[1] || 0 : 0);
    }
    function basePrice(item, vi, st) {
      if (item.consult) return 0;
      var v = item.v && vi >= 0 ? item.v[vi] : null;
      var b = listCost(item, vi) + (+st.margin || 0);
      var fee = Math.min(20, Math.max(0, +st.feeRate || 0));
      return (fee > 0 ? Math.ceil(b / (1 - fee / 100) / 10) * 10 : b) + (v ? Math.round(+v[2] || 0) : 0);
    }
    function volumeDiscount(qty, st) {
      return qty ? Math.max(0, +st.volDisc || 0) * Math.floor(Math.max(0, qty - (+st.min || 50)) / Math.max(1, +st.volStep || 50)) : 0;
    }
    function unitPrice(item, vi, qty, st) {
      return item.consult ? 0 : basePrice(item, vi, st) - volumeDiscount(qty, st);
    }
    function qtyError(item, qty, st) {
      if (!(qty >= 1 && qty <= 1e5 && Math.floor(qty) === qty)) return "\u6570\u91CF\u304C\u6B63\u3057\u304F\u3042\u308A\u307E\u305B\u3093";
      if (item.consult) return "";
      if (qty < st.min || (qty - st.min) % st.step !== 0) return "\u6570\u91CF\u304C\u6B63\u3057\u304F\u3042\u308A\u307E\u305B\u3093";
      if (+st.consultFrom > 0 && qty >= +st.consultFrom) return st.consultFrom + "\u500B\u4EE5\u4E0A\u306F\u300C\u305D\u306E\u4ED6\u306E\u30A2\u30A4\u30C6\u30E0\uFF08\u30AA\u30FC\u30C0\u30FC\u76F8\u8AC7\uFF09\u300D\u304B\u3089\u3054\u76F8\u8AC7\u304F\u3060\u3055\u3044";
      return "";
    }
    function couponDiscount(subtotal, coupon, st) {
      if (!coupon || !(coupon.pct > 0)) return 0;
      var cap = coupon.cap != null ? +coupon.cap : +st.couponCap || 0;
      var d = Math.floor(subtotal * Math.min(100, coupon.pct) / 100);
      return cap > 0 ? Math.min(d, cap) : d;
    }
    function boxes(lines, st) {
      var f = 0;
      (lines || []).forEach(function(l) {
        f += (+l.qty || 0) / Math.max(1, +l.box || +st.boxPer || 300);
      });
      return f > 0 ? Math.ceil(f - 1e-9) : 0;
    }
    function shipFee(lines, st) {
      return boxes(lines, st) * Math.max(0, Math.floor(+st.shipping || 0));
    }
    function totals(subtotal, discount, st, ship) {
      ship = ship != null ? ship : Math.max(0, Math.floor(+st.shipping || 0));
      var base = Math.max(0, subtotal - discount) + ship;
      var tax = Math.floor(base * (+st.taxRate || 0) / 100);
      return { subtotal, discount, ship, tax, total: base + tax };
    }
    function split(order, acct, st) {
      acct = acct || {};
      var cost = 0, qty = 0, sales = 0, estimated = false;
      (order.items || []).forEach(function(it, i) {
        var q = +it.qty || 0, real = acct.cost && acct.cost[i] != null && acct.cost[i] !== "" ? +acct.cost[i] : null;
        if (real == null) {
          estimated = true;
          real = Math.round((+it.listCost || 0) * (+st.costRatio || 0) / 100);
        }
        var made = acct.made && +acct.made[i] > 0 ? +acct.made[i] : q;
        qty += q;
        sales += (+it.unit || 0) * q;
        cost += real * made;
      });
      sales -= +order.discount || 0;
      var feeReal = !acct.noFee && acct.stripeFee != null && acct.stripeFee !== "";
      var fee = acct.noFee ? 0 : feeReal ? +acct.stripeFee : Math.round((sales + (+order.ship || 0) + (+order.tax || 0)) * Math.max(0, +st.feeRate || 0) / 100);
      var design = (+st.designFee || 0) * qty, outsource = acct.designer ? Math.min(design, (+acct.rate || 0) * qty) : 0;
      var base = sales - fee - cost - design, pool = Math.round(base * (+st.sharePool || 0) / 100), yuki = Math.round(base * (+st.shareYuki || 0) / 100);
      var mitsui = base - pool - yuki;
      return { qty, sales, fee, cost, design, outsource, base, pool, yuki, mitsui, designNet: design - outsource, estimated, feeReal };
    }
    function lineName(i) {
      var o = [i.variant, i.color].filter(function(x) {
        return x;
      });
      return i.name + (o.length ? "\uFF08" + o.join("\u30FB") + "\uFF09" : "");
    }
    function addrLine(a) {
      return a ? [a.addr, a.bldg].filter(function(x) {
        return x;
      }).join(" ") : "";
    }
    function readyDays(items, st) {
      var mx = 0;
      (items || []).forEach(function(it) {
        if (it && !it.consult) mx = Math.max(mx, +(it.days || st.leadDays || 60));
      });
      return (+st.designDays || 0) + mx;
    }
    function leadText(item, st) {
      var d = +(item.days || st.leadDays || 60);
      return d >= 28 && d <= 31 ? "\u7D041\u30F6\u6708" : d % 30 === 0 ? "\u7D04" + d / 30 + "\u30F6\u6708" : d % 7 === 0 ? "\u7D04" + d / 7 + "\u9031\u9593" : "\u7D04" + d + "\u65E5";
    }
    root.GLPricing = { DEF, settings, basePrice, volumeDiscount, unitPrice, qtyError, couponDiscount, totals, leadText, listCost, split, lineName, boxes, shipFee, readyDays, addrLine };
  })(typeof window !== "undefined" ? window : globalThis);

  // supabase/functions/order-api/index.ts
  var P = globalThis.GLPricing;
  var TABLE = "kv_store_c6e4d527";
  var SB = Deno.env.get("SUPABASE_URL");
  var SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  var RESEND = Deno.env.get("RESEND_API_KEY") || "";
  var BRAND = "GOODS LIST Atelier";
  var FROM = Deno.env.get("MAIL_FROM") || `${BRAND} <no-reply@mail.goodslist.jp>`;
  var ADMINS = (Deno.env.get("ADMIN_EMAILS") || "info@asoviva.online,chan32@asoviva.online").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  var SITE = "https://asoviva.online";
  var MYPAGE = SITE + "/gl-order-r7m2/mypage/";
  var ORIGINS = [SITE, "https://www.asoviva.online"];
  var ADMIN_KEYS = ["asv_order_", "asv_ofile_", "asv_opay_", "asv_opaid_", "asv_oproof_", "asv_oappr_", "asv_ocust_", "asv_omsg_", "asv_ocoupon_"];
  var PAID_STATES = ["\u5165\u91D1\u78BA\u8A8D", "\u30C7\u30B6\u30A4\u30F3\u4E2D", "\u88FD\u4F5C\u4E2D", "\u767A\u9001\u6E08\u307F", "\u5B8C\u4E86"];
  var settingsOf = (shop) => P.settings({ brand: BRAND, ...shop?.settings || {} });
  var STAGES = ["\u6CE8\u6587\u53D7\u4ED8", "\u5165\u91D1\u78BA\u8A8D", "\u30C7\u30B6\u30A4\u30F3\u78BA\u8A8D\u4E2D", "\u88FD\u4F5C\u4E2D", "\u767A\u9001\u6E08\u307F"];
  var DAY = 864e5;
  var BUCKET = "goods-orders";
  var MB = 1024 * 1024;
  var IMG_MAX = 25 * MB;
  var FILE_MAX = 10 * MB;
  function cors(origin) {
    const o = origin && (ORIGINS.includes(origin) || origin.startsWith("http://localhost")) ? origin : ORIGINS[0];
    return { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  }
  var Fail = class extends Error {
    constructor(status, msg) {
      super(msg);
      this.status = status;
    }
  };
  var fail = (status, msg) => {
    throw new Fail(status, msg);
  };
  var H = { apikey: SR, Authorization: `Bearer ${SR}` };
  async function kvGet(key) {
    const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent(key)}&select=value`, { headers: H });
    if (!r.ok) throw new Error("db read " + r.status);
    const a = await r.json();
    return a.length ? a[0].value : null;
  }
  async function kvList(prefix, extra = "", select = "key,value", limit2 = 1e3) {
    const r = await fetch(`${SB}/rest/v1/${TABLE}?key=like.${encodeURIComponent(prefix)}*${extra}&select=${select}&order=key.desc&limit=${limit2}`, { headers: H });
    if (!r.ok) throw new Error("db list " + r.status);
    return await r.json();
  }
  async function kvPut(key, value) {
    const r = await fetch(`${SB}/rest/v1/${TABLE}`, { method: "POST", headers: { ...H, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key, value }) });
    if (!r.ok) throw new Error("db write " + r.status);
  }
  async function kvDel(key) {
    const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent(key)}`, { method: "DELETE", headers: H });
    if (!r.ok) throw new Error("db delete " + r.status);
  }
  var ST = `${SB}/storage/v1`;
  var bucketP = null;
  var ensureBucket = () => bucketP || (bucketP = fetch(`${ST}/bucket`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 50 * MB }) }).then(() => {
  }).catch(() => {
    bucketP = null;
  }));
  var enc = (path) => path.split("/").map(encodeURIComponent).join("/");
  var safeName = (n) => n.normalize("NFKC").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_").slice(-60) || "file";
  async function signUpload(path) {
    await ensureBucket();
    const r = await fetch(`${ST}/object/upload/sign/${BUCKET}/${enc(path)}`, { method: "POST", headers: H });
    if (!r.ok) throw new Error("sign upload " + r.status + " " + await r.text());
    const j = await r.json();
    return ST + j.url;
  }
  async function signGet(path, sec = 600) {
    const r = await fetch(`${ST}/object/sign/${BUCKET}/${enc(path)}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: sec }) });
    if (!r.ok) return null;
    const j = await r.json();
    return ST + (j.signedURL || j.signedUrl);
  }
  async function putObject(path, bytes, type) {
    await ensureBucket();
    const r = await fetch(`${ST}/object/${BUCKET}/${enc(path)}`, { method: "POST", headers: { ...H, "Content-Type": type || "application/octet-stream", "x-upsert": "true" }, body: bytes });
    if (!r.ok) throw new Error("put object " + r.status + " " + await r.text());
  }
  async function objectSize(path) {
    const i = path.lastIndexOf("/");
    const r = await fetch(`${ST}/object/list/${BUCKET}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ prefix: path.slice(0, i + 1), search: path.slice(i + 1), limit: 5 }) });
    if (!r.ok) return -1;
    const a = await r.json();
    const o = (a || []).find((x) => x.name === path.slice(i + 1));
    return o ? +(o.metadata?.size ?? 0) : -1;
  }
  function fromDataUrl(d) {
    const m = d.match(/^data:([\w.+\-\/]*);base64,(.*)$/s);
    if (!m) return null;
    return { type: m[1] || "application/octet-stream", bytes: Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)) };
  }
  async function storeHeavy(key, v) {
    if (!v || typeof v.data !== "string") return v;
    const d = fromDataUrl(v.data);
    if (!d) return v;
    const sfx = (key.match(/^asv_o(?:file|proof)_([0-9]{12}_[A-Z0-9]{4})/) || [])[1] || "misc";
    const path = `${sfx}/${key}`;
    await putObject(path, d.bytes, v.type || d.type);
    const { data: _drop, ...rest } = v;
    return { ...rest, type: v.type || d.type, path, size: d.bytes.length };
  }
  async function withUrl(v) {
    if (v && v.path && !v.archived && !v.data) return { ...v, url: await signGet(v.path) };
    return v;
  }
  var te = new TextEncoder();
  var b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  var fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  var keyP = null;
  var hkey = () => keyP || (keyP = crypto.subtle.importKey("raw", te.encode("asv-order-v1|" + SR), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]));
  async function mac(s) {
    return new Uint8Array(await crypto.subtle.sign("HMAC", await hkey(), te.encode(s)));
  }
  async function sha(s) {
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  function same(a, b) {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }
  async function sign(p) {
    const body = b64u(te.encode(JSON.stringify(p)));
    return body + "." + b64u(await mac(body));
  }
  async function unsign(t) {
    if (typeof t !== "string" || t.length > 1e3) return null;
    const [body, sig] = t.split(".");
    if (!body || !sig || !same(sig, b64u(await mac(body)))) return null;
    try {
      const p = JSON.parse(new TextDecoder().decode(fromB64u(body)));
      return p.exp > Date.now() ? p : null;
    } catch {
      return null;
    }
  }
  var normEmail = (e) => {
    const s = String(e || "").trim().toLowerCase();
    return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : "";
  };
  var str = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
  var yen = (n) => "\xA5" + Math.round(n || 0).toLocaleString("ja-JP");
  var defShop = null;
  async function loadShop() {
    const v = await kvGet("asv_shop");
    if (v && Array.isArray(v.items) && v.items.length) return v;
    if (!defShop) {
      const url = Deno.env.get("SHOP_DEFAULT_URL") || "https://asoviva.online/gl-order-r7m2/shop-default.js";
      const code = await (await fetch(url + "?t=" + Math.floor(Date.now() / 6e5))).text();
      const w = {};
      new Function("window", code)(w);
      defShop = w.SHOP_DEFAULT || null;
    }
    return defShop;
  }
  async function sendMail(to, subject, text) {
    if (!RESEND) return false;
    const go = (from) => fetch((Deno.env.get("RESEND_URL") || "https://api.resend.com") + "/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject, text }) });
    let r = await go(FROM);
    if (!r.ok) {
      console.error("mail", r.status, await r.text());
      r = await go(`${BRAND} <onboarding@resend.dev>`);
    }
    if (!r.ok) console.error("mail fallback", r.status, await r.text());
    return r.ok;
  }
  var FOOT = `

\u2015\u2015\u2015\u2015\u2015\u2015\u2015\u2015
${BRAND}\uFF08\u30C7\u30B6\u30A4\u30F3\u8FBC\u307F\u306E\u5C0F\u30ED\u30C3\u30C8\u30B0\u30C3\u30BA\uFF09
\u30C7\u30B6\u30A4\u30F3\u30FB\u88FD\u9020\u30B5\u30DD\u30FC\u30C8\uFF1AASOVIVA Group.

\u203B\u3053\u306E\u30E1\u30FC\u30EB\u306F\u9001\u4FE1\u5C02\u7528\u306E\u30A2\u30C9\u30EC\u30B9\u304B\u3089\u304A\u9001\u308A\u3057\u3066\u3044\u307E\u3059\u3002\u8FD4\u4FE1\u3044\u305F\u3060\u3044\u3066\u3082\u3001\u3053\u3061\u3089\u306B\u306F\u5C4A\u304D\u307E\u305B\u3093\u3002
\u3054\u9023\u7D61\u306F\u3001\u30DE\u30A4\u30DA\u30FC\u30B8\u306E\u30E1\u30C3\u30BB\u30FC\u30B8\u304B\u3089\u304A\u9001\u308A\u304F\u3060\u3055\u3044\u3002
${MYPAGE}`;
  async function limit(key, max, windowMs) {
    const now = Date.now(), rec = await kvGet(key) || {};
    const ts = (rec.t || []).filter((x) => now - x < windowMs);
    if (ts.length >= max) fail(429, "\u56DE\u6570\u304C\u591A\u3059\u304E\u307E\u3059\u3002\u3057\u3070\u3089\u304F\u6642\u9593\u3092\u304A\u3044\u3066\u304B\u3089\u304A\u8A66\u3057\u304F\u3060\u3055\u3044");
    ts.push(now);
    await kvPut(key, { t: ts });
  }
  function shipOf(x) {
    const z = String(x?.zip || "").replace(/[^0-9]/g, ""), tel = String(x?.tel || "").replace(/[^0-9]/g, "");
    const a = { name: str(x?.name, 100), zip: z, addr: str(x?.addr, 200), tel };
    const bldg = str(x?.bldg, 100);
    if (bldg) a.bldg = bldg;
    if (!a.name || !a.addr) fail(400, "\u304A\u5C4A\u3051\u5148\u306E\u304A\u540D\u524D\u3068\u4F4F\u6240\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    if (z.length !== 7) fail(400, "\u90F5\u4FBF\u756A\u53F7\u30927\u6841\u3067\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    if (tel.length < 10 || tel.length > 11) fail(400, "\u304A\u5C4A\u3051\u5148\u306E\u96FB\u8A71\u756A\u53F7\u3092\u6B63\u3057\u304F\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    return a;
  }
  var shipText = (a) => `\u3012${a.zip.slice(0, 3)}-${a.zip.slice(3)} ${P.addrLine(a)}
${a.name} \u69D8\u3000TEL ${a.tel}`;
  var NOTICE = "\u203B\u88FD\u9020\u306F\u65E5\u672C\u306E\u81EA\u793E\u5DE5\u5834\u3068\u4E2D\u56FD\u306E\u63D0\u643A\u5DE5\u5834\u3067\u884C\u3063\u3066\u3044\u307E\u3059\u3002\u4E2D\u56FD\u306E\u5DE5\u5834\u3067\u88FD\u9020\u3059\u308B\u30A2\u30A4\u30C6\u30E0\u306F\u3001\u7A0E\u95A2\u30FB\u8F38\u5165\u306E\u624B\u7D9A\u304D\u306B\u3088\u308A\u304A\u5C4A\u3051\u304C\u9045\u308C\u308B\u5834\u5408\u304C\u3042\u308A\u307E\u3059\u3002\u65E5\u7A0B\u306B\u306F\u4F59\u88D5\u3092\u3082\u3063\u3066\u3054\u6CE8\u6587\u304F\u3060\u3055\u3044\u3002";
  function stageOf(status, paid) {
    if (status === "\u30AD\u30E3\u30F3\u30BB\u30EB") return -1;
    let s = 0;
    if (paid || ["\u5165\u91D1\u78BA\u8A8D", "\u30C7\u30B6\u30A4\u30F3\u4E2D", "\u88FD\u4F5C\u4E2D", "\u767A\u9001\u6E08\u307F", "\u5B8C\u4E86"].includes(status)) s = 1;
    if (status === "\u30C7\u30B6\u30A4\u30F3\u4E2D") s = 2;
    if (status === "\u88FD\u4F5C\u4E2D") s = 3;
    if (status === "\u767A\u9001\u6E08\u307F" || status === "\u5B8C\u4E86") s = 4;
    return s;
  }
  async function customerView(rows) {
    if (!rows.length) return [];
    const [meta, shop, paid, pay, appr] = await Promise.all([kvGet("asv_order_meta"), loadShop(), kvList("asv_opaid_"), kvList("asv_opay_"), kvList("asv_oappr_")]);
    const m = meta || {}, stripe = !!shop?.settings?.stripe;
    const by = (a, n) => Object.fromEntries(a.map((x) => [x.key.slice(n), x.value]));
    const PD = by(paid, 10), PY = by(pay, 9), AP = by(appr, 10);
    return rows.filter((r) => r.value && r.value.items).map((r) => {
      const k = r.key, sfx = k.slice(10), v = r.value, status = (m.status || {})[k] || "\u65B0\u898F";
      const isPaid = !!(PD[sfx] && PD[sfx].at), py = PY[sfx] || {};
      const proof = (m.proof || {})[k];
      return {
        id: k,
        no: v.no,
        at: v.at,
        brand: v.brand,
        total: v.total,
        discount: v.discount || 0,
        coupon: v.coupon ? { label: v.coupon.label, pct: v.coupon.pct } : null,
        ship: v.ship || 0,
        tax: v.tax || 0,
        name: v.customer?.name || "",
        due: v.customer?.due || "",
        dest: v.customer?.ship || null,
        items: (v.items || []).map((i) => ({ id: i.id, name: i.name, variant: i.variant, color: i.color || "", qty: i.qty, unit: i.unit, lead: i.lead, note: i.note, nfiles: (i.files || []).length, consult: !!i.consult })),
        stage: stageOf(status, isPaid),
        canceled: status === "\u30AD\u30E3\u30F3\u30BB\u30EB",
        done: status === "\u5B8C\u4E86",
        pay: isPaid ? { state: "paid", amount: PD[sfx].amount } : py.waiting ? { state: "waiting" } : py.failed ? { state: "failed" } : { state: stripe ? "due" : "none" },
        track: (m.track || {})[k] || null,
        proof: proof && proof.files && proof.files.length ? { v: proof.v, note: proof.note || "", at: proof.at, files: proof.files.map((f) => ({ key: f.key, name: f.name, type: f.type })) } : null,
        approval: AP[sfx] && proof && AP[sfx].v === proof.v ? AP[sfx] : null,
        consult: v.consult ? { state: v.consult.state } : null
      };
    });
  }
  async function ownOrder(email, order) {
    if (typeof order !== "string" || !/^asv_order_[0-9]{12}_[A-Z0-9]{4}$/.test(order)) fail(400, "\u6CE8\u6587\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
    const v = await kvGet(order);
    if (!v || !v.items || normEmail(v.customer?.email) !== email) fail(404, "\u6CE8\u6587\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
    return v;
  }
  async function submit(b, ip) {
    await limit("asv_otp_rl_order_" + (await sha(ip)).slice(0, 32), 10, 36e5);
    const c = b.customer || {}, email = normEmail(c.email);
    if (!str(c.name, 200)) fail(400, "\u304A\u540D\u524D\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    if (!email) fail(400, "\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u3092\u6B63\u3057\u304F\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) fail(400, "\u30A2\u30A4\u30C6\u30E0\u3092\u9078\u3093\u3067\u304F\u3060\u3055\u3044");
    const shop = await loadShop(), st = settingsOf(shop), all = shop?.items || [];
    if (!all.length) fail(503, "\u305F\u3060\u3044\u307E\u6CE8\u6587\u3092\u53D7\u3051\u4ED8\u3051\u3067\u304D\u307E\u305B\u3093");
    const now = new Date(Date.now() + 9 * 36e5);
    const p2 = (n) => String(n).padStart(2, "0");
    const stamp = `${String(now.getUTCFullYear()).slice(2)}${p2(now.getUTCMonth() + 1)}${p2(now.getUTCDate())}`;
    const rnd = [...crypto.getRandomValues(new Uint8Array(4))].map((x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
    const no = `GL-${stamp}-${rnd}`, oid = `asv_order_${stamp}${p2(now.getUTCHours())}${p2(now.getUTCMinutes())}${p2(now.getUTCSeconds())}_${rnd}`, sfx = oid.slice(10);
    let total = 0, nf = 0;
    const items = b.items.map((li) => {
      const it = all.find((x) => x.id === li.id);
      if (!it || it.hidden) fail(409, `\u300C${str(li.name, 60)}\u300D\u306F\u73FE\u5728\u3054\u6CE8\u6587\u3044\u305F\u3060\u3051\u307E\u305B\u3093`);
      const vi = it.v ? it.v.findIndex((v) => v[0] === li.variant) : -1;
      if (it.v && vi < 0) fail(409, `\u300C${it.name}\u300D\u306E\u4ED5\u69D8\u304C\u5909\u66F4\u3055\u308C\u3066\u3044\u307E\u3059\u3002\u30DA\u30FC\u30B8\u3092\u8AAD\u307F\u8FBC\u307F\u76F4\u3057\u3066\u304F\u3060\u3055\u3044`);
      const colors = Array.isArray(it.colors) ? it.colors : [];
      if (colors.length && !colors.includes(li.color)) fail(409, `\u300C${it.name}\u300D\u306E\u30AB\u30E9\u30FC\u3092\u9078\u3073\u76F4\u3057\u3066\u304F\u3060\u3055\u3044`);
      const qty = Math.floor(+li.qty), qe = P.qtyError(it, qty, st);
      if (qe) fail(400, qe);
      const unit = P.unitPrice(it, vi, qty, st);
      total += unit * qty;
      const files = (Array.isArray(li.files) ? li.files : []).slice(0, 20).map((f) => {
        const type = str(f.type, 100), size = Math.floor(+f.size || 0), img = /^image\/(jpeg|png|webp|gif)$/.test(type);
        if (size > (img ? IMG_MAX : FILE_MAX)) fail(413, `\u300C${str(f.name, 60)}\u300D\u306F\u5927\u304D\u3059\u304E\u307E\u3059\uFF08\u5199\u771F\u4EE5\u5916\u306E\u30C7\u30FC\u30BF\u306F10MB\u307E\u3067\uFF09`);
        const n = ++nf, name = str(f.name, 120) || "file";
        return { key: `asv_ofile_${sfx}_${n}`, name, type, path: `${sfx}/f${n}_${safeName(name)}` };
      });
      if (nf > 40) fail(400, "\u6DFB\u4ED8\u304C\u591A\u3059\u304E\u307E\u3059\uFF0840\u70B9\u307E\u3067\uFF09");
      return { id: it.id, name: it.name, variant: vi >= 0 ? it.v[vi][0] : "", ...colors.length ? { color: li.color } : {}, lead: it.consult ? "\u3054\u76F8\u8AC7" : P.leadText(it, st), qty, unit, listCost: P.listCost(it, vi), note: str(li.note, 2e3), files, ...it.consult ? { consult: true } : {} };
    });
    const consult = items.some((i) => i.consult);
    const coupon = b.coupon ? await resolveCoupon(String(b.coupon), email, st) : null;
    const boxLines = items.map((i) => ({ qty: i.qty, box: all.find((x) => x.id === i.id)?.box }));
    const T = P.totals(total, coupon ? P.couponDiscount(total, coupon, st) : 0, st, P.shipFee(boxLines, st));
    const fee = T.ship, tax = T.tax;
    const ship = shipOf(b.ship);
    const cust = { name: str(c.name, 200), email, ship, kumi: str(c.kumi, 50), contact: str(c.contact, 300), due: str(c.due, 20), use: str(c.use, 500), memo: str(c.memo, 4e3) };
    if (cust.due) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cust.due)) fail(400, "\u304A\u53D7\u3051\u53D6\u308A\u5E0C\u671B\u65E5\u304C\u6B63\u3057\u304F\u3042\u308A\u307E\u305B\u3093");
      const earliest = new Date(Date.now() + 9 * 36e5 + (P.readyDays(items.map((i) => all.find((x) => x.id === i.id)), st) - 1) * DAY).toISOString().slice(0, 10);
      if (cust.due < earliest) fail(400, `\u304A\u53D7\u3051\u53D6\u308A\u5E0C\u671B\u65E5\u306F${+earliest.slice(5, 7)}\u6708${+earliest.slice(8, 10)}\u65E5\u4EE5\u964D\u3092\u9078\u3093\u3067\u304F\u3060\u3055\u3044`);
    }
    const lines = items.map((i) => `\u30FB${P.lineName(i)}\u3000${i.qty}\u500B \xD7 ${i.consult ? "\u304A\u898B\u7A4D\u3082\u308A" : yen(i.unit) + " = " + yen(i.unit * i.qty)}
\u3000\u7D0D\u671F\u76EE\u5B89\uFF1A${i.lead}
\u3000\u6DFB\u4ED8\uFF1A${i.files.length}\u70B9${i.note ? "\n\u3000\u3054\u8981\u671B\uFF1A" + i.note : ""}`);
    const summary = [`\u3010${st.brand} \u5C0F\u30ED\u30C3\u30C8\u30B0\u30C3\u30BA \u3054\u6CE8\u6587\u3011`, "", `\u53D7\u4ED8\u756A\u53F7\uFF1A${no}`, `\u304A\u540D\u524D\uFF1A${cust.name}`, `\u6240\u5C5E\uFF1A${cust.kumi || "\u2014"}`, `\u30E1\u30FC\u30EB\uFF1A${email}`, `\u304A\u53D7\u3051\u53D6\u308A\u5E0C\u671B\u65E5\uFF1A${cust.due || "\u672A\u5B9A"}`, "", "\u25A0\u304A\u5C4A\u3051\u5148", shipText(ship), `\u7528\u9014\uFF1A${cust.use || "\u2014"}`, "", "\u25A0\u3054\u6CE8\u6587\u30A2\u30A4\u30C6\u30E0", ...lines, "", ...consult ? ["\u203B\u30AA\u30FC\u30C0\u30FC\u76F8\u8AC7\u3092\u542B\u3080\u305F\u3081\u3001\u91D1\u984D\u306F\u304A\u898B\u7A4D\u3082\u308A\u306E\u3042\u3068\u306B\u78BA\u5B9A\u3057\u307E\u3059"] : [], `\u5C0F\u8A08\uFF1A${yen(total)}`, ...coupon ? [`${coupon.label}\uFF1A${consult ? `\u304A\u898B\u7A4D\u3082\u308A\u304B\u3089${coupon.pct}%\u5F15\u304D` : "\u2212" + yen(T.discount)}`] : [], ...fee ? [`\u9001\u6599\uFF1A${yen(fee)}\uFF08${P.boxes(boxLines, st)}\u7BB1\uFF09`] : [], `\u6D88\u8CBB\u7A0E\uFF1A${yen(tax)}`, `\u5408\u8A08\uFF1A${yen(T.total)}\uFF08\u7A0E\u8FBC\u30FB\u30C7\u30B6\u30A4\u30F3\u8CBB\u30FBOPP\u888B\u8FBC\u307F\uFF09`, "", "\u25A0\u5168\u4F53\u306E\u3054\u8981\u671B", cust.memo || "\u2014"].join("\n");
    if (coupon && coupon.kind !== "referral") await claimCoupon(coupon.code, no);
    await kvPut(oid, {
      no,
      at: (/* @__PURE__ */ new Date()).toISOString(),
      brand: st.brand,
      customer: cust,
      items,
      total,
      discount: T.discount,
      ship: fee,
      tax,
      summary,
      v: 2,
      ...consult ? { consult: { state: "asking" } } : {},
      ...coupon ? { coupon: { code: coupon.code, kind: coupon.kind, pct: coupon.pct, cap: coupon.cap ?? null, label: coupon.label } } : {},
      ...coupon && coupon.kind === "referral" ? { referral: { code: coupon.code, by: coupon.by, rewarded: false } } : {}
    });
    if (b.saveShip) {
      const t = await unsign(b.token);
      if (t && t.k === "s" && t.e === email) await addAddress(email, ship).catch((e) => console.error(e));
    }
    const ticket = await sign({ k: "up", o: oid, exp: Date.now() + 3 * 36e5 });
    const payTicket = await sign({ k: "pay", o: oid, exp: Date.now() + 2 * DAY });
    const uploads = [];
    for (const f of items.flatMap((i) => i.files)) uploads.push({ key: f.key, url: await signUpload(f.path) });
    try {
      await sendMail(email, `\u3010${st.brand}\u3011${consult ? "\u3054\u76F8\u8AC7" : "\u3054\u6CE8\u6587"}\u3092\u53D7\u3051\u4ED8\u3051\u307E\u3057\u305F\uFF08${no}\uFF09`, `${cust.name} \u69D8

${consult ? "\u30AA\u30FC\u30C0\u30FC\u76F8\u8AC7\u3092\u3042\u308A\u304C\u3068\u3046\u3054\u3056\u3044\u307E\u3059\u3002\u4EE5\u4E0B\u306E\u5185\u5BB9\u3067\u53D7\u3051\u4ED8\u3051\u307E\u3057\u305F\u3002\n\u88FD\u4F5C\u3067\u304D\u308B\u304B\u3069\u3046\u304B\u3068\u91D1\u984D\u3092\u78BA\u8A8D\u3057\u3066\u3001\u30DE\u30A4\u30DA\u30FC\u30B8\u306E\u30E1\u30C3\u30BB\u30FC\u30B8\u3067\u3054\u9023\u7D61\u3057\u307E\u3059\u3002\u304A\u652F\u6255\u3044\u306F\u3001\u304A\u898B\u7A4D\u3082\u308A\u306B\u3054\u7D0D\u5F97\u3044\u305F\u3060\u3044\u3066\u304B\u3089\u3067\u3059\u3002" : "\u3054\u6CE8\u6587\u3042\u308A\u304C\u3068\u3046\u3054\u3056\u3044\u307E\u3059\u3002\u4EE5\u4E0B\u306E\u5185\u5BB9\u3067\u53D7\u3051\u4ED8\u3051\u307E\u3057\u305F\u3002\n\u5185\u5BB9\u3092\u78BA\u8A8D\u306E\u3046\u3048\u3001\u30C7\u30B6\u30A4\u30F3\u306E\u3054\u76F8\u8AC7\u306B\u3064\u3044\u3066\u3054\u9023\u7D61\u3057\u307E\u3059\u3002"}

${summary}

${NOTICE}

\u25A0\u3054\u6CE8\u6587\u306E\u72B6\u6CC1\u306F\u30DE\u30A4\u30DA\u30FC\u30B8\u3067\u78BA\u8A8D\u3067\u304D\u307E\u3059
${MYPAGE}
\uFF08\u3053\u306E\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u3067\u30ED\u30B0\u30A4\u30F3\u3067\u304D\u307E\u3059\uFF09${FOOT}`);
      if (ADMINS[0]) await sendMail(ADMINS[0], `\u65B0\u3057\u3044\u5C0F\u30ED\u30C3\u30C8${consult ? "\u306E\u30AA\u30FC\u30C0\u30FC\u76F8\u8AC7" : "\u6CE8\u6587"} ${no}\uFF08${cust.name}\uFF09`, summary + `

\u7BA1\u7406\u753B\u9762\uFF1A${SITE}/ledger-q7v2k9/order/`);
    } catch (e) {
      console.error(e);
    }
    return { order: oid, no, ticket, payTicket, files: items.flatMap((i) => i.files.map((f) => f.key)), uploads, total: T.total, consult };
  }
  async function upFile(b) {
    const t = await unsign(b.ticket);
    if (!t || t.k !== "up") fail(403, "\u6DFB\u4ED8\u306E\u53D7\u4ED8\u6642\u9593\u304C\u904E\u304E\u307E\u3057\u305F\u3002\u304A\u624B\u6570\u3067\u3059\u304C\u3001\u3054\u9023\u7D61\u304F\u3060\u3055\u3044");
    const o = await kvGet(t.o), key = String(b.key || "");
    const f = o && (o.items || []).flatMap((i) => i.files || []).find((x) => x.key === key);
    if (!f) fail(400, "\u6DFB\u4ED8\u306E\u9001\u308A\u5148\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
    const old = await kvGet(key);
    if (old && (old.data || old.path)) fail(409, "\u3053\u306E\u6DFB\u4ED8\u306F\u3059\u3067\u306B\u53D7\u3051\u53D6\u3063\u3066\u3044\u307E\u3059");
    return { o: t.o, f };
  }
  async function fileDone(b) {
    const { o, f } = await upFile(b);
    if (!f.path) fail(400, "\u6DFB\u4ED8\u306E\u9001\u308A\u5148\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
    const size = await objectSize(f.path);
    if (size < 0) fail(400, "\u6DFB\u4ED8\u304C\u5C4A\u3044\u3066\u3044\u307E\u305B\u3093\u3002\u3082\u3046\u4E00\u5EA6\u304A\u8A66\u3057\u304F\u3060\u3055\u3044");
    if (size > (/^image\/(jpeg|png|webp|gif)$/.test(f.type || "") ? IMG_MAX : FILE_MAX)) fail(413, `\u300C${f.name}\u300D\u306F\u5927\u304D\u3059\u304E\u307E\u3059\uFF08\u5199\u771F\u4EE5\u5916\u306E\u30C7\u30FC\u30BF\u306F10MB\u307E\u3067\uFF09`);
    await kvPut(f.key, { order: o, name: f.name, type: f.type || "application/octet-stream", path: f.path, size });
    return { ok: true };
  }
  async function upload(b) {
    const { o, f } = await upFile(b);
    const data = String(b.data || ""), d = fromDataUrl(data);
    if (!d || d.bytes.length > IMG_MAX) fail(413, "\u30D5\u30A1\u30A4\u30EB\u304C\u5927\u304D\u3059\u304E\u307E\u3059");
    const path = f.path || `${o.slice(10)}/${f.key}`;
    await putObject(path, d.bytes, f.type || d.type);
    await kvPut(f.key, { order: o, name: f.name, type: f.type || d.type, path, size: d.bytes.length });
    return { ok: true };
  }
  async function otpSend(b, ip) {
    const email = normEmail(b.email);
    if (!email) fail(400, "\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u3092\u6B63\u3057\u304F\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    if (!RESEND) fail(503, "\u305F\u3060\u3044\u307E\u30ED\u30B0\u30A4\u30F3\u3067\u304D\u307E\u305B\u3093\uFF08\u30E1\u30FC\u30EB\u306E\u6E96\u5099\u4E2D\uFF09");
    await limit("asv_otp_rl_ip_" + (await sha(ip)).slice(0, 32), 20, 36e5);
    const k = "asv_otp_" + (await sha(email)).slice(0, 40), rec = await kvGet(k) || {};
    const sent = (rec.sent || []).filter((x) => Date.now() - x < 36e5);
    if (sent.length && Date.now() - sent[sent.length - 1] < 6e4) fail(429, "\u30B3\u30FC\u30C9\u3092\u9001\u3063\u305F\u3070\u304B\u308A\u3067\u3059\u30021\u5206\u307B\u3069\u5F85\u3063\u3066\u304B\u3089\u304A\u8A66\u3057\u304F\u3060\u3055\u3044");
    if (sent.length >= 5) fail(429, "\u30B3\u30FC\u30C9\u306E\u9001\u4FE1\u56DE\u6570\u304C\u591A\u3059\u304E\u307E\u3059\u30021\u6642\u9593\u307B\u3069\u3042\u3051\u3066\u304B\u3089\u304A\u8A66\u3057\u304F\u3060\u3055\u3044");
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1e6, code = String(n).padStart(6, "0");
    sent.push(Date.now());
    await kvPut(k, { h: await sha(code + "|" + email), exp: Date.now() + 10 * 6e4, tries: 0, sent });
    const ok = await sendMail(email, `\u30ED\u30B0\u30A4\u30F3\u30B3\u30FC\u30C9\uFF1A${code}`, `${BRAND} \u30DE\u30A4\u30DA\u30FC\u30B8\u306E\u30ED\u30B0\u30A4\u30F3\u30B3\u30FC\u30C9\u3067\u3059\u3002

\u3000${code}

10\u5206\u4EE5\u5185\u306B\u3001\u30ED\u30B0\u30A4\u30F3\u753B\u9762\u306B\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002
\u304A\u5FC3\u5F53\u305F\u308A\u304C\u306A\u3044\u5834\u5408\u306F\u3001\u3053\u306E\u30E1\u30FC\u30EB\u3092\u7834\u68C4\u3057\u3066\u304F\u3060\u3055\u3044\u3002${FOOT}`);
    if (!ok) fail(502, "\u30E1\u30FC\u30EB\u3092\u9001\u308C\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u6642\u9593\u3092\u304A\u3044\u3066\u304A\u8A66\u3057\u304F\u3060\u3055\u3044");
    return { ok: true };
  }
  async function otpVerify(b) {
    const email = normEmail(b.email), code = String(b.code || "").replace(/\D/g, "");
    if (!email || code.length !== 6) fail(400, "6\u6841\u306E\u30B3\u30FC\u30C9\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    const k = "asv_otp_" + (await sha(email)).slice(0, 40), rec = await kvGet(k);
    if (!rec || !rec.h || rec.exp < Date.now()) fail(400, "\u30B3\u30FC\u30C9\u306E\u6709\u52B9\u671F\u9650\u304C\u5207\u308C\u3066\u3044\u307E\u3059\u3002\u3082\u3046\u4E00\u5EA6\u30B3\u30FC\u30C9\u3092\u9001\u3063\u3066\u304F\u3060\u3055\u3044");
    if (rec.tries >= 5) fail(429, "\u5165\u529B\u306E\u56DE\u6570\u304C\u591A\u3059\u304E\u307E\u3059\u3002\u3082\u3046\u4E00\u5EA6\u30B3\u30FC\u30C9\u3092\u9001\u3063\u3066\u304F\u3060\u3055\u3044");
    if (!same(rec.h, await sha(code + "|" + email))) {
      rec.tries = (rec.tries || 0) + 1;
      await kvPut(k, rec);
      fail(400, "\u30B3\u30FC\u30C9\u304C\u9055\u3044\u307E\u3059");
    }
    await kvPut(k, { sent: rec.sent || [] });
    const admin = ADMINS.includes(email);
    const days = b.keep === true ? 30 : b.keep === false ? 1 : admin ? 30 : 60;
    const token = await sign({ k: "s", e: email, r: admin ? "admin" : "c", exp: Date.now() + days * DAY });
    return { token, email, admin };
  }
  var msgKey = (order) => "asv_omsg_" + order.slice(10);
  async function msgs(order) {
    return (await kvGet(msgKey(order)) || { m: [] }).m || [];
  }
  async function postMsg(order, from, text, o) {
    const t = str(text, 4e3);
    if (!t) fail(400, "\u30E1\u30C3\u30BB\u30FC\u30B8\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    const k = msgKey(order), rec = await kvGet(k) || { m: [] };
    rec.m = [...rec.m || [], { f: from, t, at: (/* @__PURE__ */ new Date()).toISOString() }].slice(-500);
    await kvPut(k, rec);
    o = o || await kvGet(order);
    try {
      if (from === "c" && ADMINS[0]) await sendMail(ADMINS[0], `\u30E1\u30C3\u30BB\u30FC\u30B8\uFF1A${o?.no}\uFF08${o?.customer?.name || ""}\uFF09`, `${o?.no} \u306E\u304A\u5BA2\u69D8\u304B\u3089\u30E1\u30C3\u30BB\u30FC\u30B8\u304C\u5C4A\u304D\u307E\u3057\u305F\u3002

${t}

\u7BA1\u7406\u753B\u9762\uFF1A${SITE}/ledger-q7v2k9/order/`);
      const email = normEmail(o?.customer?.email);
      if (from === "a" && email) await sendMail(email, `\u3010${o?.brand || BRAND}\u3011\u30E1\u30C3\u30BB\u30FC\u30B8\u304C\u5C4A\u3044\u3066\u3044\u307E\u3059\uFF08${o?.no}\uFF09`, `${o?.customer?.name || ""} \u69D8

\u3054\u6CE8\u6587\uFF08${o?.no}\uFF09\u306B\u3064\u3044\u3066\u3001\u30E1\u30C3\u30BB\u30FC\u30B8\u3092\u304A\u9001\u308A\u3057\u307E\u3057\u305F\u3002

${t}

\u304A\u8FD4\u4E8B\u306F\u30DE\u30A4\u30DA\u30FC\u30B8\u306E\u30E1\u30C3\u30BB\u30FC\u30B8\u304B\u3089\u304A\u9001\u308A\u304F\u3060\u3055\u3044\u3002
${MYPAGE}${FOOT}`);
    } catch (e) {
      console.error(e);
    }
    return rec.m;
  }
  async function quote(b) {
    const order = String(b.order || ""), o = await kvGet(order);
    if (!o || !o.items || !o.consult) fail(400, "\u30AA\u30FC\u30C0\u30FC\u76F8\u8AC7\u306E\u6CE8\u6587\u3067\u306F\u3042\u308A\u307E\u305B\u3093");
    if (o.consult.state === "accepted") fail(409, "\u304A\u5BA2\u69D8\u304C\u3059\u3067\u306B\u6CE8\u6587\u3092\u78BA\u5B9A\u3057\u3066\u3044\u307E\u3059");
    if (!b.ok) {
      o.consult = { ...o.consult, state: "declined", at: (/* @__PURE__ */ new Date()).toISOString() };
      await kvPut(order, o);
      await postMsg(order, "a", str(b.message, 4e3) || "\u3054\u76F8\u8AC7\u306E\u5185\u5BB9\u3092\u78BA\u8A8D\u3057\u307E\u3057\u305F\u304C\u3001\u4ECA\u56DE\u306F\u88FD\u4F5C\u304C\u96E3\u3057\u3044\u305F\u3081\u3001\u304A\u898B\u7A4D\u3082\u308A\u3092\u304A\u51FA\u3057\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u7533\u3057\u8A33\u3042\u308A\u307E\u305B\u3093\u3002", o);
      return { ok: true };
    }
    const shop = await loadShop(), st = settingsOf(shop);
    for (const l of b.lines || []) {
      const it = o.items[+l.i];
      if (!it || !it.consult) continue;
      const unit = Math.round(+l.unit), qty = Math.floor(+l.qty);
      if (!(unit > 0 && unit < 1e7) || !(qty > 0 && qty <= 1e5)) fail(400, "\u5358\u4FA1\u3068\u6570\u91CF\u3092\u6B63\u3057\u304F\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
      it.unit = unit;
      it.qty = qty;
      it.quoted = true;
      if (l.lead) it.lead = str(l.lead, 40);
    }
    if (o.items.some((i) => i.consult && !i.quoted)) fail(400, "\u3059\u3079\u3066\u306E\u76F8\u8AC7\u30A2\u30A4\u30C6\u30E0\u306B\u91D1\u984D\u3092\u5165\u308C\u3066\u304F\u3060\u3055\u3044");
    o.total = o.items.reduce((a, i) => a + i.unit * i.qty, 0);
    const T = P.totals(o.total, o.coupon ? P.couponDiscount(o.total, o.coupon, st) : 0, st, P.shipFee(o.items.map((i) => ({ qty: i.qty, box: (shop?.items || []).find((x) => x.id === i.id)?.box })), st));
    o.discount = T.discount;
    o.ship = T.ship;
    o.tax = T.tax;
    o.consult = { ...o.consult, state: "quoted", at: (/* @__PURE__ */ new Date()).toISOString() };
    await kvPut(order, o);
    const detail = o.items.map((i) => `\u30FB${P.lineName(i)}\u3000${i.qty}\u500B \xD7 ${yen(i.unit)} = ${yen(i.unit * i.qty)}`).join("\n");
    await postMsg(order, "a", `\u304A\u898B\u7A4D\u3082\u308A\u3092\u304A\u9001\u308A\u3057\u307E\u3059\u3002

${detail}${o.discount ? `
${o.coupon.label}\uFF1A\u2212${yen(o.discount)}` : ""}${o.ship ? `
\u9001\u6599\uFF1A${yen(o.ship)}` : ""}
\u6D88\u8CBB\u7A0E\uFF1A${yen(o.tax)}
\u5408\u8A08\uFF1A${yen(T.total)}\uFF08\u7A0E\u8FBC\uFF09${str(b.message, 2e3) ? "\n\n" + str(b.message, 2e3) : ""}

\u3053\u306E\u5185\u5BB9\u3067\u3088\u308D\u3057\u3051\u308C\u3070\u3001\u30DE\u30A4\u30DA\u30FC\u30B8\u306E\u300C\u3053\u306E\u5185\u5BB9\u3067\u6CE8\u6587\u3059\u308B\u300D\u3092\u62BC\u3057\u3066\u304F\u3060\u3055\u3044\u3002`, o);
    return { ok: true };
  }
  async function accept(email, order, mine) {
    const o = await mine(order);
    if (!o.consult || o.consult.state !== "quoted") fail(409, "\u304A\u898B\u7A4D\u3082\u308A\u304C\u307E\u3060\u5C4A\u3044\u3066\u3044\u306A\u3044\u304B\u3001\u3059\u3067\u306B\u78BA\u5B9A\u3057\u3066\u3044\u307E\u3059");
    o.consult = { ...o.consult, state: "accepted", acceptedAt: (/* @__PURE__ */ new Date()).toISOString() };
    await kvPut(order, o);
    try {
      if (ADMINS[0]) await sendMail(ADMINS[0], `\u30AA\u30FC\u30C0\u30FC\u76F8\u8AC7\u304C\u6CE8\u6587\u306B\u306A\u308A\u307E\u3057\u305F\uFF1A${o.no}\uFF08${o.customer?.name || ""}\uFF09`, `${o.no} \u306E\u304A\u5BA2\u69D8\u304C\u3001\u304A\u898B\u7A4D\u3082\u308A\uFF08${yen(o.total - (o.discount || 0) + o.ship + o.tax)}\uFF09\u3067\u6CE8\u6587\u3092\u78BA\u5B9A\u3057\u307E\u3057\u305F\u3002

\u7BA1\u7406\u753B\u9762\uFF1A${SITE}/ledger-q7v2k9/order/`);
    } catch (e) {
      console.error(e);
    }
    return { ok: true };
  }
  async function conf() {
    return await kvGet("asv_oconf") || {};
  }
  async function gateEnter(b, ip) {
    await limit("asv_otp_rl_gate_" + (await sha(ip)).slice(0, 32), 10, 6e5);
    await limit("asv_otp_rl_gate_all", 500, 36e5);
    const c = await conf();
    if (!c.gateHash) fail(503, "\u305F\u3060\u3044\u307E\u6E96\u5099\u4E2D\u3067\u3059");
    if (!same(c.gateHash, await sha(c.gateSalt + "|" + String(b.password || "").normalize("NFKC")))) fail(403, "\u30D1\u30B9\u30EF\u30FC\u30C9\u304C\u9055\u3044\u307E\u3059");
    return { gate: await sign({ k: "gate", v: c.gateVer, exp: Date.now() + 30 * DAY }) };
  }
  async function gateOk(token) {
    const t = await unsign(token), c = await conf();
    return !!(t && t.k === "gate" && c.gateHash && t.v === c.gateVer);
  }
  async function gateSet(b) {
    const pw = String(b.password || "").normalize("NFKC");
    if (pw.length < 6) fail(400, "\u30D1\u30B9\u30EF\u30FC\u30C9\u306F6\u6587\u5B57\u4EE5\u4E0A\u306B\u3057\u3066\u304F\u3060\u3055\u3044");
    const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
    const c = await conf();
    await kvPut("asv_oconf", { ...c, gateSalt: salt, gateHash: await sha(salt + "|" + pw), gateVer: (c.gateVer || 0) + 1, gateAt: (/* @__PURE__ */ new Date()).toISOString() });
    return { ok: true };
  }
  var STAFF_STATUS = ["\u30C7\u30B6\u30A4\u30F3\u4E2D", "\u88FD\u4F5C\u4E2D"];
  var ORDER_KEY = /^asv_order_[0-9]{12}_[A-Z0-9]{4}$/;
  async function staffSet(b) {
    const pw = String(b.password || "").normalize("NFKC").trim();
    if (pw.length < 4) fail(400, "\u30D1\u30B9\u30EF\u30FC\u30C9\u306F4\u6587\u5B57\u4EE5\u4E0A\u306B\u3057\u3066\u304F\u3060\u3055\u3044");
    const salt = b64u(crypto.getRandomValues(new Uint8Array(16))), c = await conf();
    await kvPut("asv_oconf", { ...c, staffSalt: salt, staffHash: await sha(salt + "|" + pw), staffVer: (c.staffVer || 0) + 1, staffAt: (/* @__PURE__ */ new Date()).toISOString() });
    await kvPut("asv_otp_rl_staff_fail", { t: [] });
    return { ok: true };
  }
  async function staffLogin(b, ip) {
    await limit("asv_otp_rl_staff_" + (await sha(ip)).slice(0, 32), 5, 6e5);
    const fk = "asv_otp_rl_staff_fail", fr = await kvGet(fk) || {}, fails = (fr.t || []).filter((x) => Date.now() - x < DAY);
    if (fails.length >= 30) fail(429, "\u30ED\u30C3\u30AF\u4E2D\u3067\u3059\u3002\u7BA1\u7406\u8005\u306B\u9023\u7D61\u3057\u3066\u304F\u3060\u3055\u3044");
    const c = await conf();
    if (!c.staffHash) fail(503, "\u30B9\u30BF\u30C3\u30D5\u7528\u30D1\u30B9\u30EF\u30FC\u30C9\u304C\u307E\u3060\u8A2D\u5B9A\u3055\u308C\u3066\u3044\u307E\u305B\u3093");
    if (!same(c.staffHash, await sha(c.staffSalt + "|" + String(b.password || "").normalize("NFKC").trim()))) {
      fails.push(Date.now());
      await kvPut(fk, { t: fails });
      if (fails.length >= 30 && ADMINS[0]) {
        try {
          await sendMail(ADMINS[0], "\u30A2\u30C8\u30EA\u30A8\u306E\u30B9\u30BF\u30C3\u30D5\u30DA\u30FC\u30B8\u304C\u30ED\u30C3\u30AF\u3055\u308C\u307E\u3057\u305F", `\u30B9\u30BF\u30C3\u30D5\u7528\u30D1\u30B9\u30EF\u30FC\u30C9\u306E\u5165\u529B\u30DF\u30B9\u304C24\u6642\u9593\u306730\u56DE\u3092\u8D85\u3048\u305F\u305F\u3081\u3001\u30B9\u30BF\u30C3\u30D5\u30DA\u30FC\u30B8\u3092\u30ED\u30C3\u30AF\u3057\u307E\u3057\u305F\u3002
\u5FC3\u5F53\u305F\u308A\u304C\u306A\u3051\u308C\u3070\u3001\u7BA1\u7406\u753B\u9762\u306E\u300C\u30AF\u30FC\u30DD\u30F3\u30FB\u5165\u5834\u300D\u3067\u30B9\u30BF\u30C3\u30D5\u7528\u30D1\u30B9\u30EF\u30FC\u30C9\u3092\u5909\u3048\u3066\u304F\u3060\u3055\u3044\uFF08\u5909\u3048\u308B\u3068\u30ED\u30C3\u30AF\u3082\u89E3\u9664\u3055\u308C\u307E\u3059\uFF09\u3002
${SITE}/ledger-q7v2k9/order/`);
        } catch (e) {
          console.error(e);
        }
      }
      fail(403, "\u30D1\u30B9\u30EF\u30FC\u30C9\u304C\u9055\u3044\u307E\u3059");
    }
    return { token: await sign({ k: "st", v: c.staffVer, exp: Date.now() + 30 * DAY }) };
  }
  async function staffOk(t) {
    const c = await conf();
    return !!(t && t.k === "st" && c.staffHash && t.v === c.staffVer);
  }
  function staffOrder(k, v) {
    const c = v.customer || {};
    const sales = (v.items || []).reduce((a, i) => a + (+i.unit || 0) * (+i.qty || 0), 0) - (+v.discount || 0);
    return {
      key: k,
      no: v.no,
      at: v.at,
      sales,
      name: c.name || "",
      kumi: c.kumi || "",
      due: c.due || "",
      use: c.use || "",
      memo: c.memo || "",
      consult: v.consult ? { state: v.consult.state } : null,
      items: (v.items || []).map((i) => ({ name: i.name, variant: i.variant || "", color: i.color || "", qty: i.qty, lead: i.lead || "", note: i.note || "", files: (i.files || []).map((f) => ({ key: f.key, name: f.name, type: f.type })) }))
    };
  }
  function staffSplit(k, v, meta, shop) {
    const items = shop?.items || [], st = settingsOf(shop);
    const o = { discount: v.discount, ship: v.ship, tax: v.tax, items: (v.items || []).map((i) => {
      if (i.listCost != null) return i;
      const it = items.find((x2) => x2.id === i.id), vi = it && it.v ? it.v.map((x2) => x2[0]).indexOf(i.variant) : -1;
      return { unit: i.unit, qty: i.qty, listCost: it ? P.listCost(it, vi) : 0 };
    }) };
    const x = P.split(o, (meta?.acct || {})[k], st);
    return { sales: x.sales, base: x.base, pool: x.pool, yuki: x.yuki, mitsui: x.mitsui, design: x.designNet, cost: x.cost, estimated: !!x.estimated, pct: [st.sharePool, st.shareYuki, st.shareMitsui], costRatio: st.costRatio, designFee: st.designFee };
  }
  async function staffApi(a, b) {
    if (a === "st_data") {
      const [rows, meta, appr, msg, shop] = await Promise.all([kvList("asv_order_"), kvGet("asv_order_meta"), kvList("asv_oappr_"), kvList("asv_omsg_"), loadShop()]);
      const m = meta || {}, by = (x, n) => Object.fromEntries(x.map((r) => [r.key.slice(n), r.value]));
      return {
        orders: rows.filter((r) => ORDER_KEY.test(r.key) && r.value && r.value.items).map((r) => ({ ...staffOrder(r.key, r.value), x: staffSplit(r.key, r.value, meta, shop) })),
        status: m.status || {},
        proof: m.proof || {},
        track: Object.fromEntries(Object.entries(m.track || {}).map(([k, t]) => [k, { carrier: t?.carrier || "", no: t?.no || "" }])),
        appr: by(appr, 10),
        msgs: Object.fromEntries(msg.map((r) => [r.key.slice(9), r.value && r.value.m || []])),
        statuses: STAFF_STATUS
      };
    }
    if (a === "st_get") {
      const key = String(b.key || "");
      if (!/^asv_o(file|proof)_[0-9]{12}_[A-Z0-9]{4}_/.test(key)) fail(400, "\u30D5\u30A1\u30A4\u30EB\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
      return { value: await withUrl(await kvGet(key)) };
    }
    const order = String(b.order || "");
    if (!ORDER_KEY.test(order) || !await kvGet(order)) fail(404, "\u6CE8\u6587\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
    if (a === "st_status") {
      if (!STAFF_STATUS.includes(b.status)) fail(400, "\u3053\u306E\u72B6\u6CC1\u306B\u306F\u5909\u3048\u3089\u308C\u307E\u305B\u3093");
      const m = await kvGet("asv_order_meta") || {};
      m.status = { ...m.status || {}, [order]: b.status };
      await kvPut("asv_order_meta", m);
      return { ok: true };
    }
    if (a === "st_proof_file") {
      const key = String(b.key || ""), mt = key.match(/^asv_oproof_([0-9]{12}_[A-Z0-9]{4})_[0-9]{1,3}_[0-9]{1,2}$/);
      if (!mt || "asv_order_" + mt[1] !== order) fail(400, "\u30D5\u30A1\u30A4\u30EB\u306E\u540D\u524D\u304C\u6B63\u3057\u304F\u3042\u308A\u307E\u305B\u3093");
      if (typeof b.data !== "string" || !/^data:image\/jpeg;base64,/.test(b.data) || b.data.length > 8 * MB) fail(400, "\u753B\u50CF\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F");
      await kvPut(key, await storeHeavy(key, { name: str(b.name, 200), type: "image/jpeg", data: b.data, thumb: typeof b.thumb === "string" && b.thumb.length < MB ? b.thumb : "" }));
      return { ok: true };
    }
    if (a === "st_proof") {
      const m = await kvGet("asv_order_meta") || {}, cur = (m.proof || {})[order], v = cur ? cur.v + 1 : 1;
      if (+b.v !== v) fail(409, "\u307B\u304B\u306E\u4EBA\u304C\u30C7\u30B6\u30A4\u30F3\u6848\u3092\u9001\u308A\u307E\u3057\u305F\u3002\u30DA\u30FC\u30B8\u3092\u8AAD\u307F\u8FBC\u307F\u76F4\u3057\u3066\u304F\u3060\u3055\u3044");
      const sfx = order.slice(10), files = (Array.isArray(b.files) ? b.files : []).slice(0, 10).map((f) => ({ key: String(f.key || ""), name: str(f.name, 200), type: "image/jpeg" })).filter((f) => f.key.startsWith(`asv_oproof_${sfx}_${v}_`));
      if (!files.length) fail(400, "\u30C7\u30B6\u30A4\u30F3\u6848\u306E\u753B\u50CF\u3092\u9078\u3093\u3067\u304F\u3060\u3055\u3044");
      const note = str(b.note, 2e3);
      m.proof = { ...m.proof || {}, [order]: { v, files, note, at: (/* @__PURE__ */ new Date()).toISOString(), by: "staff" } };
      await kvPut("asv_order_meta", m);
      const mm = await postMsg(order, "a", `\u30C7\u30B6\u30A4\u30F3\u6848\uFF08\u7B2C${v}\u7248\uFF09\u3092\u304A\u9001\u308A\u3057\u307E\u3057\u305F\u3002\u30DE\u30A4\u30DA\u30FC\u30B8\u3067\u3054\u78BA\u8A8D\u306E\u3046\u3048\u3001\u300C\u3053\u306E\u5185\u5BB9\u3067\u9032\u3081\u308B\u300D\u304B\u300C\u4FEE\u6B63\u3092\u304A\u9858\u3044\u3059\u308B\u300D\u3092\u9078\u3093\u3067\u304F\u3060\u3055\u3044\u3002` + (note ? "\n\n" + note : ""));
      return { ok: true, proof: m.proof[order], m: mm };
    }
    if (a === "st_msg") return { m: await postMsg(order, "a", b.text) };
    fail(400, "unknown action");
  }
  var normCode = (c) => c.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);
  async function resolveCoupon(raw, email, st) {
    const code = normCode(raw);
    if (!code) return null;
    const c = await kvGet("asv_ocoupon_" + code);
    if (c && c.code) {
      if (c.off) fail(400, "\u3053\u306E\u30AF\u30FC\u30DD\u30F3\u306F\u4F7F\u3048\u307E\u305B\u3093");
      if (c.expires && c.expires < (/* @__PURE__ */ new Date()).toISOString()) fail(400, "\u30AF\u30FC\u30DD\u30F3\u306E\u6709\u52B9\u671F\u9650\u304C\u5207\u308C\u3066\u3044\u307E\u3059");
      if (c.used) fail(400, "\u3053\u306E\u30AF\u30FC\u30DD\u30F3\u306F\u4F7F\u7528\u6E08\u307F\u3067\u3059");
      if (c.owner && c.owner !== email) fail(400, "\u3053\u306E\u30AF\u30FC\u30DD\u30F3\u306F\u3001\u767A\u884C\u3055\u308C\u305F\u3054\u672C\u4EBA\u306E\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u3067\u306E\u307F\u4F7F\u3048\u307E\u3059");
      return { code, kind: "coupon", pct: +c.pct, cap: c.cap ?? null, label: `\u30AF\u30FC\u30DD\u30F3\uFF08${code}\u30FB${+c.pct}%\u5F15\u304D\uFF09` };
    }
    const r = await kvGet("asv_oref_" + code);
    if (r && r.email) {
      if (r.email === email) fail(400, "\u3054\u81EA\u8EAB\u306E\u7D39\u4ECB\u30B3\u30FC\u30C9\u306F\u4F7F\u3048\u307E\u305B\u3093");
      if (await refUsed(r.email, +st.refMax) >= +st.refMax) fail(400, "\u3053\u306E\u7D39\u4ECB\u30B3\u30FC\u30C9\u306F\u3001\u3054\u7D39\u4ECB\u3067\u304D\u308B\u4E0A\u9650\u306B\u9054\u3057\u3066\u3044\u307E\u3059");
      const prev = await kvList("asv_order_", `&value->customer->>email=eq.${encodeURIComponent(email)}`, "key", 1);
      if (prev.length) fail(400, "\u7D39\u4ECB\u30B3\u30FC\u30C9\u306F\u3001\u521D\u3081\u3066\u306E\u3054\u6CE8\u6587\u3067\u306E\u307F\u4F7F\u3048\u307E\u3059");
      return { code, kind: "referral", by: r.email, pct: +st.refPct, cap: null, label: `\u7D39\u4ECB\u5272\u5F15\uFF08${+st.refPct}%\u5F15\u304D\uFF09` };
    }
    fail(400, "\u30AF\u30FC\u30DD\u30F3\u30FB\u7D39\u4ECB\u30B3\u30FC\u30C9\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
  }
  async function claimCoupon(code, no) {
    const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent("asv_ocoupon_" + code)}&value->>used=is.null`, {
      method: "PATCH",
      headers: { ...H, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ value: { ...await kvGet("asv_ocoupon_" + code), used: 1, usedBy: no, usedAt: (/* @__PURE__ */ new Date()).toISOString() } })
    });
    if (!r.ok || !(await r.json()).length) fail(400, "\u3053\u306E\u30AF\u30FC\u30DD\u30F3\u306F\u4F7F\u7528\u6E08\u307F\u3067\u3059");
  }
  async function refUsed(email, _max) {
    const [rows, meta] = await Promise.all([kvList("asv_order_", `&value->referral->>by=eq.${encodeURIComponent(email)}`, "key", 200), kvGet("asv_order_meta")]);
    const status = meta?.status || {};
    return rows.filter((r) => status[r.key] !== "\u30AD\u30E3\u30F3\u30BB\u30EB").length;
  }
  async function refCodeFor(email) {
    const k = await custKey(email), v = await kvGet(k) || { email, at: (/* @__PURE__ */ new Date()).toISOString() };
    if (v.refCode) return v.refCode;
    let code = "";
    for (let i = 0; i < 5 && !code; i++) {
      const c = "R-" + [...crypto.getRandomValues(new Uint8Array(6))].map((x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
      if (!await kvGet("asv_oref_" + c) && !await kvGet("asv_ocoupon_" + c)) code = c;
    }
    await kvPut("asv_oref_" + code, { email });
    await kvPut(k, { ...v, email, refCode: code });
    return code;
  }
  async function rewardOne(k, st) {
    const o = await kvGet(k);
    if (!o || !o.referral || o.referral.rewarded) return false;
    const code = "THX-" + [...crypto.getRandomValues(new Uint8Array(6))].map((x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
    const expires = new Date(Date.now() + (+st.refDays || 180) * DAY).toISOString();
    o.referral = { ...o.referral, rewarded: code, rewardedAt: (/* @__PURE__ */ new Date()).toISOString() };
    await kvPut(k, o);
    await kvPut("asv_ocoupon_" + code, { code, pct: +st.refPct, owner: o.referral.by, expires, kind: "reward", note: `\u7D39\u4ECB\u306E\u304A\u793C\uFF08${o.no}\uFF09`, at: (/* @__PURE__ */ new Date()).toISOString() });
    try {
      await sendMail(o.referral.by, `\u3010${BRAND}\u3011\u3054\u7D39\u4ECB\u306E\u304A\u793C\u306E\u30AF\u30FC\u30DD\u30F3`, `\u3054\u7D39\u4ECB\u3044\u305F\u3060\u3044\u305F\u65B9\u306E\u304A\u652F\u6255\u3044\u3092\u78BA\u8A8D\u3057\u307E\u3057\u305F\u3002\u3042\u308A\u304C\u3068\u3046\u3054\u3056\u3044\u307E\u3059\u3002
\u304A\u793C\u3068\u3057\u3066\u3001\u6B21\u56DE\u306E\u3054\u6CE8\u6587\u3067\u4F7F\u3048\u308B\u30AF\u30FC\u30DD\u30F3\u3092\u304A\u9001\u308A\u3057\u307E\u3059\u3002

\u30AF\u30FC\u30DD\u30F3\u30B3\u30FC\u30C9\uFF1A${code}
\u5272\u5F15\uFF1A${+st.refPct}%\u30AA\u30D5\uFF08\u6700\u5927${yen(+st.couponCap)}\uFF09
\u6709\u52B9\u671F\u9650\uFF1A${expires.slice(0, 10)}
\u203B1\u56DE\u9650\u308A\u3002\u3053\u306E\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u3067\u306E\u3054\u6CE8\u6587\u306B\u4F7F\u3048\u307E\u3059\u3002\u30DE\u30A4\u30DA\u30FC\u30B8\u306B\u3082\u8868\u793A\u3055\u308C\u307E\u3059\u3002

${SITE}/gl-order-r7m2/${FOOT}`);
    } catch (e) {
      console.error(e);
    }
    return true;
  }
  async function rewardReferrals(meta) {
    const st = settingsOf(await loadShop());
    for (const [k, status] of Object.entries(meta?.status || {})) if (PAID_STATES.includes(status)) await rewardOne(k, st);
  }
  var custKey = async (email) => "asv_ocust_" + (await sha(email)).slice(0, 40);
  async function profileGet(email) {
    const v = await kvGet(await custKey(email));
    return v && v.email ? v : null;
  }
  async function profileSave(email, b) {
    const p = b.profile || {}, old = await profileGet(email) || { at: (/* @__PURE__ */ new Date()).toISOString() };
    const addresses = Array.isArray(p.addresses) ? p.addresses.slice(0, 5).map(shipOf) : old.addresses || [];
    const v = { ...old, email, name: str(p.name, 200), kumi: str(p.kumi, 50), addresses, upd: (/* @__PURE__ */ new Date()).toISOString() };
    if (!v.name) fail(400, "\u304A\u540D\u524D\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    await kvPut(await custKey(email), v);
    return v;
  }
  async function addAddress(email, a) {
    const k = await custKey(email), v = await kvGet(k) || { email, name: "", at: (/* @__PURE__ */ new Date()).toISOString() };
    const same2 = (x) => x.zip === a.zip && x.addr === a.addr && (x.bldg || "") === (a.bldg || "") && x.name === a.name;
    v.addresses = [a, ...(v.addresses || []).filter((x) => !same2(x))].slice(0, 5);
    v.email = email;
    await kvPut(k, v);
  }
  async function guest(b, ip) {
    await limit("asv_otp_rl_guest_" + (await sha(ip)).slice(0, 32), 20, 36e5);
    const no = String(b.no || "").trim().toUpperCase().replace(/\s/g, ""), email = normEmail(b.email);
    if (!/^GL-[0-9]{6}-[A-Z0-9]{4}$/.test(no) || !email) fail(400, "\u53D7\u4ED8\u756A\u53F7\u3068\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044");
    const rows = await kvList("asv_order_", `&value->>no=eq.${encodeURIComponent(no)}`, "key,value", 5);
    const r = rows.find((x) => x.value && x.value.items && normEmail(x.value.customer?.email) === email);
    if (!r) fail(404, "\u3054\u6CE8\u6587\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093\u3002\u53D7\u4ED8\u756A\u53F7\u3068\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u3092\u3054\u78BA\u8A8D\u304F\u3060\u3055\u3044");
    return { token: await sign({ k: "g", o: r.key, e: email, exp: Date.now() + 2 * DAY }), email };
  }
  var adminKey = (k) => typeof k === "string" && k.length < 200 && ADMIN_KEYS.some((p) => k.startsWith(p));
  async function notify(b) {
    const o = await kvGet(String(b.order || ""));
    if (!o || !o.items) fail(404, "\u6CE8\u6587\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
    const email = normEmail(o.customer?.email);
    if (!email) fail(400, "\u3053\u306E\u6CE8\u6587\u306B\u306F\u30E1\u30FC\u30EB\u30A2\u30C9\u30EC\u30B9\u304C\u3042\u308A\u307E\u305B\u3093");
    const [view] = await customerView([{ key: String(b.order), value: o }]);
    const st = view.canceled ? "\u30AD\u30E3\u30F3\u30BB\u30EB" : STAGES[Math.max(0, view.stage)];
    let body = `${o.customer?.name || ""} \u69D8

\u3054\u6CE8\u6587\uFF08${o.no}\uFF09\u306E\u72B6\u6CC1\u304C\u66F4\u65B0\u3055\u308C\u307E\u3057\u305F\u3002

\u73FE\u5728\u306E\u72B6\u6CC1\uFF1A${st}`;
    if (view.proof && !view.approval) body += "\n\n\u30C7\u30B6\u30A4\u30F3\u6848\u3092\u304A\u9001\u308A\u3057\u307E\u3057\u305F\u3002\u30DE\u30A4\u30DA\u30FC\u30B8\u3067\u3054\u78BA\u8A8D\u306E\u3046\u3048\u3001\u300C\u3053\u306E\u5185\u5BB9\u3067\u9032\u3081\u308B\u300D\u304B\u300C\u4FEE\u6B63\u3092\u304A\u9858\u3044\u3059\u308B\u300D\u3092\u9078\u3093\u3067\u304F\u3060\u3055\u3044\u3002";
    if (view.track && view.track.no) body += `

\u767A\u9001\u3057\u307E\u3057\u305F\u3002
\u914D\u9001\u4F1A\u793E\uFF1A${view.track.carrier || "\u2014"}
\u304A\u554F\u3044\u5408\u308F\u305B\u756A\u53F7\uFF1A${view.track.no}`;
    if (str(b.message, 2e3)) body += "\n\n" + str(b.message, 2e3);
    body += `

\u25A0\u30DE\u30A4\u30DA\u30FC\u30B8
${MYPAGE}${FOOT}`;
    const ok = await sendMail(email, `\u3010${o.brand || BRAND}\u3011\u3054\u6CE8\u6587\u306E\u72B6\u6CC1\u306E\u304A\u77E5\u3089\u305B\uFF08${o.no}\uFF09`, body);
    if (!ok) fail(502, "\u30E1\u30FC\u30EB\u3092\u9001\u308C\u307E\u305B\u3093\u3067\u3057\u305F");
    return { ok: true, to: email };
  }
  async function keepPaid(meta) {
    if (!meta || typeof meta !== "object") return meta;
    const paid = await kvList("asv_opaid_", "", "key,value", 1e3);
    meta.status = meta.status || {};
    meta.acct = meta.acct || {};
    for (const p of paid) {
      const k = "asv_order_" + p.key.slice(10);
      if (!p.value?.at) continue;
      if (!meta.status[k] || meta.status[k] === "\u65B0\u898F") meta.status[k] = "\u5165\u91D1\u78BA\u8A8D";
      if (p.value.fee != null && meta.acct[k]?.stripeFee == null) meta.acct[k] = { ...meta.acct[k] || {}, stripeFee: p.value.fee };
    }
    return meta;
  }
  async function checkout(b, s) {
    const order = String(b.order || "");
    const t = await unsign(b.ticket);
    if (!(t && t.k === "pay" && t.o === order)) {
      if (!s || s.k !== "s" && s.k !== "g" || s.k === "g" && s.o !== order) fail(401, "\u30DE\u30A4\u30DA\u30FC\u30B8\u306B\u30ED\u30B0\u30A4\u30F3\u3057\u3066\u304B\u3089\u3001\u304A\u652F\u6255\u3044\u3078\u9032\u3093\u3067\u304F\u3060\u3055\u3044");
      await ownOrder(s.e, order);
    }
    const r = await fetch(`${SB}/functions/v1/create-checkout`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SR, Authorization: `Bearer ${SR}`, "x-internal": SR }, body: JSON.stringify({ order }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.url) fail(r.status >= 400 && r.status < 500 ? r.status : 502, j.error || "\u304A\u652F\u6255\u3044\u30DA\u30FC\u30B8\u3092\u958B\u3051\u307E\u305B\u3093\u3067\u3057\u305F");
    return j;
  }
  Deno.serve(async (req) => {
    const h = cors(req.headers.get("origin"));
    const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") return new Response("ok", { headers: h });
    if (req.method !== "POST") return out({ error: "method" }, 405);
    const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "").split(",").pop().trim() || "unknown";
    try {
      const b = await req.json().catch(() => ({}));
      const a = String(b.action || "");
      if (a === "ping") return out({ ok: true, mail: !!RESEND, gate: !!(await conf()).gateHash });
      if (a === "gate") return out(await gateEnter(b, ip));
      if (a === "reward_paid") {
        if (!same(req.headers.get("x-internal") || "", SR)) fail(403, "forbidden");
        return out({ rewarded: await rewardOne(String(b.order || ""), settingsOf(await loadShop())) });
      }
      const needGate = ["submit", "otp_send", "guest", "coupon_check"].includes(a) && !(a === "otp_send" && ADMINS.includes(normEmail(b.email)));
      if (needGate && !await gateOk(b.gate)) fail(401, "\u5165\u5834\u30D1\u30B9\u30EF\u30FC\u30C9\u3092\u5165\u308C\u3066\u304F\u3060\u3055\u3044");
      if (a === "coupon_check") {
        await limit("asv_otp_rl_cp_" + (await sha(ip)).slice(0, 32), 30, 36e5);
        const st = settingsOf(await loadShop()), c = await resolveCoupon(String(b.code || ""), normEmail(b.email), st);
        return out(c ? { code: c.code, kind: c.kind, pct: c.pct, cap: c.cap ?? +st.couponCap, label: c.label } : { error: "\u30B3\u30FC\u30C9\u3092\u5165\u308C\u3066\u304F\u3060\u3055\u3044" });
      }
      if (a === "submit") return out(await submit(b, ip));
      if (a === "file") return out(await upload(b));
      if (a === "file_done") return out(await fileDone(b));
      if (a === "otp_send") return out(await otpSend(b, ip));
      if (a === "otp_verify") {
        const v = await otpVerify(b);
        return out({ ...v, profile: await profileGet(v.email) });
      }
      if (a === "guest") return out(await guest(b, ip));
      if (a === "checkout") return out(await checkout(b, await unsign(b.token)));
      if (a === "staff_login") return out(await staffLogin(b, ip));
      const s = await unsign(b.token);
      if (a.startsWith("st_")) {
        if (!await staffOk(s)) fail(401, "\u30B9\u30BF\u30C3\u30D5\u7528\u30D1\u30B9\u30EF\u30FC\u30C9\u3092\u5165\u308C\u3066\u304F\u3060\u3055\u3044");
        return out(await staffApi(a, b));
      }
      if (!s || s.k !== "s" && s.k !== "g") fail(401, "\u30ED\u30B0\u30A4\u30F3\u3057\u3066\u304F\u3060\u3055\u3044");
      const email = s.e, isGuest = s.k === "g";
      const mine = async (order) => {
        if (isGuest && order !== s.o) fail(404, "\u6CE8\u6587\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
        return ownOrder(email, order);
      };
      if (a === "profile") return out({ email, guest: isGuest, profile: isGuest ? null : await profileGet(email) });
      if (a === "my_coupons") {
        if (isGuest) return out({ refCode: null, coupons: [] });
        const st = settingsOf(await loadShop()), all = await kvList("asv_ocoupon_", `&value->>owner=eq.${encodeURIComponent(email)}`, "key,value", 50);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        return out({
          refCode: await refCodeFor(email),
          refPct: +st.refPct,
          cap: +st.couponCap,
          refMax: +st.refMax,
          refLeft: Math.max(0, +st.refMax - await refUsed(email, +st.refMax)),
          coupons: all.map((r) => r.value).filter((c) => !c.off && !c.used && !(c.expires && c.expires < now)).map((c) => ({ code: c.code, pct: c.pct, expires: c.expires, note: c.note }))
        });
      }
      if (a === "profile_save") {
        if (isGuest) fail(403, "\u4F1A\u54E1\u767B\u9332\u3057\u3066\u304F\u3060\u3055\u3044");
        return out({ profile: await profileSave(email, b) });
      }
      if (a === "my_orders") {
        const rows = isGuest ? [{ key: s.o, value: await mine(s.o) }] : await kvList("asv_order_", `&value->customer->>email=eq.${encodeURIComponent(email)}`, "key,value", 200);
        return out({ email, guest: isGuest, orders: (await customerView(rows)).sort((x, y) => String(y.at).localeCompare(String(x.at))) });
      }
      if (a === "proof_file") {
        const key = String(b.key || ""), mt = key.match(/^asv_oproof_([0-9]{12}_[A-Z0-9]{4})_/);
        if (!mt) fail(400, "\u30D5\u30A1\u30A4\u30EB\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
        if (s.r !== "admin") await mine("asv_order_" + mt[1]);
        const f = await kvGet(key);
        if (!f) fail(404, "\u30D5\u30A1\u30A4\u30EB\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093");
        if (f.data) return out({ name: f.name, type: f.type, url: f.data });
        if (f.path && !f.archived) return out({ name: f.name, type: f.type, url: await signGet(f.path, 3600), thumb: f.thumb || "" });
        if (f.thumb) return out({ name: f.name, type: "image/jpeg", url: f.thumb, archived: true });
        fail(410, "\u4FDD\u7BA1\u6E08\u307F\u3067\u3059");
      }
      if (a === "msgs") {
        await (s.r === "admin" && !isGuest ? Promise.resolve() : mine(b.order));
        return out({ m: await msgs(String(b.order)) });
      }
      if (a === "msg_send") {
        if (s.r === "admin" && !isGuest) return out({ m: await postMsg(String(b.order), "a", b.text) });
        const o = await mine(b.order);
        await limit("asv_otp_rl_msg_" + String(b.order).slice(10), 30, 36e5);
        return out({ m: await postMsg(String(b.order), "c", b.text, o) });
      }
      if (a === "accept") return out(await accept(email, String(b.order), mine));
      if (a === "approve") {
        const o = await mine(b.order), sfx = String(b.order).slice(10);
        const meta = await kvGet("asv_order_meta") || {}, pr = (meta.proof || {})[b.order];
        if (!pr || pr.v !== +b.v) fail(409, "\u30C7\u30B6\u30A4\u30F3\u6848\u304C\u66F4\u65B0\u3055\u308C\u3066\u3044\u307E\u3059\u3002\u30DA\u30FC\u30B8\u3092\u8AAD\u307F\u8FBC\u307F\u76F4\u3057\u3066\u304F\u3060\u3055\u3044");
        const rec = { v: pr.v, ok: !!b.ok, comment: str(b.comment, 2e3), at: (/* @__PURE__ */ new Date()).toISOString() };
        if (!rec.ok && !rec.comment) fail(400, "\u4FEE\u6B63\u3057\u3066\u307B\u3057\u3044\u5185\u5BB9\u3092\u66F8\u3044\u3066\u304F\u3060\u3055\u3044");
        await kvPut("asv_oappr_" + sfx, rec);
        try {
          if (ADMINS[0]) await sendMail(ADMINS[0], `\u30C7\u30B6\u30A4\u30F3${rec.ok ? "OK" : "\u4FEE\u6B63\u306E\u304A\u9858\u3044"}\uFF1A${o.no}\uFF08${o.customer?.name || ""}\uFF09`, `${o.no} \u306E\u30C7\u30B6\u30A4\u30F3\u6848\uFF08\u7B2C${pr.v}\u7248\uFF09\u306B\u8FD4\u4E8B\u304C\u3042\u308A\u307E\u3057\u305F\u3002

${rec.ok ? "\u3053\u306E\u5185\u5BB9\u3067\u9032\u3081\u308B" : "\u4FEE\u6B63\u3092\u304A\u9858\u3044\u3059\u308B"}
${rec.comment || ""}

\u7BA1\u7406\u753B\u9762\uFF1A${SITE}/ledger-q7v2k9/order/`);
        } catch (e) {
          console.error(e);
        }
        return out({ ok: true, approval: rec });
      }
      if (isGuest || s.r !== "admin") fail(403, "\u3053\u306E\u64CD\u4F5C\u306F\u3067\u304D\u307E\u305B\u3093");
      if (a === "kv_get") {
        if (!adminKey(b.key)) fail(400, "key");
        return out({ value: await withUrl(await kvGet(b.key)) });
      }
      if (a === "kv_list") {
        if (!adminKey(b.prefix)) fail(400, "prefix");
        return out({ rows: await kvList(b.prefix) });
      }
      if (a === "kv_put") {
        if (!adminKey(b.key)) fail(400, "key");
        const heavy = /^asv_o(file|proof)_/.test(b.key);
        if (b.key.startsWith("asv_ocoupon_")) {
          const old = await kvGet(b.key);
          if (old?.used) b.value = { ...b.value, used: old.used, usedBy: old.usedBy, usedAt: old.usedAt };
        }
        if (b.key === "asv_order_meta") b.value = await keepPaid(b.value);
        await kvPut(b.key, heavy ? await storeHeavy(b.key, b.value) : b.value);
        if (b.key === "asv_order_meta") await rewardReferrals(b.value).catch((e) => console.error(e));
        return out({ ok: true });
      }
      if (a === "gate_set") return out(await gateSet(b));
      if (a === "gate_info") {
        const c = await conf();
        return out({ set: !!c.gateHash, at: c.gateAt || null, staff: { set: !!c.staffHash, at: c.staffAt || null } });
      }
      if (a === "staff_set") return out(await staffSet(b));
      if (a === "kv_del") {
        if (!adminKey(b.key)) fail(400, "key");
        await kvDel(b.key);
        return out({ ok: true });
      }
      if (a === "notify") return out(await notify(b));
      if (a === "quote") return out(await quote(b));
      return out({ error: "unknown action" }, 400);
    } catch (e) {
      if (e instanceof Fail) return out({ error: e.message }, e.status);
      console.error(e);
      return out({ error: "\u3046\u307E\u304F\u51E6\u7406\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u6642\u9593\u3092\u304A\u3044\u3066\u304A\u8A66\u3057\u304F\u3060\u3055\u3044" }, 500);
    }
  });
})();
