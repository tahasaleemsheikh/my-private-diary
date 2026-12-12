// Renders the app icons (PNG) from one SVG design. Run: npm run icons
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Diary page with a small lock, drawn on a 64x64 grid (same design as public/favicon.svg).
const glyph = `
  <path d="M20 14h20a6 6 0 0 1 6 6v30H24a4 4 0 0 1-4-4z" fill="#fff"/>
  <path d="M24 50a4 4 0 0 1 0-8h22" fill="none" stroke="#c7c4f7" stroke-width="3"/>
  <path d="M28 24h12M28 31h8" stroke="#4f46e5" stroke-width="3" stroke-linecap="round"/>
  <circle cx="44" cy="44" r="9" fill="#1b1b1f"/>
  <path d="M41 44v-2a3 3 0 0 1 6 0v2" fill="none" stroke="#fff" stroke-width="2"/>
  <rect x="40" y="44" width="8" height="5" rx="1" fill="#fff"/>`;

/**
 * rounded: transparent corners (for "any" icons and the favicon look)
 * scale:   glyph size; maskable icons keep the glyph inside the central safe circle
 */
function svg(size, { rounded, scale }) {
  // The glyph's visual centre is about (36.5, 33.5); move it to the middle.
  const g = `<g transform="translate(32 32) scale(${scale}) translate(-36.5 -33.5)">${glyph}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6366f1"/>
      <stop offset="1" stop-color="#4338ca"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" ${rounded ? 'rx="14"' : ''} fill="url(#bg)"/>
  ${g}
</svg>`;
}

const outputs = [
  { file: 'public/icons/icon-192.png', size: 192, rounded: true, scale: 1.05 },
  { file: 'public/icons/icon-512.png', size: 512, rounded: true, scale: 1.05 },
  { file: 'public/icons/icon-maskable-512.png', size: 512, rounded: false, scale: 0.78 },
  { file: 'public/apple-touch-icon.png', size: 180, rounded: false, scale: 0.9 },
];

for (const o of outputs) {
  const out = resolve(root, o.file);
  await mkdir(dirname(out), { recursive: true });
  await sharp(Buffer.from(svg(o.size, o))).png({ compressionLevel: 9 }).toFile(out);
  console.log('wrote', o.file);
}
