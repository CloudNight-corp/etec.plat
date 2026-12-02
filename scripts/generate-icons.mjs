import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

// Pure Node PNG generator for crisp orange-white ETEC PWA icons
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createEtecIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const rCorner = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(0, Math.abs(x - size / 2) - (size / 2 - rCorner));
      const dy = Math.max(0, Math.abs(y - size / 2) - (size / 2 - rCorner));
      const inRoundedRect = dx * dx + dy * dy <= rCorner * rCorner;

      if (!inRoundedRect) {
        raw[px] = 255;
        raw[px + 1] = 247;
        raw[px + 2] = 237;
        raw[px + 3] = 255;
        continue;
      }

      // Academic orange gradient background (#EA580C -> #F97316)
      const t = (x + y) / (2 * size);
      let r = Math.round(234 + (249 - 234) * t);
      let g = Math.round(88 + (115 - 88) * t);
      let b = Math.round(12 + (22 - 12) * t);

      // Draw crisp white academic "E" monogram + graduation cap accent
      const nx = x / size;
      const ny = y / size;

      const inVerticalBar = nx >= 0.28 && nx <= 0.40 && ny >= 0.25 && ny <= 0.75;
      const inTopBar = nx >= 0.28 && nx <= 0.72 && ny >= 0.25 && ny <= 0.36;
      const inMidBar = nx >= 0.28 && nx <= 0.65 && ny >= 0.445 && ny <= 0.555;
      const inBotBar = nx >= 0.28 && nx <= 0.72 && ny >= 0.64 && ny <= 0.75;

      // Small gold/cream academic dot
      const dotDist = Math.hypot(nx - 0.72, ny - 0.50);
      const inDot = dotDist <= 0.055;

      if (inVerticalBar || inTopBar || inMidBar || inBotBar) {
        r = 255;
        g = 255;
        b = 255;
      } else if (inDot) {
        r = 255;
        g = 237;
        b = 213;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.join(process.cwd(), 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon-192.png'), createEtecIconPng(192));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), createEtecIconPng(512));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), createEtecIconPng(180));
console.info('Generated PWA PNG icons in public/icons/');
