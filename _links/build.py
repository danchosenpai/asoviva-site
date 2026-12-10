#!/usr/bin/env python3
"""配信先まとめページを作る。releases.json を書き換えて実行すると /<slug>/index.html ができる。
使い方: python3 _links/build.py
サービスの並び: [ロゴ名(_links/logos/○○.svg), 表示名, ボタン文字, URL]
"""
import json, html, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = json.loads((ROOT / "_links" / "releases.json").read_text(encoding="utf-8"))
E = lambda s: html.escape(str(s), quote=True)

TPL = """<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="format-detection" content="telephone=no">
<title>{artist} - {title}</title>
<meta name="description" content="{artist}「{title}」を、お好きな音楽サービスで。">
<link rel="canonical" href="{url}">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/favicon.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="music.album">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{artist} - {title}">
<meta property="og:description" content="音楽サービスを選ぶ">
<meta property="og:image" content="{og}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{artist} - {title}">
<meta name="twitter:description" content="音楽サービスを選ぶ">
<meta name="twitter:image" content="{og}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;700&family=IBM+Plex+Sans+JP:wght@400;700&display=swap" rel="stylesheet">
<style>
*{{box-sizing:border-box}}
html{{background:#fff}}
body{{margin:0}}
body{{color:#181721;font:16px/24px "IBM Plex Sans","IBM Plex Sans JP","Hiragino Kaku Gothic ProN",sans-serif;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}}
a{{color:inherit;text-decoration:none}}
.bg{{position:fixed;inset:0;overflow:hidden;z-index:-1;pointer-events:none}}
.bg img{{position:absolute;left:50%;top:50%;width:max(110vw,110vh);height:max(110vw,110vh);transform:translate(-50%,-50%);object-fit:cover;filter:blur(40px);opacity:.5}}
main{{width:100%;max-width:400px;margin:0 auto;padding:36px 0 24px}}
.cover{{display:block;width:240px;height:240px;margin:0 auto;border-radius:8px;object-fit:cover;background:#eee}}
header{{text-align:center;padding:16px 16px 32px}}
h1{{margin:0;font-size:20px;line-height:24px;font-weight:700}}
header p{{margin:0;color:#454b5f}}
nav{{background:#fff;border:1px solid #e6eaf2;border-radius:8px;overflow:hidden}}
nav a{{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 12px;padding:12px 0;border-top:1px solid #e6eaf2}}
nav a:first-child{{border-top:0}}
nav img{{display:block;width:125px;height:40px;margin:5px}}
nav span{{flex:none;background:#e6eaf2;border-radius:4px;padding:12px 16px;font-size:12px;line-height:16px;font-weight:700;transition:background .15s}}
@media (hover:hover){{nav a:hover span{{background:#d5dbe7}}}}
nav a:active span{{background:#d5dbe7}}
footer{{text-align:center;padding:16px;font-size:12px;line-height:18px;color:#454b5f}}
@media (max-width:432px){{main{{padding:36px 16px 24px}}}}
</style>
</head>
<body>
<div class="bg" aria-hidden="true"><img src="{art}" alt=""></div>
<main>
  <img class="cover" src="{art}" width="240" height="240" alt="{title}">
  <header>
    <h1>{artist} - {title}</h1>
    <p>音楽サービスを選ぶ</p>
  </header>
  <nav>
{rows}
  </nav>
  <footer><a href="/">ASOVIVA Group.</a></footer>
</main>
</body>
</html>
"""

ROW = '    <a href="{href}" target="_blank" rel="noopener"><img src="/_links/logos/{logo}.svg" alt="{name}"><span>{act}</span></a>'

for r in DATA:
    rows = "\n".join(ROW.format(href=E(u), logo=E(k), name=E(n), act=E(a))
                     for k, n, a, u in r["services"])
    out = TPL.format(title=E(r["title"]), artist=E(r["artist"]), art=E(r["art"]),
                     og=E(r["og"]), rows=rows, url=f"https://asoviva.online/{r['slug']}/")
    d = ROOT / r["slug"]
    d.mkdir(exist_ok=True)
    (d / "index.html").write_text(out, encoding="utf-8")
    print("built", d / "index.html")
