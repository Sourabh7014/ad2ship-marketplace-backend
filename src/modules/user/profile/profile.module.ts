import { Module } from '@nestjs/common';
import { ProfilePhotoStorageService } from '@/common/storage/profile-photo-storage.service';
import { UserAuthModule } from '../auth/auth.module';
import { UserProfileController } from './profile.controller';
import { UserProfileService } from './profile.service';

@Module({
  imports: [UserAuthModule],
  controllers: [UserProfileController],
  providers: [UserProfileService, ProfilePhotoStorageService],
  exports: [UserProfileService],
})
export class UserProfileModule {}
