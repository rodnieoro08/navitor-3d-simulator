// Turns a compiled program (Arduino IDE: Sketch > Export Compiled Binary, the .ino.bin file) into a file that is dragged onto
// the drive of an Adafruit ESP32-S3 board, so that nobody else needs the Arduino IDE.
//   node firmware/make-uf2.mjs PROGRAM.bin PROGRAM.uf2
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function uf2(bin) {  // 512-byte blocks with 256 bytes of program each. Addresses count from the start of the program
  const n = Math.ceil(bin.length / 256), out = Buffer.alloc(n * 512);
  for (let i = 0; i < n; i++) {
    const head = [0x0A324655, 0x9E5D5157, 0x2000, i * 256, 256, i, n, 0xC47E5767];  // the last one means ESP32-S3
    head.forEach((v, k) => out.writeUInt32LE(v, i * 512 + k * 4));
    bin.copy(out, i * 512 + 32, i * 256, (i + 1) * 256);
    out.writeUInt32LE(0x0AB16F30, i * 512 + 508);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [from, to] = process.argv.slice(2);
  writeFileSync(to, uf2(readFileSync(from)));
}
