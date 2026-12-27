// Projet : 8 pistes, réglages, et sauvegarde dans le navigateur (IndexedDB)
import { ctx } from './engine.js';

export const COLORS = ['#ff5b3a', '#f2b233', '#7bd35a', '#33c7b4', '#3fa2ff', '#8f7bff', '#e05bd6', '#c9c2b8'];
export const defaultFx = () => ({
  comp: { on: false, th: -28 },
  drive: { on: false, gain: 0.3, tone: 0.6 },
  amp: { model: 'blackface', gain: 0.3, bass: 0.5, mid: 0.5, treble: 0.6, presence: 0.5, cab: 'auto' },
  phaser: { on: false, rate: 0.3, mix: 0.6 },
  chorus: { on: false, rate: 0.3, mix: 0.5 },
  delay: { on: false, time: 0.375, fb: 0.3, mix: 0.25 },
  reverb: 0.15,
  dsend: 0,
});
export const newTrack = (i) => ({ id: 't' + (i + 1) + '-' + Date.now().toString(36), name: 'Guitare ' + (i + 1), color: COLORS[i % 8], vol: 0.8, pan: 0, mute: false, solo: false, arm: i === 0, clips: [], fx: defaultFx(), auto: { vol: [], pan: [] }, autoRead: true, autoWrite: null, show: null });
export const newProject = () => ({ name: 'Mon morceau', bpm: 100, beats: 4, click: true, countIn: true, monitor: true, snap: true, master: 0.9, reverb: 'hall-bal', loop: { on: false, a: 0, b: 16 }, buses: { rev: { ret: 1, mute: false }, dly: { div: 0.75, fb: 0.35, ret: 0.8, mute: false } }, mastering: { on: false, low: 1, mid: 0, high: 1.5, comp: 0.3, gain: 3, ceiling: -1, preset: 'off' }, tracks: Array.from({ length: 8 }, (_, i) => newTrack(i)) });

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('multipiste', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('audio'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
  });
}

// réglages (sans le son) : rapide, appelé à chaque changement
export function saveMeta(p) {
  const meta = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map(({ buffer, ...rest }) => rest) })) };
  return tx('kv', 'readwrite', (s) => s.put(meta, 'project')).catch(() => {});
}
// son d'une prise : une seule fois, à l'enregistrement
export const saveAudio = (id, buffer) => tx('audio', 'readwrite', (s) => s.put({ sr: buffer.sampleRate, data: buffer.getChannelData(0) }, id)).catch(() => {});
export const deleteAudio = (id) => tx('audio', 'readwrite', (s) => s.delete(id)).catch(() => {});

export async function loadProject() {
  try {
    const meta = await tx('kv', 'readonly', (s) => s.get('project'));
    if (!meta) return null;
    const c = ctx();
    const bufs = new Map();
    for (const t of meta.tracks) {
      t.fx = { ...defaultFx(), ...t.fx };
      t.auto = { vol: [], pan: [], ...t.auto };
      if (t.autoRead == null) t.autoRead = true;
      const clips = [];
      for (const cl of t.clips) {
        const aid = cl.aid ?? cl.id;
        if (!bufs.has(aid)) {
          const a = await tx('audio', 'readonly', (s) => s.get(aid));
          if (a) { const b = c.createBuffer(1, a.data.length, a.sr); b.copyToChannel(a.data, 0); bufs.set(aid, b); } else bufs.set(aid, null);
        }
        const b = bufs.get(aid);
        if (!b) continue;
        clips.push({ offset: 0, len: b.duration, gain: 1, fin: 0, fout: 0, ...cl, aid, buffer: b });
      }
      t.clips = clips;
    }
    const base = newProject();
    return { ...base, ...meta, buses: { ...base.buses, ...meta.buses }, mastering: { ...base.mastering, ...meta.mastering } };
  } catch { return null; }
}
