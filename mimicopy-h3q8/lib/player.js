// 再生：原音（元のステム）とMIDI（採譜した音を簡単な音色で）を、1パートでも全パートでも同じ時計で鳴らす
let ctx = null, cur = null;
const ac = () => (ctx ||= new AudioContext());

// 元のステムを高音質のまま読み込む（1回だけ）
async function original(stem) {
  if (!stem.full) stem.full = await ac().decodeAudioData(await stem.file.arrayBuffer());
  return stem.full;
}

// items: [{ stem, mode: "orig" | "midi", notes }]、from 秒から再生
export async function play(items, from = 0) {
  stop();
  const c = ac();
  if (c.state === "suspended") await c.resume();
  const bufs = await Promise.all(items.map((it) => (it.mode === "orig" ? original(it.stem) : null)));
  const t0 = c.currentTime + 0.08, nodes = [], master = c.createGain();
  master.gain.value = items.length > 1 ? 0.7 : 1; master.connect(c.destination);
  items.forEach((it, k) => {
    if (it.mode === "orig") {
      const src = c.createBufferSource(); src.buffer = bufs[k]; src.connect(master);
      if (from < src.buffer.duration) { src.start(t0, from); nodes.push(src); }
    } else {
      const out = c.createGain(); out.gain.value = 0.35; out.connect(master);
      for (const n of it.notes) {
        if (n.start + n.dur < from) continue;
        nodes.push(...(it.stem.kind === "drums" ? drum(c, out, n, t0 + Math.max(0, n.start - from)) : tone(c, out, n, t0 + Math.max(0, n.start - from))));
      }
    }
  });
  const length = Math.max(...items.map((it) => it.stem.audio.duration));
  cur = { nodes, t0, from, length, master };
}
export function stop() {
  if (!cur) return;
  cur.nodes.forEach((n) => { try { n.stop(); } catch {} });
  cur.master.disconnect(); cur = null;
}
// 今の再生位置（秒）。止まっていれば null
export function position() {
  if (!cur) return null;
  const t = cur.from + ctx.currentTime - cur.t0;
  if (t > cur.length + 0.3) { stop(); return null; }
  return Math.max(cur.from, t);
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
