// A pretend handle that behaves like the real one and speaks the same protocol. Used by the tests and by the on-screen test handle.
import { encode, SENSOR, COUNTS } from './protocol.js';
let boots = 0;
export class VirtualHandle {
  constructor(o = {}) { Object.assign(this, { turns: 0, full: 5, lockAt: 4, unlocked: false, micro: 0, slideMm: 0, roll: 0, adv: 0, button: 0, ms: 0, seq: 0, noise: 0, slip: 0, twist: null, boot: ++boots, zero: 0, sensors: SENSOR.wheel | SENSOR.micro | SENSOR.slide | SENSOR.roll | SENSOR.shaft | SENSOR.lock }, o); }
  power() { this.zero = this.turns; this.boot = ++boots; this.ms = this.seq = 0; }   // switched off and on: the board counts from where the wheel stands now
  turn(dt) { // counts only the turns that move the valve. At the lock the real wheel turns on and clicks, but the valve waits until the button is pressed. Turning back sets the lock again
    let t = this.turns + dt; if (!this.unlocked && this.turns <= this.lockAt && t > this.lockAt) t = this.lockAt; this.turns = Math.min(this.full, Math.max(0, t)); if (this.turns < this.lockAt - 0.2) this.unlocked = false; }
  press(on) { this.button = on ? 1 : 0; if (on && this.turns >= this.lockAt - 0.02) this.unlocked = true; }
  line(dt) { this.ms += dt * 1000; const n = () => (Math.random() - 0.5) * 2 * this.noise; return encode({ seq: this.seq++, ms: this.ms, wheel: ((this.turns - this.zero) * (1 - this.slip) + n()) * COUNTS, micro: this.micro * COUNTS, slide: this.slideMm * 10, buttons: this.button, roll: (this.roll + n() * 20) * 100, adv: this.adv * 100, twist: (this.twist ?? this.roll) * 100, sensors: this.sensors, boot: this.boot }); }
}
