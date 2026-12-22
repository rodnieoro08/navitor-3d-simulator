// Finds a Chrome / Chromium for the interface tests: CHROME_PATH, or the usual places on a Mac or on Linux.
import fs from 'fs'; import { chromium } from 'playwright-core';
const places = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/opt/google/chrome/chrome'].filter(Boolean);
export async function open() { const path = places.find(p => fs.existsSync(p)); if (!path) throw new Error('No Chrome found. Set CHROME_PATH.'); return chromium.launch({ executablePath: path, args: process.platform === 'linux' ? ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [] }); }
