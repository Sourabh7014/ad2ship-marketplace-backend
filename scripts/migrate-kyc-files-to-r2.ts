/**
 * One-off: copies the KYC and brand-proof files that older builds kept on local disk (UPLOAD_DIR,
 * default "uploads") into the Cloudflare R2 bucket, under the same keys
 * ("sellers/<sellerId>/kyc/<uuid>.<ext>"). seller_documents.file_key and
 * brand_requests.evidence_key therefore need no change.
 *
 * Safe to run again: a file already in the bucket with the same size is skipped. Local files are
 * never deleted; remove the folder yourself once the documents open from the admin panel.
 *
 *   pnpm exec ts-node scripts/migrate-kyc-files-to-r2.ts --dry-run   # list what would be copied
 *   pnpm exec ts-node scripts/migrate-kyc-files-to-r2.ts [folder]     # copy
 *
 * Reads R2_* (and UPLOAD_DIR) from .env in the current folder, unless they are already set.
 */
import type { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import * as path from 'node:path';
import process from 'node:process';
import { sniffFileType } from '../src/common/storage/file-type';
import { R2StorageService } from '../src/common/storage/r2-storage.service';

const SAFE_NAME = /^[A-Za-z0-9_.-]+$/;

async function subfolders(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const root = path.resolve(
    args.find((a) => !a.startsWith('--')) ||
      process.env.UPLOAD_DIR ||
      'uploads',
  );

  const r2 = new R2StorageService({
    get: (name: string) => process.env[name],
  } as unknown as ConfigService);

  console.log(
    `${dryRun ? '[dry run] ' : ''}Copying KYC files from ${root} to R2`,
  );
  const count = { copied: 0, present: 0, skipped: 0, failed: 0 };

  for (const sellerId of await subfolders(path.join(root, 'sellers'))) {
    const kycDir = path.join(root, 'sellers', sellerId, 'kyc');
    if (!SAFE_NAME.test(sellerId) || !existsSync(kycDir)) continue;

    for (const entry of await readdir(kycDir, { withFileTypes: true })) {
      const key = `sellers/${sellerId}/kyc/${entry.name}`;
      if (!entry.isFile() || !SAFE_NAME.test(entry.name)) {
        console.warn(`skip   ${key} (not a plain file name)`);
        count.skipped++;
        continue;
      }
      try {
        const body = await readFile(path.join(kycDir, entry.name));
        // The app reads a document's type from its key's extension: it must match the bytes.
        const type = sniffFileType(body.subarray(0, 16));
        if (!type || path.extname(entry.name) !== `.${type.ext}`) {
          console.warn(
            `skip   ${key} (not a PDF/JPG/PNG/WEBP matching its extension)`,
          );
          count.skipped++;
          continue;
        }
        const existing = await r2.head(key);
        if (existing?.size === body.length) {
          console.log(`exists ${key}`);
          count.present++;
          continue;
        }
        if (!dryRun) await r2.put(key, body, type.mime);
        console.log(
          `${dryRun ? 'would copy' : 'copied'} ${key} (${body.length} bytes)`,
        );
        count.copied++;
      } catch (err) {
        console.error(
          `FAILED ${key}: ${err instanceof Error ? err.message : String(err)}`,
        );
        count.failed++;
      }
    }
  }

  console.log(
    `${dryRun ? 'would copy' : 'copied'}: ${count.copied}, already in R2: ${count.present}, ` +
      `skipped: ${count.skipped}, failed: ${count.failed}`,
  );
  if (count.failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
