// GOODS LIST 小ロット注文 ― Stripe の支払いページを作る
// 金額は送られてきた値を使わず、保存済みの注文と商品データ（asv_shop）からサーバー側で計算し直す。
// 必要な秘密の値：STRIPE_SECRET_KEY（SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY は自動で入る）

const TABLE = "kv_store_c6e4d527";
const SB = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SK = Deno.env.get("STRIPE_SECRET_KEY") || "";
const ORIGINS = ["https://asoviva.online", "https://www.asoviva.online"];

const DEF = { margin: 800, min: 50, step: 10, shipping: 1200, feeRate: 3.6, volStep: 50, volDisc: 10, consultFrom: 300 };

function cors(origin: string | null) {
  const o = origin && (ORIGINS.includes(origin) || origin.startsWith("http://localhost")) ? origin : ORIGINS[0];
  return { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
function json(body: unknown, status: number, h: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
}
async function kvGet(key: string) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent(key)}&select=value`, { headers: { apikey: SR, Authorization: `Bearer ${SR}` } });
  if (!r.ok) throw new Error("db read " + r.status);
  const a = await r.json();
  return a.length ? a[0].value : null;
}
async function kvPut(key: string, value: unknown) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}`, { method: "POST", headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key, value }) });
  if (!r.ok) throw new Error("db write " + r.status);
}

// 商品データ：管理画面で保存したもの（asv_shop）。まだ保存していなければ、注文ページと同じ初期データ（shop-default.js）を使う
let defShop: any = null;
async function loadShop() {
  const v = await kvGet("asv_shop");
  if (v && Array.isArray(v.items) && v.items.length) return v;
  if (!defShop) {
    const url = Deno.env.get("SHOP_DEFAULT_URL") || "https://asoviva.online/gl-order-r7m2/shop-default.js";
    const code = await (await fetch(url + "?t=" + Math.floor(Date.now() / 600000))).text();
    const w: any = {};
    new Function("window", code)(w);
    defShop = w.SHOP_DEFAULT || null;
  }
  return defShop;
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "method" }, 405, h);
  if (!SK) return json({ error: "支払いの準備ができていません（Stripeの鍵が未設定）" }, 503, h);
  try {
    const { order } = await req.json();
    if (typeof order !== "string" || !/^asv_order_[0-9]{12}_[A-Z0-9]{4}$/.test(order)) return json({ error: "注文が見つかりません" }, 400, h);
    const sfx = order.slice(10);
    const [o, shop, paidRec] = await Promise.all([kvGet(order), loadShop(), kvGet("asv_opaid_" + sfx)]);
    if (!o || !Array.isArray(o.items)) return json({ error: "注文が見つかりません" }, 404, h);
    if (paidRec?.at) return json({ error: "この注文はお支払い済みです" }, 409, h);

    const st = { ...DEF, ...(shop?.settings || {}) };
    // オーダー相談：お見積もりにお客様が同意したあとだけ。金額は管理者が確定した値を使う
    if (o.consult && o.consult.state !== "accepted") return json({ error: "お見積もりの確定後にお支払いいただけます" }, 409, h);
    const items: any[] = shop?.items || [];
    const lines: { name: string; unit: number; qty: number }[] = [];
    for (const li of o.items) {
      if (o.consult && o.v === 2) { lines.push({ name: li.name + (li.variant ? `（${li.variant}）` : ""), unit: Math.round(+li.unit), qty: Math.floor(+li.qty) }); continue; }
      const it = items.find((x) => x.id === li.id);
      if (!it || it.hidden) return json({ error: `「${li.name}」は現在ご注文いただけません` }, 409, h);
      const vi = it.v ? it.v.findIndex((v: any) => v[0] === li.variant) : -1;
      if (it.v && vi < 0) return json({ error: `「${li.name}」の仕様が変更されています。お手数ですが、もう一度ご注文ください` }, 409, h);
      const base = (+it.cost || 0) + (vi >= 0 ? +it.v[vi][1] || 0 : 0) + (+st.margin || 0);
      const fee = Math.min(20, Math.max(0, +st.feeRate || 0)); // 決済手数料は価格に含める（注文ページと同じ計算）
      const vd = Math.max(0, +st.volDisc || 0) * Math.floor(Math.max(0, Math.floor(+li.qty) - (+st.min || 50)) / Math.max(1, +st.volStep || 50));
      const unit = -vd + (fee > 0 ? Math.ceil(base / (1 - fee / 100) / 10) * 10 : base) + (vi >= 0 ? Math.round(+it.v[vi][2] || 0) : 0);
      const qty = Math.floor(+li.qty);
      if (!(qty >= st.min) || (qty - st.min) % st.step !== 0 || qty > 100000) return json({ error: "数量が正しくありません" }, 400, h);
      if (+st.consultFrom > 0 && qty >= +st.consultFrom) return json({ error: "数量が正しくありません" }, 400, h);
      lines.push({ name: it.name + (vi >= 0 ? `（${it.v[vi][0]}）` : ""), unit, qty });
    }
    const sub = lines.reduce((a, l) => a + l.unit * l.qty, 0);
    const ship = Math.max(0, Math.floor(+st.shipping || 0));
    const tax = Math.floor((sub + ship) * 0.1);
    const total = sub + ship + tax;

    const back = (h["Access-Control-Allow-Origin"]) + "/gl-order-r7m2/";
    const f = new URLSearchParams();
    f.set("mode", "payment");
    f.set("locale", "ja");
    f.set("client_reference_id", order);
    f.set("metadata[order]", order);
    f.set("metadata[no]", String(o.no || ""));
    f.set("payment_intent_data[metadata][order]", order);
    f.set("payment_intent_data[description]", `${o.brand || "GOODS LIST Atelier"} 小ロットグッズ ${o.no || ""}`);
    f.set("success_url", `${back}?paid=${encodeURIComponent(o.no || "")}`);
    f.set("cancel_url", `${back}?unpaid=${encodeURIComponent(order)}`);
    f.set("expires_at", String(Math.floor(Date.now() / 1000) + 23 * 3600));
    const all = [...lines.map((l) => ({ name: l.name, amount: l.unit, qty: l.qty })), ...(ship ? [{ name: "送料", amount: ship, qty: 1 }] : []), ...(tax ? [{ name: "消費税（10%）", amount: tax, qty: 1 }] : [])];
    all.forEach((l, i) => {
      f.set(`line_items[${i}][quantity]`, String(l.qty));
      f.set(`line_items[${i}][price_data][currency]`, "jpy");
      f.set(`line_items[${i}][price_data][unit_amount]`, String(l.amount));
      f.set(`line_items[${i}][price_data][product_data][name]`, l.name);
    });
    const r = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { Authorization: `Bearer ${SK}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `${order}_${total}_${Math.floor(Date.now() / 600000)}` }, body: f });
    const s = await r.json();
    if (!r.ok) { console.error(s); return json({ error: "支払いページを作れませんでした" }, 502, h); }

    // 請求額を記録（キー asv_opay_*。入金の記録は stripe-webhook が asv_opaid_* に書く）
    await kvPut("asv_opay_" + sfx, { order, amount: total, session: s.id, at: new Date().toISOString() });
    return json({ url: s.url, amount: total }, 200, h);
  } catch (e) {
    console.error(e);
    return json({ error: "支払いページを作れませんでした" }, 500, h);
  }
});
