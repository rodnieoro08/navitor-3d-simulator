// The two ways a handle can reach the page. Both deliver the same text lines.
import { LineReader } from './protocol.js';
const UART = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', UART_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
export const canUsb = () => 'serial' in navigator, canBluetooth = () => 'bluetooth' in navigator;
export async function openUsb(onSample, onClose) {
  const port = await navigator.serial.requestPort(); await port.open({ baudRate: 115200 }); const lines = new LineReader(onSample), dec = new TextDecoder(); let stop = false, reader;
  const run = (async () => { try { while (port.readable && !stop) { reader = port.readable.getReader(); try { for (; ;) { const { value, done } = await reader.read(); if (done) break; lines.push(dec.decode(value, { stream: true })); } } finally { reader.releaseLock(); } } } catch { /* unplugged */ } try { await port.close(); } catch { } onClose(); })();
  return { lines, close: async () => { stop = true; try { await reader.cancel(); } catch { } await run; } };   // only when the port is really closed can it be opened again
}
export async function openBluetooth(onSample, onClose) {
  const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [UART] }] }), lines = new LineReader(onSample), dec = new TextDecoder(); dev.addEventListener('gattserverdisconnected', onClose, { once: true });
  const ch = await (await (await dev.gatt.connect()).getPrimaryService(UART)).getCharacteristic(UART_TX); ch.addEventListener('characteristicvaluechanged', e => lines.push(dec.decode(e.target.value, { stream: true }))); await ch.startNotifications();
  return { lines, close: async () => dev.gatt.disconnect() };
}
