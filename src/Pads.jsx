// Piste « Pads » : les 16 pads, l'explorateur de samples avec pré-écoute, et la grille des frappes
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import Knob, { db, dec, pct, panTxt } from './Knob.jsx';
import * as E from './engine.js';
import { FAMILIES, familyOf, familyColor, cleanName, isAudio, stepOf, snapTo, tidyHits, voiceNow, padHeard, cutHz, PAD0, PAD_COLORS, QUANT } from './pads.js';
import { kvGet, kvPut } from './project.js';

let dragged = null; // sample en train d'être glissé depuis l'explorateur
const ROWS = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3]; // comme sur un MPC : pad 1 en bas à gauche

// ---------- Les 16 pads ----------
export function PadGrid({ t, sel, api, learn, big }) {
  const [over, setOver] = useState(-1);
  const { pads } = t; const now = performance.now();
  const drop = (e, i) => {
    e.preventDefault(); e.stopPropagation(); setOver(-1);
    const list = dragged ? [dragged] : [...e.dataTransfer.files].filter((f) => isAudio(f.name)).map((f) => ({ name: f.name, file: () => f }));
    dragged = null;
    api.current.assign(i, list);
  };
  return (
    <div className={'pads' + (big ? ' big' : '')} role="group" aria-label="Pads">
      {ROWS.map((i) => {
        const q = pads[i];
        return (
          <div key={i} className={'padcell' + (q ? ' full' : '') + (i === sel ? ' sel' : '') + (now - E.lastHit[i] < 110 ? ' hot' : '') + (over === i ? ' over' : '') + (learn === i ? ' learn' : '') + (q && !padHeard(pads, i) ? ' quiet' : '')} style={{ '--k': PAD_COLORS[i] }}
            onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver(-1)} onDrop={(e) => drop(e, i)}>
            {big && (
              <div className="padcap"><span title={q?.name}>{q ? q.name : 'Vide'}</span>
                {q && <><button type="button" id={'pad-s' + i} aria-pressed={!!q.solo} className={q.solo ? 'on' : ''} aria-label={'Solo pad ' + (i + 1)} title="N’écouter que ce pad" onClick={() => api.current.setPad(i, { solo: !q.solo })}>S</button>
                  <button type="button" id={'pad-m' + i} aria-pressed={!!q.mute} className={q.mute ? 'on' : ''} aria-label={'Muet pad ' + (i + 1)} title="Couper ce pad" onClick={() => api.current.setPad(i, { mute: !q.mute })}>M</button></>}
              </div>
            )}
            <button type="button" id={'pad-' + i} className="pad" aria-label={'Pad ' + (i + 1) + (q ? ' : ' + q.name : ' : vide')} title={q ? q.name : 'Pad vide : choisis-le, puis prends un son dans l’explorateur'}
              onPointerDown={(e) => { const b = e.currentTarget.getBoundingClientRect(); api.current.hit(i, 0.55 + 0.45 * (1 - (e.clientY - b.top) / b.height)); }}>
              <b>{i + 1}</b>{!big && q && <span>{q.name}</span>}
            </button>
          </div>
        );
      })}
    </div>
  );
}
// colonne de gauche, dans l'arrangement
export function PadPanel({ t, sel, api, midi, learn, browsing, open }) {
  return (
    <div className="padbox">
      <PadGrid t={t} sel={sel} api={api} learn={learn} />
      <button type="button" id="pad-open" className="primary" onClick={open}>Ouvrir la boîte à rythmes</button>
      <button type="button" className={'pad-browse' + (browsing ? ' on' : '')} aria-pressed={browsing} onClick={() => api.current.browse(!browsing)}>{browsing ? 'Fermer les sons' : '📁 Choisir des sons'}</button>
      {midi.length > 0 && <p className="small"><i className="dot ok" /> {midi.join(', ')}</p>}
    </div>
  );
}

// ---------- Boîte à rythmes (vue « Pads ») ----------
const YEL = '#d8cf4a'; const ORA = '#f0a04a'; const VIO = '#a78bfa'; const COR = '#f0705a';
const hz = (f) => (f >= 1000 ? dec(f / 1000) + ' kHz' : Math.round(f) + ' Hz');
const sec = (s) => (s < 1 ? Math.round(s * 1000) + ' ms' : dec(s) + ' s');
const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
const RK = ({ size = 52, color, ...x }) => <Knob kind="ring" size={size} cap={color} {...x} />;

// son du pad choisi, dessiné dans l'écran du haut
function Scope({ pad, heat }) {
  const ref = useRef(null); const buf = pad ? voiceNow(pad, heat) : null;
  useEffect(() => {
    const cv = ref.current; const g = cv.getContext('2d'); const { width: w, height: h } = cv; g.clearRect(0, 0, w, h);
    if (!buf) return;
    const d = buf.getChannelData(0); const s = d.length / w; g.fillStyle = COR; let mx = 0.05;
    const pk = Array.from({ length: w }, (_, x) => { let m = 0; const b = Math.min(d.length, (x + 1) * s); const j = Math.max(1, Math.floor(s / 60)); for (let i = Math.floor(x * s); i < b; i += j) m = Math.max(m, Math.abs(d[i])); mx = Math.max(mx, m); return m; });
    pk.forEach((m, x) => { const a = Math.max(0.5, (m / mx) * (h / 2 - 4)); g.fillRect(x, h / 2 - a, 1, a * 2); });
  }, [buf]);
  return <canvas ref={ref} width={360} height={110} className="ps-scope" aria-hidden="true" />;
}

export function PadStudio({ tab, setTab, t, p, sel, api, midi, learn, full, browsing, kits, quant, clip, pos, playing, lv, setT }) {
  const [naming, setNaming] = useState(null); // nom du kit à garder
  const [page, setPage] = useState(0);
  const pad = t.pads[sel]; const q = { ...PAD0, ...pad }; const f = t.fx;
  const set = (k) => (v) => api.current.setPad(sel, { [k]: v });
  const K = (label, k, color, x) => <RK key={k} id={'ps-' + k} label={label} color={color} value={q[k]} def={PAD0[k]} disabled={!pad} onChange={set(k)} {...x} />;
  // séquenceur : la mesure affichée de la prise de pads
  const res = +quant || 16; const step = stepOf(p, res); const bar = (60 / p.bpm) * p.beats; const beat = 60 / p.bpm;
  const per = Math.max(1, Math.round(bar / step)); const base = clip ? clip.start - (clip.offset || 0) : 0;
  const bars = clip ? Math.max(1, Math.round(clip.len / bar)) : 2;
  const at = clip && pos >= clip.start && pos < clip.start + clip.len ? pos - clip.start : -1;
  const shown = Math.min(bars - 1, playing && at >= 0 ? Math.floor(at / bar + 1e-6) : page);
  const t0 = clip ? clip.start + shown * bar : 0; const sw = t.swing ?? 0;
  const time = (k) => Math.max(0, snapTo(t0 + k * step, step, sw, bar) - base);
  // une case ne tient que les frappes posées dessus ; celles d'une autre grille sont montrées entre les cases, et n'y bougent pas
  const inCell = ([x, i], k) => i === sel && x >= (clip.offset || 0) - 0.001 && Math.round((base + x - t0) / step) === k && (quant === '0' || Math.abs(x - time(k)) < step * 0.2);
  const cells = Array.from({ length: per }, (_, k) => (clip ? clip.hits.findIndex((h) => inCell(h, k)) : -1));
  const between = clip ? clip.hits.filter((h) => h[1] === sel && h[0] >= (clip.offset || 0) - 0.001 && !inCell(h, Math.round((base + h[0] - t0) / step))).map((h) => (base + h[0] - t0) / step).filter((x) => x > -0.5 && x < per) : [];
  const now = at >= 0 ? Math.floor((at - shown * bar) / step + 0.05) : -1;
  const press = (k) => {
    if (!pad) return;
    if (!clip) { api.current.blank([[snapTo(k * step, step, sw, bar), sel, 0.75, k * step]]); return; }
    if (cells[k] >= 0) api.current.setHits(clip.id, clip.hits.filter((h) => !inCell(h, k)));
    else { api.current.setHits(clip.id, [...clip.hits, [time(k), sel, 0.75, t0 + k * step - base]]); if (!playing) api.current.hit(sel, 0.75); }
  };
  const accent = (k) => { const j = cells[k]; if (j >= 0) api.current.setHits(clip.id, clip.hits.map((x, i) => (i === j ? [x[0], x[1], x[2] > 0.9 ? 0.75 : 1, x[3]] : x))); };
  const near = (x) => Math.abs(x - Math.round(x)) < 0.02;
  const lvl = lv?.tracks[t.id] ?? 0;
  const next = (d) => { const l = t.pads.map((x, i) => (x ? i : -1)).filter((i) => i >= 0); if (l.length) api.current.pick(l[(Math.max(0, l.indexOf(sel)) + d + l.length) % l.length]); };
  return (
    <section className="ps" aria-label="Boîte à rythmes">
      <div className="ps-in">
        <header className="ps-top">
          <h2><img src="logo.png" alt="" aria-hidden="true" /><span>SiK<i className="rec-dot">.</i>os</span></h2>
          <div className="ps-row">
            <RK id="ps-comp" size={46} color={COR} label="Comp" value={f.comp.on ? Math.max(0, Math.min(1, (-f.comp.th - 10) / 40)) : 0} def={0} fmt={(v) => (v < 0.01 ? 'coupé' : pct(v))} onChange={(v) => setT({ fx: { ...f, comp: { on: v >= 0.01, th: -10 - v * 40 } } })} />
            <RK id="ps-rev" size={46} color={COR} label="Réverb" value={f.reverb} def={0.05} fmt={pct} onChange={(v) => setT({ fx: { ...f, reverb: v } })} />
            <RK id="ps-dly" size={46} color={COR} label="Écho" value={f.dsend ?? 0} def={0} fmt={pct} onChange={(v) => setT({ fx: { ...f, dsend: v } })} />
          </div>
          <Scope pad={pad} heat={t.heat ?? 0} />
          <RK id="ps-vol" size={46} color={COR} label="Volume" value={t.vol} max={1.2} def={0.8} fmt={(v) => db(v) + ' dB'} onChange={(vol) => setT({ vol })} />
          <div className="ps-meter" aria-hidden="true"><span style={{ clipPath: `inset(${100 - Math.min(100, Math.max(0, (20 * Math.log10(lvl + 1e-6) + 48) / 0.48))}% 0 0 0)` }} /></div>
        </header>
        <div className="ps-main">
          <div className="ps-left">
            <div className="ps-tabs" role="group" aria-label="Affichage">
              <button type="button" id="ps-tab-pads" aria-pressed={tab === 'pads'} onClick={() => setTab('pads')}>Pads</button>
              <button type="button" id="ps-tab-grid" aria-pressed={tab === 'grid'} title="L’intérieur de la prise : décaler, ajouter, effacer des frappes" onClick={() => setTab('grid')}>Frappes</button>
            </div>
            {tab === 'pads' && (
              <>
                <PadGrid t={t} sel={sel} api={api} learn={learn} big />
                <div className="ps-under">
                  <button type="button" id="pad-full" aria-pressed={full} className={full ? 'on' : ''} title="Tous les coups à la même force" onClick={() => api.current.setFull(!full)}>Frappe à fond</button>
                  <button type="button" id="midi-on" className={midi.length ? 'on' : ''} title={midi.length ? 'Débrancher le contrôleur' : 'Relier ton contrôleur USB'} onClick={() => api.current.midi(!midi.length)}>{midi.length ? <><i className="dot ok" /> {midi[0]}</> : 'Brancher mon MPC'}</button>
                  <button type="button" id="midi-learn" disabled={!midi.length} className={learn != null ? 'on' : ''} title="Si un pad du contrôleur ne joue pas le bon son" onClick={() => api.current.learn(learn == null ? sel : null)}>{learn != null ? 'Frappe ton pad…' : 'Relier ce pad'}</button>
                </div>
              </>
            )}
          </div>
          {tab === 'grid' ? <div className="ps-grid">{clip ? <HitEditor key={clip.id} c={clip} t={t} p={p} api={api} quant={quant} pos={pos} /> : <p className="muted">Pas encore de rythme : enregistre avec les pads, ou allume des cases en bas.</p>}</div> : (
            <>
              <div className="ps-mid">
                <button type="button" id="pad-browse" className={browsing ? 'on' : ''} aria-pressed={browsing} onClick={() => api.current.browse(!browsing)}>{browsing ? 'Fermer les sons' : '📁 Choisir des sons'}</button>
                {naming == null ? (
                  <select id="kit-pick" className="ps-lcd" value="" aria-label="Mes kits" onChange={(e) => { const [a, id] = e.target.value.split(':'); if (a === 'save') setNaming('Mon kit ' + (kits.length + 1)); else if (a === 'del') api.current.dropKit(id); else if (id) api.current.openKit(id); }}>
                    <option value="">Mes kits</option>
                    {t.pads.some(Boolean) && <option value="save:">💾 Garder ce kit</option>}
                    {kits.length > 0 && <optgroup label="Mettre sur les pads">{kits.map((k) => <option key={k.id} value={'load:' + k.id}>{k.name}</option>)}</optgroup>}
                    {kits.length > 0 && <optgroup label="Supprimer">{kits.map((k) => <option key={k.id} value={'del:' + k.id}>🗑 {k.name}</option>)}</optgroup>}
                  </select>
                ) : (
                  <form onSubmit={(e) => { e.preventDefault(); if (naming.trim()) api.current.saveKit(naming.trim()); setNaming(null); }}>
                    <input type="text" id="kit-name" className="ps-lcd" autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} aria-label="Nom du kit" />
                    <button type="submit">Garder</button>
                  </form>
                )}
                <RK id="ps-heat" size={168} color={COR} label="Chaleur" value={t.heat ?? 0} def={0} fmt={pct} onChange={(heat) => setT({ heat })} />
              </div>
              <div className="ps-edit">
                <div className="ps-pick">
                  <button type="button" onClick={() => next(-1)} aria-label="Pad précédent">‹</button>
                  <span className="ps-lcd" title={pad?.name}>{pad ? pad.name : 'Pad ' + (sel + 1) + ' vide'}</span>
                  <button type="button" onClick={() => next(1)} aria-label="Pad suivant">›</button>
                </div>
                <div className="ps-knobs">
                  {K('Début', 'start', YEL, { fmt: pct })}
                  {K('Attaque', 'att', YEL, { max: 0.5, step: 0.005, fmt: sec })}
                  {K('Tenue', 'hold', YEL, { fmt: (v) => (v > 0.995 ? 'entier' : pct(v)) })}
                  {K('Chute', 'decay', YEL, { min: 0.02, max: 2, fmt: sec })}
                  {K('Volume', 'gain', ORA, { max: 1.5, fmt: (v) => db(v) + ' dB' })}
                  {K('Pan', 'pan', ORA, { min: -1, max: 1, fmt: panTxt })}
                  {K('Accord', 'cents', ORA, { min: -100, max: 100, step: 1, fmt: sign })}
                  {K('Hauteur', 'semi', ORA, { min: -24, max: 24, step: 1, fmt: sign })}
                  {K('Coupe-bas', 'hp', VIO, { fmt: (v) => (v < 0.005 ? 'coupé' : hz(cutHz.hp(v))) })}
                  {K('Coupe-haut', 'lp', VIO, { fmt: (v) => (v > 0.995 ? 'coupé' : hz(cutHz.lp(v))) })}
                  <div className="ps-acts">
                    <button type="button" id="pad-choke" disabled={!pad} aria-pressed={q.choke} className={q.choke ? 'on' : ''} title="Les pads « Charley » se coupent entre eux : la fermée arrête l’ouverte" onClick={() => set('choke')(!q.choke)}>Charley</button>
                    <button type="button" id="pad-clear" disabled={!pad} onClick={() => api.current.clear(sel)}>Vider le pad</button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
        <footer className="ps-seq">
          <div className="ps-lab"><span>Accent</span><span>Frappe</span></div>
          <div className="ps-steps" style={{ gridTemplateColumns: `repeat(${per}, minmax(0, 1fr))` }}>
            {cells.map((j, k) => {
              const on = j >= 0;
              return (
                <div key={k} className={'ps-step' + (near((k * step) / beat) ? ' beat' : '')}>
                  <i className={now === k ? 'led on' : 'led'} />
                  <button type="button" id={'acc-' + k} className={'acc' + (on && clip.hits[j][2] > 0.9 ? ' on' : '')} disabled={!on} aria-label={'Accent, pas ' + (k + 1)} aria-pressed={on && clip.hits[j][2] > 0.9} onClick={() => accent(k)} />
                  <button type="button" id={'step-' + k} className={'trg' + (on ? ' on' : '')} disabled={!pad} aria-label={'Pas ' + (k + 1)} aria-pressed={on} onClick={() => press(k)} />
                  {between.filter((x) => Math.floor(x) === k).map((x) => <u key={x} className="ps-off" style={{ left: (x - k) * 100 + '%' }} title="Une frappe jouée sur une autre grille : elle garde sa place" />)}
                </div>
              );
            })}
          </div>
          <div className="ps-opt">
            <div className="ps-bars" role="group" aria-label="Mesure affichée">{Array.from({ length: Math.min(8, bars) }, (_, i) => <button type="button" key={i} aria-pressed={shown === i} aria-label={'Mesure ' + (i + 1)} onClick={() => setPage(i)}>{i + 1}</button>)}</div>
            <label>Mesures <select id="ps-nbars" className="ps-lcd" value={bars} disabled={!clip} onChange={(e) => { api.current.setBars(clip.id, +e.target.value); setPage(0); }}>{[...new Set([1, 2, 4, 8, bars])].sort((a, b) => a - b).map((n) => <option key={n}>{n}</option>)}</select></label>
            <label title={'Pour tes prochaines frappes, celles déjà là ne bougent pas : ' + per + ' cases par mesure en ' + p.beats + '/' + (p.unit ?? (p.beats === 6 ? 8 : 4))}><small id="ps-sign">{p.beats}/{p.unit ?? (p.beats === 6 ? 8 : 4)} · {per} cases</small> Grille <select id="ps-quant" className="ps-lcd" value={quant} onChange={(e) => api.current.setQuant(e.target.value)}>{QUANT.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <button type="button" id="ps-tidy" disabled={!clip} title={quant === '0' ? 'Remet les frappes de la prise comme tu les as jouées' : 'Met toutes les frappes de la prise sur la grille choisie'} onClick={() => api.current.tidy(clip, t)}>{quant === '0' ? 'Comme joué' : 'Caler tout'}</button>
            <label className="ps-swing">Swing {pct(sw)} <input type="range" id="ps-swing" min="0" max="1" step="0.01" value={sw} disabled={quant === '0' || quant === '24'} onChange={(e) => api.current.setSwing(+e.target.value, clip)} /></label>
          </div>
        </footer>
      </div>
    </section>
  );
}

// ---------- Explorateur de samples ----------
const RH = 24; // hauteur d'une ligne
export const Browser = memo(function Browser({ api, hook, sel }) {
  const [roots, setRoots] = useState([]); // dossiers déjà choisis : [{ name, handle }]
  const [stack, setStack] = useState([]); // du dossier choisi au sous-dossier ouvert
  const [items, setItems] = useState(null); // { dirs, files }
  const [find, setFind] = useState('');
  const [fam, setFam] = useState('');
  const [cur, setCur] = useState(-1);
  const [auto, setAuto] = useState(localStorage.getItem('mp-listen') !== '0');
  const [vol, setVol] = useState(+(localStorage.getItem('mp-listen-vol') ?? 0.8));
  const [note, setNote] = useState('');
  const [top, setTop] = useState(0); const [h, setH] = useState(400);
  const list = useRef(null); const turn = useRef(0);
  useEffect(() => { kvGet('sampledirs').then((d) => { const r = d?.roots ?? []; setRoots(r); if (d?.last?.length) enter(d.last, false); }); return () => E.stopPreview(); }, []);
  useEffect(() => { localStorage.setItem('mp-listen', auto ? '1' : '0'); localStorage.setItem('mp-listen-vol', vol); }, [auto, vol]);
  useEffect(() => { const el = list.current; if (!el) return undefined; const o = new ResizeObserver(() => setH(el.clientHeight)); o.observe(el); return () => o.disconnect(); }, []);

  // ouvre un dossier ; ask : on peut redemander l'autorisation (seulement après un clic)
  async function enter(path, ask = true) {
    const dir = path[path.length - 1]; const id = ++turn.current;
    setNote('Lecture du dossier…');
    try {
      if (dir.queryPermission && (await dir.queryPermission({ mode: 'read' })) !== 'granted') {
        if (!ask) { setNote(''); return; }
        if ((await path[0].requestPermission({ mode: 'read' })) !== 'granted') { setNote('Accès au dossier refusé.'); return; }
      }
      const dirs = []; const files = [];
      for await (const e of dir.values()) { if (e.kind === 'directory') dirs.push(e); else if (isAudio(e.name)) files.push({ name: e.name, fam: familyOf(e.name), file: () => e.getFile() }); if (id !== turn.current) return; }
      const by = new Intl.Collator('fr', { numeric: true }).compare;
      dirs.sort((a, b) => by(a.name, b.name)); files.sort((a, b) => by(a.name, b.name));
      setStack(path); setItems({ dirs, files }); setFind(''); setFam(''); setCur(-1); setNote('');
      if (list.current) list.current.scrollTop = 0;
      const old = (await kvGet('sampledirs')) ?? {};
      kvPut('sampledirs', { roots: old.roots ?? [], last: path }).catch(() => {});
    } catch { if (id === turn.current) setNote('Ce dossier ne s’ouvre pas : est-il encore branché ?'); }
  }
  async function pick() {
    if (!window.showDirectoryPicker) { setNote('Pour choisir un dossier, utilise Chrome ou Edge. Ici, glisse tes fichiers sur les pads.'); return; }
    let d; try { d = await window.showDirectoryPicker({ id: 'samples', mode: 'read' }); } catch (e) { if (e.name !== 'AbortError') setNote('Windows refuse ce dossier : choisis-en un autre.'); return; }
    const keep = [];
    for (const r of roots) if (!(await r.handle.isSameEntry(d).catch(() => false))) keep.push(r);
    const next = [{ name: d.name, handle: d }, ...keep].slice(0, 6);
    setRoots(next);
    await kvPut('sampledirs', { roots: next, last: [d] }).catch(() => {});
    enter([d]);
  }
  const shown = useMemo(() => {
    if (!items) return [];
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const ok = (n) => { const x = n.toLowerCase(); return words.every((w) => x.includes(w)); };
    return [...(fam ? [] : items.dirs.filter((d) => ok(d.name)).map((d) => ({ dir: d, name: d.name }))), ...items.files.filter((f) => (!fam || f.fam === fam) && ok(f.name))];
  }, [items, find, fam]);
  const fams = useMemo(() => { const n = {}; for (const f of items?.files ?? []) n[f.fam] = (n[f.fam] ?? 0) + 1; return [...FAMILIES.map(([x]) => x), 'Autres'].filter((x) => n[x]).map((x) => [x, n[x]]); }, [items]);

  // pré-écoute ; si on passe vite d'un son à l'autre, seul le dernier joue
  const hear = useRef(0);
  async function listen(f) {
    const id = ++hear.current;
    try { const b = await api.current.decode(f); if (id === hear.current) { E.preview(b, vol); setNote(''); } } catch { if (id === hear.current) setNote('« ' + f.name + ' » ne se lit pas.'); }
  }
  function go(i, sound = auto) {
    if (i < 0 || i >= shown.length) return;
    setCur(i);
    const el = list.current; if (el) { if (i * RH < el.scrollTop) el.scrollTop = i * RH; else if ((i + 1) * RH > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * RH - el.clientHeight; }
    if (sound && !shown[i].dir) listen(shown[i]);
  }
  function put(i = cur) {
    const x = shown[i]; if (!x) return;
    if (x.dir) enter([...stack, x.dir]); else { hear.current++; E.stopPreview(); api.current.assign(sel, [x], true); }
  }
  hook.current = { move: (d) => go(Math.max(0, Math.min(shown.length - 1, cur + d))), ok: () => put() };
  const file = shown[cur] && !shown[cur].dir ? shown[cur] : null;
  const from = Math.max(0, Math.floor(top / RH) - 6); const to = Math.min(shown.length, Math.ceil((top + h) / RH) + 6);
  return (
    <aside className="browser" aria-label="Explorateur de sons" onKeyDown={(e) => {
      if (e.target.closest('input[type=range], select')) return;
      const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12 }[e.key];
      if (d) { e.preventDefault(); e.stopPropagation(); hook.current.move(d); } else if (e.key === 'Enter' && !e.target.closest('button:not(.br-row)')) { e.preventDefault(); e.stopPropagation(); put(); }
    }}>
      <div className="row between br-head"><b>Sons</b><button type="button" onClick={() => api.current.browse(false)} aria-label="Fermer l’explorateur">✕</button></div>
      <button type="button" id="br-pick" className={items ? '' : 'primary'} onClick={pick}>📁 {items ? 'Autre dossier…' : 'Choisir mon dossier de samples'}</button>
      {roots.length > (items ? 1 : 0) && <div className="br-roots">{roots.map((r) => <button type="button" key={r.name} aria-pressed={stack[0]?.name === r.name} title={r.name} onClick={() => enter([r.handle])}>{r.name}</button>)}</div>}
      {items && (
        <>
          <div className="br-path">
            <button type="button" id="br-up" disabled={stack.length < 2} onClick={() => enter(stack.slice(0, -1))} aria-label="Dossier du dessus">⬆</button>
            <span title={stack.map((x) => x.name).join(' › ')}>{stack[stack.length - 1].name}</span>
          </div>
          <input type="text" id="br-find" placeholder="Chercher…" value={find} onChange={(e) => { setFind(e.target.value); setCur(-1); if (list.current) list.current.scrollTop = 0; }} aria-label="Chercher un son" />
          {fams.length > 1 && <div className="br-fams"><button type="button" aria-pressed={!fam} onClick={() => { setFam(''); setCur(-1); }}>Tout</button>{fams.map(([x, n]) => <button type="button" key={x} aria-pressed={fam === x} onClick={() => { setFam(fam === x ? '' : x); setCur(-1); if (list.current) list.current.scrollTop = 0; }}>{x} <small>{n}</small></button>)}</div>}
        </>
      )}
      <div className="br-list" ref={list} tabIndex={0} role="listbox" aria-label="Fichiers" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
        <div style={{ height: shown.length * RH }}>
          {shown.slice(from, to).map((x, k) => {
            const i = from + k;
            return (
              <div key={x.name} role="option" aria-selected={i === cur} className={'br-row' + (i === cur ? ' cur' : '')} style={{ top: i * RH }} draggable={!x.dir}
                onDragStart={(e) => { dragged = x; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', x.name); }} onDragEnd={() => { dragged = null; }}
                onClick={() => (x.dir ? enter([...stack, x.dir]) : go(i, true))} onDoubleClick={() => !x.dir && put(i)} title={x.name}>
                {x.dir ? <i>📁</i> : <i className="fam" style={{ background: familyColor(x.name) }} />}<span>{x.dir ? x.name : cleanName(x.name)}</span>
              </div>
            );
          })}
        </div>
      </div>
      {note && <p className="small warn br-note">{note}</p>}
      {items && !shown.length && !note && <p className="small muted br-note">Aucun son ici.</p>}
      <div className="br-hear">
        <Knob id="br-vol" label="Volume" size={52} kind="ring"  cap={COR} value={vol} max={1.5} def={0.8} fmt={(v) => db(v) + ' dB'} onChange={(v) => { setVol(v); E.previewVol(v); }} />
        <div>
          <b>Pré-écoute</b>
          <div className="row">
            <button type="button" id="br-play" disabled={!file} onClick={() => listen(file)} aria-label="Écouter">▶ Écouter</button>
            <button type="button" id="br-stop" onClick={() => { hear.current++; E.stopPreview(); }} aria-label="Arrêter la pré-écoute">■</button>
          </div>
          <label className="toggle"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Tout seul avec ↑ ↓</label>
        </div>
      </div>
      <div className="br-foot">
        <button type="button" id="br-put" className="primary" disabled={!file} onClick={() => put()}>→ Mettre sur le pad {sel + 1}</button>
      </div>
    </aside>
  );
});

// ---------- Frappes dessinées dans la prise ----------
export const Hits = memo(function Hits({ c, pads, pxs, w, h }) {
  const used = [...new Set(c.hits.map((x) => x[1]))].sort((a, b) => b - a); const rh = h / Math.max(4, used.length);
  return (
    <svg className="hits" width={w} height={h} aria-hidden="true">
      {c.hits.filter(([t]) => t >= c.offset - 0.001 && t < c.offset + c.len).map(([t, i, v], k) => <rect key={k} x={(t - c.offset) * pxs} y={used.indexOf(i) * rh + 0.5} width={Math.max(2, Math.min(7, pxs * 0.06))} height={Math.max(1.5, rh - 1)} opacity={(pads?.[i] ? 0.35 : 0.12) + 0.6 * v} />)}
    </svg>
  );
});

// ---------- Grille des frappes : une ligne par pad, une case par pas ----------
const HROW = 30; const NAME = 150;
// ---------- L'intérieur d'une prise : chaque frappe à sa vraie place ----------
// glisser = décaler (aimanté à la grille choisie, Alt = libre), clic dans le vide = ajouter, clic droit = effacer
export function HitEditor({ c, t, p, api, quant, pos }) {
  const box = useRef(null); const [wide, setWide] = useState(700); const [zoom, setZoom] = useState(1);
  const [pick, setPick] = useState(() => new Set()); // frappes choisies (les objets eux-mêmes)
  const [drag, setDrag] = useState(null);
  useEffect(() => { const el = box.current; if (!el) return undefined; const o = new ResizeObserver(() => setWide(el.clientWidth)); o.observe(el); return () => o.disconnect(); }, []);
  const off = c.offset || 0; const base = c.start - off; const beat = 60 / p.bpm; const bar = beat * p.beats;
  const free = quant === '0'; const step = stepOf(p, +quant || 16); const sw = free || quant === '24' ? 0 : t.swing ?? 0;
  const pps = (Math.max(300, wide - NAME - 14) / c.len) * zoom; const W = c.len * pps;
  const rows = t.pads.map((_, i) => i).filter((i) => t.pads[i] || c.hits.some((h) => h[1] === i)).reverse();
  const inside = (h) => h[0] >= off - 0.001 && h[0] < off + c.len - 0.001;
  const sel = c.hits.filter((h) => pick.has(h));
  const clampT = (x) => Math.min(off + c.len - 0.002, Math.max(off, x));
  const snap = (x) => clampT(snapTo(base + x, step, sw, bar) - base);
  // remplace les frappes choisies ; une autre frappe du même pad au même instant est remplacée
  const put = (list, make, sound) => {
    const now = new Map(list.map((h) => [h, make(h)])); const fresh = [...now.values()].filter(Boolean);
    api.current.setHits(c.id, c.hits.filter((h) => now.has(h) || !fresh.some((x) => x[1] === h[1] && Math.abs(x[0] - h[0]) < 0.008)).map((h) => (now.has(h) ? now.get(h) : h)).filter(Boolean));
    setPick(new Set(fresh));
    if (sound && fresh.length && !E.isPlaying()) api.current.hit(fresh[0][1], fresh[0][2]);
  };
  const add = (x, i) => { const at = free ? clampT(x) : snap(x); const h = [at, i, 0.8, at]; api.current.setHits(c.id, [...c.hits.filter((y) => y[1] !== i || Math.abs(y[0] - at) >= 0.008), h]); setPick(new Set([h])); if (!E.isPlaying()) api.current.hit(i, 0.8); };
  const shift = (h, dt, dr) => { const at = clampT(h[0] + dt); const k = rows.indexOf(h[1]) + dr; return [at, rows[Math.min(rows.length - 1, Math.max(0, k))], h[2], at]; };
  const wipe = (list) => put(list, () => null);
  const tidy = () => { const out = tidyHits(c, free ? 0 : step, sw, bar, sel.length ? new Set(sel) : null); api.current.setHits(c.id, out); setPick(new Set(sel.length ? out.filter((h) => !c.hits.includes(h)) : [])); };

  const place = (e) => { const r = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e) => {
    box.current.focus({ preventScroll: true });
    const { x, y } = place(e); const el = e.target.closest('[data-h]'); const h = el && c.hits[+el.dataset.h];
    if (e.button === 2) { if (h) wipe(pick.has(h) ? sel : [h]); return; }
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (h && (e.ctrlKey || e.shiftKey)) { setPick((s) => { const n = new Set(s); if (!n.delete(h)) n.add(h); return n; }); return; }
    if (h && !pick.has(h)) setPick(new Set([h]));
    setDrag({ h, x, y, x2: x, y2: y, dt: 0, dr: 0, moved: false });
  };
  const move = (e) => {
    if (!drag) return;
    const { x, y } = place(e); const moved = drag.moved || Math.hypot(x - drag.x, y - drag.y) > 3; if (!moved) return;
    let dt = 0; const dr = Math.round((y - drag.y) / HROW);
    if (drag.h) { const to = drag.h[0] + (x - drag.x) / pps; dt = (free || e.altKey ? clampT(to) : snap(to)) - drag.h[0]; if (Math.abs(x - drag.x) < 4 && dr) dt = 0; }
    setDrag({ ...drag, x2: x, y2: y, dt, dr, moved });
  };
  const up = () => {
    const d = drag; setDrag(null); if (!d) return;
    if (d.h) { if (d.moved && (d.dt || d.dr)) put(sel.includes(d.h) ? sel : [d.h], (h) => shift(h, d.dt, d.dr), true); else if (!d.moved && !E.isPlaying()) api.current.hit(d.h[1], d.h[2]); return; }
    if (!d.moved) { const i = rows[Math.floor(d.y / HROW)]; if (i != null) add(off + d.x / pps, i); return; }
    const [a, b] = [Math.min(d.x, d.x2) / pps + off, Math.max(d.x, d.x2) / pps + off]; const [r1, r2] = [Math.floor(Math.min(d.y, d.y2) / HROW), Math.floor(Math.max(d.y, d.y2) / HROW)];
    setPick(new Set(c.hits.filter((h) => { const r = rows.indexOf(h[1]); return inside(h) && h[0] >= a && h[0] <= b && r >= r1 && r <= r2; })));
  };
  const keys = (e) => {
    if (e.target !== box.current) return;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'a' && (e.ctrlKey || e.metaKey)) setPick(new Set(c.hits.filter(inside)));
    else if (e.key === 'Escape') setPick(new Set());
    else if (!sel.length) return;
    else if (e.key === 'Delete' || e.key === 'Backspace') wipe(sel);
    else if (dir) put(sel, (h) => shift(h, dir[0] * (free || e.altKey ? 0.01 : step), dir[1]), true);
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  if (!rows.length) return <p className="muted" style={{ padding: 12 }}>Mets d’abord des sons sur les pads.</p>;
  const lines = (every, color) => `repeating-linear-gradient(90deg, ${color} 0 1px, transparent 1px ${every * pps}px)`;
  const shiftX = (every) => -((c.start / every) % 1) * every * pps + 'px';
  const one = sel.length === 1 ? sel[0] : null; const gap = one ? Math.round((one[0] - (snapTo(base + one[0], step, sw, bar) - base)) * 1000) : 0;
  const m = one ? base + one[0] + 1e-6 : 0;
  return (
    <div className="he">
      <div className="he-bar">
        <span className="he-info">{one ? `${t.pads[one[1]]?.name ?? 'Pad ' + (one[1] + 1)} · mesure ${Math.floor(m / bar) + 1}, temps ${Math.floor((m % bar) / beat) + 1}${gap ? ` · ${gap > 0 ? '+' : '−'}${Math.abs(gap)} ms` : ' · calée'}` : sel.length ? sel.length + ' frappes choisies' : c.hits.filter(inside).length + ' frappes'}</span>
        <button type="button" id="he-tidy" title={free ? 'Remet les frappes choisies (ou toutes) comme tu les as jouées' : 'Met les frappes choisies (ou toutes) sur la grille'} onClick={tidy}>{free ? 'Comme joué' : sel.length ? 'Caler la sélection' : 'Caler tout'}</button>
        <label>Force <input type="range" id="he-vel" min="0.1" max="1" step="0.05" disabled={!sel.length} value={sel[0]?.[2] ?? 0.8} onChange={(e) => put(sel, (h) => [h[0], h[1], +e.target.value, h[3]])} /></label>
        <button type="button" id="he-del" disabled={!sel.length} onClick={() => wipe(sel)}>Effacer</button>
        <button type="button" aria-label="Zoom moins" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom / 1.5))}>−</button>
        <button type="button" id="he-zoom" aria-label="Zoom plus" disabled={zoom > 10} onClick={() => setZoom(zoom * 1.5)}>+</button>
        <small>Glisser : décaler (Alt : sans aimant) · clic : ajouter · clic droit : effacer · flèches : pas à pas</small>
      </div>
      <div className="he-box" ref={box} tabIndex={0} aria-label="Frappes de la prise" onKeyDown={keys}>
        <div className="he-names">{rows.map((i) => <button type="button" key={i} className="sg-name" style={{ '--k': PAD_COLORS[i], width: NAME, height: HROW }} onPointerDown={() => api.current.hit(i, 0.8)}><small>{i + 1}</small> {t.pads[i]?.name ?? 'vide'}</button>)}</div>
        <div className="he-lanes" style={{ width: W, height: rows.length * HROW, backgroundImage: [lines(bar, '#aeb4bd'), lines(beat, '#656b74'), step * pps > 5 && lines(step, '#363a40')].filter(Boolean).join(), backgroundPosition: [bar, beat, step].map((x) => shiftX(x) + ' 0').join() }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onContextMenu={(e) => e.preventDefault()}>
          {rows.map((i, r) => <i key={i} className="he-row" style={{ top: r * HROW, height: HROW }} />)}
          {c.hits.map((h0, k) => {
            if (!inside(h0)) return null;
            const on = pick.has(h0); const h = drag?.h && drag.moved && on ? shift(h0, drag.dt, drag.dr) : h0;
            return <b key={k} data-h={k} className={'he-hit' + (on ? ' on' : '')} style={{ '--k': PAD_COLORS[h[1]], left: (h[0] - off) * pps, top: rows.indexOf(h[1]) * HROW + 2, height: HROW - 5, width: Math.max(8, Math.min(20, step * pps - 2)), opacity: 0.45 + 0.55 * h[2] }} />;
          })}
          {drag && !drag.h && drag.moved && <u className="he-lasso" style={{ left: Math.min(drag.x, drag.x2), top: Math.min(drag.y, drag.y2), width: Math.abs(drag.x2 - drag.x), height: Math.abs(drag.y2 - drag.y) }} />}
          {pos >= c.start && pos < c.start + c.len && <div className="sg-now" style={{ left: (pos - c.start) * pps }} />}
        </div>
      </div>
    </div>
  );
}
