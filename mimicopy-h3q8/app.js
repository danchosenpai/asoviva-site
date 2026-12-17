// 耳コピMIDI ― 画面の動き（処理そのものは lib/ にある）
import { collect, decode, KINDS } from "./lib/stems.js";
import { saveSession, loadSession, clearSession } from "./lib/store.js";
import { analyze, refresh, detectTempo, offsetFor, exportMidi } from "./lib/pipeline.js";
import { quantize } from "./lib/tempo.js";
import { describeFixes } from "./lib/cleanup.js";
import { drawRoll, timeAt } from "./lib/roll.js";
import { play, stop as stopAudio, position } from "./lib/player.js";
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
      persist();
    }
    S.tempo = detectTempo(S.stems);
    $("bpm").value = S.tempo.bpm;
    drawAll(); persist();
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
        <button type="button" data-play="orig" aria-pressed="false">▶ 原音</button>
        <button type="button" data-play="midi" aria-pressed="false">▶ MIDI</button>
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
  setStatus(s); draw(s); persist();
});
$("parts").addEventListener("click", (e) => {
  const el = e.target.closest(".part"); if (!el) return;
  const s = S.stems[+el.dataset.i];
  const b = e.target.closest("button");
  if (b && b.dataset.play) { const same = S.play && S.play.stem === s && S.play.mode === b.dataset.play; return same ? stop() : startPlay(s, b.dataset.play, 0); }
  if (b && b.hasAttribute("data-before")) {
    S.showBefore.has(s) ? S.showBefore.delete(s) : S.showBefore.add(s);
    b.setAttribute("aria-pressed", S.showBefore.has(s)); return draw(s);
  }
  // ロールを押すと、その位置から再生（全部再生中なら全部のまま、その位置へ）
  if (e.target.tagName === "CANVAS" && usable(s)) {
    const t = timeAt(e.target, e, s.audio.duration);
    S.play && !S.play.stem ? startPlay(null, S.play.mode, t) : startPlay(s, S.play ? S.play.mode : "orig", t);
  }
});
["bpm", "div", "str", "align"].forEach((id) => $(id).addEventListener("change", () => { drawAll(); persist(); }));
$("half").onclick = () => { $("bpm").value = Math.round(($("bpm").value / 2) * 10) / 10; drawAll(); persist(); };
$("double").onclick = () => { $("bpm").value = Math.round($("bpm").value * 2 * 10) / 10; drawAll(); persist(); };

/* ---------- 再生 ---------- */
// S.play = { stem（1パートのとき）| null（全部）, mode: "orig" | "midi" }
const usable = (s) => s.audio && !s.audio.silent && s.kind !== "skip";
async function startPlay(stem, mode, from = 0) {
  const list = (stem ? [stem] : S.stems.filter(usable)).map((s) => ({ stem: s, mode, notes: mode === "midi" ? shown(s) : null }));
  if (!list.length) return;
  stop();
  S.play = { stem, mode };
  markButtons();
  await play(list, from);
  const tick = () => {
    if (!S.play) return;
    const t = position();
    if (t === null) return stop();
    (stem ? [stem] : S.stems).forEach((s) => draw(s, t));
    requestAnimationFrame(tick);
  };
  tick();
}
function stop() {
  stopAudio();
  const was = S.play; S.play = null; markButtons();
  if (was) (was.stem ? [was.stem] : S.stems).forEach((s) => draw(s));
}
function markButtons() {
  document.querySelectorAll("[data-play],[data-all]").forEach((b) => {
    const el = b.closest(".part"), s = el ? S.stems[+el.dataset.i] : null;
    const on = !!S.play && S.play.mode === (b.dataset.play || b.dataset.all) && (el ? S.play.stem === s : S.play.stem === null);
    b.setAttribute("aria-pressed", on);
  });
}
$("bar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-all],[data-stop]"); if (!b) return;
  if (b.hasAttribute("data-stop")) return stop();
  const same = S.play && !S.play.stem && S.play.mode === b.dataset.all;
  same ? stop() : startPlay(null, b.dataset.all, 0);
});
addEventListener("keydown", (e) => { if (e.code === "Space" && !e.target.closest("input,select,textarea,button")) { e.preventDefault(); S.play ? stop() : startPlay(null, "orig", 0); } });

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

/* ---------- 作業の保存と復元（ページを更新しても消えない） ---------- */
const settings = () => ({ bpm: $("bpm").value, div: $("div").value, str: $("str").value, align: $("align").value });
let saveTimer = 0;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveSession(S, settings()).catch((e) => console.warn("保存できませんでした", e)), 400);
}
async function restore() {
  let d;
  try { d = await loadSession(); } catch { return; }
  if (!d || !d.stems || !d.stems.length) return;
  S.busy = true; setButtons();
  drop.querySelector("b").textContent = "前回の作業を読み込んでいます…";
  S.base = d.base; S.tempo = d.tempo;
  S.stems = d.stems;
  for (const k of ["bpm", "div", "str", "align"]) if (d.settings && d.settings[k] != null) $(k).value = d.settings[k];
  renderParts();
  $("bar").classList.remove("hide"); $("hint").classList.remove("hide");
  for (const st of S.stems) {
    try { st.audio = await decode(st.file); } catch { st.audio = { data: new Float32Array(0), duration: 1, silent: true }; }
    setProgress(st, 1); setStatus(st);
    const el = part(st); if (el) el.querySelector("[data-sens]").value = st.sens || 0;
  }
  drawAll();
  drop.querySelector("b").textContent = "別のステムを入れる";
  S.busy = false; setButtons();
}
$("clear").onclick = async () => {
  if (!confirm("読み込んだステムと採譜結果を消します。よろしいですか？")) return;
  stop(); await clearSession(); location.reload();
};
restore();
