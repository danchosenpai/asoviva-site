// 耳コピMIDI ― 画面の動き（処理そのものは lib/ にある）
import { collect, KINDS } from "./lib/stems.js";
import { analyze, refresh, detectTempo, offsetFor, exportMidi } from "./lib/pipeline.js";
import { quantize } from "./lib/tempo.js";
import { describeFixes } from "./lib/cleanup.js";
import { drawRoll, timeAt } from "./lib/roll.js";
import { playNotes, stopPreview } from "./lib/preview.js";
import { JSZip } from "./vendor/engine.js";

const $ = (id) => document.getElementById(id);
const S = { stems: [], tempo: null, base: "Song", busy: false, play: null, showBefore: new Set() };
const COLOR = (k) => getComputedStyle(document.documentElement).getPropertyValue("--" + k).trim() || "#2f5bd3";

/* ---------- 読み込み ---------- */
const drop = $("drop");
drop.addEventListener("click", () => $("file").click());
drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } });
// 同じファイルを選び直しても反応するよう、読み取ったら選択を空にする
$("file").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; start(f); });
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); start([...e.dataTransfer.files]); });

async function start(files) {
  if (!files.length) return;
  if (S.busy) { drop.querySelector("b").textContent = "いまの曲を処理中です。終わってから入れてください"; return; }
  stop();
  S.busy = true; setButtons();
  drop.querySelector("b").textContent = "読み込んでいます…";
  try {
    S.stems = await collect(files);
    if (!S.stems.length) throw new Error("音声ファイルが見つかりませんでした");
    S.base = baseName(files[0].name);
    S.tempo = null; S.showBefore.clear();
    renderParts();
    $("bar").classList.remove("hide"); $("hint").classList.remove("hide");
    drop.querySelector("b").textContent = "別のステムを入れる";
    for (const s of S.stems) {
      setStatus(s, "解析中…");
      await analyze(s, { sens: 0, onProgress: (p) => setProgress(s, p) });
      setProgress(s, 1); setStatus(s); draw(s);
    }
    S.tempo = detectTempo(S.stems);
    $("bpm").value = S.tempo.bpm;
    drawAll();
  } catch (e) {
    drop.querySelector("b").textContent = "読み込めませんでした：" + (e.message || e);
    console.error(e);
  }
  S.busy = false; setButtons();
}
const baseName = (n) => (n.replace(/\.[^.]+$/, "").replace(/[_ -]*(stems?|ステム)$/i, "").replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "") || "Song");

/* ---------- パートの表示 ---------- */
function renderParts() {
  $("parts").innerHTML = S.stems.map((s, i) => `
  <article class="part" data-i="${i}" data-kind="${s.kind}" style="--c:var(--${s.kind === "skip" ? "line" : s.kind})">
    <div class="ph">
      <h2>${esc(s.name.replace(/\.[^.]+$/, ""))}</h2>
      <select data-kind aria-label="パートの種類">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${k === s.kind ? " selected" : ""}>${v}</option>`).join("")}</select>
      <label class="sens">感度<input type="range" data-sens min="-1" max="1" step="0.25" value="0" aria-label="感度（右ほど細かい音も拾う）"></label>
      <span class="st" data-st>待機中</span>
      <span class="acts">
        <button type="button" data-play="orig">原音</button>
        <button type="button" data-play="midi">MIDI</button>
        <button type="button" data-before aria-pressed="false">修正前</button>
      </span>
    </div>
    <div class="prog"><i></i></div>
    <canvas aria-label="ピアノロール"></canvas>
    <p class="fix" data-fix></p>
  </article>`).join("");
}
const part = (s) => $("parts").querySelector(`[data-i="${S.stems.indexOf(s)}"]`);
function setProgress(s, p) { const el = part(s); if (!el) return; const b = el.querySelector(".prog"); b.classList.toggle("done", p >= 1); b.querySelector("i").style.width = Math.round(p * 100) + "%"; }
function setStatus(s, text) {
  const el = part(s); if (!el) return;
  el.classList.toggle("off", s.kind === "skip" || !!(s.audio && s.audio.silent));
  el.dataset.kind = s.kind; el.style.setProperty("--c", `var(--${s.kind === "skip" ? "line" : s.kind})`);
  el.querySelector("[data-st]").textContent = text || (s.audio && s.audio.silent ? "無音のため使いません" : s.kind === "skip" ? "使いません" : `${(s.notes || []).length}音`);
  const fx = s.fixes ? describeFixes(s.fixes) : [];
  el.querySelector("[data-fix]").innerHTML = fx.length ? `<b>自動修正</b>　${fx.join("／")}` : "";
}

/* ---------- 描画 ---------- */
function opts() {
  const bpm = +$("bpm").value || (S.tempo && S.tempo.bpm) || 120;
  const offset = S.tempo && S.tempo.env ? offsetFor(S.tempo.env, bpm) : 0;
  return { bpm, offset, div: +$("div").value, strength: +$("str").value, align: $("align").value };
}
function shown(s) { return quantize(s.notes || [], { ...opts(), keepLength: s.kind === "drums" }); }
function draw(s, playhead = null) {
  const el = part(s); if (!el || !s.audio) return;
  const o = opts();
  drawRoll(el.querySelector("canvas"), { notes: shown(s), before: S.showBefore.has(s) ? s.before : null, kind: s.kind, duration: s.audio.duration, bpm: S.tempo ? o.bpm : 0, offset: o.offset, color: COLOR(s.kind), playhead });
}
const drawAll = () => S.stems.forEach((s) => draw(s));
addEventListener("resize", drawAll);

/* ---------- 操作 ---------- */
$("parts").addEventListener("change", async (e) => {
  const el = e.target.closest(".part"); if (!el) return;
  const s = S.stems[+el.dataset.i];
  if (e.target.matches("[data-kind]")) {
    s.kind = e.target.value;
    if (s.kind !== "drums" && s.kind !== "skip" && !s.raw && !s.audio.silent) { setStatus(s, "解析中…"); await analyze(s, { sens: s.sens, onProgress: (p) => setProgress(s, p) }); }
    else refresh(s);
    S.tempo = detectTempo(S.stems); $("bpm").value = $("bpm").value || S.tempo.bpm;
  }
  if (e.target.matches("[data-sens]")) refresh(s, +e.target.value);
  setStatus(s); draw(s);
});
$("parts").addEventListener("click", (e) => {
  const el = e.target.closest(".part"); if (!el) return;
  const s = S.stems[+el.dataset.i];
  const b = e.target.closest("button");
  if (b && b.dataset.play) return toggle(s, b.dataset.play, 0);
  if (b && b.hasAttribute("data-before")) {
    S.showBefore.has(s) ? S.showBefore.delete(s) : S.showBefore.add(s);
    b.setAttribute("aria-pressed", S.showBefore.has(s)); return draw(s);
  }
  if (e.target.tagName === "CANVAS" && s.audio) toggle(s, S.play && S.play.s === s ? S.play.mode : "orig", timeAt(e.target, e, s.audio.duration), true);
});
["bpm", "div", "str"].forEach((id) => $(id).addEventListener("change", drawAll));
$("half").onclick = () => { $("bpm").value = Math.round(($("bpm").value / 2) * 10) / 10; drawAll(); };
$("double").onclick = () => { $("bpm").value = Math.round($("bpm").value * 2 * 10) / 10; drawAll(); };

/* ---------- 試聴 ---------- */
function toggle(s, mode, from, seek = false) {
  const same = S.play && S.play.s === s && S.play.mode === mode;
  stop();
  if (same && !seek) return;
  if (mode === "orig") {
    const a = new Audio(URL.createObjectURL(s.file));
    a.currentTime = from; a.play();
    S.play = { s, mode, now: () => a.currentTime, end: () => a.ended, stop: () => { a.pause(); URL.revokeObjectURL(a.src); } };
  } else {
    const p = playNotes(shown(s), s.kind, from);
    S.play = { s, mode, now: () => p.from + p.ctx.currentTime - p.t0, end: () => p.from + p.ctx.currentTime - p.t0 > s.audio.duration, stop: stopPreview };
  }
  part(s).querySelector(`[data-play="${mode}"]`).setAttribute("aria-pressed", "true");
  const tick = () => {
    if (!S.play || S.play.s !== s) return;
    if (S.play.end()) return stop();
    draw(s, S.play.now()); requestAnimationFrame(tick);
  };
  tick();
}
function stop() {
  if (!S.play) return;
  const { s } = S.play; S.play.stop(); S.play = null;
  const el = part(s); if (el) el.querySelectorAll("[data-play]").forEach((b) => b.setAttribute("aria-pressed", "false"));
  draw(s);
}

/* ---------- 保存 ---------- */
function setButtons() { const ok = !S.busy && S.stems.some((s) => s.notes && s.notes.length); $("dlAll").disabled = $("dlEach").disabled = !ok; }
$("dlAll").onclick = () => { const r = exportMidi(S.stems, opts()); save(new Blob([r.all], { type: "audio/midi" }), `${S.base}_MIDI_All.mid`); };
$("dlEach").onclick = async () => {
  const r = exportMidi(S.stems, opts()), zip = new JSZip();
  r.each.forEach((t, i) => zip.file(`${S.base}_MIDI_${String(i + 1).padStart(2, "0")}_${t.name.replace(/[^\p{L}\p{N}_-]+/gu, "_")}.mid`, t.data));
  save(await zip.generateAsync({ type: "blob" }), `${S.base}_MIDI_Stems.zip`);
};
function save(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
