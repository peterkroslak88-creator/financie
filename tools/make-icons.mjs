// Vytvorí ikony appky (PNG + SVG) priamo v Node.js – bez externých knižníc.
// Spustenie: npm run icons
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = fileURLToPath(new URL('../docs/icons/', import.meta.url));

// ---- Návrh ikony (súradnice od 0 do 1) ----
// Tyrkysový štvorec s jemným prechodom, tri stĺpce grafu (najvyšší zlatý) a čiara pod nimi.
const BG_TOP_LEFT = [20, 184, 166]; // #14b8a6
const BG_BOTTOM_RIGHT = [15, 94, 89]; // #0f5e59
const CORNER = 0.2237; // zaoblenie rohov ako pri ikonách v iPhone
const SHAPES = [
  { x0: 0.27, y0: 0.49, x1: 0.39, y1: 0.69, r: 0.03, color: [255, 255, 255], alpha: 0.72 },
  { x0: 0.44, y0: 0.38, x1: 0.56, y1: 0.69, r: 0.03, color: [255, 255, 255], alpha: 0.9 },
  { x0: 0.61, y0: 0.25, x1: 0.73, y1: 0.69, r: 0.03, color: [252, 211, 77], alpha: 1 },
  { x0: 0.22, y0: 0.725, x1: 0.78, y1: 0.755, r: 0.015, color: [255, 255, 255], alpha: 0.95 },
];
const BACKGROUND = { x0: 0, y0: 0, x1: 1, y1: 1, r: CORNER };

const OUTPUTS = [
  { file: 'icon-192.png', size: 192, rounded: true, alpha: true },
  { file: 'icon-512.png', size: 512, rounded: true, alpha: true },
  { file: 'icon-maskable-512.png', size: 512, rounded: false, alpha: true },
  { file: 'apple-touch-icon.png', size: 180, rounded: false, alpha: false }, // iPhone si rohy zaoblí sám
];

const mix = (a, b, t) => a + (b - a) * t;

// Vzdialenosť bodu od zaobleného obdĺžnika (záporná = vnútri).
function roundRectDistance(px, py, s) {
  const cx = (s.x0 + s.x1) / 2;
  const cy = (s.y0 + s.y1) / 2;
  const qx = Math.abs(px - cx) - ((s.x1 - s.x0) / 2 - s.r);
  const qy = Math.abs(py - cy) - ((s.y1 - s.y0) / 2 - s.r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - s.r;
}

function render(size, rounded) {
  const SAMPLES = 4; // vyhladzovanie hrán (4 × 4 vzorky na pixel)
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let covered = 0;
      for (let sy = 0; sy < SAMPLES; sy += 1) {
        for (let sx = 0; sx < SAMPLES; sx += 1) {
          const u = (x + (sx + 0.5) / SAMPLES) / size;
          const v = (y + (sy + 0.5) / SAMPLES) / size;
          if (rounded && roundRectDistance(u, v, BACKGROUND) > 0) continue;
          const t = (u + v) / 2;
          let cr = mix(BG_TOP_LEFT[0], BG_BOTTOM_RIGHT[0], t);
          let cg = mix(BG_TOP_LEFT[1], BG_BOTTOM_RIGHT[1], t);
          let cb = mix(BG_TOP_LEFT[2], BG_BOTTOM_RIGHT[2], t);
          for (const s of SHAPES) {
            if (roundRectDistance(u, v, s) <= 0) {
              cr = mix(cr, s.color[0], s.alpha);
              cg = mix(cg, s.color[1], s.alpha);
              cb = mix(cb, s.color[2], s.alpha);
            }
          }
          r += cr;
          g += cg;
          b += cb;
          covered += 1;
        }
      }
      if (!covered) continue;
      const i = (y * size + x) * 4;
      pixels[i] = Math.round(r / covered);
      pixels[i + 1] = Math.round(g / covered);
      pixels[i + 2] = Math.round(b / covered);
      pixels[i + 3] = Math.round((covered / (SAMPLES * SAMPLES)) * 255);
    }
  }
  return pixels;
}

// ---- Zápis PNG ----
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba, withAlpha) {
  const channels = withAlpha ? 4 : 3;
  const stride = size * channels + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * stride] = 0; // bez filtra
    for (let x = 0; x < size; x += 1) {
      for (let c = 0; c < channels; c += 1) raw[y * stride + 1 + x * channels + c] = rgba[(y * size + x) * 4 + c];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // 8 bitov na kanál
  header[9] = withAlpha ? 6 : 2; // RGBA alebo RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function toSvg() {
  const n = (value) => Number((value * 512).toFixed(2));
  const hex = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  const shapes = SHAPES.map((s) => `  <rect x="${n(s.x0)}" y="${n(s.y0)}" width="${n(s.x1 - s.x0)}" height="${n(s.y1 - s.y0)}" rx="${n(s.r)}" fill="${hex(s.color)}"${s.alpha < 1 ? ` fill-opacity="${s.alpha}"` : ''}/>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${hex(BG_TOP_LEFT)}"/>
      <stop offset="1" stop-color="${hex(BG_BOTTOM_RIGHT)}"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${n(CORNER)}" fill="url(#bg)"/>
${shapes}
</svg>
`;
}

mkdirSync(OUT_DIR, { recursive: true });
for (const output of OUTPUTS) {
  writeFileSync(join(OUT_DIR, output.file), encodePng(output.size, render(output.size, output.rounded), output.alpha));
  console.log(`✓ ${output.file} (${output.size} × ${output.size})`);
}
writeFileSync(join(OUT_DIR, 'icon.svg'), toSvg());
console.log('✓ icon.svg');
