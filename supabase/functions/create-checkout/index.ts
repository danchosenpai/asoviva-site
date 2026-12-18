// GOODS LIST Atelier（小ロット注文）― Stripe の支払いページを作る
// 金額は、注文の受付（order-api）が pricing.js で計算して注文に保存した値を使う（値引きは Stripe のクーポンとして渡す）。
// 必要な秘密の値：STRIPE_SECRET_KEY（SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY は自動で入る）

import "../_shared/pricing.js"; // 表示名などの共通ルール（gl-order-r7m2/pricing.js を写したもの）
const P = (globalThis as any).GLPricing;
const TABLE = "kv_store_c6e4d527";
const SB = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SK = Deno.env.get("STRIPE_SECRET_KEY") || "";
const ORIGINS = ["https://asoviva.online", "https://www.asoviva.online"];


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

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "method" }, 405, h);
  if (!SK) return json({ error: "ただいまお支払いの準備中です" }, 503, h);
  // order-api（注文したご本人か確かめたあと）からだけ受ける
  const x = req.headers.get("x-internal") || "";
  if (!(x.length === SR.length && [...x].every((c, i) => c === SR[i]))) return json({ error: "forbidden" }, 403, h);
  try {
    const { order } = await req.json();
    if (typeof order !== "string" || !/^asv_order_[0-9]{12}_[A-Z0-9]{4}$/.test(order)) return json({ error: "注文が見つかりません" }, 400, h);
    const sfx = order.slice(10);
    const [o, paidRec] = await Promise.all([kvGet(order), kvGet("asv_opaid_" + sfx)]);
    if (!o || !Array.isArray(o.items)) return json({ error: "注文が見つかりません" }, 404, h);
    if (paidRec?.at) return json({ error: "この注文はお支払い済みです" }, 409, h);

    // オーダー相談：お見積もりにお客様が同意したあとだけ
    if (o.consult && o.consult.state !== "accepted") return json({ error: "お見積もりの確定後にお支払いいただけます" }, 409, h);
    // 金額は、注文の受付（order-api）が pricing.js で計算して保存したものを使う。注文データはサーバーしか書けない（非公開化済み）
    if (o.v !== 2) return json({ error: "この注文はお支払いページに対応していません。ご連絡ください" }, 409, h);
    const lines = o.items.map((li: any) => ({ name: P.lineName(li), unit: Math.round(+li.unit), qty: Math.floor(+li.qty) }));
    const discount = Math.max(0, Math.round(+o.discount || 0)), ship = Math.max(0, Math.round(+o.ship || 0)), tax = Math.max(0, Math.round(+o.tax || 0));
    const sub = lines.reduce((a: number, l: any) => a + l.unit * l.qty, 0);
    const total = sub - discount + ship + tax;
    if (!(total > 0) || lines.some((l: any) => !(l.unit > 0 && l.qty > 0))) return json({ error: "金額が確定していません" }, 409, h);

    const back = "https://asoviva.online/gl-order-r7m2/";
    const mail = String(o.customer?.email || "");
    const f = new URLSearchParams();
    f.set("mode", "payment");
    f.set("locale", "ja");
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) f.set("customer_email", mail); // 領収書をご本人に届ける
    f.set("client_reference_id", order);
    f.set("metadata[order]", order);
    f.set("metadata[no]", String(o.no || ""));
    f.set("payment_intent_data[metadata][order]", order);
    f.set("payment_intent_data[description]", `${o.brand || "GOODS LIST Atelier"} 小ロットグッズ ${o.no || ""}`);
    f.set("success_url", `${back}?paid=${encodeURIComponent(o.no || "")}`);
    f.set("cancel_url", `${back}?unpaid=${encodeURIComponent(order)}`);
    f.set("expires_at", String(Math.floor(Date.now() / 1000) + 23 * 3600));
    const all = [...lines.map((l: any) => ({ name: l.name, amount: l.unit, qty: l.qty })), ...(ship ? [{ name: "送料", amount: ship, qty: 1 }] : []), ...(tax ? [{ name: "消費税（10%）", amount: tax, qty: 1 }] : [])];
    all.forEach((l, i) => {
      f.set(`line_items[${i}][quantity]`, String(l.qty));
      f.set(`line_items[${i}][price_data][currency]`, "jpy");
      f.set(`line_items[${i}][price_data][unit_amount]`, String(l.amount));
      f.set(`line_items[${i}][price_data][product_data][name]`, l.name);
    });
    if (discount) {
      const cf = new URLSearchParams({ amount_off: String(discount), currency: "jpy", duration: "once", name: (o.coupon?.label || "値引き").slice(0, 40), max_redemptions: "1" });
      const cr = await fetch("https://api.stripe.com/v1/coupons", { method: "POST", headers: { Authorization: `Bearer ${SK}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `${order}_coupon_${discount}` }, body: cf });
      const cj = await cr.json();
      if (!cr.ok) { console.error(cj); return json({ error: "支払いページを作れませんでした" }, 502, h); }
      f.set("discounts[0][coupon]", cj.id);
    }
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
