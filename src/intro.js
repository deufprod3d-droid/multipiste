// Animations d'allumage et d'extinction de SiK.os.
// Deux images calculées en 3D (éteint, allumé) ; la lumière, les anneaux et les ondes sont dessinés en direct.
import { GEO, RATIO } from './introgeo.js';

const COL = ['#ff2a35', '#ffb020', '#20d46e', '#2f86ff'];
const BG = '#050507';
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a)})`; };

// ---------- réglages ----------
export const introOn = () => localStorage.getItem('mp-intro') !== '0';
export const introSound = () => localStorage.getItem('mp-intro-son') !== '0';
export const setIntro = (on) => localStorage.setItem('mp-intro', on ? '1' : '0');
export const setIntroSound = (on) => localStorage.setItem('mp-intro-son', on ? '1' : '0');
export const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches; // « Effets d'animation » coupés dans Windows

// ---------- images ----------
let pics = null;
const load = (u) => { const i = new Image(); i.src = u; return i.decode().then(() => i); };
const images = () => (pics ??= Promise.all([load('./intro-allume.webp'), load('./intro-eteint.webp')]).catch((e) => { pics = null; throw e; }));
const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => { setTimeout(() => no(new Error('trop long')), ms); })]);

// ---------- son : deux battements graves et un accord de guitare ----------
function makeSound() {
  if (!introSound()) return null;
  let c;
  try { c = new AudioContext(); } catch { return null; }
  const out = c.createGain(); out.gain.value = 0.5; out.connect(c.destination);
  const dev = localStorage.getItem('mp-out');
  if (dev && dev !== 'default' && c.setSinkId) c.setSinkId(dev).catch(() => {});
  const thump = (t, f, v) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.frequency.setValueAtTime(f * 2.2, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.36);
  };
  // corde pincée (Karplus-Strong)
  const pluck = (t, f, v, sec) => {
    const n = Math.round(c.sampleRate / f); const b = c.createBuffer(1, Math.round(c.sampleRate * sec), c.sampleRate); const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { last += 0.45 * (Math.random() * 2 - 1 - last); d[i] = last; }
    for (let i = n; i < d.length; i++) d[i] = 0.4985 * (d[i - n] + d[i - n + 1 < i ? i - n + 1 : i - n]);
    const s = c.createBufferSource(); const g = c.createGain(); s.buffer = b;
    g.gain.setValueAtTime(v, t); g.gain.setValueAtTime(v, t + sec * 0.4); g.gain.linearRampToValueAtTime(0, t + sec);
    s.connect(g).connect(out); s.start(t);
  };
  // un navigateur refuse le son avant le premier clic : dans ce cas, l'animation reste muette
  const go = (f) => { if (c.state === 'running') f(c.currentTime + 0.01); };
  return {
    ready: c.resume().catch(() => {}),
    beat: (v = 1) => go((t) => { thump(t, 52, 0.9 * v); thump(t + 0.17, 44, 0.55 * v); }),
    chord: () => go((t) => [82.4, 123.5, 164.8, 207.7, 246.9, 329.6].forEach((f, i) => pluck(t + i * 0.035, f, 0.34, 3.2))),
    off: () => go((t) => { thump(t, 40, 0.8); [164.8, 123.5, 82.4].forEach((f, i) => pluck(t + i * 0.11, f, 0.3, 1.1)); }),
    // laisse l'accord s'éteindre, puis libère la carte son
    close: (fade = 0.05) => { try { out.gain.setTargetAtTime(0, c.currentTime, fade); } catch { /* déjà fermé */ } setTimeout(() => c.close().catch(() => {}), fade * 5000 + 50); },
  };
}

// ---------- dessin ----------
const CABLES = GEO.cables.map((pts) => {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * RATIO));
  return { pts, at: at.map((v) => v / at[at.length - 1]) };
});
// battement de cœur : une ligne plate avec un pic au milieu
const ECG = [[0, 0], [0.4, 0], [0.45, -0.18], [0.49, 0.1], [0.53, -1], [0.58, 0.75], [0.62, -0.3], [0.66, 0.08], [0.7, 0], [1, 0]];
// de chaque côté : couleur, hauteur (part de l'image), taille
const WAVES = [[-1, 0, -0.17, 1], [-1, 3, 0.02, 0.6], [-1, 2, 0.17, 0.9], [1, 0, -0.17, 0.9], [1, 1, 0.02, 0.6], [1, 3, 0.17, 1]];

function makeStage(el, [lit, off]) {
  const cv = document.createElement('canvas'); cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  el.append(cv);
  const g = cv.getContext('2d'); const tmp = document.createElement('canvas'); const q = tmp.getContext('2d');
  let W, H, k, w, h, x0, y0, cx, cy;
  const fit = () => {
    const cw = el.clientWidth || innerWidth, ch = el.clientHeight || innerHeight;
    k = Math.min(devicePixelRatio || 1, 2, 2560 / cw); W = cv.width = Math.round(cw * k); H = cv.height = Math.round(ch * k);
    h = Math.round(Math.min(H * 0.84, W * 0.92 * RATIO)); w = Math.round(h / RATIO); tmp.width = w; tmp.height = h;
    x0 = Math.round((W - w) / 2); y0 = Math.round((H - h * 1.06) / 2); cx = x0 + GEO.centre[0] * w; cy = y0 + GEO.centre[1] * h;
  };
  fit(); addEventListener('resize', fit);
  // trait lumineux : trois épaisseurs au lieu d'un flou, bien plus rapide
  const glow = (style, lw) => { for (const [m, a] of [[7, 0.1], [3, 0.25], [1, 1]]) { g.globalAlpha = a; g.strokeStyle = style; g.lineWidth = lw * m; g.stroke(); } g.globalAlpha = 1; };
  const wave = (x1, x2, y, amp, show) => {
    g.beginPath();
    for (let i = 0; i < ECG.length; i++) {
      const [u, v] = ECG[i]; if (u > show) { const [a, b] = ECG[i - 1]; const m = (show - a) / (u - a); g.lineTo(x1 + (x2 - x1) * show, y + amp * (b + (v - b) * m)); break; }
      g.lineTo(x1 + (x2 - x1) * u, y + amp * v);
    }
  };
  const head = (c, f) => { const { pts, at } = CABLES[c]; let i = 1; while (i < at.length - 1 && at[i] < f) i++; const m = clamp((f - at[i - 1]) / (at[i] - at[i - 1] || 1)); return [i, (pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * m) * w, (pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * m) * h]; };

  // s : show (logo visible), fill (4 câbles), socle, nom, led, beats (âge de chaque battement, en s)
  function draw(s) {
    const pulse = s.beats.reduce((m, a) => Math.max(m, a >= 0 ? Math.exp(-a * 3) : 0), 0);
    const power = s.fill.reduce((a, b) => a + b, 0) / 4;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = BG; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    // lueur de couleur derrière le S
    COL.forEach((c, i) => {
      const gx = cx + (i % 3 ? 0.22 : -0.22) * h * (i === 3 ? -1 : 1), gy = cy + (i - 1.5) * 0.17 * h, r = h * 0.55;
      const m = g.createRadialGradient(gx, gy, 0, gx, gy, r); m.addColorStop(0, rgba(c, s.fill[i] * (0.09 + 0.1 * pulse))); m.addColorStop(1, rgba(c, 0));
      g.fillStyle = m; g.fillRect(gx - r, gy - r, 2 * r, 2 * r);
    });
    // cercles fins, toujours là
    g.lineWidth = Math.max(1, k); g.strokeStyle = rgba('#7fb4d8', power * 0.16);
    for (const r of [0.375, 0.425]) { g.beginPath(); g.arc(cx, cy, r * h, 0, 7); g.stroke(); }
    // anneaux : ils grandissent à chaque battement, plus lumineux sur les côtés
    for (const a of s.beats) {
      if (a < 0 || a > 2) continue;
      COL.forEach((c, i) => {
        const t = clamp((a - i * 0.09) / 1.7); if (!t) return;
        const r = h * (0.34 + (0.3 - i * 0.045) * (1 - (1 - t) ** 3)); const v = (1 - t) ** 1.4;
        const m = g.createConicGradient(0, cx, cy); for (const [p, z] of [[0, 1], [0.13, 0.75], [0.25, 0.12], [0.37, 0.75], [0.5, 1], [0.63, 0.75], [0.75, 0.12], [0.87, 0.75], [1, 1]]) m.addColorStop(p, rgba(c, v * z));
        g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); glow(m, h * 0.0032);
      });
    }
    // ondes à gauche et à droite : elles arrivent des bords avec la lumière
    g.lineJoin = 'round';
    const far = Math.min(W / 2, h * 0.98);
    for (const [side, c, y, size] of WAVES) {
      if (power <= 0.02) break;
      const m = g.createLinearGradient(cx + side * far, 0, cx + side * h * 0.33, 0); m.addColorStop(0, rgba(COL[c], 0)); m.addColorStop(0.35, rgba(COL[c], 0.35 + 0.65 * pulse)); m.addColorStop(0.8, rgba(COL[c], 0.3 + 0.6 * pulse)); m.addColorStop(1, rgba(COL[c], 0));
      wave(cx + side * far, cx + side * h * 0.33, cy + y * h, h * size * (0.03 + 0.075 * pulse), clamp(power * 1.2)); glow(m, h * 0.0026);
    }
    g.globalCompositeOperation = 'source-over';
    // le logo éteint, puis la partie allumée par-dessus
    g.globalAlpha = s.show; g.drawImage(off, x0, y0, w, h);
    q.globalCompositeOperation = 'source-over'; q.clearRect(0, 0, w, h); q.lineWidth = GEO.wide * h * 1.05; q.lineJoin = 'round'; q.strokeStyle = '#fff';
    s.fill.forEach((f, c) => {
      if (f <= 0) return;
      const [n, hx, hy] = head(c, f); q.beginPath(); for (let i = 0; i < n; i++) q.lineTo(CABLES[c].pts[i][0] * w, CABLES[c].pts[i][1] * h); q.lineTo(hx, hy); q.stroke();
    });
    const [sa, sb, sc, sl, sr] = GEO.socle; const mx = (sl + sr) / 2 * w;
    q.globalAlpha = s.socle; q.fillStyle = '#fff';
    q.beginPath(); q.ellipse(mx, sb * h, (sr - sl) / 2 * w * 1.03, (sb - sa) * h * 1.05, 0, Math.PI, 0); q.lineTo(sr * w * 1.02, sc * h * 1.01); q.lineTo(sl * w * 0.9, sc * h * 1.01); q.fill();
    q.globalAlpha = s.nom; q.fillRect(0, (sc + GEO.nom[0]) / 2 * h, w, h);
    q.globalAlpha = 1; q.globalCompositeOperation = 'destination-out'; const [lx, ly, lr] = GEO.led;
    q.beginPath(); q.arc(lx * w, ly * h, lr * w, 0, 7); q.fill();
    q.globalCompositeOperation = 'destination-over'; q.globalAlpha = s.led; q.fill();
    q.globalAlpha = 1; q.globalCompositeOperation = 'source-in'; q.drawImage(lit, 0, 0, w, h);
    g.drawImage(tmp, x0, y0);
    g.globalCompositeOperation = 'lighter';
    if (pulse > 0.02) { g.globalAlpha = 0.3 * pulse * s.show; g.drawImage(tmp, x0, y0); }
    g.globalAlpha = 1;
    // tête de lumière dans chaque câble, et voyant
    const spot = (x, y, r, c, a) => { const m = g.createRadialGradient(x, y, 0, x, y, r); m.addColorStop(0, rgba('#ffffff', a)); m.addColorStop(0.18, rgba(c, a * 0.8)); m.addColorStop(1, rgba(c, 0)); g.fillStyle = m; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
    s.fill.forEach((f, c) => { if (f > 0.001 && f < 0.999) { const [, hx, hy] = head(c, f); spot(x0 + hx, y0 + hy, h * 0.05, COL[c], 0.85); } });
    if (s.led > 0) { const x = x0 + lx * w, y = y0 + ly * h, r = h * 0.075; const m = g.createRadialGradient(x, y, 0, x, y, r); m.addColorStop(0, rgba('#ff2020', 0.55 * s.led)); m.addColorStop(1, rgba('#ff2020', 0)); g.fillStyle = m; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    // la phrase, entre deux petits battements
    g.globalCompositeOperation = 'source-over'; const ty = y0 + h * 1.02, fs = h * 0.03;
    g.font = `600 ${fs}px Archivo, Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = `rgba(238,236,230,${s.nom})`; g.fillText('Le studio des zicos', cx, ty);
    const tw = g.measureText('Le studio des zicos').width / 2 + fs * 0.7;
    if (s.nom > 0.02) { g.globalCompositeOperation = 'lighter'; for (const [side, c] of [[-1, 0], [1, 3]]) { wave(cx + side * (tw + h * 0.11), cx + side * tw, ty, h * (0.006 + 0.016 * pulse), 1); glow(rgba(COL[c], s.nom * (0.4 + 0.6 * pulse)), h * 0.002); } }
  }
  return { draw, end: () => removeEventListener('resize', fit) };
}

function cover() {
  document.getElementById('boot')?.remove();
  const el = document.createElement('div'); el.id = 'boot'; el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `position:fixed;inset:0;z-index:9999;background:${BG};overflow:hidden`;
  document.body.append(el); return el;
}
// un clic ou une touche passe l'animation, sans rien déclencher dans l'app
function onSkip(f) {
  const on = (e) => {
    if (e.type === 'keydown' && /^(Shift|Control|Alt|Meta|AltGraph|F\d+)$/.test(e.key)) return;
    if (e.altKey && e.key === 'F4') return;
    e.preventDefault(); e.stopImmediatePropagation(); f();
  };
  const evs = ['pointerdown', 'keydown']; const hid = () => { if (document.hidden) f(); };
  evs.forEach((n) => addEventListener(n, on, true)); document.addEventListener('visibilitychange', hid);
  return () => { evs.forEach((n) => removeEventListener(n, on, true)); document.removeEventListener('visibilitychange', hid); };
}

let busy = false; // une animation est à l'écran
export const introBusy = () => busy;

// ---------- allumage ----------
// 10 s en tout : le logo sort du noir, la lumière coule (4 s), trois battements, un temps pour en profiter
const BEATS = [0, 1.3, 2.6]; // en secondes ; au dernier : accord de guitare et voyant rouge
const LAST = BEATS.length - 1;
// ready : promesse tenue quand l'app est prête ; la lumière attend au bas des câbles jusque-là
export async function playOn(ready = Promise.resolve(), el = cover()) {
  busy = true; let ok = false, skip = false, wake = () => {};
  ready.then(() => { ok = true; wake(); });
  const off = onSkip(() => { skip = true; wake(); });
  let stage = null, sound = null;
  // fenêtre pas encore montrée (logiciel Windows qui s'ouvre) : on l'attend un peu
  if (document.hidden && introOn()) await within(new Promise((r) => { document.addEventListener('visibilitychange', r, { once: true }); }), 1200).catch(() => {});
  try {
    if (introOn() && !lessMotion() && !document.hidden) { const im = await within(images(), 2500); if (!skip) { stage = makeStage(el, im); sound = makeSound(); } }
  } catch { /* images absentes ou trop lentes : l'app s'ouvre sans animation */ }
  if (stage) {
    document.fonts?.load('600 20px Archivo').catch(() => {});
    await new Promise((done) => {
      let f = 0, prev = 0, t0 = 0, full = 0, n = 0;
      // si l'affichage se fige, on n'attend pas plus longtemps
      let guard = 0; ready.then(() => { guard = setTimeout(end, 14000); });
      function end() { clearTimeout(guard); done(); }
      wake = () => { if (skip) end(); };
      const step = (now) => {
        if (skip) return end();
        if (!t0) t0 = prev = now + 120;
        const t = now - t0; const dt = clamp(now - prev, 0, 50); prev = now;
        if (t > 900) f = Math.min(f + dt / 4000, ok ? 1 : 0.86);
        if (f >= 1 && !full) full = now;
        const a = full ? (now - full) / 1000 : -1;
        if (n <= LAST && a >= BEATS[n]) { sound?.beat(0.7 + 0.15 * n); if (n === LAST) sound?.chord(); n++; }
        const e = 0.35 * f + 0.65 * ease(f);
        stage.draw({
          show: ease(clamp(t / 1300)), fill: [0, 1, 2, 3].map((i) => clamp(e * 1.12 - i * 0.04)), socle: ease(clamp((f - 0.72) / 0.28)),
          nom: full ? ease(clamp(a / 0.8)) : 0, led: a >= BEATS[LAST] ? 1 : 0, beats: full ? BEATS.map((b) => a - b) : [],
        });
        if (a >= 4.2) return end();
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    stage.end();
  }
  if (!ok) await ready;
  off(); busy = false; sound?.close(skip ? 0.03 : 0.5);
  el.style.pointerEvents = 'none'; el.style.transition = `opacity ${skip ? 0.12 : 0.8}s`; el.style.opacity = '0';
  setTimeout(() => el.remove(), skip ? 130 : 820);
}

// ---------- extinction ----------
// 10 s aussi : trois battements, la lumière remonte (4 s), puis le voyant rouge reste seul et s'éteint
// work : ce qui doit être fini avant de fermer (sauvegarde du morceau)
export async function playOff(work = Promise.resolve(), { leave = false } = {}) {
  let saved = false; const wait = Promise.resolve(work).catch(() => {}).then(() => { saved = true; });
  if (busy || !introOn() || lessMotion() || document.hidden) { await wait; return; }
  busy = true; const el = cover(); el.style.opacity = '0'; el.style.transition = 'opacity .35s';
  let skip = false, wake = () => {}; const off = onSkip(() => { skip = true; wake(); });
  let stage = null, sound = null;
  try { stage = makeStage(el, await within(images(), 700)); sound = makeSound(); await within(sound?.ready ?? Promise.resolve(), 250).catch(() => {}); } catch { /* pas d'images : on ferme sans animation */ }
  el.style.opacity = '1';
  if (stage && !skip) {
    await new Promise((done) => {
      const guard = setTimeout(done, 11500); let t0 = 0, dark = false, n = 0; const end = () => { clearTimeout(guard); done(); };
      wake = end;
      const step = (now) => {
        if (skip) return;
        if (!t0) t0 = now;
        const t = (now - t0) / 1000; const f = 1 - ease(clamp((t - 3.3) / 4));
        if (n <= LAST && t >= BEATS[n]) { sound?.beat(1 - 0.15 * n); n++; }
        if (t >= 7 && !dark) { dark = true; sound?.off(); }
        stage.draw({
          show: 1 - ease(clamp((t - 7.8) / 1.1)), fill: [0, 1, 2, 3].map((i) => clamp(f * 1.12 - i * 0.04)), socle: ease(clamp((f - 0.55) / 0.45)),
          nom: 1 - ease(clamp((t - 6.2) / 1.3)), led: t < 9.2 ? 1 : 1 - clamp((t - 9.2) / 0.5), beats: BEATS.map((b) => t - b),
        });
        if (t >= 10) return end();
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    stage.end();
  }
  if (!saved) { const m = document.createElement('p'); m.textContent = 'Enregistrement du morceau…'; m.style.cssText = 'position:absolute;inset:auto 0 12%;margin:0;text-align:center;color:#b9bfcc;font:500 16px Inter,system-ui,sans-serif'; el.append(m); }
  await wait; off(); sound?.close(0.04);
  if (leave) return; // le logiciel se ferme : l'écran reste noir
  busy = false; el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320);
}

// ---------- départ de l'app ----------
let tell; const appReady = new Promise((r) => { tell = r; });
export const ready = () => tell();
export const startIntro = () => playOn(appReady, document.getElementById('boot') ?? cover());
