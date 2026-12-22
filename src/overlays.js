// What is drawn on top of the images. Display only: never read by the simulation or the scoring.
export const OV_KEY = 'navitor-sim-overlays-v2';
export const OVERLAYS = [
  { key: 'labels', label: 'Labels', desc: 'Names of the anatomy and the device parts' },
  { key: 'guides', label: 'Guide lines', desc: 'Annulus ring, cusp points and the 3 mm target line' },
  { key: 'measures', label: 'Depth on the image', desc: 'Calipers that show how deep the valve sits' },
];
export const defaultOverlays = () => Object.fromEntries(OVERLAYS.map(o => [o.key, true]));
export function loadOverlays() {
  const o = defaultOverlays();
  try { const raw = window.localStorage.getItem(OV_KEY); if (raw) { const j = JSON.parse(raw); for (const k in o) if (typeof j[k] === 'boolean') o[k] = j[k]; } } catch (e) { /* storage blocked: defaults */ }
  return o;
}
export function saveOverlays(o) { try { window.localStorage.setItem(OV_KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } }
