import { useEffect, useRef } from 'react';
import KnobArt from './fx/KnobArt.jsx';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const ten = (v) => (Math.round(v * 100) / 10).toLocaleString('fr-FR');
export const pct = (v) => Math.round(v * 100) + ' %';
// nombre à une décimale, à la française : 1,5 ou −1,9
export const dec = (v, n = 1) => v.toFixed(n).replace(/^-(?=[0.]*$)/, '').replace('-', '−').replace('.', ',');
export const db = (v) => (v <= 0.0001 ? '−∞' : dec(20 * Math.log10(v)));
export const panTxt = (v) => (Math.abs(v) < 0.02 ? 'C' : (v < 0 ? 'G ' : 'D ') + Math.round(Math.abs(v) * 100));

// Bouton rond : glisser vers le haut ou le bas, flèches, double-clic = valeur par défaut ;
// molette seulement après avoir cliqué dessus (sinon, défiler la page déréglerait tout)
// couleurs de capuchon, comme sur une console
export const CAP = { gain: '#e0582f', low: '#3a78e0', mid: '#2fa65f', high: '#d9443a', pres: '#e8a23a', time: '#e9c63a', send: '#f08a24', pan: '#e9e6df', vol: '#9aa0a8', dyn: '#7a62d8' };

export default function Knob({ id, label, value, min = 0, max = 1, step = 0.01, def, fmt = ten, onChange, size = 46, disabled, cap = CAP.vol, kind = 'mix', ink }) {
  const drag = useRef(null);
  const t = (value - min) / (max - min);
  const ang = -135 + 270 * t;
  const set = (v) => onChange(clamp(Math.round(v / step) * step, min, max));
  const k = Math.max(step, (max - min) / 20);
  const face = useRef(null);
  const wheel = useRef(null);
  wheel.current = (e) => { if (disabled || document.activeElement !== face.current) return; e.preventDefault(); set(value + (e.deltaY < 0 ? k : -k)); };
  useEffect(() => { const el = face.current; const on = (e) => wheel.current(e); el.addEventListener('wheel', on, { passive: false }); return () => el.removeEventListener('wheel', on); }, []);
  return (
    <div className={'knob' + (disabled ? ' off' : '')}>
      <div ref={face} id={id} role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        aria-valuetext={fmt(value)} className="knob-face" style={{ width: size, height: size }}
        onPointerDown={(e) => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, v: value }; }}
        onPointerMove={(e) => { const d = drag.current; if (d) set(d.v + ((d.y - e.clientY) / 160) * (max - min)); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={() => def != null && !disabled && set(def)}
        onKeyDown={(e) => {
          if (disabled) return;
          const m = { ArrowUp: k, ArrowRight: k, ArrowDown: -k, ArrowLeft: -k }[e.key];
          if (m) { e.preventDefault(); e.stopPropagation(); set(value + m); }
        }}>
        <KnobArt kind={kind} size={size} ang={ang} off={disabled} cap={cap} ink={ink} from={min < 0 && max > 0 ? -135 - (270 * min) / (max - min) : -135} ticks={kind !== "pedal"} />
      </div>
      <span className="knob-label">{label}</span>
      <b className="knob-num">{fmt(value)}</b>
    </div>
  );
}
