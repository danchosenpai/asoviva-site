/* GOODS LIST Atelier テスト用ページ ― サービスワーカー
   本物のサーバー関数（order-api）をそのままブラウザの中で動かし、
   データベース・ファイル置き場・メール送信は、このブラウザの中（IndexedDB）の偽物で代わりをする。
   本物のデータベースやお客様には一切つながらない。※ tools/atelier-test/build.sh で作る */
"use strict";
var FAKE = "https://atelier-test.invalid";
var CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
var J = function (x, status) { return new Response(JSON.stringify(x), { status: status || 200, headers: Object.assign({ "content-type": "application/json" }, CORS) }); };
var getp = function (o, path) { return path.reduce(function (a, k) { return a == null ? a : a[k]; }, o); };

/* ---------- 保存（IndexedDB）---------- */
var idb = new Promise(function (ok, ng) { var r = indexedDB.open("atelier-test", 1); r.onupgradeneeded = function () { ["kv", "files", "mails"].forEach(function (n) { r.result.createObjectStore(n); }); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { ng(r.error); }; });
function tx(store, mode, fn) { return idb.then(function (d) { return new Promise(function (ok, ng) { var t = d.transaction(store, mode), s = t.objectStore(store), out = fn(s); t.oncomplete = function () { ok(out && out.result !== undefined ? out.result : out); }; t.onerror = function () { ng(t.error); }; }); }); }
var all = function (store) { return idb.then(function (d) { return new Promise(function (ok) { var t = d.transaction(store), s = t.objectStore(store), ks = s.getAllKeys(), vs = s.getAll(); t.oncomplete = function () { ok(ks.result.map(function (k, i) { return [k, vs.result[i]]; })); }; }); }); };
var put = function (store, k, v) { return tx(store, "readwrite", function (s) { s.put(v, k); }); };
var del = function (store, k) { return tx(store, "readwrite", function (s) { s.delete(k); }); };
var clear = function (store) { return tx(store, "readwrite", function (s) { s.clear(); }); };

/* ---------- 偽のデータベース（PostgREST の一部）・ファイル置き場・メール ---------- */
async function fake(req) {
  var u = new URL(req.url), P = decodeURIComponent(u.pathname), m;
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (P === "/emails") { var b = await req.json(); await put("mails", Date.now() + Math.random(), Object.assign(b, { at: new Date().toISOString() })); return J({ id: "test" }); }
  if (P === "/_mails") return J((await all("mails")).map(function (x) { return x[1]; }).sort(function (a, b) { return b.at.localeCompare(a.at); }));
  if (P === "/_reset") { await clear("kv"); await clear("files"); await clear("mails"); seeded = null; return J({ ok: true }); }
  if (P.indexOf("/functions/v1/order-api") === 0) { await seed(); return handler(new Request(req.url, { method: req.method, headers: req.headers, body: req.method === "GET" ? undefined : await req.text() })); }
  if (P.indexOf("/functions/v1/create-checkout") === 0) return checkout(req);
  if (P.indexOf("/storage/v1/") === 0) {
    var s = P.slice(12);
    if (s === "bucket") return J({ name: "goods-orders" });
    if ((m = s.match(/^object\/upload\/sign\/([^/]+)\/(.+)$/))) {
      if (req.method === "POST") return J({ url: "/object/upload/sign/" + m[1] + "/" + m[2] + "?token=t" });
      await put("files", m[2], { b: await req.arrayBuffer(), t: req.headers.get("content-type") || "" }); return J({ Key: m[2] });
    }
    if ((m = s.match(/^object\/sign\/([^/]+)\/(.+)$/))) {
      if (req.method === "POST") return J({ signedURL: "/object/sign/" + m[1] + "/" + m[2] + "?token=y" });
      var f = await tx("files", "readonly", function (st) { return st.get(m[2]); }); return f ? new Response(f.b, { headers: Object.assign({ "content-type": f.t }, CORS) }) : J({ error: "nf" }, 404);
    }
    if ((m = s.match(/^object\/list\/([^/]+)$/))) { var q = await req.json(); return J((await all("files")).filter(function (x) { return x[0].indexOf(q.prefix) === 0 && x[0].slice(q.prefix.length).indexOf(q.search) >= 0; }).map(function (x) { return { name: x[0].slice(q.prefix.length), metadata: { size: x[1].b.byteLength } }; })); }
    if ((m = s.match(/^object\/([^/]+)$/)) && req.method === "DELETE") { var q2 = await req.json(); for (var i = 0; i < q2.prefixes.length; i++) await del("files", q2.prefixes[i]); return J([]); }
    if ((m = s.match(/^object\/([^/]+)\/(.+)$/)) && req.method === "POST") { await put("files", m[2], { b: await req.arrayBuffer(), t: req.headers.get("content-type") || "" }); return J({ Key: m[2] }); }
    return J({ error: "?" }, 400);
  }
  if (P.indexOf("/rest/v1/") !== 0) return J({ error: "nf" }, 404);
  var rows = (await all("kv")).map(function (x) { return { key: x[0], value: x[1] }; });
  u.searchParams.forEach(function (v, k) {
    if (["select", "order", "limit", "offset", "on_conflict"].indexOf(k) >= 0) return;
    var op = v.split(".")[0], val = v.slice(op.length + 1);
    if (k === "key" && op === "eq") rows = rows.filter(function (r) { return r.key === val; });
    else if (k === "key" && op === "like") rows = rows.filter(function (r) { return r.key.indexOf(val.replace(/\*$/, "")) === 0; });
    else if (k === "key" && op === "in") { var set = val.slice(1, -1).split(",").map(function (x) { return x.replace(/^"|"$/g, ""); }); rows = rows.filter(function (r) { return set.indexOf(r.key) >= 0; }); }
    else if (k.indexOf("value->") === 0 && op === "is") { var p1 = k.split(/->>?/).slice(1); rows = rows.filter(function (r) { return getp(r.value, p1) == null; }); }
    else if (k.indexOf("value->") === 0) { var p2 = k.split(/->>?/).slice(1); rows = rows.filter(function (r) { return String(getp(r.value, p2)) === val; }); }
  });
  rows.sort(function (a, b) { return u.searchParams.get("order") === "key.asc" ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key); });
  var off = +(u.searchParams.get("offset") || 0), lim = +(u.searchParams.get("limit") || 100000); rows = rows.slice(off, off + lim);
  var sel = u.searchParams.get("select");
  if (req.method === "GET") return J(rows.map(function (r) { return sel === "value" ? { value: r.value } : sel === "key" ? { key: r.key } : r; }));
  if (req.method === "POST") { var b2 = await req.json(); await put("kv", b2.key, b2.value); return new Response(null, { status: 201, headers: CORS }); }
  if (req.method === "PATCH") { var b3 = await req.json(); for (var j = 0; j < rows.length; j++) { rows[j].value = b3.value; await put("kv", rows[j].key, b3.value); } return J(rows); }
  if (req.method === "DELETE") { for (var n = 0; n < rows.length; n++) await del("kv", rows[n].key); return new Response(null, { status: 204, headers: CORS }); }
  return J({ error: "?" }, 400);
}

/* テスト用の支払い：Stripeの代わりに、その場で「支払い済み」にする（紹介のお礼も本番と同じく発行） */
async function checkout(req) {
  var b = await req.json(), o = (await tx("kv", "readonly", function (s) { return s.get(b.order); }));
  if (!o) return J({ error: "注文が見つかりません" }, 404);
  await put("kv", "asv_opaid_" + b.order.slice(10), { order: b.order, at: new Date().toISOString(), amount: o.total - (o.discount || 0) + o.ship + o.tax, session: "test" });
  await handler(new Request(FAKE + "/functions/v1/order-api", { method: "POST", headers: { "content-type": "application/json", "x-internal": "test-service-key" }, body: JSON.stringify({ action: "reward_paid", order: b.order }) }));
  return J({ url: self.registration.scope + "order/?paid=" + encodeURIComponent(o.no || "") });
}

/* 最初に入場パスワード（テスト用：atelier）を入れておく */
var seeded = null;
function seed() {
  return seeded || (seeded = (async function () {
    var c = await tx("kv", "readonly", function (s) { return s.get("asv_oconf"); });
    if (c && c.gateHash) return;
    var salt = "test-salt", hex = function (buf) { return Array.from(new Uint8Array(buf)).map(function (x) { return x.toString(16).padStart(2, "0"); }).join(""); };
    await put("kv", "asv_oconf", { gateSalt: salt, gateHash: hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "|atelier"))), gateVer: 1, gateAt: new Date().toISOString() });
  })());
}

/* ---------- 本物のサーバー関数を動かすための準備 ---------- */
var realFetch = self.fetch.bind(self), handler = null;
self.fetch = function (input, init) { var r = new Request(input, init); return r.url.indexOf(FAKE) === 0 ? fake(r) : realFetch(r); };
var ENV = { SUPABASE_URL: FAKE, SUPABASE_SERVICE_ROLE_KEY: "test-service-key", RESEND_API_KEY: "re_test", RESEND_URL: FAKE, SHOP_DEFAULT_URL: self.location.origin + "/gl-order-r7m2/shop-default.js", ADMIN_EMAILS: "info@asoviva.online,chan32@asoviva.online" };
self.Deno = { env: { get: function (k) { return ENV[k]; } }, serve: function (h) { handler = typeof h === "function" ? h : arguments[1]; } };

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) { if (e.request.url.indexOf(FAKE) === 0) e.respondWith(fake(e.request).catch(function (x) { return J({ error: String(x && x.message || x) }, 500); })); });
importScripts("fn.js");
