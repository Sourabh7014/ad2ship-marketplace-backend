/// <reference types="jest" />

import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import {
  KycFileStorageService,
  MAX_KYC_FILE_BYTES,
} from './kyc-file-storage.service';
import type { R2Object } from './r2-storage.service';

class FakeR2 {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  async put(key: string, body: Buffer, contentType: string) {
    this.objects.set(key, { body, contentType });
  }

  async get(key: string): Promise<R2Object | null> {
    const object = this.objects.get(key);
    return object
      ? {
          stream: Readable.from([object.body]),
          contentType: object.contentType,
        }
      : null;
  }

  async head(key: string) {
    const object = this.objects.get(key);
    return object
      ? { contentType: object.contentType, size: object.body.length }
      : null;
  }
}

const SELLER = '01a26007-03d8-7211-87ed-fdb3a2b2dd16';
const OTHER_SELLER = '01a26007-0000-7000-8000-000000000000';
const PDF = Buffer.from('%PDF-1.7\n% test document\n');
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const upload = (buffer: Buffer) => ({ buffer, size: buffer.length });

describe('KYC document storage (Cloudflare R2)', () => {
  let r2: FakeR2;
  let storage: KycFileStorageService;

  beforeEach(() => {
    r2 = new FakeR2();
    storage = new KycFileStorageService(r2 as never);
  });

  it('puts the file in the seller’s KYC folder with the type read from its bytes', async () => {
    const stored = await storage.saveKycDocument(SELLER, {
      ...upload(PDF),
      mimetype: 'image/png', // what the client claims is ignored
    });

    expect(stored.fileKey).toMatch(
      new RegExp(`^sellers/${SELLER}/kyc/[0-9a-f-]{36}\\.pdf$`),
    );
    expect(stored).toMatchObject({
      fileMime: 'application/pdf',
      fileSizeBytes: PDF.length,
    });
    expect(r2.objects.get(stored.fileKey)).toEqual({
      body: PDF,
      contentType: 'application/pdf',
    });
  });

  it('refuses a missing, oversized or unsupported file without writing to the bucket', async () => {
    await expect(
      storage.saveKycDocument(SELLER, undefined),
    ).rejects.toMatchObject({ code: 'FILE_REQUIRED' });
    await expect(
      storage.saveKycDocument(SELLER, {
        buffer: PDF,
        size: MAX_KYC_FILE_BYTES + 1,
      }),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    await expect(
      storage.saveKycDocument(SELLER, upload(Buffer.from('plain text file'))),
    ).rejects.toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED' });
    expect(r2.objects.size).toBe(0);
  });

  it('describes a seller’s own uploaded file from the bucket', async () => {
    const { fileKey } = await storage.saveKycDocument(SELLER, upload(PNG));

    await expect(storage.inspectOwnedKycFile(SELLER, fileKey)).resolves.toEqual(
      { fileKey, fileMime: 'image/png', fileSizeBytes: PNG.length },
    );
  });

  it('does not let a seller attach another seller’s file or a made-up key', async () => {
    const { fileKey } = await storage.saveKycDocument(
      OTHER_SELLER,
      upload(PDF),
    );

    for (const key of [
      fileKey,
      `sellers/${SELLER}/kyc/../../${OTHER_SELLER}/kyc/x.pdf`,
      `sellers/${SELLER}/kyc/never-uploaded.pdf`,
    ]) {
      await expect(
        storage.inspectOwnedKycFile(SELLER, key),
      ).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
    }
  });

  it('refuses an object whose stored type does not match its extension', async () => {
    const key = `sellers/${SELLER}/kyc/odd.pdf`;
    await r2.put(key, PNG, 'image/png');

    await expect(
      storage.inspectOwnedKycFile(SELLER, key),
    ).rejects.toMatchObject({
      code: 'FILE_TYPE_NOT_ALLOWED',
    });
  });

  it('streams a stored file, and answers DOCUMENT_NOT_FOUND for a missing one', async () => {
    const { fileKey } = await storage.saveKycDocument(SELLER, upload(PDF));

    await expect(text(await storage.openForRead(fileKey))).resolves.toBe(
      PDF.toString(),
    );
    await expect(
      storage.openForRead(`sellers/${SELLER}/kyc/gone.pdf`),
    ).rejects.toMatchObject({ code: 'DOCUMENT_NOT_FOUND' });
  });
});
