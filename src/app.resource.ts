import { Expose } from 'class-transformer';
import { BaseResource } from './common/resources/base.resource';

/** GET /health. */
export class HealthResource extends BaseResource {
  @Expose()
  status: string;

  @Expose()
  timestamp: Date;
}
