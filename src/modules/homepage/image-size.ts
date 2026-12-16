export interface ImageSize {
  width: number;
  height: number;
}

/**
 * Width and height from the header of a PNG, JPEG or WebP file; null when the file is damaged.
 * (A few bytes of parsing instead of an image library: nothing is decoded or resized here.)
 */
export function imageSize(file: Buffer): ImageSize | null {
  try {
    const size = read(file);
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch {
    // Reading past the end of a cut-off file.
    return null;
  }
}

function read(b: Buffer): ImageSize | null {
  if (b.readUInt32BE(0) === 0x89504e47)
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.readUInt16BE(0) === 0xffd8) return jpeg(b);
  if (b.toString('latin1', 0, 4) === 'RIFF') return webp(b);
  return null;
}

function jpeg(b: Buffer): ImageSize | null {
  let at = 2;
  while (at < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) {
      at += 1; // padding
      continue;
    }
    // A frame header (SOF0–SOF15), except DHT, JPG and DAC, which share the range.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    at += 2 + b.readUInt16BE(at + 2);
  }
  return null;
}

function webp(b: Buffer): ImageSize | null {
  switch (b.toString('latin1', 12, 16)) {
    case 'VP8 ':
      return {
        width: b.readUInt16LE(26) & 0x3fff,
        height: b.readUInt16LE(28) & 0x3fff,
      };
    case 'VP8L': {
      const bits = b.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    case 'VP8X':
      return {
        width: b.readUIntLE(24, 3) + 1,
        height: b.readUIntLE(27, 3) + 1,
      };
    default:
      return null;
  }
}
