import { Module } from '@nestjs/common';
import { UserAuthModule } from '../auth/auth.module';
import { UserProfileController } from './profile.controller';
import { UserProfileService } from './profile.service';

@Module({
  imports: [UserAuthModule],
  controllers: [UserProfileController],
  providers: [UserProfileService],
  exports: [UserProfileService],
})
export class UserProfileModule {}
