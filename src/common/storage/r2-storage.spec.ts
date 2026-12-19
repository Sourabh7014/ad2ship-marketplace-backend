/// <reference types="jest" />

import { readR2Config } from './r2-storage.service';

const env =
  (values: Record<string, string>) =>
  (name: string): string | undefined =>
    values[name];

const keys = { R2_ACCESS_KEY_ID: 'key-id', R2_SECRET_ACCESS_KEY: 'secret' };

describe('Cloudflare R2 settings', () => {
  it('reads the endpoint and the bucket', () => {
    expect(
      readR2Config(
        env({
          ...keys,
          R2_ENDPOINT: 'https://abc123.r2.cloudflarestorage.com',
          R2_BUCKET: 'ad2ship-images',
        }),
      ),
    ).toEqual({
      endpoint: 'https://abc123.r2.cloudflarestorage.com',
      bucket: 'ad2ship-images',
      accessKeyId: 'key-id',
      secretAccessKey: 'secret',
    });
  });

  it('takes the bucket from the dashboard URL when R2_BUCKET is empty', () => {
    expect(
      readR2Config(
        env({
          ...keys,
          R2_ENDPOINT: 'https://abc123.r2.cloudflarestorage.com/ad2ship-images',
          R2_BUCKET: '',
        }),
      ),
    ).toMatchObject({
      endpoint: 'https://abc123.r2.cloudflarestorage.com',
      bucket: 'ad2ship-images',
    });
  });

  it('names every missing setting', () => {
    expect(() => readR2Config(env({ R2_ENDPOINT: '' }))).toThrow(
      'set R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET in .env',
    );
  });
});
