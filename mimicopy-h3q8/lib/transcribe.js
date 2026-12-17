// 音程のあるパートの採譜（Basic Pitch）。間違いの修正は cleanup.js で行う
import { BasicPitch, outputToNotesPoly, addPitchBendsToNoteEvents, noteFramesToTime } from "../vendor/engine.js";

let engine = null;
const model = () => (engine ||= new BasicPitch(new URL("../model/model.json", import.meta.url).href));

// パートごとの基本設定（しきい値は Basic Pitch の標準値 0.5 / 0.3 が基準）
const PRESET = {
  poly: { onset: 0.5, frame: 0.3, minLen: 11, minHz: 30, maxHz: 4200 },
  vocal: { onset: 0.5, frame: 0.3, minLen: 11, minHz: 80, maxHz: 1400 },
  lead: { onset: 0.5, frame: 0.3, minLen: 11, minHz: 100, maxHz: 2600 },
  bass: { onset: 0.45, frame: 0.3, minLen: 11, minHz: 28, maxHz: 420 },
};

// 波形（22,050Hz）→ 採譜の生データ（時間ごとの音の高さの確からしさ）。重い処理なのでパートごとに1回だけ
export async function analyzeRaw(data, onProgress = () => {}) {
  const frames = [], onsets = [], contours = [];
  await model().evaluateModel(data, (f, o, c) => { frames.push(...f); onsets.push(...o); contours.push(...c); }, onProgress);
  return { frames, onsets, contours };
}

// 生データ → 音のならび [{ pitch, start, dur, vel }]。sens：-1（音を減らす）〜 +1（細かい音も拾う）
// 感度や種類を変えたときは、解析し直さずにここだけやり直す
export function toNotes(raw, kind, sens = 0) {
  const p = PRESET[kind] || PRESET.poly, s = Math.max(-1, Math.min(1, sens));
  const ev = outputToNotesPoly(raw.frames, raw.onsets, clamp(p.onset - 0.15 * s), clamp(p.frame - 0.1 * s), Math.round(p.minLen * (1 - 0.4 * s)), true, p.maxHz, p.minHz, true);
  const notes = noteFramesToTime(addPitchBendsToNoteEvents(raw.contours, ev)).map((n) => ({
    pitch: n.pitchMidi, start: n.startTimeSeconds, dur: n.durationSeconds, vel: Math.max(0.15, Math.min(1, n.amplitude)),
  }));
  return notes;
}
const clamp = (v) => Math.max(0.05, Math.min(0.95, v));
