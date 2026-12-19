import { Controller, Get, Header } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResult } from '@/common/swagger/api-result';
import { SuccessMessage } from './common/messages/app-error';
import { ResponseBuilder } from './common/utils/response-builder';
import { FeaturesResource, HealthResource } from './app.resource';
import { AppService } from './app.service';

@ApiTags('System')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @ApiOperation({ summary: 'Get the welcome message' })
  @ApiResult(String)
  @Get()
  @SuccessMessage('API_RUNNING')
  getHello() {
    return ResponseBuilder.success(this.appService.getHello());
  }

  @ApiOperation({ summary: 'Check API liveness' })
  @ApiResult(HealthResource)
  @Get('health')
  @SuccessMessage('HEALTHY')
  health() {
    return ResponseBuilder.success(
      HealthResource.transform({ status: 'ok', timestamp: new Date() }),
    );
  }

  /**
   * What admins switched on, for the seller panel, the website and the app. No token needed. Ask
   * again when the page or the app comes back to the front; it is never cached.
   */
  @ApiOperation({ summary: 'Get the features that are on' })
  @ApiResult(FeaturesResource)
  @Get('features')
  @Header('Cache-Control', 'no-store')
  @SuccessMessage('FEATURES_LOADED')
  async features() {
    return ResponseBuilder.success(
      FeaturesResource.transform(await this.appService.features()),
    );
  }
}
