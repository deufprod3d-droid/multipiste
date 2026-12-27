// Vue « Effets » : tête d'ampli, baffle et pédalier de la piste choisie
import { MODELS, IRS, IR_SETS, CABS, cabKey } from './fx/amps.js';
import Knob, { ten, pct } from './Knob.jsx';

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

function Pedal({ id, name, sub, style, on, toggle, children }) {
  return (
    <div className={'pd pd-' + style + (on ? ' on' : '')}>
      <i className="pd-jack l" /><i className="pd-jack r" />
      <i className="pd-screw a" /><i className="pd-screw b" /><i className="pd-screw c" /><i className="pd-screw d" />
      <span className="pd-led" aria-hidden="true" />
      <div className="pd-knobs">{children}</div>
      <div className="pd-name"><b>{name}</b><small>{sub}</small></div>
      <button type="button" id={'pd-' + id} className="pd-switch" aria-pressed={on} aria-label={(on ? 'Couper ' : 'Allumer ') + name} onClick={toggle}><span /></button>
    </div>
  );
}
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

export default function FxBoard({ t, setT, p, lv, snaps, setSnaps }) {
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
  const K = (props) => <Knob kind={look.knob} ink={look.ink} size={52} {...props} />;
  const P = (props) => <Knob kind="pedal" size={44} {...props} />;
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
                {m.look !== 'acoustic' && <K label="Gain" value={f.amp.gain} def={0.3} fmt={sgn} onChange={amp('gain')} />}
                <K label="Graves" value={f.amp.bass} def={0.5} fmt={sgn} onChange={amp('bass')} />
                <K label="Médiums" value={f.amp.mid} def={0.5} fmt={sgn} onChange={amp('mid')} />
                <K label="Aigus" value={f.amp.treble} def={0.6} fmt={sgn} onChange={amp('treble')} />
                {m.look !== 'acoustic' && <K label="Présence" value={f.amp.presence} def={0.5} fmt={sgn} onChange={amp('presence')} />}
                <K label="Volume" value={t.vol} max={1.2} def={0.8} fmt={(v) => (v <= 0.0001 ? '−∞' : (20 * Math.log10(v)).toFixed(1)) + ' dB'} onChange={(v) => setT({ vol: v })} />
                <span className="head-jewel" aria-hidden="true" />
              </>
            ) : <p className="head-none">Pas d’ampli : la guitare passe en son direct. Clique sur ▶ pour en choisir un.</p>}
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
        <div className="board-row">
          <span className="board-tag">Avant l’ampli</span>
          <Pedal id="comp" name="Sustain" sub="Compresseur" style="blue" on={f.comp.on} toggle={() => fx('comp', 'on')(!f.comp.on)}>
            <P label="Seuil" value={-f.comp.th} min={10} max={50} step={1} def={28} fmt={(v) => '−' + v} onChange={(v) => fx('comp', 'th')(-v)} />
          </Pedal>
          <Cable />
          <Pedal id="drive" name="Overdrive" sub="Lampe saturée" style="gold" on={f.drive.on} toggle={() => fx('drive', 'on')(!f.drive.on)}>
            <P label="Drive" value={f.drive.gain} def={0.3} onChange={fx('drive', 'gain')} />
            <P label="Tone" value={f.drive.tone} def={0.6} onChange={fx('drive', 'tone')} />
          </Pedal>
          <Cable />
          <div className="to-amp">→ vers l’ampli</div>
        </div>
        <div className="board-row">
          <span className="board-tag">Après l’ampli</span>
          <Pedal id="phaser" name="Phase" sub="Six étages" style="orange" on={f.phaser.on} toggle={() => fx('phaser', 'on')(!f.phaser.on)}>
            <P label="Vitesse" value={f.phaser.rate} def={0.3} onChange={fx('phaser', 'rate')} />
            <P label="Dosage" value={f.phaser.mix} def={0.6} onChange={fx('phaser', 'mix')} />
          </Pedal>
          <Cable />
          <Pedal id="chorus" name="Chorus" sub="Ensemble" style="sky" on={f.chorus.on} toggle={() => fx('chorus', 'on')(!f.chorus.on)}>
            <P label="Vitesse" value={f.chorus.rate} def={0.3} onChange={fx('chorus', 'rate')} />
            <P label="Dosage" value={f.chorus.mix} def={0.5} onChange={fx('chorus', 'mix')} />
          </Pedal>
          <Cable />
          <Pedal id="delay" name="Echo" sub="Delay" style="steel" on={f.delay.on} toggle={() => fx('delay', 'on')(!f.delay.on)}>
            <P label="Temps" value={f.delay.time} min={0.05} max={1.5} def={0.375} fmt={(v) => Math.round(v * 1000)} onChange={fx('delay', 'time')} />
            <P label="Répét." value={f.delay.fb} max={0.85} def={0.3} onChange={fx('delay', 'fb')} />
            <P label="Dosage" value={f.delay.mix} def={0.25} onChange={fx('delay', 'mix')} />
          </Pedal>
          <Cable />
          <Pedal id="rev" name="Spring" sub="Envoi réverb" style="brown" on={f.reverb > 0.001} toggle={() => fx('reverb')(f.reverb > 0.001 ? 0 : 0.2)}>
            <P label="Réverb" value={f.reverb} def={0.15} fmt={pct} onChange={fx('reverb')} />
            <P label="Delay" value={f.dsend ?? 0} def={0} fmt={pct} onChange={fx('dsend')} />
          </Pedal>
        </div>
      </div>

      <div className="fxb-bottom">
        <div className="fxb-cell"><h4>Entrée</h4><Meter v={lv?.input} label="Niveau d’entrée" /></div>
        <div className="fxb-cell snaps">
          <h4>Mémoires</h4>
          <div className="snap-grid">
            {snaps.map((s, i) => (
              <button type="button" key={i} id={'snap-' + i} className={s ? 'full' : ''} title={s ? 'Rappeler · clic droit : effacer' : 'Garder les réglages actuels ici'}
                onClick={() => (s ? setT({ fx: structuredClone(s) }) : setSnaps(snaps.map((x, j) => (j === i ? structuredClone(f) : x))))}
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
export function FxColumn({ t, setT, p, upd }) {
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
  const K = (props) => <Knob kind={look.knob} ink={look.ink} size={40} {...props} />;
  const P = (props) => <Knob kind="pedal" size={38} {...props} />;
  return (
    <aside className="fxcol" aria-label={'Effets de ' + t.name}>
      <div className="fxcol-title" style={{ '--c': t.color }}><i /> <b>{t.name}</b></div>
      <div className="fxcol-chain">
        <span className="fxcol-in">Guitare ↓</span>
        <Pedal id="comp" name="Sustain" sub="Compresseur" style="blue" on={f.comp.on} toggle={() => fx('comp', 'on')(!f.comp.on)}>
          <P label="Seuil" value={-f.comp.th} min={10} max={50} step={1} def={28} fmt={(v) => '−' + v} onChange={(v) => fx('comp', 'th')(-v)} />
        </Pedal>
        <VCable />
        <Pedal id="drive" name="Overdrive" sub="Lampe saturée" style="gold" on={f.drive.on} toggle={() => fx('drive', 'on')(!f.drive.on)}>
          <P label="Drive" value={f.drive.gain} def={0.3} onChange={fx('drive', 'gain')} />
          <P label="Tone" value={f.drive.tone} def={0.6} onChange={fx('drive', 'tone')} />
        </Pedal>
        <VCable />
        {/* tête d'ampli compacte */}
        <div className={'head mini ' + look.tolex + (ampOn ? '' : ' off')}>
          <div className="head-top">
            <button type="button" className="head-arrow" onClick={() => step(-1)} aria-label="Ampli précédent">◀</button>
            <div className={'head-plate ' + look.plate}><span>{m ? m.name : 'Son direct'}</span></div>
            <button type="button" className="head-arrow" onClick={() => step(1)} aria-label="Ampli suivant">▶</button>
          </div>
          {ampOn && m ? (
            <div className={'head-panel ' + look.panel}>
              {m.look !== 'acoustic' && <K label="Gain" value={f.amp.gain} def={0.3} onChange={amp('gain')} />}
              <K label="Graves" value={f.amp.bass} def={0.5} onChange={amp('bass')} />
              <K label="Médiums" value={f.amp.mid} def={0.5} onChange={amp('mid')} />
              <K label="Aigus" value={f.amp.treble} def={0.6} onChange={amp('treble')} />
              {m.look !== 'acoustic' && <K label="Présence" value={f.amp.presence} def={0.5} onChange={amp('presence')} />}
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
        <VCable />
        <Pedal id="phaser" name="Phase" sub="Six étages" style="orange" on={f.phaser.on} toggle={() => fx('phaser', 'on')(!f.phaser.on)}>
          <P label="Vitesse" value={f.phaser.rate} def={0.3} onChange={fx('phaser', 'rate')} />
          <P label="Dosage" value={f.phaser.mix} def={0.6} onChange={fx('phaser', 'mix')} />
        </Pedal>
        <VCable />
        <Pedal id="chorus" name="Chorus" sub="Ensemble" style="sky" on={f.chorus.on} toggle={() => fx('chorus', 'on')(!f.chorus.on)}>
          <P label="Vitesse" value={f.chorus.rate} def={0.3} onChange={fx('chorus', 'rate')} />
          <P label="Dosage" value={f.chorus.mix} def={0.5} onChange={fx('chorus', 'mix')} />
        </Pedal>
        <VCable />
        <Pedal id="delay" name="Echo" sub="Delay" style="steel" on={f.delay.on} toggle={() => fx('delay', 'on')(!f.delay.on)}>
          <P label="Temps" value={f.delay.time} min={0.05} max={1.5} def={0.375} fmt={(v) => Math.round(v * 1000)} onChange={fx('delay', 'time')} />
          <P label="Répét." value={f.delay.fb} max={0.85} def={0.3} onChange={fx('delay', 'fb')} />
          <P label="Dosage" value={f.delay.mix} def={0.25} onChange={fx('delay', 'mix')} />
          <div className="sync">{[['1/4', 1], ['1/8', 0.5], ['1/8.', 0.75], ['1/16', 0.25]].map(([n, b]) => <button type="button" key={n} onClick={() => fx('delay', 'time')(Math.min(1.5, (60 / p.bpm) * b))}>{n}</button>)}</div>
        </Pedal>
        <VCable />
        <Pedal id="rev" name="Spring" sub="Envois" style="brown" on={f.reverb > 0.001 || (f.dsend ?? 0) > 0.001} toggle={() => fx('reverb')(f.reverb > 0.001 ? 0 : 0.2)}>
          <P label="Réverb" value={f.reverb} def={0.15} fmt={pct} onChange={fx('reverb')} />
          <P label="Delay" value={f.dsend ?? 0} def={0} fmt={pct} onChange={fx('dsend')} />
        </Pedal>
        <span className="fxcol-in">↓ Console</span>
      </div>
      <div className="fxcol-out">
        <Knob label="Pan" size={34} value={t.pan} min={-1} max={1} def={0} cap="#e9e6df" fmt={(v) => (Math.abs(v) < 0.02 ? 'C' : (v < 0 ? 'G ' : 'D ') + Math.round(Math.abs(v) * 100))} onChange={(v) => setT({ pan: v })} />
        <Knob label="Volume" size={34} value={t.vol} max={1.2} def={0.8} fmt={(v) => (v <= 0.0001 ? '−∞' : (20 * Math.log10(v)).toFixed(1)) + ' dB'} onChange={(v) => setT({ vol: v })} />
      </div>
    </aside>
  );
}
