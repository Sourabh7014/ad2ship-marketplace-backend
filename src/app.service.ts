import { Injectable } from '@nestjs/common';
import { PrismaService } from './database/prisma.service';
import { isSameDayOn } from './modules/user/shopping/delivery';

@Injectable()
export class AppService {
  constructor(private readonly prisma: PrismaService) {}

  getHello(): string {
    return 'Welcome to Ad2Ship Marketplace Backend API';
  }

  async features() {
    return { sameDayDelivery: await isSameDayOn(this.prisma) };
  }
}
