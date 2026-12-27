// Détection de hauteur (autocorrélation), pour l'accordeur
const NOTES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const NOTES_EN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (m, fr = true) => (fr ? NOTES : NOTES_EN)[((m % 12) + 12) % 12];
export function detectPitch(input, sr) {
  let size = input.length;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += input[i] * input[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.01) return -1;

  let r1 = 0;
  let r2 = size - 1;
  const th = 0.2;
  for (let i = 0; i < size / 2; i++) if (Math.abs(input[i]) < th) { r1 = i; break; }
  for (let i = 1; i < size / 2; i++) if (Math.abs(input[size - i]) < th) { r2 = size - i; break; }
  const buf = input.slice(r1, r2);
  size = buf.length;

  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    let sum = 0;
    for (let j = 0; j < size - i; j++) sum += buf[j] * buf[j + i];
    c[i] = sum;
  }
  let d = 0;
  while (d < size - 1 && c[d] > c[d + 1]) d++;
  let max = -1;
  let pos = -1;
  for (let i = d; i < size; i++) if (c[i] > max) { max = c[i]; pos = i; }
  if (pos <= 0 || pos >= size - 1) return -1;
  let t0 = pos;
  const a = (c[pos - 1] + c[pos + 1] - 2 * c[pos]) / 2;
  const b = (c[pos + 1] - c[pos - 1]) / 2;
  if (a) t0 -= b / (2 * a);
  return sr / t0;
}
