// Projet : 8 pistes, réglages, et sauvegarde dans le navigateur (IndexedDB)
import { ctx } from './engine.js';

export const COLORS = ['#ff5b3a', '#f2b233', '#7bd35a', '#33c7b4', '#3fa2ff', '#8f7bff', '#e05bd6', '#c9c2b8'];
export const defaultFx = () => ({
  wah: { on: false, pos: 0.5, auto: 0 },
  comp: { on: false, th: -28 },
  whammy: { on: false, semi: -12, mix: 0.5 },
  fuzz: { on: false, gain: 0.6, tone: 0.5 },
  dist: { on: false, gain: 0.5, tone: 0.5 },
  gate: { on: false, th: -50 },
  eq: { on: false, g: [0, 0, 0, 0, 0, 0] },
  trem: { on: false, rate: 0.4, depth: 0.5 },
  drive: { on: false, gain: 0.3, tone: 0.6 },
  amp: { model: 'blackface', gain: 0.3, bass: 0.5, mid: 0.5, treble: 0.6, presence: 0.5, cab: 'auto' },
  phaser: { on: false, rate: 0.3, mix: 0.6 },
  chorus: { on: false, rate: 0.3, mix: 0.5 },
  delay: { on: false, time: 0.375, fb: 0.3, mix: 0.25 },
  reverb: 0.15,
  dsend: 0,
});
// types de piste : guitare (mono, ampli) ; batterie électronique et ligne stéréo (sans ampli)
export function trackKind(t, kind) {
  const f = defaultFx();
  if (kind === 'guitar') return { ...t, kind, stereo: false, fx: { ...t.fx, amp: { ...t.fx.amp, model: t.fx.amp.model === 'none' ? 'blackface' : t.fx.amp.model } } };
  if (kind === 'drums') return { ...t, kind, stereo: true, name: /^(Guitare|Piste) \d+$/.test(t.name) ? 'Batterie' : t.name,
    fx: { ...f, amp: { ...f.amp, model: 'none' }, comp: { on: true, th: -22 }, eq: { on: true, g: [2, 0, -2, 0, 1, 2] }, reverb: 0.08 } };
  return { ...t, kind, stereo: true, name: /^(Guitare|Piste) \d+$/.test(t.name) ? 'Stéréo' : t.name, fx: { ...f, amp: { ...f.amp, model: 'none' }, reverb: 0.05 } };
}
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

const songId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const get = (store, k) => tx(store, 'readonly', (s) => s.get(k));
const put = (store, k, v) => tx(store, 'readwrite', (s) => s.put(v, k));

// liste des morceaux : [{ id, name, updated }] ; le morceau ouvert est « current »
export async function listSongs() {
  let list = await get('kv', 'songs').catch(() => null);
  if (!list) {
    // première ouverture depuis la mise à jour : l'ancien morceau unique devient le premier de la liste
    list = [];
    const old = await get('kv', 'project').catch(() => null);
    if (old) {
      const id = old.id ?? songId();
      await put('kv', 'project:' + id, { ...old, id });
      list.push({ id, name: old.name || 'Mon morceau', updated: Date.now() });
      await put('kv', 'current', id);
    }
    await put('kv', 'songs', list);
  }
  return list;
}

// réglages (sans le son) : rapide, appelé à chaque changement
export async function saveMeta(p) {
  try {
    const meta = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map(({ buffer, ...rest }) => rest) })) };
    await put('kv', 'project:' + p.id, meta);
    const list = await listSongs();
    const i = list.findIndex((x) => x.id === p.id);
    const e = { id: p.id, name: p.name || 'Sans titre', updated: Date.now() };
    if (i >= 0) list[i] = e; else list.unshift(e);
    await put('kv', 'songs', list);
    await put('kv', 'current', p.id);
  } catch { /* stockage indisponible */ }
}
// son d'une prise : une seule fois, à l'enregistrement
export const saveAudio = (id, buffer) => tx('audio', 'readwrite', (s) => s.put({
  sr: buffer.sampleRate, data: buffer.getChannelData(0), ...(buffer.numberOfChannels > 1 ? { data2: buffer.getChannelData(1) } : {}),
}, id)).catch(() => {});
// recrée le son d'une prise (mono, ou stéréo avec data2)
function toBuffer(c, a) {
  const b = c.createBuffer(a.data2 ? 2 : 1, a.data.length, a.sr);
  b.copyToChannel(a.data, 0);
  if (a.data2) b.copyToChannel(a.data2, 1);
  return b;
}
export const deleteAudio = (id) => tx('audio', 'readwrite', (s) => s.delete(id)).catch(() => {});

export function freshProject(name) {
  return { ...newProject(), id: songId(), name: name || 'Nouveau morceau' };
}

// complète un projet lu (anciennes versions) et recharge le son de ses prises
async function hydrate(meta, audioOf) {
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
        const a = await audioOf(aid);
        if (a) bufs.set(aid, toBuffer(c, a)); else bufs.set(aid, null);
      }
      const b = bufs.get(aid);
      if (!b) continue;
      clips.push({ offset: 0, len: b.duration, gain: 1, fin: 0, fout: 0, ...cl, aid, buffer: b });
    }
    t.clips = clips;
  }
  const base = newProject();
  return { ...base, ...meta, buses: { ...base.buses, ...meta.buses }, mastering: { ...base.mastering, ...meta.mastering }, loop: { ...base.loop, ...meta.loop } };
}

// ouvre un morceau (par défaut le dernier ouvert)
export async function loadProject(id) {
  try {
    const list = await listSongs();
    const want = id ?? (await get('kv', 'current')) ?? list[0]?.id;
    if (!want) return null;
    const meta = await get('kv', 'project:' + want);
    if (!meta) return null;
    return await hydrate({ ...meta, id: want }, (aid) => get('audio', aid));
  } catch { return null; }
}

export async function deleteSong(id) {
  const meta = await get('kv', 'project:' + id).catch(() => null);
  if (meta) for (const t of meta.tracks) for (const cl of t.clips) await deleteAudio(cl.aid ?? cl.id);
  await tx('kv', 'readwrite', (s) => s.delete('project:' + id)).catch(() => {});
  const list = (await listSongs()).filter((x) => x.id !== id);
  await put('kv', 'songs', list);
  return list;
}

// ---------- Fichier .multipiste (projet complet : réglages + son des prises) ----------
// format : « MPST1 », longueur du JSON (4 octets), JSON, puis le son de chaque prise en 16 bits
export function projectToFile(p) {
  const audio = new Map();
  for (const t of p.tracks) for (const cl of t.clips) if (cl.buffer && !audio.has(cl.aid)) audio.set(cl.aid, cl.buffer);
  const list = []; let off = 0;
  for (const [aid, b] of audio) { const ch = Math.min(2, b.numberOfChannels); list.push({ aid, sr: b.sampleRate, n: b.length, ch, off }); off += b.length * 2 * ch; }
  const meta = { app: 'multipiste', v: 1, audio: list, project: { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map(({ buffer, ...rest }) => rest) })) } };
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(9 + json.length + off);
  out.set(new TextEncoder().encode('MPST1'), 0);
  new DataView(out.buffer).setUint32(5, json.length, true);
  out.set(json, 9);
  const dv = new DataView(out.buffer, 9 + json.length);
  for (const { aid, n, ch, off: o } of list) {
    for (let k = 0; k < ch; k++) {
      const d = audio.get(aid).getChannelData(k); const base = o + k * n * 2;
      for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, d[i])); dv.setInt16(base + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
    }
  }
  return new Blob([out], { type: 'application/octet-stream' });
}

// ouvre un fichier .multipiste : il devient un nouveau morceau de la liste
export async function projectFromFile(arrayBuffer) {
  const u8 = new Uint8Array(arrayBuffer);
  if (new TextDecoder().decode(u8.subarray(0, 5)) !== 'MPST1') throw new Error('format');
  const len = new DataView(arrayBuffer).getUint32(5, true);
  const meta = JSON.parse(new TextDecoder().decode(u8.subarray(9, 9 + len)));
  const base = 9 + len;
  const id = songId();
  const remap = new Map();
  for (const a of meta.audio) {
    const nid = 'k' + id + '-' + remap.size;
    remap.set(a.aid, nid);
    const chans = [];
    for (let k = 0; k < (a.ch ?? 1); k++) {
      const dv = new DataView(arrayBuffer, base + a.off + k * a.n * 2, a.n * 2);
      const data = new Float32Array(a.n);
      for (let i = 0; i < a.n; i++) data[i] = dv.getInt16(i * 2, true) / 0x8000;
      chans.push(data);
    }
    await put('audio', nid, { sr: a.sr, data: chans[0], ...(chans[1] ? { data2: chans[1] } : {}) });
  }
  const pr = meta.project;
  for (const t of pr.tracks) t.clips = t.clips.map((cl) => ({ ...cl, aid: remap.get(cl.aid ?? cl.id) }));
  const q = await hydrate({ ...pr, id }, (aid) => get('audio', aid));
  await saveMeta(q);
  return q;
}
