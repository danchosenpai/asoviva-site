// ピアノロールの描画（パートごとの小さな画面）。before を渡すと、修正前の音を薄く重ねる
import { DRUM } from "./drums.js";

const DRUM_ROWS = [DRUM.hat, DRUM.snare, DRUM.kick];
const DRUM_NAMES = { [DRUM.kick]: "キック", [DRUM.snare]: "スネア", [DRUM.hat]: "ハット" };

export function drawRoll(canvas, { notes, before = null, kind, duration, bpm, offset, color, playhead = null }) {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const dur = Math.max(1, duration), x = (t) => (t / dur) * w;
  // 拍の線（小節の頭は濃く）
  if (bpm) {
    const beat = 60 / bpm;
    let k = 0, t = offset;
    while (t - beat >= 0) { t -= beat; k--; }
    for (; t < dur; t += beat, k++) { g.fillStyle = ((k % 4) + 4) % 4 === 0 ? "rgba(27,36,48,.18)" : "rgba(27,36,48,.06)"; g.fillRect(x(t), 0, 1, h); }
  }
  const all = [...notes, ...(before || [])];
  let y, rowH;
  if (kind === "drums") {
    rowH = h / DRUM_ROWS.length;
    y = (p) => DRUM_ROWS.indexOf(p) * rowH;
    g.fillStyle = "rgba(27,36,48,.35)"; g.font = "10px sans-serif";
    DRUM_ROWS.forEach((p, i) => g.fillText(DRUM_NAMES[p], 4, i * rowH + rowH / 2 + 3));
  } else {
    const ps = all.map((n) => n.pitch), lo = Math.min(...ps, 60) - 2, hi = Math.max(...ps, 61) + 2;
    rowH = Math.max(1.5, h / (hi - lo + 1));
    y = (p) => h - (p - lo + 1) * (h / (hi - lo + 1));
  }
  const draw = (list, style) => {
    g.fillStyle = style;
    for (const n of list) {
      const yy = y(n.pitch); if (yy < 0) continue;
      g.fillRect(x(n.start), yy + 0.5, Math.max(kind === "drums" ? 3 : 1.5, x(n.start + n.dur) - x(n.start)), Math.max(1.5, rowH - 1));
    }
  };
  if (before) draw(before, "rgba(200,60,50,.28)");
  draw(notes, color);
  if (playhead != null) { g.fillStyle = "#1b2430"; g.fillRect(x(playhead), 0, 1.5, h); }
}

// クリックした位置 → 秒
export const timeAt = (canvas, ev, duration) => ((ev.clientX - canvas.getBoundingClientRect().left) / canvas.clientWidth) * duration;
