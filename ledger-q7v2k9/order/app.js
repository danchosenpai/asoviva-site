/* =========================================================
   ASOVIVA Group. アトリエ（GOODS LIST Atelier・小ロット注文）の管理
   注文：キー asv_order_*（注文ページ https://asoviva.online/gl-order-r7m2/ から送信）
   添付：キー asv_ofile_*　／　対応状況・メモ：キー asv_order_meta
   支払い（Stripe）：請求 asv_opay_*／入金 asv_opaid_*（supabase/functions が書く）
   デザイン案：asv_oproof_*（版は asv_order_meta.proof）／お客様の返事：asv_oappr_*
   ※ 注文まわりのキーはサーバー関数 order-api 経由でしか読み書きできない（core.js が自動で切り替える）
   ※ 添付・デザイン案の中身はファイル置き場（非公開）。納品日（asv_order_meta.shipped）から半年で保管庫へ、1年で削除
   商品・価格・納期・設定：キー asv_shop　／　商品写真：キー asv_shopimg_<商品ID>
   ========================================================= */
(function () {
  "use strict";
  var A = window.ASV, esc = A.esc, yen = A.yen, sum = A.sum, app = document.getElementById("app");
  var SHOP = "asv_shop", META = "asv_order_meta", FORM = location.origin + "/gl-order-r7m2/", STAFF = location.origin + "/atelier-staff-h3m7/";
  var DEF = window.SHOP_DEFAULT;
  var STATUS = ["新規", "見積もり済み", "入金確認", "デザイン中", "製作中", "発送済み", "完了", "キャンセル"];
  var ICONS = [["tapestry", "タペストリー"], ["scarf", "スカーフ"], ["tote", "トート"], ["towel", "タオル"], ["pouch", "ポーチ"], ["kinchaku", "巾着"], ["opera", "ストラップ"], ["ticket", "チケットファイル"], ["acsta", "アクスタ"], ["ackey", "アクキー"], ["mirror", "ミラー"], ["sticker", "ステッカー"], ["pcard", "ポストカード"], ["chat", "相談（吹き出し）"], ["box", "その他"]];
  var S = { tab: "orders", show: "open" }, O = [], M = null, SH = null, IMG = {}, PAY = {}, PAID = {}, APPR = {}, MSG = {}, CP = [], GATE = null;
  var CARRIERS = ["ヤマト運輸", "日本郵便", "佐川急便", "その他"];
  // お客様マイページでの見え方：注文受付 → 入金確認 → デザイン確認中 → 製作中 → 発送済み

  function initM(v) { v = v && typeof v === "object" ? v : {}; v.status = v.status || {}; v.memo = v.memo || {}; v.track = v.track || {}; v.proof = v.proof || {}; v.shipped = v.shipped || {}; v.acct = v.acct || {}; return v; }
  function initShop(v) {
    v = v && typeof v === "object" && v.items ? v : JSON.parse(JSON.stringify(DEF));
    v.settings = Object.assign({}, DEF.settings, v.settings || {});
    return v;
  }
  function sfx(k) { return k.slice(10); }
  function payTag(k) {
    var d = PAID[sfx(k)], p = PAY[sfx(k)];
    if (d && d.at) return "<span class='tag inc'>入金済み " + yen(d.amount) + "</span>";
    if (p && p.waiting) return "<span class='tag'>コンビニ・振込の支払い待ち</span>";
    if (p && p.failed) return "<span class='tag' style='color:#b3261e'>支払い失敗</span>";
    if (p) return "<span class='tag'>未入金</span>";
    return SH.settings.stripe ? "<span class='tag'>未入金</span>" : "";
  }
  function st(k) { return (M && M.status[k]) || "新規"; }
  function isOpen(k) { var s = st(k); return s !== "完了" && s !== "キャンセル"; }
  function dt(s) { var d = new Date(s); return isNaN(d) ? "" : d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate() + " " + A.pad(d.getHours()) + ":" + A.pad(d.getMinutes()); }
  // 価格の計算は pricing.js（GLPricing）だけで行う。ここでは一覧の表示用に呼ぶだけ
  function price(it) { return window.GLPricing.basePrice(it, 0, window.GLPricing.settings(SH.settings)); }
  function vtxt(x) { return x[2] ? "価格+" + x[2] : (x[1] ? (x[1] > 0 ? "+" : "") + x[1] : ""); }
  function leadTxt(it) { return window.GLPricing.leadText(it, window.GLPricing.settings(SH.settings)); }
  // 経理の集計は acct.js（A.atelier）。総合管理ページと同じ計算を使う
  function splitOf(r) { return A.atelier.split(r, M, SH); }
  function save(msg) { return A.mutate(SHOP, initShop, function (v) { v.settings = SH.settings; v.items = SH.items; }).then(function (v) { SH = v; view(); A.toast(msg || "保存しました"); }).catch(function () { A.toast("保存できませんでした"); }); }

  // 入力欄：iPhoneの日付欄は中身の幅で広がって隣の欄にはみ出すので、幅を枠に固定し見た目もそろえる
  var IN = "display:block;width:100%;max-width:100%;min-width:0;box-sizing:border-box;min-height:40px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit;background:#fff";
  function field(lbl, name, val, type, extra) { return "<label style='display:block;margin:0 0 10px'><span class='muted small'>" + lbl + "</span><input name='" + name + "' type='" + (type || "text") + "' value='" + esc(val == null ? "" : val) + "' style='" + IN + "' " + (extra || "") + "></label>"; }

  /* ---------- 画面 ---------- */
  function tabs() {
    var n = O.filter(function (r) { return st(r.key) === "新規"; }).length;
    return "<div class='tabs' style='padding-left:0;margin-bottom:16px'>" + [["orders", "注文" + (n ? "（新規 " + n + "）" : "")], ["items", "商品・価格"], ["acct", "経理"], ["coupons", "クーポン・入場"], ["settings", "設定"]].map(function (t) { return "<a href='#' data-a='tab' data-v='" + t[0] + "'" + (S.tab === t[0] ? " class='on'" : "") + ">" + t[1] + "</a>"; }).join("") + "</div>";
  }
  // 添付・デザイン案の小さい画像を自動で出す（読み込んだものは覚えておき、描き直しても取り直さない）
  var THUMB = {};
  function thumbs() {
    [].forEach.call(app.querySelectorAll("[data-a='file']"), function (t) {
      var k = t.getAttribute("data-f"), n = t.getAttribute("data-n") || "";
      var show = function (src) { if (src) t.innerHTML = "<img src='" + src + "' alt='' style='width:100%;height:100%;object-fit:cover'>"; };
      if (THUMB[k] !== undefined) return show(THUMB[k]);
      THUMB[k] = "";
      A.load(k).then(function (v) {
        if (!v) return;
        var src = v.thumb || (/^image\//.test(v.type || "") ? (v.data || v.url) : "");
        if (src) { THUMB[k] = src; return show(src); }
        if (window.AIView && AIView.isVector(n) && (v.data || v.url)) return AIView.render(v.data || v.url, { max: 300, name: n }).then(function (r) { THUMB[k] = r.canvas.toDataURL("image/png"); show(THUMB[k]); });
      }).catch(function () {});
    });
  }
  function view() {
    var h = A.bar("order", "アトリエ") + (A.status.ok === false ? "<p class='err'>" + esc(A.status.error) + "</p>" : "") + "<section class='wrap'>";
    var y = String(new Date().getFullYear()), live = O.filter(function (r) { return st(r.key) !== "キャンセル"; });
    h += "<div class='kpi'><div class='hl'><p>新規の注文</p><b>" + O.filter(function (r) { return st(r.key) === "新規"; }).length + "件</b></div>" +
      "<div><p>進行中</p><b>" + O.filter(function (r) { return isOpen(r.key) && st(r.key) !== "新規"; }).length + "件</b></div>" +
      "<div><p>入金済み（Stripe）</p><b>" + yen(sum(Object.keys(PAID), function (k) { return +(PAID[k] || {}).amount || 0; })) + "</b></div>" +
      "<div><p>" + y + "年の注文額（税別）</p><b>" + yen(sum(live.filter(function (r) { return String(r.value.at).slice(0, 4) === y; }), function (r) { return (+r.value.total || 0) - (+r.value.discount || 0); })) + "</b></div>" +
      "<div style='grid-column:span 2'><p>注文ページ</p><b style='font-size:13px;font-weight:500;word-break:break-all'><a href='" + FORM + "' target='_blank' rel='noopener'>" + FORM.replace(/^https?:\/\//, "") + "</a> <button type='button' class='ghost' data-a='copy' style='margin-left:6px;padding:2px 10px;font-size:11px'>コピー</button></b></div></div>";
    h += tabs();
    if (S.tab === "orders") h += orders();
    if (S.tab === "items") h += items();
    if (S.tab === "settings") h += settings();
    if (S.tab === "coupons") h += coupons();
    if (S.tab === "acct") h += acctView();
    app.innerHTML = h + "</section>";
    [].forEach.call(app.querySelectorAll("[data-chatbox]"), function (b) { b.scrollTop = b.scrollHeight; });
    thumbs();
  }

  function orders() {
    var rows = S.show === "open" ? O.filter(function (r) { return isOpen(r.key); }) : O;
    var h = "<div class='tabs' style='padding-left:0;margin-bottom:14px;font-size:13px'><a href='#' data-a='show' data-v='open'" + (S.show === "open" ? " class='on'" : "") + ">対応中（" + O.filter(function (r) { return isOpen(r.key); }).length + "）</a><a href='#' data-a='show' data-v='all'" + (S.show === "all" ? " class='on'" : "") + ">すべて（" + O.length + "）</a></div>";
    h += manualForm();
    if (!rows.length) return h + "<p class='muted'>" + (S.show === "open" ? "対応中の注文はありません。" : "まだ注文はありません。") + "</p>";
    return h + rows.map(function (r) {
      var v = r.value, c = v.customer || {}, s = st(r.key), nf = sum(v.items || [], function (i) { return (i.files || []).length; });
      return "<details class='hcard' style='margin-bottom:12px'" + (s === "新規" ? " open" : "") + " data-k='" + r.key + "'><summary style='cursor:pointer;display:flex;gap:12px;align-items:baseline;flex-wrap:wrap'>" +
        "<b style='font-size:16px'>" + esc(c.name || "（名前なし）") + "</b><span class='muted small'>" + esc(v.no || "") + "　" + dt(v.at) + "</span><b>" + yen(v.total - (v.discount || 0)) + "</b>" +
        "<span class='tag" + (s === "新規" ? " inc" : "") + "'>" + esc(s) + "</span>" + payTag(r.key) + consultTag(v) + (MSG[sfx(r.key)] && MSG[sfx(r.key)].length && MSG[sfx(r.key)][MSG[sfx(r.key)].length - 1].f === "c" ? "<span class='tag inc'>お客様からメッセージ</span>" : "") + "</summary>" +
        "<table class='mini' style='margin-top:12px;width:100%'>" +
        [["所属", c.kumi], ["お届け先", c.ship ? "〒" + c.ship.zip + "\n" + c.ship.addr + (c.ship.bldg ? "\n" + c.ship.bldg : "") + "\n" + c.ship.name + " 様　TEL " + c.ship.tel : ""], ["メール", c.email], ["ご連絡先（以前の注文）", c.contact], ["お受け取り希望日", c.due ? c.due.replace(/-/g, "/") : "未定"], ["用途", c.use], ["全体のご要望", c.memo]].filter(function (x) { return x[0].indexOf("以前") < 0 || x[1]; }).map(function (x) { return "<tr><th style='text-align:left;width:30%;white-space:normal'>" + x[0] + "</th><td style='text-align:left;white-space:normal'>" + (x[1] ? esc(x[1]).replace(/\n/g, "<br>") : "<span class='z'>—</span>") + "</td></tr>"; }).join("") + "</table>" +
        "<table class='mini' style='margin-top:12px;width:100%'><tr><th style='text-align:left'>アイテム</th><th>数量</th><th>単価</th><th>小計</th></tr>" +
        (v.items || []).map(function (i) {
          return "<tr><td style='text-align:left;white-space:normal'><b>" + esc(window.GLPricing.lineName(i)) + "</b><br><span class='muted small'>納期目安 " + esc(i.lead || "") + "</span>" + (i.note ? "<br><span class='small'>ご要望：" + esc(i.note).replace(/\n/g, "<br>") + "</span>" : "") +
            ((i.files || []).length ? "<div class='ofiles' style='display:flex;gap:8px;flex-wrap:wrap;margin-top:8px'>" + i.files.map(function (f) { return "<a href='#' data-a='file' data-f='" + esc(f.key) + "' data-n='" + esc(f.name) + "' style='display:grid;place-items:center;width:72px;height:72px;border:1px solid var(--line);border-radius:6px;font-size:10px;overflow:hidden;text-align:center;text-decoration:none' id='f_" + esc(f.key) + "'>" + esc(f.name.slice(-14)) + "</a>"; }).join("") + "</div>" : "") +
            "</td><td>" + i.qty + "</td><td>" + (i.consult && !i.quoted ? "相談中" : yen(i.unit)) + "</td><td>" + (i.consult && !i.quoted ? "—" : yen(i.unit * i.qty)) + "</td></tr>";
        }).join("") + (v.discount ? "<tr><td>" + esc(v.coupon ? v.coupon.label : "値引き") + (v.referral ? "<br><span class='muted small'>紹介者：" + esc(v.referral.by) + "　" + (v.referral.rewarded ? "お礼クーポン " + esc(v.referral.rewarded) + " 発行済み" : "入金確認でお礼クーポンを自動発行") + "</span>" : "") + "</td><td></td><td></td><td>−" + yen(v.discount) + "</td></tr>" : "") +
          "<tr><th style='text-align:left'>合計（税別）</th><td></td><td></td><td><b>" + yen(v.total - (v.discount || 0)) + "</b></td></tr></table>" +
        (nf ? "<p class='muted small' style='margin-top:6px'>添付 " + nf + "点。画像を押すと大きく表示され、保存できます。</p>" : "") +
        extra(r) +
        "<p style='margin-top:12px'><textarea data-a='memo' data-k='" + r.key + "' placeholder='社内メモ（お客さんには見えません）' style='width:100%;min-height:60px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit'>" + esc((M.memo || {})[r.key] || "") + "</textarea></p>" +
        "<p style='margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center'><select data-a='status' data-k='" + r.key + "' style='padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit'>" + STATUS.map(function (x) { return "<option" + (x === s ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select>" +
        "<button type='button' class='ghost' data-a='sum' data-k='" + r.key + "'>注文内容をコピー</button></p></details>";
    }).join("");
  }

  function consultTag(v) {
    if (!v.consult) return "";
    var t = { asking: "オーダー相談：見積もり前", quoted: "見積もり送付済み（お客様の確定待ち）", accepted: "見積もり確定（注文）", declined: "お断り済み" }[v.consult.state] || "オーダー相談";
    return "<span class='tag" + (v.consult.state === "asking" ? " inc" : "") + "'>" + t + "</span>";
  }
  // オーダー相談：金額を決めてお見積もりを送る／お断りする
  function quoteBox(r) {
    var v = r.value, k = r.key, B = "padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit";
    if (!v.consult || v.consult.state === "accepted" || v.consult.state === "declined") return "";
    return "<div style='margin-top:14px;padding:12px;border:1.5px solid #111;border-radius:8px'><p class='small' style='margin:0 0 8px'><b>オーダー相談のお見積もり</b>" + (v.consult.state === "quoted" ? "（送付済み。送り直すこともできます）" : "　メッセージで内容を確認してから、金額を決めてください") + "</p>" +
      (v.items || []).map(function (i, n) { return i.consult ? "<p style='display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 8px'><span style='min-width:160px'>" + esc(i.name) + "</span><label class='small'>単価（税別）<input data-q='unit' data-n='" + n + "' type='number' min='1' value='" + (i.quoted ? i.unit : "") + "' style='" + B + ";width:110px'></label><label class='small'>数量<input data-q='qty' data-n='" + n + "' type='number' min='1' value='" + i.qty + "' style='" + B + ";width:90px'></label><label class='small'>納期<input data-q='lead' data-n='" + n + "' value='" + esc(i.quoted ? i.lead : "") + "' placeholder='約2ヶ月' style='" + B + ";width:110px'></label></p>" : ""; }).join("") +
      "<textarea data-qmsg='" + k + "' placeholder='お見積もりに添えるメッセージ（任意）' style='" + B + ";width:100%;min-height:50px'></textarea>" +
      "<p style='margin:8px 0 0;display:flex;gap:8px;flex-wrap:wrap'><button type='button' class='btn' data-a='quote' data-k='" + k + "'>この金額でお見積もりを送る</button><button type='button' class='ghost' data-a='decline' data-k='" + k + "'>製作できないのでお断りする</button></p></div>";
  }
  // メッセージ（お客様とのやりとり）
  function chatBox(r) {
    var k = r.key, m = MSG[sfx(k)] || [];
    return "<div style='margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:8px'><p class='small' style='margin:0 0 8px'><b>メッセージ</b>（お客様のマイページに表示され、メールでもお知らせします）</p>" +
      "<div data-chatbox style='max-height:320px;overflow:auto;display:flex;flex-direction:column;gap:6px;margin-bottom:8px'>" + (m.length ? m.map(function (x) { return "<div style='align-self:" + (x.f === "a" ? "flex-end" : "flex-start") + ";max-width:80%;padding:8px 10px;border-radius:8px;background:" + (x.f === "a" ? "#111;color:#fff" : "#f1f1ef") + ";white-space:pre-wrap;font-size:13px'>" + esc(x.t) + "<div style='font-size:10px;opacity:.6;margin-top:2px'>" + (x.f === "a" ? "こちら" : "お客様") + "　" + dt(x.at) + "</div></div>"; }).join("") : "<p class='muted small' style='margin:0'>まだメッセージはありません</p>") + "</div>" +
      "<p style='display:flex;gap:8px;margin:0'><textarea data-msg='" + k + "' placeholder='お客様へのメッセージ' style='flex:1;min-height:44px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit'></textarea><button type='button' class='btn' data-a='msg' data-k='" + k + "'>送る</button></p></div>";
  }

  /* お客様とのやり取り（メール・デザイン案・配送） */
  function extra(r) {
    var k = r.key, v = r.value, c = v.customer || {}, tr = M.track[k] || {}, pr = M.proof[k], ap = APPR[sfx(k)], B = "padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit";
    if (ap && pr && ap.v !== pr.v) ap = null;
    var h = quoteBox(r) + chatBox(r) + acctBox(r) + "<div style='margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:8px'>" +
      "<p class='small' style='margin:0 0 8px'><b>お客様のメール</b>（マイページのログインに使います）<br><input data-a='email' data-k='" + k + "' type='email' value='" + esc(c.email || "") + "' placeholder='未登録' style='" + B + ";width:100%;max-width:360px;margin-top:4px'></p>" +
      "<p class='small' style='margin:12px 0 6px'><b>デザイン案</b>" + (pr ? "　第" + pr.v + "版（" + dt(pr.at) + "）" : "　まだ送っていません") + "</p>";
    if (pr) {
      h += "<div style='display:flex;gap:8px;flex-wrap:wrap'>" + pr.files.map(function (f) { return "<a href='#' data-a='file' data-f='" + esc(f.key) + "' data-n='" + esc(f.name) + "' style='display:grid;place-items:center;width:72px;height:72px;border:1px solid var(--line);border-radius:6px;font-size:10px;overflow:hidden;text-align:center;text-decoration:none'>" + esc(f.name.slice(-14)) + "</a>"; }).join("") + "</div>";
      h += ap ? "<p class='small' style='margin:8px 0 0'>" + (ap.ok ? "<span class='tag inc'>お客様OK</span>" : "<span class='tag' style='color:#b3261e'>修正のお願い</span>") + "　" + dt(ap.at) + (ap.comment ? "<br>" + esc(ap.comment).replace(/\n/g, "<br>") : "") + "</p>" : "<p class='muted small' style='margin:8px 0 0'>お客様の返事待ち</p>";
    }
    if (pr && pr.note) h += "<p class='small' style='margin:8px 0 0;white-space:pre-wrap'>添えたメッセージ：" + esc(pr.note) + "</p>";
    h += "<div style='margin:10px 0 0;padding:10px;background:#f7f7f5;border-radius:6px'><p class='small' style='margin:0 0 6px'><b>" + (pr ? "新しい版を送る" : "デザイン案を送る") + "</b>（画像とメッセージがお客様のマイページに届き、メールでもお知らせします）</p>" +
      "<textarea data-pnote='" + k + "' placeholder='デザインについてのメッセージ（例：文字を金色にしました。背景は2案あります）' style='" + B + ";width:100%;min-height:60px'></textarea>" +
      "<p style='margin:6px 0 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center'><input type='file' accept='" + window.ImgConv.accept + "' multiple data-pfiles='" + k + "' style='width:auto;border:0;padding:0'><button type='button' class='btn' data-a='proof' data-k='" + k + "'>デザイン案を送る</button></p></div>";
    h += "<p class='small' style='margin:14px 0 6px'><b>配送</b>（「発送済み」にするときに入れてください）</p><p style='display:flex;gap:8px;flex-wrap:wrap;margin:0'><select data-a='carrier' data-k='" + k + "' style='" + B + ";width:auto'>" + CARRIERS.map(function (x) { return "<option" + (x === (tr.carrier || "ヤマト運輸") ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select>" +
      "<input data-a='trackno' data-k='" + k + "' value='" + esc(tr.no || "") + "' placeholder='お問い合わせ番号' inputmode='numeric' style='" + B + ";width:200px'></p>";
    h += "<p style='margin:14px 0 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap'><button type='button' class='btn' data-a='notify' data-k='" + k + "'" + (c.email ? "" : " disabled title='メールが未登録です'") + ">お客様に状況をメールで知らせる</button><span class='muted small'>今の状況・デザイン案・配送番号をまとめて送ります</span></p></div>";
    return h;
  }
  function track(k, f) { return A.mutate(META, initM, function (m) { m.track[k] = Object.assign({}, m.track[k] || {}, f); }).then(function (m) { M = m; A.toast("配送を保存しました"); }).catch(function () { A.toast("保存できませんでした"); }); }

  function items() {
    var s = SH.settings;
    return "<p class='muted small' style='margin:0 0 10px'>卸値＝（原価＋" + yen(s.margin) + "）に決済手数料" + (+s.feeRate || 0) + "%を含めた金額（10円単位で切り上げ。設定で変更）。ここで保存すると、注文ページにすぐ反映されます。</p>" +
      "<div style='overflow-x:auto'><table class='tbl' style='width:100%'><thead><tr><th style='text-align:left'>商品</th><th>カテゴリ</th><th>原価</th><th>卸値</th><th>納期</th><th>表示</th><th></th></tr></thead><tbody>" +
      SH.items.map(function (it, i) {
        return "<tr" + (it.hidden ? " style='opacity:.45'" : "") + "><td style='text-align:left'>" + (IMG[it.id] ? "<img src='" + IMG[it.id] + "' alt='' style='width:36px;height:36px;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:8px'>" : "") + "<b>" + esc(it.name) + "</b>" + (it.badge ? " <span class='tag inc'>" + esc(it.badge) + "</span>" : "") + (it.consult ? " <span class='tag'>オーダー相談</span>" : "") + (it.v && it.v.length ? "<br><span class='muted small'>" + it.v.map(function (x) { return esc(x[0]) + (vtxt(x) ? "（" + vtxt(x) + "）" : ""); }).join("／") + "</span>" : "") + "</td>" +
          "<td>" + esc(it.cat) + "</td><td>" + (it.consult ? "—" : yen(it.cost)) + "</td><td><b>" + (it.consult ? "お見積もり" : yen(price(it))) + "</b></td><td>" + (it.consult ? "ご相談" : leadTxt(it)) + "</td><td>" + (it.hidden ? "非表示" : "表示中") + "</td>" +
          "<td style='white-space:nowrap'><button type='button' class='ghost' data-a='up' data-i='" + i + "' aria-label='上へ'>↑</button> <button type='button' class='ghost' data-a='down' data-i='" + i + "' aria-label='下へ'>↓</button> <button type='button' class='btn' data-a='edit' data-i='" + i + "'>編集</button></td></tr>";
      }).join("") + "</tbody></table></div>" +
      "<p style='margin-top:14px'><button type='button' class='btn' data-a='new'>＋ 商品を追加</button></p>";
  }

  function settings() {
    var s = SH.settings;
    return "<form data-f='settings' class='hcard' style='max-width:560px'>" +
      field("ブランド名（注文内容に入る名前）", "brand", s.brand) + field("連絡先メール（送信できなかったときの案内）", "mail", s.mail, "email") +
      field("原価に乗せる金額（1個あたり・円）", "margin", s.margin, "number") + field("最小ロット（個）", "min", s.min, "number") + field("追加の単位（個）", "step", s.step, "number") +
      field("製作の納期（日）※商品ごとに指定がないとき", "leadDays", s.leadDays, "number") + field("デザイン確定までの目安（日）", "designDays", s.designDays, "number") +
      field("送料（100サイズ1箱あたり・税別・円）0なら送料なし", "shipping", s.shipping || 0, "number") +
      field("1箱に入る数（商品ごとの指定がないとき・個）", "boxPer", s.boxPer == null ? 300 : s.boxPer, "number") +
      field("まとめ割：何個ごとに安くするか（個）", "volStep", s.volStep == null ? 50 : s.volStep, "number") + field("まとめ割：1回ごとに1個あたり何円引くか（0ならなし）", "volDisc", s.volDisc == null ? 10 : s.volDisc, "number") +
      field("この個数以上はオーダー相談にする（個）0なら上限なし", "consultFrom", s.consultFrom == null ? 300 : s.consultFrom, "number") +
      field("クーポン・紹介の値引きの上限（1注文あたり・円）", "couponCap", s.couponCap == null ? 5000 : s.couponCap, "number") +
      field("紹介の割引（%）紹介された人の初回・紹介した人へのお礼の両方", "refPct", s.refPct == null ? 5 : s.refPct, "number") +
      field("紹介のお礼クーポンの有効期限（日）", "refDays", s.refDays == null ? 180 : s.refDays, "number") +
      field("1人がご紹介できる組数", "refMax", s.refMax == null ? 5 : s.refMax, "number") +
      "<h3 style='margin:18px 0 8px'>経理</h3>" +
      field("デザイン費（1個あたり・円）", "designFee", s.designFee == null ? 800 : s.designFee, "number") +
      "<div style='display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px'>" + field("会社プール（%）", "sharePool", s.sharePool == null ? window.GLPricing.DEF.sharePool : s.sharePool, "number") + field("優希（%）", "shareYuki", s.shareYuki == null ? window.GLPricing.DEF.shareYuki : s.shareYuki, "number") + field("三井（%）", "shareMitsui", s.shareMitsui == null ? window.GLPricing.DEF.shareMitsui : s.shareMitsui, "number") + "</div>" +
      field("原価が未入力のときの見込み（サイトの原価の何%か）", "costRatio", s.costRatio == null ? 50 : s.costRatio, "number") +
      "<label style='display:block;margin:0 0 10px'><span class='muted small'>価格に含める決済手数料（%）Stripeは3.6%。0なら含めない</span><input name='feeRate' type='number' step='0.1' min='0' max='20' value='" + esc(s.feeRate == null ? 3.6 : s.feeRate) + "' style='" + IN + "'></label>" +
      "<label class='chk' style='display:flex;gap:8px;align-items:center;margin:4px 0 16px'><input type='checkbox' name='stripe'" + (s.stripe ? " checked" : "") + "> 注文時にStripeで支払ってもらう（Stripeの設定が終わってからオンにする）</label>" +
      "<button type='submit' class='btn'>保存する</button></form>" +
      "<p class='note'>お届け目安の日付は「デザイン確定までの日数＋製作の納期」で注文ページに表示されます。</p>";
  }

  /* ---------- 手で追加する注文（Discordなど、サイトの外で受けた注文） ----------
     金額はサイトと同じ計算（pricing.js）。単価だけは取り決めた金額に変えられる */
  function manualForm() {
    var its = SH.items.filter(function (i) { return !i.consult; }), s2 = window.GLPricing.settings(SH.settings);
    return "<details class='hcard' style='margin-bottom:14px'><summary style='cursor:pointer;font-weight:700'>＋ 注文を手で追加（Discordなどで受けた注文）</summary>" +
      "<form data-f='manual' style='margin-top:12px'><div style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:end'>" +
      field("お客様のお名前", "name", "", "text", "required") + field("メールアドレス（なければ空）", "email", "", "email") +
      field("所属（組など・なければ空）", "kumi", "") + "<label style='display:block;margin:0 0 10px'><span class='muted small'>アイテム</span><select name='item' style='" + IN + "'>" + its.map(function (i) { return "<option value='" + esc(i.id) + "'>" + esc(i.name) + "</option>"; }).join("") + "</select></label>" +
      "<label style='display:block;margin:0 0 10px'><span class='muted small'>仕様</span><select name='vi' style='" + IN + "'></select></label>" + field("カラー（なければ空）", "color", "") +
      field("個数", "qty", s2.min, "number", "min='1' required") + field("単価（税別・空ならサイトの価格）", "unit", "", "number") +
      field("値引き（税別・円）", "discount", 0, "number") + "<label style='display:block;margin:0 0 10px'><span class='muted small'>お支払い</span><select name='pay' style='" + IN + "'><option value='bank'>銀行振込・請求書（決済手数料なし）</option><option value='stripe'>Stripe</option></select></label>" +
      field("お受け取り希望日（なければ空）", "due", "", "date") + field("メモ（デザインの希望など）", "note", "") +
      "</div><p class='muted small' id='mPrev' style='margin:4px 0 12px'></p><button type='submit' class='btn'>この内容で追加</button></form></details>";
  }
  function manualCalc(f) {
    var G = window.GLPricing, s2 = G.settings(SH.settings), it = SH.items.filter(function (i) { return i.id === f.item.value; })[0]; if (!it) return null;
    var vi = it.v ? +f.vi.value || 0 : -1, q = Math.max(1, A.toInt(f.qty.value)), u = A.toInt(f.unit.value) || G.unitPrice(it, Math.max(0, vi), q, s2);
    var sub = u * q, d = Math.min(sub, Math.max(0, A.toInt(f.discount.value))), T = G.totals(sub, d, s2, G.shipFee([{ qty: q, box: it.box }], s2));
    return { it: it, vi: vi, q: q, u: u, T: T, s2: s2 };
  }
  function manualPrev(f) {
    var it = SH.items.filter(function (i) { return i.id === f.item.value; })[0];
    if (it && f.vi.getAttribute("data-for") !== it.id) { f.vi.innerHTML = (it.v || [["—"]]).map(function (v, i) { return "<option value='" + i + "'>" + esc(v[0]) + "</option>"; }).join(""); f.vi.setAttribute("data-for", it.id); }
    var c = manualCalc(f); if (!c) return;
    var site = window.GLPricing.unitPrice(c.it, Math.max(0, c.vi), c.q, c.s2);
    f.querySelector("#mPrev").textContent = "サイトの価格 " + yen(site) + " / 個　→　小計 " + yen(c.T.subtotal) + (c.T.discount ? "　値引き −" + yen(c.T.discount) : "") + "　送料 " + yen(c.T.ship) + "　消費税 " + yen(c.T.tax) + "　合計 " + yen(c.T.total) + "（税込）";
  }
  function manualSave(f) {
    var c = manualCalc(f), G = window.GLPricing; if (!c) return;
    var now = new Date(Date.now() + 9 * 3600000), p2 = function (n) { return String(n).padStart(2, "0"); }, al = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", rnd = "";
    for (var j = 0; j < 4; j++) rnd += al[Math.floor(Math.random() * 32)];
    var stamp = String(now.getUTCFullYear()).slice(2) + p2(now.getUTCMonth() + 1) + p2(now.getUTCDate()), key = "asv_order_" + stamp + p2(now.getUTCHours()) + p2(now.getUTCMinutes()) + p2(now.getUTCSeconds()) + "_" + rnd;
    var item = { id: c.it.id, name: c.it.name, variant: c.vi >= 0 ? c.it.v[c.vi][0] : "", qty: c.q, unit: c.u, listCost: G.listCost(c.it, c.vi), lead: G.leadText(c.it, c.s2), files: [], note: f.note.value.trim() };
    if (f.color.value.trim()) item.color = f.color.value.trim();
    var o = { no: "GL-" + stamp + "-" + rnd, at: new Date().toISOString(), brand: c.s2.brand, v: 2, manual: true,
      customer: { name: f.name.value.trim(), email: f.email.value.trim().toLowerCase(), kumi: f.kumi.value.trim(), due: f.due.value || "" },
      items: [item], total: c.T.subtotal, discount: c.T.discount, ship: c.T.ship, tax: c.T.tax,
      summary: ["【手で追加した注文】", "・" + G.lineName(item) + "　" + c.q + "個 × " + yen(c.u), "小計：" + yen(c.T.subtotal)].concat(c.T.discount ? ["値引き：−" + yen(c.T.discount)] : []).concat(["送料：" + yen(c.T.ship), "消費税：" + yen(c.T.tax), "合計：" + yen(c.T.total) + "（税込）"]).join("\n") };
    A.save(key, o).then(function () {
      return A.mutate(META, initM, function (mm) { mm.status[key] = "新規"; if (f.pay.value === "bank") mm.acct[key] = { noFee: true }; });
    }).then(function (mm) { M = mm; O.unshift({ key: key, value: o }); view(); A.toast(o.no + " を追加しました"); }).catch(function (x) { A.toast(x.message || "追加できませんでした"); });
  }

  /* ---------- 経理 ---------- */
  function acctBox(r) {
    var k = r.key, a = M.acct[k] || {}, x = splitOf(r), s2 = window.GLPricing.settings(SH.settings), I2 = "width:90px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;font:inherit;text-align:right";
    return "<form data-f='acct' data-k='" + esc(k) + "' style='margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:8px'><p class='small' style='margin:0 0 8px'><b>経理</b>　実際の原価（1個あたり・送料込み）を入れると確定します。空のときはサイトの原価の" + s2.costRatio + "%で見込み計算。予備を多めに作ったときは「作った数」も入れてください</p>" +
      (r.value.items || []).map(function (i, n) { return "<label class='small' style='display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 0 6px'><span>" + esc(window.GLPricing.lineName(i)) + "　" + i.qty + "個</span><span style='display:flex;gap:6px;align-items:center'><input name='m" + n + "' type='number' min='0' value='" + esc(a.made && a.made[n] ? a.made[n] : "") + "' placeholder='作った数' style='" + I2 + "'><input name='c" + n + "' type='number' min='0' value='" + esc(a.cost && a.cost[n] != null ? a.cost[n] : "") + "' placeholder='原価' style='" + I2 + "'></span></label>"; }).join("") +
      "<label class='small' style='display:flex;gap:6px;align-items:center;margin:8px 0'><input type='checkbox' name='noFee' style='width:auto;flex:none;margin:0'" + (a.noFee ? " checked" : "") + "> Stripe以外（銀行振込など）で支払われた（決済手数料を引かない）</label>" +
      "<div class='small' style='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0'>外部デザイナー<input name='designer' value='" + esc(a.designer || "") + "' placeholder='名前（いなければ空）' style='" + I2 + ";width:170px;text-align:left'>1個あたり<input name='rate' type='number' min='0' value='" + esc(a.rate || "") + "' placeholder='300' style='" + I2 + "'>円</div>" +
      "<table class='small' style='width:100%;margin:6px 0 10px'>" + [["売上（税別・値引き後）", x.sales], [x.feeReal ? "決済手数料（Stripe 実額）" : "決済手数料（Stripe " + s2.feeRate + "%・見込み）", -x.fee], ["原価" + (x.estimated ? "（見込み）" : ""), -x.cost], ["デザイン費（" + s2.designFee + "円×" + x.qty + "個）", -x.design], ["分配額", x.base, 1], ["会社プール " + s2.sharePool + "%", x.pool], ["優希 " + s2.shareYuki + "%", x.yuki], ["三井 " + s2.shareMitsui + "%", x.mitsui], ["デザイン費" + (x.outsource ? "（外注を引いた分）" : ""), x.designNet, 1], ["原価の立て替え（三井へ返す）" + (x.estimated ? "・見込み" : ""), x.cost, 1]].concat(x.outsource ? [["外部デザイナー（" + a.designer + "）", x.outsource, 1]] : []).map(function (t) {
        return "<tr" + (t[2] ? " style='font-weight:700'" : "") + "><td style='text-align:left;white-space:normal;padding-left:0'>" + esc(t[0]) + "</td><td style='padding-right:0;text-align:right" + (t[1] < 0 && t[2] ? ";color:var(--red)" : "") + "'>" + (t[1] < 0 ? "−" + yen(-t[1]) : yen(t[1])) + "</td></tr>"; }).join("") + "</table>" +
      "<button type='submit' class='ghost'>経理を保存</button></form>";
  }
  function acctView() {
    var y = S.ay || String(new Date().getFullYear()), m = S.am || "";
    var years = O.map(function (r) { return String(r.value.at).slice(0, 4); }).concat([y]).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort().reverse();
    var RP = A.atelier.report(O, M, SH, y, m), T = RP.total, est = RP.estimated, rows = RP.rows.map(function (z) { return z.r; });
    var body = RP.rows.map(function (z) {
      var r = z.r, x = z.x;
      return "<tr><td style='text-align:left'>" + esc(r.value.no || "") + "<br><span class='muted small'>" + dt(r.value.at) + "　" + esc((r.value.customer || {}).name || "") + "</span></td><td>" + yen(x.sales) + "</td><td>" + yen(x.fee) + "</td><td>" + yen(x.cost) + (x.estimated ? "<br><span class='muted small'>見込み</span>" : "") + "</td><td>" + yen(x.design) + "</td><td><b>" + yen(x.base) + "</b></td><td>" + yen(x.pool) + "</td><td>" + yen(x.yuki) + "</td><td>" + yen(x.mitsui) + "</td><td><b>" + yen(x.designNet) + "</b>" + (x.outsource ? "<br><span class='muted small'>外注 " + yen(x.outsource) + "</span>" : "") + "</td></tr>";
    }).join("");
    var s2 = window.GLPricing.settings(SH.settings);
    return "<div style='display:flex;gap:8px;align-items:center;margin:0 0 12px'><select data-a='ay' style='padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit'>" + years.map(function (v) { return "<option" + (v === y ? " selected" : "") + ">" + v + "</option>"; }).join("") + "</select>" +
      "<select data-a='am' style='padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit'><option value=''>1年分</option>" + ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map(function (v) { return "<option value='" + v + "'" + (v === m ? " selected" : "") + ">" + (+v) + "月</option>"; }).join("") + "</select></div>" +
      "<div class='kpi' style='margin-bottom:12px'><div class='hl'><p>分配額</p><b>" + yen(T.base) + "</b></div><div><p>会社プール " + s2.sharePool + "%</p><b>" + yen(T.pool) + "</b></div><div><p>優希 " + s2.shareYuki + "%</p><b>" + yen(T.yuki) + "</b></div><div><p>三井 " + s2.shareMitsui + "%</p><b>" + yen(T.mitsui) + "</b></div><div><p>デザイン費</p><b>" + yen(T.designNet) + "</b></div><div><p>原価の立て替え（三井へ）</p><b>" + yen(T.cost) + "</b></div></div>" +
      "<p class='muted small' style='margin:0 0 10px'>入金確認以降の注文だけを数えています（キャンセルは除く）。分配額＝売上（税別・値引き後）−決済手数料（経費）−原価−デザイン費（1個" + s2.designFee + "円）。原価は三井が立て替えて払っているので、分配とは別に三井へ返します。送料・消費税は売上に含めません。" + (est ? "<br><b style='color:var(--red)'>原価が未入力の注文が" + est + "件あり、見込み（サイトの原価の" + s2.costRatio + "%）で計算しています。注文の「経理」欄で実際の原価を入れると確定します。</b>" : "") + "</p>" +
      (rows.length ? "<div style='overflow-x:auto'><table class='tbl' style='width:100%'><tr><th style='text-align:left'>注文</th><th>売上（税別）</th><th>決済手数料</th><th>原価</th><th>デザイン費</th><th>分配額</th><th>会社プール</th><th>優希</th><th>三井</th><th>デザイン費（社内分）</th></tr>" + body +
        "<tr style='font-weight:700'><td style='text-align:left'>合計（" + rows.length + "件）</td><td>" + yen(T.sales) + "</td><td>" + yen(T.fee) + "</td><td>" + yen(T.cost) + "</td><td>" + yen(T.design) + "</td><td>" + yen(T.base) + "</td><td>" + yen(T.pool) + "</td><td>" + yen(T.yuki) + "</td><td>" + yen(T.mitsui) + "</td><td>" + yen(T.designNet) + (T.outsource ? "<br><span class='muted small'>外注 " + yen(T.outsource) + "</span>" : "") + "</td></tr></table></div>" : "<p class='muted small'>この期間に入金確認以降の注文はありません。</p>");
  }

  /* ---------- クーポン・入場パスワード ---------- */
  function coupons() {
    var cap = SH.settings.couponCap == null ? 5000 : SH.settings.couponCap, now = new Date().toISOString();
    var kind = { coupon: "配布", reward: "紹介のお礼" };
    return "<div class='hcard' style='max-width:560px;margin-bottom:16px'><h3 style='margin:0 0 6px'>入場パスワード</h3>" +
      "<p class='muted small' style='margin:0 0 10px'>注文ページとマイページに入るためのパスワードです。お客様にはDMなどで直接お伝えください。変えると、前のパスワードで入っていた人ももう一度入れ直しになります。" +
      (GATE ? (GATE.set ? "<br>設定済み（" + dt(GATE.at) + "）" : "<br><b style='color:var(--red)'>まだ設定されていません。設定するまで、注文ページは「準備中」と表示されます。</b>") : "<br>サーバーの準備ができると設定できます。") + "</p>" +
      "<form data-f='gate' style='display:flex;gap:8px'><input name='pw' type='text' autocomplete='off' minlength='6' placeholder='新しいパスワード（6文字以上）' style='" + IN + "' required><button type='submit' class='btn' style='white-space:nowrap'>設定する</button></form></div>" +
      "<div class='hcard' style='max-width:560px;margin-bottom:16px'><h3 style='margin:0 0 6px'>スタッフ用パスワード</h3>" +
      "<p class='muted small' style='margin:0 0 10px'>スタッフ用ページ（<a href='" + STAFF + "' target='_blank' rel='noopener'>" + esc(STAFF.replace(/^https?:\/\//, "")) + "</a>）に入るためのパスワードです。スタッフ用ページでは、注文内容・添付・デザイン案・メッセージを扱え、売上と分配（会社プール・優希・三井）も見られます。単価・原価・お客様のメールや住所は表示しません。変えると、前のパスワードで入っていた人はもう一度入れ直しになります（入力ミスでロックされたときも、変えると解除されます）。" +
      (GATE && GATE.staff ? (GATE.staff.set ? "<br>設定済み（" + dt(GATE.staff.at) + "）" : "<br><b style='color:var(--red)'>まだ設定されていません。</b>") : "") + "</p>" +
      "<form data-f='staffpw' style='display:flex;gap:8px'><input name='pw' type='text' autocomplete='off' minlength='4' placeholder='新しいパスワード（4文字以上）' style='" + IN + "' required><button type='submit' class='btn' style='white-space:nowrap'>設定する</button></form></div>" +
      "<div class='hcard' style='max-width:560px;margin-bottom:16px'><h3 style='margin:0 0 6px'>クーポンを作る</h3>" +
      "<p class='muted small' style='margin:0 0 10px'>クーポンはすべて1回限りで、使ったコードは二度と使えません。1回の注文で使えるのは1つまで。値引きは最大" + yen(cap) + "（設定で変更）。紹介コードは会員ごとに自動で作られます。</p>" +
      "<form data-f='coupon'><div style='display:grid;grid-template-columns:1fr 1fr;gap:10px'>" + field("コード（英数字・空なら自動）", "code", "") + field("割引（%）", "pct", 5, "number", "min='1' max='50' required") +
      field("有効期限（空なら無期限）", "expires", "", "date") + "</div>" +
      field("使える人のメール（空なら誰でも）", "owner", "", "email") + field("メモ（マイページにも表示）", "note", "") +
      "<button type='submit' class='btn'>作る</button></form></div>" +
      "<div class='hcard'><h3 style='margin:0 0 10px'>クーポン一覧</h3>" + (CP.length ? "<table class='tbl' style='width:100%'><tr><th style='text-align:left'>コード</th><th>割引</th><th>状態</th><th>期限</th><th style='text-align:left'>対象・メモ</th><th></th></tr>" + CP.map(function (c) {
        var dead = c.off || c.used || (c.expires && c.expires < now);
        return "<tr style='" + (dead ? "opacity:.45" : "") + "'><td><b>" + esc(c.code) + "</b><br><span class='muted small'>" + esc(kind[c.kind] || "配布") + "</span></td><td>" + c.pct + "%</td><td>" + (c.used ? "使用済み<br><span class='muted small'>" + esc(c.usedBy || "") + "</span>" : "未使用") + "</td><td>" + (c.expires ? esc(c.expires.slice(0, 10)) : "なし") + "</td><td class='small'>" + esc(c.owner || "誰でも") + (c.note ? "<br>" + esc(c.note) : "") + "</td><td>" +
          (c.used ? "" : "<button type='button' class='ghost' data-a='cpoff' data-c='" + esc(c.code) + "'>" + (c.off ? "使えるようにする" : "止める") + "</button>") + "</td></tr>";
      }).join("") + "</table>" : "<p class='muted small'>まだクーポンはありません。</p>") + "</div>";
  }

  /* ---------- 商品の編集 ---------- */
  function editItem(i) {
    var it = i < 0 ? { id: "", ic: "box", name: "", cat: "", cost: 0, desc: "", spec: [], v: [] } : SH.items[i];
    var cats = SH.items.map(function (x) { return x.cat; }).filter(function (c, j, a) { return c && a.indexOf(c) === j; });
    A.openModal("<div class='mh'><h2>" + (i < 0 ? "商品を追加" : "商品を編集") + "</h2></div><form data-f='item' data-i='" + i + "'>" +
      field("商品名", "name", it.name, "text", "required") +
      "<div class='g2' style='display:grid;grid-template-columns:1fr 1fr;gap:10px'>" + field("カテゴリ", "cat", it.cat, "text", "list='catlist' required") + field("マーク（例：人気。空でなし）", "badge", it.badge || "") +
      field("原価（50個時・1個あたり）", "cost", it.cost, "number", "required") + field("1箱（100サイズ）に入る数　空なら基本の" + (SH.settings.boxPer || 300) + "個", "box", it.box || "", "number") + field("納期（日）空なら基本の" + SH.settings.leadDays + "日", "days", it.days || "", "number") + "</div>" +
      "<datalist id='catlist'>" + cats.map(function (c) { return "<option value='" + esc(c) + "'>"; }).join("") + "</datalist>" +
      "<label style='display:block;margin:0 0 10px'><span class='muted small'>説明文</span><textarea name='desc' style='" + IN + ";min-height:80px'>" + esc(it.desc || "") + "</textarea></label>" +
      "<label style='display:block;margin:0 0 10px'><span class='muted small'>仕様の表（1行に「項目：内容」）</span><textarea name='spec' style='" + IN + ";min-height:80px' placeholder='サイズ：約25cm角'>" + esc((it.spec || []).map(function (r) { return r[0] + "：" + r[1]; }).join("\n")) + "</textarea></label>" +
      "<label style='display:block;margin:0 0 10px'><span class='muted small'>選べる仕様（1行に「名前：原価の増減」。卸値にそのまま足すときは「名前：価格+50」）。なければ空</span><textarea name='v' style='" + IN + ";min-height:70px' placeholder='片面印刷：0&#10;両面印刷：価格+50'>" + esc((it.v || []).map(function (r) { return r[0] + "：" + (r[2] ? "価格+" + r[2] : r[1]); }).join("\n")) + "</textarea></label>" +
      "<label style='display:block;margin:0 0 10px'><span class='muted small'>カラー（1行に1つ。お客様が選べます。価格は変わりません）。なければ空</span><textarea name='colors' style='" + IN + ";min-height:70px' placeholder='ホワイト&#10;ブラック'>" + esc((it.colors || []).join("\n")) + "</textarea></label>" +
      "<label class='chk' style='display:flex;gap:8px;align-items:center;margin:0 0 10px'><input type='checkbox' name='consult'" + (it.consult ? " checked" : "") + "> オーダー相談の商品にする（金額は「お見積もり」と表示し、メッセージで相談してから確定）</label>" +
      "<label style='display:block;margin:0 0 10px'><span class='muted small'>写真がないときのアイコン</span><select name='ic' style='" + IN + "'>" + ICONS.map(function (x) { return "<option value='" + x[0] + "'" + ((it.ic || it.id) === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select></label>" +
      "<div style='margin:0 0 10px'><span class='muted small'>商品写真（正方形で表示されます）</span><div style='display:flex;gap:10px;align-items:center;margin-top:4px'>" + (it.id && IMG[it.id] ? "<img src='" + IMG[it.id] + "' alt='' style='width:72px;height:72px;object-fit:cover;border-radius:6px'><button type='button' class='ghost' data-a='rmimg' data-id='" + esc(it.id) + "'>写真を外す</button>" : "") + "<input type='file' name='img' accept='image/*'></div></div>" +
      "<label class='chk' style='display:flex;gap:8px;align-items:center;margin:0 0 14px'><input type='checkbox' name='hidden'" + (it.hidden ? " checked" : "") + "> 注文ページに表示しない</label>" +
      "<div class='mfoot' style='display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap'>" + (i >= 0 ? "<button type='button' class='ghost danger' data-a='del' data-i='" + i + "'>削除</button>" : "<span></span>") + "<span><button type='button' class='ghost' data-a='close'>やめる</button> <button type='submit' class='btn'>保存する</button></span></div></form>", true);
  }
  function lines(t) { return String(t || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) { var p = l.split(/[：:]/); return [p[0].trim(), p.slice(1).join("：").trim()]; }); }
  // 画像の変換は /lib/imgconv.js（PNG・JPG・SVG・AI・PDF → JPEG。iPhoneのSafariでもSVGを読める）
  var proofImg = window.ImgConv.toJpeg;
  function shrinkImg(file) { return window.ImgConv.toJpeg(file, 1200, 0.85); }

  /* ---------- 読み込み ---------- */
  function load() {
    app.innerHTML = "<p class='boot'>読み込み中…</p>";
    Promise.all([A.loadPrefix("asv_order_"), A.load(META), A.load(SHOP), A.loadPrefix("asv_shopimg_"), A.loadPrefix("asv_opay_"), A.loadPrefix("asv_opaid_"), A.loadPrefix("asv_oappr_"), A.loadPrefix("asv_omsg_"), A.loadPrefix("asv_ocoupon_"), A.api("gate_info").catch(function () { return null; })].map(function (p) { return p.catch(function () { return null; }); })).then(function (r) {
      O = (r[0] || []).filter(function (x) { return x.key !== META && x.value && typeof x.value === "object" && x.value.items; }).sort(function (a, b) { return String(b.value.at).localeCompare(String(a.value.at)); });
      M = initM(r[1]); SH = initShop(r[2]); IMG = {};
      (r[3] || []).forEach(function (x) { if (x.value && x.value.data) IMG[x.key.slice(12)] = x.value.data; });
      PAY = {}; PAID = {}; (r[4] || []).forEach(function (x) { PAY[x.key.slice(9)] = x.value; }); (r[5] || []).forEach(function (x) { PAID[x.key.slice(10)] = x.value; });
      APPR = {}; (r[6] || []).forEach(function (x) { APPR[x.key.slice(10)] = x.value; });
      MSG = {}; (r[7] || []).forEach(function (x) { MSG[x.key.slice(9)] = (x.value && x.value.m) || []; });
      CP = (r[8] || []).map(function (x) { return x.value; }).filter(function (c) { return c && c.code; }).sort(function (a, b) { return String(b.at || "").localeCompare(String(a.at || "")); });
      GATE = r[9];
      if (A.status.ok === false && /ログイン/.test(A.status.error)) return A.codeLogin(app, "アトリエ", load);
      view();
    });
  }
  var H = /^#acct(?:-(\d{4}))?/.exec(location.hash); if (H) { S.tab = "acct"; if (H[1]) S.ay = H[1]; }
  function route() {
    if (!A.loggedIn()) return A.loginView(app, "アトリエ", route);
    A.secure.then(function (on) { if (on && !A.token()) return A.codeLogin(app, "アトリエ", route); load(); });
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-a]"); if (!t) return;
    var a = t.getAttribute("data-a"), k = t.getAttribute("data-k"), i = +t.getAttribute("data-i");
    if (a === "tab") { e.preventDefault(); S.tab = t.getAttribute("data-v"); view(); }
    if (a === "cpoff") {
      var ck = "asv_ocoupon_" + t.getAttribute("data-c"); t.disabled = true;
      A.mutate(ck, function (v) { return v || {}; }, function (v) { v.off = !v.off; }).then(function (v) { CP = CP.map(function (c) { return c.code === v.code ? v : c; }); view(); A.toast(v.off ? "止めました" : "使えるようにしました"); }).catch(function (x) { t.disabled = false; A.toast(x.message); });
    }
    if (a === "show") { e.preventDefault(); S.show = t.getAttribute("data-v"); view(); }
    if (a === "copy") { (navigator.clipboard ? navigator.clipboard.writeText(FORM) : Promise.reject()).then(function () { A.toast("リンクをコピーしました"); }).catch(function () { A.toast(FORM); }); }
    if (a === "sum") { var r = O.filter(function (x) { return x.key === k; })[0]; (navigator.clipboard ? navigator.clipboard.writeText(r.value.summary || "") : Promise.reject()).then(function () { A.toast("注文内容をコピーしました"); }).catch(function () { A.toast("コピーできませんでした"); }); }
    if (a === "file") {
      e.preventDefault(); var fk = t.getAttribute("data-f");
      if (t.dataset.url) return window.FileViewer.open({ data: t.dataset.url, name: t.getAttribute("data-n"), type: t.dataset.type });
      t.textContent = "読み込み中…";
      A.load(fk).then(function (v) {
        if (!v) throw 0;
        if (v.data) return v;
        if (v.url) return fetch(v.url).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) { return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { v.data = fr.result; res(v); }; fr.readAsDataURL(b); }); });
        if (v.archived) { A.toast("原本は保管庫にあります（納品から半年たったため）。必要ならClaudeに「保管庫から戻して」と頼んでください"); if (v.thumb) { v.data = v.thumb; v.type = "image/jpeg"; return v; } }
        throw 0;
      }).then(function (v) { t.dataset.url = v.data; t.dataset.type = v.type || ""; t.innerHTML = /^image\//.test(v.type) ? "<img src='" + v.data + "' alt='' style='width:100%;height:100%;object-fit:cover'>" : esc(v.name.slice(-14)); window.FileViewer.open({ data: v.data, name: v.name, type: v.type });
        if (!/^image\//.test(v.type) && window.AIView && AIView.isVector(v.name)) AIView.render(v.data, { max: 300, name: v.name }).then(function (r) { t.innerHTML = "<img src='" + r.canvas.toDataURL("image/png") + "' alt='' style='width:100%;height:100%;object-fit:contain;background:#fff'>"; }).catch(function () {}); }).catch(function () { t.textContent = "読み込めません"; });
    }
    if (a === "up" || a === "down") { var j = a === "up" ? i - 1 : i + 1; if (j < 0 || j >= SH.items.length) return; var x = SH.items[i]; SH.items[i] = SH.items[j]; SH.items[j] = x; save("並び順を保存しました"); }
    if (a === "edit") editItem(i);
    if (a === "new") editItem(-1);
    if (a === "close") A.closeModal();
    if (a === "del") { if (!window.confirm("「" + SH.items[i].name + "」を削除しますか？")) return; SH.items.splice(i, 1); A.closeModal(); save("削除しました"); }
    if (a === "proof") {
      var inp = app.querySelector("[data-pfiles='" + k + "']"), files = inp ? [].slice.call(inp.files, 0, 10) : [];
      if (!files.length) return A.toast("デザイン案の画像を選んでください");
      var cur = M.proof[k], ver = cur ? cur.v + 1 : 1, base = "asv_oproof_" + sfx(k) + "_" + ver + "_", note = ((app.querySelector("[data-pnote='" + k + "']") || {}).value || "").trim();
      t.disabled = true; A.toast("デザイン案を送っています…");
      Promise.all(files.map(function (f, n) { return Promise.all([proofImg(f, 2000, 0.88), proofImg(f, 600, 0.8)]).then(function (u) { var key = base + (n + 1); return A.save(key, { name: f.name, type: "image/jpeg", data: u[0], thumb: u[1] }).then(function () { return { key: key, name: f.name, type: "image/jpeg" }; }); }); }))
        .then(function (list) { return A.mutate(META, initM, function (m) { m.proof[k] = { v: ver, files: list, note: note, at: new Date().toISOString() }; }); })
        .then(function (m) { M = m; return A.api("msg_send", { order: k, text: "デザイン案（第" + ver + "版）をお送りしました。マイページでご確認のうえ、「この内容で進める」か「修正をお願いする」を選んでください。" + (note ? "\n\n" + note : "") }).catch(function () { return null; }); })
        .then(function (j) { if (j && j.m) MSG[sfx(k)] = j.m; view(); A.toast("第" + ver + "版を送り、お客様にお知らせしました"); }).catch(function (x) { t.disabled = false; A.toast((x && x.message) || "デザイン案を送れませんでした"); });
    }
    if (a === "msg") {
      var ta = app.querySelector("[data-msg='" + k + "']"), txt = ta ? ta.value.trim() : "";
      if (!txt) return A.toast("メッセージを入力してください");
      t.disabled = true; A.api("msg_send", { order: k, text: txt }).then(function (j) { MSG[sfx(k)] = j.m; view(); A.toast("送りました"); }).catch(function (x) { t.disabled = false; A.toast(x.nofn ? "サーバーの準備ができていません" : x.message); });
    }
    if (a === "quote" || a === "decline") {
      var box = t.closest("div"), msg = ((app.querySelector("[data-qmsg='" + k + "']") || {}).value || "").trim(), ls = {};
      [].forEach.call(box.querySelectorAll("[data-q]"), function (x) { var n = x.getAttribute("data-n"); ls[n] = ls[n] || { i: +n }; ls[n][x.getAttribute("data-q")] = x.value; });
      var lst = Object.keys(ls).map(function (n) { return ls[n]; });
      if (a === "quote" && lst.some(function (l) { return !(+l.unit > 0); })) return A.toast("単価を入れてください");
      if (!window.confirm(a === "quote" ? "このお見積もりをお客様に送りますか？" : "お断りのメッセージを送りますか？")) return;
      t.disabled = true;
      A.api("quote", { order: k, ok: a === "quote", lines: lst, message: msg }).then(function () { load(); A.toast(a === "quote" ? "お見積もりを送りました" : "お断りしました"); }).catch(function (x) { t.disabled = false; A.toast(x.message); });
    }
    if (a === "notify") {
      if (!window.confirm("お客様に、今の状況をメールで送りますか？")) return;
      t.disabled = true; A.api("notify", { order: k }).then(function (j) { A.toast(j.to + " に送りました"); }).catch(function (x) { A.toast(x.nofn ? "サーバーの準備ができていません" : x.message); }).then(function () { t.disabled = false; });
    }
    if (a === "rmimg") { var id = t.getAttribute("data-id"); A.save("asv_shopimg_" + id, {}).then(function () { delete IMG[id]; A.closeModal(); view(); A.toast("写真を外しました"); }); }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target, kind = f.getAttribute("data-f"); if (!kind) return; e.preventDefault();
    if (kind === "settings") {
      var s = SH.settings; s.brand = f.brand.value.trim(); s.mail = f.mail.value.trim();
      s.stripe = f.stripe.checked; s.feeRate = Math.min(20, Math.max(0, parseFloat(f.feeRate.value) || 0));
      ["margin", "min", "step", "leadDays", "designDays", "shipping", "volStep", "volDisc", "consultFrom", "boxPer", "couponCap", "refPct", "refDays", "refMax", "designFee", "sharePool", "shareYuki", "shareMitsui", "costRatio"].forEach(function (n) { s[n] = Math.max(0, A.toInt(f[n].value)); });
      if (s.sharePool + s.shareYuki + s.shareMitsui !== 100) return A.toast("分配の割合は合計100%にしてください（いま" + (s.sharePool + s.shareYuki + s.shareMitsui) + "%）");
      if (!s.min) s.min = 1; if (!s.step) s.step = 1; if (!s.volStep) s.volStep = 50; s.refPct = Math.min(50, s.refPct); if (!s.refDays) s.refDays = 180; if (!s.refMax) s.refMax = 5;
      save("設定を保存しました");
    }
    if (kind === "manual") { manualSave(f); return; }
    if (kind === "acct") {
      var ak = f.getAttribute("data-k"), ac = {}, nItems = (O.filter(function (r) { return r.key === ak; })[0].value.items || []).length;
      var am = {};
      for (var n = 0; n < nItems; n++) { if (f["c" + n].value !== "") ac[n] = Math.max(0, A.toInt(f["c" + n].value)); if (A.toInt(f["m" + n].value) > 0) am[n] = A.toInt(f["m" + n].value); }
      var acc = { cost: ac }, prev = M.acct[ak] || {}; if (Object.keys(am).length) acc.made = am; if (f.noFee.checked) acc.noFee = true;
      if (prev.stripeFee != null) acc.stripeFee = prev.stripeFee; // 実際の手数料（入金時に自動で記録）は残す
      if (f.designer.value.trim()) { acc.designer = f.designer.value.trim().slice(0, 40); acc.rate = Math.max(0, A.toInt(f.rate.value)); }
      A.mutate(META, initM, function (mm) { mm.acct[ak] = acc; }).then(function (mm) { M = mm; view(); A.toast("経理を保存しました"); }).catch(function (x) { A.toast(x.message); });
    }
    if (kind === "gate") {
      var pw = f.pw.value.trim(); if (pw.length < 6) return A.toast("6文字以上にしてください");
      if (GATE && GATE.set && !confirm("入場パスワードを変えます。前のパスワードで入っていた人も、もう一度入れ直しになります。よろしいですか？")) return;
      A.api("gate_set", { password: pw }).then(function () { GATE = { set: true, at: new Date().toISOString() }; f.reset(); view(); A.toast("入場パスワードを設定しました"); }).catch(function (x) { A.toast(x.nofn ? "サーバーの準備ができていません" : x.message); });
    }
    if (kind === "staffpw") {
      var sp = f.pw.value.trim(); if (sp.length < 4) return A.toast("4文字以上にしてください");
      if (GATE && GATE.staff && GATE.staff.set && !confirm("スタッフ用パスワードを変えます。前のパスワードで入っていた人も、もう一度入れ直しになります。よろしいですか？")) return;
      A.api("staff_set", { password: sp }).then(function () { GATE = GATE || {}; GATE.staff = { set: true, at: new Date().toISOString() }; f.reset(); view(); A.toast("スタッフ用パスワードを設定しました"); }).catch(function (x) { A.toast(x.nofn ? "サーバーの準備ができていません" : x.message); });
    }
    if (kind === "coupon") {
      var code = f.code.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);
      if (!code) { var al = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; code = "GL-"; for (var j = 0; j < 6; j++) code += al[Math.floor(Math.random() * al.length)]; }
      if (/^(R|THX)-/.test(code)) return A.toast("R- と THX- で始まるコードは紹介用なので使えません");
      if (CP.some(function (c) { return c.code === code; })) return A.toast("同じコードがもうあります（使用済みのコードも作り直せません）");
      var c = { code: code, pct: Math.min(50, Math.max(1, A.toInt(f.pct.value))), kind: "coupon", at: new Date().toISOString() };
      if (f.expires.value) c.expires = f.expires.value + "T23:59:59+09:00";
      if (f.owner.value.trim()) c.owner = f.owner.value.trim().toLowerCase();
      if (f.note.value.trim()) c.note = f.note.value.trim().slice(0, 100);
      A.save("asv_ocoupon_" + code, c).then(function () { CP.unshift(c); view(); A.toast("クーポン " + code + " を作りました"); }).catch(function (x) { A.toast(x.message); });
    }
    if (kind === "item") {
      var i = +f.getAttribute("data-i"), it = i < 0 ? {} : SH.items[i];
      it.name = f.name.value.trim(); it.cat = f.cat.value.trim(); it.badge = f.badge.value.trim(); it.cost = A.toInt(f.cost.value);
      var d = A.toInt(f.days.value); if (d) it.days = d; else delete it.days;
      var bx = A.toInt(f.box.value); if (bx) it.box = bx; else delete it.box;
      it.desc = f.desc.value.trim(); it.spec = lines(f.spec.value); it.v = lines(f.v.value).map(function (r) { return /価格/.test(r[1]) ? [r[0], 0, A.toInt(r[1])] : [r[0], A.toInt(r[1])]; }); if (!it.v.length) delete it.v;
      it.colors = f.colors.value.split(/\n|,|、/).map(function (x) { return x.trim(); }).filter(function (x, j, a) { return x && a.indexOf(x) === j; }).slice(0, 30); if (!it.colors.length) delete it.colors;
      if (f.consult.checked) it.consult = true; else delete it.consult;
      it.ic = f.ic.value; it.hidden = f.hidden.checked; if (!it.badge) delete it.badge; if (!it.hidden) delete it.hidden;
      if (i < 0) { it.id = "i" + A.newId(); SH.items.push(it); }
      var file = f.img.files[0];
      (file ? shrinkImg(file).then(function (url) { return A.save("asv_shopimg_" + it.id, { data: url }).then(function () { IMG[it.id] = url; }); }) : Promise.resolve()).then(function () { A.closeModal(); return save(i < 0 ? "商品を追加しました" : "保存しました"); }).catch(function () { A.toast("写真を保存できませんでした"); });
    }
  });
  // 手で追加する注文：入力のたびに金額を出し直す
  ["input", "change"].forEach(function (ev) { document.addEventListener(ev, function (e) { var f = e.target.form; if (f && f.getAttribute("data-f") === "manual") manualPrev(f); }); });
  document.addEventListener("toggle", function (e) { var f = e.target.querySelector && e.target.querySelector("form[data-f=manual]"); if (f) manualPrev(f); }, true);
  document.addEventListener("change", function (e) {
    var t = e.target, a = t.getAttribute && t.getAttribute("data-a"), k = t.getAttribute && t.getAttribute("data-k"); if (!a || !k) return;
    if (a === "email") {
      var em = t.value.trim().toLowerCase();
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return A.toast("メールアドレスの形が正しくありません");
      A.mutate(k, function (v) { return v; }, function (v) { v.customer = v.customer || {}; v.customer.email = em; }).then(function (v) { O.forEach(function (x) { if (x.key === k) x.value = v; }); view(); A.toast("メールを保存しました"); }).catch(function () { A.toast("保存できませんでした"); });
    }
    if (a === "carrier") track(k, { carrier: t.value });
    if (a === "trackno") track(k, { no: t.value.replace(/[^\dA-Za-z\-]/g, "") });
    if (a === "ay" || a === "am") { S[a] = t.value; view(); return; }
    if (a === "status") A.mutate(META, initM, function (m) { m.status[k] = t.value; if ((t.value === "発送済み" || t.value === "完了") && !m.shipped[k]) m.shipped[k] = new Date().toISOString(); }).then(function (m) { M = m; view(); A.toast("「" + t.value + "」にしました"); }).catch(function () { A.toast("保存できませんでした"); });
    if (a === "memo") { var v = t.value.trim(); A.mutate(META, initM, function (m) { if (v) m.memo[k] = v; else delete m.memo[k]; }).then(function (m) { M = m; A.toast("メモを保存しました"); }).catch(function () { A.toast("保存できませんでした"); }); }
  });
  document.addEventListener("DOMContentLoaded", route);
})();
