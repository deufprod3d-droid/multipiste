// Moteur audio du multipiste : entrée guitare, 8 pistes avec effets, transport, métronome, export.
import { createAmp, cabIRWanted } from './fx/amps.js';
import { REV } from './fx/reverbs.js';

let C = null;
let N = null; // nœuds globaux
const chains = new Map(); // id de piste → chaîne d'effets
const smooth = (p, v, c, tau = 0.02) => p.setTargetAtTime(v, c.currentTime, tau);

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
      if (e.data.stop) { this.on = false; const out = new Float32Array(this.len); let o = 0;
        for (const p of this.parts) { out.set(p, o); o += p.length; }
        this.parts = []; this.port.postMessage(out, [out.buffer]); }
    };
  }
  process(inputs) {
    const inp = inputs[0][0];
    if (this.on && inp) {
      const skip = Math.max(0, this.start - currentFrame);
      if (skip < inp.length) { const p = inp.slice(skip); this.parts.push(p); this.len += p.length; }
    }
    return true;
  }
}
registerProcessor('cap', Cap);`;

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
function makeChain(c, dest, revBus, dlyBus) {
  const input = c.createGain();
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
  input.connect(comp.input); comp.output.connect(drive.input);
  const ampIn = c.createGain();
  const dryIn = c.createGain();
  const amp = createAmp(c);
  const post = c.createGain();
  drive.output.connect(ampIn).connect(amp.input); amp.output.connect(post);
  drive.output.connect(dryIn).connect(post);
  // phaser : 6 passe-tout balayés
  const phOut = c.createGain(); const phWet = c.createGain(); phWet.gain.value = 0;
  const phLfo = c.createOscillator(); const phDepth = c.createGain(); phDepth.gain.value = 700; phLfo.connect(phDepth); phLfo.start();
  const aps = Array.from({ length: 6 }, () => { const f = c.createBiquadFilter(); f.type = 'allpass'; f.frequency.value = 900; f.Q.value = 0.5; phDepth.connect(f.frequency); return f; });
  for (let i = 0; i < 5; i++) aps[i].connect(aps[i + 1]);
  const phFb = c.createGain(); phFb.gain.value = 0.35; aps[5].connect(phFb).connect(aps[0]);
  const ampOut = c.createGain();
  post.connect(ampOut);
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
  chOut.connect(dlOut); chOut.connect(dl); dl.connect(lp).connect(fb).connect(dl); lp.connect(dlWet).connect(dlOut);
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
    dispose() { try { input.disconnect(); mute.disconnect(); chLfo.stop(); phLfo.stop(); } catch { /* déjà fait */ } },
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
    const d = (60 / p.bpm) * bs.dly.div;
    v(dL.delayTime, d); v(dR.delayTime, d);
    v(fbL.gain, bs.dly.fb); v(fbR.gain, bs.dly.fb);
    v(dlyOut.gain, bs.dly.mute ? 0 : bs.dly.ret);
    v(revOut.gain, bs.rev.mute ? 0 : bs.rev.ret * (REV[p.reverb]?.gain ?? 1));
  };
  return { master, limiter, rev, revIn, revOut, mastering, glue, dlyIn, buses, revAn, dlyAn };
}

// ---------- Initialisation ----------
export async function init() {
  if (N) return N;
  const c = ctx();
  let cap = null;
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await c.audioWorklet.addModule(url);
    cap = new AudioWorkletNode(c, 'cap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
  } catch { /* pas d'enregistrement possible */ }
  const b = makeBuses(c, c.destination);
  const mAn = c.createAnalyser(); mAn.fftSize = 2048; b.limiter.connect(mAn);
  // entrée guitare : 2 canaux → choix → mono
  const split = c.createChannelSplitter(2);
  const chL = c.createGain(); const chR = c.createGain();
  const mono = c.createGain(); mono.channelCount = 1; mono.channelCountMode = 'explicit';
  split.connect(chL, 0); split.connect(chR, 1); chL.connect(mono); chR.connect(mono);
  const trim = c.createGain(); mono.connect(trim);
  const inAn = c.createAnalyser(); inAn.fftSize = 1024; trim.connect(inAn);
  if (cap) trim.connect(cap);
  const click = c.createGain(); click.gain.value = 0.6; click.connect(c.destination);
  N = { ...b, loud: -60, mAn, split, chL, chR, trim, inAn, cap, click, src: null, stream: null, monitorTo: null };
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
  return { label: tr.label, deviceId: tr.getSettings().deviceId, channels: tr.getSettings().channelCount ?? 1 };
}
export function disconnectInput() {
  if (!N) return;
  try { N.src?.disconnect(); } catch { /* déjà fait */ }
  N.stream?.getTracks().forEach((t) => t.stop());
  N.src = null; N.stream = null;
}
export const inputOn = () => !!N?.src;
export function setInput({ channel, gainDb }) {
  if (!N) return;
  const c = ctx();
  smooth(N.chL.gain, channel === 'R' ? 0 : 1, c);
  smooth(N.chR.gain, channel === 'L' ? 0 : 1, c);
  smooth(N.trim.gain, 10 ** (gainDb / 20), c);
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
  N.loud = r > 1e-4 ? N.loud * 0.97 + (20 * Math.log10(r)) * 0.03 : N.loud;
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
    const ov = Math.min(a.start + a.len, b.start + b.len) - b.start;
    if (ov > 0) { xf.get(a.id).out = Math.max(xf.get(a.id).out, ov); xf.get(b.id).in = Math.max(xf.get(b.id).in, ov); }
  }
  return xf;
}
// programme une prise : source → volume de la prise (avec fondus) → piste
// endPos : la lecture s'arrête là (fin de la boucle)
function schedClip(c, input, cl, xf, t0, pos0, out, endPos = Infinity) {
  const len = cl.len;
  if (!cl.buffer || cl.start + len <= pos0 || cl.start >= endPos) return;
  const local = Math.max(0, pos0 - cl.start);
  const when = t0 + Math.max(0, cl.start - pos0);
  const s = c.createBufferSource(); s.buffer = cl.buffer;
  const g = c.createGain();
  s.connect(g).connect(input);
  const fin = Math.min(len, Math.max(cl.fin || 0, xf.in)); const fout = Math.min(len, Math.max(cl.fout || 0, xf.out));
  const env = (x) => (cl.gain ?? 1) * Math.max(0, Math.min(1, fin > 0 ? x / fin : 1, fout > 0 ? (len - x) / fout : 1));
  g.gain.setValueAtTime(env(local), when);
  [fin, len - fout, len].filter((x) => x > local).sort((a, b) => a - b)
    .forEach((x) => g.gain.linearRampToValueAtTime(env(x), t0 + (cl.start + x - pos0)));
  s.start(when, (cl.offset || 0) + local, Math.min(len - local, endPos - Math.max(cl.start, pos0)));
  if (out) { out.push(s); s.onended = () => { const i = out.indexOf(s); if (i >= 0) out.splice(i, 1); }; }
}

// ---------- Pistes ----------
let revKeyNow = null;
export function syncProject(p) {
  if (!N) return;
  const c = ctx();
  const solo = p.tracks.some((t) => t.solo);
  for (const t of p.tracks) {
    if (!chains.has(t.id)) chains.set(t.id, makeChain(c, N.master, N.revIn, N.dlyIn));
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
  const to = armed && p.monitor ? chains.get(armed.id) : null;
  if (N.monitorTo !== to) {
    if (N.monitorTo) try { N.trim.disconnect(N.monitorTo.input); } catch { /* déjà fait */ }
    if (to) N.trim.connect(to.input);
    N.monitorTo = to;
  }
}

// ---------- Transport ----------
const T = { playing: false, rec: null, t0: 0, pos0: 0, srcs: [], timer: 0, nextBeat: 0, bpm: 120, beats: 4, click: true, end: Infinity };
export const isPlaying = () => T.playing;
export const isRecording = () => !!T.rec;
export function position() {
  if (!T.playing) return T.pos0;
  const x = T.pos0 + (ctx().currentTime - T.t0);
  return T.loop && x < T.loop.start ? T.loop.start : x;
}
export function locate(s) { const was = T.playing; if (was) stopSources(); T.pos0 = Math.max(0, s); return was; }

function tick(t, accent) {
  const c = ctx();
  const o = c.createOscillator(); o.frequency.value = accent ? 1760 : 1100;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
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
    if (at >= c.currentTime - 0.01 && (T.click || T.nextBeat < 0 || T.forceClick)) tick(at, ((T.nextBeat % T.beats) + T.beats) % T.beats === 0);
    T.nextBeat++;
  }
  // bascule sur le tour suivant (les clics du tour en cours sont déjà programmés)
  if (T.next && c.currentTime >= T.next.t0 - 0.1) {
    T.t0 = T.next.t0; T.pos0 = T.next.pos0; T.next = null;
    T.nextBeat = Math.ceil(T.pos0 / beat - 1e-6);
  }
  if (T.playing && position() > T.end) stop();
}
function stopSources() {
  for (const s of T.srcs) { try { s.stop(); } catch { /* déjà fini */ } }
  T.srcs = [];
  T.loop = null; T.next = null;
  for (const t of T.tracks ?? []) chains.get(t.id)?.release(t);
  clearInterval(T.timer);
  T.pos0 = position();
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
  }
}

export function play(p, { countIn = 0 } = {}) {
  if (!N) return;
  const c = ctx();
  if (c.state !== 'running') c.resume();
  if (T.playing) stopSources();
  T.bpm = p.bpm; T.beats = p.beats; T.click = p.click;
  const beat = 60 / p.bpm;
  const pre = countIn * p.beats * beat;
  T.t0 = c.currentTime + 0.08 + pre;
  T.tracks = p.tracks;
  T.next = null;
  // boucle active seulement en lecture, si le curseur est avant la fin de la zone
  const lp = p.loop;
  T.loop = !countIn && !T.recArm && lp?.on && lp.end - lp.start > 0.2 && T.pos0 < lp.end ? { start: lp.start, end: lp.end } : null;
  schedulePass(c, T.t0, T.pos0, T.loop ? T.loop.end : Infinity, c.currentTime);
  // premier temps à cliquer (décompte compris)
  T.nextBeat = Math.ceil(T.pos0 / beat - 1e-6) - countIn * p.beats;
  T.forceClick = false;
  T.end = p.loopEnd ?? Infinity;
  T.playing = true;
  T.timer = setInterval(scheduler, 25);
  scheduler();
}

export function record(p, onDone) {
  if (!N?.cap || !N.src) return false;
  const armed = p.tracks.find((t) => t.arm);
  if (!armed) return false;
  T.recArm = true;
  play(p, { countIn: p.countIn ? 1 : 0 });
  T.recArm = false;
  const c = ctx();
  T.rec = { track: armed.id, start: T.pos0, onDone, sr: c.sampleRate };
  N.cap.port.onmessage = (e) => {
    const r = T.rec; T.rec = null;
    if (!r) return;
    const lat = Math.round(((c.baseLatency || 0) + (c.outputLatency || 0) + inputLatency()) * r.sr);
    const data = e.data.subarray(Math.min(lat, e.data.length));
    if (data.length < r.sr * 0.2) { r.onDone(null); return; }
    const buf = c.createBuffer(1, data.length, r.sr);
    buf.copyToChannel(data, 0);
    r.onDone({ track: r.track, start: r.start, buffer: buf });
  };
  N.cap.port.postMessage({ start: Math.round(T.t0 * c.sampleRate) });
  return true;
}

export function stop() {
  if (T.rec) N.cap.port.postMessage({ stop: true });
  if (T.playing) stopSources();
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
    const oc = new OfflineAudioContext(1, len, sr);
    const sum = oc.createGain(); sum.connect(oc.destination);
    const t = p.tracks.find((x) => x.id === only);
    const xf = crossfades(t.clips);
    for (const cl of t.clips) schedClip(oc, sum, cl, xf.get(cl.id), 0, 0, null);
    return oc.startRendering();
  }
  const oc = new OfflineAudioContext(2, len, sr);
  const b = makeBuses(oc, oc.destination);
  try { b.rev.buffer = await loadRev(p.reverb); } catch { b.rev.buffer = synthIR(oc); }
  b.buses(p, false);
  b.master.gain.value = p.master;
  b.mastering(mastering ? p.mastering : { on: false }, false);
  const solo = p.tracks.some((t) => t.solo);
  for (const t of p.tracks) {
    if (!t.clips.length) continue;
    if (only && t.id !== only) continue;
    const ch = makeChain(oc, b.master, b.revIn, b.dlyIn);
    await ch.ready(t);
    ch.set(t, only ? true : solo ? t.solo : !t.mute);
    ch.automate(t, 0, 0, 0);
    const xf = crossfades(t.clips);
    for (const cl of t.clips) schedClip(oc, ch.input, cl, xf.get(cl.id), 0, 0, null);
  }
  return oc.startRendering();
}

export async function exportMix(p) {
  const out = await render(p);
  return out && wav(out);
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
