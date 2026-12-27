import { useRef } from 'react';
import KnobArt from './fx/KnobArt.jsx';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const ten = (v) => (Math.round(v * 100) / 10).toLocaleString('fr-FR');
export const pct = (v) => Math.round(v * 100) + ' %';

// Bouton rond : glisser vers le haut ou le bas, molette, flèches, double-clic = valeur par défaut
// couleurs de capuchon, comme sur une console
export const CAP = { gain: '#e0582f', low: '#3a78e0', mid: '#2fa65f', high: '#d9443a', pres: '#e8a23a', time: '#e9c63a', send: '#f08a24', pan: '#e9e6df', vol: '#9aa0a8', dyn: '#7a62d8' };

export default function Knob({ id, label, value, min = 0, max = 1, step = 0.01, def, fmt = ten, onChange, size = 46, disabled, cap = CAP.vol, kind = 'mix', ink }) {
  const drag = useRef(null);
  const t = (value - min) / (max - min);
  const ang = -135 + 270 * t;
  const set = (v) => onChange(clamp(Math.round(v / step) * step, min, max));
  const k = (max - min) / 20;
  return (
    <div className={'knob' + (disabled ? ' off' : '')}>
      <div id={id} role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        aria-valuetext={fmt(value)} className="knob-face" style={{ width: size, height: size }}
        onPointerDown={(e) => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, v: value }; }}
        onPointerMove={(e) => { const d = drag.current; if (d) set(d.v + ((d.y - e.clientY) / 160) * (max - min)); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onWheel={(e) => { if (!disabled) set(value + (e.deltaY < 0 ? k : -k)); }}
        onDoubleClick={() => def != null && !disabled && set(def)}
        onKeyDown={(e) => {
          if (disabled) return;
          const m = { ArrowUp: k, ArrowRight: k, ArrowDown: -k, ArrowLeft: -k }[e.key];
          if (m) { e.preventDefault(); e.stopPropagation(); set(value + m); }
        }}>
        <KnobArt kind={kind} size={size} ang={ang} off={disabled} cap={cap} ink={ink} ticks={kind !== "pedal"} />
      </div>
      <span className="knob-label">{label}</span>
      <b className="knob-num">{fmt(value)}</b>
    </div>
  );
}
