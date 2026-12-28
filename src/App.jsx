import { useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react';
import * as E from './engine.js';
import { MODELS, IR_CREDIT } from './fx/amps.js';
import { REVERBS, REV_GROUPS, REV_CREDIT } from './fx/reverbs.js';
import { saveMeta, saveAudio, deleteAudio, loadProject, listSongs, deleteSong, blankProject, contentKey, projectToFile, projectFromFile, trackKind, listKits, saveKit, loadKit, deleteKit } from './project.js';
import { samples, forget, refresh, emptyPads, freshen, mergeTake, hitClip, tidyHits, reswing, stretch, stepOf, cleanName, isHat, PAD0, PAD_COLORS, QUANT } from './pads.js';
import * as M from './midi.js';
import { PadPanel, PadStudio, Browser, HitEditor, Hits } from './Pads.jsx';
import Knob, { pct, dec, db, panTxt, CAP } from './Knob.jsx';
import FxBoard, { FxColumn } from './FxBoard.jsx';
import Manual from './Manual.jsx';
import * as I from './intro.js';

const HEAD = 236;   // largeur des en-têtes de pistes
const ROW = 76;     // hauteur d'une piste (64 quand la console est en bas)
const BARS = 64;    // longueur de la règle (mesures)
const APP = location.protocol === 'app:'; // logiciel Windows (sinon : site web)

// ---------- Forme d'onde ----------
const peaksCache = new WeakMap();
function peaksOf(buf, perSec = 200) {
  let p = peaksCache.get(buf);
  if (p && p.perSec === perSec) return p;
  const chans = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i));
  const d = chans[0];
  const n = Math.max(1, Math.ceil(buf.duration * perSec));
  const step = d.length / n;
  const v = new Float32Array(n);
  let mx = 1e-6;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const a = Math.floor(i * step); const b = Math.min(d.length, Math.floor((i + 1) * step));
    for (const ch of chans) for (let k = a; k < b; k++) { const x = Math.abs(ch[k]); if (x > m) m = x; }
    v[i] = m; if (m > mx) mx = m;
  }
  p = { perSec, v, mx };
  peaksCache.set(buf, p);
  return p;
}
function Wave({ buf, offset = 0, len, w, h, color }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    // un dessin trop large resterait vide : au-delà de 16 000 points, on réduit sa finesse
    cv.width = Math.max(1, Math.min(16000, Math.round(w * dpr))); cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d'); g.scale(cv.width / w, dpr); g.clearRect(0, 0, w, h);
    const p = peaksOf(buf);
    g.fillStyle = color;
    const mid = h / 2; const k = (h / 2 - 2) / Math.max(p.mx, 0.05);
    for (let x = 0; x < w; x++) {
      const i = Math.min(p.v.length - 1, Math.floor((offset + (x / w) * (len ?? buf.duration)) * p.perSec));
      const a = Math.max(0.5, p.v[i] * k);
      g.fillRect(x, mid - a, 1, a * 2);
    }
  }, [buf, offset, len, w, h, color]);
  return <canvas ref={ref} style={{ width: w, height: h }} />;
}

// ---------- Mesure du souffle ----------
function NoiseCheck({ p, upd, chan, gain }) {
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState([]); // [guitare ouverte, volume de la guitare à 0]
  const [note, setNote] = useState('');
  const level = (x) => (chan === 'L' ? x.in1 : chan === 'R' ? x.in2 : 20 * Math.log10(10 ** (x.in1 / 20) + 10 ** (x.in2 / 20)));
  async function measure(step) {
    setBusy(true); setNote('');
    const r = await E.measureNoise();
    setBusy(false);
    if (!r) return setNote('Branche d’abord ta guitare.');
    if (!r.steady) return setNote('Une corde a sonné : pose la main sur les cordes et recommence.');
    setM((x) => (step ? [x[0], r] : [r]));
  }
  function apply() {
    const gate = { on: true, th: Math.max(-80, Math.min(-30, Math.round(level(m[0]) + gain + 5))) };
    localStorage.setItem('mp-gate', JSON.stringify(gate));
    upd({ tracks: p.tracks.map((t) => (t.stereo ? t : { ...t, fx: { ...t.fx, gate } })) });
    setNote('✓ Noise Gate allumé sur toutes les pistes de guitare (seuil −' + Math.abs(gate.th) + '), ici et dans tes prochains morceaux.');
  }
  const v = (x) => (x <= -99 ? 'silence' : dec(x, 0) + ' dB');
  const drop = m[1] ? level(m[0]) - level(m[1]) : 0;
  return (
    <div className="noise" id="noise">
      <div className="row">
        <button type="button" id="noise-go" disabled={busy || !E.inputOn()} onClick={() => measure(0)}>{busy ? 'Mesure… ne joue pas' : 'Mesurer le souffle'}</button>
        {m[0] && <button type="button" id="noise-zero" disabled={busy} onClick={() => measure(1)}>Refaire, volume de la guitare à 0</button>}
      </div>
      {!m[0] && !note && <p className="muted small">Guitare branchée, main posée sur les cordes : 3 secondes pour savoir d’où vient le souffle.</p>}
      {m[0] && (
        <>
          <p className="small">Entrée 1 : <b>{v(m[0].in1)}</b> · Entrée 2 : <b>{v(m[0].in2)}</b> <span className="muted">(plus c’est bas, mieux c’est)</span></p>
          {m[1] && <p className="small">Volume de la guitare à 0 : <b>{v(level(m[1]))}</b>. {drop > 6
            ? 'Le souffle vient surtout de la guitare ou du câble : éloigne-toi de l’écran et du chargeur, essaie un autre câble.'
            : 'Le souffle vient surtout de la carte son : baisse un peu son bouton de gain, ou change de prise USB.'}</p>}
          <button type="button" id="noise-fix" className="primary" onClick={apply}>Régler le Noise Gate tout seul</button>
        </>
      )}
      {note && <p className="small">{note}</p>}
    </div>
  );
}

// ---------- Réglages audio ----------
function AudioSetup({ p, upd, onClose, lv }) {
  const [dev, setDev] = useState({ ins: [], outs: [] });
  const [inId, setInId] = useState(localStorage.getItem('mp-in') ?? '');
  const [outId, setOutId] = useState(localStorage.getItem('mp-out') ?? 'default');
  const [chan, setChan] = useState(localStorage.getItem('mp-chan') ?? 'both');
  const [gain, setGain] = useState(+(localStorage.getItem('mp-gain') ?? 0));
  const [info, setInfo] = useState(E.inputOn() ? { ok: true } : null);
  const [err, setErr] = useState('');
  const [intro, setIntro] = useState(I.introOn()); const [introSon, setIntroSon] = useState(I.introSound());
  const refresh = () => E.listDevices().then(setDev).catch(() => {});
  useEffect(() => {
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh);
  }, []);
  // l'entrée montrée dans la liste est toujours celle qui sera branchée, même si l'ancienne n'existe plus
  const inPick = !dev.ins.some((d) => d.deviceId) || dev.ins.some((d) => d.deviceId === inId) ? inId : dev.ins[0].deviceId;
  const plugged = info && E.inputOn();
  useEffect(() => { E.setInput({ channel: chan, gainDb: gain }); localStorage.setItem('mp-chan', chan); localStorage.setItem('mp-gain', gain); }, [chan, gain, info]);
  useEffect(() => { localStorage.setItem('mp-out', outId); E.setOutput(outId).catch(() => setErr('Cette sortie n’est pas disponible.')); }, [outId]);
  async function connect(id = inPick) {
    setErr('');
    try {
      const r = await E.connectInput(id);
      setInfo({ ok: true, ...r });
      if (r.deviceId) { setInId(r.deviceId); localStorage.setItem('mp-in', r.deviceId); }
      refresh();
    } catch (e) {
      setInfo(null);
      setErr(e.name === 'NotAllowedError' ? (APP ? 'Accès refusé : dans Windows, ouvre Paramètres > Confidentialité et sécurité > Microphone, et autorise les applications de bureau (Windows appelle ainsi toutes les entrées audio).' : 'Accès refusé : clique sur le cadenas à gauche de l’adresse et autorise le micro (le navigateur appelle ainsi toutes les entrées audio).')
        : e.name === 'OverconstrainedError' || e.name === 'NotFoundError' ? 'Cette entrée n’est plus branchée : choisis-en une autre dans la liste.' : 'Impossible d’ouvrir l’entrée (' + (e.message || e.name) + ').');
    }
  }
  function test() {
    const c = E.ctx(); const t = c.currentTime + 0.05;
    [196, 247, 294, 392].forEach((f, i) => {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.06); g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.06 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 1.2);
      o.connect(g).connect(c.destination); o.start(t + i * 0.06); o.stop(t + i * 0.06 + 1.3);
    });
  }
  return (
    <div className="modal" role="dialog" aria-label="Réglages audio">
      <div className="modal-box">
        <div className="row between"><h2>Réglages audio</h2><button type="button" onClick={onClose} aria-label="Fermer">✕</button></div>
        <h3>Entrée : guitare</h3>
        {!plugged && <p className="muted">Branche la carte son en USB et la guitare dans son entrée instrument (INST / Hi-Z), puis clique.</p>}
        <div className="row">
          <select id="in-dev" value={inPick} onChange={(e) => { setInId(e.target.value); connect(e.target.value); }}>
            {!dev.ins.length && <option value="">Entrée par défaut</option>}
            {dev.ins.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || 'Entrée ' + (i + 1)}</option>)}
          </select>
          <button type="button" id="connect" className="primary" onClick={() => connect()}>{plugged ? 'Rebrancher' : 'Brancher ma guitare'}</button>
        </div>
        <p className="muted small">Guitare : choisis l’entrée où elle est branchée. Batterie électronique ou clavier : choisis ici le module (branché en USB) ou ta carte son, et mets la piste en « Batterie » ou « Clavier » (stéréo) dans la colonne de gauche.</p>
        <div className="seg">
          {[['L', 'Entrée 1'], ['R', 'Entrée 2'], ['both', 'Les deux']].map(([k, n]) => <button type="button" key={k} aria-pressed={chan === k} onClick={() => setChan(k)}>{n}</button>)}
        </div>
        {chan === 'both' && <p className="warn small">« Les deux » ajoute le souffle de l’entrée vide. Choisis seulement celle de ta guitare (sur une Behringer UM2 : Entrée 2).</p>}
        <label className="field">Niveau d’entrée : {gain > 0 ? '+' : ''}{gain} dB
          <input type="range" min="-12" max="24" step="1" value={gain} onChange={(e) => setGain(+e.target.value)} />
        </label>
        <div className="meter-h"><span style={{ width: Math.min(100, Math.max(0, (20 * Math.log10((lv?.input ?? 0) + 1e-6) + 48) / 48 * 100)) + '%' }} className={(lv?.input ?? 0) > 0.95 ? 'clip' : ''} /></div>
        <p className="muted small">Gratte fort : la barre doit monter haut sans devenir rouge.</p>
        <NoiseCheck p={p} upd={upd} chan={chan} gain={gain} />
        <h3>Sortie : casque ou enceintes</h3>
        <div className="row">
          {E.canPickOutput() && (
            <select id="out-dev" value={dev.outs.some((d) => d.deviceId === outId) ? outId : 'default'} onChange={(e) => setOutId(e.target.value)}>
              {dev.outs.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.deviceId === 'default' ? 'Sortie par défaut de l’ordinateur' : d.label || 'Sortie ' + (i + 1)}</option>)}
            </select>
          )}
          <button type="button" onClick={test}>🔊 Tester le son</button>
        </div>
        <label className="toggle"><input type="checkbox" checked={p.monitor} onChange={(e) => upd({ monitor: e.target.checked })} /> M’entendre jouer (dans la piste armée, avec ses effets)</label>
        {!p.monitor && <p className="warn small">Écoute coupée : tu n’entendras pas ta guitare pendant l’enregistrement.</p>}
        <label className="toggle"><input type="checkbox" checked={!!p.monitorPlay} onChange={(e) => upd({ monitorPlay: e.target.checked })} /> M’entendre aussi pendant la lecture (pour jouer par-dessus sans enregistrer)</label>
        <p className="muted small">Décoché, la guitare en direct est coupée pendant la lecture : plus de souffle de la carte son par-dessus tes pistes.</p>
        {err && <p className="warn">{err}</p>}
        <p className="muted small">Choisis ta carte son en entrée ET en sortie, et branche le casque dessus. Délai total ≈ {E.latencyMs()} ms (compensé automatiquement à l’enregistrement).</p>
        <h3>Animation d’allumage et d’extinction</h3>
        <label className="toggle"><input type="checkbox" id="intro-on" checked={intro} onChange={(e) => { setIntro(e.target.checked); I.setIntro(e.target.checked); }} /> Montrer l’animation {APP ? 'à l’ouverture et à la fermeture' : 'à l’ouverture'}</label>
        <label className="toggle"><input type="checkbox" id="intro-son" checked={introSon} disabled={!intro} onChange={(e) => { setIntroSon(e.target.checked); I.setIntroSound(e.target.checked); }} /> Avec le son</label>
        {intro && (I.lessMotion() ? <p className="muted small">Windows est réglé pour réduire les animations : elle ne se joue pas.</p> : (
          <div className="row">
            <button type="button" id="intro-voir" disabled={E.isRecording()} onClick={() => { E.stop(); I.playOn(); }}>▶ Voir l’allumage</button>
            <button type="button" id="intro-voir-fin" disabled={E.isRecording()} onClick={() => { E.stop(); I.playOff(); }}>▶ Voir l’extinction</button>
          </div>
        ))}
        <p className="muted small">Un clic ou une touche passe l’animation.{APP ? '' : ' Sur le site, le navigateur peut couper le son à l’ouverture, et l’extinction n’existe que dans le logiciel Windows.'}</p>
      </div>
    </div>
  );
}

// ---------- Signature ----------
const SIGNS = ['2/4', '3/4', '4/4', '5/4', '6/4', '7/4', '5/8', '6/8', '7/8', '9/8', '12/8'];
const unitOf = (p) => p.unit ?? (p.beats === 6 ? 8 : 4); // anciens morceaux : 6 temps = 6/8

// ---------- Tempo ----------
// on tape librement ; la valeur est prise dès qu'elle est entre 40 et 240, et corrigée en sortant du champ
function Tempo({ value, onChange }) {
  const [txt, setTxt] = useState(null);
  const done = () => { if (txt != null && +txt) onChange(Math.max(40, Math.min(240, Math.round(+txt)))); setTxt(null); };
  return (
    <input id="bpm" type="number" min="40" max="240" value={txt ?? value} aria-label="Tempo"
      onChange={(e) => { const v = e.target.value; setTxt(v); if (+v >= 40 && +v <= 240) onChange(Math.round(+v)); }}
      onBlur={done} onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} />
  );
}

// ---------- Mastering ----------
function Mastering({ p, upd, lv }) {
  const m = p.mastering;
  const set = (k) => (v) => upd({ mastering: { ...m, [k]: v, preset: 'perso', on: true } });
  const sgn = (v) => (v > 0 ? '+' : '') + dec(v) + ' dB';
  return (
    <div className={'mastering' + (m.on ? ' on' : '')}>
      <div className="row between">
        <b>Mastering</b>
        <button type="button" id="mst-on" className={m.on ? 'on' : ''} aria-pressed={m.on} onClick={() => upd({ mastering: m.preset === 'off' ? { ...E.MASTER_PRESETS.doux, preset: 'doux' } : { ...m, on: !m.on } })}>{m.on ? 'Activé' : 'Coupé'}</button>
      </div>
      <div className="seg mst-presets" role="group" aria-label="Réglages tout prêts">
        {[['off', 'Aucun'], ['doux', 'Doux'], ['rock', 'Rock'], ['fort', 'Fort']].map(([k, n]) => (
          <button type="button" key={k} id={'mst-' + k} aria-pressed={m.preset === k} onClick={() => upd({ mastering: { ...E.MASTER_PRESETS[k], preset: k } })}>{n}</button>
        ))}
      </div>
      <p className="mst-h">Égaliseur</p>
      <div className="mst-row">
        <Knob label="Graves" size={40} cap={CAP.low} value={m.low} min={-6} max={6} step={0.5} def={0} fmt={sgn} onChange={set('low')} />
        <Knob label="Médiums" size={40} cap={CAP.mid} value={m.mid} min={-6} max={6} step={0.5} def={0} fmt={sgn} onChange={set('mid')} />
        <Knob label="Aigus" size={40} cap={CAP.high} value={m.high} min={-6} max={6} step={0.5} def={0} fmt={sgn} onChange={set('high')} />
      </div>
      <p className="mst-h">Dynamique</p>
      <div className="mst-row">
        <Knob id="mst-comp" label="Compression" size={40} cap={CAP.dyn} value={m.comp} def={0.3} fmt={pct} onChange={set('comp')} />
        <Knob id="mst-gain" label="Gain" size={40} cap={CAP.gain} value={m.gain} min={0} max={12} step={0.5} def={3} fmt={sgn} onChange={set('gain')} />
        <Knob label="Plafond" size={40} cap={CAP.vol} value={m.ceiling} min={-6} max={-0.1} step={0.1} def={-1} fmt={(v) => dec(v) + ' dB'} onChange={set('ceiling')} />
      </div>
      <div className="mst-meters">
        <span>Puissance <b id="mst-loud">{lv && lv.loud > -59 ? Math.round(lv.loud) + ' dB' : '—'}</b></span>
        <span>Compression <b>{m.on && lv?.gr ? dec(lv.gr) : '0'} dB</b></span>
      </div>
      <p className="muted small">Repère : un morceau fini sonne fort autour de −12 à −9 dB ici. L’export applique le mastering.</p>
    </div>
  );
}

// ---------- Console de mixage ----------
function BusStrip({ name, color, bus, lv, set, def, children }) {
  return (
    <div className="strip bus" style={{ '--c': color }}>
      <div className="bus-ctl">{children}</div>
      <div className="strip-btns">
        <button type="button" className={'b-m' + (bus.mute ? ' on' : '')} aria-pressed={bus.mute} onClick={() => set({ mute: !bus.mute })} aria-label={'Muet ' + name}>M</button>
      </div>
      <div className="strip-fader">
        <Fader value={bus.ret} def={def} label={'Retour ' + name} onChange={(v) => set({ ret: v })} />
        <Meter v={lv ?? 0} />
      </div>
      <b className="strip-db">{db(bus.ret)}</b>
      <div className="strip-name" style={{ '--c': color }}>{name}</div>
    </div>
  );
}

const SCALE = [['+6', 1.2], ['0', 1], ['−6', 0.5], ['−12', 0.25], ['−24', 0.063], ['−∞', 0]];
function Fader({ id, value, onChange, label, def = 0.8 }) {
  return (
    <div className="fader">
      <div className="fader-scale" aria-hidden="true">{SCALE.map(([n, g]) => <span key={n} style={{ bottom: (g / 1.2) * 100 + '%' }}>{n}</span>)}</div>
      <div className="fader-slot" aria-hidden="true" />
      <input type="range" id={id} className="vfader" min="0" max="1.2" step="0.01" value={value} aria-label={label} aria-orientation="vertical"
      onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(def)} />
    </div>
  );
}
function Meter({ v }) {
  const h = Math.min(100, Math.max(0, (20 * Math.log10(v + 1e-6) + 48) / 48 * 100));
  // le dégradé est fixe sur toute la hauteur : seule la partie allumée se voit
  return <div className="vmeter"><span style={{ height: '100%', clipPath: `inset(${100 - h}% 0 0 0)` }} /></div>;
}
function Mixer({ p, setTrack, upd, sel, setSel, lv, docked }) {
  const ins = [['wah', 'Wah'], ['comp', 'Comp'], ['whammy', 'Whammy'], ['fuzz', 'Fuzz'], ['drive', 'Drive'], ['dist', 'Dist'], ['gate', 'Gate'], ['amp', 'Ampli'], ['eq', 'EQ'], ['phaser', 'Phaser'], ['chorus', 'Chorus'], ['trem', 'Trémolo'], ['delay', 'Delay']];
  return (
    <div className={'mixer' + (docked ? ' docked' : '')}>
      {p.tracks.map((t, i) => (
        <div key={t.id} className={'strip' + (sel === t.id ? ' sel' : '')} style={{ '--c': t.color }} onClick={() => setSel(t.id)}>
          <div className="strip-ins">
            {ins.map(([k, n]) => {
              const on = k === 'amp' ? t.fx.amp.model !== 'none' : t.fx[k]?.on;
              if (!on && !docked && !['comp', 'drive', 'amp', 'phaser', 'chorus', 'delay'].includes(k)) return null;
              return <span key={k} className={on ? 'on' : ''}>{k === 'amp' && on ? MODELS[t.fx.amp.model].name : n}</span>;
            })}
          </div>
          <div className="strip-sends">
            <Knob label="Rév." size={docked ? 26 : 40} cap={CAP.send} value={t.fx.reverb} def={0.15} fmt={pct} onChange={(v) => setTrack(t.id, { fx: { ...t.fx, reverb: v } })} />
            <Knob label="Dly" size={docked ? 26 : 40} cap={CAP.time} value={t.fx.dsend ?? 0} def={0} fmt={pct} onChange={(v) => setTrack(t.id, { fx: { ...t.fx, dsend: v } })} />
            <Knob label="Pan" size={docked ? 26 : 40} cap={CAP.pan} value={t.pan} min={-1} max={1} def={0} fmt={panTxt} onChange={(v) => setTrack(t.id, { pan: v })} />
          </div>
          <div className="strip-btns">
            <button type="button" className={'b-m' + (t.mute ? ' on' : '')} onClick={() => setTrack(t.id, { mute: !t.mute })} aria-pressed={t.mute} aria-label={'Muet ' + t.name}>M</button>
            <button type="button" className={'b-s' + (t.solo ? ' on' : '')} onClick={() => setTrack(t.id, { solo: !t.solo })} aria-pressed={t.solo} aria-label={'Solo ' + t.name}>S</button>
            <button type="button" className={'b-r' + (t.arm ? ' on' : '')} onClick={() => setTrack(t.id, 'arm')} aria-pressed={t.arm} aria-label={'Armer ' + t.name}>●</button>
          </div>
          <div className="strip-fader">
            <Fader id={'fader-' + i} value={t.vol} label={'Volume ' + t.name} onChange={(v) => setTrack(t.id, { vol: v })} />
            <Meter v={lv?.tracks[t.id] ?? 0} />
          </div>
          <b className="strip-db">{db(t.vol)}</b>
          <div className="strip-name" style={{ '--c': t.color }}>{t.name}</div>
        </div>
      ))}
      <BusStrip name="Bus Réverb" def={1} color="#f08a24" bus={p.buses.rev} lv={lv?.rev} set={(o) => upd({ buses: { ...p.buses, rev: { ...p.buses.rev, ...o } } })}>
        <select value={p.reverb} onChange={(e) => upd({ reverb: e.target.value })} aria-label="Type de réverb">
          {REV_GROUPS.map((g) => <optgroup key={g} label={g}>{REVERBS.filter((r) => r.group === g).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</optgroup>)}
        </select>
      </BusStrip>
      <BusStrip name="Bus Delay" def={0.8} color="#e9c63a" bus={p.buses.dly} lv={lv?.dly} set={(o) => upd({ buses: { ...p.buses, dly: { ...p.buses.dly, ...o } } })}>
        <select value={p.buses.dly.div} onChange={(e) => upd({ buses: { ...p.buses, dly: { ...p.buses.dly, div: +e.target.value } } })} aria-label="Valeur du delay">
          <option value="1">1/4</option><option value="0.75">1/8 pointée</option><option value="0.5">1/8</option><option value="0.333">1/8 triolet</option><option value="0.25">1/16</option>
        </select>
        <Knob label="Répét." size={40} cap={CAP.time} value={p.buses.dly.fb} max={0.85} def={0.35} onChange={(v) => upd({ buses: { ...p.buses, dly: { ...p.buses.dly, fb: v } } })} />
      </BusStrip>
      <div className="strip master">
        <div className="strip-ins"><span className={p.mastering.on ? 'on' : ''}>Mastering</span><span className="on">Limiteur</span></div>
        <div className="strip-fader">
          <Fader id="fader-master" value={p.master} def={0.9} label="Volume général" onChange={(v) => upd({ master: v })} />
          <Meter v={lv?.master ?? 0} />
        </div>
        <b className="strip-db">{db(p.master)}</b>
        <div className="strip-name">Master</div>
      </div>
      <Mastering p={p} upd={upd} lv={lv} />
    </div>
  );
}

// ---------- Application ----------
const NOSAVE = '⚠ Sauvegarde automatique impossible (disque plein ?). Fais Ctrl+S pour garder ton morceau dans un fichier.';
export default function App() {
  const [p, setP] = useState(null);
  const [sel, setSel] = useState(null);
  // sélection de prises (plusieurs possibles) ; la dernière choisie sert à la barre d'édition
  const [selClips, setSelClips] = useState([]);
  const clipSel = selClips[selClips.length - 1] ?? null;
  const setClipSel = (id) => setSelClips(id ? [id] : []);
  const clipboard = useRef(null);
  const [band, setBand] = useState(null); // rectangle de sélection à la souris
  const [view, setView] = useState('arrange');
  const [dock, setDock] = useState(localStorage.getItem('mp-dock') !== '0'); // console en bas des pistes
  useEffect(() => { localStorage.setItem('mp-dock', dock ? '1' : '0'); }, [dock]);
  const [zoom, setZoom] = useState(40); // pixels par temps
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rec, setRec] = useState(false);
  const [setup, setSetup] = useState(false);
  const [lv, setLv] = useState(null);
  const [msg, setMsg] = useState('');
  const pRef = useRef(null);
  pRef.current = p;
  const lane = useRef(null);

  // l'app s'ouvre toujours sur un morceau vide ; les morceaux enregistrés restent dans « Mes morceaux »
  const blank = useRef(null); // { id, key } du morceau vide, tant qu'il n'a pas été travaillé
  const startBlank = (list) => { const q = blankProject(list); blank.current = { id: q.id, key: contentKey(q) }; return q; };
  useEffect(() => {
    listSongs().catch(() => []).then((list) => {
      const q = startBlank(list);
      setP(q); setSel(q.tracks[0].id);
      if (list.length) setMsg('Nouveau morceau vide. Pour reprendre un ancien morceau, clique sur « Morceaux ».');
    });
  }, []);
  // enregistre le morceau, sauf si c'est le morceau vide de départ resté intact
  const keep = async (q) => {
    const b = blank.current;
    if (b && b.id === q.id && b.key === contentKey(q)) return;
    if (b && b.id === q.id) blank.current = null;
    if (!(await saveMeta(q))) setMsg(NOSAVE);
  };
  // l'app est affichée : l'animation d'allumage peut finir
  useEffect(() => { if (p) I.ready(); }, [!p]);
  // fermeture du logiciel Windows (desktop/main.cjs) : la prise en cours est finie et gardée, le morceau aussi
  const takeSaved = useRef(null); // son de la dernière prise, en cours d'écriture
  const finish = async () => {
    const nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
    if (E.isRecording()) { E.stop(); for (let i = 0; i < 300 && E.isRecording(); i++) await nap(20); } else if (E.isPlaying()) E.stop();
    await nap(60); // la prise finie est posée dans le morceau
    await takeSaved.current;
    if (pRef.current) await keep(pRef.current);
  };
  useEffect(() => {
    window.sikos = {
      recording: () => E.isRecording(),
      save: () => finish(),
      close: (quick) => { const done = finish(); return (quick ? done : I.playOff(done, { leave: true })).then(() => true); },
    };
    return () => { delete window.sikos; };
  }, []);
  // moteur prêt dès le premier clic
  const started = useRef(null);
  const boot = useCallback(() => (started.current ??= (async () => {
    await E.init();
    E.syncProject(pRef.current);
    // la sortie choisie la dernière fois (carte son) est reprise tout de suite
    const out = localStorage.getItem('mp-out');
    if (out && out !== 'default') await E.setOutput(out).catch(() => setMsg('Ta sortie son habituelle n’est pas branchée : le son passe par la sortie de l’ordinateur.'));
  })()), []);
  // accordeur : le son reste coupé tant qu'il est allumé, dans toutes les vues où on le voit
  const [tuner, setTuner] = useState(false);
  useEffect(() => { E.setTunerMute(tuner && view !== 'help'); }, [tuner, view]);
  useEffect(() => { if (p && started.current) E.syncProject(p); }, [p]);
  // sauvegarde des réglages
  useEffect(() => { if (!p) return undefined; const id = setTimeout(() => keep(p), 400); return () => clearTimeout(id); }, [p]);
  // fenêtre fermée ou cachée : on enregistre tout de suite
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'hidden' && pRef.current) keep(pRef.current); };
    document.addEventListener('visibilitychange', on); window.addEventListener('pagehide', on);
    return () => { document.removeEventListener('visibilitychange', on); window.removeEventListener('pagehide', on); };
  }, []);

  const upd = (o) => setP((x) => ({ ...x, ...o, ...(o.bpm && o.bpm !== x.bpm ? { tracks: x.tracks.map((t) => stretch(t, x.bpm / o.bpm)) } : {}) }));
  const lastW = useRef({});
  const setTrack = (id, o) => {
    // mode « Écrire » : pendant la lecture, les mouvements de volume ou de panoramique sont enregistrés
    if (o && typeof o === 'object' && E.isPlaying()) {
      const t = pRef.current.tracks.find((x) => x.id === id);
      const k = t?.autoWrite;
      if (k && k in o) {
        const now = E.position();
        let from = lastW.current[id];
        if (from == null || now < from || now - from > 1) from = now - 0.05;
        lastW.current[id] = now;
        const pts = (t.auto[k] || []).filter(([tt]) => tt <= from || tt > now);
        pts.push([now, o[k]]);
        pts.sort((a, b) => a[0] - b[0]);
        o = { ...o, auto: { ...t.auto, [k]: pts } };
      }
    }
    setTrackRaw(id, o);
  };
  const setTrackRaw = (id, o) => setP((x) => ({
    ...x,
    tracks: x.tracks.map((t) => (o === 'arm' ? { ...t, arm: t.id === id ? !t.arm : false } : t.id === id ? { ...t, ...o } : t)),
  }));
  useEffect(() => { if (!playing) lastW.current = {}; }, [playing]);

  // position et vumètres
  useEffect(() => {
    let raf;
    const loop = () => {
      setPos(E.position());
      setPlaying(E.isPlaying());
      setRec(E.isRecording());
      if (started.current) setLv(E.levels());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // le projet garde la boucle en temps (noires) ; le moteur la veut en secondes
  const forEngine = (q) => { const bt = 60 / q.bpm; const l = q.loop ?? { on: false, a: 0, b: 16 }; return { ...q, loop: { on: l.on, start: l.a * bt, end: l.b * bt } }; };
  const playP = () => E.play(forEngine(pRef.current));
  function restartIfPlaying() { if (E.isPlaying() && !E.isRecording()) { E.locate(E.position()); playP(); } }
  // prises ou tempo modifiés pendant la lecture : on l'entend tout de suite
  const heard = p ? p.bpm + '/' + p.beats + '/' + unitOf(p) : '';
  useEffect(() => { const id = setTimeout(restartIfPlaying, 150); return () => clearTimeout(id); }, [heard]);
  // prise déplacée, coupée, ajoutée… : elle change sans arrêter la lecture
  const laid = p ? p.tracks.map((t) => t.clips.map((c) => [c.id, c.start, c.offset, c.len, c.gain, c.fin, c.fout].join()).join(';')).join('|') : '';
  useEffect(() => { const id = setTimeout(() => { if (pRef.current) E.resync(pRef.current); }, 150); return () => clearTimeout(id); }, [laid]);
  // réglage ou frappe de pads : pareil, et tout de suite
  const padRevs = p ? p.tracks.map((t) => t.clips.map((c) => (c.hits ? c.id + c.rev : '')).join()).join('|') : '';
  useEffect(() => { if (pRef.current) E.resync(pRef.current); }, [padRevs]);
  function toggleLoop() { const l = pRef.current.loop ?? { on: false, a: 0, b: 16 }; setP((x) => ({ ...x, loop: { ...l, on: !l.on } })); setTimeout(restartIfPlaying, 0); }
  async function togglePlay() {
    await boot();
    if (E.isPlaying()) E.stop(); else playP();
  }
  async function toggleRec() {
    await boot();
    // encore Rec : l'enregistrement finit, la musique continue (Stop arrête tout)
    if (E.isRecording()) { E.punchOut(); return; }
    let q = pRef.current; const fly = E.isPlaying();
    const onPads = q.tracks.find((t) => t.arm)?.kind === 'pads';
    if (onPads && !q.tracks.find((t) => t.arm).pads.some(Boolean)) { setMsg('Mets d’abord des sons sur les pads.'); return; }
    if (!onPads && !E.inputOn()) { setSetup(true); setMsg('Branche d’abord ta guitare dans les réglages audio.'); return; }
    if (!q.tracks.some((t) => t.arm)) { setMsg('Arme une piste (bouton ●) pour enregistrer dessus.'); return; }
    setMsg('');
    const ok = E.record(onPads ? forEngine(q) : q, (r) => {
      if (!r) { setMsg(onPads ? 'Aucune frappe : rien n’a été gardé.' : 'Prise trop courte : rien n’a été gardé.'); return; }
      const id = 'c' + Date.now().toString(36);
      if (r.hits) {
        // la prise est arrondie à la mesure entière (Grille allumée), pour se recopier et tourner juste
        const bar = (60 / pRef.current.bpm) * pRef.current.beats; let len = r.len;
        if (pRef.current.snap && !r.loop) len = Math.max(1, Math.ceil(len / bar - 0.2), Math.floor(r.last / bar + 1e-6) + 1) * bar;
        const take = { id, start: r.start, len, hits: r.hits };
        setP((x) => ({ ...x, tracks: x.tracks.map((t) => (t.id === r.track ? freshen({ ...t, clips: mergeTake(t.clips, take) }) : t)) }));
        setClipSel(id);
        return;
      }
      takeSaved.current = saveAudio(id, r.buffer).then((done) => { if (!done) setMsg(NOSAVE); });
      const clip = { id, aid: id, start: r.start, buffer: r.buffer, offset: 0, len: r.buffer.duration, gain: 1, fin: 0, fout: 0 };
      setP((x) => ({ ...x, tracks: x.tracks.map((t) => (t.id === r.track ? { ...t, clips: [...t.clips, clip] } : t)) }));
      setClipSel(id);
    }, { step: stepOf(q, quant), swing: quant === '24' ? 0 : q.tracks.find((t) => t.arm)?.swing ?? 0, bar: (60 / q.bpm) * q.beats, fly });
    if (!ok) setMsg('Enregistrement impossible : ferme puis rouvre SiK.os.');
  }
  function toStart() {
    if (E.isRecording()) E.stop();
    const was = E.isPlaying();
    if (!E.isRecording()) { E.locate(0); setPos(0); if (was) playP(); return; }
    // la prise se termine d'abord, puis retour au début
    const id = setInterval(() => { if (!E.isRecording()) { clearInterval(id); E.locate(0); } }, 20);
    setTimeout(() => clearInterval(id), 3000);
  }
  // ---------- Export du mixage : WAV ou MP3 ----------
  const [exp, setExp] = useState(null); // fenêtre d'export ouverte
  const [expFmt, setExpFmt] = useState(() => { try { return JSON.parse(localStorage.getItem('mp-export')) ?? { format: 'wav', kbps: 320 }; } catch { return { format: 'wav', kbps: 320 }; } });
  useEffect(() => { localStorage.setItem('mp-export', JSON.stringify(expFmt)); }, [expFmt]);
  async function exportWav() { await boot(); setExp({ busy: null }); }
  async function doExport() {
    const { format, kbps } = expFmt;
    setExp({ busy: 'Mixage en cours…' });
    let blob;
    try { blob = await E.exportMix(pRef.current, { format, kbps, onProgress: (x) => setExp({ busy: 'Encodage MP3… ' + Math.round(x * 100) + ' %' }) }); } catch (e) { setExp(null); setMsg('Export impossible (' + (e.message || e.name) + ').'); return; }
    if (!blob) { setExp(null); setMsg('Rien à exporter : enregistre d’abord une piste.'); return; }
    const name = fileName() + (format === 'mp3' ? '.mp3' : '.wav');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setExp(null);
    setMsg(`✓ Mixage téléchargé : « ${name} » (${dec(blob.size / 1048576)} Mo), dans tes Téléchargements.`);
  }
  const allClips = (q) => q.tracks.flatMap((t) => t.clips.map((c) => ({ t, c })));
  function deleteClip(id) {
    const q = pRef.current;
    const hit = allClips(q).find(({ c }) => c.id === id);
    if (!hit) return;
    // le son n'est effacé que si plus aucune prise ne s'en sert
    if (!allClips(q).some(({ c }) => c.id !== id && c.aid === hit.c.aid)) deleteAudio(hit.c.aid);
    setP((x) => ({ ...x, tracks: x.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== id) })) }));
    setClipSel(null);
  }
  // effacer plusieurs prises : le son n'est supprimé que s'il ne sert plus
  function deleteClips(ids) {
    const q = pRef.current;
    const gone = allClips(q).filter(({ c }) => ids.includes(c.id));
    const left = allClips(q).filter(({ c }) => !ids.includes(c.id));
    new Set(gone.map(({ c }) => c.aid)).forEach((aid) => { if (!left.some(({ c }) => c.aid === aid)) deleteAudio(aid); });
    setP((x) => ({ ...x, tracks: x.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !ids.includes(c.id)) })) }));
    setSelClips([]);
  }
  // copie d'un bloc de prises : chacune garde sa piste et son écart avec la première
  function blockOf(ids) {
    const items = allClips(pRef.current).filter(({ c }) => ids.includes(c.id));
    if (!items.length) return null;
    const a = Math.min(...items.map(({ c }) => c.start));
    const b = Math.max(...items.map(({ c }) => c.start + c.len));
    return { a, b, items: items.map(({ t, c }) => ({ track: t.id, row: pRef.current.tracks.indexOf(t), clip: c, rel: c.start - a })) };
  }
  function pasteBlock(blk, at) {
    const q = pRef.current;
    // son absent de ce morceau (prise effacée depuis, ou copiée d'un autre morceau) : il est enregistré à nouveau
    const used = new Set(allClips(q).map(({ c }) => c.aid)); const again = new Map();
    const aidFor = (c) => {
      if (used.has(c.aid)) return c.aid;
      if (!again.has(c.aid)) { const aid = newId(); again.set(c.aid, aid); saveAudio(aid, c.buffer).then((done) => { if (!done) setMsg(NOSAVE); }); }
      return again.get(c.aid);
    };
    const made = blk.items.map((it) => {
      const t = q.tracks.find((x) => x.id === it.track) ?? q.tracks[it.row]; const id = newId(); let clip = it.clip;
      // frappes collées sur une piste sans pads (autre morceau) : elles deviennent une prise de son ordinaire
      if (clip.hits && !t.pads?.some(Boolean)) { const { hits, dur, rev, ...rest } = clip; clip = { ...rest, aid: 'son-' + clip.id }; }
      return { track: t.id, clip: { ...clip, id, aid: clip.hits ? id : aidFor(clip), start: Math.max(0, at + it.rel) } };
    });
    setP((x) => ({ ...x, tracks: x.tracks.map((t) => freshen({ ...t, clips: [...t.clips, ...made.filter((m) => m.track === t.id).map((m) => m.clip)] })) }));
    setSelClips(made.map((m) => m.clip.id));
    return made.length;
  }
  // décalage d'une recopie : la longueur du bloc, arrondie à la mesure entière quand la grille est allumée
  function dupOffset(len) {
    const q = pRef.current;
    if (!q.snap) return len;
    const bar = (60 / q.bpm) * q.beats;
    return Math.max(1, Math.ceil(len / bar - 0.08)) * bar;
  }
  function duplicateSel() {
    if (selClips.length <= 1) { duplicateClip(); return; }
    const blk = blockOf(selClips);
    if (blk) { const n = pasteBlock(blk, blk.a + dupOffset(blk.b - blk.a)); setMsg(`✓ ${n} prises recopiées à la suite, calées sur la mesure.`); }
  }
  function copySel() {
    const blk = blockOf(selClips);
    if (blk) { clipboard.current = blk; setMsg(`✓ ${blk.items.length} prise${blk.items.length > 1 ? 's' : ''} copiée${blk.items.length > 1 ? 's' : ''} : place le curseur et fais Ctrl+V.`); }
  }
  function cutSel() {
    const blk = blockOf(selClips);
    if (blk) { clipboard.current = blk; deleteClips(selClips); setMsg(`✓ ${blk.items.length} prise${blk.items.length > 1 ? 's' : ''} coupée${blk.items.length > 1 ? 's' : ''} : place le curseur et fais Ctrl+V.`); }
  }
  function pasteAtCursor() {
    if (!clipboard.current) { setMsg('Rien à coller : choisis des prises et fais Ctrl+C.'); return; }
    const n = pasteBlock(clipboard.current, snapS(E.position()));
    setMsg(`✓ ${n} prise${n > 1 ? 's' : ''} collée${n > 1 ? 's' : ''} au curseur.`);
  }
  const selectAll = () => setSelClips(allClips(pRef.current).map(({ c }) => c.id));

  const updClip = (id, o) => setP((x) => ({ ...x, tracks: x.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === id ? { ...c, ...(typeof o === 'function' ? o(c) : o) } : c)) })) }));
  const newId = () => 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // couper la prise choisie au niveau du curseur
  function splitClip(id = clipSel) {
    const at = E.position();
    const hit = allClips(pRef.current).find(({ c }) => c.id === id);
    if (!hit) return;
    const { t, c } = hit;
    const cut = at - c.start;
    if (cut <= 0.02 || cut >= c.len - 0.02) { setMsg('Place le curseur à l’intérieur de la prise pour la couper.'); return; }
    const a = { ...c, len: cut, fout: 0 };
    const b = { ...c, id: newId(), start: at, offset: (c.offset || 0) + cut, len: c.len - cut, fin: 0 };
    setP((x) => ({ ...x, tracks: x.tracks.map((tt) => (tt.id !== t.id ? tt : { ...tt, clips: tt.clips.flatMap((cc) => (cc.id === c.id ? [a, b] : [cc])) })) }));
    setClipSel(b.id);
  }
  function duplicateClip(id = clipSel) {
    const hit = allClips(pRef.current).find(({ c }) => c.id === id);
    if (!hit) return;
    const { t, c } = hit;
    const d = { ...c, id: newId(), start: c.start + dupOffset(c.len) };
    setP((x) => ({ ...x, tracks: x.tracks.map((tt) => (tt.id !== t.id ? tt : { ...tt, clips: [...tt.clips, d] })) }));
    setClipSel(d.id);
  }
  // ---------- Pads : samples, frappes, MPC ----------
  const [padSel, setPadSel] = useState(0);
  const [browsing, setBrowsing] = useState(false);
  const [padTab, setPadTab] = useState('pads'); // boîte à rythmes : pads, ou intérieur de la prise
  const [gridOn, setGridOn] = useState(false); // grille des frappes, à la place de la console du bas
  const [quant, setQuant] = useState(localStorage.getItem('mp-quant') ?? '16'); // recalage pendant l'enregistrement
  const [fullHit, setFullHit] = useState(localStorage.getItem('mp-full') === '1');
  const [midi, setMidi] = useState([]);
  const [learn, setLearn] = useState(null);
  const [kits, setKits] = useState([]);
  const padApi = useRef({}); const brHook = useRef(null);
  useEffect(() => { listKits().then(setKits); }, []);
  useEffect(() => { localStorage.setItem('mp-quant', quant); localStorage.setItem('mp-full', fullHit ? '1' : '0'); }, [quant, fullHit]);
  const [, setPadTick] = useState(0); // redessine l'écran du pad quand son nouveau son est prêt
  // un sample, un volume ou une frappe a changé : le son des prises de pads est refait
  useEffect(() => {
    if (!p) return undefined;
    refresh(p.tracks, (fresh) => { setPadTick((n) => n + 1); setP((x) => { const tracks = x.tracks.map(fresh); return tracks.some((t, i) => t !== x.tracks[i]) ? { ...x, tracks } : x; }); });
    return undefined;
  }, [p]);
  // un fichier lâché à côté d'un pad ne doit pas remplacer la page
  useEffect(() => { const no = (e) => e.preventDefault(); window.addEventListener('dragover', no); window.addEventListener('drop', no); return () => { window.removeEventListener('dragover', no); window.removeEventListener('drop', no); }; }, []);
  // les pads jouent la piste Pads choisie, sinon celle qui est armée, sinon la première
  const padTrack = () => { const l = pRef.current.tracks.filter((t) => t.kind === 'pads'); return l.find((t) => t.id === sel) ?? l.find((t) => t.arm) ?? l[0]; };
  const decoded = useRef(new Map());
  async function decode(f) {
    await boot();
    const file = await f.file(); const key = [file.name, file.size, file.lastModified].join('|'); const m = decoded.current;
    if (!m.has(key)) { m.set(key, await E.ctx().decodeAudioData(await file.arrayBuffer())); if (m.size > 24) m.delete(m.keys().next().value); }
    return m.get(key);
  }
  const setPads = (id, fn) => setP((x) => ({ ...x, tracks: x.tracks.map((t) => (t.id === id ? { ...t, pads: fn(t.pads) } : t)) }));
  // le son d'un pad remplacé n'est effacé que si plus rien ne s'en sert
  const dropSounds = (id, aids) => { const q = pRef.current; for (const aid of new Set(aids)) if (!q.tracks.some((t) => t.id !== id && t.pads?.some((x) => x?.aid === aid))) { forget(aid); deleteAudio(aid); } };
  async function assign(i, list, next = false) {
    const t = padTrack(); if (!t || !list.length) return;
    const bad = []; let n = 0;
    for (const f of list.slice(0, 16 - i)) {
      let b; try { b = await decode(f); } catch { bad.push(f.name); continue; }
      const aid = newId(); samples.set(aid, b);
      if (!(await saveAudio(aid, b))) setMsg(NOSAVE);
      const at = i + n++; const old = pRef.current.tracks.find((x) => x.id === t.id)?.pads[at];
      setPads(t.id, (pads) => pads.map((q, j) => (j === at ? { ...PAD0, aid, name: cleanName(f.name), gain: old?.gain ?? PAD0.gain, choke: isHat(f.name) } : q)));
      if (old) dropSounds(t.id, [old.aid]);
      if (list.length === 1) setTimeout(() => hitPad(at, 0.8), 60);
    }
    if (bad.length) setMsg('Ce fichier ne se lit pas : ' + bad.join(', '));
    // depuis l'explorateur : le pad vide suivant est prêt pour le prochain son
    if (next && n) setPadSel((s) => { const pads = pRef.current.tracks.find((x) => x.id === t.id)?.pads ?? []; for (let k = 1; k < 16; k++) if (!pads[(s + k) % 16] && (s + k) % 16 !== i) return (s + k) % 16; return s; });
  }
  function hitPad(i, v, late = 0) {
    const t = padTrack(); if (!t) return;
    M.flash(i);
    if (!started.current) boot(); // premier son : le moteur démarre
    E.strike(t, i, fullHit ? 1 : v, late);
  }
  const setHits = (id, hits) => { const s = { hits }; setP((x) => ({ ...x, tracks: x.tracks.map((t) => (t.clips.some((c) => c.id === id) ? freshen({ ...t, clips: t.clips.map((c) => (c.id === id ? { ...c, ...s } : c)) }) : t)) })); };
  function setKind(kind) {
    const id = sel;
    setP((x) => ({ ...x, tracks: x.tracks.map((t) => (t.id === id ? { ...trackKind(t, kind), arm: kind === 'pads' ? true : t.arm } : kind === 'pads' ? { ...t, arm: false } : t)) }));
    if (kind === 'pads') { setPadSel(0); setBrowsing(true); setTuner(false); setView('fx'); } else setBrowsing(false);
  }
  // la grille ne sert qu'aux prochaines frappes : celles déjà là gardent leur place
  const barNow = () => (60 / pRef.current.bpm) * pRef.current.beats;
  const swingOn = (q, swing) => (q === '0' || q === '24' ? 0 : swing);
  function pickQuant(q) { setQuant(q); E.recGrid(stepOf(pRef.current, q), swingOn(q, padTrack()?.swing ?? 0)); }
  function pickSwing(swing, c) {
    const t = padTrack(); const step = stepOf(pRef.current, quant);
    setP((x) => ({ ...x, tracks: x.tracks.map((y) => (y.id === t.id ? { ...y, swing } : y)) })); E.recGrid(step, swingOn(quant, swing));
    if (c && step && quant !== '24') setHits(c.id, reswing(c, step, t.swing ?? 0, swing, barNow()));
  }
  // recaler une prise : seulement quand on le demande
  function tidyClip(c, t) { setHits(c.id, tidyHits(c, stepOf(pRef.current, quant), swingOn(quant, t.swing ?? 0), barNow())); }
  function setBars(id, n) {
    const len = n * (60 / pRef.current.bpm) * pRef.current.beats;
    setP((x) => ({ ...x, tracks: x.tracks.map((t) => (t.clips.some((c) => c.id === id) ? freshen({ ...t, clips: t.clips.map((c) => (c.id === id ? { ...c, len, dur: Math.max(c.dur, (c.offset || 0) + len) } : c)) }) : t)) }));
  }
  // prise de pads montrée dans la boîte à rythmes : la choisie, sinon celle sous le curseur, sinon la première
  const padClip = (t) => { const l = t.clips.filter((c) => c.hits); return l.find((c) => c.id === clipSel) ?? l.find((c) => pos >= c.start && pos < c.start + c.len) ?? [...l].sort((a, b) => a.start - b.start)[0] ?? null; };
  function blankRhythm(hits = []) {
    const t = padTrack(); const q = pRef.current; if (!t || E.isRecording()) return;
    const bar = (60 / q.bpm) * q.beats; const start = Math.round(E.position() / bar) * bar; const id = newId();
    if (t.clips.some((c) => c.start < start + bar * 2 - 0.01 && c.start + c.len > start + 0.01)) { setMsg('Il y a déjà une prise ici : place le curseur à un endroit libre de la piste.'); return; }
    setP((x) => ({ ...x, tracks: x.tracks.map((y) => (y.id === t.id ? freshen({ ...y, clips: [...y.clips, hitClip(id, start, bar * 2, hits)] }) : y)) }));
    setClipSel(id);
  }
  async function keepKit(name) {
    const t = padTrack();
    if (kits.some((k) => k.name === name) && !confirm(`Remplacer le kit « ${name} » ?`)) return;
    try { await saveKit(name, t.pads); setKits(await listKits()); setMsg(`✓ Kit « ${name} » gardé pour tous tes morceaux.`); } catch { setMsg('Ce kit n’a pas pu être gardé (disque plein ?).'); }
  }
  async function openKit(id) {
    const t = padTrack(); if (t.pads.some(Boolean) && !confirm('Remplacer les sons des 16 pads par ce kit ?')) return;
    await boot(); const pads = await loadKit(id).catch(() => null); if (!pads) { setMsg('Ce kit ne s’ouvre pas.'); return; }
    const old = t.pads.filter(Boolean).map((q) => q.aid); setPads(t.id, () => pads); dropSounds(t.id, old);
  }
  async function dropKit(id) { if (!confirm(`Supprimer le kit « ${kits.find((k) => k.id === id)?.name} » ?`)) return; await deleteKit(id); setKits(await listKits()); }
  async function plugMidi(on) {
    if (!on) { M.disconnectMidi(); setMidi([]); return; }
    try { const l = await M.connectMidi(); setMidi([...l]); setMsg(l.length ? '✓ Branché : ' + l.join(', ') + '.' : 'Aucun contrôleur trouvé : branche le MPC en USB et ferme le logiciel MPC, puis recommence.'); } catch (e) { setMsg(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'Accès au MPC refusé : clique sur le cadenas à gauche de l’adresse et autorise les appareils MIDI.' : e.message || 'Le MIDI ne démarre pas.'); }
  }
  // déjà branché la dernière fois : on le reprend au premier clic
  const midiBack = useRef(false);
  const backMidi = () => { if (midiBack.current) return; midiBack.current = true; if (localStorage.getItem('mp-midi') === '1') M.connectMidi().then((l) => setMidi([...l])).catch(() => {}); };
  function moveBy(sec) {
    if (E.isRecording()) return;
    const at = Math.max(0, Math.round((E.position() + sec) / Math.abs(sec)) * Math.abs(sec)); const was = E.locate(at); setPos(at); if (was) playP();
  }
  padApi.current = {
    hit: (i, v) => { setPadSel(i); hitPad(i, v); }, assign, decode, setHits, blank: blankRhythm, saveKit: keepKit, openKit, dropKit, midi: plugMidi, setFull: setFullHit, browse: setBrowsing, setQuant: pickQuant, setSwing: pickSwing, tidy: tidyClip, setBars, pick: setPadSel,
    setPad: (i, o) => { const t = padTrack(); if (t) setPads(t.id, (pads) => pads.map((q, j) => (j === i && q ? { ...q, ...o } : q))); },
    clear: (i) => { const t = padTrack(); const q = t?.pads[i]; if (!q) return; setPads(t.id, (pads) => pads.map((x, j) => (j === i ? null : x))); dropSounds(t.id, [q.aid]); },
    learn: (i) => { setLearn(i); M.learnPad(i); },
  };
  // branché une fois ; passe toujours par les fonctions du moment
  const midiNow = useRef({});
  midiNow.current = {
    pad: (i, v, late) => { hitPad(i, v, late); setPadSel(i); },
    learned: () => { setLearn(null); setMsg('✓ Pad relié.'); },
    change: (l, busy) => { setMidi([...l]); if (busy) setMsg('Un appareil MIDI est déjà pris par un autre logiciel : ferme le logiciel MPC, puis rebranche.'); },
    jog: (d) => { if (browsing && brHook.current) brHook.current.move(d); else moveBy(Math.sign(d) * (60 / pRef.current.bpm)); },
    button: (b) => {
      if (setup || songs || exp || stems) return;
      const bt = 60 / pRef.current.bpm; const bar = bt * pRef.current.beats;
      if (b === 'play') { if (!E.isPlaying()) togglePlay(); } else if (b === 'playstart') { if (!E.isRecording()) { E.stop(); E.locate(0); togglePlay(); } } else if (b === 'stop') E.stop();
      else if (b === 'rec') toggleRec(); else if (b === 'home') toStart(); else if (b === 'ok') { if (browsing) brHook.current?.ok(); }
      else if (b === 'browse') { if (padTrack()?.id === sel) setBrowsing(!browsing); } else moveBy((b.startsWith('bar') ? bar : bt) * (b.endsWith('+') ? 1 : -1));
    },
  };
  useEffect(() => { M.setMidiHandlers(Object.fromEntries(['pad', 'learned', 'change', 'jog', 'button'].map((k) => [k, (...a) => midiNow.current[k](...a)]))); }, []);
  const padColors = p ? (padTrack()?.pads ?? emptyPads()).map((q, i) => (q ? PAD_COLORS[i] : null)) : null;
  useEffect(() => { if (padColors) M.lights(padColors); }, [padColors?.join()]);
  // ---------- Morceaux ----------
  const [songs, setSongs] = useState(null); // liste affichée dans la fenêtre « Mes morceaux »
  const fileIn = useRef(null);
  // changer de morceau pendant un enregistrement ferait perdre la prise
  const busyRec = () => { if (E.isRecording()) setMsg('Arrête d’abord l’enregistrement (Espace).'); return E.isRecording(); };
  const pickFile = () => { if (!busyRec()) fileIn.current?.click(); };
  async function showSongs() { if (busyRec()) return; await keep(pRef.current); setSongs(await listSongs()); }
  function switchTo(q) {
    E.stop();
    pRef.current.tracks.forEach((t) => E.removeTrackChain(t.id));
    E.locate(0); setPos(0); setClipSel(null);
    setP(q); setSel(q.tracks[0].id);
  }
  async function newSong() {
    await keep(pRef.current);
    switchTo(startBlank(await listSongs())); setSongs(null);
    setMsg('Nouveau morceau vide. Tes autres morceaux sont gardés dans « Morceaux ».');
  }
  async function openSong(id) {
    if (id === pRef.current.id) { setSongs(null); return; }
    await keep(pRef.current);
    const q = await loadProject(id);
    if (!q) { setMsg('Impossible d’ouvrir ce morceau.'); return; }
    switchTo(q); setSongs(null); setMsg('');
  }
  async function removeSong(id, name) {
    if (!confirm(`Supprimer définitivement « ${name} » et toutes ses prises ?`)) return;
    // on quitte le morceau avant de l'effacer : sa sauvegarde automatique ne peut pas le faire revenir
    if (id === pRef.current.id) switchTo(startBlank((await listSongs()).filter((x) => x.id !== id)));
    await deleteSong(id).catch(() => setMsg('Suppression impossible.'));
    setSongs(await listSongs());
  }
  const fileName = () => ((pRef.current.name || 'morceau').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim() || 'morceau');
  async function saveFile() {
    const blob = projectToFile(pRef.current);
    const name = fileName() + '.sikos';
    try {
      if (window.showSaveFilePicker) {
        const h = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Projet SiK.os', accept: { 'application/octet-stream': ['.sikos'] } }] });
        const w = await h.createWritable(); await w.write(blob); await w.close();
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
      setMsg('✓ Projet enregistré dans le fichier « ' + name + ' ».');
    } catch (e) { if (e.name !== 'AbortError') setMsg('Enregistrement impossible (' + (e.message || e.name) + ').'); }
  }
  // ---------- Pistes séparées : un WAV par piste, rangés dans un dossier du PC ----------
  const [stems, setStems] = useState(null); // { raw, project, mix, busy, done }
  const safe = (x) => (x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim();
  async function exportStems() {
    const q = pRef.current;
    const opt = stems;
    const list = q.tracks.map((t, i) => ({ t, i })).filter(({ t }) => t.clips.length);
    if (!list.length) { setMsg('Rien à exporter : enregistre d’abord une piste.'); setStems(null); return; }
    let dir = null;
    if (window.showDirectoryPicker) {
      try { dir = await window.showDirectoryPicker({ id: 'multipiste', mode: 'readwrite', startIn: 'documents' }); } catch (e) { if (e.name === 'AbortError') return; }
    }
    const song = safe(q.name) || 'morceau';
    const write = async (name, blob) => {
      if (dir) { const h = await dir.getFileHandle(name, { create: true }); const w = await h.createWritable(); await w.write(blob); await w.close(); }
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); await new Promise((r) => setTimeout(r, 600)); URL.revokeObjectURL(a.href); }
    };
    try {
      let n = 0;
      for (const { t, i } of list) {
        setStems({ ...opt, busy: `Piste ${i + 1} / ${q.tracks.length} : ${t.name}…` });
        const blob = await E.exportStem(q, t.id, opt.raw);
        await write(`${song} - ${String(i + 1).padStart(2, '0')} ${safe(t.name) || 'Piste'}${opt.raw ? ' (brut)' : ''}.wav`, blob); n++;
      }
      if (opt.mix) { setStems({ ...opt, busy: 'Mixage complet…' }); await write(`${song} - Mixage.wav`, await E.exportMix(q)); n++; }
      if (opt.project) { await write(`${song}.sikos`, projectToFile(q)); n++; }
      setStems({ ...opt, busy: null, done: `✓ ${n} fichier${n > 1 ? 's' : ''} ${dir ? 'rangé' + (n > 1 ? 's' : '') + ' dans le dossier « ' + dir.name + ' »' : 'dans tes Téléchargements'}.` });
    } catch (e) { setStems({ ...opt, busy: null, done: 'Export interrompu (' + (e.message || e.name) + ').' }); }
  }

  async function openFile(f) {
    if (!f || busyRec()) return;
    try {
      await keep(pRef.current);
      const q = await projectFromFile(await f.arrayBuffer());
      switchTo(q); setSongs(null);
      setMsg('✓ « ' + q.name + ' » ouvert et ajouté à tes morceaux.');
    } catch { setMsg('Ce fichier n’est pas un projet SiK.os.'); }
  }

  // raccourcis clavier
  const closeModal = () => { if (setup) setSetup(false); else if (songs) setSongs(null); else if (exp && !exp.busy) setExp(null); else if (stems && !stems.busy) setStems(null); };
  // (useLayoutEffect : pris en compte à l'instant où la fenêtre s'affiche)
  useLayoutEffect(() => {
    const on = (e) => {
      // une fenêtre est ouverte : Échap la ferme, les autres raccourcis attendent
      if (setup || songs || exp || stems) { if (e.key === 'Escape') closeModal(); else if ((e.ctrlKey || e.metaKey) && /^[so]$/i.test(e.key)) e.preventDefault(); return; }
      const ctrl = e.ctrlKey || e.metaKey;
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); saveFile(); return; }
      if (e.key === 'F1') { e.preventDefault(); setView((v) => (v === 'help' ? 'arrange' : 'help')); return; }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'o' || e.key === 'O')) { e.preventDefault(); pickFile(); return; }
      if (e.target.closest('input[type=text], select, textarea')) return;
      if (e.target.closest('input[type=number]') && e.key !== ' ') return;
      // un fader ou un potard garde ses touches de réglage ; les lettres restent des raccourcis
      if (e.target.closest('input, [role=slider]') && /^(Arrow|Page|Home|End|Tab)/.test(e.key)) return;
      const edit = view === 'arrange'; // les prises ne s'éditent que là où on les voit
      if (ctrl && !(edit && /^[acdvx]$/i.test(e.key))) return;
      if (e.key === ' ') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'r' || e.key === 'R' || e.key === '*') toggleRec();
      else if (e.key === 'Home' || e.key === ',') toStart();
      else if (edit && (e.key === 'Delete' || e.key === 'Backspace') && selClips.length) deleteClips(selClips);
      else if (ctrl) {
        const k = e.key.toLowerCase();
        if (k === 'a') { e.preventDefault(); selectAll(); } else if (k === 'v') { e.preventDefault(); pasteAtCursor(); } else if (selClips.length) {
          e.preventDefault();
          if (k === 'd') duplicateSel(); else if (k === 'c') copySel(); else cutSel();
        }
      }
      else if (e.key === 'Escape') setSelClips([]);
      else if (edit && (e.key === 'x' || e.key === 'X') && clipSel) splitClip();
      else if (e.key === 'c' || e.key === 'C') upd({ click: !pRef.current.click });
      else if (e.key === 'l' || e.key === 'L') toggleLoop();
      else if (e.key === 'Tab') { e.preventDefault(); setView((v) => (v === 'arrange' ? 'mixer' : v === 'mixer' ? 'fx' : 'arrange')); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const beat = p ? 60 / p.bpm : 0.5;
  const pxs = zoom / beat; // pixels par seconde
  const bars = useMemo(() => {
    if (!p) return BARS;
    let end = 0;
    for (const t of p.tracks) for (const c of t.clips) end = Math.max(end, c.start + c.len);
    return Math.max(BARS, Math.ceil(end / (beat * p.beats)) + 8);
  }, [p, beat]);
  // pendant la lecture, la vue tourne la page quand le curseur atteint le bord droit
  const scroller = useRef(null); const lastX = useRef(0);
  const [stick, setStick] = useState(null); // aimant : trait montré quand une prise est collée
  useEffect(() => {
    const el = scroller.current; const x = pos * pxs;
    if (el && playing) { const right = el.scrollLeft + el.clientWidth - HEAD - 24; if (lastX.current <= right && x > right) el.scrollLeft = x - 40; else if (x < el.scrollLeft && lastX.current > x) el.scrollLeft = Math.max(0, x - 40); }
    lastX.current = x;
  }, [pos]);
  if (!p) return <div className="loading">Chargement…</div>;
  const width = bars * p.beats * zoom;
  const barAt = (s) => { const b = s / beat; return `${Math.floor(b / p.beats) + 1}.${Math.floor(b % p.beats) + 1}`; };
  const time = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const selT = p.tracks.find((t) => t.id === sel);
  const rowH = dock && view === 'arrange' ? 64 : ROW;
  const loop = p.loop ?? { on: false, a: 0, b: 4 * p.beats };
  const snapS = (s) => (p.snap ? Math.round(s / (beat / 2)) * (beat / 2) : s);

  // aimant (bouton Grille allumé, Alt pour s'en passer) : bords de la boucle, des autres prises, et curseur
  const magnetsFor = (ids) => {
    const l = pRef.current.loop;
    return [0, E.position(), ...(l ? [l.a * beat, l.b * beat] : []), ...allClips(pRef.current).filter(({ c }) => !ids.includes(c.id)).flatMap(({ c }) => [c.start, c.start + c.len])];
  };
  // points : bords de la prise qui peuvent coller ; renvoie le décalage à ajouter, ou null
  const pull = (points, magnets, px = 10) => {
    let best = null;
    for (const s of points) for (const m of magnets) { const d = m - s; if (Math.abs(d) * pxs <= px && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: m }; }
    return best;
  };

  // déplacement d'une prise
  // mode : move (déplacer), left / right (raccourcir), fin / fout (fondus)
  function dragClip(e, t, c, mode = 'move') {
    e.stopPropagation();
    setSel(t.id);
    if (mode === 'move' && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      setSelClips((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]));
      return;
    }
    const group = mode === 'move' && selClips.includes(c.id) && selClips.length > 1 ? selClips : null;
    if (!group) setClipSel(c.id); else setSelClips([...selClips.filter((x) => x !== c.id), c.id]);
    const starts = group ? new Map(allClips(pRef.current).filter(({ c: cc }) => group.includes(cc.id)).map(({ c: cc }) => [cc.id, cc.start])) : null;
    const minStart = starts ? Math.min(...starts.values()) : 0;
    const x0 = e.clientX;
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    const full = c.buffer.duration;
    const magnets = magnetsFor(group ?? [c.id]);
    const lines = (s) => { const g = beat / 2; return Math.round(s / g) * g; };
    const move = (ev) => {
      let d = (ev.clientX - x0) / pxs;
      const free = !pRef.current.snap || ev.altKey;
      if (mode === 'move') {
        const k = free ? null : pull([c.start + d, c.start + d + c.len], magnets);
        if (k) d += k.d; else if (!free) d = snapS(c.start + d) - c.start;
        setStick(k ? k.at : null);
      } else if (mode === 'left' || mode === 'right') {
        // en étirant : les bords d'abord, puis les traits de la grille s'ils sont tout près
        const edge = (mode === 'left' ? c.start : c.start + c.len) + d;
        const k = free ? null : pull([edge], magnets) ?? pull([edge], [lines(edge)], 5);
        const lo = mode === 'left' ? Math.max(0, c.start - (c.offset || 0)) : c.start + 0.05;
        const hi = mode === 'left' ? c.start + c.len - 0.05 : c.start + full - (c.offset || 0);
        const ok = k && k.at >= lo - 1e-6 && k.at <= hi + 1e-6; // une prise ne s'étire pas au-delà de ce qui a été enregistré
        if (ok) d += k.d;
        setStick(ok ? k.at : null);
      }
      if (mode === 'move' && group) {
        // tout le groupe bouge du même écart, calé sur la prise tenue
        const dd = Math.max(-minStart, d);
        setP((x) => ({ ...x, tracks: x.tracks.map((tt) => ({ ...tt, clips: tt.clips.map((cc) => (starts.has(cc.id) ? { ...cc, start: starts.get(cc.id) + dd } : cc)) })) }));
      } else if (mode === 'move') updClip(c.id, { start: Math.max(0, c.start + d) });
      else if (mode === 'right') updClip(c.id, { len: Math.max(0.05, Math.min(full - (c.offset || 0), c.len + d)) });
      else if (mode === 'left') {
        const dd = Math.max(-(c.offset || 0), -c.start, Math.min(c.len - 0.05, d));
        updClip(c.id, { start: c.start + dd, offset: (c.offset || 0) + dd, len: c.len - dd });
      } else if (mode === 'fin') updClip(c.id, { fin: Math.max(0, Math.min(c.len, (c.fin || 0) + d)) });
      else if (mode === 'fout') updClip(c.id, { fout: Math.max(0, Math.min(c.len, (c.fout || 0) - d)) });
    };
    const up = () => { setStick(null); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }
  const AUTO = { vol: [0, 1.2, (v) => db(v) + ' dB'], pan: [-1, 1, panTxt] };
  function autoEdit(e, t) {
    e.stopPropagation();
    const k = t.show;
    const [lo, hi] = AUTO[k];
    const box = e.currentTarget.getBoundingClientRect();
    const at = (ev) => [Math.max(0, (ev.clientX - box.left) / pxs), Math.min(hi, Math.max(lo, lo + (1 - (ev.clientY - box.top) / box.height) * (hi - lo)))];
    const pts = [...(t.auto[k] || [])];
    const hitR = 7 / pxs;
    let idx = pts.findIndex(([tt, vv]) => Math.abs(tt - at(e)[0]) < hitR && Math.abs((vv - at(e)[1]) / (hi - lo)) < 0.12);
    if (idx < 0) { pts.push(at(e)); pts.sort((a, b) => a[0] - b[0]); idx = pts.findIndex((q) => q[0] === at(e)[0]); }
    setTrackRaw(t.id, { auto: { ...t.auto, [k]: [...pts] } });
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const [tt, vv] = at(ev);
      const prev = pts[idx - 1]?.[0] ?? 0; const next = pts[idx + 1]?.[0] ?? Infinity;
      pts[idx] = [Math.min(next - 0.001, Math.max(prev + 0.001, tt)), vv];
      setTrackRaw(t.id, { auto: { ...t.auto, [k]: [...pts] } });
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }

  // double-clic : efface le point
  function autoErase(e, t) {
    const k = t.show; const [lo, hi] = AUTO[k];
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left; const y = e.clientY - box.top;
    const d = ([tt, vv]) => Math.hypot(tt * pxs - x, (1 - (vv - lo) / (hi - lo)) * box.height - y);
    const pts = t.auto[k] || [];
    const near = pts.reduce((m, q) => (!m || d(q) < d(m) ? q : m), null);
    if (near && d(near) < 12) setTrackRaw(t.id, { auto: { ...t.auto, [k]: pts.filter((q) => q !== near) } });
  }

  // zone de boucle : créer (glisser dans la bande), déplacer, ou tirer un bord ; calée sur les temps
  function loopDrag(e, mode = 'new') {
    e.stopPropagation();
    const box = lane.current.getBoundingClientRect();
    const beatAt = (ev) => { const x = Math.max(0, (ev.clientX - box.left) / zoom); return p.snap ? Math.round(x) : Math.round(x * 4) / 4; };
    const l0 = pRef.current.loop ?? { on: false, a: 0, b: 16 };
    const b0 = beatAt(e);
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const b = beatAt(ev);
      let n;
      if (mode === 'new') n = { a: Math.min(b0, b), b: Math.max(b0, b), on: true };
      else if (mode === 'a') n = { ...l0, a: Math.min(b, l0.b - 0.25) };
      else if (mode === 'b') n = { ...l0, b: Math.max(b, l0.a + 0.25) };
      else { const d = b - b0; const a = Math.max(0, l0.a + d); n = { ...l0, a, b: a + (l0.b - l0.a) }; }
      setP((x) => ({ ...x, loop: { ...n, on: true } })); // toucher à la zone active la boucle
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
      const l = pRef.current.loop;
      if (mode === 'new' && l && l.b - l.a < 0.25) setP((x) => ({ ...x, loop: l0 })); // simple clic : rien ne change
      setTimeout(restartIfPlaying, 0);
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }

  function laneDown(e, t) {
    setSel(t.id);
    const x0 = e.clientX; const y0 = e.clientY;
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    const before = add ? selClips : [];
    let moved = false;
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return;
      moved = true;
      const r = { l: Math.min(x0, ev.clientX), r: Math.max(x0, ev.clientX), t: Math.min(y0, ev.clientY), b: Math.max(y0, ev.clientY) };
      setBand(r);
      const hit = [...document.querySelectorAll('.clip[data-id]')].filter((n) => {
        const b = n.getBoundingClientRect();
        return b.right > r.l && b.left < r.r && b.bottom > r.t && b.top < r.b;
      }).map((n) => n.dataset.id);
      setSelClips([...new Set([...before, ...hit])]);
    };
    const up = (ev) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
      setBand(null);
      if (!moved) { if (!add) setSelClips([]); seek(ev); }
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }

  function seek(e) {
    if (E.isRecording()) return;
    const r = lane.current.getBoundingClientRect();
    const s = Math.max(0, (e.clientX - r.left) / pxs);
    const was = E.locate(snapS(s));
    setPos(snapS(s));
    if (was) playP();
  }

  const browserOn = browsing && selT?.kind === 'pads' && view !== 'help';
  const hitSel = selClips.length === 1 ? allClips(p).find(({ c }) => c.id === clipSel && c.hits) : null; // prise de pads choisie
  const recNow = rec ? E.recording() : null;
  return (
    <div className="daw" onPointerDown={() => { boot(); backMidi(); }}>
      {/* barre de transport */}
      <header className="tbar">
        <div className="brand-col">
          <div className="brand"><img className="logo-img" src="logo-petit.png" alt="" aria-hidden="true" /><span>SiK<i className="rec-dot">.</i>os</span></div>
          <button type="button" id="v-help" aria-pressed={view === 'help'} onClick={() => setView(view === 'help' ? 'arrange' : 'help')} title="Mode d’emploi (F1)">📖 Mode d’emploi</button>
        </div>
        <input className="song-name" type="text" value={p.name} onChange={(e) => upd({ name: e.target.value })} aria-label="Nom du morceau" />
        <div className="transport" role="group" aria-label="Transport">
          <button type="button" id="t-start" title="Retour au début (Début)" onClick={toStart}>⏮</button>
          <button type="button" id="t-stop" title="Stop" onClick={() => E.stop()}>■</button>
          <button type="button" id="t-play" className={playing && !rec ? 'on' : ''} title="Lecture / Stop (Espace)" onClick={togglePlay}>▶</button>
          <button type="button" id="t-rec" className={'rec' + (rec ? ' on' : '')} title="Enregistrer (R), même en pleine lecture. Encore une fois : fin de la prise, la musique continue" onClick={toggleRec}>●</button>
        </div>
        <div className="lcd" aria-live="off">
          <div><small>MESURE</small><b id="lcd-bar">{barAt(pos)}</b></div>
          <div><small>TEMPS</small><b>{time(pos)}</b></div>
          <div><small>TEMPO</small>
            <span className="bpm">
              <button type="button" onClick={() => upd({ bpm: Math.max(40, p.bpm - 1) })} aria-label="Tempo moins">−</button>
              <Tempo value={p.bpm} onChange={(bpm) => upd({ bpm })} />
              <button type="button" onClick={() => upd({ bpm: Math.min(240, p.bpm + 1) })} aria-label="Tempo plus">+</button>
            </span>
          </div>
          <div><small>SIGNATURE</small>
            <select id="sign" value={p.beats + '/' + unitOf(p)} onChange={(e) => { const [beats, unit] = e.target.value.split('/').map(Number); upd({ beats, unit }); }} title="Mesures en /8 : le tempo compte les croches" aria-label="Temps par mesure">{SIGNS.map((s) => <option key={s}>{s}</option>)}</select>
          </div>
        </div>
        <div className="tb-toggles">
          <button type="button" id="t-loop" className={loop?.on ? 'on' : ''} aria-pressed={!!loop?.on} onClick={toggleLoop} title="Lecture en boucle (L) — glisse dans la règle pour choisir la zone">⟲ Boucle</button>
          <button type="button" id="t-click" className={p.click ? 'on' : ''} aria-pressed={p.click} onClick={() => upd({ click: !p.click })} title="Métronome (C)">♩ Clic</button>
          <button type="button" id="t-count" className={p.countIn ? 'on' : ''} aria-pressed={p.countIn} onClick={() => upd({ countIn: !p.countIn })} title="Une mesure de décompte avant d’enregistrer">1-2-3-4</button>
          <button type="button" className={p.snap ? 'on' : ''} aria-pressed={p.snap} onClick={() => upd({ snap: !p.snap })} title="Caler les prises sur la grille">⌗ Grille</button>
        </div>
        <div className="tb-right">
          <div className="seg" role="group" aria-label="Vue">
            <button type="button" id="v-arrange" aria-pressed={view === 'arrange'} onClick={() => setView('arrange')}>Arrangement</button>
            <button type="button" id="v-mixer" aria-pressed={view === 'mixer'} onClick={() => setView('mixer')}>Console</button>
            <button type="button" id="v-fx" aria-pressed={view === 'fx'} onClick={() => setView('fx')} title={selT?.kind === 'pads' ? 'Boîte à rythmes de la piste choisie' : 'Ampli et pédalier de la piste choisie (double-clic sur une piste)'}>{selT?.kind === 'pads' ? 'Pads' : 'Effets'}</button>
            {view === 'arrange' && <button type="button" id="b-dock" aria-pressed={dock} onClick={() => setDock(!dock)} title="Afficher la console sous les pistes">▤ Console en bas</button>}
          </div>
          <button type="button" id="audio-setup" className={E.inputOn() ? 'in-ok' : 'in-off'} onClick={async () => { await boot(); setSetup(true); }}>
            <i className="dot" /> {E.inputOn() ? 'Guitare branchée' : 'Réglages audio'}
          </button>
          <button type="button" id="b-master" className={p.mastering.on ? 'on' : ''} onClick={() => setView('mixer')} title="Mastering (dans la console)">Mastering</button>
          <button type="button" id="export" onClick={exportWav} title="Le mixage complet en un fichier WAV ou MP3">⤓ Exporter</button>
          <button type="button" id="export-stems" onClick={async () => { await boot(); setStems({ raw: false, project: true, mix: true }); }} title="Un fichier WAV par piste, rangés dans un dossier de ton PC">⤓ Pistes</button>
          <button type="button" id="b-songs" onClick={showSongs} title="Mes morceaux : ouvrir, créer, enregistrer">📁 Morceaux</button>
          <button type="button" id="b-open" onClick={pickFile} title="Ouvrir un morceau enregistré sur le PC (Ctrl+O)">📂 Ouvrir</button>
          <button type="button" id="b-save" onClick={saveFile} title="Enregistrer le projet dans un fichier (Ctrl+S)">💾 Enregistrer</button>
          <input ref={fileIn} type="file" accept=".sikos,.multipiste" hidden onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </header>
      {msg && <div className="msg" role="status">{msg} <button type="button" onClick={() => setMsg('')} aria-label="Fermer">✕</button></div>}

      <div className={'body' + (view === 'help' ? ' full' : browserOn ? ' with-br' : '')}>
        {view === 'help' ? <Manual /> : <FxColumn t={selT} p={p} tuner={tuner} setTuner={setTuner} setKind={setKind} setT={(o) => setTrack(sel, o)}>
          {selT?.kind === 'pads' && view !== 'fx' && <PadPanel t={selT} sel={padSel} api={padApi} midi={midi} learn={learn} browsing={browsing} open={() => setView('fx')} />}
        </FxColumn>}
        {view === 'help' ? null : view === 'arrange' ? (
          <section className={'arrange' + (dock ? ' with-dock' : '')}>
            <div className="arr-scroll" ref={scroller}>
              <div className="arr-inner" style={{ width: HEAD + width }}>
                {/* règle */}
                <div className="ruler" style={{ paddingLeft: HEAD }}>
                  <div className="ruler-head" style={{ width: HEAD }}>
                    <label className="zoom">Zoom <input type="range" min="12" max="120" value={zoom} onChange={(e) => setZoom(+e.target.value)} /></label>
                  </div>
                  <div className="ruler-col" style={{ width }}>
                    <div className="loop-zone" onPointerDown={(e) => loopDrag(e)} title="Glisse ici pour choisir la zone de boucle">
                      {loop && (
                        <div className={'loop-band' + (loop.on ? ' on' : '')} style={{ left: loop.a * zoom, width: (loop.b - loop.a) * zoom }} onPointerDown={(e) => loopDrag(e, 'move')}>
                          <i className="lh l" onPointerDown={(e) => loopDrag(e, 'a')} /><i className="lh r" onPointerDown={(e) => loopDrag(e, 'b')} />
                        </div>
                      )}
                    </div>
                    <div className="ruler-lane" onPointerDown={seek} ref={lane}>
                      {Array.from({ length: bars }, (_, b) => <span key={b} style={{ left: b * p.beats * zoom }}>{b + 1}</span>)}
                    </div>
                  </div>
                </div>
                {/* pistes */}
                {p.tracks.map((t, i) => (
                  <div key={t.id} className={'track' + (sel === t.id ? ' sel' : '')} style={{ '--c': t.color, height: rowH }}>
                    <div className="thead" style={{ width: HEAD }} onPointerDown={() => setSel(t.id)} onDoubleClick={(e) => { if (!e.target.closest('input, button')) setView('fx'); }} title="Double-clic : ampli et pédalier de la piste">
                      <span className="tnum">{i + 1}</span>
                      <input type="text" className="tname" value={t.name} onChange={(e) => setTrack(t.id, { name: e.target.value })} aria-label={'Nom de la piste ' + (i + 1)} />
                      <div className="tbtns">
                        <button type="button" id={'arm-' + i} className={'b-r' + (t.arm ? ' on' : '')} aria-pressed={t.arm} title="Armer pour enregistrer" onClick={() => setTrack(t.id, 'arm')}>●</button>
                        <button type="button" id={'mute-' + i} className={'b-m' + (t.mute ? ' on' : '')} aria-pressed={t.mute} title="Muet" onClick={() => setTrack(t.id, { mute: !t.mute })}>M</button>
                        <button type="button" id={'solo-' + i} className={'b-s' + (t.solo ? ' on' : '')} aria-pressed={t.solo} title="Solo" onClick={() => setTrack(t.id, { solo: !t.solo })}>S</button>
                        <button type="button" id={'auto-' + i} className={'b-a' + (t.show ? ' on' : '')} title="Afficher l’automation (volume, puis panoramique)"
                          onClick={() => setTrackRaw(t.id, { show: t.show === null || t.show === undefined ? 'vol' : t.show === 'vol' ? 'pan' : null, autoWrite: null })}>{t.show === 'pan' ? 'Pan' : 'A'}</button>
                        {t.show && <button type="button" id={'write-' + i} className={'b-w' + (t.autoWrite ? ' on' : '')} title="Écrire : enregistre tes mouvements pendant la lecture"
                          onClick={() => setTrackRaw(t.id, { autoWrite: t.autoWrite ? null : t.show })}>W</button>}
                        {t.stereo && <span className="st-mini" title="Piste stéréo">ST</span>}
                        <span className="fxbadge" title="Effets actifs">{[t.fx.wah?.on && 'Wah', t.fx.comp.on && 'C', t.fx.whammy?.on && 'Wh', t.fx.fuzz?.on && 'Fz', t.fx.drive.on && 'OD', t.fx.dist?.on && 'Dist', t.fx.gate?.on && 'NG', t.fx.amp.model !== 'none' && MODELS[t.fx.amp.model].name, t.fx.eq?.on && 'EQ', t.fx.phaser.on && 'Ph', t.fx.chorus.on && 'Ch', t.fx.trem?.on && 'Tr', t.fx.delay.on && 'Dl'].filter(Boolean).join(' · ')}</span>
                      </div>
                      <input type="range" className="hvol" min="0" max="1.2" step="0.01" value={t.vol} onChange={(e) => setTrack(t.id, { vol: +e.target.value })} aria-label={'Volume ' + t.name} />
                      <div className="hmeter"><span style={{ width: Math.min(100, Math.max(0, (20 * Math.log10((lv?.tracks[t.id] ?? 0) + 1e-6) + 48) / 48 * 100)) + '%' }} /></div>
                    </div>
                    <div className="lane" style={{ width, backgroundSize: `${zoom}px 100%, ${zoom * p.beats}px 100%` }} onPointerDown={(e) => laneDown(e, t)}>
                      {t.clips.map((c) => {
                        const w = Math.max(2, Math.round(c.len * pxs));
                        const fi = (c.fin || 0) * pxs; const fo = (c.fout || 0) * pxs;
                        return (
                          <div key={c.id} data-id={c.id} className={'clip' + (selClips.includes(c.id) ? ' sel' : '')} style={{ left: c.start * pxs, width: c.len * pxs }}
                            onPointerDown={(e) => dragClip(e, t, c)} onDoubleClick={c.hits ? () => { setSel(t.id); setClipSel(c.id); setPadTab('grid'); setView('fx'); } : undefined} title={(c.hits ? 'Double-clic : entrer dedans et décaler les frappes · ' : '') + "Glisser pour déplacer · bords : raccourcir · coins du haut : fondus · deux prises qui se chevauchent se fondent l’une dans l’autre"}>
                            <span className="clip-name">{t.name}{c.gain && Math.abs(c.gain - 1) > 0.01 ? ` (${db(c.gain)} dB)` : ''}</span>
                            {c.hits ? <Hits c={c} pads={t.pads} pxs={pxs} w={w} h={rowH - 24} /> : <Wave buf={c.buffer} offset={c.offset || 0} len={c.len} w={w} h={rowH - 22} color="rgba(0,0,0,.55)" />}
                            <svg className="fades" width={w} height={rowH - 8} aria-hidden="true">
                              {fi > 1 && <path d={`M0 ${rowH - 8} L${fi} 0 L0 0 Z`} />}
                              {fo > 1 && <path d={`M${w} ${rowH - 8} L${w - fo} 0 L${w} 0 Z`} />}
                            </svg>
                            <i className="edge l" onPointerDown={(e) => dragClip(e, t, c, 'left')} />
                            <i className="edge r" onPointerDown={(e) => dragClip(e, t, c, 'right')} />
                            <i className="fh in" style={{ left: Math.max(0, fi - 5) }} onPointerDown={(e) => dragClip(e, t, c, 'fin')} title="Fondu d’entrée" />
                            <i className="fh out" style={{ right: Math.max(0, fo - 5) }} onPointerDown={(e) => dragClip(e, t, c, 'fout')} title="Fondu de sortie" />
                          </div>
                        );
                      })}
                      {t.show && (() => {
                        const [lo, hi, fmt] = AUTO[t.show];
                        const pts = t.auto[t.show] || [];
                        const h = rowH - 2;
                        const y = (v) => (1 - (v - lo) / (hi - lo)) * h;
                        const base = t.show === 'vol' ? t.vol : t.pan;
                        const line = pts.length ? [[0, pts[0][1]], ...pts, [width / pxs, pts[pts.length - 1][1]]] : [[0, base], [width / pxs, base]];
                        return (
                          <svg className={'autolane' + (t.autoWrite ? ' write' : '')} width={width} height={h} onPointerDown={(e) => autoEdit(e, t)} onDoubleClick={(e) => autoErase(e, t)}>
                            <polyline points={line.map(([tt, vv]) => `${tt * pxs},${y(vv)}`).join(' ')} />
                            {pts.map(([tt, vv], i) => <circle key={i} cx={tt * pxs} cy={y(vv)} r="5"><title>{fmt(vv)}</title></circle>)}
                            <text x="8" y={h - 6}>{t.show === 'vol' ? 'Volume' : 'Panoramique'} · clic : ajouter un point · double-clic : l’effacer{t.autoWrite ? ' · ÉCRITURE : bouge le fader pendant la lecture' : ''}</text>
                          </svg>
                        );
                      })()}
                      {recNow?.track === t.id && <div className="clip recording" style={{ left: recNow.start * pxs, width: Math.max(2, (pos - recNow.start) * pxs) }}><span className="clip-name">● Enregistrement</span></div>}
                    </div>
                  </div>
                ))}
                {loop?.on && <div className="loop-shade" style={{ left: HEAD + loop.a * zoom, width: (loop.b - loop.a) * zoom }} />}
                {stick != null && <div className="stick" style={{ left: HEAD + stick * pxs }} />}
                <div className="playhead" style={{ left: HEAD + pos * pxs }} />
              </div>
            </div>
            {(() => {
              if (selClips.length > 1) return (
                <footer className="hint clipbar">
                  <b>{selClips.length} prises sélectionnées</b>
                  <button type="button" id="sel-dup" onClick={duplicateSel}>⧉ Recopier à la suite (Ctrl+D)</button>
                  <button type="button" id="sel-copy" onClick={copySel}>Copier (Ctrl+C)</button>
                  <button type="button" id="sel-paste" onClick={pasteAtCursor}>Coller au curseur (Ctrl+V)</button>
                  <button type="button" id="sel-del" onClick={() => deleteClips(selClips)}>🗑 Effacer (Suppr)</button>
                  <span className="muted">Glisser une prise du groupe les déplace toutes · Échap : désélectionner</span>
                </footer>
              );
              const hit = allClips(p).find(({ c }) => c.id === clipSel);
              if (!hit) return (
                <footer className="hint">Glisser sur les pistes : sélectionner des prises · Ctrl+A : tout · Espace : lecture/stop · R : enregistrer · L : boucle · Début : retour au début · C : métronome · X : couper en deux au curseur · Ctrl+D : dupliquer · Suppr : effacer · Tab : console</footer>
              );
              const c = hit.c;
              return (
                <footer className="hint clipbar">
                  <b style={{ color: hit.t.color }}>Prise : {hit.t.name}</b>
                  {c.hits && (
                    <>
                      <button type="button" id="clip-grid" className={gridOn ? 'on' : ''} aria-pressed={gridOn} onClick={() => { setGridOn(!gridOn); setDock(true); }}>▦ Grille des frappes</button>
                      <label title="Pour tes prochaines frappes. Celles déjà enregistrées ne bougent pas">Grille <select id="clip-quant" value={quant} onChange={(e) => pickQuant(e.target.value)}>{QUANT.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                      <button type="button" id="clip-tidy" title={quant === '0' ? 'Remet les frappes de cette prise comme tu les as jouées' : 'Met toutes les frappes de cette prise sur la grille choisie'} onClick={() => tidyClip(c, hit.t)}>{quant === '0' ? 'Comme joué' : 'Caler tout'}</button>
                      {c.hits.some((x) => x[1] === padSel) && <button type="button" id="clip-padoff" onClick={() => setHits(c.id, c.hits.filter((x) => x[1] !== padSel))}>Enlever le pad {padSel + 1}</button>}
                    </>
                  )}
                  <button type="button" id="clip-split" onClick={() => splitClip()}>✂ Couper en deux (X)</button>
                  <button type="button" id="clip-dup" onClick={() => duplicateClip()}>⧉ Dupliquer (Ctrl+D)</button>
                  <button type="button" onClick={copySel}>Copier (Ctrl+C)</button>
                  <button type="button" onClick={pasteAtCursor}>Coller (Ctrl+V)</button>
                  <button type="button" id="clip-loop" onClick={() => { const bt = 60 / p.bpm; setP((x) => ({ ...x, loop: { on: true, a: Math.round((c.start / bt) * 4) / 4, b: Math.round(((c.start + c.len) / bt) * 4) / 4 } })); setTimeout(restartIfPlaying, 0); }}>⟲ Boucler sur la prise</button>
                  <Knob id="clip-gain" label="Volume prise" size={32} cap={CAP.vol} value={20 * Math.log10(c.gain ?? 1)} min={-24} max={12} step={0.5} def={0} fmt={(v) => (v > 0 ? '+' : '') + dec(v) + ' dB'} onChange={(v) => updClip(c.id, { gain: 10 ** (v / 20) })} />
                  <Knob label="Fondu entrée" size={32} cap={CAP.time} value={c.fin || 0} max={Math.min(5, c.len)} step={0.01} def={0} fmt={(v) => dec(v, 2) + ' s'} onChange={(v) => updClip(c.id, { fin: v })} />
                  <Knob label="Fondu sortie" size={32} cap={CAP.time} value={c.fout || 0} max={Math.min(5, c.len)} step={0.01} def={0} fmt={(v) => dec(v, 2) + ' s'} onChange={(v) => updClip(c.id, { fout: v })} />
                  <button type="button" id="clip-del" onClick={() => deleteClip(clipSel)}>🗑 Effacer (Suppr)</button>
                </footer>
              );
            })()}
            {dock && gridOn && hitSel ? <div className="dock"><HitEditor key={hitSel.c.id} c={hitSel.c} t={hitSel.t} p={p} api={padApi} quant={quant} pos={pos} /></div> : dock && (
              <div className="dock" aria-label="Console">
                <Mixer p={p} setTrack={setTrack} upd={upd} sel={sel} setSel={setSel} lv={lv} docked />
              </div>
            )}
          </section>
        ) : view === 'fx' && selT?.kind === 'pads' ? (
          <PadStudio key={selT.id} tab={padTab} setTab={setPadTab} t={selT} p={p} sel={padSel} api={padApi} midi={midi} learn={learn} full={fullHit} browsing={browsing} kits={kits} quant={quant} clip={padClip(selT)} pos={pos} playing={playing} lv={lv} setT={(o) => setTrack(sel, o)} />
        ) : view === 'fx' ? (
          <FxBoard t={selT} tuner={tuner} setTuner={setTuner} setT={(o) => setTrack(sel, o)} p={p} lv={lv} snaps={p.snaps ?? Array(8).fill(null)} setSnaps={(x) => upd({ snaps: x })} />
        ) : (
          <section className="mixer-wrap">
            <Mixer p={p} setTrack={setTrack} upd={upd} sel={sel} setSel={setSel} lv={lv} />
          </section>
        )}
        {browserOn && <Browser api={padApi} hook={brHook} sel={padSel} />}
      </div>
      <footer className="credits">{IR_CREDIT} · {REV_CREDIT}</footer>
      {band && <div className="selband" style={{ left: band.l, top: band.t, width: band.r - band.l, height: band.b - band.t }} />}
      {exp && (
        <div className="modal" role="dialog" aria-label="Exporter le mixage">
          <div className="modal-box">
            <div className="row between"><h2>Exporter le mixage</h2>{!exp.busy && <button type="button" onClick={() => setExp(null)} aria-label="Fermer">✕</button>}</div>
            <p className="muted">Tout le morceau mixé, avec les effets et le mastering, en un seul fichier.</p>
            <div className="seg" role="group" aria-label="Format">
              <button type="button" id="fmt-wav" aria-pressed={expFmt.format === 'wav'} onClick={() => setExpFmt({ ...expFmt, format: 'wav' })}>WAV</button>
              <button type="button" id="fmt-mp3" aria-pressed={expFmt.format === 'mp3'} onClick={() => setExpFmt({ ...expFmt, format: 'mp3' })}>MP3</button>
            </div>
            {expFmt.format === 'mp3' ? (
              <>
                <div className="seg" role="group" aria-label="Qualité MP3">
                  {[[192, '192 kbps (léger)'], [256, '256 kbps'], [320, '320 kbps (meilleur)']].map(([k, n]) => (
                    <button type="button" key={k} id={'kbps-' + k} aria-pressed={expFmt.kbps === k} onClick={() => setExpFmt({ ...expFmt, kbps: k })}>{n}</button>
                  ))}
                </div>
                <p className="muted small">MP3 : fichier environ 5 à 8 fois plus léger, parfait pour l’envoyer par message ou l’écouter sur ton téléphone. Il perd un tout petit peu de qualité.</p>
              </>
            ) : <p className="muted small">WAV : la qualité maximale, sans perte — idéal pour garder ou retravailler. Fichier plus lourd (environ 11 Mo par minute).</p>}
            {exp.busy ? <p className="good">⏳ {exp.busy}</p> : <button type="button" id="exp-go" className="primary" onClick={doExport}>⤓ Exporter en {expFmt.format.toUpperCase()}</button>}
          </div>
        </div>
      )}
      {stems && (
        <div className="modal" role="dialog" aria-label="Exporter les pistes">
          <div className="modal-box">
            <div className="row between"><h2>Exporter les pistes</h2>{!stems.busy && <button type="button" onClick={() => setStems(null)} aria-label="Fermer">✕</button>}</div>
            <p className="muted">Un fichier WAV (24 bits) par piste enregistrée, tous de la même longueur et calés depuis le début : il suffit de les poser au début d’un autre logiciel pour qu’ils tombent juste.</p>
            <div className="seg" role="group" aria-label="Son des pistes">
              <button type="button" id="stems-fx" aria-pressed={!stems.raw} onClick={() => setStems({ ...stems, raw: false, done: null })}>Avec les effets</button>
              <button type="button" id="stems-raw" aria-pressed={stems.raw} onClick={() => setStems({ ...stems, raw: true, done: null })}>Son brut (sans effet)</button>
            </div>
            <p className="muted small">{stems.raw ? 'Le son direct de ta guitare, comme il est arrivé dans la carte son : idéal pour remixer ailleurs avec d’autres amplis.' : 'Chaque piste avec son ampli, ses effets, son volume, son panoramique, son automation et sa part de réverb et de delay (sans le mastering).'}</p>
            <label className="toggle"><input type="checkbox" checked={stems.mix} onChange={(e) => setStems({ ...stems, mix: e.target.checked })} /> Ajouter le mixage complet (avec mastering)</label>
            <label className="toggle"><input type="checkbox" checked={stems.project} onChange={(e) => setStems({ ...stems, project: e.target.checked })} /> Ajouter le fichier du projet (.sikos)</label>
            {stems.busy ? <p className="good">⏳ {stems.busy}</p> : (
              <button type="button" id="stems-go" className="primary" onClick={exportStems}>📁 Choisir le dossier et exporter</button>
            )}
            {stems.done && <p className={stems.done.startsWith('✓') ? 'good' : 'warn'}>{stems.done}</p>}
            <p className="muted small">Astuce : dans la fenêtre qui s’ouvre, crée un dossier pour le morceau (bouton « Nouveau dossier »), puis clique sur « Sélectionner le dossier ».{!APP && ' Le navigateur te demandera d’autoriser l’enregistrement : accepte.'}</p>
          </div>
        </div>
      )}
      {songs && (
        <div className="modal" role="dialog" aria-label="Mes morceaux">
          <div className="modal-box songs">
            <div className="row between"><h2>Mes morceaux</h2><button type="button" onClick={() => setSongs(null)} aria-label="Fermer">✕</button></div>
            <div className="row">
              <button type="button" id="song-new" className="primary" onClick={newSong}>＋ Nouveau morceau</button>
              <button type="button" id="song-save" onClick={saveFile}>💾 Enregistrer dans un fichier</button>
              <button type="button" id="song-open" onClick={pickFile}>📂 Ouvrir un fichier</button>
            </div>
            <ul className="song-list">
              {songs.map((x) => (
                <li key={x.id} className={x.id === p.id ? 'cur' : ''}>
                  <button type="button" className="song-open" onClick={() => openSong(x.id)}>
                    <b>{x.id === p.id ? p.name : x.name}</b>
                    <small>{x.id === p.id ? 'Ouvert en ce moment' : 'Modifié le ' + new Date(x.updated).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</small>
                  </button>
                  <button type="button" className="song-del" onClick={() => removeSong(x.id, x.name)} aria-label={'Supprimer ' + x.name}>🗑</button>
                </li>
              ))}
            </ul>
            {!songs.length && <p className="muted">Aucun morceau enregistré pour l’instant.</p>}
            <p className="muted small">Tout est sauvegardé automatiquement {APP ? 'sur ce PC' : 'dans ce navigateur'}. « Enregistrer dans un fichier » (Ctrl+S) crée une copie complète sur ton PC — prises et réglages — pour la garder en sécurité ou l’ouvrir sur un autre ordinateur (Ctrl+O).</p>
          </div>
        </div>
      )}
      {setup && <AudioSetup p={p} upd={upd} lv={lv} onClose={() => setSetup(false)} />}
    </div>
  );
}
