// GOODS LIST Atelier（小ロット注文）― 注文の受付・お客様マイページ・管理画面の窓口（1つの関数でまとめて受ける）
// 注文データ（asv_order_* など）は、このサーバー関数からしか読み書きできないようにする（RLSで一般公開の鍵からは遮断）。
// 画像・添付は Supabase のファイル置き場（非公開バケット goods-orders）に保存し、データベースには情報だけを残す。
// 納品から半年たった画像は保管庫（discord-log の vault）へ移り、1年で削除される（discord-log/tools/kv_backup.py）。
// 必要な秘密の値：RESEND_API_KEY（メール送信）。任意：MAIL_FROM、ADMIN_EMAILS（カンマ区切り）
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY は自動で入る。

import "../_shared/pricing.js"; // 注文ページと同じ価格の計算（反映のときに gl-order-r7m2/pricing.js から写す）
const P = (globalThis as any).GLPricing;
const TABLE = "kv_store_c6e4d527";
const SB = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND = Deno.env.get("RESEND_API_KEY") || "";
const BRAND = "GOODS LIST Atelier"; // サービス名（メール・画面の初期値はすべてここから）
const FROM = Deno.env.get("MAIL_FROM") || `${BRAND} <no-reply@mail.goodslist.jp>`;
const ADMINS = (Deno.env.get("ADMIN_EMAILS") || "info@asoviva.online,chan32@asoviva.online").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const SITE = "https://asoviva.online";
const MYPAGE = SITE + "/gl-order-r7m2/mypage/";
const ORIGINS = [SITE, "https://www.asoviva.online"];
// 管理画面から読み書きしてよいキー（すべて非公開）
const ADMIN_KEYS = ["asv_order_", "asv_ofile_", "asv_opay_", "asv_opaid_", "asv_oproof_", "asv_oappr_", "asv_ocust_", "asv_omsg_", "asv_ocoupon_"];
const PAID_STATES = ["入金確認", "デザイン中", "製作中", "発送済み", "完了"]; // 紹介した人へのお礼クーポンを出す状況
const settingsOf = (shop: any) => P.settings({ brand: BRAND, ...(shop?.settings || {}) });
const STAGES = ["注文受付", "入金確認", "デザイン確認中", "製作中", "発送済み"];
const DAY = 86400000;
const BUCKET = "goods-orders";
const MB = 1024 * 1024;
const IMG_MAX = 25 * MB, FILE_MAX = 10 * MB; // 写真は注文ページで縮小される。写真以外（AI・PDFなど）は10MBまで

/* ---------- 小道具 ---------- */
function cors(origin: string | null) {
  const o = origin && (ORIGINS.includes(origin) || origin.startsWith("http://localhost")) ? origin : ORIGINS[0];
  return { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
class Fail extends Error { constructor(public status: number, msg: string) { super(msg); } }
const fail = (status: number, msg: string) => { throw new Fail(status, msg); };
const H = { apikey: SR, Authorization: `Bearer ${SR}` };
async function kvGet(key: string) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent(key)}&select=value`, { headers: H });
  if (!r.ok) throw new Error("db read " + r.status);
  const a = await r.json();
  return a.length ? a[0].value : null;
}
async function kvList(prefix: string, extra = "", select = "key,value", limit = 1000) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}?key=like.${encodeURIComponent(prefix)}*${extra}&select=${select}&order=key.desc&limit=${limit}`, { headers: H });
  if (!r.ok) throw new Error("db list " + r.status);
  return (await r.json()) as { key: string; value: any }[];
}
async function kvPut(key: string, value: unknown) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}`, { method: "POST", headers: { ...H, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key, value }) });
  if (!r.ok) throw new Error("db write " + r.status);
}
async function kvDel(key: string) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent(key)}`, { method: "DELETE", headers: H });
  if (!r.ok) throw new Error("db delete " + r.status);
}

/* ---------- ファイル置き場（非公開） ---------- */
const ST = `${SB}/storage/v1`;
let bucketP: Promise<void> | null = null;
const ensureBucket = () => (bucketP ||= fetch(`${ST}/bucket`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 50 * MB }) }).then(() => {}).catch(() => { bucketP = null; }));
const enc = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const safeName = (n: string) => (n.normalize("NFKC").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_").slice(-60) || "file");
async function signUpload(path: string) {
  await ensureBucket();
  const r = await fetch(`${ST}/object/upload/sign/${BUCKET}/${enc(path)}`, { method: "POST", headers: H });
  if (!r.ok) throw new Error("sign upload " + r.status + " " + (await r.text()));
  const j = await r.json();
  return ST + j.url;
}
async function signGet(path: string, sec = 600) {
  const r = await fetch(`${ST}/object/sign/${BUCKET}/${enc(path)}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: sec }) });
  if (!r.ok) return null;
  const j = await r.json();
  return ST + (j.signedURL || j.signedUrl);
}
async function putObject(path: string, bytes: Uint8Array, type: string) {
  await ensureBucket();
  const r = await fetch(`${ST}/object/${BUCKET}/${enc(path)}`, { method: "POST", headers: { ...H, "Content-Type": type || "application/octet-stream", "x-upsert": "true" }, body: bytes as unknown as BodyInit });
  if (!r.ok) throw new Error("put object " + r.status + " " + (await r.text()));
}
async function objectSize(path: string) {
  const i = path.lastIndexOf("/");
  const r = await fetch(`${ST}/object/list/${BUCKET}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ prefix: path.slice(0, i + 1), search: path.slice(i + 1), limit: 5 }) });
  if (!r.ok) return -1;
  const a = await r.json();
  const o = (a || []).find((x: any) => x.name === path.slice(i + 1));
  return o ? +(o.metadata?.size ?? 0) : -1;
}
function fromDataUrl(d: string) {
  const m = d.match(/^data:([\w.+\-\/]*);base64,(.*)$/s);
  if (!m) return null;
  return { type: m[1] || "application/octet-stream", bytes: Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)) };
}
// 画像のデータを含む値は、中身をファイル置き場へ入れて、データベースには情報（と縮小版）だけを残す
async function storeHeavy(key: string, v: any) {
  if (!v || typeof v.data !== "string") return v;
  const d = fromDataUrl(v.data);
  if (!d) return v;
  const sfx = (key.match(/^asv_o(?:file|proof)_([0-9]{12}_[A-Z0-9]{4})/) || [])[1] || "misc";
  const path = `${sfx}/${key}`;
  await putObject(path, d.bytes, v.type || d.type);
  const { data: _drop, ...rest } = v;
  return { ...rest, type: v.type || d.type, path, size: d.bytes.length };
}
// 読むとき：ファイル置き場にあるものは期限付きリンクを付ける
async function withUrl(v: any) {
  if (v && v.path && !v.archived && !v.data) return { ...v, url: await signGet(v.path) };
  return v;
}

const te = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
let keyP: Promise<CryptoKey> | null = null;
const hkey = () => (keyP ||= crypto.subtle.importKey("raw", te.encode("asv-order-v1|" + SR), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]));
async function mac(s: string) { return new Uint8Array(await crypto.subtle.sign("HMAC", await hkey(), te.encode(s))); }
async function sha(s: string) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join(""); }
function same(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function sign(p: Record<string, unknown>) { const body = b64u(te.encode(JSON.stringify(p))); return body + "." + b64u(await mac(body)); }
async function unsign(t: unknown): Promise<any> {
  if (typeof t !== "string" || t.length > 1000) return null;
  const [body, sig] = t.split(".");
  if (!body || !sig || !same(sig, b64u(await mac(body)))) return null;
  try { const p = JSON.parse(new TextDecoder().decode(fromB64u(body))); return p.exp > Date.now() ? p : null; } catch { return null; }
}
const normEmail = (e: unknown) => {
  const s = String(e || "").trim().toLowerCase();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : "";
};
const str = (v: unknown, n: number) => String(v == null ? "" : v).trim().slice(0, n);
const yen = (n: number) => "¥" + Math.round(n || 0).toLocaleString("ja-JP");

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

/* ---------- メール ---------- */
async function sendMail(to: string, subject: string, text: string) {
  if (!RESEND) return false;
  const go = (from: string) => fetch((Deno.env.get("RESEND_URL") || "https://api.resend.com") + "/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject, text }) });
  let r = await go(FROM);
  // 独自ドメインの認証が終わる前は、Resend の送信用アドレスで送る（Resend に登録したアドレス宛てだけ届く）
  if (!r.ok) { console.error("mail", r.status, await r.text()); r = await go(`${BRAND} <onboarding@resend.dev>`); }
  if (!r.ok) console.error("mail fallback", r.status, await r.text());
  return r.ok;
}
const FOOT = `\n\n――――――――\n${BRAND}（デザイン込みの小ロットグッズ）\nデザイン・製造サポート：ASOVIVA Group.\n\n※このメールは送信専用のアドレスからお送りしています。返信いただいても、こちらには届きません。\nご連絡は、マイページのメッセージからお送りください。\n${MYPAGE}`;

/* ---------- 回数制限 ---------- */
async function limit(key: string, max: number, windowMs: number) {
  const now = Date.now(), rec = (await kvGet(key)) || {};
  const ts: number[] = (rec.t || []).filter((x: number) => now - x < windowMs);
  if (ts.length >= max) fail(429, "回数が多すぎます。しばらく時間をおいてからお試しください");
  ts.push(now);
  await kvPut(key, { t: ts });
}

/* ---------- 発送先 ---------- */
function shipOf(x: any) {
  const z = String(x?.zip || "").replace(/[^0-9]/g, ""), tel = String(x?.tel || "").replace(/[^0-9]/g, "");
  const a: any = { name: str(x?.name, 100), zip: z, addr: str(x?.addr, 200), tel };
  const bldg = str(x?.bldg, 100); if (bldg) a.bldg = bldg; // 建物名・部屋番号（任意）
  if (!a.name || !a.addr) fail(400, "お届け先のお名前と住所を入力してください");
  if (z.length !== 7) fail(400, "郵便番号を7桁で入力してください");
  if (tel.length < 10 || tel.length > 11) fail(400, "お届け先の電話番号を正しく入力してください");
  return a;
}
const shipText = (a: any) => `〒${a.zip.slice(0, 3)}-${a.zip.slice(3)} ${P.addrLine(a)}\n${a.name} 様　TEL ${a.tel}`;
const NOTICE = "※製造は日本の自社工場と中国の提携工場で行っています。中国の工場で製造するアイテムは、税関・輸入の手続きによりお届けが遅れる場合があります。日程には余裕をもってご注文ください。";

/* ---------- お客様向けの表示用データ ---------- */
function stageOf(status: string, paid: boolean) {
  if (status === "キャンセル") return -1;
  let s = 0;
  if (paid || ["入金確認", "デザイン中", "製作中", "発送済み", "完了"].includes(status)) s = 1;
  if (status === "デザイン中") s = 2;
  if (status === "製作中") s = 3;
  if (status === "発送済み" || status === "完了") s = 4;
  return s;
}
async function customerView(rows: { key: string; value: any }[]) {
  if (!rows.length) return [];
  const [meta, shop, paid, pay, appr] = await Promise.all([kvGet("asv_order_meta"), loadShop(), kvList("asv_opaid_"), kvList("asv_opay_"), kvList("asv_oappr_")]);
  const m = meta || {}, stripe = !!(shop?.settings?.stripe);
  const by = (a: { key: string; value: any }[], n: number) => Object.fromEntries(a.map((x) => [x.key.slice(n), x.value]));
  const PD = by(paid, 10), PY = by(pay, 9), AP = by(appr, 10);
  return rows.filter((r) => r.value && r.value.items).map((r) => {
    const k = r.key, sfx = k.slice(10), v = r.value, status = (m.status || {})[k] || "新規";
    const isPaid = !!(PD[sfx] && PD[sfx].at), py = PY[sfx] || {};
    const proof = (m.proof || {})[k];
    return {
      id: k, no: v.no, at: v.at, brand: v.brand, total: v.total, discount: v.discount || 0, coupon: v.coupon ? { label: v.coupon.label, pct: v.coupon.pct } : null, ship: v.ship || 0, tax: v.tax || 0,
      name: v.customer?.name || "", due: v.customer?.due || "", dest: v.customer?.ship || null,
      items: (v.items || []).map((i: any) => ({ id: i.id, name: i.name, variant: i.variant, color: i.color || "", qty: i.qty, unit: i.unit, lead: i.lead, note: i.note, nfiles: (i.files || []).length, consult: !!i.consult })),
      stage: stageOf(status, isPaid), canceled: status === "キャンセル", done: status === "完了",
      pay: isPaid ? { state: "paid", amount: PD[sfx].amount } : py.waiting ? { state: "waiting" } : py.failed ? { state: "failed" } : { state: stripe ? "due" : "none" },
      track: (m.track || {})[k] || null,
      proof: proof && proof.files && proof.files.length ? { v: proof.v, note: proof.note || "", at: proof.at, files: proof.files.map((f: any) => ({ key: f.key, name: f.name, type: f.type })) } : null,
      approval: AP[sfx] && proof && AP[sfx].v === proof.v ? AP[sfx] : null,
      consult: v.consult ? { state: v.consult.state } : null,
    };
  });
}
async function ownOrder(email: string, order: unknown) {
  if (typeof order !== "string" || !/^asv_order_[0-9]{12}_[A-Z0-9]{4}$/.test(order)) fail(400, "注文が見つかりません");
  const v = await kvGet(order as string);
  if (!v || !v.items || normEmail(v.customer?.email) !== email) fail(404, "注文が見つかりません");
  return v;
}

/* ---------- 注文の受付 ---------- */
async function submit(b: any, ip: string) {
  await limit("asv_otp_rl_order_" + (await sha(ip)).slice(0, 32), 10, 3600000);
  const c = b.customer || {}, email = normEmail(c.email);
  if (!str(c.name, 200)) fail(400, "お名前を入力してください");
  if (!email) fail(400, "メールアドレスを正しく入力してください");
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) fail(400, "アイテムを選んでください");
  const shop = await loadShop(), st = settingsOf(shop), all: any[] = shop?.items || [];
  if (!all.length) fail(503, "ただいま注文を受け付けできません");
  const now = new Date(Date.now() + 9 * 3600000); // 日本時間で番号を作る
  const p2 = (n: number) => String(n).padStart(2, "0");
  const stamp = `${String(now.getUTCFullYear()).slice(2)}${p2(now.getUTCMonth() + 1)}${p2(now.getUTCDate())}`;
  const rnd = [...crypto.getRandomValues(new Uint8Array(4))].map((x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
  const no = `GL-${stamp}-${rnd}`, oid = `asv_order_${stamp}${p2(now.getUTCHours())}${p2(now.getUTCMinutes())}${p2(now.getUTCSeconds())}_${rnd}`, sfx = oid.slice(10);
  let total = 0, nf = 0;
  const items = b.items.map((li: any) => {
    const it = all.find((x) => x.id === li.id);
    if (!it || it.hidden) fail(409, `「${str(li.name, 60)}」は現在ご注文いただけません`);
    const vi = it.v ? it.v.findIndex((v: any) => v[0] === li.variant) : -1;
    if (it.v && vi < 0) fail(409, `「${it.name}」の仕様が変更されています。ページを読み込み直してください`);
    const colors: string[] = Array.isArray(it.colors) ? it.colors : [];
    if (colors.length && !colors.includes(li.color)) fail(409, `「${it.name}」のカラーを選び直してください`);
    const qty = Math.floor(+li.qty), qe = P.qtyError(it, qty, st);
    if (qe) fail(400, qe);
    const unit = P.unitPrice(it, vi, qty, st);
    total += unit * qty;
    const files = (Array.isArray(li.files) ? li.files : []).slice(0, 20).map((f: any) => {
      const type = str(f.type, 100), size = Math.floor(+f.size || 0), img = /^image\/(jpeg|png|webp|gif)$/.test(type);
      if (size > (img ? IMG_MAX : FILE_MAX)) fail(413, `「${str(f.name, 60)}」は大きすぎます（写真以外のデータは10MBまで）`);
      const n = ++nf, name = str(f.name, 120) || "file";
      return { key: `asv_ofile_${sfx}_${n}`, name, type, path: `${sfx}/f${n}_${safeName(name)}` };
    });
    if (nf > 40) fail(400, "添付が多すぎます（40点まで）");
    return { id: it.id, name: it.name, variant: vi >= 0 ? it.v[vi][0] : "", ...(colors.length ? { color: li.color } : {}), lead: it.consult ? "ご相談" : P.leadText(it, st), qty, unit, listCost: P.listCost(it, vi), note: str(li.note, 2000), files, ...(it.consult ? { consult: true } : {}) };
  });
  const consult = items.some((i: any) => i.consult);
  // クーポン・紹介コード（オーダー相談は、お見積もりのときに値引きする）
  const coupon = b.coupon ? await resolveCoupon(String(b.coupon), email, st) : null;
  const boxLines = items.map((i: any) => ({ qty: i.qty, box: all.find((x) => x.id === i.id)?.box }));
  const T = P.totals(total, coupon ? P.couponDiscount(total, coupon, st) : 0, st, P.shipFee(boxLines, st));
  const fee = T.ship, tax = T.tax;
  const ship = shipOf(b.ship);
  const cust = { name: str(c.name, 200), email, ship, kumi: str(c.kumi, 50), contact: str(c.contact, 300), due: str(c.due, 20), use: str(c.use, 500), memo: str(c.memo, 4000) };
  // お受け取り希望日は、お届け目安の日（日本時間）より前は受け付けない。1日だけ余裕を持たせる
  if (cust.due) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cust.due)) fail(400, "お受け取り希望日が正しくありません");
    const earliest = new Date(Date.now() + 9 * 3600000 + (P.readyDays(items.map((i: any) => all.find((x) => x.id === i.id)), st) - 1) * DAY).toISOString().slice(0, 10);
    if (cust.due < earliest) fail(400, `お受け取り希望日は${+earliest.slice(5, 7)}月${+earliest.slice(8, 10)}日以降を選んでください`);
  }
  const lines = items.map((i: any) => `・${P.lineName(i)}　${i.qty}個 × ${i.consult ? "お見積もり" : yen(i.unit) + " = " + yen(i.unit * i.qty)}\n　納期目安：${i.lead}\n　添付：${i.files.length}点${i.note ? "\n　ご要望：" + i.note : ""}`);
  const summary = [`【${st.brand} 小ロットグッズ ご注文】`, "", `受付番号：${no}`, `お名前：${cust.name}`, `所属：${cust.kumi || "—"}`, `メール：${email}`, `お受け取り希望日：${cust.due || "未定"}`, "", "■お届け先", shipText(ship), `用途：${cust.use || "—"}`, "", "■ご注文アイテム", ...lines, "", ...(consult ? ["※オーダー相談を含むため、金額はお見積もりのあとに確定します"] : []), `小計：${yen(total)}`, ...(coupon ? [`${coupon.label}：${consult ? `お見積もりから${coupon.pct}%引き` : "−" + yen(T.discount)}`] : []), ...(fee ? [`送料：${yen(fee)}（${P.boxes(boxLines, st)}箱）`] : []), `消費税：${yen(tax)}`, `合計：${yen(T.total)}（税込・デザイン費・OPP袋込み）`, "", "■全体のご要望", cust.memo || "—"].join("\n");
  if (coupon && coupon.kind !== "referral") await claimCoupon(coupon.code, no);
  await kvPut(oid, { no, at: new Date().toISOString(), brand: st.brand, customer: cust, items, total, discount: T.discount, ship: fee, tax, summary, v: 2, ...(consult ? { consult: { state: "asking" } } : {}),
    ...(coupon ? { coupon: { code: coupon.code, kind: coupon.kind, pct: coupon.pct, cap: coupon.cap ?? null, label: coupon.label } } : {}),
    ...(coupon && coupon.kind === "referral" ? { referral: { code: coupon.code, by: coupon.by, rewarded: false } } : {}) });

  // 会員なら発送先を保存（チェックがあるとき）
  if (b.saveShip) { const t = await unsign(b.token); if (t && t.k === "s" && t.e === email) await addAddress(email, ship).catch((e) => console.error(e)); }
  const ticket = await sign({ k: "up", o: oid, exp: Date.now() + 3 * 3600000 });
  const payTicket = await sign({ k: "pay", o: oid, exp: Date.now() + 2 * DAY }); // 注文直後とStripeから戻ったときのお支払い用
  const uploads = [];
  for (const f of items.flatMap((i: any) => i.files)) uploads.push({ key: f.key, url: await signUpload(f.path) });
  // 受付メール（失敗しても注文は受け付け済み）
  try {
    await sendMail(email, `【${st.brand}】${consult ? "ご相談" : "ご注文"}を受け付けました（${no}）`, `${cust.name} 様\n\n${consult ? "オーダー相談をありがとうございます。以下の内容で受け付けました。\n製作できるかどうかと金額を確認して、マイページのメッセージでご連絡します。お支払いは、お見積もりにご納得いただいてからです。" : "ご注文ありがとうございます。以下の内容で受け付けました。\n内容を確認のうえ、デザインのご相談についてご連絡します。"}\n\n${summary}\n\n${NOTICE}\n\n■ご注文の状況はマイページで確認できます\n${MYPAGE}\n（このメールアドレスでログインできます）${FOOT}`);
    if (ADMINS[0]) await sendMail(ADMINS[0], `新しい小ロット${consult ? "のオーダー相談" : "注文"} ${no}（${cust.name}）`, summary + `\n\n管理画面：${SITE}/ledger-q7v2k9/order/`);
  } catch (e) { console.error(e); }
  return { order: oid, no, ticket, payTicket, files: items.flatMap((i: any) => i.files.map((f: any) => f.key)), uploads, total: T.total, consult };
}
async function upFile(b: any) {
  const t = await unsign(b.ticket);
  if (!t || t.k !== "up") fail(403, "添付の受付時間が過ぎました。お手数ですが、ご連絡ください");
  const o = await kvGet(t.o), key = String(b.key || "");
  const f = o && (o.items || []).flatMap((i: any) => i.files || []).find((x: any) => x.key === key);
  if (!f) fail(400, "添付の送り先が見つかりません");
  const old = await kvGet(key);
  if (old && (old.data || old.path)) fail(409, "この添付はすでに受け取っています");
  return { o: t.o, f };
}
// 注文ページがファイル置き場へ直接送ったあとに呼ぶ
async function fileDone(b: any) {
  const { o, f } = await upFile(b);
  if (!f.path) fail(400, "添付の送り先が見つかりません");
  const size = await objectSize(f.path);
  if (size < 0) fail(400, "添付が届いていません。もう一度お試しください");
  if (size > (/^image\/(jpeg|png|webp|gif)$/.test(f.type || "") ? IMG_MAX : FILE_MAX)) fail(413, `「${f.name}」は大きすぎます（写真以外のデータは10MBまで）`);
  await kvPut(f.key, { order: o, name: f.name, type: f.type || "application/octet-stream", path: f.path, size });
  return { ok: true };
}
// 古い受け口（データを直接送る）。届いた中身はファイル置き場へ入れる
async function upload(b: any) {
  const { o, f } = await upFile(b);
  const data = String(b.data || ""), d = fromDataUrl(data);
  if (!d || d.bytes.length > IMG_MAX) fail(413, "ファイルが大きすぎます");
  const path = f.path || `${o.slice(10)}/${f.key}`;
  await putObject(path, d!.bytes, f.type || d!.type);
  await kvPut(f.key, { order: o, name: f.name, type: f.type || d!.type, path, size: d!.bytes.length });
  return { ok: true };
}

/* ---------- メールのコードでログイン ---------- */
async function otpSend(b: any, ip: string) {
  const email = normEmail(b.email);
  if (!email) fail(400, "メールアドレスを正しく入力してください");
  if (!RESEND) fail(503, "ただいまログインできません（メールの準備中）");
  await limit("asv_otp_rl_ip_" + (await sha(ip)).slice(0, 32), 20, 3600000);
  const k = "asv_otp_" + (await sha(email)).slice(0, 40), rec = (await kvGet(k)) || {};
  const sent: number[] = (rec.sent || []).filter((x: number) => Date.now() - x < 3600000);
  if (sent.length && Date.now() - sent[sent.length - 1] < 60000) fail(429, "コードを送ったばかりです。1分ほど待ってからお試しください");
  if (sent.length >= 5) fail(429, "コードの送信回数が多すぎます。1時間ほどあけてからお試しください");
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000, code = String(n).padStart(6, "0");
  sent.push(Date.now());
  await kvPut(k, { h: await sha(code + "|" + email), exp: Date.now() + 10 * 60000, tries: 0, sent });
  const ok = await sendMail(email, `ログインコード：${code}`, `${BRAND} マイページのログインコードです。\n\n　${code}\n\n10分以内に、ログイン画面に入力してください。\nお心当たりがない場合は、このメールを破棄してください。${FOOT}`);
  if (!ok) fail(502, "メールを送れませんでした。時間をおいてお試しください");
  return { ok: true };
}
async function otpVerify(b: any) {
  const email = normEmail(b.email), code = String(b.code || "").replace(/\D/g, "");
  if (!email || code.length !== 6) fail(400, "6桁のコードを入力してください");
  const k = "asv_otp_" + (await sha(email)).slice(0, 40), rec = await kvGet(k);
  if (!rec || !rec.h || rec.exp < Date.now()) fail(400, "コードの有効期限が切れています。もう一度コードを送ってください");
  if (rec.tries >= 5) fail(429, "入力の回数が多すぎます。もう一度コードを送ってください");
  if (!same(rec.h, await sha(code + "|" + email))) { rec.tries = (rec.tries || 0) + 1; await kvPut(k, rec); fail(400, "コードが違います"); }
  await kvPut(k, { sent: rec.sent || [] });
  const admin = ADMINS.includes(email);
  // keep：true＝「30日間ログインしたままにする」、false＝今回だけ（1日で切れる）、指定なし＝今まで通り（管理画面など）
  const days = b.keep === true ? 30 : b.keep === false ? 1 : admin ? 30 : 60;
  const token = await sign({ k: "s", e: email, r: admin ? "admin" : "c", exp: Date.now() + days * DAY });
  return { token, email, admin };
}

/* ---------- メッセージ（注文ごと。お客様と管理者のやりとり） ---------- */
const msgKey = (order: string) => "asv_omsg_" + order.slice(10);
async function msgs(order: string) { return ((await kvGet(msgKey(order))) || { m: [] }).m || []; }
async function postMsg(order: string, from: "c" | "a", text: string, o?: any) {
  const t = str(text, 4000);
  if (!t) fail(400, "メッセージを入力してください");
  const k = msgKey(order), rec = (await kvGet(k)) || { m: [] };
  rec.m = [...(rec.m || []), { f: from, t, at: new Date().toISOString() }].slice(-500);
  await kvPut(k, rec);
  o = o || (await kvGet(order));
  try {
    if (from === "c" && ADMINS[0]) await sendMail(ADMINS[0], `メッセージ：${o?.no}（${o?.customer?.name || ""}）`, `${o?.no} のお客様からメッセージが届きました。\n\n${t}\n\n管理画面：${SITE}/ledger-q7v2k9/order/`);
    const email = normEmail(o?.customer?.email);
    if (from === "a" && email) await sendMail(email, `【${o?.brand || BRAND}】メッセージが届いています（${o?.no}）`, `${o?.customer?.name || ""} 様\n\nご注文（${o?.no}）について、メッセージをお送りしました。\n\n${t}\n\nお返事はマイページのメッセージからお送りください。\n${MYPAGE}${FOOT}`);
  } catch (e) { console.error(e); }
  return rec.m;
}
// お見積もり（オーダー相談）：管理者が金額を決める／お断りする
async function quote(b: any) {
  const order = String(b.order || ""), o = await kvGet(order);
  if (!o || !o.items || !o.consult) fail(400, "オーダー相談の注文ではありません");
  if (o.consult.state === "accepted") fail(409, "お客様がすでに注文を確定しています");
  if (!b.ok) {
    o.consult = { ...o.consult, state: "declined", at: new Date().toISOString() };
    await kvPut(order, o);
    await postMsg(order, "a", str(b.message, 4000) || "ご相談の内容を確認しましたが、今回は製作が難しいため、お見積もりをお出しできませんでした。申し訳ありません。", o);
    return { ok: true };
  }
  const shop = await loadShop(), st = settingsOf(shop);
  for (const l of b.lines || []) {
    const it = o.items[+l.i];
    if (!it || !it.consult) continue;
    const unit = Math.round(+l.unit), qty = Math.floor(+l.qty);
    if (!(unit > 0 && unit < 10000000) || !(qty > 0 && qty <= 100000)) fail(400, "単価と数量を正しく入力してください");
    it.unit = unit; it.qty = qty; it.quoted = true;
    if (l.lead) it.lead = str(l.lead, 40);
  }
  if (o.items.some((i: any) => i.consult && !i.quoted)) fail(400, "すべての相談アイテムに金額を入れてください");
  o.total = o.items.reduce((a: number, i: any) => a + i.unit * i.qty, 0);
  const T = P.totals(o.total, o.coupon ? P.couponDiscount(o.total, o.coupon, st) : 0, st, P.shipFee(o.items.map((i: any) => ({ qty: i.qty, box: (shop?.items || []).find((x: any) => x.id === i.id)?.box })), st));
  o.discount = T.discount; o.ship = T.ship; o.tax = T.tax;
  o.consult = { ...o.consult, state: "quoted", at: new Date().toISOString() };
  await kvPut(order, o);
  const detail = o.items.map((i: any) => `・${P.lineName(i)}　${i.qty}個 × ${yen(i.unit)} = ${yen(i.unit * i.qty)}`).join("\n");
  await postMsg(order, "a", `お見積もりをお送りします。\n\n${detail}${o.discount ? `\n${o.coupon.label}：−${yen(o.discount)}` : ""}${o.ship ? `\n送料：${yen(o.ship)}` : ""}\n消費税：${yen(o.tax)}\n合計：${yen(T.total)}（税込）${str(b.message, 2000) ? "\n\n" + str(b.message, 2000) : ""}\n\nこの内容でよろしければ、マイページの「この内容で注文する」を押してください。`, o);
  return { ok: true };
}
async function accept(email: string, order: string, mine: (o: unknown) => Promise<any>) {
  const o = await mine(order);
  if (!o.consult || o.consult.state !== "quoted") fail(409, "お見積もりがまだ届いていないか、すでに確定しています");
  o.consult = { ...o.consult, state: "accepted", acceptedAt: new Date().toISOString() };
  await kvPut(order, o);
  try { if (ADMINS[0]) await sendMail(ADMINS[0], `オーダー相談が注文になりました：${o.no}（${o.customer?.name || ""}）`, `${o.no} のお客様が、お見積もり（${yen(o.total - (o.discount || 0) + o.ship + o.tax)}）で注文を確定しました。\n\n管理画面：${SITE}/ledger-q7v2k9/order/`); } catch (e) { console.error(e); }
  return { ok: true };
}

/* ---------- 入場パスワード（教えた人だけが注文ページ・マイページに入れる） ---------- */
// 設定は asv_oconf（非公開）。パスワードは塩を足したハッシュで保存し、変えると古い入場証は使えなくなる
async function conf() { return (await kvGet("asv_oconf")) || {}; }
async function gateEnter(b: any, ip: string) {
  await limit("asv_otp_rl_gate_" + (await sha(ip)).slice(0, 32), 10, 600000);
  await limit("asv_otp_rl_gate_all", 500, 3600000); // IPを変えながらの総当たりも止める（全体で1時間500回まで）
  const c = await conf();
  if (!c.gateHash) fail(503, "ただいま準備中です");
  if (!same(c.gateHash, await sha(c.gateSalt + "|" + String(b.password || "").normalize("NFKC")))) fail(403, "パスワードが違います");
  return { gate: await sign({ k: "gate", v: c.gateVer, exp: Date.now() + 30 * DAY }) };
}
async function gateOk(token: unknown) {
  const t = await unsign(token), c = await conf();
  return !!(t && t.k === "gate" && c.gateHash && t.v === c.gateVer);
}
async function gateSet(b: any) {
  const pw = String(b.password || "").normalize("NFKC");
  if (pw.length < 6) fail(400, "パスワードは6文字以上にしてください");
  const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const c = await conf();
  await kvPut("asv_oconf", { ...c, gateSalt: salt, gateHash: await sha(salt + "|" + pw), gateVer: (c.gateVer || 0) + 1, gateAt: new Date().toISOString() });
  return { ok: true };
}

/* ---------- スタッフ（スタッフ用ページ：売上と分配は見せる。単価・原価・お客様の連絡先は見せない） ---------- */
// パスワードは管理画面で設定（asv_oconf.staffHash）。短いパスワードでも総当たりできないよう、失敗は全体で1日30回まで
const STAFF_STATUS = ["デザイン中", "製作中"]; // スタッフが変えられる状況
const ORDER_KEY = /^asv_order_[0-9]{12}_[A-Z0-9]{4}$/;
async function staffSet(b: any) {
  const pw = String(b.password || "").normalize("NFKC").trim();
  if (pw.length < 4) fail(400, "パスワードは4文字以上にしてください");
  const salt = b64u(crypto.getRandomValues(new Uint8Array(16))), c = await conf();
  await kvPut("asv_oconf", { ...c, staffSalt: salt, staffHash: await sha(salt + "|" + pw), staffVer: (c.staffVer || 0) + 1, staffAt: new Date().toISOString() });
  await kvPut("asv_otp_rl_staff_fail", { t: [] }); // 設定し直したらロックも解除
  return { ok: true };
}
async function staffLogin(b: any, ip: string) {
  await limit("asv_otp_rl_staff_" + (await sha(ip)).slice(0, 32), 5, 600000);
  const fk = "asv_otp_rl_staff_fail", fr = (await kvGet(fk)) || {}, fails: number[] = (fr.t || []).filter((x: number) => Date.now() - x < DAY);
  if (fails.length >= 30) fail(429, "ロック中です。管理者に連絡してください");
  const c = await conf();
  if (!c.staffHash) fail(503, "スタッフ用パスワードがまだ設定されていません");
  if (!same(c.staffHash, await sha(c.staffSalt + "|" + String(b.password || "").normalize("NFKC").trim()))) {
    fails.push(Date.now()); await kvPut(fk, { t: fails });
    if (fails.length >= 30 && ADMINS[0]) { try { await sendMail(ADMINS[0], "アトリエのスタッフページがロックされました", `スタッフ用パスワードの入力ミスが24時間で30回を超えたため、スタッフページをロックしました。\n心当たりがなければ、管理画面の「クーポン・入場」でスタッフ用パスワードを変えてください（変えるとロックも解除されます）。\n${SITE}/ledger-q7v2k9/order/`); } catch (e) { console.error(e); } }
    fail(403, "パスワードが違います");
  }
  return { token: await sign({ k: "st", v: c.staffVer, exp: Date.now() + 30 * DAY }) };
}
async function staffOk(t: any) { const c = await conf(); return !!(t && t.k === "st" && c.staffHash && t.v === c.staffVer); }
// スタッフに見せる注文（売上・単価・分配・原価の合計は見せる。メール・住所・電話は外す）
function staffOrder(k: string, v: any) {
  const c = v.customer || {};
  const sales = (v.items || []).reduce((a: number, i: any) => a + (+i.unit || 0) * (+i.qty || 0), 0) - (+v.discount || 0); // 管理画面の経理と同じ（税別・値引き後・送料抜き）
  return { key: k, no: v.no, at: v.at, sales, name: c.name || "", kumi: c.kumi || "", due: c.due || "", use: c.use || "", memo: c.memo || "", consult: v.consult ? { state: v.consult.state } : null,
    items: (v.items || []).map((i: any) => ({ name: i.name, variant: i.variant || "", color: i.color || "", qty: i.qty, unit: i.consult && !i.quoted ? null : +i.unit || 0, lead: i.lead || "", note: i.note || "", files: (i.files || []).map((f: any) => ({ key: f.key, name: f.name, type: f.type })) })) };
}
// 1件の分配（管理画面 order/acct.js の split と同じ計算。古い注文の原価はいまの商品データから補う）
function staffSplit(k: string, v: any, meta: any, shop: any) {
  const items = shop?.items || [], st = settingsOf(shop);
  const o = { discount: v.discount, ship: v.ship, tax: v.tax, items: (v.items || []).map((i: any) => {
    if (i.listCost != null) return i;
    const it = items.find((x: any) => x.id === i.id), vi = it && it.v ? it.v.map((x: any) => x[0]).indexOf(i.variant) : -1;
    return { unit: i.unit, qty: i.qty, listCost: it ? P.listCost(it, vi) : 0 };
  }) };
  const x = P.split(o, (meta?.acct || {})[k], st);
  return { sales: x.sales, base: x.base, pool: x.pool, yuki: x.yuki, mitsui: x.mitsui, design: x.designNet, cost: x.cost, estimated: !!x.estimated, pct: [st.sharePool, st.shareYuki, st.shareMitsui], costRatio: st.costRatio, designFee: st.designFee };
}
async function staffApi(a: string, b: any) {
  if (a === "st_data") {
    const [rows, meta, appr, msg, shop] = await Promise.all([kvList("asv_order_"), kvGet("asv_order_meta"), kvList("asv_oappr_"), kvList("asv_omsg_"), loadShop()]);
    const m = meta || {}, by = (x: { key: string; value: any }[], n: number) => Object.fromEntries(x.map((r) => [r.key.slice(n), r.value]));
    return { orders: rows.filter((r) => ORDER_KEY.test(r.key) && r.value && r.value.items).map((r) => ({ ...staffOrder(r.key, r.value), x: staffSplit(r.key, r.value, meta, shop) })),
      status: m.status || {}, proof: m.proof || {}, track: Object.fromEntries(Object.entries(m.track || {}).map(([k, t]: [string, any]) => [k, { carrier: t?.carrier || "", no: t?.no || "" }])),
      appr: by(appr, 10), msgs: Object.fromEntries(msg.map((r) => [r.key.slice(9), (r.value && r.value.m) || []])), statuses: STAFF_STATUS };
  }
  if (a === "st_get") {
    const key = String(b.key || "");
    if (!/^asv_o(file|proof)_[0-9]{12}_[A-Z0-9]{4}_/.test(key)) fail(400, "ファイルが見つかりません");
    return { value: await withUrl(await kvGet(key)) };
  }
  const order = String(b.order || "");
  if (!ORDER_KEY.test(order) || !(await kvGet(order))) fail(404, "注文が見つかりません");
  if (a === "st_status") {
    if (!STAFF_STATUS.includes(b.status)) fail(400, "この状況には変えられません");
    const m = (await kvGet("asv_order_meta")) || {};
    m.status = { ...(m.status || {}), [order]: b.status };
    await kvPut("asv_order_meta", m);
    return { ok: true };
  }
  if (a === "st_proof_file") {
    const key = String(b.key || ""), mt = key.match(/^asv_oproof_([0-9]{12}_[A-Z0-9]{4})_[0-9]{1,3}_[0-9]{1,2}$/);
    if (!mt || "asv_order_" + mt[1] !== order) fail(400, "ファイルの名前が正しくありません");
    if (typeof b.data !== "string" || !/^data:image\/jpeg;base64,/.test(b.data) || b.data.length > 8 * MB) fail(400, "画像を読み込めませんでした");
    await kvPut(key, await storeHeavy(key, { name: str(b.name, 200), type: "image/jpeg", data: b.data, thumb: typeof b.thumb === "string" && b.thumb.length < MB ? b.thumb : "" }));
    return { ok: true };
  }
  if (a === "st_proof") {
    const m = (await kvGet("asv_order_meta")) || {}, cur = (m.proof || {})[order], v = cur ? cur.v + 1 : 1;
    if (+b.v !== v) fail(409, "ほかの人がデザイン案を送りました。ページを読み込み直してください");
    const sfx = order.slice(10), files = (Array.isArray(b.files) ? b.files : []).slice(0, 10).map((f: any) => ({ key: String(f.key || ""), name: str(f.name, 200), type: "image/jpeg" }))
      .filter((f: any) => f.key.startsWith(`asv_oproof_${sfx}_${v}_`));
    if (!files.length) fail(400, "デザイン案の画像を選んでください");
    const note = str(b.note, 2000);
    m.proof = { ...(m.proof || {}), [order]: { v, files, note, at: new Date().toISOString(), by: "staff" } };
    await kvPut("asv_order_meta", m);
    const mm = await postMsg(order, "a", `デザイン案（第${v}版）をお送りしました。マイページでご確認のうえ、「この内容で進める」か「修正をお願いする」を選んでください。` + (note ? "\n\n" + note : ""));
    return { ok: true, proof: m.proof[order], m: mm };
  }
  if (a === "st_msg") return { m: await postMsg(order, "a", b.text) };
  fail(400, "unknown action");
}

/* ---------- クーポン・紹介 ---------- */
// クーポン：asv_ocoupon_<コード> = { code, pct, cap, used, usedBy, expires, owner（その人だけ使える）, kind, note }
// クーポンはすべて1回限り。使ったコードは二度と使えない（記録は消さないので、同じ名前でも作り直せない）
// 紹介コード：会員ごとに1つ（asv_ocust の refCode）。asv_oref_<コード> = { email }
const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);
async function resolveCoupon(raw: string, email: string, st: any) {
  const code = normCode(raw);
  if (!code) return null;
  const c = await kvGet("asv_ocoupon_" + code);
  if (c && c.code) {
    if (c.off) fail(400, "このクーポンは使えません");
    if (c.expires && c.expires < new Date().toISOString()) fail(400, "クーポンの有効期限が切れています");
    if (c.used) fail(400, "このクーポンは使用済みです");
    if (c.owner && c.owner !== email) fail(400, "このクーポンは、発行されたご本人のメールアドレスでのみ使えます");
    return { code, kind: "coupon", pct: +c.pct, cap: c.cap ?? null, label: `クーポン（${code}・${+c.pct}%引き）` };
  }
  const r = await kvGet("asv_oref_" + code);
  if (r && r.email) {
    if (r.email === email) fail(400, "ご自身の紹介コードは使えません");
    if ((await refUsed(r.email, +st.refMax)) >= +st.refMax) fail(400, "この紹介コードは、ご紹介できる上限に達しています");
    const prev = await kvList("asv_order_", `&value->customer->>email=eq.${encodeURIComponent(email)}`, "key", 1);
    if (prev.length) fail(400, "紹介コードは、初めてのご注文でのみ使えます");
    return { code, kind: "referral", by: r.email, pct: +st.refPct, cap: null, label: `紹介割引（${+st.refPct}%引き）` };
  }
  fail(400, "クーポン・紹介コードが見つかりません");
}
// 使う直前に「使用済み」として押さえる。同時に2件来ても、データベースの条件付き更新で先の1件だけが通る
async function claimCoupon(code: string, no: string) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}?key=eq.${encodeURIComponent("asv_ocoupon_" + code)}&value->>used=is.null`, { method: "PATCH", headers: { ...H, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ value: { ...(await kvGet("asv_ocoupon_" + code)), used: 1, usedBy: no, usedAt: new Date().toISOString() } }) });
  if (!r.ok || !(await r.json()).length) fail(400, "このクーポンは使用済みです");
}
// 紹介コードを使って注文された件数（1人がご紹介できるのは refMax 組まで。キャンセルになった注文は数えない）
async function refUsed(email: string, _max: number) {
  const [rows, meta] = await Promise.all([kvList("asv_order_", `&value->referral->>by=eq.${encodeURIComponent(email)}`, "key", 200), kvGet("asv_order_meta")]);
  const status = meta?.status || {};
  return rows.filter((r) => status[r.key] !== "キャンセル").length;
}
async function refCodeFor(email: string) {
  const k = await custKey(email), v = (await kvGet(k)) || { email, at: new Date().toISOString() };
  if (v.refCode) return v.refCode;
  let code = "";
  for (let i = 0; i < 5 && !code; i++) {
    const c = "R-" + [...crypto.getRandomValues(new Uint8Array(6))].map((x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
    if (!(await kvGet("asv_oref_" + c)) && !(await kvGet("asv_ocoupon_" + c))) code = c;
  }
  await kvPut("asv_oref_" + code, { email });
  await kvPut(k, { ...v, email, refCode: code });
  return code;
}
// 紹介した人へのお礼：紹介された人の入金が確認できたら、5%オフのクーポンを1回分出してメールで知らせる。
// Stripeで支払われたとき（stripe-webhook → reward_paid）と、管理画面で「入金確認」以降にしたとき（銀行振込など）の両方から呼ばれる
async function rewardOne(k: string, st: any) {
  const o = await kvGet(k);
  if (!o || !o.referral || o.referral.rewarded) return false;
  const code = "THX-" + [...crypto.getRandomValues(new Uint8Array(6))].map((x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
  const expires = new Date(Date.now() + (+st.refDays || 180) * DAY).toISOString();
  o.referral = { ...o.referral, rewarded: code, rewardedAt: new Date().toISOString() };
  await kvPut(k, o); // 先に「出した」と記録して、二重に出さない
  await kvPut("asv_ocoupon_" + code, { code, pct: +st.refPct, owner: o.referral.by, expires, kind: "reward", note: `紹介のお礼（${o.no}）`, at: new Date().toISOString() });
  try {
    await sendMail(o.referral.by, `【${BRAND}】ご紹介のお礼のクーポン`, `ご紹介いただいた方のお支払いを確認しました。ありがとうございます。\nお礼として、次回のご注文で使えるクーポンをお送りします。\n\nクーポンコード：${code}\n割引：${+st.refPct}%オフ（最大${yen(+st.couponCap)}）\n有効期限：${expires.slice(0, 10)}\n※1回限り。このメールアドレスでのご注文に使えます。マイページにも表示されます。\n\n${SITE}/gl-order-r7m2/${FOOT}`);
  } catch (e) { console.error(e); }
  return true;
}
async function rewardReferrals(meta: any) {
  const st = settingsOf(await loadShop());
  for (const [k, status] of Object.entries(meta?.status || {})) if (PAID_STATES.includes(status as string)) await rewardOne(k, st);
}

/* ---------- 会員情報（お名前など。次の注文で自動入力する） ---------- */
const custKey = async (email: string) => "asv_ocust_" + (await sha(email)).slice(0, 40);
async function profileGet(email: string) { const v = await kvGet(await custKey(email)); return v && v.email ? v : null; }
async function profileSave(email: string, b: any) {
  const p = b.profile || {}, old = (await profileGet(email)) || { at: new Date().toISOString() };
  const addresses = Array.isArray(p.addresses) ? p.addresses.slice(0, 5).map(shipOf) : old.addresses || [];
  const v = { ...old, email, name: str(p.name, 200), kumi: str(p.kumi, 50), addresses, upd: new Date().toISOString() };
  if (!v.name) fail(400, "お名前を入力してください");
  await kvPut(await custKey(email), v);
  return v;
}

async function addAddress(email: string, a: any) {
  const k = await custKey(email), v = (await kvGet(k)) || { email, name: "", at: new Date().toISOString() };
  const same = (x: any) => x.zip === a.zip && x.addr === a.addr && (x.bldg || "") === (a.bldg || "") && x.name === a.name;
  v.addresses = [a, ...(v.addresses || []).filter((x: any) => !same(x))].slice(0, 5);
  v.email = email;
  await kvPut(k, v);
}

/* ---------- 注文番号で確認（会員登録なしの方） ---------- */
async function guest(b: any, ip: string) {
  await limit("asv_otp_rl_guest_" + (await sha(ip)).slice(0, 32), 20, 3600000);
  const no = String(b.no || "").trim().toUpperCase().replace(/\s/g, ""), email = normEmail(b.email);
  if (!/^GL-[0-9]{6}-[A-Z0-9]{4}$/.test(no) || !email) fail(400, "受付番号とメールアドレスを入力してください");
  const rows = await kvList("asv_order_", `&value->>no=eq.${encodeURIComponent(no)}`, "key,value", 5);
  const r = rows.find((x) => x.value && x.value.items && normEmail(x.value.customer?.email) === email);
  if (!r) fail(404, "ご注文が見つかりません。受付番号とメールアドレスをご確認ください");
  return { token: await sign({ k: "g", o: r!.key, e: email, exp: Date.now() + 2 * DAY }), email };
}

/* ---------- 管理画面 ---------- */
const adminKey = (k: unknown) => typeof k === "string" && k.length < 200 && ADMIN_KEYS.some((p) => k.startsWith(p));
async function notify(b: any) {
  const o = await kvGet(String(b.order || ""));
  if (!o || !o.items) fail(404, "注文が見つかりません");
  const email = normEmail(o.customer?.email);
  if (!email) fail(400, "この注文にはメールアドレスがありません");
  const [view] = await customerView([{ key: String(b.order), value: o }]);
  const st = view.canceled ? "キャンセル" : STAGES[Math.max(0, view.stage)];
  let body = `${o.customer?.name || ""} 様\n\nご注文（${o.no}）の状況が更新されました。\n\n現在の状況：${st}`;
  if (view.proof && !view.approval) body += "\n\nデザイン案をお送りしました。マイページでご確認のうえ、「この内容で進める」か「修正をお願いする」を選んでください。";
  if (view.track && view.track.no) body += `\n\n発送しました。\n配送会社：${view.track.carrier || "—"}\nお問い合わせ番号：${view.track.no}`;
  if (str(b.message, 2000)) body += "\n\n" + str(b.message, 2000);
  body += `\n\n■マイページ\n${MYPAGE}${FOOT}`;
  const ok = await sendMail(email, `【${o.brand || BRAND}】ご注文の状況のお知らせ（${o.no}）`, body);
  if (!ok) fail(502, "メールを送れませんでした");
  return { ok: true, to: email };
}

// 管理画面は状況（meta）を丸ごと保存する。開いている間にStripeの入金が入っていたら、その反映（入金確認・実際の手数料）を残す
async function keepPaid(meta: any) {
  if (!meta || typeof meta !== "object") return meta;
  const paid = await kvList("asv_opaid_", "", "key,value", 1000);
  meta.status = meta.status || {}; meta.acct = meta.acct || {};
  for (const p of paid) {
    const k = "asv_order_" + p.key.slice(10);
    if (!p.value?.at) continue;
    if (!meta.status[k] || meta.status[k] === "新規") meta.status[k] = "入金確認";
    if (p.value.fee != null && meta.acct[k]?.stripeFee == null) meta.acct[k] = { ...(meta.acct[k] || {}), stripeFee: p.value.fee };
  }
  return meta;
}
// お支払いページ：注文したご本人だけが開ける（注文直後の受付票、またはマイページのログイン）
async function checkout(b: any, s: any) {
  const order = String(b.order || "");
  const t = await unsign(b.ticket);
  if (!(t && t.k === "pay" && t.o === order)) {
    if (!s || (s.k !== "s" && s.k !== "g") || (s.k === "g" && s.o !== order)) fail(401, "マイページにログインしてから、お支払いへ進んでください");
    await ownOrder(s.e, order);
  }
  const r = await fetch(`${SB}/functions/v1/create-checkout`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SR, Authorization: `Bearer ${SR}`, "x-internal": SR }, body: JSON.stringify({ order }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) fail(r.status >= 400 && r.status < 500 ? r.status : 502, j.error || "お支払いページを開けませんでした");
  return j;
}

/* ---------- 受付 ---------- */
Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return out({ error: "method" }, 405);
  // 送り主のIP。x-forwarded-for の先頭は送り主が書き換えられるので、基盤が付ける値を優先する
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "").split(",").pop()!.trim() || "unknown";
  try {
    const b = await req.json().catch(() => ({}));
    const a = String(b.action || "");
    if (a === "ping") return out({ ok: true, mail: !!RESEND, gate: !!(await conf()).gateHash });
    if (a === "gate") return out(await gateEnter(b, ip));
    // Stripeの入金通知（stripe-webhook）からの呼び出し。サーバー同士の合言葉（サービス用の鍵）で確かめる
    if (a === "reward_paid") {
      if (!same(req.headers.get("x-internal") || "", SR)) fail(403, "forbidden");
      return out({ rewarded: await rewardOne(String(b.order || ""), settingsOf(await loadShop())) });
    }
    // 入場パスワードを通った人だけ（管理者のログインは除く）
    const needGate = ["submit", "otp_send", "guest", "coupon_check"].includes(a) && !(a === "otp_send" && ADMINS.includes(normEmail(b.email)));
    if (needGate && !(await gateOk(b.gate))) fail(401, "入場パスワードを入れてください");
    if (a === "coupon_check") {
      await limit("asv_otp_rl_cp_" + (await sha(ip)).slice(0, 32), 30, 3600000);
      const st = settingsOf(await loadShop()), c = await resolveCoupon(String(b.code || ""), normEmail(b.email), st);
      return out(c ? { code: c.code, kind: c.kind, pct: c.pct, cap: c.cap ?? +st.couponCap, label: c.label } : { error: "コードを入れてください" });
    }
    if (a === "submit") return out(await submit(b, ip));
    if (a === "file") return out(await upload(b));
    if (a === "file_done") return out(await fileDone(b));
    if (a === "otp_send") return out(await otpSend(b, ip));
    if (a === "otp_verify") { const v = await otpVerify(b); return out({ ...v, profile: await profileGet(v.email) }); }
    if (a === "guest") return out(await guest(b, ip));
    if (a === "checkout") return out(await checkout(b, await unsign(b.token)));
    if (a === "staff_login") return out(await staffLogin(b, ip));

    const s = await unsign(b.token);
    if (a.startsWith("st_")) { if (!(await staffOk(s))) fail(401, "スタッフ用パスワードを入れてください"); return out(await staffApi(a, b)); }
    if (!s || (s.k !== "s" && s.k !== "g")) fail(401, "ログインしてください");
    const email = s.e as string, isGuest = s.k === "g";
    // 注文番号で入った人は、その1件だけ
    const mine = async (order: unknown) => { if (isGuest && order !== s.o) fail(404, "注文が見つかりません"); return ownOrder(email, order); };
    if (a === "profile") return out({ email, guest: isGuest, profile: isGuest ? null : await profileGet(email) });
    if (a === "my_coupons") {
      if (isGuest) return out({ refCode: null, coupons: [] });
      const st = settingsOf(await loadShop()), all = await kvList("asv_ocoupon_", `&value->>owner=eq.${encodeURIComponent(email)}`, "key,value", 50);
      const now = new Date().toISOString();
      return out({ refCode: await refCodeFor(email), refPct: +st.refPct, cap: +st.couponCap, refMax: +st.refMax, refLeft: Math.max(0, +st.refMax - (await refUsed(email, +st.refMax))),
        coupons: all.map((r) => r.value).filter((c) => !c.off && !c.used && !(c.expires && c.expires < now)).map((c) => ({ code: c.code, pct: c.pct, expires: c.expires, note: c.note })) });
    }
    if (a === "profile_save") { if (isGuest) fail(403, "会員登録してください"); return out({ profile: await profileSave(email, b) }); }

    // お客様
    if (a === "my_orders") {
      const rows = isGuest ? [{ key: s.o as string, value: await mine(s.o) }] : await kvList("asv_order_", `&value->customer->>email=eq.${encodeURIComponent(email)}`, "key,value", 200);
      return out({ email, guest: isGuest, orders: (await customerView(rows)).sort((x, y) => String(y.at).localeCompare(String(x.at))) });
    }
    if (a === "proof_file") {
      const key = String(b.key || ""), mt = key.match(/^asv_oproof_([0-9]{12}_[A-Z0-9]{4})_/);
      if (!mt) fail(400, "ファイルが見つかりません");
      if (s.r !== "admin") await mine("asv_order_" + mt![1]);
      const f = await kvGet(key);
      if (!f) fail(404, "ファイルが見つかりません");
      if (f.data) return out({ name: f.name, type: f.type, url: f.data });
      if (f.path && !f.archived) return out({ name: f.name, type: f.type, url: await signGet(f.path, 3600), thumb: f.thumb || "" });
      if (f.thumb) return out({ name: f.name, type: "image/jpeg", url: f.thumb, archived: true });
      fail(410, "保管済みです");
    }
    if (a === "msgs") { await (s.r === "admin" && !isGuest ? Promise.resolve() : mine(b.order)); return out({ m: await msgs(String(b.order)) }); }
    if (a === "msg_send") {
      if (s.r === "admin" && !isGuest) return out({ m: await postMsg(String(b.order), "a", b.text) });
      const o = await mine(b.order);
      await limit("asv_otp_rl_msg_" + String(b.order).slice(10), 30, 3600000);
      return out({ m: await postMsg(String(b.order), "c", b.text, o) });
    }
    if (a === "accept") return out(await accept(email, String(b.order), mine));
    if (a === "approve") {
      const o = await mine(b.order), sfx = String(b.order).slice(10);
      const meta = (await kvGet("asv_order_meta")) || {}, pr = (meta.proof || {})[b.order];
      if (!pr || pr.v !== +b.v) fail(409, "デザイン案が更新されています。ページを読み込み直してください");
      const rec = { v: pr.v, ok: !!b.ok, comment: str(b.comment, 2000), at: new Date().toISOString() };
      if (!rec.ok && !rec.comment) fail(400, "修正してほしい内容を書いてください");
      await kvPut("asv_oappr_" + sfx, rec);
      try { if (ADMINS[0]) await sendMail(ADMINS[0], `デザイン${rec.ok ? "OK" : "修正のお願い"}：${o.no}（${o.customer?.name || ""}）`, `${o.no} のデザイン案（第${pr.v}版）に返事がありました。\n\n${rec.ok ? "この内容で進める" : "修正をお願いする"}\n${rec.comment || ""}\n\n管理画面：${SITE}/ledger-q7v2k9/order/`); } catch (e) { console.error(e); }
      return out({ ok: true, approval: rec });
    }

    // 管理者
    if (isGuest || s.r !== "admin") fail(403, "この操作はできません");
    if (a === "kv_get") { if (!adminKey(b.key)) fail(400, "key"); return out({ value: await withUrl(await kvGet(b.key)) }); }
    if (a === "kv_list") { if (!adminKey(b.prefix)) fail(400, "prefix"); return out({ rows: await kvList(b.prefix) }); }
    if (a === "kv_put") {
      if (!adminKey(b.key)) fail(400, "key");
      const heavy = /^asv_o(file|proof)_/.test(b.key);
      if (b.key.startsWith("asv_ocoupon_")) { const old = await kvGet(b.key); if (old?.used) b.value = { ...b.value, used: old.used, usedBy: old.usedBy, usedAt: old.usedAt }; }
      if (b.key === "asv_order_meta") b.value = await keepPaid(b.value);
      await kvPut(b.key, heavy ? await storeHeavy(b.key, b.value) : b.value);
      if (b.key === "asv_order_meta") await rewardReferrals(b.value).catch((e) => console.error(e)); // 入金確認で紹介のお礼
      return out({ ok: true });
    }
    if (a === "gate_set") return out(await gateSet(b));
    if (a === "gate_info") { const c = await conf(); return out({ set: !!c.gateHash, at: c.gateAt || null, staff: { set: !!c.staffHash, at: c.staffAt || null } }); }
    if (a === "staff_set") return out(await staffSet(b));
    if (a === "kv_del") { if (!adminKey(b.key)) fail(400, "key"); await kvDel(b.key); return out({ ok: true }); }
    if (a === "notify") return out(await notify(b));
    if (a === "quote") return out(await quote(b));
    return out({ error: "unknown action" }, 400);
  } catch (e) {
    if (e instanceof Fail) return out({ error: e.message }, e.status);
    console.error(e);
    return out({ error: "うまく処理できませんでした。時間をおいてお試しください" }, 500);
  }
});
