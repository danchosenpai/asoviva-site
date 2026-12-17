// ステムの読み込み：zip（Sunoのステム分離など）や音声ファイルを受け取り、
// 22,050Hz・モノラルの波形にそろえる。ファイル名からパートの種類を推測する。
import { JSZip } from "../vendor/engine.js";

export const SR = 22050; // 採譜エンジン（Basic Pitch）が受け付けるサンプリング周波数
const AUDIO = /\.(wav|mp3|flac|ogg|m4a|aac|aiff?)$/i;

// パートの種類：vocal（単音・歌）／bass（単音・低音）／poly（和音）／drums／skip（採譜しない）
export const KINDS = { vocal: "歌（単音）", bass: "ベース（単音）", poly: "和音楽器", lead: "メロディ楽器（単音）", drums: "ドラム", skip: "使わない" };
const RULES = [
  [/drum|perc|kick|snare|hi.?hat|cymbal|ドラム/i, "drums"],
  [/fx|sfx|noise|ambien/i, "skip"],
  [/vocal|vox|voice|chorus|ボーカル|歌/i, "vocal"],
  [/bass|ベース/i, "bass"],
  [/lead|melody|flute|sax|trumpet|whistle/i, "lead"],
];
export function guessKind(name) {
  for (const [re, kind] of RULES) if (re.test(name)) return kind;
  return "poly"; // ギター・キーボード・シンセ・ストリングスなど
}

// zip と音声ファイルをまとめて展開する → [{ name, file(Blob), kind }]
export async function collect(files) {
  const out = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const zip = await JSZip.loadAsync(f);
      const entries = Object.values(zip.files).filter((e) => !e.dir && AUDIO.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name));
      for (const e of entries) {
        const name = e.name.split("/").pop();
        out.push({ name, file: new Blob([await e.async("arraybuffer")], { type: mime(name) }), kind: guessKind(name) });
      }
    } else if (AUDIO.test(f.name)) {
      out.push({ name: f.name, file: f, kind: guessKind(f.name) });
    }
  }
  return out.sort((a, b) => order(a.kind) - order(b.kind) || a.name.localeCompare(b.name));
}
const order = (k) => ["vocal", "lead", "poly", "bass", "drums", "skip"].indexOf(k);
const mime = (n) => ({ wav: "audio/wav", mp3: "audio/mpeg", flac: "audio/flac", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac" })[n.split(".").pop().toLowerCase()] || "application/octet-stream";

// 22,050Hz・モノラルに変換する。ほぼ無音なら silent: true
export async function decode(blob) {
  const ctx = new OfflineAudioContext(1, 1, SR);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const n = buf.length, ch = buf.numberOfChannels, data = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) data[i] += d[i] / ch; }
  let peak = 0, sum = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; sum += a * a; }
  const rms = Math.sqrt(sum / Math.max(1, n));
  return { data, duration: n / SR, silent: peak < 0.003 || rms < 0.0003 };
}
