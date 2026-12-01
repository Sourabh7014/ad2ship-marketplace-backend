import { Global, Module } from '@nestjs/common';
import { FieldEncryptionService } from './crypto/field-encryption.service';
import { KycFileStorageService } from './storage/kyc-file-storage.service';
import { PermissionsGuard } from './auth/permissions.guard';

/** App-wide singletons: field encryption, private KYC file storage, permission guard. */
@Global()
@Module({
  providers: [FieldEncryptionService, KycFileStorageService, PermissionsGuard],
  exports: [FieldEncryptionService, KycFileStorageService, PermissionsGuard],
})
export class CommonModule {}
