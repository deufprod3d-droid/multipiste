// Calcul du son des pads, sans rien du navigateur : le même code sert dans l'app et dans le Worker (padworker.js)
export const PAD0 = { gain: 0.8, pan: 0, semi: 0, cents: 0, start: 0, att: 0, hold: 1, decay: 0.3, hp: 0, lp: 1, choke: false, mute: false, solo: false };
export const cutHz = { hp: (x) => 20 * 100 ** x, lp: (x) => 200 * 100 ** x };
export const padGain = (pad, v) => (pad.gain ?? 0.8) * v ** 1.5;
export const padSig = (q0, heat) => { const q = { ...PAD0, ...q0 }; return [q.start, q.att, q.hold, q.decay, q.semi, q.cents, q.pan, q.hp, q.lp, heat].join(); };
export const NEUTRAL = padSig(PAD0, 0);
// pads qui se taisent quand on frappe le pad i : lui-même, et les autres charleys s'il en est un
export const cutBy = (pads, i) => pads.flatMap((q, j) => (q && (j === i || (pads[i]?.choke && q.choke)) ? [j] : []));

// son d'un pad avec ses réglages : début, hauteur, filtres, chaleur, enveloppe, panoramique
export function shape(chans, sr, q0, heat) {
  const q = { ...PAD0, ...q0 }; const size = chans[0].length;
  const rate = 2 ** ((q.semi + q.cents / 100) / 12); const from = Math.floor(q.start * 0.95 * size);
  let n = Math.max(1, Math.floor((size - from) / rate)); const full = n;
  const att = Math.round(q.att * sr); const held = q.hold >= 0.999 ? Infinity : att + Math.round(q.hold * full);
  if (held < Infinity) n = Math.min(n, held + Math.ceil(q.decay * 5 * sr));
  const biquad = (hz, high) => { // filtre du 2e ordre, sans bosse
    const w = 2 * Math.PI * Math.min(0.45, hz / sr); const c = Math.cos(w); const al = Math.sin(w) / Math.SQRT2; const a0 = 1 + al; const k = high ? (1 + c) / 2 : (1 - c) / 2;
    return [k / a0, ((high ? -2 : 2) * k) / a0, k / a0, (-2 * c) / a0, (1 - al) / a0];
  };
  const fs = [q.hp > 0.001 && biquad(cutHz.hp(q.hp), true), q.lp < 0.999 && biquad(cutHz.lp(q.lp), false)].filter(Boolean);
  const drive = 1 + heat * 7; const make = 1 / Math.tanh(drive) ** 0.8;
  return [0, 1].map((ch) => {
    const d = chans[Math.min(ch, chans.length - 1)]; const o = new Float32Array(n);
    for (let i = 0; i < n; i++) { const y = from + i * rate; const k = y | 0; o[i] = rate === 1 ? d[k] : d[k] + ((d[k + 1] ?? 0) - d[k]) * (y - k); }
    for (const [b0, b1, b2, a1, a2] of fs) { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < n; i++) { const x = o[i]; const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; o[i] = y; } }
    if (heat > 0.001) for (let i = 0; i < n; i++) o[i] = o[i] * (1 - heat) + Math.tanh(o[i] * drive) * make * heat * 0.6;
    const side = ch ? Math.min(1, 1 + q.pan) : Math.min(1, 1 - q.pan); const k = Math.exp(-1 / (Math.max(0.005, q.decay) * sr)); let e = 1;
    for (let i = 0; i < n; i++) { if (i >= held) e *= k; o[i] *= side * (i < att ? i / att : 1) * e; }
    return o;
  });
}

// son d'une prise : toutes ses frappes posées à leur place. sound(i) = { ch, sr } du pad i, ou null s'il ne s'entend pas
export function mix(hits, pads, sound, dur, sr) {
  const got = new Map(); const of = (i) => { if (!got.has(i)) got.set(i, sound(i)); return got.get(i); };
  const list = [...hits].filter(([, i]) => of(i)).sort((a, b) => a[0] - b[0]);
  // chaque frappe sonne jusqu'à la fin du sample, ou jusqu'à la frappe qui la coupe
  const notes = list.map(([at, i, v], k) => {
    const b = of(i); let len = b.ch[0].length / b.sr; let cut = false;
    for (let j = k + 1; j < list.length && list[j][0] < at + len; j++) if (cutBy(pads, list[j][1]).includes(i)) { len = list[j][0] - at; cut = true; break; }
    return { t: at, b, step: b.sr / sr, g: padGain(pads[i], v), len: len + (cut ? 0.005 : 0), cut };
  });
  const n = Math.max(1, Math.ceil(Math.max(dur, ...notes.map((x) => x.t + x.len)) * sr)); const fade = Math.round(sr * 0.005);
  return [0, 1].map((ch) => {
    const out = new Float32Array(n);
    for (const x of notes) {
      const d = x.b.ch[Math.min(ch, x.b.ch.length - 1)];
      const at = Math.round(x.t * sr); const m = Math.min(n - at, Math.floor(x.len * sr));
      for (let i = 0; i < m; i++) {
        const y = i * x.step; const k = y | 0; if (k >= d.length) break;
        const s = x.step === 1 ? d[k] : d[k] + ((d[k + 1] ?? 0) - d[k]) * (y - k);
        out[at + i] += s * x.g * (x.cut && m - i < fade ? (m - i) / fade : 1);
      }
    }
    return out;
  });
}
