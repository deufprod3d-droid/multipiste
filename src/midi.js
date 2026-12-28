// Contrôleurs MIDI : pads, transport et molette. Réglé d'office pour l'Akai MPC Studio mk2,
// d'après la liste de signaux publiée par bcrowe306 (github.com/bcrowe306/MPC-Studio-Mk2-Midi-Sysex-Charts).
const MPC_PADS = { 37: 0, 36: 1, 42: 2, 82: 3, 40: 4, 38: 5, 46: 6, 44: 7, 48: 8, 47: 9, 45: 10, 43: 11, 49: 12, 55: 13, 51: 14, 53: 15 };
const MPC_BTN = { 82: 'play', 83: 'playstart', 81: 'stop', 73: 'rec', 80: 'rec', 70: 'home', 71: 'bar-', 72: 'bar+', 68: 'step-', 69: 'step+', 111: 'ok', 50: 'browse' };
const isMk2 = (n) => /mpc studio mk2/i.test(n);
const readMap = () => { try { return JSON.parse(localStorage.getItem('mp-midimap')) ?? {}; } catch { return {}; } };

let access = null; let out = null; let on = {}; let learning = null; let names = [];
let want = Array(16).fill(null); let sent = Array(16).fill('');

export const canMidi = () => 'requestMIDIAccess' in navigator;
export const midiNames = () => names;
// on = { pad(i, force, retard), button(nom), jog(sens), change() }
export function setMidiHandlers(h) { on = h; }
// le prochain pad frappé sur le contrôleur jouera le pad i de l'écran
export function learnPad(i) { learning = i; }
export const forgetPads = () => localStorage.removeItem('mp-midimap');

export async function connectMidi() {
  if (!canMidi()) throw new Error('Ce navigateur ne lit pas le MIDI : utilise Chrome ou Edge.');
  if (!access) {
    // « sysex » sert seulement à allumer les pads en couleur ; si c'est refusé, le reste marche quand même
    try { access = await navigator.requestMIDIAccess({ sysex: true }); } catch { access = await navigator.requestMIDIAccess(); }
    access.onstatechange = () => wire();
  }
  await wire();
  localStorage.setItem('mp-midi', '1');
  return names;
}
export function disconnectMidi() {
  localStorage.removeItem('mp-midi');
  if (access) { access.onstatechange = null; for (const i of access.inputs.values()) i.onmidimessage = null; }
  lights(Array(16).fill(null)); access = null; out = null; names = [];
}

async function wire() {
  const ins = [...access.inputs.values()].filter((i) => i.state === 'connected');
  // le MPC a deux entrées : seule « Public » envoie les pads et les boutons à tous les logiciels
  const pub = ins.some((i) => isMk2(i.name) && /public/i.test(i.name));
  const use = ins.filter((i) => !pub || !isMk2(i.name) || /public/i.test(i.name));
  const ok = [];
  for (const i of use) {
    if (!i.onmidimessage) i.onmidimessage = (e) => read(i.name, e);
    try { await i.open(); ok.push(i.name); } catch { /* pris par un autre logiciel */ }
  }
  const o = [...access.outputs.values()].filter((x) => x.state === 'connected' && isMk2(x.name));
  const nout = access.sysexEnabled ? o.find((x) => /public/i.test(x.name)) ?? o[0] ?? null : null;
  if (nout !== out) { out = nout; sent = Array(16).fill(''); lights(want); }
  const list = ok.map((n) => (isMk2(n) ? 'MPC Studio mk2' : n));
  const busy = use.length > ok.length;
  if (list.join() !== names.join() || busy) { names = list; on.change?.(names, busy); }
}

function read(name, e) {
  const [st, d1, d2] = e.data; const type = st & 0xf0; const ch = st & 15; const mk2 = isMk2(name);
  const late = Math.max(0, Math.min(2, (performance.now() - e.timeStamp) / 1000)) || 0;
  if (type === 0x90 && d2 > 0) {
    const key = [mk2 ? 'mk2' : name, ch, d1].join('|');
    if (learning != null) {
      const m = readMap(); for (const k of Object.keys(m)) if (m[k] === learning && k.startsWith((mk2 ? 'mk2' : name) + '|')) delete m[k];
      m[key] = learning; localStorage.setItem('mp-midimap', JSON.stringify(m));
      const i = learning; learning = null; on.learned?.(i); on.pad?.(i, d2 / 127, late); return;
    }
    const mine = readMap()[key];
    if (mine != null) return void on.pad?.(mine, d2 / 127, late);
    if (mk2 && ch === 0) return void (MPC_BTN[d1] && on.button?.(MPC_BTN[d1])); // les boutons parlent sur le canal 1
    const i = /mpc/i.test(name) ? MPC_PADS[d1] : d1 >= 36 && d1 < 52 ? d1 - 36 : null;
    if (i != null) on.pad?.(i, d2 / 127, late);
  } else if (type === 0xb0 && mk2 && ch === 0 && d1 === 100) on.jog?.(d2 > 63 ? d2 - 128 : d2);
}

// ---------- Couleurs des pads du MPC ----------
const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) >> 1);
function light(i, hex, level) {
  if (!out) return;
  const [r, g, b] = hex ? rgb(hex).map((x) => Math.round(x * level)) : [0, 0, 0];
  const msg = [0xf0, 0x47, 0x47, 0x4a, 0x65, 0, 4, i, r, g, b, 0xf7]; const key = msg.join();
  if (sent[i] === key) return;
  sent[i] = key; try { out.send(msg); } catch { /* débranché */ }
}
export function lights(colors) { want = colors; colors.forEach((c, i) => light(i, c, 0.18)); }
export function flash(i) { if (!out) return; light(i, want[i] ?? '#ffffff', 1); setTimeout(() => light(i, want[i], 0.18), 110); }
