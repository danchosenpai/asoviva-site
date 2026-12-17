// MIDIファイルの書き出し。パートごとにトラックを分け、ドラムは10チャンネル（GM）に入れる
import { Midi } from "../vendor/engine.js";

// パートの種類と名前から GM の音色を決める
function program(kind, name) {
  if (kind === "bass") return 33; // エレキベース
  if (kind === "vocal") return 53; // ボイス
  const n = name.toLowerCase();
  if (/guitar|gtr|ギター/.test(n)) return /dist|over|drive|lead/.test(n) ? 30 : 27;
  if (/string|violin|cello|ストリングス/.test(n)) return 48;
  if (/brass|trumpet|horn|ブラス/.test(n)) return 61;
  if (/wood|flute|sax|clarinet/.test(n)) return /sax/.test(n) ? 65 : 73;
  if (/synth|pad|シンセ/.test(n)) return /pad/.test(n) ? 89 : 81;
  if (/organ/.test(n)) return 16;
  if (kind === "lead") return 81;
  return 0; // ピアノ
}

// tracks: [{ name, kind, notes:[{pitch,start,dur,vel}] }]、shift：全体を後ろにずらす秒数（拍の頭を0小節目にそろえる）
export function buildMidi(tracks, { bpm, shift = 0 }) {
  const midi = new Midi();
  midi.header.setTempo(bpm);
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: [4, 4] });
  midi.header.update();
  let ch = 0;
  for (const t of tracks) {
    const tr = midi.addTrack();
    tr.name = t.name;
    if (t.kind === "drums") tr.channel = 9;
    else { tr.channel = ch; ch = ch + 1 === 9 ? 10 : (ch + 1) % 16; tr.instrument.number = program(t.kind, t.name); }
    for (const n of t.notes) {
      const time = n.start + shift;
      if (time < 0) continue;
      tr.addNote({ midi: n.pitch, time, duration: Math.max(0.02, n.dur), velocity: Math.max(0.05, Math.min(1, n.vel)) });
    }
  }
  return midi.toArray();
}
