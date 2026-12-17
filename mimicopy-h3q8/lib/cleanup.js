// 自動修正：採譜でよく起きる間違いを直し、何を直したかを数える
//  ・倍音を別の音と勘違いした「幽霊の音」を消す
//  ・ビブラートや音量の揺れで細切れになった同じ音をつなぐ
//  ・歌・ベース・メロディは1音ずつにする（同時に鳴る音を1つに）
//  ・前後から1オクターブだけ飛び出した音を戻す
//  ・短すぎて小さい音、ドラムの二度打ちを消す
import { onsetAt, timeFrame, frameTime } from "./dsp.js";
export const MONO = new Set(["vocal", "lead", "bass"]);
const ATTACK_DB = 3; // これ以上の音量の立ち上がりがあれば「弾き直した音」とみなす（テスト音源で、本物は8〜40dB、細切れは0）

// 倍音の音程（半音）。2倍音=12、3倍音=19、4倍音=24、5倍音=28、6倍音=31、7倍音=34、8倍音=36
const HARMONICS = [12, 19, 24, 28, 31, 34, 36];

// notes：採譜した音、kind：パートの種類、ctx：{ env（音量の立ち上がり）, sr } があれば細切れの判定に使う
export function cleanNotes(notes, kind, ctx = null) {
  const fixes = { harmonics: 0, aligned: 0, merged: 0, split: 0, overlaps: 0, octaves: 0, tiny: 0, doubles: 0 };
  let n = notes.map((x) => ({ ...x })).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  if (kind === "drums") {
    n = dedupeDrums(n, fixes);
    return { notes: n, fixes };
  }
  // 倍音の幽霊は本物より弱い（テスト：和音の幽霊は本物の約半分、ベースは8〜9割）。和音は本物のオクターブを残すため厳しめ
  const mono = MONO.has(kind), env = ctx && ctx.env;
  const attack = (x) => (env ? onsetAt(env, x.start, ctx.sr) >= ATTACK_DB : null);
  // 倍音の幽霊は本物より弱い（テスト：和音の幽霊は本物の約半分）。和音は本物のオクターブを残すため厳しめ。
  // ベースはオクターブを重ねて弾くことがまずないので、上の音が多少強くても低い方を残す
  n = removeHarmonics(n, kind === "bass" ? 1.6 : mono ? 1.0 : 0.8, mono, fixes);
  n = mergeFragments(n, attack, fixes);
  if (env && mono) n = splitAtAttacks(n, ctx, fixes);
  if (env) n = alignStarts(n, ctx, fixes);
  if (mono) {
    n = monophonic(n, kind, fixes);
    n = fixOctaves(n, fixes);
    n = mergeFragments(n, attack, fixes);
  }
  // 短く小さい音、単音のパートでは弾いた形跡（立ち上がり）がなく他より明らかに小さい音を雑音として消す
  const weak = mono ? median(n.map((x) => x.vel)) * 0.6 : 0;
  n = n.filter((x) => { const bad = (x.dur < 0.07 && x.vel < 0.35) || (mono && x.vel < weak && attack(x) === false); if (bad) fixes.tiny++; return !bad; });
  return { notes: n, fixes };
}

const median = (a) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };

// 低い音の倍音にあたり、その音の ratio 倍より弱い音を消す。
// 和音（sustain=false）は同時に始まった音だけ、単音のパートは鳴っている途中の音も比べる
function removeHarmonics(notes, ratio, sustain, fixes) {
  return notes.filter((h) => {
    const base = notes.find((b) => b !== h && HARMONICS.includes(h.pitch - b.pitch) && h.vel < b.vel * ratio &&
      (sustain ? h.start >= b.start - 0.08 && h.start < b.start + b.dur : Math.abs(b.start - h.start) < 0.05));
    if (base) fixes.harmonics++;
    return !base;
  });
}

// 単音のパート：長い音の途中に、はっきりした弾き直し（立ち上がり）があれば、そこで2つに分ける（同じ音の連打）
function splitAtAttacks(notes, ctx, fixes) {
  const { env, sr } = ctx, out = [];
  for (const x of notes) {
    let cur = { ...x };
    const f0 = timeFrame(x.start + 0.1, sr), f1 = timeFrame(x.start + x.dur - 0.06, sr);
    for (let f = Math.max(1, f0); f < Math.min(env.length - 1, f1); f++) {
      if (env[f] < ATTACK_DB * 2 || env[f] < env[f - 1] || env[f] < env[f + 1]) continue;
      const t = frameTime(f, sr);
      out.push({ ...cur, dur: t - cur.start });
      cur = { ...cur, start: t, dur: x.start + x.dur - t };
      fixes.split++;
    }
    out.push(cur);
  }
  return out;
}

// 音の始まりに立ち上がりがなく、少し前（150ms以内）にあるときは、そこへ始まりを合わせる
// （低い音は採譜の反応が遅れやすいため。テスト音源の低いドで約110ms遅れていた）
function alignStarts(notes, ctx, fixes) {
  const { env, sr } = ctx, fps = sr / 256;
  return notes.map((x) => {
    if (onsetAt(env, x.start, sr) >= ATTACK_DB) return x;
    for (let back = 0.02; back <= 0.15; back += 1 / fps) {
      if (onsetAt(env, x.start - back, sr) >= ATTACK_DB) { fixes.aligned++; return { ...x, start: x.start - back, dur: x.dur + back }; }
    }
    return x;
  });
}

// 同じ高さの音の続きを1つにつなぐ。弾き直し（音量の立ち上がり）があれば別の音のまま。
// 立ち上がりの情報がないときは、すき間35ms未満だけつなぐ
function mergeFragments(notes, attack, fixes) {
  const out = [], last = new Map();
  for (const x of notes) {
    const p = last.get(x.pitch);
    if (p) {
      const gap = x.start - (p.start + p.dur), hit = attack(x);
      const same = x.start - p.start <= 0.03; // 同じ立ち上がりに寄せられた同じ音
      const join = same || (hit === null ? gap < 0.035 && gap > -0.03 : !hit && gap < 0.15);
      if (join) { p.dur = Math.max(p.dur, x.start + x.dur - p.start); p.vel = Math.max(p.vel, x.vel); fixes.merged++; continue; }
    }
    const c = { ...x }; out.push(c); last.set(x.pitch, c);
  }
  return out;
}

// 同時に鳴る音を1つに：同時に始まったら強い方（ベースは低い方を優先）、重なりは次の音の頭で切る
function monophonic(notes, kind, fixes) {
  const out = [];
  for (const x of notes) {
    const prev = out[out.length - 1];
    if (prev && x.start < prev.start + prev.dur - 0.02) {
      fixes.overlaps++;
      if (x.start - prev.start < 0.05) {
        const better = kind === "bass" ? x.pitch < prev.pitch && x.vel > prev.vel * 0.6 : x.vel > prev.vel * 1.15;
        if (better) out[out.length - 1] = { ...x };
        continue;
      }
      prev.dur = Math.max(0.03, x.start - prev.start);
    }
    out.push({ ...x });
  }
  return out;
}

// 前後の音が近い高さなのに、1音だけ1オクターブ上下に飛んでいたら戻す
function fixOctaves(notes, fixes) {
  for (let i = 1; i < notes.length - 1; i++) {
    const a = notes[i - 1].pitch, b = notes[i].pitch, c = notes[i + 1].pitch;
    if (Math.abs(a - c) > 5) continue;
    for (const s of [12, -12]) {
      const moved = b - s;
      if (Math.abs(b - a) >= 10 && Math.abs(b - c) >= 10 && Math.abs(moved - a) <= 5 && Math.abs(moved - c) <= 5) { notes[i].pitch = moved; fixes.octaves++; break; }
    }
  }
  return notes;
}

// ドラム：同じ太鼓が40ms以内に2回あれば1回にする
function dedupeDrums(notes, fixes) {
  const last = new Map();
  return notes.filter((x) => {
    const t = last.get(x.pitch);
    if (t !== undefined && x.start - t < 0.04) { fixes.doubles++; return false; }
    last.set(x.pitch, x.start); return true;
  });
}

// 画面に出す説明
export function describeFixes(f) {
  const t = [];
  if (f.harmonics) t.push(`倍音の聞き間違い ${f.harmonics}音を削除`);
  if (f.aligned) t.push(`遅れて始まった音 ${f.aligned}音の頭を合わせる`);
  if (f.split) t.push(`つながっていた連打 ${f.split}か所を分ける`);
  if (f.merged) t.push(`細切れの音を ${f.merged}か所つなぐ`);
  if (f.overlaps) t.push(`重なった音 ${f.overlaps}か所を1音に`);
  if (f.octaves) t.push(`オクターブ違い ${f.octaves}音を修正`);
  if (f.tiny) t.push(`小さな雑音 ${f.tiny}音を削除`);
  if (f.doubles) t.push(`二度打ち ${f.doubles}か所を1打に`);
  return t;
}
