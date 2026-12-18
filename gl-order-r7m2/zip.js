/* GOODS LIST Atelier ― 郵便番号から住所を自動で入れる（注文ページ・マイページ共通）
   使い方：郵便番号の入力欄に data-zip="住所欄のid" を付けるだけ（あとから描いた画面でも効く）
   住所は zipcloud（日本郵便のデータ）から取る。番地・建物名はお客様が続けて入れる */
(function () {
  "use strict";
  var API = "https://zipcloud.ibsnet.co.jp/api/search?zipcode=";
  var cache = {}, seq = 0;

  function jsonp(zip) {
    return new Promise(function (ok, ng) {
      var cb = "glZip" + (++seq), s = document.createElement("script"), t = setTimeout(done, 6000);
      function done(j) { clearTimeout(t); delete window[cb]; s.remove(); j ? ok(j) : ng(new Error("timeout")); }
      window[cb] = done; s.src = API + zip + "&callback=" + cb; s.onerror = function () { done(null); }; document.head.appendChild(s);
    });
  }
  function look(zip) {
    if (cache[zip]) return Promise.resolve(cache[zip]);
    return fetch(API + zip).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(function () { return jsonp(zip); })
      .then(function (j) { var r = j && j.results && j.results[0]; return (cache[zip] = r ? r.address1 + r.address2 + r.address3 : ""); });
  }
  function hint(addr, msg) {
    var box = addr.parentNode, h = box.querySelector(".zipHint");
    if (!h) { h = document.createElement("p"); h.className = "zipHint"; h.style.cssText = "margin:4px 0 0;font-size:12px;color:var(--sub,#777)"; box.appendChild(h); }
    h.textContent = msg; h.hidden = !msg;
  }

  document.addEventListener("input", function (e) {
    var z = e.target, id = z && z.getAttribute && z.getAttribute("data-zip"); if (!id) return;
    var n = z.value.normalize("NFKC").replace(/[^\d]/g, ""), addr = document.getElementById(id);
    if (n.length !== 7 || !addr || z.dataset.looked === n) return;
    z.dataset.looked = n;
    look(n).then(function (a) {
      if (z.value.normalize("NFKC").replace(/[^\d]/g, "") !== n) return; // 調べている間に書き換えられた
      if (!a) return hint(addr, "この郵便番号の住所が見つかりませんでした。住所を直接入力してください");
      var prev = addr.dataset.auto || "", cur = addr.value;
      // 空のとき・前に自動で入れた住所のままのときは入れ替える。お客様が別の住所を書いていたら上書きしない
      if (!cur || cur === prev || (prev && cur.indexOf(prev) === 0)) {
        addr.value = cur && prev && cur.indexOf(prev) === 0 ? a + cur.slice(prev.length) : a;
        addr.dataset.auto = a;
        addr.dispatchEvent(new Event("input", { bubbles: true }));
        hint(addr, "住所を入れました。続けて番地を入力してください（建物名・部屋番号は下の欄へ）");
        addr.focus(); try { addr.setSelectionRange(addr.value.length, addr.value.length); } catch (x) {}
      } else hint(addr, "郵便番号の住所：" + a + "（入力中の住所はそのままにしています）");
    }).catch(function () { z.dataset.looked = ""; hint(addr, "住所を自動で入れられませんでした。直接入力してください"); });
  });
})();
