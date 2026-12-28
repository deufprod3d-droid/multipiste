// Projet : 8 pistes, réglages, et sauvegarde dans le navigateur (IndexedDB)
import { ctx, MASTER_PRESETS } from './engine.js';
import { samples, emptyPads, freshen } from './pads.js';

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
// types de piste : guitare (mono, ampli) ; batterie électronique et ligne stéréo (sans ampli) ; pads (samples)
export function trackKind(t, kind) {
  const was = t.kind ?? (t.stereo ? 'line' : 'guitar');
  if (kind === was) return t;
  // retour à la guitare : on retrouve l'ampli, les pédales et le nom d'avant
  if (kind === 'guitar') return { ...t, kind, stereo: false, fx: t.guitar?.fx ?? defaultFx(), name: t.guitar && /^(Batterie|Stéréo|Pads)$/.test(t.name) ? t.guitar.name : t.name, guitar: null };
  const f = defaultFx();
  if (was === 'guitar') t = { ...t, guitar: { fx: t.fx, name: t.name } };
  const auto = /^(Guitare|Piste) \d+$|^(Batterie|Stéréo|Pads)$/.test(t.name); // nom donné par l'app, pas par toi
  if (kind === 'pads') return { ...t, kind, stereo: true, name: auto ? 'Pads' : t.name, pads: t.pads ?? emptyPads(), fx: { ...f, amp: { ...f.amp, model: 'none' }, reverb: 0.05 } };
  if (kind === 'drums') return { ...t, kind, stereo: true, name: auto ? 'Batterie' : t.name,
    fx: { ...f, amp: { ...f.amp, model: 'none' }, comp: { on: true, th: -22 }, eq: { on: true, g: [2, 0, -2, 0, 1, 2] }, reverb: 0.08 } };
  return { ...t, kind, stereo: true, name: auto ? 'Stéréo' : t.name, fx: { ...f, amp: { ...f.amp, model: 'none' }, reverb: 0.05 } };
}
// anti-souffle réglé dans « Réglages audio » : repris dans chaque nouveau morceau (allumé d'office sur une piste de guitare)
export const myGate = () => { try { const g = JSON.parse(localStorage.getItem('mp-gate')); return g && Number.isFinite(g.th) ? { on: !!g.on, th: g.th } : null; } catch { return null; } };
export const newTrack = (i) => ({ id: 't' + (i + 1) + '-' + Date.now().toString(36), name: 'Guitare ' + (i + 1), color: COLORS[i % 8], vol: 0.8, pan: 0, mute: false, solo: false, arm: i === 0, clips: [], fx: { ...defaultFx(), gate: myGate() ?? { on: true, th: -50 } }, auto: { vol: [], pan: [] }, autoRead: true, autoWrite: null, show: null });
export const newProject = () => ({ name: 'Mon morceau', bpm: 100, beats: 4, click: true, countIn: true, monitor: true, snap: true, master: 0.9, reverb: 'hall-bal', loop: { on: false, a: 0, b: 16 }, buses: { rev: { ret: 1, mute: false }, dly: { div: 0.75, fb: 0.35, ret: 0.8, mute: false } }, mastering: { ...MASTER_PRESETS.off, preset: 'off' }, tracks: Array.from({ length: 8 }, (_, i) => newTrack(i)) });

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('multipiste', 1); // ancien nom de l'app : ne pas le changer, les morceaux y sont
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
export const kvGet = (k) => get('kv', k).catch(() => null);
export const kvPut = (k, v) => put('kv', k, v);

// liste des morceaux : [{ id, name, updated }]
// Lecture, changement et écriture se font dans UNE seule transaction : deux sauvegardes en même temps
// (ou deux fenêtres ouvertes) ne peuvent plus s'effacer l'une l'autre.
async function editSongs(change) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('kv', 'readwrite'); const s = t.objectStore('kv');
    let out = [];
    const r = s.get('songs');
    r.onsuccess = () => { out = r.result ?? []; const n = change(out, s); if (n) { out = n; s.put(out, 'songs'); } };
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
let repaired = null;
export async function listSongs() {
  await (repaired ??= repairSongs().catch(() => { repaired = null; }));
  return (await get('kv', 'songs').catch(() => null)) ?? [];
}
// une fois par ouverture : reprend l'ancien morceau unique, et remet dans la liste les morceaux qui en avaient disparu
async function repairSongs() {
  if (!(await get('kv', 'songs'))) {
    const old = await get('kv', 'project').catch(() => null);
    const id = old?.id ?? songId();
    await editSongs((list, s) => { if (!old || list.length) return list; s.put({ ...old, id }, 'project:' + id); return [{ id, name: old.name || 'Mon morceau', updated: Date.now() }]; });
  }
  const keys = await tx('kv', 'readonly', (s) => s.getAllKeys());
  const known = new Set((await get('kv', 'songs') ?? []).map((x) => x.id));
  for (const k of keys) {
    if (typeof k !== 'string' || !k.startsWith('project:') || known.has(k.slice(8))) continue;
    const p = await get('kv', k);
    const id = k.slice(8);
    if (p?.tracks) await editSongs((list) => (list.some((x) => x.id === id) ? null : [...list, { id, name: p.name || 'Sans titre', updated: Date.now() }]));
  }
}

// réglages (sans le son) : rapide, appelé à chaque changement ; renvoie false si l'enregistrement échoue
export async function saveMeta(p) {
  try {
    const meta = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map(({ buffer, ...rest }) => rest) })) };
    await editSongs((list, s) => {
      s.put(meta, 'project:' + p.id);
      const e = { id: p.id, name: p.name || 'Sans titre', updated: Date.now() };
      return list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? e : x)) : [e, ...list];
    });
    return true;
  } catch { return false; }
}
// son d'une prise : une seule fois, à l'enregistrement ; renvoie false si l'enregistrement échoue
export const saveAudio = (id, buffer) => tx('audio', 'readwrite', (s) => s.put({
  sr: buffer.sampleRate, data: buffer.getChannelData(0), ...(buffer.numberOfChannels > 1 ? { data2: buffer.getChannelData(1) } : {}),
}, id)).then(() => true, () => false);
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

// morceau vide (à l'ouverture de l'app ou avec « Nouveau morceau »), avec un nom pas encore utilisé
export function blankProject(list) {
  const used = new Set(list.map((x) => x.name));
  let name = 'Mon morceau';
  for (let i = 2; used.has(name); i++) name = 'Mon morceau ' + i;
  return freshProject(name);
}
// empreinte du contenu d'un morceau, sans les réglages de confort (clic, boucle, armement…) :
// sert à savoir si le morceau vide de départ a été travaillé
export function contentKey(p) {
  const { click, countIn, monitor, snap, loop, tracks, ...rest } = p;
  return JSON.stringify({ ...rest, tracks: tracks.map(({ arm, show, autoWrite, autoRead, clips, ...t }) => ({ ...t, clips: clips.map((c) => c.id) })) });
}

// complète un projet lu (anciennes versions) et recharge le son de ses prises
async function hydrate(meta, audioOf) {
  const c = ctx();
  const bufs = new Map();
  for (const t of meta.tracks) for (const q of t.pads ?? []) if (q && !samples.has(q.aid)) { const a = await audioOf(q.aid); if (a) samples.set(q.aid, toBuffer(c, a)); }
  for (const t of meta.tracks) {
    t.fx = { ...defaultFx(), ...t.fx };
    t.auto = { vol: [], pan: [], ...t.auto };
    if (t.autoRead == null) t.autoRead = true;
    const clips = [];
    for (const cl of t.clips) {
      if (cl.hits) { clips.push(cl); continue; } // prise de pads : son refait juste après, à partir des frappes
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
    Object.assign(t, freshen(t));
  }
  const base = newProject();
  // anciens morceaux : mastering « Aucun » avec des potards qui n'étaient pas à zéro
  if (meta.mastering?.preset === 'off' && !meta.mastering.on) meta.mastering = base.mastering;
  return { ...base, ...meta, buses: { ...base.buses, ...meta.buses }, mastering: { ...base.mastering, ...meta.mastering }, loop: { ...base.loop, ...meta.loop } };
}

// ouvre un morceau de la liste
export async function loadProject(id) {
  try {
    const meta = await get('kv', 'project:' + id);
    if (!meta) return null;
    return await hydrate({ ...meta, id }, (aid) => get('audio', aid));
  } catch { return null; }
}

export async function deleteSong(id) {
  const meta = await get('kv', 'project:' + id).catch(() => null);
  if (meta) for (const t of meta.tracks) for (const cl of t.clips) await deleteAudio(cl.aid ?? cl.id);
  if (meta) for (const t of meta.tracks) for (const q of t.pads ?? []) if (q) { samples.delete(q.aid); await deleteAudio(q.aid); }
  return editSongs((list, s) => { s.delete('project:' + id); return list.filter((x) => x.id !== id); });
}

// ---------- Fichier .sikos, avant .multipiste (projet complet : réglages + son des prises) ----------
// format : « MPST1 », longueur du JSON (4 octets), JSON, puis le son de chaque prise en 16 bits
export function projectToFile(p) {
  const audio = new Map();
  for (const t of p.tracks) for (const cl of t.clips) if (cl.buffer && !cl.hits && !audio.has(cl.aid)) audio.set(cl.aid, cl.buffer);
  for (const t of p.tracks) for (const q of t.pads ?? []) if (q && samples.has(q.aid)) audio.set(q.aid, samples.get(q.aid));
  const list = []; let off = 0;
  for (const [aid, b] of audio) { const ch = Math.min(2, b.numberOfChannels); let g = 1; for (let k = 0; k < ch; k++) for (const v of b.getChannelData(k)) { const a = Math.abs(v); if (a > g) g = a; } list.push({ aid, sr: b.sampleRate, n: b.length, ch, off, g }); off += b.length * 2 * ch; }
  const meta = { app: 'multipiste', v: 1, audio: list, project: { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map(({ buffer, ...rest }) => rest) })) } };
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(9 + json.length + off);
  out.set(new TextEncoder().encode('MPST1'), 0);
  new DataView(out.buffer).setUint32(5, json.length, true);
  out.set(json, 9);
  const dv = new DataView(out.buffer, 9 + json.length);
  for (const { aid, n, ch, off: o, g } of list) {
    for (let k = 0; k < ch; k++) {
      const d = audio.get(aid).getChannelData(k); const base = o + k * n * 2;
      for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, d[i] / g)); dv.setInt16(base + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
    }
  }
  return new Blob([out], { type: 'application/octet-stream' });
}

// ouvre un fichier .sikos (ou un ancien .multipiste) : il devient un nouveau morceau de la liste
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
      for (let i = 0; i < a.n; i++) data[i] = (dv.getInt16(i * 2, true) / 0x8000) * (a.g ?? 1);
      chans.push(data);
    }
    await put('audio', nid, { sr: a.sr, data: chans[0], ...(chans[1] ? { data2: chans[1] } : {}) });
  }
  const pr = meta.project;
  for (const t of pr.tracks) {
    t.clips = t.clips.map((cl) => (cl.hits ? cl : { ...cl, aid: remap.get(cl.aid ?? cl.id) }));
    if (t.pads) t.pads = t.pads.map((q) => (q && remap.has(q.aid) ? { ...q, aid: remap.get(q.aid) } : null));
  }
  const q = await hydrate({ ...pr, id }, (aid) => get('audio', aid));
  await saveMeta(q);
  return q;
}

// ---------- Kits de pads gardés pour tous les morceaux ----------
// chaque kit garde sa propre copie des sons : effacer un morceau ne l'abîme pas
const pcm = (b) => ({ sr: b.sampleRate, data: b.getChannelData(0), ...(b.numberOfChannels > 1 ? { data2: b.getChannelData(1) } : {}) });
export const listKits = async () => (await kvGet('kits')) ?? [];
export async function saveKit(name, pads) {
  const list = await listKits(); const id = list.find((k) => k.name === name)?.id ?? songId();
  await kvPut('kit:' + id, pads.map((q) => (q && samples.has(q.aid) ? { ...q, audio: pcm(samples.get(q.aid)) } : null)));
  await kvPut('kits', [...list.filter((k) => k.id !== id), { id, name }].sort((a, b) => a.name.localeCompare(b.name)));
}
export async function loadKit(id) {
  const kit = await kvGet('kit:' + id); if (!kit) return null;
  const out = [];
  for (const q of kit) {
    if (!q) { out.push(null); continue; }
    const { audio, ...rest } = q; const aid = 'k' + songId();
    samples.set(aid, toBuffer(ctx(), audio)); await put('audio', aid, audio);
    out.push({ ...rest, aid });
  }
  return out;
}
export async function deleteKit(id) {
  await tx('kv', 'readwrite', (s) => s.delete('kit:' + id));
  await kvPut('kits', (await listKits()).filter((k) => k.id !== id));
}
