// Moteur audio de SiK.os : entrée guitare, 8 pistes avec effets, transport, métronome, export.
import { createAmp, cabIRWanted } from './fx/amps.js';
import { REV } from './fx/reverbs.js';
import { voiceNow as padSound, padHeard, padGain, cutBy, bake, dedupe, snapTo } from './pads.js';

let C = null;
let N = null; // nœuds globaux
const chains = new Map(); // id de piste → chaîne d'effets
// en direct : réglage adouci, sans clic ; dans un export (hors ligne) : valeur exacte dès le début
const smooth = (p, v, c, tau = 0.02) => (c instanceof OfflineAudioContext ? p.setValueAtTime(v, 0) : p.setTargetAtTime(v, c.currentTime, tau));

export function ctx() {
  if (!C) C = new AudioContext({ latencyHint: 'interactive' });
  return C;
}

// ---------- Enregistreur (AudioWorklet) ----------
const WORKLET = `
class Cap extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.start = 0; this.parts = []; this.len = 0;
    this.port.onmessage = (e) => {
      if (e.data.start != null) { this.on = true; this.start = e.data.start; this.parts = []; this.len = 0; }
      if (e.data.stop) { this.on = false;
        const nc = this.parts.reduce((m, p) => Math.max(m, p.length), 1);
        const outs = Array.from({ length: nc }, () => new Float32Array(this.len));
        let o = 0;
        for (const p of this.parts) { for (let ch = 0; ch < nc; ch++) outs[ch].set(p[Math.min(ch, p.length - 1)], o); o += p[0].length; }
        this.parts = []; this.port.postMessage(outs, outs.map((x) => x.buffer)); }
    };
  }
  process(inputs) {
    const inp = inputs[0];
    if (this.on && inp && inp[0]) {
      const skip = Math.max(0, this.start - currentFrame);
      if (skip < inp[0].length) { this.parts.push(inp.map((ch) => ch.slice(skip))); this.len += inp[0].length - skip; }
    }
    return true;
  }
}
registerProcessor('cap', Cap);
// Anti-souffle : écoute la guitare directe (entrée 2 du nœud), avant les pédales, et agit après elles.
// Sous le seuil il ferme ; juste au-dessus il adoucit les aigus, là où le souffle s'entend le plus.
class Gate extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const s = o.processorOptions || {};
    this.on = !!s.on; this.th = Math.pow(10, (s.db ?? -50) / 20);
    this.env = 0; this.g = 1; this.open = false; this.hold = 0; this.k = 1; this.lp = [0, 0, 0, 0];
    this.port.onmessage = (e) => {
      if ('on' in e.data) this.on = e.data.on;
      if ('db' in e.data) this.th = Math.pow(10, e.data.db / 20);
    };
  }
  process(inputs, outputs) {
    const ins = inputs[0], outs = outputs[0];
    if (!ins || !ins[0] || !outs[0]) return true;
    const key = inputs[1] && inputs[1][0] ? inputs[1] : ins;
    const att = 1 - Math.exp(-1 / (sampleRate * 0.0005));
    const rel = 1 - Math.exp(-1 / (sampleRate * 0.06));
    const up = 1 - Math.exp(-1 / (sampleRate * 0.001));
    const down = 1 - Math.exp(-1 / (sampleRate * 0.035));
    const th = this.th;
    for (let i = 0; i < ins[0].length; i++) {
      let a = 0;
      for (let ch = 0; ch < key.length; ch++) a = Math.max(a, Math.abs(key[ch][i]));
      this.env += (a > this.env ? att : rel) * (a - this.env);
      const r = this.env / th;
      if (r > 1) { this.open = true; this.hold = sampleRate * 0.05; }
      else if (r < 0.56 && --this.hold <= 0) this.open = false;
      let target = 1;
      if (this.on && !this.open) { target = Math.min(1, r * r * r * r); if (target < 0.0005) target = 0; }
      this.g += (target > this.g ? up : down) * (target - this.g);
      if (i % 16 === 0) this.k = this.on ? Math.pow(0.33, 1 - Math.max(0, Math.min(1, 20 * Math.log10(r + 1e-9) / 24))) : 1;
      for (let ch = 0; ch < outs.length; ch++) {
        const x = ins[Math.min(ch, ins.length - 1)][i], j = (ch & 1) * 2;
        this.lp[j] += this.k * (x - this.lp[j]);
        this.lp[j + 1] += this.k * (this.lp[j] - this.lp[j + 1]);
        outs[ch][i] = this.lp[j + 1] * this.g;
      }
    }
    return true;
  }
}
registerProcessor('gate-proc', Gate);
class Pitch extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.N = 1 << 15;
    this.buf = new Float32Array(this.N);
    this.w = 0;
    this.ph = 0;
    this.ratio = Math.pow(2, ((o.processorOptions || {}).semi ?? -12) / 12);
    this.win = Math.round(sampleRate * 0.05);
    this.port.onmessage = (e) => { if ('semi' in e.data) this.ratio = Math.pow(2, e.data.semi / 12); };
  }
  read(d) {
    const N = this.N;
    let pos = this.w - d;
    while (pos < 0) pos += N;
    const i = Math.floor(pos);
    const f = pos - i;
    return this.buf[i % N] * (1 - f) + this.buf[(i + 1) % N] * f;
  }
  process(inputs, outputs) {
    const inp = inputs[0][0], out = outputs[0][0];
    if (!out) return true;
    const W = this.win, step = (1 - this.ratio) / W;
    for (let i = 0; i < out.length; i++) {
      this.buf[this.w] = inp ? inp[i] : 0;
      let p1 = this.ph, p2 = p1 + 0.5;
      if (p2 >= 1) p2 -= 1;
      const y = this.read(p1 * W + 2) * Math.sin(Math.PI * p1) + this.read(p2 * W + 2) * Math.sin(Math.PI * p2);
      out[i] = y;
      this.ph += step;
      if (this.ph >= 1) this.ph -= 1;
      if (this.ph < 0) this.ph += 1;
      this.w = (this.w + 1) % this.N;
    }
    return true;
  }
}
registerProcessor('pitch-proc', Pitch);
`;

// charge les processeurs (enregistrement, noise gate, whammy) dans un contexte audio
async function addWorklets(c) {
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await c.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    c.__wk = true;
  } catch { c.__wk = false; }
  return c.__wk;
}

// ---------- Réverb ----------
function synthIR(c, seconds = 2.4) {
  const len = Math.floor(c.sampleRate * seconds);
  const b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
  return b;
}
const files = new Map();
function loadWav(path) {
  if (!files.has(path)) {
    files.set(path, fetch(new URL(path, document.baseURI)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((ab) => ctx().decodeAudioData(ab)).catch((e) => { files.delete(path); throw e; }));
  }
  return files.get(path);
}
export const loadCab = (key) => loadWav('ir/' + key + '.wav');
export const loadRev = (key) => (key === 'synth' ? Promise.resolve(synthIR(ctx())) : loadWav('rev/' + key + '.wav'));

// ---------- Chaîne d'une piste ----------
function driveCurve(amount) {
  const k = 1 + amount * 40; const n = 2048; const cv = new Float32Array(n); const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; cv[i] = Math.tanh(k * (x + 0.05 * x * x)) / norm; }
  return cv;
}
// étage avec bypass sans clic
function stage(c, first, last) {
  const input = c.createGain(); const output = c.createGain(); const dry = c.createGain(); const wet = c.createGain(); wet.gain.value = 0;
  input.connect(dry).connect(output); input.connect(first); last.connect(wet).connect(output);
  return { input, output, set(on) { smooth(dry.gain, on ? 0 : 1, c); smooth(wet.gain, on ? 1 : 0, c); } };
}

// compresseur → overdrive → ampli → phaser → chorus → delay → panoramique → volume → mute → sortie ;
// envoi réverb après le volume
function fuzzCurve(amount) {
  const k = 4 + amount * 120; const n = 2048; const cv = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; const y = Math.sign(x) * (1 - Math.exp(-k * Math.abs(x + 0.08 * x * x))); cv[i] = Math.max(-0.9, Math.min(1, y)); }
  return cv;
}
function distCurve(amount) {
  const k = 8 + amount * 160; const n = 2048; const cv = new Float32Array(n); const norm = Math.atan(k);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; cv[i] = Math.atan(k * (x + 0.03)) / norm; }
  return cv;
}
export const EQ_BANDS = [100, 200, 400, 800, 1600, 3200];
export const WHAMMY = [[-12, '−1 oct.'], [-5, '−4te'], [7, '+5te'], [12, '+1 oct.']];

function makeChain(c, dest, revBus, dlyBus, fx0 = {}) {
  const input = c.createGain();
  // wah : filtre passe-bande balayé (position, ou balancier automatique)
  const wBp = c.createBiquadFilter(); wBp.type = 'bandpass'; wBp.Q.value = 5; wBp.frequency.value = 800;
  const wMk = c.createGain(); wMk.gain.value = 3.2; wBp.connect(wMk);
  const wLfo = c.createOscillator(); const wDepth = c.createGain(); wDepth.gain.value = 0; wLfo.connect(wDepth).connect(wBp.frequency); wLfo.start();
  const wah = stage(c, wBp, wMk);
  // whammy (transposition)
  const whIn = c.createGain(); const whOut = c.createGain(); const whDry = c.createGain(); const whWet = c.createGain(); whWet.gain.value = 0;
  const pitch = c.__wk ? new AudioWorkletNode(c, 'pitch-proc', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { semi: fx0.whammy?.semi } }) : null;
  whIn.connect(whDry).connect(whOut);
  if (pitch) whIn.connect(pitch).connect(whWet).connect(whOut);
  // fuzz
  const fPre = c.createGain(); const fHp = c.createBiquadFilter(); fHp.type = 'highpass'; fHp.frequency.value = 120;
  const fSh = c.createWaveShaper(); fSh.oversample = '4x';
  const fTone = c.createBiquadFilter(); fTone.type = 'lowpass'; fTone.frequency.value = 3000;
  const fPost = c.createGain(); fPost.gain.value = 0.25;
  fPre.connect(fHp).connect(fSh).connect(fTone).connect(fPost);
  const fuzz = stage(c, fPre, fPost);
  let fuzzFor = -1;
  // distortion
  const xPre = c.createGain(); const xHp = c.createBiquadFilter(); xHp.type = 'highpass'; xHp.frequency.value = 300;
  const xSh = c.createWaveShaper(); xSh.oversample = '4x';
  const xMid = c.createBiquadFilter(); xMid.type = 'peaking'; xMid.frequency.value = 700; xMid.Q.value = 0.8; xMid.gain.value = -4;
  const xTone = c.createBiquadFilter(); xTone.type = 'lowpass'; xTone.frequency.value = 4000;
  const xPost = c.createGain(); xPost.gain.value = 0.22;
  xPre.connect(xHp).connect(xSh).connect(xMid).connect(xTone).connect(xPost);
  const dist = stage(c, xPre, xPost);
  let distFor = -1;
  // noise gate
  const gIn = c.createGain(); const gOut = c.createGain();
  const gateNode = c.__wk ? new AudioWorkletNode(c, 'gate-proc', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { on: fx0.gate?.on, db: fx0.gate?.th } }) : null;
  gIn.connect(gOut);
  if (gateNode) {
    gateNode.connect(gOut);
    const kHp = c.createBiquadFilter(); kHp.type = 'highpass'; kHp.frequency.value = 100; // un ronflement ne doit pas l'ouvrir
    input.connect(kHp).connect(gateNode, 0, 1);
  }
  let gateIn = false;
  // compresseur
  const cp = c.createDynamicsCompressor(); cp.ratio.value = 6; cp.attack.value = 0.005; cp.release.value = 0.2;
  const cpMk = c.createGain(); cpMk.gain.value = 1.6; cp.connect(cpMk);
  const comp = stage(c, cp, cpMk);
  // overdrive
  const dPre = c.createGain(); const dHp = c.createBiquadFilter(); dHp.type = 'highpass'; dHp.frequency.value = 450; dHp.Q.value = 0.6;
  const dSh = c.createWaveShaper(); dSh.oversample = '4x';
  const dTone = c.createBiquadFilter(); dTone.type = 'lowpass'; dTone.frequency.value = 5000;
  const dPost = c.createGain();
  dPre.connect(dHp).connect(dSh).connect(dTone).connect(dPost);
  const drive = stage(c, dPre, dPost);
  let curveFor = -1;
  input.connect(wah.input); wah.output.connect(comp.input); comp.output.connect(whIn); whOut.connect(fuzz.input); fuzz.output.connect(drive.input);
  drive.output.connect(dist.input); dist.output.connect(gIn);
  const ampIn = c.createGain();
  const dryIn = c.createGain();
  const amp = createAmp(c);
  const post = c.createGain();
  gOut.connect(ampIn).connect(amp.input); amp.output.connect(post);
  gOut.connect(dryIn).connect(post);
  // égaliseur 6 bandes (après l'ampli)
  const eq = EQ_BANDS.map((f) => { const b = c.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = 0; return b; });
  for (let i = 0; i < eq.length - 1; i++) eq[i].connect(eq[i + 1]);
  // phaser : 6 passe-tout balayés
  const phOut = c.createGain(); const phWet = c.createGain(); phWet.gain.value = 0;
  const phLfo = c.createOscillator(); const phDepth = c.createGain(); phDepth.gain.value = 700; phLfo.connect(phDepth); phLfo.start();
  const aps = Array.from({ length: 6 }, () => { const f = c.createBiquadFilter(); f.type = 'allpass'; f.frequency.value = 900; f.Q.value = 0.5; phDepth.connect(f.frequency); return f; });
  for (let i = 0; i < 5; i++) aps[i].connect(aps[i + 1]);
  const phFb = c.createGain(); phFb.gain.value = 0.35; aps[5].connect(phFb).connect(aps[0]);
  const ampOut = c.createGain();
  post.connect(eq[0]); eq[eq.length - 1].connect(ampOut);
  ampOut.connect(phOut); ampOut.connect(aps[0]); aps[5].connect(phWet).connect(phOut);
  // chorus
  const chOut = c.createGain();
  const chD = c.createDelay(0.05); chD.delayTime.value = 0.014;
  const chLfo = c.createOscillator(); const chDepth = c.createGain(); chDepth.gain.value = 0.003;
  chLfo.connect(chDepth).connect(chD.delayTime); chLfo.start();
  const chWet = c.createGain(); chWet.gain.value = 0;
  phOut.connect(chOut); phOut.connect(chD).connect(chWet).connect(chOut);
  // delay
  const dlOut = c.createGain();
  const dl = c.createDelay(2.5); const fb = c.createGain(); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4000;
  const dlWet = c.createGain(); dlWet.gain.value = 0;
  // trémolo : le volume ondule
  const trem = c.createGain();
  const tLfo = c.createOscillator(); const tDepth = c.createGain(); tDepth.gain.value = 0; tLfo.connect(tDepth).connect(trem.gain); tLfo.start();
  chOut.connect(trem);
  trem.connect(dlOut); trem.connect(dl); dl.connect(lp).connect(fb).connect(dl); lp.connect(dlWet).connect(dlOut);
  // sortie
  const pan = c.createStereoPanner();
  const fader = c.createGain();
  const mute = c.createGain();
  const send = c.createGain(); send.gain.value = 0;
  dlOut.connect(pan).connect(fader).connect(mute).connect(dest);
  mute.connect(send).connect(revBus);
  const dsend = c.createGain(); dsend.gain.value = 0;
  mute.connect(dsend).connect(dlyBus);
  const meter = c.createAnalyser(); meter.fftSize = 512; mute.connect(meter);
  let ampKey = null;
  let autoBusy = null;
  return {
    input, meter, fader, pan,
    // programme les courbes d'automation (temps du morceau → temps audio)
    automate(t, t0, pos0, now) {
      autoBusy = {};
      for (const [k, param, lo, hi] of [['vol', fader.gain, 0, 1.2], ['pan', pan.pan, -1, 1]]) {
        const pts = autoPoints(t, k);
        if (!pts) continue;
        autoBusy[k] = true;
        param.cancelScheduledValues(now);
        param.setValueAtTime(Math.min(hi, Math.max(lo, valueAt(pts, pos0))), t0);
        for (const [tt, vv] of pts) if (tt > pos0) param.linearRampToValueAtTime(vv, t0 + (tt - pos0));
      }
    },
    release(t) {
      autoBusy = null;
      const now = c.currentTime;
      for (const [param, v] of [[fader.gain, t.vol], [pan.pan, t.pan]]) { param.cancelScheduledValues(now); param.setTargetAtTime(v, now, 0.02); }
    },
    set(t, audible) {
      const f = t.fx;
      // wah
      const w = f.wah ?? { on: false, pos: 0.5, auto: 0 };
      wah.set(w.on);
      smooth(wBp.frequency, 350 * 2 ** (w.pos * 3.2), c);
      smooth(wDepth.gain, w.auto > 0.01 ? 300 + w.auto * 900 : 0, c);
      smooth(wLfo.frequency, 0.5 + (w.auto ?? 0) * 5, c);
      // whammy
      const wh = f.whammy ?? { on: false, semi: -12, mix: 0.5 };
      const whOn = wh.on && !!pitch;
      pitch?.port.postMessage({ semi: wh.semi });
      smooth(whDry.gain, whOn ? 1 - wh.mix : 1, c); smooth(whWet.gain, whOn ? wh.mix * 1.1 : 0, c);
      // fuzz et distortion
      const fz = f.fuzz ?? { on: false, gain: 0.6, tone: 0.5 };
      fuzz.set(fz.on);
      if (fz.gain !== fuzzFor) { fSh.curve = fuzzCurve(fz.gain); fuzzFor = fz.gain; }
      smooth(fTone.frequency, 1200 + fz.tone * 6000, c);
      const ds = f.dist ?? { on: false, gain: 0.5, tone: 0.5 };
      dist.set(ds.on);
      if (ds.gain !== distFor) { xSh.curve = distCurve(ds.gain); distFor = ds.gain; }
      smooth(xTone.frequency, 1800 + ds.tone * 7000, c);
      // noise gate
      const gt = f.gate ?? { on: false, th: -50 };
      gateNode?.port.postMessage({ on: gt.on, db: gt.th });
      if (gateNode && gt.on !== gateIn) {
        try { if (gt.on) { gIn.disconnect(gOut); gIn.connect(gateNode); } else { gIn.disconnect(gateNode); gIn.connect(gOut); } } catch { /* déjà fait */ }
        gateIn = gt.on;
      }
      // égaliseur
      const e = f.eq ?? { on: false, g: [0, 0, 0, 0, 0, 0] };
      eq.forEach((b, i) => smooth(b.gain, e.on ? e.g[i] : 0, c));
      // trémolo
      const tr = f.trem ?? { on: false, rate: 0.4, depth: 0.5 };
      smooth(tLfo.frequency, 1 + tr.rate * 11, c);
      smooth(tDepth.gain, tr.on ? tr.depth * 0.5 : 0, c);
      smooth(trem.gain, tr.on ? 1 - tr.depth * 0.5 : 1, c);
      comp.set(f.comp.on); cp.threshold.value = f.comp.th;
      drive.set(f.drive.on);
      if (f.drive.gain !== curveFor) { dSh.curve = driveCurve(f.drive.gain); curveFor = f.drive.gain; }
      smooth(dTone.frequency, 1500 + f.drive.tone * 7000, c);
      smooth(dPost.gain, 0.35 * (1 - f.drive.gain * 0.3), c);
      smooth(phWet.gain, f.phaser.on ? f.phaser.mix : 0, c);
      smooth(phLfo.frequency, 0.1 + f.phaser.rate * 3, c);
      const a = t.fx.amp;
      const on = a.model !== 'none';
      smooth(ampIn.gain, on ? 1 : 0, c); smooth(dryIn.gain, on ? 0 : 1, c);
      if (on) {
        amp.set(a);
        const want = cabIRWanted(a);
        if (want && !amp.hasCabIR(want) && ampKey !== want) {
          ampKey = want;
          loadCab(want).then((b) => { amp.setCabIR(want, b); amp.set(a); }).catch(() => {});
        }
      }
      const ch = t.fx.chorus;
      smooth(chWet.gain, ch.on ? ch.mix : 0, c);
      smooth(chLfo.frequency, 0.2 + ch.rate * 3, c);
      const d = t.fx.delay;
      smooth(dl.delayTime, d.time, c); smooth(fb.gain, d.fb, c);
      smooth(dlWet.gain, d.on ? d.mix : 0, c);
      smooth(send.gain, t.fx.reverb, c);
      smooth(dsend.gain, t.fx.dsend ?? 0, c);
      // un paramètre automatisé suit sa courbe pendant la lecture
      if (!(autoBusy && autoBusy.pan)) smooth(pan.pan, t.pan, c);
      if (!(autoBusy && autoBusy.vol)) smooth(fader.gain, t.vol, c);
      smooth(mute.gain, audible ? 1 : 0, c);
    },
    // pour l'export : attendre que le baffle soit chargé
    async ready(t) {
      const a = t.fx.amp;
      if (a.model === 'none') return;
      const want = cabIRWanted(a);
      if (want && !amp.hasCabIR(want)) { try { amp.setCabIR(want, await loadCab(want)); } catch { /* simulation */ } }
      amp.set(a);
    },
    dispose() { try { input.disconnect(); mute.disconnect(); chLfo.stop(); phLfo.stop(); wLfo.stop(); tLfo.stop(); } catch { /* déjà fait */ } },
  };
}

// Mastering : égaliseur 3 bandes → compresseur « colle » → gain → limiteur (plafond)
export const MASTER_PRESETS = {
  off: { on: false, low: 0, mid: 0, high: 0, comp: 0, gain: 0, ceiling: -1 },
  doux: { on: true, low: 1, mid: 0, high: 1.5, comp: 0.3, gain: 3, ceiling: -1 },
  rock: { on: true, low: 2, mid: 1, high: 2, comp: 0.5, gain: 6, ceiling: -1 },
  fort: { on: true, low: 2.5, mid: 0.5, high: 2.5, comp: 0.75, gain: 9, ceiling: -0.5 },
};
function makeBuses(c, out) {
  const master = c.createGain();
  const lo = c.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 110;
  const mid = c.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1200; mid.Q.value = 0.7;
  const hi = c.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 7000;
  const glue = c.createDynamicsCompressor(); glue.ratio.value = 2.5; glue.knee.value = 6; glue.attack.value = 0.03; glue.release.value = 0.25; glue.threshold.value = 0;
  const makeup = c.createGain();
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.1;
  master.connect(lo).connect(mid).connect(hi).connect(glue).connect(makeup).connect(limiter).connect(out);
  const rev = c.createConvolver();
  const revIn = c.createGain();
  const revOut = c.createGain();
  revIn.connect(rev).connect(revOut).connect(master);
  // bus delay stéréo « ping-pong », calé sur le tempo
  const dlyIn = c.createGain(); const dlyOut = c.createGain();
  const dL = c.createDelay(3); const dR = c.createDelay(3);
  const fbL = c.createGain(); const fbR = c.createGain();
  const dLp = c.createBiquadFilter(); dLp.type = 'lowpass'; dLp.frequency.value = 5000;
  const merge = c.createChannelMerger(2);
  dlyIn.connect(dLp).connect(dL);
  dL.connect(fbL).connect(dR); dR.connect(fbR).connect(dL);
  dL.connect(merge, 0, 0); dR.connect(merge, 0, 1);
  merge.connect(dlyOut).connect(master);
  const revAn = c.createAnalyser(); revAn.fftSize = 512; revOut.connect(revAn);
  const dlyAn = c.createAnalyser(); dlyAn.fftSize = 512; dlyOut.connect(dlyAn);
  const mastering = (m, now = true) => {
    const on = m?.on;
    const v = (param, x) => (now ? param.setTargetAtTime(x, c.currentTime, 0.03) : (param.value = x));
    v(lo.gain, on ? m.low : 0); v(mid.gain, on ? m.mid : 0); v(hi.gain, on ? m.high : 0);
    v(glue.threshold, on ? -24 * m.comp : 0);
    v(makeup.gain, on ? 10 ** (m.gain / 20) : 1);
    v(limiter.threshold, on ? m.ceiling : -1);
  };
  const buses = (p, now = true) => {
    const v = (param, x) => (now ? param.setTargetAtTime(x, c.currentTime, 0.03) : (param.value = x));
    const bs = p.buses;
    const d = Math.min(3, (60 / p.bpm) * bs.dly.div * (p.unit === 8 ? 2 : 1)); // en /8 le temps est une croche : une noire en vaut deux
    v(dL.delayTime, d); v(dR.delayTime, d);
    v(fbL.gain, bs.dly.fb); v(fbR.gain, bs.dly.fb);
    v(dlyOut.gain, bs.dly.mute ? 0 : bs.dly.ret);
    v(revOut.gain, bs.rev.mute ? 0 : bs.rev.ret * (REV[p.reverb]?.gain ?? 1));
  };
  return { master, limiter, rev, revIn, revOut, mastering, glue, dlyIn, buses, revAn, dlyAn };
}

// ---------- Initialisation ----------
let starting = null;
export const init = () => (starting ??= setup());
async function setup() {
  const c = ctx();
  let cap = null; let capS = null;
  if (await addWorklets(c)) {
    try { cap = new AudioWorkletNode(c, 'cap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' }); } catch { /* pas d'enregistrement possible */ }
    try { capS = new AudioWorkletNode(c, 'cap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'discrete' }); } catch { /* mono seulement */ }
  }
  const outMute = c.createGain(); outMute.gain.value = tunerOn ? 0 : 1; outMute.connect(c.destination); // coupé quand l'accordeur est allumé
  const b = makeBuses(c, outMute);
  const mAn = c.createAnalyser(); mAn.fftSize = 2048; b.limiter.connect(mAn);
  // entrée guitare : 2 canaux → choix → mono
  const split = c.createChannelSplitter(2);
  const chL = c.createGain(); const chR = c.createGain();
  // mesure du souffle, entrée par entrée
  const nAn = [0, 1].map((i) => { const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 100; const an = c.createAnalyser(); an.fftSize = 4096; split.connect(f, i); f.connect(an); return an; });
  const mono = c.createGain(); mono.channelCount = 1; mono.channelCountMode = 'explicit';
  split.connect(chL, 0); split.connect(chR, 1); chL.connect(mono); chR.connect(mono);
  const trim = c.createGain(); mono.connect(trim);
  const inAn = c.createAnalyser(); inAn.fftSize = 1024; trim.connect(inAn);
  const tunAn = c.createAnalyser(); tunAn.fftSize = 4096; trim.connect(tunAn);
  if (cap) trim.connect(cap);
  // entrée stéréo (batterie électronique, clavier…) : entrée 1 = gauche, entrée 2 = droite
  const merge = c.createChannelMerger(2);
  split.connect(merge, 0, 0); split.connect(merge, 1, 1);
  const trimS = c.createGain(); trimS.channelCount = 2; trimS.channelCountMode = 'explicit'; trimS.channelInterpretation = 'discrete';
  merge.connect(trimS);
  if (capS) trimS.connect(capS);
  const monGainS = c.createGain(); trimS.connect(monGainS);
  const click = c.createGain(); click.gain.value = 0.6; click.connect(c.destination);
  const monGain = c.createGain(); trim.connect(monGain); // écoute de la guitare (coupée pendant la lecture)
  N = { ...b, nAn, loud: -60, tunAn, outMute, mAn, split, chL, chR, trim, trimS, inAn, cap, capS, click, monGain, monGainS, src: null, stream: null, monitorTo: null, monitorS: false };
  return N;
}

// ---------- Entrée / sortie ----------
export async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  return { ins: all.filter((d) => d.kind === 'audioinput'), outs: all.filter((d) => d.kind === 'audiooutput') };
}
export async function connectInput(deviceId) {
  const n = await init();
  disconnectInput();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, latency: { ideal: 0 } },
  });
  n.stream = stream;
  n.src = ctx().createMediaStreamSource(stream);
  n.src.connect(n.split);
  if (ctx().state !== 'running') await ctx().resume();
  const tr = stream.getAudioTracks()[0];
  tr.onended = () => { if (N.stream === stream) disconnectInput(); }; // carte son débranchée
  return { label: tr.label, deviceId: tr.getSettings().deviceId, channels: tr.getSettings().channelCount ?? 1 };
}
export function disconnectInput() {
  if (!N) return;
  try { N.src?.disconnect(); } catch { /* déjà fait */ }
  N.stream?.getTracks().forEach((t) => t.stop());
  N.src = null; N.stream = null;
}
export const inputOn = () => !!N?.src;
// accordeur : signal de l'entrée guitare
const tunBuf = new Float32Array(4096);
export function tunerInput() {
  if (!N?.src) return null;
  N.tunAn.getFloatTimeDomainData(tunBuf);
  return { buf: tunBuf, sr: ctx().sampleRate };
}
// pédale accordeur allumée : la sortie est coupée pendant qu'on accorde
let tunerOn = false;
export function setTunerMute(on) { tunerOn = on; if (N) N.outMute.gain.setTargetAtTime(on ? 0 : 1, ctx().currentTime, 0.02); }
export function setInput({ channel, gainDb }) {
  if (!N) return;
  const c = ctx();
  smooth(N.chL.gain, channel === 'R' ? 0 : 1, c);
  smooth(N.chR.gain, channel === 'L' ? 0 : 1, c);
  smooth(N.trim.gain, 10 ** (gainDb / 20), c);
  smooth(N.trimS.gain, 10 ** (gainDb / 20), c);
}
// Mesure du souffle quand on ne joue pas : crête (dB) de chaque entrée, avant le réglage « Niveau d'entrée ».
// steady = false si une corde a sonné pendant la mesure
export async function measureNoise(seconds = 2.5) {
  if (!N?.src) return null;
  const buf = new Float32Array(4096); const pk = [[], []];
  const end = performance.now() + seconds * 1000;
  while (performance.now() < end) {
    await new Promise((r) => setTimeout(r, 90));
    N.nAn.forEach((an, i) => { an.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v)); pk[i].push(m); });
  }
  const db = (v) => Math.max(-100, 20 * Math.log10(v + 1e-9));
  const res = pk.map((l) => { const s = l.sort((x, y) => x - y); return { top: s[Math.floor(s.length * 0.95)], mid: s[s.length >> 1] }; });
  return { in1: db(res[0].top), in2: db(res[1].top), steady: res.every((r) => r.top < 0.0005 || r.top < r.mid * 3) };
}
export const canPickOutput = () => typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
export async function setOutput(id) { if (canPickOutput()) await ctx().setSinkId(id === 'default' ? '' : id); }
function inputLatency() { return N?.stream?.getAudioTracks()[0]?.getSettings?.().latency ?? 0.01; }
export function latencyMs() { const c = ctx(); return Math.round(((c.baseLatency || 0) + (c.outputLatency || 0) + inputLatency()) * 1000); }

const mbuf = new Float32Array(2048);
const rbuf = new Float32Array(2048);
function peak(an) {
  if (!an) return 0;
  const b = mbuf.subarray(0, an.fftSize);
  an.getFloatTimeDomainData(b);
  let p = 0; for (let i = 0; i < b.length; i++) { const a = Math.abs(b[i]); if (a > p) p = a; }
  return p;
}
export function levels() {
  if (!N) return null;
  const tr = {};
  for (const [id, ch] of chains) tr[id] = peak(ch.meter);
  // puissance sonore approximative du mixage (moyenne efficace, en dB)
  N.mAn.getFloatTimeDomainData(rbuf);
  let sq = 0; for (let i = 0; i < rbuf.length; i++) sq += rbuf[i] * rbuf[i];
  const r = Math.sqrt(sq / rbuf.length);
  N.loud = N.loud * 0.97 + Math.max(-60, 20 * Math.log10(r + 1e-9)) * 0.03;
  return { input: N.src ? peak(N.inAn) : 0, master: peak(N.mAn), tracks: tr, loud: N.loud, gr: N.glue.reduction, rev: peak(N.revAn), dly: peak(N.dlyAn) };
}

// ---------- Automation ----------
// points [temps, valeur] triés ; null si la piste ne lit pas d'automation pour ce paramètre
export function autoPoints(t, k) {
  const pts = t.auto?.[k];
  if (!pts?.length || t.autoRead === false || t.autoWrite === k) return null;
  return pts;
}
export function valueAt(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [t1, v1] = pts[i];
    if (x <= t1) { const [t0, v0] = pts[i - 1]; return v0 + ((v1 - v0) * (x - t0)) / Math.max(1e-9, t1 - t0); }
  }
  return pts[pts.length - 1][1];
}

// ---------- Prises : fondus, fondus enchaînés ----------
// longueur des fondus enchaînés automatiques quand deux prises d'une piste se chevauchent
function crossfades(clips) {
  const xf = new Map(clips.map((c) => [c.id, { in: 0, out: 0 }]));
  const s = [...clips].sort((a, b) => a.start - b.start);
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i]; const b = s[i + 1];
    if (a.hits && b.hits) continue; // frappes de pads : les deux sonnent en entier
    const ov = Math.min(a.start + a.len, b.start + b.len) - b.start;
    // une prise posée entièrement sur une autre : les deux s'entendent, sans fondu
    if (ov > 0 && a.start < b.start && a.start + a.len < b.start + b.len) { xf.get(a.id).out = Math.max(xf.get(a.id).out, ov); xf.get(b.id).in = Math.max(xf.get(b.id).in, ov); }
  }
  return xf;
}
const clipKey = (c, xf) => [c.id, c.start, c.offset, c.len, c.gain, c.fin, c.fout, xf.in, xf.out].join();
// programme une prise : source → volume de la prise (avec fondus) → piste
// endPos : la lecture s'arrête là (fin de la boucle)
function schedClip(c, input, cl, xf, t0, pos0, out, endPos = Infinity, soft = 0) {
  const len = cl.len;
  if (!cl.buffer || cl.start + len <= pos0 || cl.start >= endPos) return;
  const local = Math.max(0, pos0 - cl.start);
  const when = t0 + Math.max(0, cl.start - pos0);
  const s = c.createBufferSource(); s.buffer = cl.buffer;
  const g = c.createGain();
  // en lecture : un volume à part, pour glisser d'un son à l'autre quand quelque chose change (resync)
  const m = out ? c.createGain() : null;
  if (m) { s.connect(g).connect(m).connect(input); if (soft) { m.gain.setValueAtTime(0, when); m.gain.linearRampToValueAtTime(1, when + soft); } } else s.connect(g).connect(input);
  const fin = Math.min(len, Math.max(cl.fin || 0, xf.in)); const fout = Math.min(len, Math.max(cl.fout || 0, xf.out));
  const env = (x) => (cl.gain ?? 1) * Math.max(0, Math.min(1, fin > 0 ? x / fin : 1, fout > 0 ? (len - x) / fout : 1));
  g.gain.setValueAtTime(env(local), when);
  [fin, len - fout, len].filter((x) => x > local).sort((a, b) => a - b)
    .forEach((x) => g.gain.linearRampToValueAtTime(env(x), t0 + (cl.start + x - pos0)));
  // prise de pads : le dernier sample finit de sonner (cymbale…), sauf s'il reste des frappes cachées après le bord
  const ring = cl.hits && !fout && !cl.hits.some(([t]) => t >= (cl.offset || 0) + len - 0.001) ? Math.max(0, cl.buffer.duration - (cl.offset || 0) - len) : 0;
  s.start(when, (cl.offset || 0) + local, Math.min(len + ring - local, endPos - Math.max(cl.start, pos0)));
  if (out) { out.push(s); s.at = { id: cl.id, key: clipKey(cl, xf), buffer: cl.buffer, m, when, t0, pos0, end: Math.min(endPos, cl.start + len), pass: t0 }; s.onended = () => { const i = out.indexOf(s); if (i >= 0) out.splice(i, 1); }; }
}

// ---------- Pistes ----------
let revKeyNow = null;
let live = null; // dernier état du projet : sert à rétablir volume et panoramique après une automation
export function syncProject(p) {
  live = p;
  if (!N) return;
  const c = ctx();
  T.click = p.click;
  if (T.playing && !T.rec) for (const g of [N.monGain, N.monGainS]) smooth(g.gain, p.monitorPlay ? 1 : 0, c);
  const solo = p.tracks.some((t) => t.solo);
  for (const t of p.tracks) {
    if (!chains.has(t.id)) chains.set(t.id, makeChain(c, N.master, N.revIn, N.dlyIn, t.fx));
    chains.get(t.id).set(t, solo ? t.solo : !t.mute);
  }
  smooth(N.master.gain, p.master, c);
  N.mastering(p.mastering);
  if (revKeyNow !== p.reverb) {
    revKeyNow = p.reverb;
    const k = p.reverb;
    loadRev(k).then((b) => { if (revKeyNow === k) N.rev.buffer = b; }).catch(() => {});
  }
  N.buses(p);
  // écoute de la guitare dans la piste armée (avec ses effets)
  const armed = p.tracks.find((t) => t.arm);
  const to = armed && armed.kind !== 'pads' && p.monitor ? chains.get(armed.id) : null;
  if (N.monitorTo !== to) {
    if (N.monitorTo) try { (N.monitorS ? N.monGainS : N.monGain).disconnect(N.monitorTo.input); } catch { /* déjà fait */ }
    N.monitorS = !!armed?.stereo;
    if (to) (N.monitorS ? N.monGainS : N.monGain).connect(to.input);
    N.monitorTo = to;
  } else if (to && N.monitorS !== !!armed?.stereo) {
    try { (N.monitorS ? N.monGainS : N.monGain).disconnect(to.input); } catch { /* déjà fait */ }
    N.monitorS = !!armed?.stereo;
    (N.monitorS ? N.monGainS : N.monGain).connect(to.input);
  }
}

// ---------- Transport ----------
const T = { playing: false, rec: null, t0: 0, pos0: 0, srcs: [], timer: 0, nextBeat: 0, bpm: 120, beats: 4, click: true, end: Infinity };
export const isPlaying = () => T.playing;
export const isRecording = () => !!T.rec;
// prise en cours : piste et point de départ (null pendant le décompte)
export const recording = () => (T.rec && T.playing && ctx().currentTime >= T.t0 ? { track: T.rec.track, start: T.rec.start } : null);
export function position() {
  if (!T.playing) return T.pos0;
  return Math.max(T.pos0, T.pos0 + (ctx().currentTime - T.t0)); // pendant le décompte, le curseur attend
}
// place le curseur ; pendant un enregistrement, rien ne bouge (la prise resterait décalée)
export function locate(s) {
  if (T.rec) return false;
  const was = T.playing;
  if (was) stopSources();
  T.pos0 = Math.max(0, s);
  return was;
}

function tick(t, accent, mid = false) {
  const c = ctx();
  const o = c.createOscillator(); o.frequency.value = accent ? 1760 : mid ? 1400 : 1100;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(accent ? 0.5 : mid ? 0.4 : 0.3, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(N.click); o.start(t); o.stop(t + 0.06);
}
function scheduler() {
  const c = ctx();
  const beat = 60 / T.bpm;
  // boucle : programme le tour suivant juste avant la fin de la zone
  if (T.loop && !T.next) {
    const tEnd = T.t0 + (T.loop.end - T.pos0);
    if (tEnd - c.currentTime < 0.25) { schedulePass(c, tEnd, T.loop.start, T.loop.end); T.next = { t0: tEnd, pos0: T.loop.start }; }
  }
  while (true) {
    const at = T.t0 + (T.nextBeat * beat - T.pos0);
    if (at > c.currentTime + 0.12) break;
    if (T.loop && T.nextBeat * beat >= T.loop.end - 1e-6) break; // pas de clic après la fin de la boucle
    if (at >= c.currentTime - 0.01 && (T.click || T.nextBeat < 0 || T.forceClick)) { const k = ((T.nextBeat % T.beats) + T.beats) % T.beats; tick(at, k === 0, T.group > 0 && k % T.group === 0); }
    T.nextBeat++;
  }
  // bascule sur le tour suivant (les clics du tour en cours sont déjà programmés)
  if (T.next && c.currentTime >= T.next.t0 - 0.1) {
    T.prev = { t0: T.t0, pos0: T.pos0 };
    T.t0 = T.next.t0; T.pos0 = T.next.pos0; T.next = null;
    T.nextBeat = Math.ceil(T.pos0 / beat - 1e-6);
  }
  if (T.playing && position() > T.end) stop();
}
// Horloge du métronome et de la boucle, dans un Worker : le navigateur ne la ralentit pas quand on change d'onglet
let pulse = null;
function startPulse() {
  stopPulse();
  try {
    if (!pulse) {
      pulse = new Worker(URL.createObjectURL(new Blob(['let i; onmessage = (e) => { clearInterval(i); if (e.data) i = setInterval(() => postMessage(0), 25); };'], { type: 'application/javascript' })));
      pulse.onmessage = () => { if (T.playing) scheduler(); };
    }
    pulse.postMessage(1);
  } catch { pulse = null; T.timer = setInterval(scheduler, 25); }
}
function stopPulse() { clearInterval(T.timer); pulse?.postMessage(0); }
function stopSources() {
  T.pos0 = position();
  for (const s of T.srcs) { try { s.stop(); } catch { /* déjà fini */ } }
  T.srcs = [];
  for (const k of voices.keys()) hush(k, ctx().currentTime);
  T.loop = null; T.next = null; T.prev = null;
  for (const g of N ? [N.monGain, N.monGainS] : []) g.gain.setTargetAtTime(1, ctx().currentTime, 0.02);
  for (const t of T.tracks ?? []) chains.get(t.id)?.release(live?.tracks.find((x) => x.id === t.id) ?? t);
  stopPulse();
  T.playing = false;
}

// lance la lecture ; countIn = nombre de mesures de décompte (enregistrement)
// programme toutes les pistes à partir de pos0 (temps du morceau) au temps audio t0
function schedulePass(c, t0, pos0, endPos, now = t0) {
  for (const t of T.tracks) {
    const ch = chains.get(t.id);
    if (!ch) continue;
    ch.automate(t, t0, pos0, now);
    const xf = crossfades(t.clips);
    for (const cl of t.clips) schedClip(c, ch.input, cl, xf.get(cl.id), t0, pos0, T.srcs, endPos);
    // enregistrement des pads en boucle : on réentend ce qu'on a joué aux tours d'avant
    if (T.rec?.pads && T.rec.track === t.id && T.loop) {
      const start = T.loop.start; const len = T.loop.end - start;
      const hits = T.rec.hits.filter(([x]) => x >= start).map(([x, i, v]) => [x - start, i, v]);
      if (hits.length) schedClip(c, ch.input, { start, offset: 0, len, hits, buffer: bake(hits, t, len) }, { in: 0, out: 0 }, t0, pos0, T.srcs, endPos);
    }
  }
}

export function play(p, { countIn = 0 } = {}) {
  if (!N) return;
  const c = ctx();
  if (c.state !== 'running') c.resume();
  if (T.playing) stopSources();
  // en lecture seule, on n'écoute plus la guitare en direct (pas de souffle) ; à l'enregistrement, si
  for (const g of [N.monGain, N.monGainS]) g.gain.setTargetAtTime(T.recArm || p.monitorPlay ? 1 : 0, c.currentTime, 0.01);
  T.bpm = p.bpm; T.beats = p.beats; T.click = p.click;
  T.group = (p.unit === 8 || !p.unit) && p.beats > 3 && p.beats % 3 === 0 ? 3 : 0; // 6/8, 9/8, 12/8 : accent léger toutes les 3 croches
  const beat = 60 / p.bpm;
  const pre = countIn * p.beats * beat;
  T.t0 = c.currentTime + 0.08 + pre;
  T.tracks = p.tracks;
  T.next = null;
  // boucle active seulement en lecture, si le curseur est avant la fin de la zone
  const lp = p.loop;
  T.loop = (T.padArm || (!countIn && !T.recArm)) && lp?.on && lp.end - lp.start > 0.2 && T.pos0 < lp.end ? { start: lp.start, end: lp.end } : null;
  schedulePass(c, T.t0, T.pos0, T.loop ? T.loop.end : Infinity, c.currentTime);
  // premier temps à cliquer (décompte compris)
  T.nextBeat = Math.ceil(T.pos0 / beat - 1e-6) - countIn * p.beats;
  T.forceClick = false;
  T.end = p.loopEnd ?? Infinity;
  T.playing = true;
  startPulse();
  scheduler();
}

// la grille change pendant l'enregistrement : elle vaut pour les frappes suivantes
export function recGrid(step, swing) { if (T.rec?.pads) Object.assign(T.rec, { step, swing }); }

// fly : la lecture tourne déjà, on enregistre à la volée sans l'arrêter
export function record(p, onDone, { step = 0, swing = 0, bar = 0, fly = false } = {}) {
  const armed = p.tracks.find((t) => t.arm);
  if (!N || !armed) return false;
  if (armed.kind === 'pads') {
    if (fly && T.playing) {
      // la prise commence au début de la mesure en cours, pour rester calée
      T.rec = { track: armed.id, start: Math.floor(position() / bar + 1e-6) * bar, onDone, pads: true, hits: [], step, swing, bar, loop: T.loop };
      return true;
    }
    // pads : on retient les frappes, pas le son ; la boucle tourne pendant l'enregistrement
    T.rec = null; T.padArm = true;
    play(p, { countIn: p.countIn ? 1 : 0 });
    T.padArm = false;
    T.rec = { track: armed.id, start: T.pos0, onDone, pads: true, hits: [], step, swing, bar, loop: T.loop };
    return true;
  }
  if (!N.cap || !N.src) return false;
  let from = null; // à la volée : { at: heure audio, pos: place dans le morceau }
  if (fly && T.playing && !T.loop) {
    const at = ctx().currentTime + 0.03; from = { at, pos: T.pos0 + (at - T.t0) };
    for (const g of [N.monGain, N.monGainS]) g.gain.setTargetAtTime(1, ctx().currentTime, 0.01);
  } else { T.recArm = true; play(p, { countIn: p.countIn && !fly ? 1 : 0 }); T.recArm = false; }
  const c = ctx();
  const cap = armed.stereo && N.capS ? N.capS : N.cap;
  T.rec = { track: armed.id, start: from?.pos ?? T.pos0, onDone, sr: c.sampleRate, cap };
  cap.port.onmessage = (e) => {
    const r = T.rec; T.rec = null;
    if (!r) return;
    const lat = Math.round(((c.baseLatency || 0) + (c.outputLatency || 0) + inputLatency()) * r.sr);
    const chans = e.data.map((d) => d.subarray(Math.min(lat, d.length)));
    if (chans[0].length < r.sr * 0.2) { r.onDone(null); return; }
    const buf = c.createBuffer(chans.length, chans[0].length, r.sr);
    chans.forEach((d, ch) => buf.copyToChannel(d, ch));
    r.onDone({ track: r.track, start: r.start, buffer: buf });
  };
  cap.port.postMessage({ start: Math.round((from?.at ?? T.t0) * c.sampleRate) });
  return true;
}

// range les frappes d'un enregistrement de pads
function finishPads(r, end) {
  if (!r.hits.length) { r.onDone(null); return; }
  const last = Math.max(...r.hits.map((h) => h[0]));
  const start = r.loop ? Math.min(r.start, r.loop.start) : r.start;
  const stopAt = r.loop && last < r.loop.end ? r.loop.end : Math.max(end, last + 0.05);
  r.onDone({ track: r.track, start, len: stopAt - start, last: last - start, loop: !!r.loop, hits: r.hits.map(([t, i, v, raw]) => [t - start, i, v, raw - start]) });
}
export function stop() {
  if (T.rec?.pads) {
    const r = T.rec; const end = position();
    if (T.playing) stopSources();
    T.rec = null;
    finishPads(r, end);
    return;
  }
  if (T.rec) T.rec.cap.port.postMessage({ stop: true });
  if (T.playing) stopSources();
}
// fin de l'enregistrement, la musique continue (pendant le décompte : tout s'arrête)
export function punchOut() {
  if (!T.rec) return;
  if (!T.playing || (!T.prev && ctx().currentTime < T.t0)) { stop(); return; }
  if (T.rec.pads) {
    const r = T.rec; T.rec = null;
    if (r.hits.length) T.merge = r.track; // ce qu'on vient de jouer va être repris par la prise
    finishPads(r, position());
    return;
  }
  T.rec.cap.port.postMessage({ stop: true });
  for (const g of [N.monGain, N.monGainS]) g.gain.setTargetAtTime(live?.monitorPlay ? 1 : 0, ctx().currentTime, 0.02);
}

// quelque chose a changé pendant la lecture (réglage de pad, frappe, prise déplacée…) :
// on remplace seulement ce qui a changé, à sa place, sans arrêter le morceau
const SWAP = 0.008;
export function resync(p) {
  if (!T.playing) return;
  const c = ctx(); const at = c.currentTime + 0.012;
  T.tracks = p.tracks;
  const want = new Map();
  for (const t of p.tracks) { const xf = crossfades(t.clips); for (const cl of t.clips) want.set(cl.id, { t, cl, xf: xf.get(cl.id), key: clipKey(cl, xf.get(cl.id)) }); }
  const ok = new Set(); // prises déjà justes, tour par tour
  for (const s of [...T.srcs]) {
    const a = s.at;
    if (!a) { if (s.extra && T.merge && !T.rec) { try { s.stop(); } catch { /* déjà fini */ } } continue; }
    const w = want.get(a.id); const same = w?.key === a.key;
    if (a.id === undefined && T.rec) continue; // tours d'avant, pendant l'enregistrement
    // identique, ou il ne reste que la fin qui résonne
    if (same && (w.cl.buffer === a.buffer || a.pos0 + (at - a.t0) >= a.end - SWAP)) { ok.add(a.id + '|' + a.pass); continue; }
    s.at = null;
    if (a.when > at) { a.m.disconnect(); s.stop(); continue; } // pas encore commencée
    a.m.gain.cancelScheduledValues(at); a.m.gain.setValueAtTime(1, at); a.m.gain.linearRampToValueAtTime(0, at + SWAP);
    s.stop(at + SWAP + 0.002);
  }
  if (T.merge && !T.rec) { for (const k of [...voices.keys()]) if (k.startsWith(T.merge + '|')) hush(k, at); T.merge = null; }
  const endPos = T.loop ? T.loop.end : Infinity;
  const passes = [T.prev && at < T.t0 ? T.prev : null, T, T.next].filter(Boolean).map((x) => ({ t0: x.t0, pos0: x.pos0 }));
  for (const { t0, pos0 } of passes) {
    const when = Math.max(at, t0); const pos = pos0 + (when - t0);
    if (pos >= endPos) continue;
    for (const [id, w] of want) {
      const ch = chains.get(w.t.id);
      if (!ch || ok.has(id + '|' + t0)) continue;
      const n = T.srcs.length;
      schedClip(c, ch.input, w.cl, w.xf, when, pos, T.srcs, endPos, pos > w.cl.start ? SWAP : 0);
      if (T.srcs.length > n) T.srcs[n].at.pass = t0;
    }
  }
}

// ---------- Pads ----------
const voices = new Map(); // piste|pad → voix en cours
function hush(k, at) {
  const v = voices.get(k); if (!v) return;
  voices.delete(k);
  v.g.gain.cancelScheduledValues(at); v.g.gain.setTargetAtTime(0, at, 0.0015);
  try { v.s.stop(at + 0.02); } catch { /* déjà fini */ }
}
export const lastHit = Array(16).fill(-1e9); // pour allumer le pad à l'écran
// frappe d'un pad ; late = secondes écoulées depuis le vrai coup (retard du navigateur)
export function strike(t, i, v, late = 0) {
  lastHit[i] = performance.now();
  const ch = N && chains.get(t.id); const pad = t.pads?.[i]; const b = padHeard(t.pads, i) ? padSound(pad, t.heat ?? 0) : null;
  if (!ch) return false;
  const c = ctx(); const now = c.currentTime;
  if (c.state !== 'running') c.resume();
  const voice = (at) => {
    const s = c.createBufferSource(); s.buffer = b;
    const g = c.createGain(); g.gain.value = padGain(pad, v);
    s.connect(g).connect(ch.input); s.start(at);
    return { s, g };
  };
  if (b) {
    for (const j of cutBy(t.pads, i)) hush(t.id + '|' + j, now);
    const x = voice(0); const k = t.id + '|' + i;
    voices.set(k, x); x.s.onended = () => { if (voices.get(k) === x) voices.delete(k); };
  }
  const r = T.rec;
  if (!r?.pads || r.track !== t.id || !T.playing || !b) return !!b;
  // place dans le morceau : on joue en rythme avec ce qu'on entend, donc on retire le délai de sortie
  const at = now - late - (c.baseLatency || 0) - (c.outputLatency || 0);
  const old = at < T.t0 && T.prev; const ref = old ? T.prev : T;
  let raw = ref.pos0 + (at - ref.t0);
  if (raw < r.start - 0.15 && !old) return true; // pendant le décompte : on entend, on n'enregistre pas
  raw = Math.max(r.start, raw);
  let q = r.step ? snapTo(raw, r.step, r.swing, r.bar) : raw;
  if (q < r.start - 1e-6) q = r.start;
  if (T.loop && q >= T.loop.end - 1e-3) { q -= T.loop.end - T.loop.start; raw -= T.loop.end - T.loop.start; }
  r.hits = dedupe([...r.hits, [q, i, v, raw]]);
  // le tour suivant est déjà programmé : on y ajoute cette frappe
  if (T.loop && (T.next || old) && q >= T.loop.start) {
    const n = T.next ?? T; const when = n.t0 + (q - n.pos0);
    if (when > now + 0.03) { const x = voice(when); x.s.extra = true; T.srcs.push(x.s); x.s.onended = () => { const k = T.srcs.indexOf(x.s); if (k >= 0) T.srcs.splice(k, 1); }; }
  }
  return true;
}
// pré-écoute d'un sample (explorateur), hors des pistes
let heardNow = null;
export function preview(buffer, vol = 0.8) {
  stopPreview();
  if (!N) return;
  const c = ctx(); if (c.state !== 'running') c.resume();
  const s = c.createBufferSource(); s.buffer = buffer;
  const g = c.createGain(); g.gain.value = vol;
  s.connect(g).connect(N.outMute); s.start();
  heardNow = { s, g }; s.onended = () => { if (heardNow?.s === s) heardNow = null; };
}
export function previewVol(v) { if (heardNow) heardNow.g.gain.setTargetAtTime(v, ctx().currentTime, 0.01); }
export function stopPreview() {
  if (!heardNow) return;
  const { s, g } = heardNow; heardNow = null;
  const t = ctx().currentTime; g.gain.setTargetAtTime(0, t, 0.003); try { s.stop(t + 0.03); } catch { /* fini */ }
}

// ---------- Export du mixage en WAV ----------
// fin du morceau (dernière prise)
export function songEnd(p) {
  let end = 0;
  for (const t of p.tracks) for (const cl of t.clips) if (cl.buffer) end = Math.max(end, cl.start + cl.len);
  return end;
}

// rendu hors ligne : tout le mixage, ou une seule piste (only) ; raw = son brut sans effet ni mastering
async function render(p, { only = null, raw = false, mastering = true, length } = {}) {
  const sr = ctx().sampleRate;
  const end = songEnd(p);
  if (!end) return null;
  const len = length ?? Math.ceil((end + 3) * sr);
  if (raw) {
    // son brut : les prises avec leur volume et leurs fondus, en mono
    const t = p.tracks.find((x) => x.id === only);
    const nch = t.clips.some((cl) => cl.buffer?.numberOfChannels > 1) ? 2 : 1;
    const oc = new OfflineAudioContext(nch, len, sr);
    const sum = oc.createGain(); sum.connect(oc.destination);
    const xf = crossfades(t.clips);
    for (const cl of t.clips) schedClip(oc, sum, cl, xf.get(cl.id), 0, 0, null);
    return oc.startRendering();
  }
  const oc = new OfflineAudioContext(2, len, sr);
  await addWorklets(oc);
  const b = makeBuses(oc, oc.destination);
  try { b.rev.buffer = await loadRev(p.reverb); } catch { b.rev.buffer = synthIR(oc); }
  b.buses(p, false);
  b.master.gain.value = p.master;
  b.mastering(mastering ? p.mastering : { on: false }, false);
  const solo = p.tracks.some((t) => t.solo);
  for (const t of p.tracks) {
    if (!t.clips.length) continue;
    if (only && t.id !== only) continue;
    const ch = makeChain(oc, b.master, b.revIn, b.dlyIn, t.fx);
    await ch.ready(t);
    ch.set(t, only ? true : solo ? t.solo : !t.mute);
    ch.automate(t, 0, 0, 0);
    const xf = crossfades(t.clips);
    for (const cl of t.clips) schedClip(oc, ch.input, cl, xf.get(cl.id), 0, 0, null);
  }
  return oc.startRendering();
}

// mixage complet en WAV ou en MP3 (onProgress : 0 → 1 pendant l'encodage MP3)
export async function exportMix(p, { format = 'wav', kbps = 192, onProgress } = {}) {
  const out = await render(p);
  if (!out) return null;
  return format === 'mp3' ? mp3(out, kbps, onProgress) : wav(out);
}

// encodage MP3 (encodeur LAME), par petits morceaux pour ne pas bloquer l'écran
async function mp3(buf, kbps, onProgress) {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  let b = buf;
  if (![32000, 44100, 48000].includes(b.sampleRate)) {
    // le MP3 n'accepte pas toutes les fréquences : on repasse en 48 kHz
    const oc = new OfflineAudioContext(2, Math.ceil(b.duration * 48000), 48000);
    const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination); s.start();
    b = await oc.startRendering();
  }
  const enc = new Mp3Encoder(2, b.sampleRate, kbps);
  const L = b.getChannelData(0); const R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
  const n = 1152; const l16 = new Int16Array(n); const r16 = new Int16Array(n);
  const to16 = (v) => { const x = Math.max(-1, Math.min(1, v)); return x < 0 ? x * 0x8000 : x * 0x7fff; };
  const parts = [];
  for (let i = 0, k = 0; i < L.length; i += n, k++) {
    const m = Math.min(n, L.length - i);
    for (let j = 0; j < m; j++) { l16[j] = to16(L[i + j]); r16[j] = to16(R[i + j]); }
    const d = enc.encodeBuffer(l16.subarray(0, m), r16.subarray(0, m));
    if (d.length) parts.push(new Uint8Array(d));
    if (k % 300 === 0) { onProgress?.(i / L.length); await new Promise((r) => setTimeout(r, 0)); }
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  onProgress?.(1);
  return new Blob(parts, { type: 'audio/mpeg' });
}

// une piste séparée, en WAV 24 bits, même longueur pour toutes
export async function exportStem(p, trackId, raw) {
  const len = Math.ceil((songEnd(p) + (raw ? 0 : 3)) * ctx().sampleRate);
  const out = await render(p, { only: trackId, raw, mastering: false, length: len });
  return out && wav(out, 24);
}

// WAV PCM 16 ou 24 bits
function wav(buf, bits = 16) {
  const n = buf.length; const chs = buf.numberOfChannels; const sr = buf.sampleRate; const by = bits / 8;
  const size = n * chs * by;
  const dv = new DataView(new ArrayBuffer(44 + size));
  const w = (o, s) => [...s].forEach((ch, i) => dv.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); dv.setUint32(4, 36 + size, true); w(8, 'WAVE'); w(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, chs, true); dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * chs * by, true); dv.setUint16(32, chs * by, true); dv.setUint16(34, bits, true); w(36, 'data'); dv.setUint32(40, size, true);
  const data = [...Array(chs)].map((_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let ch = 0; ch < chs; ch++) {
      const v = Math.max(-1, Math.min(1, data[ch][i]));
      if (bits === 16) { dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; } else {
        const x = Math.round(v < 0 ? v * 0x800000 : v * 0x7fffff);
        dv.setUint8(o, x & 255); dv.setUint8(o + 1, (x >> 8) & 255); dv.setUint8(o + 2, (x >> 16) & 255); o += 3;
      }
    }
  }
  return new Blob([dv], { type: 'audio/wav' });
}

export function removeTrackChain(id) { chains.get(id)?.dispose(); chains.delete(id); }
