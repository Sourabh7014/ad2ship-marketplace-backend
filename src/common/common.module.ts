import { Global, Module } from '@nestjs/common';
import { FieldEncryptionService } from './crypto/field-encryption.service';
import { KycFileStorageService } from './storage/kyc-file-storage.service';
import { R2StorageService } from './storage/r2-storage.service';
import { PermissionsGuard } from './auth/permissions.guard';

/**
 * App-wide singletons: field encryption, private KYC file storage, the Cloudflare R2 bucket,
 * permission guard.
 */
@Global()
@Module({
  providers: [
    FieldEncryptionService,
    KycFileStorageService,
    R2StorageService,
    PermissionsGuard,
  ],
  exports: [
    FieldEncryptionService,
    KycFileStorageService,
    R2StorageService,
    PermissionsGuard,
  ],
})
export class CommonModule {}
