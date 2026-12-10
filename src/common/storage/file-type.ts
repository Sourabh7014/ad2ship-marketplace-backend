/** What multer hands us (memory storage). Kept local so we do not depend on @types/multer. */
export interface UploadedFileLike {
  buffer: Buffer;
  size: number;
  originalname?: string;
  mimetype?: string;
}

export interface SniffedFileType {
  ext: 'pdf' | 'jpg' | 'png' | 'webp';
  mime: string;
}

/** Detect the real file type from its first bytes — never trust the client's mimetype. */
export function sniffFileType(head: Buffer): SniffedFileType | null {
  if (head.length >= 5 && head.subarray(0, 5).toString('latin1') === '%PDF-')
    return { ext: 'pdf', mime: 'application/pdf' };
  if (
    head.length >= 3 &&
    head[0] === 0xff &&
    head[1] === 0xd8 &&
    head[2] === 0xff
  )
    return { ext: 'jpg', mime: 'image/jpeg' };
  if (
    head.length >= 8 &&
    head
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    head.length >= 12 &&
    head.subarray(0, 4).toString('latin1') === 'RIFF' &&
    head.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}
