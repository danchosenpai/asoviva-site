// GOODS LIST 小ロット注文 ― Stripe からの入金通知を受けて「入金済み」を記録する（キー asv_opaid_*）
// 必要な秘密の値：STRIPE_WEBHOOK_SECRET（Stripe の Webhook 画面で表示される whsec_…）、STRIPE_SECRET_KEY（実際の決済手数料を取るため）
// 入金が確認できたら：入金の記録（asv_opaid_*）／管理画面の状況を「入金確認」へ（まだ「新規」のときだけ）／
// 経理に Stripe が実際に引いた手数料（acct.stripeFee）を記録 → 分配の計算はその金額を使う
// サイトの注文（create-checkout）も、手で作った支払いリンク（metadata.order に asv_order_… を入れる）も同じ扱い

const TABLE = "kv_store_c6e4d527";
const SB = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WH = Deno.env.get("STRIPE_WEBHOOK_SECRET") || "";
const SK = Deno.env.get("STRIPE_SECRET_KEY") || "";
const META = "asv_order_meta";

async function kvGet(key: string) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent(key)}&select=value`, { headers: { apikey: SR, Authorization: `Bearer ${SR}` } });
  const a = await r.json();
  return a.length ? a[0].value : null;
}
async function kvPut(key: string, value: unknown) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}`, { method: "POST", headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key, value }) });
  if (!r.ok) throw new Error("db write " + r.status);
}
// Stripe が実際に引いた決済手数料（円）。取れないときは null（経理は設定の料率で見込み計算のまま）
async function stripeFee(intent: string | null) {
  if (!SK || !intent) return null;
  try {
    const r = await fetch(`https://api.stripe.com/v1/payment_intents/${intent}?expand[]=latest_charge.balance_transaction`, { headers: { Authorization: `Bearer ${SK}` } });
    const bt = (await r.json())?.latest_charge?.balance_transaction;
    return bt && typeof bt.fee === "number" ? bt.fee : null;
  } catch (e) { console.error("fee", e); return null; }
}
// 管理画面のデータ（状況・経理）へ反映。管理画面で先に進めた状況は戻さない
async function markPaid(order: string, fee: number | null) {
  const m = (await kvGet(META)) || {};
  m.status = m.status || {}; m.acct = m.acct || {};
  if (!m.status[order] || m.status[order] === "新規") m.status[order] = "入金確認";
  const a = m.acct[order] || {};
  delete a.noFee;
  if (fee != null) a.stripeFee = fee;
  m.acct[order] = a;
  await kvPut(META, m);
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function verify(body: string, sig: string | null) {
  if (!sig || !WH) return false;
  const parts = Object.fromEntries(sig.split(",").map((p) => p.split("=") as [string, string]));
  const t = parts["t"], v1s = sig.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !v1s.length || Math.abs(Date.now() / 1000 - +t) > 600) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WH), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  return v1s.some((v) => v.length === mac.length && v.split("").every((c, i) => c === mac[i]) );
}

Deno.serve(async (req) => {
  const body = await req.text();
  if (!(await verify(body, req.headers.get("stripe-signature")))) return new Response("bad signature", { status: 400 });
  const ev = JSON.parse(body), s = ev.data?.object || {}, order = s.metadata?.order || s.client_reference_id;
  if (!order || !String(order).startsWith("asv_order_")) return new Response("ignored", { status: 200 });

  const paid = (ev.type === "checkout.session.completed" && s.payment_status === "paid") || ev.type === "checkout.session.async_payment_succeeded";
  const failed = ev.type === "checkout.session.async_payment_failed";
  const waiting = ev.type === "checkout.session.completed" && s.payment_status !== "paid"; // コンビニ・銀行振込の支払い待ち
  if (!paid && !failed && !waiting) return new Response("ignored", { status: 200 });

  const sfx = String(order).slice(10);
  if (paid) {
    const fee = await stripeFee(s.payment_intent);
    await kvPut("asv_opaid_" + sfx, { order, at: new Date().toISOString(), amount: s.amount_total, session: s.id, intent: s.payment_intent, fee });
    await markPaid(String(order), fee);
    // 紹介コード付きの注文なら、紹介した人へお礼のクーポンを自動で出す（order-api に任せる）
    await fetch(`${SB}/functions/v1/order-api`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SR, Authorization: `Bearer ${SR}`, "x-internal": SR }, body: JSON.stringify({ action: "reward_paid", order }) }).catch((e) => console.error("reward", e));
  }
  else {
    const p = (await kvGet("asv_opay_" + sfx)) || { order };
    if (waiting) p.waiting = true;
    if (failed) { p.failed = true; delete p.waiting; }
    await kvPut("asv_opay_" + sfx, p);
  }
  return new Response("ok", { status: 200 });
});
