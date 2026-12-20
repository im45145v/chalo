// Dependency-free image metadata stripping. Returns a NEW buffer with only the pixel-relevant structure kept,
// or throws {malformed:true}. JPEG: drop APP1..APP13/15 (EXIF/XMP/IPTC/ICC), COM, bytes after EOI. PNG: whitelist chunks.
// WebP: drop EXIF/XMP/ICCP/unknown chunks, rebuild RIFF size and VP8X flags.
import zlib from 'node:zlib';

const bad = (m) => Object.assign(new Error(m || 'malformed image'), { malformed: true });

export function sanitizeJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw bad('not a jpeg');
  const out = [buf.subarray(0, 2)];
  let i = 2, sawSof = false, sawSos = false, sawEoi = false;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw bad('jpeg: expected marker');
    while (buf[i] === 0xff && i < buf.length) i++; // fill bytes
    const m = buf[i++];
    if (m === undefined) throw bad('jpeg: truncated');
    if (m === 0xd9) { out.push(Buffer.from([0xff, 0xd9])); sawEoi = true; break; } // EOI: anything after is dropped
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { out.push(Buffer.from([0xff, m])); continue; } // standalone markers
    if (m === 0x00) throw bad('jpeg: bad marker');
    if (i + 2 > buf.length) throw bad('jpeg: truncated');
    const len = buf.readUInt16BE(i);
    if (len < 2 || i + len > buf.length) throw bad('jpeg: bad segment length');
    const seg = buf.subarray(i - 2, i + len); // ff m len.. data
    i += len;
    const isApp = m >= 0xe0 && m <= 0xef;
    let keep = true;
    if (m === 0xfe) keep = false; // comment
    else if (isApp) keep = m === 0xe0 ? seg.subarray(4, 9).toString('latin1') === 'JFIF\0' : m === 0xee; // keep JFIF and Adobe (colour transform) only
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) sawSof = true;
    if (keep) out.push(seg);
    if (m === 0xda) { // SOS: entropy-coded data until next real marker
      sawSos = true;
      const start = i;
      while (i < buf.length) {
        if (buf[i] === 0xff) {
          const n = buf[i + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { i += 2; continue; }
          if (n === 0xff) { i++; continue; }
          break;
        }
        i++;
      }
      out.push(buf.subarray(start, i));
    }
  }
  if (!sawSof || !sawSos || !sawEoi) throw bad('jpeg: incomplete');
  return Buffer.concat(out);
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'bKGD', 'hIST', 'pHYs', 'acTL', 'fcTL', 'fdAT']);
export function sanitizePng(buf) {
  if (buf.length < 45 || !buf.subarray(0, 8).equals(PNG_SIG)) throw bad('not a png');
  const out = [PNG_SIG];
  let i = 8, first = true, sawIdat = false, sawEnd = false;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8);
    if (len > 0x7fffffff || i + 12 + len > buf.length) throw bad('png: bad chunk length');
    if (!/^[A-Za-z]{4}$/.test(type)) throw bad('png: bad chunk type');
    if (first && type !== 'IHDR') throw bad('png: IHDR must be first');
    first = false;
    const chunk = buf.subarray(i, i + 12 + len);
    if (zlib.crc32(chunk.subarray(4, 8 + len)) !== chunk.readUInt32BE(8 + len)) throw bad('png: bad crc');
    if (PNG_KEEP.has(type)) out.push(chunk);
    if (type === 'IDAT') sawIdat = true;
    i += 12 + len;
    if (type === 'IEND') { sawEnd = true; break; } // trailing bytes dropped
  }
  if (!sawIdat || !sawEnd) throw bad('png: incomplete');
  return Buffer.concat(out);
}

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF']);
export function sanitizeWebp(buf) {
  if (buf.length < 20 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') throw bad('not a webp');
  const riffEnd = 8 + buf.readUInt32LE(4);
  if (riffEnd > buf.length || riffEnd < 20) throw bad('webp: bad riff size');
  const chunks = [];
  let i = 12, image = false;
  while (i + 8 <= riffEnd) {
    const type = buf.toString('latin1', i, i + 4), len = buf.readUInt32LE(i + 4), end = i + 8 + len;
    if (end > riffEnd) throw bad('webp: bad chunk length');
    const padded = end + (len & 1);
    if (WEBP_KEEP.has(type)) {
      let data = Buffer.from(buf.subarray(i + 8, end));
      if (type === 'VP8X') { if (len < 10) throw bad('webp: bad VP8X'); data[0] &= ~(0x20 | 0x08 | 0x04); } // ICC, EXIF, XMP flags
      if (type === 'VP8 ' || type === 'VP8L' || type === 'ANMF') image = true;
      const hdr = Buffer.alloc(8); hdr.write(type, 0, 'latin1'); hdr.writeUInt32LE(len, 4);
      chunks.push(hdr, data, ...(len & 1 ? [Buffer.alloc(1)] : []));
    }
    i = padded;
  }
  if (!image) throw bad('webp: no image data');
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...chunks]);
  const head = Buffer.alloc(8); head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

export function sanitizeImage(buf, type) {
  if (type === 'image/jpeg') return sanitizeJpeg(buf);
  if (type === 'image/png') return sanitizePng(buf);
  if (type === 'image/webp') return sanitizeWebp(buf);
  throw bad('unsupported');
}
