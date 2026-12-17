// 全体の流れ：ステムを解析 → テンポを推定 → 拍に合わせる → MIDIにする
// 画面（app.js）とテストの両方から使う
import { SR, decode } from "./stems.js";
import { analyzeRaw, toNotes } from "./transcribe.js";
import { transcribeDrums, onsetEnvelope } from "./drums.js";
import { estimateTempo, beatOffset, quantize } from "./tempo.js";
import { buildMidi } from "./midi.js";
import { cleanNotes } from "./cleanup.js";

// 1パートを解析する。stem: { name, file, kind } に audio・raw・notes・env を足す
export async function analyze(stem, { sens = 0, onProgress = () => {} } = {}) {
  if (!stem.audio) stem.audio = await decode(stem.file);
  if (stem.kind !== "skip" && !stem.audio.silent && stem.kind !== "drums" && !stem.raw) stem.raw = await analyzeRaw(stem.audio.data, onProgress);
  return refresh(stem, sens);
}
// 感度や種類の変更を反映する（音程の解析はやり直さない）
export function refresh(stem, sens = stem.sens || 0) {
  stem.sens = sens;
  const a = stem.audio;
  if (!a || a.silent || stem.kind === "skip") { stem.notes = []; return stem; }
  let found;
  if (stem.kind === "drums") { const r = transcribeDrums(a.data, SR, sens); found = r.notes; stem.env = r.envelope; }
  else if (stem.raw) { found = toNotes(stem.raw, stem.kind, sens); stem.env = stem.envPitch ||= onsetEnvelope(a.data, SR); }
  else { stem.notes = []; stem.fixes = null; return stem; } // ドラムから種類を変えたときは analyze が必要
  const c = cleanNotes(found, stem.kind, { env: stem.env, sr: SR }); // 自動修正
  stem.notes = c.notes; stem.fixes = c.fixes; stem.before = found; // 修正前も残す（見比べ用）
  return stem;
}

// テンポ：ドラムがあればドラム、なければ全パートの立ち上がりを合わせて推定
export function detectTempo(stems) {
  const use = stems.filter((s) => s.env && s.kind !== "skip" && !(s.audio && s.audio.silent));
  const drums = use.filter((s) => s.kind === "drums");
  const src = drums.length ? drums : use;
  if (!src.length) return { bpm: 120, offset: 0 };
  const n = Math.max(...src.map((s) => s.env.length)), env = new Float32Array(n);
  for (const s of src) for (let i = 0; i < s.env.length; i++) env[i] += s.env[i];
  const r = estimateTempo(env, SR);
  r.env = env;
  return r;
}
export const offsetFor = (env, bpm) => beatOffset(env, SR, bpm);

// MIDIにする。opt: { bpm, offset, div, strength, align }。shift（ずらした秒数）も返す
export function exportMidi(stems, opt) {
  const use = stems.filter((s) => s.kind !== "skip" && s.notes && s.notes.length);
  const tracks = use.map((s) => ({ name: trackName(s.name), kind: s.kind, notes: quantize(s.notes, { ...opt, keepLength: s.kind === "drums" }) }));
  // 位置：align="bar" なら、最初の音に近い拍が小節の頭に来るよう全体を後ろへずらす（1小節未満）。"none" は原音と同じ時刻
  const beat = 60 / opt.bpm, bar = beat * 4;
  const first = Math.min(...tracks.flatMap((t) => t.notes.map((n) => n.start)), Infinity);
  let shift = 0;
  if (opt.align !== "none" && Number.isFinite(first)) {
    const firstBeat = opt.offset + Math.round((first - opt.offset) / beat) * beat;
    shift = ((bar - (firstBeat % bar)) % bar + bar) % bar;
  }
  return {
    all: buildMidi(tracks, { bpm: opt.bpm, shift }),
    each: tracks.map((t) => ({ name: t.name, data: buildMidi([t], { bpm: opt.bpm, shift }) })),
    shift,
  };
}
export const trackName = (file) => file.replace(/\.[^.]+$/, "").replace(/^.*?[-_ ]?(?=(vocals?|backing|drums?|bass|guitar|keyboard|keys|piano|synth|strings|brass|woodwinds?|percussion|fx|other)\b)/i, "").trim() || file;
