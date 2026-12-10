#!/usr/bin/env python3
"""配信先まとめページを作る。releases.json を書き換えて実行すると /<slug>/index.html ができる。
使い方: python3 _links/build.py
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
<title>{title} / {artist}｜配信サービスを選ぶ</title>
<meta name="description" content="{artist}「{title}」{type}。Apple Music、Spotify、Amazon Music、YouTube Music、LINE MUSICなど、お好きな配信サービスで聴けます。">
<link rel="canonical" href="{url}">
<meta name="theme-color" content="#050505">
<link rel="icon" href="/favicon.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="music.album">
<meta property="og:site_name" content="ASOVIVA Group.">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{artist} - {title}">
<meta property="og:description" content="お好きな配信サービスで聴く">
<meta property="og:image" content="{og}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{artist} - {title}">
<meta name="twitter:description" content="お好きな配信サービスで聴く">
<meta name="twitter:image" content="{og}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Zen+Kaku+Gothic+New:wght@500;700&display=swap" rel="stylesheet">
<link rel="preload" as="image" href="{art}">
<style>
:root{{color-scheme:dark;--bg:#050505;--ink:#f2f2f2;--dim:#8d8d8d;--line:#ffffff1f;--a:{a1};--b:{a2}}}
*{{box-sizing:border-box}}
html{{background:var(--bg)}}
body{{margin:0;min-height:100svh;color:var(--ink);font:15px/1.6 "Zen Kaku Gothic New",system-ui,sans-serif;-webkit-tap-highlight-color:transparent;overflow-x:hidden}}
a{{color:inherit;text-decoration:none}}
.glow{{position:fixed;inset:-20%;z-index:-1;pointer-events:none;filter:blur(60px);opacity:.22}}
.glow i{{position:absolute;width:55vmax;height:55vmax;border-radius:50%}}
.glow i:nth-child(1){{background:var(--a);left:-10%;top:-15%;animation:d1 18s ease-in-out infinite alternate}}
.glow i:nth-child(2){{background:var(--b);right:-15%;bottom:-10%;animation:d2 22s ease-in-out infinite alternate}}
@keyframes d1{{to{{transform:translate(18vw,14vh)}}}}
@keyframes d2{{to{{transform:translate(-16vw,-12vh)}}}}
main{{width:min(440px,100%);margin:0 auto;padding:calc(env(safe-area-inset-top) + 40px) 22px calc(env(safe-area-inset-bottom) + 28px)}}
.stage{{perspective:900px;width:min(300px,74vw);margin:0 auto}}
.art{{position:relative;aspect-ratio:1;border-radius:3px;overflow:hidden;transform-style:preserve-3d;transition:transform .5s cubic-bezier(.2,.8,.2,1);box-shadow:0 30px 60px -20px #000,0 0 0 1px #ffffff14;animation:float 7s ease-in-out infinite;background:#111}}
.art img{{display:block;width:100%;height:100%;object-fit:cover}}
.art::after{{content:"";position:absolute;inset:0;background:linear-gradient(115deg,transparent 35%,#ffffff40 48%,transparent 60%);background-size:250% 250%;background-position:var(--sx,100%) 0;mix-blend-mode:soft-light;pointer-events:none}}
.stage.on .art{{animation:none;transition:transform .08s linear}}
@keyframes float{{0%,100%{{transform:rotateX(4deg) rotateY(-6deg)}}50%{{transform:rotateX(-3deg) rotateY(6deg) translateY(-4px)}}}}
.meta{{text-align:center;margin:30px 0 26px}}
.meta small{{display:block;font:500 11px/1.4 "Space Grotesk",sans-serif;letter-spacing:.14em;color:var(--dim);text-transform:uppercase}}
.meta h1{{margin:10px 0 4px;font:700 clamp(30px,9vw,40px)/1.05 "Space Grotesk","Zen Kaku Gothic New",sans-serif;letter-spacing:-.01em}}
.meta p{{margin:0;font-size:15px;font-weight:700;color:#cfcfcf}}
.svc{{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}}
.svc li{{border-bottom:1px solid var(--line);opacity:0;transform:translateY(8px);animation:in .6s cubic-bezier(.2,.8,.2,1) forwards}}
@keyframes in{{to{{opacity:1;transform:none}}}}
.svc a{{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:60px;padding:0 4px;position:relative;isolation:isolate}}
.svc a::before{{content:"";position:absolute;inset:0;background:var(--ink);transform:scaleY(0);transform-origin:bottom;transition:transform .35s cubic-bezier(.2,.8,.2,1);z-index:-1}}
.svc b{{font:700 16px/1.2 "Space Grotesk","Zen Kaku Gothic New",sans-serif;letter-spacing:.01em;transition:color .35s}}
.svc span{{flex:none;font-size:12px;color:var(--dim);border:1px solid var(--line);border-radius:999px;padding:6px 14px;transition:color .35s,border-color .35s}}
.svc span::after{{content:" ↗";font-family:"Space Grotesk",sans-serif}}
@media (hover:hover){{.svc a:hover::before{{transform:scaleY(1)}}.svc a:hover b,.svc a:hover span{{color:var(--bg)}}.svc a:hover span{{border-color:#0003}}}}
.svc a:active::before{{transform:scaleY(1)}}
.svc a:active b,.svc a:active span{{color:var(--bg)}}
.foot{{display:flex;justify-content:space-between;align-items:center;margin-top:30px}}
.foot a{{font:700 14px/1 "Space Grotesk",sans-serif;letter-spacing:.01em;color:var(--dim);padding:12px 0}}
#share{{font:inherit;font-size:12px;color:var(--dim);background:none;border:1px solid var(--line);border-radius:999px;min-height:38px;padding:0 16px;cursor:pointer}}
#toast{{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 24px);transform:translate(-50%,20px);opacity:0;background:var(--ink);color:var(--bg);font-size:13px;font-weight:700;padding:10px 18px;border-radius:999px;transition:.3s;pointer-events:none}}
#toast.on{{opacity:1;transform:translate(-50%,0)}}
@media (prefers-reduced-motion:reduce){{*,*::before,*::after{{animation:none!important;transition:none!important}}.svc li{{opacity:1;transform:none}}}}
</style>
</head>
<body>
<div class="glow" aria-hidden="true"><i></i><i></i></div>
<main>
  <div class="stage" id="stage"><div class="art" id="art"><img src="{art}" width="800" height="800" alt="{title} ジャケット"></div></div>
  <div class="meta">
    <small>{type} · {date} · {tracks}曲</small>
    <h1>{title}</h1>
    <p>{artist}</p>
  </div>
  <ul class="svc">
{rows}
  </ul>
  <div class="foot">
    <a href="/">ASOVIVA Group.</a>
    <button id="share" type="button">このページを共有</button>
  </div>
</main>
<div id="toast" role="status"></div>
<script>
(()=>{{
  const st=document.getElementById('stage'),art=document.getElementById('art');
  let t;
  function tilt(x,y){{
    const r=st.getBoundingClientRect();
    const px=Math.max(-1,Math.min(1,(x-r.left-r.width/2)/(r.width/2)));
    const py=Math.max(-1,Math.min(1,(y-r.top-r.height/2)/(r.height/2)));
    st.classList.add('on');
    art.style.transform='rotateX('+(-py*14)+'deg) rotateY('+(px*16)+'deg)';
    art.style.setProperty('--sx',(50-px*50)+'%');
    clearTimeout(t);t=setTimeout(rest,1400);
  }}
  function rest(){{st.classList.remove('on');art.style.transform='';}}
  addEventListener('pointermove',e=>tilt(e.clientX,e.clientY),{{passive:true}});
  st.addEventListener('touchmove',e=>{{const p=e.touches[0];tilt(p.clientX,p.clientY)}},{{passive:true}});
  const toast=m=>{{const el=document.getElementById('toast');el.textContent=m;el.classList.add('on');setTimeout(()=>el.classList.remove('on'),1800)}};
  document.getElementById('share').onclick=async()=>{{
    const d={{title:document.title,url:location.href.split('?')[0]}};
    try{{if(navigator.share){{await navigator.share(d);return}}await navigator.clipboard.writeText(d.url);toast('URLをコピーしました')}}catch(e){{}}
  }};
}})();
</script>
</body>
</html>
"""

ROW = '    <li style="animation-delay:{d}s"><a href="{href}" target="_blank" rel="noopener" data-svc="{name}"><b>{name}</b><span>{act}</span></a></li>'

for r in DATA:
    rows = "\n".join(ROW.format(d=round(.15 + i * .06, 2), href=E(u), name=E(n), act=E(a))
                     for i, (n, a, u) in enumerate(r["services"]))
    out = TPL.format(
        title=E(r["title"]), artist=E(r["artist"]), type=E(r["type"]), date=E(r["date"]),
        tracks=E(r["tracks"]), art=E(r["art"]), og=E(r["og"]),
        a1=r["accent"][0], a2=r["accent"][1], rows=rows,
        url=f"https://asoviva.online/{r['slug']}/")
    d = ROOT / r["slug"]
    d.mkdir(exist_ok=True)
    (d / "index.html").write_text(out, encoding="utf-8")
    print("built", d / "index.html")
