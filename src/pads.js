// Pads : samples chargés, frappes enregistrées, et fabrication du son d'une prise à partir de ses frappes.
// Une frappe = [temps (s), pad 0 à 15, force 0 à 1, temps joué avant recalage]
import { PAD0, cutHz, padGain, padSig, NEUTRAL, cutBy, shape, mix } from './padcore.js';

export { PAD0, cutHz, padGain, cutBy };
export const samples = new Map(); // id du son → AudioBuffer
export const emptyPads = () => Array(16).fill(null); // pad = { aid, name, ...réglages ci-dessous }
// couleur de chaque pad, selon sa place (pad 1 en bas à gauche)
export const PAD_COLORS = ['#f0705a', '#b3703a', '#ae9340', '#a3a146', '#8fa845', '#58ac54', '#469f73', '#48a6ad', '#4696bb', '#4e80c8', '#6470d2', '#7f66d2', '#9a6ed2', '#b263c2', '#c2568f', '#c25c69'];

export const padHeard = (pads, i) => !!pads?.[i] && samples.has(pads[i].aid) && (pads.some((q) => q?.solo) ? !!pads[i].solo : !pads[i].mute);

const toBuf = (ch, sr) => { const b = new AudioBuffer({ length: ch[0].length, sampleRate: sr, numberOfChannels: ch.length }); ch.forEach((d, i) => b.copyToChannel(d, i)); return b; };
const chansOf = (b) => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
// son d'un pad avec ses réglages, calculé une fois puis gardé : le coup joué en direct et la prise enregistrée sont exactement pareils
const voiced = new Map(); // id du son → { sig, buf }
export const forget = (aid) => { samples.delete(aid); voiced.delete(aid); if (sent.delete(aid)) gone.push(aid); };
export function voice(q, heat = 0) {
  const b = samples.get(q.aid); if (!b) return null;
  const sig = padSig(q, heat); if (sig === NEUTRAL) return b;
  const old = voiced.get(q.aid); if (old?.sig === sig) return old.buf;
  const buf = toBuf(shape(chansOf(b), b.sampleRate, q, heat), b.sampleRate);
  voiced.set(q.aid, { sig, buf });
  return buf;
}
// pour frapper sans jamais attendre : si le réglage vient de bouger, le son d'il y a un instant
export function voiceNow(q, heat = 0) {
  const b = samples.get(q.aid); if (!b) return null;
  return padSig(q, heat) === NEUTRAL ? b : (voiced.get(q.aid)?.buf ?? (worker ? b : voice(q, heat)));
}

// ---------- Familles de sons, d'après le nom du fichier ----------
const has = (...w) => new RegExp('(^|[^a-z])(' + w.join('|') + ')([^a-z]|$)', 'i');
export const FAMILIES = [
  ['Boucles', '#8f7bff', /loop|fill|break|groove/i],
  ['Kick', '#ff5b3a', /kick|bass ?drum/i, has('bd', 'kik')],
  ['Caisse claire', '#f2b233', /snare|rim/i, has('sd', 'snr')],
  ['Clap', '#e05bd6', /clap|snap/i, has('clp')],
  ['Charley', '#33c7b4', /hi-?hat|hats?([^a-z]|$)/i, has('hh', 'oh', 'ch', 'ohh', 'chh')],
  ['Cymbale', '#e9e36a', /cymb|crash|splash|ride([^a-z]|$)/i],
  ['Tom', '#3fa2ff', /(^|[^a-z])toms?([^a-z]|$)/i],
  ['Perc', '#7bd35a', /perc|shaker|conga|bongo|tamb|cowbell|clave|block/i],
  ['Voix', '#c9c2b8', /vocal|vox|voice|voix/i],
];
export const familyOf = (name) => FAMILIES.find(([, , ...re]) => re.some((r) => r.test(name)))?.[0] ?? 'Autres';
export const familyColor = (name) => FAMILIES.find(([n]) => n === familyOf(name))?.[1] ?? '#9aa0a8';
export const isHat = (name) => familyOf(name) === 'Charley';
// « Kick-AM Kick 01.WAV » → « AM Kick 01 »
export const cleanName = (file) => { const n = file.replace(/\.\w{2,4}$/, ''); const m = n.match(/^([A-Za-z]+)-(.*\1.*)$/i); return (m ? m[2] : n).trim(); };
export const isAudio = (name) => /\.(wav|mp3|flac|ogg|m4a|aac)$/i.test(name) && !name.startsWith('.');

// ---------- Recalage sur la grille ----------
export const QUANT = [['0', 'Non'], ['8', '1/8'], ['16', '1/16'], ['24', '1/16 triolet'], ['32', '1/32']];
// durée d'un pas en secondes ; en /8, le temps est une croche
export const stepOf = (p, q) => (+q ? ((60 / p.bpm) * ((p.unit ?? (p.beats === 6 ? 8 : 4)) === 8 ? 8 : 4)) / +q : 0);
// swing (0 à 1) : un pas sur deux arrive un peu en retard
// bar = durée d'une mesure : les pas se comptent à partir de son début (5/8, 7/8… ont un nombre impair de pas)
export const snapTo = (x, step, swing = 0, bar = 0) => {
  const from = bar ? Math.floor((x + step / 2) / bar + 1e-6) * bar : 0; const k = Math.round((x - from) / step);
  return from + (k + (k & 1 ? swing * 0.4 : 0)) * step;
};
// bouton « Caler » : met les frappes de la prise (ou seulement celles choisies) sur la grille ; sans grille (step 0), comme elles ont été jouées
export const tidyHits = (c, step, swing, bar, only) => {
  const off = c.offset || 0; const base = c.start - off; const end = off + c.len;
  return dedupe(c.hits.map((h) => {
    const [t, pad, v, raw = t] = h; if ((only && !only.has(h)) || t < off - 0.001 || t >= end - 0.001) return h;
    return [Math.min(end - 0.002, Math.max(off, step ? snapTo(base + t, step, swing, bar) - base : raw)), pad, v, raw];
  }));
};
// le swing change : seules les frappes posées sur la grille suivent, les autres ne bougent pas
export const reswing = (c, step, from, to, bar) => {
  const base = c.start - (c.offset || 0);
  return c.hits.map((h) => { const x = base + h[0]; const y = snapTo(x, step, to, bar); return Math.abs(snapTo(x, step, from, bar) - x) > 0.002 || Math.abs(y - x) < 1e-9 ? h : [Math.max(0, y - base), h[1], h[2], h[3]]; });
};
// le tempo change : les prises de pads gardent leur place dans les mesures (k = ancien tempo / nouveau)
export const stretch = (t, k) => (t.clips.some((c) => c.hits) ? { ...t, clips: t.clips.map((c) => (c.hits ? { ...c, start: c.start * k, offset: (c.offset || 0) * k, len: c.len * k, dur: c.dur * k, hits: c.hits.map(([x, i, v, raw = x]) => [x * k, i, v, raw * k]) } : c)) } : t);
// deux frappes du même pad au même instant : on garde la plus forte
export function dedupe(hits) {
  const out = [];
  for (const h of [...hits].sort((a, b) => a[0] - b[0])) {
    const i = out.findLastIndex((x) => x[1] === h[1]);
    if (i >= 0 && h[0] - out[i][0] < 0.008) { if (h[2] > out[i][2]) out[i] = h; } else out.push(h);
  }
  return out;
}

// ---------- Son d'une prise ----------
const baked = new WeakMap(); // frappes → { sig, buf }
const madeFrom = new WeakMap(); // buf → { hits, sig }
const sigOf = (t, dur) => dur + '|' + (t.pads ?? []).map((q, i) => (padHeard(t.pads, i) ? [q.aid, q.gain ?? 0.8, +!!q.choke, padSig(q, t.heat ?? 0)].join() : '')).join(';');
const rateNow = () => samples.values().next().value?.sampleRate ?? 48000;

// t = la piste (ses pads, sa chaleur) ; dur = durée de la prise
export function bake(hits, t, dur, sig = sigOf(t, dur)) {
  const old = baked.get(hits);
  if (old?.sig === sig) return old.buf;
  const sr = rateNow();
  const sound = (i) => { if (!padHeard(t.pads, i)) return null; const b = voice(t.pads[i], t.heat ?? 0); return { ch: chansOf(b), sr: b.sampleRate }; };
  return keepMix(hits, sig, toBuf(mix(hits, t.pads, sound, dur, sr), sr));
}
const keepMix = (hits, sig, buf) => { baked.set(hits, { sig, buf }); madeFrom.set(buf, { hits, sig }); return buf; };
const staleClip = (c, t) => { if (!c.hits) return false; const m = madeFrom.get(c.buffer); return !m || m.hits !== c.hits || m.sig !== sigOf(t, c.dur); };
export const stale = (t) => t.clips.some((c) => staleClip(c, t));
// refait le son des prises dont les frappes ou les samples ont changé (rev : pour que la lecture en cours le prenne)
export const freshen = (t) => (stale(t) ? { ...t, clips: t.clips.map((c) => (staleClip(c, t) ? { ...c, buffer: bake(c.hits, t, c.dur), rev: (c.rev ?? 0) + 1 } : c)) } : t);

// ---------- Son refait pendant qu'on tourne un potard ----------
let worker = null; let busy = false; let again = null; let waiting = [];
const sent = new Set(); const gone = []; // sons déjà donnés au Worker ; sons à lui faire oublier
try { worker = new Worker(new URL('./padworker.js', import.meta.url), { type: 'module' }); worker.onmessage = got; worker.onerror = broken; } catch { worker = null; }
// sans Worker, tout est refait sur place, comme avant
function broken() { worker = null; busy = false; if (again) { const [tracks, done] = again; again = null; refresh(tracks, done); } }
const voiceOld = (t) => (t.pads ?? []).some((q) => { if (!q || !samples.has(q.aid)) return false; const s = padSig(q, t.heat ?? 0); return s !== NEUTRAL && voiced.get(q.aid)?.sig !== s; });
// refait ce qui a changé, puis appelle done(fresh) : fresh(piste) = la piste avec ses nouveaux sons.
// Un seul calcul à la fois ; si ça bouge encore pendant ce temps, on repart du dernier réglage.
export function refresh(tracks, done) {
  const todo = tracks.filter((t) => t.kind === 'pads' && (voiceOld(t) || stale(t)));
  if (busy) { again = [tracks, done]; return; }
  if (!todo.length) return;
  if (!worker) { for (const t of todo) for (const q of t.pads) if (q) voice(q, t.heat ?? 0); done(freshen); return; }
  busy = true; waiting = []; waiting.done = done;
  const add = [];
  for (const t of todo) for (const q of t.pads) if (q && samples.has(q.aid) && !sent.has(q.aid)) { const b = samples.get(q.aid); sent.add(q.aid); add.push([q.aid, { ch: chansOf(b), sr: b.sampleRate }]); }
  worker.postMessage({ add, drop: gone.splice(0), sr: rateNow(), tracks: todo.map((t) => ({
    pads: t.pads, heat: t.heat ?? 0, heard: t.pads.map((_, i) => padHeard(t.pads, i)),
    clips: t.clips.filter((c) => staleClip(c, t)).map((c) => ({ key: waiting.push(c.hits) - 1, sig: sigOf(t, c.dur), hits: c.hits, dur: c.dur })),
  })) });
}
function got({ data: { voices, mixes } }) {
  const { done } = waiting; const made = new Map();
  for (const v of voices) if (samples.has(v.aid)) voiced.set(v.aid, { sig: v.sig, buf: toBuf(v.ch, v.sr) });
  for (const m of mixes) made.set(waiting[m.key], keepMix(waiting[m.key], m.sig, toBuf(m.ch, rateNow())));
  busy = false;
  // même si le potard a encore bougé, on prend ce son : le suivant est déjà en route
  done((t) => (t.clips.some((c) => made.has(c.hits)) ? { ...t, clips: t.clips.map((c) => (made.has(c.hits) && made.get(c.hits) !== c.buffer ? { ...c, buffer: made.get(c.hits), rev: (c.rev ?? 0) + 1 } : c)) } : t));
  if (again && !busy) { const [tracks, d] = again; again = null; refresh(tracks, d); }
}

// ---------- Prises ----------
export const hitClip = (id, start, len, hits) => ({ id, aid: id, start, offset: 0, len, dur: len, gain: 1, fin: 0, fout: 0, hits });
// comme sur un MPC : ce qu'on joue par-dessus une prise de pads s'ajoute dedans
export function mergeTake(clips, take) {
  const end = take.start + take.len;
  const on = clips.filter((c) => c.hits && c.start < end - 0.01 && c.start + c.len > take.start + 0.01);
  const a = Math.min(take.start, ...on.map((c) => c.start)); const b = Math.max(end, ...on.map((c) => c.start + c.len));
  const move = (hits, by, g = 1) => hits.map(([t, i, v, raw = t]) => [Math.max(0, t + by), i, Math.min(1, v * g), raw + by]);
  const hits = on.flatMap((c) => move(c.hits.filter(([t]) => t >= c.offset - 0.001 && t < c.offset + c.len - 0.001), c.start - c.offset - a, (c.gain ?? 1) ** (1 / 1.5)));
  return [...clips.filter((c) => !on.includes(c)), hitClip(take.id, a, b - a, dedupe([...hits, ...move(take.hits, take.start - a)]))];
}
