// Tiny structurally-valid images for tests (the server re-writes uploads and rejects malformed ones).
import zlib from 'node:zlib';
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
export const pngChunk = (type, data = Buffer.alloc(0)) => { const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); return Buffer.concat([u32(data.length), td, u32(zlib.crc32(td))]); };
/** valid PNG; `extra` chunks are inserted before IDAT; `pad` bytes of filler go into the IDAT chunk */
export function makePng({ extra = [], pad = 0, seed = 0 } = {}) {
  const ihdr = Buffer.concat([u32(1), u32(1), Buffer.from([8, 0, 0, 0, 0])]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), ...extra, pngChunk('IDAT', Buffer.concat([zlib.deflateSync(Buffer.from([0, seed & 255])), Buffer.alloc(pad)])), pngChunk('IEND')]);
}
const seg = (m, data) => { const l = Buffer.alloc(2); l.writeUInt16BE(data.length + 2); return Buffer.concat([Buffer.from([0xff, m]), l, data]); };
/** valid-structure JPEG: JFIF, optional extra APPn/COM segments, SOF0, SOS + entropy bytes, EOI; `trailer` is appended after EOI */
export function makeJpeg({ segments = [], pad = 0, trailer = null, seed = 0 } = {}) {
  const jfif = seg(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
  const sof = seg(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
  const sos = seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0]));
  return Buffer.concat([Buffer.from([0xff, 0xd8]), jfif, ...segments, sof, sos, Buffer.from([0x12, seed & 0x7f, 0x34]), Buffer.alloc(pad, 0x55), Buffer.from([0xff, 0xd9]), ...(trailer ? [trailer] : [])]);
}
export const exifSeg = (payload = 'GPSLatitude=12.9716;GPSLongitude=77.5946') => seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), Buffer.from(payload)]));
export const jpegSeg = seg;
const riff = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32LE(data.length); return Buffer.concat([Buffer.from(type, 'latin1'), l, data, ...(data.length & 1 ? [Buffer.alloc(1)] : [])]); };
export const webpChunk = riff;
export function makeWebp({ extra = [], vp8xFlags = null } = {}) {
  const vp8 = riff('VP8 ', Buffer.from([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 1, 0, 1, 0, 0, 0]));
  const parts = [];
  if (vp8xFlags != null) parts.push(riff('VP8X', Buffer.from([vp8xFlags, 0, 0, 0, 0, 0, 0, 0, 0, 0])));
  parts.push(...extra, vp8);
  const body = Buffer.concat([Buffer.from('WEBP'), ...parts]); const l = Buffer.alloc(4); l.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from('RIFF'), l, body]);
}
