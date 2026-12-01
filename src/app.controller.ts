import { Controller, Get } from '@nestjs/common';
import { SuccessMessage } from './common/messages/app-error';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @SuccessMessage('API_RUNNING')
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  @SuccessMessage('HEALTHY')
  health() {
    return { status: 'ok', timestamp: new Date() };
  }
}
