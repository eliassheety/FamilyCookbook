// Renders the PNG app icons from web/scripts/icon-source.png: `npm run icons`.
// Standard icons (icon-192, icon-512) get rounded corners matching the app's squircle geometry;
// maskable-512 and apple-touch-icon stay full-bleed Cedar green so Android/iOS OS masks never show seams.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const srcPath = fileURLToPath(new URL('./icon-source.png', import.meta.url));
const outDir = new URL('../public/icons/', import.meta.url);
const BG = { r: 46, g: 92, b: 66, alpha: 1 }; // #2E5C42 (matches source canvas & Cedar #2F5D43)

function roundedMask(size) {
  const rx = Math.round((size * 116) / 512);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${rx}" fill="#fff"/></svg>`);
}

async function writeRounded(size, name) {
  const resized = await sharp(srcPath).resize(size, size, { fit: 'cover' }).ensureAlpha().png().toBuffer();
  await sharp(resized)
    .composite([{ input: roundedMask(size), blend: 'dest-in' }])
    .png({ compressionLevel: 9, palette: true, quality: 92 })
    .toFile(fileURLToPath(new URL(name, outDir)));
  console.log('wrote', name);
}

async function writeFullBleed(size, innerScale, name) {
  const inner = Math.round(size * innerScale);
  const pad = Math.round((size - inner) / 2);
  const scaled = await sharp(srcPath).resize(inner, inner, { fit: 'cover' }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: scaled, left: pad, top: pad }])
    .png({ compressionLevel: 9, palette: true, quality: 92 })
    .toFile(fileURLToPath(new URL(name, outDir)));
  console.log('wrote', name);
}

await writeRounded(48, 'favicon.png');
await writeRounded(192, 'icon-192.png');
await writeRounded(512, 'icon-512.png');
await writeFullBleed(512, 0.86, 'maskable-512.png');
await writeFullBleed(180, 0.96, 'apple-touch-icon.png');
