import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';

export interface R2Config {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface R2Object {
  stream: Readable;
  contentType?: string;
  size?: number;
}

/**
 * Reads the R2 settings from the environment. R2_ENDPOINT is the bucket's "S3 API" URL from the
 * Cloudflare dashboard, https://<account-id>.r2.cloudflarestorage.com. The dashboard shows it with
 * the bucket name at the end: that is accepted too, and then R2_BUCKET may be left empty.
 */
export function readR2Config(
  get: (name: string) => string | undefined,
): R2Config {
  const raw = get('R2_ENDPOINT')?.trim();
  const accessKeyId = get('R2_ACCESS_KEY_ID')?.trim();
  const secretAccessKey = get('R2_SECRET_ACCESS_KEY')?.trim();
  let bucket = get('R2_BUCKET')?.trim();

  let endpoint: string | undefined;
  if (raw) {
    const url = new URL(raw);
    endpoint = url.origin;
    bucket ||= url.pathname.split('/').filter(Boolean)[0];
  }

  const missing = [
    !endpoint && 'R2_ENDPOINT',
    !accessKeyId && 'R2_ACCESS_KEY_ID',
    !secretAccessKey && 'R2_SECRET_ACCESS_KEY',
    !bucket && 'R2_BUCKET',
  ].filter(Boolean);
  if (missing.length)
    throw new Error(
      `Cloudflare R2 is not configured: set ${missing.join(', ')} in .env`,
    );
  return {
    endpoint: endpoint!,
    bucket: bucket!,
    accessKeyId: accessKeyId!,
    secretAccessKey: secretAccessKey!,
  };
}

/**
 * Files in a Cloudflare R2 bucket, through R2's S3-compatible API. The bucket is private: the API
 * streams each object to whoever may see it.
 *
 * The client is created on first use, so the app still starts while the R2_* settings are empty;
 * an upload then fails with a 500 that names the missing settings in the log.
 */
@Injectable()
export class R2StorageService {
  private connection?: { client: S3Client; bucket: string };

  constructor(private readonly config: ConfigService) {}

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const { client, bucket } = this.connect();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ContentLength: body.length,
      }),
    );
  }

  /** null when there is no object with this key. */
  async get(key: string): Promise<R2Object | null> {
    const { client, bucket } = this.connect();
    try {
      const res = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      return {
        stream: res.Body as Readable,
        contentType: res.ContentType,
        size: res.ContentLength,
      };
    } catch (err) {
      if (
        err instanceof NoSuchKey ||
        (err instanceof S3ServiceException &&
          err.$metadata.httpStatusCode === 404)
      )
        return null;
      throw err;
    }
  }

  /** Type and size of an object without downloading it; null when there is no object with this key. */
  async head(
    key: string,
  ): Promise<{ contentType?: string; size?: number } | null> {
    const { client, bucket } = this.connect();
    try {
      const res = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      return { contentType: res.ContentType, size: res.ContentLength };
    } catch (err) {
      if (
        err instanceof S3ServiceException &&
        err.$metadata.httpStatusCode === 404
      )
        return null;
      throw err;
    }
  }

  /** Deleting a key that does not exist is not an error (S3 semantics). */
  async delete(key: string): Promise<void> {
    const { client, bucket } = this.connect();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  private connect() {
    if (this.connection) return this.connection;
    const cfg = readR2Config((name) => this.config.get<string>(name));
    const client = new S3Client({
      region: 'auto', // R2 has no regions; the SDK still needs one
      endpoint: cfg.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
      // Send checksums only where S3 requires them: R2 does not support every checksum header
      // newer SDK versions add by default.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    this.connection = { client, bucket: cfg.bucket };
    return this.connection;
  }
}
