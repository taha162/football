/**
 * What an uploaded picture carries besides the picture: phones write where it
 * was taken (GPS) into a photo, and anything can be appended after a picture's
 * end and still pass as that picture. Before a picture is stored, this keeps
 * the picture and how to turn it (orientation), and drops:
 *
 * - JPEG: the GPS block of the EXIF (emptied in place, so the rest of the EXIF,
 *   orientation included, stays readable), XMP (which can repeat the place) and
 *   comments; and anything after the end of the picture.
 * - PNG: text chunks, and the GPS block of its EXIF; anything after the end.
 * - WebP: XMP, and the GPS block of its EXIF; anything after the end.
 *
 * No library and no re-encoding: the picture's own data is copied as it is.
 * A file this can't follow is returned unchanged (it was already checked to be
 * a picture by its first bytes, and browsers won't treat it as anything else).
 */
export function cleanImage(bytes: Uint8Array, mime: string): Uint8Array {
  try {
    if (mime === "image/jpeg") return cleanJpeg(bytes);
    if (mime === "image/png") return cleanPng(bytes);
    if (mime === "image/webp") return cleanWebp(bytes);
  } catch {
    // A picture whose structure doesn't add up: kept as it came.
  }
  return bytes;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const ascii = (b: Uint8Array, from: number, length: number) => String.fromCharCode(...b.subarray(from, from + length));

// --- JPEG --------------------------------------------------------------------

function cleanJpeg(src: Uint8Array): Uint8Array {
  if (src[0] !== 0xff || src[1] !== 0xd8) return src;
  const b = src.slice(); // GPS is emptied in place: work on a copy
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  for (;;) {
    if (i + 4 > b.length || b[i] !== 0xff) return src;
    const marker = b[i + 1];
    if (marker === 0xd9) return src; // ends before any picture data
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) return src;
    const start = i + 4;
    const end = i + 2 + len;
    if (marker === 0xda) {
      // The picture data runs to the end marker (FF D9); inside it, FF is
      // always followed by 00 or a restart marker, so the first FF D9 is the end.
      for (let j = end; j + 1 < b.length; j++) {
        if (b[j] === 0xff && b[j + 1] === 0xd9) {
          parts.push(b.subarray(i, j + 2));
          return concat(parts);
        }
      }
      return src;
    }
    const isExif = marker === 0xe1 && len >= 8 && ascii(b, start, 6) === "Exif\0\0";
    if (isExif) clearExifGps(b, start + 6, end);
    // Dropped: XMP (other APP1), Photoshop/IPTC (APP13), comments (COM).
    const dropped = (marker === 0xe1 && !isExif) || marker === 0xed || marker === 0xfe;
    if (!dropped) parts.push(b.subarray(i, end));
    i = end;
  }
}

/** Bytes per value of each TIFF type (BYTE, ASCII, SHORT, LONG, RATIONAL, …). */
const TIFF_TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

/** Empties the GPS block of an EXIF (a TIFF structure from `tiff` to `end`). */
export function clearExifGps(b: Uint8Array, tiff: number, end: number): void {
  const le = b[tiff] === 0x49 && b[tiff + 1] === 0x49; // "II" little-endian, "MM" big-endian
  const u16 = (o: number) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u32 = (o: number) =>
    le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000 : b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
  const ifd0 = tiff + u32(tiff + 4);
  if (ifd0 + 2 > end) return;
  const entries = u16(ifd0);
  for (let n = 0; n < entries; n++) {
    const e = ifd0 + 2 + n * 12;
    if (e + 12 > end) return;
    if (u16(e) !== 0x8825) continue; // GPSInfo
    const gps = tiff + u32(e + 8);
    if (gps + 2 > end) return;
    const count = u16(gps);
    // Values longer than 4 bytes (the coordinates themselves) sit elsewhere: zeroed too.
    for (let k = 0; k < count; k++) {
      const g = gps + 2 + k * 12;
      if (g + 12 > end) break;
      const size = (TIFF_TYPE_SIZE[u16(g + 2)] ?? 1) * u32(g + 4);
      const at = tiff + u32(g + 8);
      if (size > 4 && at + size <= end) b.fill(0, at, at + size);
    }
    // The block stays where it is but lists no entries: readers find no place.
    b.fill(0, gps, Math.min(end, gps + 2 + count * 12));
  }
}

// --- PNG ---------------------------------------------------------------------

const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt"]);

function cleanPng(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
    const end = i + 12 + len;
    if (end > b.length) return b;
    const type = ascii(b, i + 4, 4);
    if (type === "eXIf") {
      // Kept for its orientation, without the place; its checksum follows the change.
      const chunk = b.slice(i, end);
      clearExifGps(chunk, 8, 8 + len);
      writeU32(chunk, 8 + len, crc32(chunk.subarray(4, 8 + len)));
      parts.push(chunk);
    } else if (!PNG_DROP.has(type)) {
      parts.push(b.subarray(i, end));
    }
    if (type === "IEND") return concat(parts);
    i = end;
  }
  return b;
}

function writeU32(b: Uint8Array, at: number, v: number) {
  b[at] = (v >>> 24) & 0xff;
  b[at + 1] = (v >>> 16) & 0xff;
  b[at + 2] = (v >>> 8) & 0xff;
  b[at + 3] = v & 0xff;
}

let crcTable: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// --- WebP --------------------------------------------------------------------

function cleanWebp(b: Uint8Array): Uint8Array {
  const riff = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
  const total = Math.min(b.length, 8 + riff);
  const chunks: Uint8Array[] = [];
  let i = 12;
  let vp8x: Uint8Array | null = null;
  while (i + 8 <= total) {
    const len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
    const end = i + 8 + len + (len & 1);
    if (end > total + (len & 1)) return b;
    const type = ascii(b, i, 4);
    if (type !== "XMP ") {
      const chunk = b.slice(i, Math.min(end, total));
      if (type === "VP8X") vp8x = chunk;
      if (type === "EXIF") {
        // Kept for its orientation, without the place (some writers start it with "Exif\0\0").
        const tiff = len >= 6 && ascii(chunk, 8, 6) === "Exif\0\0" ? 14 : 8;
        clearExifGps(chunk, tiff, 8 + len);
      }
      chunks.push(chunk);
    }
    i = end;
  }
  // The header's flags no longer announce XMP (0x04).
  if (vp8x && vp8x.length > 8) vp8x[8] &= ~0x04;
  const body = concat(chunks);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  out.set(body, 12);
  const size = 4 + body.length;
  out[4] = size & 0xff;
  out[5] = (size >> 8) & 0xff;
  out[6] = (size >> 16) & 0xff;
  out[7] = (size >> 24) & 0xff;
  return out;
}
