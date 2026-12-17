// ドラムの採譜：キック・スネア・ハイハットを帯域の立ち上がりで見分ける
import { bandEnergies, flux, peaks, frameTime, floorDb } from "./dsp.js";

// GM ドラムの音番号
export const DRUM = { kick: 36, snare: 38, hat: 42 };
const BANDS = { low: [35, 130], mid: [180, 1800], snap: [1800, 5000], high: [6000, 10500] };

// 波形 → [{ pitch, start, dur, vel }]。sens：-1〜+1
export function transcribeDrums(data, sr, sens = 0) {
  const keys = Object.keys(BANDS);
  const db = bandEnergies(data, sr, keys.map((k) => BANDS[k]));
  const E = Object.fromEntries(keys.map((k, i) => [k, floorDb(db[i])]));
  const F = Object.fromEntries(keys.map((k) => [k, flux(E[k])]));
  const d = 6 - 2.5 * Math.max(-1, Math.min(1, sens)); // 立ち上がりのしきい値（dB）
  // 全体の立ち上がりで候補を拾い、それぞれの帯域の伸びでパートを決める
  const all = new Float32Array(F.low.length);
  for (let i = 0; i < all.length; i++) all[i] = Math.max(F.low[i], F.mid[i], F.snap[i], F.high[i]);
  const cand = peaks(all, { delta: d * 0.6, minGap: 4 }); // 約46ms以上あける
  const notes = [];
  const rise = (k, i) => { let m = 0; for (let j = i - 1; j <= i + 2 && j < F[k].length; j++) if (j >= 0) m = Math.max(m, F[k][j]); return m; };
  const peakDb = Object.fromEntries(keys.map((k) => [k, Math.max(...E[k])]));
  for (const i of cand) {
    const t = frameTime(i, sr);
    const r = Object.fromEntries(keys.map((k) => [k, rise(k, i)]));
    // その帯域の最大から何dB下か（0に近いほど、その帯域がしっかり鳴っている）
    const at = (k) => { let m = 0, c = 0; for (let j = i + 1; j <= i + 3 && j < E[k].length; j++) { m += E[k][j]; c++; } return m / Math.max(1, c); };
    const lvl = Object.fromEntries(keys.map((k) => [k, at(k) - peakDb[k]]));
    const vel = (x) => Math.max(0.2, Math.min(1, 1 + x / 30));
    // それぞれの帯域が「自分の最大に近いか」を比べる。キックの打撃音で高い帯域が少し鳴っても、スネアとは数えない
    const kick = r.low >= d && lvl.low > -12 && lvl.low - lvl.snap > -6;
    const snare = r.snap >= d && lvl.snap > -12 && lvl.mid > -15 && lvl.snap - lvl.low > -6;
    const hat = r.high >= d && lvl.high - Math.max(lvl.snap, lvl.mid) > 4; // 高い音だけが鳴っている
    if (kick) notes.push({ pitch: DRUM.kick, start: t, dur: 0.1, vel: vel(lvl.low) });
    if (snare) notes.push({ pitch: DRUM.snare, start: t, dur: 0.1, vel: vel(lvl.snap) });
    if (hat) notes.push({ pitch: DRUM.hat, start: t, dur: 0.06, vel: vel(lvl.high + 8) });
  }
  return { notes, envelope: all };
}

// テンポ推定用：ドラムがないときに使う、全体の立ち上がりの強さ
export function onsetEnvelope(data, sr) {
  const [e] = bandEnergies(data, sr, [[40, 8000]]);
  return flux(floorDb(e));
}
