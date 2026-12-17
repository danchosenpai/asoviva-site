// GOODS LIST 小ロット注文 ― 注文の受付・お客様マイページ・管理画面の窓口（1つの関数でまとめて受ける）
// 注文データ（asv_order_* など）は、このサーバー関数からしか読み書きできないようにする（RLSで一般公開の鍵からは遮断）。
// 必要な秘密の値：RESEND_API_KEY（メール送信）。任意：MAIL_FROM、ADMIN_EMAILS（カンマ区切り）
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY は自動で入る。

const TABLE = "kv_store_c6e4d527";
const SB = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND = Deno.env.get("RESEND_API_KEY") || "";
const FROM = Deno.env.get("MAIL_FROM") || "GOODS LIST <no-reply@mail.goodslist.jp>";
const ADMINS = (Deno.env.get("ADMIN_EMAILS") || "info@asoviva.online,chan32@asoviva.online").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const SITE = "https://asoviva.online";
const MYPAGE = SITE + "/gl-order-r7m2/mypage/";
const ORIGINS = [SITE, "https://www.asoviva.online"];
// 管理画面から読み書きしてよいキー（すべて非公開）
const ADMIN_KEYS = ["asv_order_", "asv_ofile_", "asv_opay_", "asv_opaid_", "asv_oproof_", "asv_oappr_", "asv_ocust_"];
const DEF = { margin: 800, min: 50, step: 10, shipping: 1200, feeRate: 3.6, leadDays: 30, brand: "GOODS LIST" };
const STAGES = ["注文受付", "入金確認", "デザイン確認中", "製作中", "発送済み"];
const DAY = 86400000;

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

/* ---------- メール ---------- */
async function sendMail(to: string, subject: string, text: string) {
  if (!RESEND) return false;
  const go = (from: string) => fetch((Deno.env.get("RESEND_URL") || "https://api.resend.com") + "/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject, text }) });
  let r = await go(FROM);
  // 独自ドメインの認証が終わる前は、Resend の送信用アドレスで送る（Resend に登録したアドレス宛てだけ届く）
  if (!r.ok) { console.error("mail", r.status, await r.text()); r = await go("GOODS LIST <onboarding@resend.dev>"); }
  if (!r.ok) console.error("mail fallback", r.status, await r.text());
  return r.ok;
}
const FOOT = "\n\n――――――――\nGOODS LIST 小ロットグッズ\nデザイン・製造サポート：ASOVIVA Group.\nこのメールは送信専用です。";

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
  const a = { name: str(x?.name, 100), zip: z, addr: str(x?.addr, 300), tel };
  if (!a.name || !a.addr) fail(400, "お届け先のお名前と住所を入力してください");
  if (z.length !== 7) fail(400, "郵便番号を7桁で入力してください");
  if (tel.length < 10 || tel.length > 11) fail(400, "お届け先の電話番号を正しく入力してください");
  return a;
}
const shipText = (a: any) => `〒${a.zip.slice(0, 3)}-${a.zip.slice(3)} ${a.addr}\n${a.name} 様　TEL ${a.tel}`;
const NOTICE = "※製造は日本の自社工場と中国の提携工場で行っています。中国の工場で製造するアイテムは、税関・輸入の手続きによりお届けが遅れる場合があります。日程には余裕をもってご注文ください。";

/* ---------- 価格（注文ページ・create-checkout と同じ計算） ---------- */
function priceOf(it: any, vi: number, st: any) {
  const base = (+it.cost || 0) + (vi >= 0 ? +it.v[vi][1] || 0 : 0) + (+st.margin || 0);
  const fee = Math.min(20, Math.max(0, +st.feeRate || 0));
  return fee > 0 ? Math.ceil(base / (1 - fee / 100) / 10) * 10 : base;
}
function leadOf(it: any, st: any) {
  const d = +(it.days || st.leadDays || 30);
  return d >= 28 && d <= 31 ? "約1ヶ月" : d % 30 === 0 ? `約${d / 30}ヶ月` : d % 7 === 0 ? `約${d / 7}週間` : `約${d}日`;
}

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
  const [meta, shop, paid, pay, appr] = await Promise.all([kvGet("asv_order_meta"), kvGet("asv_shop"), kvList("asv_opaid_"), kvList("asv_opay_"), kvList("asv_oappr_")]);
  const m = meta || {}, stripe = !!(shop?.settings?.stripe);
  const by = (a: { key: string; value: any }[], n: number) => Object.fromEntries(a.map((x) => [x.key.slice(n), x.value]));
  const PD = by(paid, 10), PY = by(pay, 9), AP = by(appr, 10);
  return rows.filter((r) => r.value && r.value.items).map((r) => {
    const k = r.key, sfx = k.slice(10), v = r.value, status = (m.status || {})[k] || "新規";
    const isPaid = !!(PD[sfx] && PD[sfx].at), py = PY[sfx] || {};
    const proof = (m.proof || {})[k];
    return {
      id: k, no: v.no, at: v.at, brand: v.brand, total: v.total, ship: v.ship || 0, tax: v.tax || 0,
      name: v.customer?.name || "", due: v.customer?.due || "", dest: v.customer?.ship || null,
      items: (v.items || []).map((i: any) => ({ id: i.id, name: i.name, variant: i.variant, qty: i.qty, unit: i.unit, lead: i.lead, note: i.note, nfiles: (i.files || []).length })),
      stage: stageOf(status, isPaid), canceled: status === "キャンセル", done: status === "完了",
      pay: isPaid ? { state: "paid", amount: PD[sfx].amount } : py.waiting ? { state: "waiting" } : py.failed ? { state: "failed" } : { state: stripe ? "due" : "none" },
      track: (m.track || {})[k] || null,
      proof: proof && proof.files && proof.files.length ? { v: proof.v, note: proof.note || "", at: proof.at, files: proof.files.map((f: any) => ({ key: f.key, name: f.name, type: f.type })) } : null,
      approval: AP[sfx] && proof && AP[sfx].v === proof.v ? AP[sfx] : null,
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
  const shop = await kvGet("asv_shop"), st = { ...DEF, ...(shop?.settings || {}) }, all: any[] = shop?.items || [];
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
    const qty = Math.floor(+li.qty);
    if (!(qty >= st.min) || (qty - st.min) % st.step !== 0 || qty > 100000) fail(400, "数量が正しくありません");
    const unit = priceOf(it, vi, st);
    total += unit * qty;
    const files = (Array.isArray(li.files) ? li.files : []).slice(0, 20).map((f: any) => ({ key: `asv_ofile_${sfx}_${++nf}`, name: str(f.name, 120) || "file", type: str(f.type, 100) }));
    if (nf > 40) fail(400, "添付が多すぎます（40点まで）");
    return { id: it.id, name: it.name, variant: vi >= 0 ? it.v[vi][0] : "", lead: leadOf(it, st), qty, unit, note: str(li.note, 2000), files };
  });
  const fee = Math.max(0, Math.floor(+st.shipping || 0)), tax = Math.floor((total + fee) * 0.1);
  const ship = shipOf(b.ship);
  const cust = { name: str(c.name, 200), email, ship, kumi: str(c.kumi, 50), contact: str(c.contact, 300), due: str(c.due, 20), use: str(c.use, 500), memo: str(c.memo, 4000) };
  const lines = items.map((i: any) => `・${i.name}${i.variant ? "（" + i.variant + "）" : ""}　${i.qty}個 × ${yen(i.unit)} = ${yen(i.unit * i.qty)}\n　納期目安：${i.lead}\n　添付：${i.files.length}点${i.note ? "\n　ご要望：" + i.note : ""}`);
  const summary = [`【${st.brand} 小ロットグッズ ご注文】`, "", `受付番号：${no}`, `お名前：${cust.name}`, `組：${cust.kumi || "—"}`, `メール：${email}`, `そのほかのご連絡先：${cust.contact || "—"}`, `お受け取り希望日：${cust.due || "未定"}`, "", "■お届け先", shipText(ship), `用途：${cust.use || "—"}`, "", "■ご注文アイテム", ...lines, "", `小計：${yen(total)}`, ...(fee ? [`送料：${yen(fee)}`] : []), `消費税：${yen(tax)}`, `合計：${yen(total + fee + tax)}（税込）`, "", "■全体のご要望", cust.memo || "—"].join("\n");
  await kvPut(oid, { no, at: new Date().toISOString(), brand: st.brand, customer: cust, items, total, ship: fee, tax, summary, v: 2 });
  // 会員なら発送先を保存（チェックがあるとき）
  if (b.saveShip) { const t = await unsign(b.token); if (t && t.k === "s" && t.e === email) await addAddress(email, ship).catch((e) => console.error(e)); }
  const ticket = await sign({ k: "up", o: oid, exp: Date.now() + 3 * 3600000 });
  // 受付メール（失敗しても注文は受け付け済み）
  try {
    await sendMail(email, `【${st.brand}】ご注文を受け付けました（${no}）`, `${cust.name} 様\n\nご注文ありがとうございます。以下の内容で受け付けました。\n内容を確認のうえ、お見積もりとデザインのご相談をご連絡します。\n\n${summary}\n\n${NOTICE}\n\n■ご注文の状況はマイページで確認できます\n${MYPAGE}\n（このメールアドレスでログインできます）${FOOT}`);
    if (ADMINS[0]) await sendMail(ADMINS[0], `新しい小ロット注文 ${no}（${cust.name}）`, summary + `\n\n管理画面：${SITE}/ledger-q7v2k9/order/`);
  } catch (e) { console.error(e); }
  return { order: oid, no, ticket, files: items.flatMap((i: any) => i.files.map((f: any) => f.key)), total: total + fee + tax };
}
async function upload(b: any) {
  const t = await unsign(b.ticket);
  if (!t || t.k !== "up") fail(403, "添付の受付時間が過ぎました。お手数ですが、ご連絡ください");
  const o = await kvGet(t.o), key = String(b.key || "");
  const f = o && (o.items || []).flatMap((i: any) => i.files || []).find((x: any) => x.key === key);
  if (!f) fail(400, "添付の送り先が見つかりません");
  const data = String(b.data || "");
  if (!/^data:[\w.+\-\/]*;base64,/.test(data) || data.length > 36 * 1024 * 1024) fail(413, "ファイルが大きすぎます（25MBまで）");
  const old = await kvGet(key);
  if (old && old.data) fail(409, "この添付はすでに受け取っています");
  await kvPut(key, { order: t.o, name: f.name, type: f.type || "application/octet-stream", data });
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
  const ok = await sendMail(email, `ログインコード：${code}`, `GOODS LIST マイページのログインコードです。\n\n　${code}\n\n10分以内に、ログイン画面に入力してください。\nお心当たりがない場合は、このメールを破棄してください。${FOOT}`);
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
  const token = await sign({ k: "s", e: email, r: admin ? "admin" : "c", exp: Date.now() + (admin ? 30 : 60) * DAY });
  return { token, email, admin };
}

/* ---------- 会員情報（お名前など。次の注文で自動入力する） ---------- */
const custKey = async (email: string) => "asv_ocust_" + (await sha(email)).slice(0, 40);
async function profileGet(email: string) { const v = await kvGet(await custKey(email)); return v && v.email ? v : null; }
async function profileSave(email: string, b: any) {
  const p = b.profile || {}, old = (await profileGet(email)) || { at: new Date().toISOString() };
  const addresses = Array.isArray(p.addresses) ? p.addresses.slice(0, 5).map(shipOf) : old.addresses || [];
  const v = { ...old, email, name: str(p.name, 200), kumi: str(p.kumi, 50), contact: str(p.contact, 300), addresses, upd: new Date().toISOString() };
  if (!v.name) fail(400, "お名前を入力してください");
  await kvPut(await custKey(email), v);
  return v;
}

async function addAddress(email: string, a: any) {
  const k = await custKey(email), v = (await kvGet(k)) || { email, name: "", at: new Date().toISOString() };
  const same = (x: any) => x.zip === a.zip && x.addr === a.addr && x.name === a.name;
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
  const ok = await sendMail(email, `【${o.brand || "GOODS LIST"}】ご注文の状況のお知らせ（${o.no}）`, body);
  if (!ok) fail(502, "メールを送れませんでした");
  return { ok: true, to: email };
}

/* ---------- 受付 ---------- */
Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return out({ error: "method" }, 405);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  try {
    const b = await req.json().catch(() => ({}));
    const a = String(b.action || "");
    if (a === "ping") return out({ ok: true, mail: !!RESEND });
    if (a === "submit") return out(await submit(b, ip));
    if (a === "file") return out(await upload(b));
    if (a === "otp_send") return out(await otpSend(b, ip));
    if (a === "otp_verify") { const v = await otpVerify(b); return out({ ...v, profile: await profileGet(v.email) }); }
    if (a === "guest") return out(await guest(b, ip));

    const s = await unsign(b.token);
    if (!s || (s.k !== "s" && s.k !== "g")) fail(401, "ログインしてください");
    const email = s.e as string, isGuest = s.k === "g";
    // 注文番号で入った人は、その1件だけ
    const mine = async (order: unknown) => { if (isGuest && order !== s.o) fail(404, "注文が見つかりません"); return ownOrder(email, order); };
    if (a === "profile") return out({ email, guest: isGuest, profile: isGuest ? null : await profileGet(email) });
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
      if (!f || !f.data) fail(404, "ファイルが見つかりません");
      return out({ name: f.name, type: f.type, data: f.data });
    }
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
    if (a === "kv_get") { if (!adminKey(b.key)) fail(400, "key"); return out({ value: await kvGet(b.key) }); }
    if (a === "kv_list") { if (!adminKey(b.prefix)) fail(400, "prefix"); return out({ rows: await kvList(b.prefix) }); }
    if (a === "kv_put") { if (!adminKey(b.key)) fail(400, "key"); await kvPut(b.key, b.value); return out({ ok: true }); }
    if (a === "kv_del") { if (!adminKey(b.key)) fail(400, "key"); await kvDel(b.key); return out({ ok: true }); }
    if (a === "notify") return out(await notify(b));
    return out({ error: "unknown action" }, 400);
  } catch (e) {
    if (e instanceof Fail) return out({ error: e.message }, e.status);
    console.error(e);
    return out({ error: "うまく処理できませんでした。時間をおいてお試しください" }, 500);
  }
});
