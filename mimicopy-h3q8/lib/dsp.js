// 音の解析の小道具：短い区間ごとの周波数（STFT）と、帯域ごとの強さ
export const FRAME = 1024, HOP = 256; // 22,050Hz で 約46ms の窓、約11.6ms ずつ進める

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

// 帯域ごとのエネルギー（dB）を区間ごとに返す。bands: [[下限Hz, 上限Hz], ...]
export function bandEnergies(data, sr, bands) {
  const nFrames = Math.max(0, Math.floor((data.length - FRAME) / HOP) + 1);
  const win = new Float32Array(FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));
  const bins = bands.map(([lo, hi]) => [Math.max(1, Math.floor((lo * FRAME) / sr)), Math.min(FRAME / 2, Math.ceil((hi * FRAME) / sr))]);
  const out = bands.map(() => new Float32Array(nFrames));
  const re = new Float32Array(FRAME), im = new Float32Array(FRAME);
  for (let f = 0; f < nFrames; f++) {
    const off = f * HOP;
    for (let i = 0; i < FRAME; i++) { re[i] = data[off + i] * win[i]; im[i] = 0; }
    fft(re, im);
    bins.forEach(([a, b], k) => {
      let e = 0;
      for (let i = a; i < b; i++) e += re[i] * re[i] + im[i] * im[i];
      out[k][f] = 10 * Math.log10(e / Math.max(1, b - a) + 1e-10);
    });
  }
  return out;
}

// 立ち上がりの強さ（前の区間より強くなった分だけ）
export function flux(db, lag = 2) {
  const out = new Float32Array(db.length);
  for (let i = lag; i < db.length; i++) out[i] = Math.max(0, db[i] - Math.max(db[i - 1], db[i - lag]));
  return out;
}

// 山を拾う：近くの中央値＋しきい値を超え、前後で最大の点。minGap は区間数
export function peaks(env, { delta, minGap, win = 16 }) {
  const out = [];
  let last = -1e9;
  for (let i = 1; i < env.length - 1; i++) {
    if (env[i] < env[i - 1] || env[i] < env[i + 1]) continue;
    const a = Math.max(0, i - win), b = Math.min(env.length, i + win);
    const local = Array.from(env.subarray(a, b)).sort((x, y) => x - y)[Math.floor((b - a) / 2)];
    if (env[i] < local + delta) continue;
    if (i - last < minGap) { if (env[i] > env[last]) out[out.length - 1] = i, (last = i); continue; }
    out.push(i); last = i;
  }
  return out;
}
// 区間の番号 → 音の始まりの時刻。立ち上がりは窓の後ろ寄りで検出されるので、窓の8割の位置とする（テスト音源で確認）
export const frameTime = (f, sr) => (f * HOP + FRAME * 0.8) / sr;
// 時刻 → 区間の番号（frameTime の逆）
export const timeFrame = (t, sr) => Math.round((t * sr - FRAME * 0.8) / HOP);
// その時刻の前後（約±23ms）で、立ち上がりがどれだけあったか
export function onsetAt(env, t, sr) {
  const f = timeFrame(t, sr); let m = 0;
  for (let i = f - 2; i <= f + 2; i++) if (i >= 0 && i < env.length && env[i] > m) m = env[i];
  return m;
}
// 無音の部分で dB が極端に小さくならないよう、最大から floor dB 下で止める
export function floorDb(db, floor = 60) {
  let m = -Infinity; for (const v of db) if (v > m) m = v;
  return db.map((v) => Math.max(v, m - floor));
}
