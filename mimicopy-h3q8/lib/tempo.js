// テンポ（BPM）と拍の位置の推定、拍への吸着（クオンタイズ）
import { HOP, frameTime } from "./dsp.js";

// 立ち上がりの強さの並び → { bpm, offset（最初の拍の位置・秒） }
export function estimateTempo(env, sr, { min = 60, max = 200 } = {}) {
  const fps = sr / HOP, n = env.length;
  if (n < fps * 4) return { bpm: 120, offset: 0 };
  let mean = 0; for (const v of env) mean += v; mean /= n;
  const x = Float32Array.from(env, (v) => v - mean);
  const ac = (lag) => { // 小数の遅れは前後を補間
    const a = Math.floor(lag), w = lag - a;
    let s0 = 0, s1 = 0;
    for (let i = 0; i + a + 1 < n; i++) { s0 += x[i] * x[i + a]; s1 += x[i] * x[i + a + 1]; }
    return (s0 * (1 - w) + s1 * w) / (n - a);
  };
  let best = { bpm: 120, score: -Infinity };
  for (let bpm = min; bpm <= max; bpm += 0.25) {
    const lag = (60 * fps) / bpm;
    // 1拍・2拍・4拍あとの似かたを合わせて評価し、120前後を少し優先（倍・半分の取り違えを減らす）
    const s = (ac(lag) + 0.5 * ac(2 * lag) + 0.25 * ac(4 * lag)) * Math.exp(-0.5 * (Math.log2(bpm / 120) / 1.0) ** 2);
    if (s > best.score) best = { bpm, score: s };
  }
  const bpm = Math.abs(best.bpm - Math.round(best.bpm)) <= 0.3 ? Math.round(best.bpm) : Math.round(best.bpm * 10) / 10;
  return { bpm, offset: beatOffset(env, sr, bpm) };
}

// 拍の位置：その拍の並びに立ち上がりがいちばん多く重なるずれ
export function beatOffset(env, sr, bpm) {
  const fps = sr / HOP, beat = (60 * fps) / bpm;
  let best = { o: 0, s: -1 };
  for (let o = 0; o < beat; o += 0.5) {
    let s = 0;
    for (let t = o; t < env.length; t += beat) s += env[Math.round(t)] || 0;
    if (s > best.s) best = { o, s };
  }
  return frameTime(best.o, sr);
}

// 拍に吸着させる。div：1拍をいくつに分けるか（4=16分、2=8分、3=8分3連、6=16分3連）
export function quantize(notes, { bpm, offset, div, strength = 1, keepLength = false }) {
  if (!div) return notes.map((n) => ({ ...n }));
  const step = 60 / bpm / div, snap = (t) => offset + Math.round((t - offset) / step) * step;
  return notes.map((n) => {
    const start = n.start + (snap(n.start) - n.start) * strength;
    if (keepLength) return { ...n, start: Math.max(0, start) };
    const end = n.start + n.dur, qEnd = end + (snap(end) - end) * strength;
    return { ...n, start: Math.max(0, start), dur: Math.max(step * 0.5, qEnd - start) };
  });
}
