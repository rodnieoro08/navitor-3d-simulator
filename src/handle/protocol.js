// One text line per reading, the same over USB serial and Bluetooth:
//   H1,seq,ms,wheel,micro,slide,buttons,roll,adv,twist,sensors,boot*CC
// wheel, micro: encoder counts since power-up (4096 per roller turn)   slide: 0.1 mm   roll, twist: 0.01 deg   adv: 0.01 mm
// which way is plus: micro with the arrow, roll and twist clockwise seen from behind the handle, adv pushed in. The wheel and the slide may count either way, because they are calibrated
// buttons: bit 0 lock button   sensors: which sensors are working (SENSOR)
// boot: a number drawn at power-up. A new one means that every count began again at 0   CC: CRC-8 (poly 0x07) of everything before the *, two hex digits
export const SENSOR = { wheel: 1, micro: 2, slide: 4, roll: 8, shaft: 16, lock: 32 };
export const COUNTS = 4096;
const KEYS = ['seq', 'ms', 'wheel', 'micro', 'slide', 'buttons', 'roll', 'adv', 'twist', 'sensors', 'boot'];
export function crc8(s) { let c = 0; for (let i = 0; i < s.length; i++) { c ^= s.charCodeAt(i) & 255; for (let b = 0; b < 8; b++) c = c & 128 ? ((c << 1) ^ 7) & 255 : (c << 1) & 255; } return c; }
export function encode(o) { const body = 'H1,' + KEYS.map(k => Math.round(o[k] || 0)).join(','); return body + '*' + crc8(body).toString(16).toUpperCase().padStart(2, '0') + '\n'; }
export function decode(line) {
  const m = /^(H1(?:,-?\d+){11})\*([0-9A-F]{2})$/.exec(line.trim()); if (!m || crc8(m[1]) !== parseInt(m[2], 16)) return null;
  const v = m[1].split(',').slice(1).map(Number), o = {}; KEYS.forEach((k, i) => { o[k] = v[i]; }); return o;
}
// Joins chunks into lines. Bluetooth and serial both cut the text at arbitrary places.
export class LineReader {
  constructor(onSample) { this.buf = ''; this.onSample = onSample; this.bad = 0; this.good = 0; }
  push(text) { this.buf += text; let i; while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1); if (!l.trim()) continue; const s = decode(l); if (s) { this.good++; this.onSample(s); } else this.bad++; } if (this.buf.length > 400) this.buf = ''; }
}
