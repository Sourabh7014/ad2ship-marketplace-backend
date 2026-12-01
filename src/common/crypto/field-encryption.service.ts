import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

/**
 * Column-level encryption for sensitive values (bank account numbers).
 *
 * - DATA_ENCRYPTION_KEY: 32 random bytes, base64. Different key per environment.
 *   Losing it means losing every encrypted value — keep it in a secret manager.
 * - encrypt(): AES-256-GCM, stored as "v1:<iv>:<tag>:<ciphertext>" (base64 parts),
 *   the version prefix leaves room for key rotation later.
 * - blindIndex(): keyed HMAC-SHA256, so equal values can be found (duplicate bank
 *   accounts across sellers) without decrypting anything.
 */
@Injectable()
export class FieldEncryptionService {
  private readonly encryptionKey: Buffer;
  private readonly indexKey: Buffer;

  constructor(config: ConfigService) {
    const master = Buffer.from(
      config.getOrThrow<string>('DATA_ENCRYPTION_KEY'),
      'base64',
    );
    if (master.length !== 32) {
      throw new Error(
        'DATA_ENCRYPTION_KEY must be exactly 32 bytes, base64-encoded',
      );
    }
    this.encryptionKey = Buffer.from(
      hkdfSync(
        'sha256',
        master,
        Buffer.alloc(0),
        'ad2ship:field-encryption:v1',
        32,
      ),
    );
    this.indexKey = Buffer.from(
      hkdfSync('sha256', master, Buffer.alloc(0), 'ad2ship:blind-index:v1', 32),
    );
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plain, 'utf8'),
      cipher.final(),
    ]);
    return [
      'v1',
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      ciphertext.toString('base64'),
    ].join(':');
  }

  decrypt(payload: string): string {
    const [version, iv, tag, ciphertext] = payload.split(':');
    if (version !== 'v1' || !iv || !tag || !ciphertext) {
      throw new Error('Unsupported encrypted value format');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      Buffer.from(iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  blindIndex(value: string): string {
    return createHmac('sha256', this.indexKey).update(value).digest('hex');
  }
}
