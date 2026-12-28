// Refait le son des pads à côté : pendant ce temps, l'écran, les frappes et la lecture n'attendent pas
import { shape, mix, padSig, NEUTRAL } from './padcore.js';

const samples = new Map(); // id du son → { ch, sr }
const shaped = new Map(); // id du son → { sig, ch }
onmessage = ({ data: { add, drop, sr, tracks } }) => {
  for (const [aid, s] of add) samples.set(aid, s);
  for (const aid of drop) { samples.delete(aid); shaped.delete(aid); }
  const voices = []; const mixes = [];
  for (const { pads, heat, heard, clips } of tracks) {
    const sound = (q) => {
      const s = samples.get(q.aid); if (!s) return null;
      const sig = padSig(q, heat); if (sig === NEUTRAL) return s;
      let v = shaped.get(q.aid);
      if (v?.sig !== sig) { v = { sig, ch: shape(s.ch, s.sr, q, heat) }; shaped.set(q.aid, v); voices.push({ aid: q.aid, sig, sr: s.sr, ch: v.ch.map((x) => x.slice()) }); }
      return { ch: v.ch, sr: s.sr };
    };
    for (const q of pads) if (q) sound(q);
    for (const c of clips) mixes.push({ key: c.key, sig: c.sig, ch: mix(c.hits, pads, (i) => (heard[i] ? sound(pads[i]) : null), c.dur, sr) });
  }
  postMessage({ voices, mixes }, [...voices, ...mixes].flatMap((x) => x.ch.map((y) => y.buffer)));
};
