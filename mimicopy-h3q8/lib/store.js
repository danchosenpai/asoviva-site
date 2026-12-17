// 作業の保存：ページを更新しても、読み込んだステムと採譜結果・設定が残るよう、この端末のブラウザ（IndexedDB）に保存する
const DB = "mimicopy", STORE = "session", KEY = "current";

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(req && req.result); };
    t.onerror = t.onabort = () => { db.close(); rej(t.error); };
  });
}

// 採譜の生データ（2次元の数の並び）は、そのままだと保存が遅いので1本の Float32Array にまとめる
const pack = (m) => { if (!m || !m.length) return null; const w = m[0].length, a = new Float32Array(m.length * w); m.forEach((r, i) => a.set(r, i * w)); return { w, a }; };
const unpack = (p) => { if (!p) return []; const out = []; for (let i = 0; i < p.a.length; i += p.w) out.push(Array.from(p.a.subarray(i, i + p.w))); return out; };

export async function saveSession(S, settings) {
  const data = {
    savedAt: Date.now(), base: S.base, settings,
    tempo: S.tempo ? { bpm: S.tempo.bpm, offset: S.tempo.offset, env: S.tempo.env } : null,
    stems: S.stems.map((s) => ({
      name: s.name, file: s.file, kind: s.kind, sens: s.sens || 0,
      notes: s.notes || [], before: s.before || [], fixes: s.fixes || null,
      env: s.env || null, envPitch: s.envPitch || null,
      raw: s.raw ? { frames: pack(s.raw.frames), onsets: pack(s.raw.onsets), contours: pack(s.raw.contours) } : null,
    })),
  };
  await tx("readwrite", (st) => st.put(data, KEY));
}

export async function loadSession() {
  const d = await tx("readonly", (st) => st.get(KEY));
  if (!d) return null;
  d.stems.forEach((s) => { if (s.raw) s.raw = { frames: unpack(s.raw.frames), onsets: unpack(s.raw.onsets), contours: unpack(s.raw.contours) }; });
  return d;
}

export const clearSession = () => tx("readwrite", (st) => st.delete(KEY));
