#!/bin/bash
# GOODS LIST Atelier のテスト用ページ（atelier-test-r5k8/）を、本番のページとサーバー関数から作り直す。
# 本番を直したら、これを実行して一緒にコミットする（中身はすべて本番と同じで、つなぎ先だけが偽物）
set -e
cd "$(dirname "$0")/../.."
OUT=atelier-test-r5k8; T=tools/atelier-test
ESBUILD=${ESBUILD:-npx --yes esbuild@0.24}
rm -rf $OUT && mkdir -p $OUT/order/mypage $OUT/admin/order
mkdir -p supabase/functions/_shared && cp gl-order-r7m2/pricing.js supabase/functions/_shared/pricing.js
# サーバー関数（本物）をブラウザで動く形にまとめる
$ESBUILD supabase/functions/order-api/index.ts --bundle --format=iife --target=es2020 --log-level=warning --outfile=$OUT/fn.js
{ cat $T/sw-head.js; echo 'importScripts("fn.js");'; } > $OUT/sw.js
cp $T/test.js $OUT/test.js
# つなぎ先だけ偽物にした設定
sed 's#supabaseUrl: "[^"]*"#supabaseUrl: "https://atelier-test.invalid"#' ledger-q7v2k9/config.js > $OUT/config.js
grep -q atelier-test.invalid $OUT/config.js
# ページ：テスト用の帯を最初に読み込み、ファイルの場所を本番のものに向ける
inject() { sed -e 's#<head>#<head>\n<script src="/atelier-test-r5k8/test.js"></script>#' -e 's#<title>#<title>【テスト】#' -e "$2" "$1" > "$3"; grep -q atelier-test-r5k8/config.js "$3"; }
inject gl-order-r7m2/index.html 's#src="/ledger-q7v2k9/config.js[^"]*"#src="/atelier-test-r5k8/config.js"#;s#src="shop-default.js#src="/gl-order-r7m2/shop-default.js#;s#src="pricing.js#src="/gl-order-r7m2/pricing.js#;s#src="zip.js#src="/gl-order-r7m2/zip.js#;s#href="law.html"#href="/gl-order-r7m2/law.html"#g' $OUT/order/index.html
inject gl-order-r7m2/mypage/index.html 's#src="/ledger-q7v2k9/config.js[^"]*"#src="/atelier-test-r5k8/config.js"#;s#src="\.\./#src="/gl-order-r7m2/#g' $OUT/order/mypage/index.html
inject ledger-q7v2k9/order/index.html 's#src="\.\./config.js[^"]*"#src="/atelier-test-r5k8/config.js"#;s#"\.\./\.\./gl-order-r7m2/#"/gl-order-r7m2/#g;s#"\.\./#"/ledger-q7v2k9/#g;s#src="\([a-z]*\.js\)#src="/ledger-q7v2k9/order/\1#' $OUT/admin/order/index.html
# 総合管理ページ（アトリエの金額がどう見えるかの確認用）
inject ledger-q7v2k9/index.html 's#src="config.js[^"]*"#src="/atelier-test-r5k8/config.js"#;s#"\.\./gl-order-r7m2/#"/gl-order-r7m2/#g;s#src="core.js#src="/ledger-q7v2k9/core.js#;s#src="video/#src="/ledger-q7v2k9/video/#;s#src="order/acct.js#src="/ledger-q7v2k9/order/acct.js#;s#src="hub.js#src="/ledger-q7v2k9/hub.js#;s#href="base.css#href="/ledger-q7v2k9/base.css#' $OUT/admin/index.html
echo "built $OUT"
