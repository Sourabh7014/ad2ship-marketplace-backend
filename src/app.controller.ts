import { Controller, Get } from '@nestjs/common';
import { SuccessMessage } from './common/messages/app-error';
import { ResponseBuilder } from './common/utils/response-builder';
import { HealthResource } from './app.resource';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @SuccessMessage('API_RUNNING')
  getHello() {
    return ResponseBuilder.success(this.appService.getHello());
  }

  @Get('health')
  @SuccessMessage('HEALTHY')
  health() {
    return ResponseBuilder.success(
      HealthResource.transform({ status: 'ok', timestamp: new Date() }),
    );
  }
}
