// 試聴：採譜した音をその場で簡単な音色で鳴らす（元のステムと聞き比べる用）
let ctx = null, playing = null;
const audio = () => (ctx ||= new AudioContext());

export function stopPreview() {
  if (playing) { playing.nodes.forEach((n) => { try { n.stop(); } catch {} }); playing = null; }
}

// notes を from 秒から鳴らす。戻り値：再生開始時刻（AudioContextの時計）
export function playNotes(notes, kind, from = 0) {
  stopPreview();
  const c = audio(), t0 = c.currentTime + 0.05, nodes = [];
  const out = c.createGain(); out.gain.value = 0.35; out.connect(c.destination);
  for (const n of notes) {
    if (n.start + n.dur < from) continue;
    const at = t0 + Math.max(0, n.start - from);
    nodes.push(...(kind === "drums" ? drum(c, out, n, at) : tone(c, out, n, at)));
  }
  playing = { nodes, t0, from };
  return { t0, from, ctx: c };
}

function tone(c, out, n, at) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = "triangle"; o.frequency.value = 440 * 2 ** ((n.pitch - 69) / 12);
  const v = 0.15 + 0.5 * n.vel, end = at + Math.max(0.05, n.dur);
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.008);
  g.gain.setTargetAtTime(v * 0.6, at + 0.01, 0.2); g.gain.setTargetAtTime(0, end, 0.03);
  o.connect(g).connect(out); o.start(at); o.stop(end + 0.2);
  return [o];
}
let noiseBuf = null;
function drum(c, out, n, at) {
  const g = c.createGain(); g.connect(out);
  if (n.pitch === 36) { // キック
    const o = c.createOscillator(); o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(45, at + 0.12);
    g.gain.setValueAtTime(n.vel, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.25);
    o.connect(g); o.start(at); o.stop(at + 0.3); return [o];
  }
  noiseBuf ||= (() => { const b = c.createBuffer(1, c.sampleRate * 0.3, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
  const s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = noiseBuf;
  const hat = n.pitch !== 38; f.type = hat ? "highpass" : "bandpass"; f.frequency.value = hat ? 7000 : 1800;
  const len = hat ? 0.05 : 0.16;
  g.gain.setValueAtTime(n.vel * (hat ? 0.5 : 0.9), at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
  s.connect(f).connect(g); s.start(at); s.stop(at + len + 0.02); return [s];
}
