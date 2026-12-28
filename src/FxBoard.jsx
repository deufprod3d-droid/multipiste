// Vue « Effets » : tête d'ampli, baffle et pédalier de la piste choisie
import { MODELS, IRS, IR_SETS, CABS, cabKey } from './fx/amps.js';
import { useEffect, useState } from 'react';
import Knob, { ten, pct, dec, db, panTxt } from './Knob.jsx';
import * as E from './engine.js';
import { defaultFx } from './project.js';
import { detectPitch, noteName } from './pitch.js';

// habillage de chaque modèle d'ampli : tissu, façade, boutons
const LOOK = {
  bf: { tolex: 'tolex-black', panel: 'panel-silver', knob: 'skirt', ink: '#111', grille: 'grille-silver', plate: 'plate-chrome' },
  tweed: { tolex: 'tolex-tweed', panel: 'panel-chrome', knob: 'chicken', ink: '#2a1a0a', grille: 'grille-oxblood', plate: 'plate-tweed' },
  plexi: { tolex: 'tolex-black', panel: 'panel-gold', knob: 'gold', ink: '#1a1203', grille: 'grille-salt', plate: 'plate-gold' },
  jcm: { tolex: 'tolex-black', panel: 'panel-gold', knob: 'gold', ink: '#1a1203', grille: 'grille-black', plate: 'plate-gold' },
  vox: { tolex: 'tolex-diamond', panel: 'panel-copper', knob: 'chicken', ink: '#2a1406', grille: 'grille-diamond', plate: 'plate-copper' },
  recto: { tolex: 'tolex-black', panel: 'panel-diamond', knob: 'chrome', ink: '#eee', grille: 'grille-black', plate: 'plate-diamond' },
  acoustic: { tolex: 'tolex-wood', panel: 'panel-wood', knob: 'cream', ink: '#2a1a0a', grille: 'grille-wood', plate: 'plate-wood' },
};

// nombre et taille des haut-parleurs, lus dans le nom du baffle
function speakers(a, m) {
  const key = a.cab === 'auto' ? m.ir : cabKey(a.cab);
  const txt = (IRS[key]?.name ?? '') + ' ' + (IRS[key]?.detail ?? '') + ' ' + (CABS[m.cab]?.name ?? '');
  const mm = txt.match(/([124])\s*[x×]\s*(1[02]|8)/i);
  const n = mm ? +mm[1] : a.cab === 'off' ? 0 : 2;
  return { n, size: mm ? +mm[2] : 12, label: mm ? `${mm[1]}×${mm[2]}` : a.cab === 'off' ? 'sans baffle' : '' };
}

export const CATS = { sat: 'Saturation', trt: 'Traitement', mod: 'Modulation', spa: 'Spatialisation' };
function Pedal({ id, name, sub, style, cat, on, toggle, children }) {
  return (
    <div className={'pd pd-' + style + (on ? ' on' : '') + (cat ? ' cat-' + cat : '')}>
      {cat && <span className="pd-cat">{CATS[cat]}</span>}
      <i className="pd-jack l" /><i className="pd-jack r" />
      <i className="pd-screw a" /><i className="pd-screw b" /><i className="pd-screw c" /><i className="pd-screw d" />
      <span className="pd-led" aria-hidden="true" />
      <div className="pd-knobs">{children}</div>
      <div className="pd-name"><b>{name}</b><small>{sub}</small></div>
      <button type="button" id={'pd-' + id} className="pd-switch" aria-pressed={on} aria-label={(on ? 'Couper ' : 'Allumer ') + name} onClick={toggle}><span /></button>
    </div>
  );
}
// potards de pédale et d'ampli : composants fixes (sinon ils seraient recréés à chaque image et ne tourneraient pas)
function PK({ sz, ...props }) { return <Knob kind="pedal" size={sz} {...props} />; }
function AK({ look, sz, ...props }) { return <Knob kind={look.knob} ink={look.ink} size={sz} {...props} />; }

// toutes les pédales, dans l'ordre du signal : avant l'ampli, puis après
export function pedalList(f, setFx, p, small) {
  const fx = (k, sub) => (v) => setFx({ [k]: sub ? { ...f[k], [sub]: v } : v });
  const sz = small ? 38 : 44;
  const wah = f.wah, wh = f.whammy, fz = f.fuzz, ds = f.dist, gt = f.gate, eq = f.eq, tr = f.trem;
  const pre = [
    { id: 'wah', name: 'Wah', sub: 'Pédale d’expression', style: 'wah', cat: 'mod', on: wah.on, knobs: [
      <PK sz={sz} key="a" label="Position" value={wah.pos} def={0.5} onChange={fx('wah', 'pos')} />,
      <PK sz={sz} key="b" label="Auto" value={wah.auto} def={0} fmt={(v) => (v < 0.01 ? 'off' : ten(v))} onChange={fx('wah', 'auto')} />] },
    { id: 'comp', name: 'Sustain', sub: 'Compresseur', style: 'blue', cat: 'trt', on: f.comp.on, knobs: [
      <PK sz={sz} key="a" label="Seuil" value={-f.comp.th} min={10} max={50} step={1} def={28} fmt={(v) => '−' + v} onChange={(v) => fx('comp', 'th')(-v)} />] },
    { id: 'whammy', name: 'Whammy', sub: 'Transposition', style: 'red', cat: 'mod', on: wh.on, knobs: [
      <PK sz={sz} key="a" label="Interv." value={Math.max(0, E.WHAMMY.findIndex(([v]) => v === wh.semi))} min={0} max={3} step={1} def={0} fmt={(v) => E.WHAMMY[v][1]} onChange={(v) => fx('whammy', 'semi')(E.WHAMMY[v][0])} />,
      <PK sz={sz} key="b" label="Dosage" value={wh.mix} def={0.5} onChange={fx('whammy', 'mix')} />] },
    { id: 'fuzz', name: 'Fuzz', sub: 'Silicium', style: 'teal', cat: 'sat', on: fz.on, knobs: [
      <PK sz={sz} key="a" label="Fuzz" value={fz.gain} def={0.6} onChange={fx('fuzz', 'gain')} />,
      <PK sz={sz} key="b" label="Tone" value={fz.tone} def={0.5} onChange={fx('fuzz', 'tone')} />] },
    { id: 'drive', name: 'Overdrive', sub: 'Lampe saturée', style: 'gold', cat: 'sat', on: f.drive.on, knobs: [
      <PK sz={sz} key="a" label="Drive" value={f.drive.gain} def={0.3} onChange={fx('drive', 'gain')} />,
      <PK sz={sz} key="b" label="Tone" value={f.drive.tone} def={0.6} onChange={fx('drive', 'tone')} />] },
    { id: 'dist', name: 'Distortion', sub: 'Gros son', style: 'black', cat: 'sat', on: ds.on, knobs: [
      <PK sz={sz} key="a" label="Gain" value={ds.gain} def={0.5} onChange={fx('dist', 'gain')} />,
      <PK sz={sz} key="b" label="Tone" value={ds.tone} def={0.5} onChange={fx('dist', 'tone')} />] },
    { id: 'gate', name: 'Noise Gate', sub: 'Anti-souffle', style: 'charcoal', cat: 'trt', on: gt.on, knobs: [
      <PK sz={sz} key="a" label="Seuil" value={gt.th} min={-80} max={-30} step={1} def={-50} fmt={(v) => '−' + Math.abs(v)} onChange={(v) => fx('gate', 'th')(v)} />] },
  ];
  const post = [
    { id: 'eq', name: 'Égaliseur', sub: '6 bandes', style: 'silver', cat: 'trt', on: eq.on, knobs: [
      <div key="eq" className="eq6">{E.EQ_BANDS.map((b, i) => (
        <label key={b}><input type="range" min="-12" max="12" step="0.5" value={eq.g[i]} aria-label={'Égaliseur ' + b + ' Hz'}
          onChange={(e) => fx('eq', 'g')(eq.g.map((x, j) => (j === i ? +e.target.value : x)))} onDoubleClick={() => fx('eq', 'g')(eq.g.map((x, j) => (j === i ? 0 : x)))} />
          <small>{b >= 1000 ? b / 1000 + 'k' : b}</small></label>
      ))}</div>] },
    { id: 'phaser', name: 'Phase', sub: 'Six étages', style: 'orange', cat: 'mod', on: f.phaser.on, knobs: [
      <PK sz={sz} key="a" label="Vitesse" value={f.phaser.rate} def={0.3} onChange={fx('phaser', 'rate')} />,
      <PK sz={sz} key="b" label="Dosage" value={f.phaser.mix} def={0.6} onChange={fx('phaser', 'mix')} />] },
    { id: 'chorus', name: 'Chorus', sub: 'Ensemble', style: 'sky', cat: 'mod', on: f.chorus.on, knobs: [
      <PK sz={sz} key="a" label="Vitesse" value={f.chorus.rate} def={0.3} onChange={fx('chorus', 'rate')} />,
      <PK sz={sz} key="b" label="Dosage" value={f.chorus.mix} def={0.5} onChange={fx('chorus', 'mix')} />] },
    { id: 'trem', name: 'Trémolo', sub: 'Volume ondulant', style: 'purple', cat: 'mod', on: tr.on, knobs: [
      <PK sz={sz} key="a" label="Vitesse" value={tr.rate} def={0.4} fmt={(v) => dec(1 + v * 11) + ' Hz'} onChange={fx('trem', 'rate')} />,
      <PK sz={sz} key="b" label="Profond." value={tr.depth} def={0.5} onChange={fx('trem', 'depth')} />] },
    { id: 'delay', name: 'Echo', sub: 'Delay', style: 'steel', cat: 'spa', on: f.delay.on, knobs: [
      <PK sz={sz} key="a" label="Temps" value={f.delay.time} min={0.05} max={1.5} def={0.375} fmt={(v) => Math.round(v * 1000)} onChange={fx('delay', 'time')} />,
      <PK sz={sz} key="b" label="Répét." value={f.delay.fb} max={0.85} def={0.3} onChange={fx('delay', 'fb')} />,
      <PK sz={sz} key="c" label="Dosage" value={f.delay.mix} def={0.25} onChange={fx('delay', 'mix')} />,
      <div key="d" className="sync">{[['1/4', 1], ['1/8', 0.5], ['1/8.', 0.75], ['1/16', 0.25]].map(([n, b]) => <button type="button" key={n} onClick={() => fx('delay', 'time')(Math.min(1.5, (60 / p.bpm) * b * (p.unit === 8 ? 2 : 1)))}>{n}</button>)}</div>] },
    { id: 'rev', name: 'Ambiance', sub: 'Envois aux bus', style: 'brown', cat: 'spa', on: f.reverb > 0.001 || (f.dsend ?? 0) > 0.001, toggle: () => setFx(f.reverb > 0.001 || (f.dsend ?? 0) > 0.001 ? { reverb: 0, dsend: 0 } : { reverb: 0.15 }), knobs: [
      <PK sz={sz} key="a" label="Réverb" value={f.reverb} def={0.15} fmt={pct} onChange={fx('reverb')} />,
      <PK sz={sz} key="b" label="Delay" value={f.dsend ?? 0} def={0} fmt={pct} onChange={fx('dsend')} />] },
  ];
  const mk = (d) => (
    <Pedal key={d.id} id={d.id} name={d.name} sub={d.sub} style={d.style} cat={d.cat} on={d.on} toggle={d.toggle ?? (() => fx(d.id, 'on')(!d.on))}>{d.knobs}</Pedal>
  );
  return { pre: pre.map(mk), post: post.map(mk) };
}

// pédale accordeur : lit la note de la guitare branchée et coupe la sortie quand elle est allumée
export function TunerPedal({ fr, on, setOn }) {
  const [r, setR] = useState(null);
  useEffect(() => {
    if (!on) { setR(null); return undefined; }
    const work = new Float32Array(2048);
    const id = setInterval(() => {
      const t = E.tunerInput();
      if (!t) { setR({ none: true }); return; }
      const b = t.buf.subarray(t.buf.length - 2048);
      let pk = 0; for (let i = 0; i < b.length; i++) pk = Math.max(pk, Math.abs(b[i]));
      if (pk < 0.003) return;
      for (let i = 0; i < b.length; i++) work[i] = (b[i] / pk) * 0.5;
      const f = detectPitch(work, t.sr);
      if (f < 60 || f > 1400) return;
      const m = 69 + 12 * Math.log2(f / 440); const n = Math.round(m);
      setR({ n, cents: Math.round((m - n) * 100), f });
    }, 90);
    return () => clearInterval(id);
  }, [on]);
  const ok = r && !r.none && Math.abs(r.cents) <= 5;
  return (
    <div className={'pd pd-tuner' + (on ? ' on' : '')}>
      <span className="pd-cat">Accordeur</span>
      <i className="pd-screw a" /><i className="pd-screw b" /><i className="pd-screw c" /><i className="pd-screw d" />
      <div className={'tuner-lcd' + (ok ? ' ok' : '')}>
        {!on ? <small>Appuie pour accorder</small> : r?.none ? <small>Branche ta guitare (Réglages audio)</small> : r ? (
          <>
            <div className="tl-arrows"><i className={r.cents < -5 ? 'on' : ''}>▶</i><b>{noteName(r.n, fr)}</b><i className={r.cents > 5 ? 'on' : ''}>◀</i></div>
            <div className="tl-bar"><span style={{ left: 50 + Math.max(-50, Math.min(50, r.cents)) + '%' }} /></div>
            <small>{ok ? 'Juste !' : r.cents < 0 ? 'Trop bas : tends' : 'Trop haut : détends'}</small>
          </>
        ) : <small>Joue une corde…</small>}
      </div>
      <div className="pd-name"><b>Accordeur</b><small>{on ? 'Son coupé' : 'Chromatique'}</small></div>
      <button type="button" id="pd-tuner" className="pd-switch" aria-pressed={on} aria-label={on ? 'Couper l’accordeur' : 'Allumer l’accordeur'} onClick={() => setOn(!on)}><span /></button>
    </div>
  );
}

export const CatLegend = () => (
  <div className="cat-legend">{Object.entries(CATS).map(([k, n]) => <span key={k} className={'cl-' + k}>{n}</span>)}</div>
);


const Cable = () => (
  <svg className="cable" viewBox="0 0 70 90" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 34 C 18 34, 16 80, 35 80 S 52 34, 70 34" />
  </svg>
);

function Meter({ v, label }) {
  const w = Math.min(100, Math.max(0, (20 * Math.log10((v ?? 0) + 1e-6) + 60) / 66 * 100));
  return (
    <div className="fxb-meter" aria-label={label}>
      <span style={{ clipPath: `inset(0 ${100 - w}% 0 0)` }} />
      <div className="fxb-scale">{['-60', '-36', '-24', '-12', '-6', '0', '6'].map((x) => <i key={x}>{x}</i>)}</div>
    </div>
  );
}

export default function FxBoard({ t, setT, p, lv, snaps, setSnaps, tuner, setTuner }) {
  if (!t) return <section className="fxb"><p className="muted">Choisis une piste.</p></section>;
  const f = t.fx;
  const fx = (k, sub) => (v) => setT({ fx: { ...f, [k]: sub ? { ...f[k], [sub]: v } : v } });
  const amp = (k) => fx('amp', k);
  const ids = Object.keys(MODELS);
  const m = MODELS[f.amp.model] ?? null;
  const look = LOOK[m?.look] ?? LOOK.bf;
  const ampOn = f.amp.model !== 'none';
  const step = (d) => {
    const i = ids.indexOf(f.amp.model);
    const next = i < 0 ? ids[0] : ids[(i + d + ids.length) % ids.length];
    amp('model')(next);
  };
  const spk = m ? speakers(f.amp, m) : { n: 0, label: '' };
  const pl = pedalList(f, (o) => setT({ fx: { ...f, ...o } }), p, false);
  const sgn = (v) => ten(v);
  return (
    <section className="fxb" aria-label={'Effets de ' + t.name}>
      <div className="fxb-amps">
        {/* tête d'ampli */}
        <div className={'head ' + look.tolex + (ampOn ? '' : ' off')}>
          <div className="head-top">
            <button type="button" className="head-arrow" onClick={() => step(-1)} aria-label="Ampli précédent">◀</button>
            <div className={'head-plate ' + look.plate}><span>{m ? m.name : 'Son direct'}</span></div>
            <button type="button" className="head-arrow" onClick={() => step(1)} aria-label="Ampli suivant">▶</button>
          </div>
          <div className={'head-panel ' + look.panel}>
            {ampOn && m ? (
              <>
                {m.look !== 'acoustic' && <AK look={look} sz={52} label="Gain" value={f.amp.gain} def={0.3} fmt={sgn} onChange={amp('gain')} />}
                <AK look={look} sz={52} label="Graves" value={f.amp.bass} def={0.5} fmt={sgn} onChange={amp('bass')} />
                <AK look={look} sz={52} label="Médiums" value={f.amp.mid} def={0.5} fmt={sgn} onChange={amp('mid')} />
                <AK look={look} sz={52} label="Aigus" value={f.amp.treble} def={0.6} fmt={sgn} onChange={amp('treble')} />
                {m.look !== 'acoustic' && <AK look={look} sz={52} label="Présence" value={f.amp.presence} def={0.5} fmt={sgn} onChange={amp('presence')} />}
                <AK look={look} sz={52} label="Volume" value={t.vol} max={1.2} def={0.8} fmt={(v) => db(v) + ' dB'} onChange={(v) => setT({ vol: v })} />
                <span className="head-jewel" aria-hidden="true" />
              </>
            ) : <p className="head-none">Pas d’ampli : le son passe directement. Clique sur ▶ pour en choisir un.</p>}
          </div>
          <div className="head-foot">
            <select value={f.amp.model} onChange={(e) => amp('model')(e.target.value)} aria-label="Modèle d’ampli">
              <option value="none">Aucun (son direct)</option>
              {ids.map((id) => <option key={id} value={id}>{MODELS[id].name}</option>)}
            </select>
            <span className="muted small">{m ? (m.look === 'acoustic' ? 'Préampli d’électro-acoustique' : 'Inspiré du ' + m.insp) : ''}</span>
          </div>
        </div>
        {/* baffle */}
        {ampOn && m && m.ir !== undefined && (
          <div className={'cab ' + look.tolex}>
            <div className={'cab-grille ' + look.grille + ' n' + spk.n}>
              {Array.from({ length: spk.n }, (_, i) => <i key={i} className={'spk s' + spk.size} />)}
            </div>
            <div className="cab-foot">
              <b>{spk.label}</b>
              {m.ir && (
                <select value={IRS[cabKey(f.amp.cab)] ? cabKey(f.amp.cab) : f.amp.cab} onChange={(e) => amp('cab')(e.target.value)} aria-label="Baffle">
                  <option value="auto">D’origine : {IRS[m.ir].name}</option>
                  {IR_SETS.map((s) => <optgroup key={s} label={s}>{Object.values(IRS).filter((x) => x.set === s).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</optgroup>)}
                  <optgroup label="Autres">{m.cab && <option value="sim">Simulation ({CABS[m.cab].name})</option>}<option value="off">Sans baffle</option></optgroup>
                </select>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="board">
        <CatLegend />
        <div className="board-row">
          <span className="board-tag">Avant l’ampli</span>
          <TunerPedal on={tuner} setOn={setTuner} />
          {pl.pre.flatMap((x) => [<Cable key={'c' + x.key} />, x])}
          <div className="to-amp">→ ampli</div>
        </div>
        <div className="board-row">
          <span className="board-tag">Après l’ampli</span>
          {pl.post.flatMap((x, i) => (i ? [<Cable key={'c' + x.key} />, x] : [x]))}
        </div>
      </div>

      <div className="fxb-bottom">
        <div className="fxb-cell"><h4>Entrée</h4><Meter v={lv?.input} label="Niveau d’entrée" /></div>
        <div className="fxb-cell snaps">
          <h4>Mémoires</h4>
          <div className="snap-grid">
            {snaps.map((s, i) => (
              <button type="button" key={i} id={'snap-' + i} className={s ? 'full' : ''} title={s ? 'Rappeler · clic droit : effacer' : 'Garder les réglages actuels ici'}
                onClick={() => (s ? setT({ fx: { ...defaultFx(), ...structuredClone(s) } }) : setSnaps(snaps.map((x, j) => (j === i ? structuredClone(f) : x))))}
                onContextMenu={(e) => { e.preventDefault(); setSnaps(snaps.map((x, j) => (j === i ? null : x))); }}>{i + 1}</button>
            ))}
          </div>
          <small className="muted">Case vide : garder · case pleine : rappeler · clic droit : effacer</small>
        </div>
        <div className="fxb-cell"><h4>Sortie : {t.name}</h4><Meter v={lv?.tracks?.[t.id]} label="Niveau de sortie de la piste" /></div>
      </div>
    </section>
  );
}

// ---------- Colonne de gauche : le même pédalier, de haut en bas ----------
const VCable = () => (
  <svg className="vcable" viewBox="0 0 40 34" aria-hidden="true"><path d="M20 0 C 20 12, 28 14, 28 17 S 20 22, 20 34" /></svg>
);
export function FxColumn({ t, setT, p, tuner, setTuner, setKind, children }) {
  if (!t) return <aside className="fxcol"><p className="muted">Choisis une piste.</p></aside>;
  const f = t.fx;
  const fx = (k, sub) => (v) => setT({ fx: { ...f, [k]: sub ? { ...f[k], [sub]: v } : v } });
  const amp = (k) => fx('amp', k);
  const ids = Object.keys(MODELS);
  const m = MODELS[f.amp.model] ?? null;
  const look = LOOK[m?.look] ?? LOOK.bf;
  const ampOn = f.amp.model !== 'none';
  const step = (d) => { const i = ids.indexOf(f.amp.model); amp('model')(i < 0 ? ids[0] : ids[(i + d + ids.length) % ids.length]); };
  const spk = m ? speakers(f.amp, m) : { n: 0, label: '' };
  const pl = pedalList(f, (o) => setT({ fx: { ...f, ...o } }), p, true);
  return (
    <aside className="fxcol" aria-label={'Effets de ' + t.name}>
      <div className="fxcol-title" style={{ '--c': t.color }}><i /> <b>{t.name}</b>{t.stereo && <em className="st-badge">STÉRÉO</em>}</div>
      <label className="kind-pick">Type de piste
        <select id="track-kind" value={t.kind ?? (t.stereo ? 'line' : 'guitar')} onChange={(e) => setKind(e.target.value)}>
          <option value="guitar">🎸 Guitare (mono)</option>
          <option value="drums">🥁 Batterie électronique (stéréo)</option>
          <option value="line">🎹 Clavier ou autre (stéréo)</option>
          <option value="pads">🟧 Pads (boîte à rythmes, MPC)</option>
        </select>
      </label>
      {children}
      {t.stereo && t.kind !== 'pads' && <p className="kind-help">Choisis ta batterie ou ta carte son dans <b>Réglages audio</b>, puis enregistre comme d’habitude.</p>}
      <CatLegend />
      <div className="fxcol-chain">
        <span className="fxcol-in">{t.kind === 'pads' ? 'Pads' : t.stereo ? 'Entrée' : 'Guitare'} ↓</span>
        {t.kind !== 'pads' && <><TunerPedal on={tuner} setOn={setTuner} /><VCable /></>}
        {pl.pre.flatMap((x) => [x, <VCable key={'c' + x.key} />])}
        {/* tête d'ampli compacte */}
        <div className={'head mini ' + look.tolex + (ampOn ? '' : ' off')}>
          <div className="head-top">
            <button type="button" className="head-arrow" onClick={() => step(-1)} aria-label="Ampli précédent">◀</button>
            <div className={'head-plate ' + look.plate}><span>{m ? m.name : 'Son direct'}</span></div>
            <button type="button" className="head-arrow" onClick={() => step(1)} aria-label="Ampli suivant">▶</button>
          </div>
          {ampOn && m ? (
            <div className={'head-panel ' + look.panel}>
              {m.look !== 'acoustic' && <AK look={look} sz={40} label="Gain" value={f.amp.gain} def={0.3} onChange={amp('gain')} />}
              <AK look={look} sz={40} label="Graves" value={f.amp.bass} def={0.5} onChange={amp('bass')} />
              <AK look={look} sz={40} label="Médiums" value={f.amp.mid} def={0.5} onChange={amp('mid')} />
              <AK look={look} sz={40} label="Aigus" value={f.amp.treble} def={0.6} onChange={amp('treble')} />
              {m.look !== 'acoustic' && <AK look={look} sz={40} label="Présence" value={f.amp.presence} def={0.5} onChange={amp('presence')} />}
              <span className="head-jewel" aria-hidden="true" />
            </div>
          ) : <p className="head-none light">Son direct (sans ampli)</p>}
          <select id="amp-model" value={f.amp.model} onChange={(e) => amp('model')(e.target.value)} aria-label="Modèle d’ampli">
            <option value="none">Aucun (son direct)</option>
            {ids.map((id) => <option key={id} value={id}>{MODELS[id].name}</option>)}
          </select>
          {ampOn && m?.ir && (
            <div className="mini-cab">
              <div className={'cab-grille ' + look.grille + ' n' + spk.n}>{Array.from({ length: spk.n }, (_, i) => <i key={i} className="spk" />)}</div>
              <select value={IRS[cabKey(f.amp.cab)] ? cabKey(f.amp.cab) : f.amp.cab} onChange={(e) => amp('cab')(e.target.value)} aria-label="Baffle">
                <option value="auto">Baffle d’origine : {IRS[m.ir].name}</option>
                {IR_SETS.map((s) => <optgroup key={s} label={s}>{Object.values(IRS).filter((x) => x.set === s).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</optgroup>)}
                <optgroup label="Autres">{m.cab && <option value="sim">Simulation ({CABS[m.cab].name})</option>}<option value="off">Sans baffle</option></optgroup>
              </select>
            </div>
          )}
        </div>
        {pl.post.flatMap((x) => [<VCable key={'c' + x.key} />, x])}
        <span className="fxcol-in">↓ Console</span>
      </div>
      <div className="fxcol-out">
        <Knob label="Pan" size={34} value={t.pan} min={-1} max={1} def={0} cap="#e9e6df" fmt={panTxt} onChange={(v) => setT({ pan: v })} />
        <Knob label="Volume" size={34} value={t.vol} max={1.2} def={0.8} fmt={(v) => db(v) + ' dB'} onChange={(v) => setT({ vol: v })} />
      </div>
    </aside>
  );
}
