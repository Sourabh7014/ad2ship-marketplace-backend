import { Expose } from 'class-transformer';
import { BaseResource } from './common/resources/base.resource';

/** GET /health. */
export class HealthResource extends BaseResource {
  @Expose()
  status: string;

  @Expose()
  timestamp: Date;
}

/** GET /features. */
export class FeaturesResource extends BaseResource {
  /** Same-day (quick) delivery. false: show nothing about it; past orders keep their label. */
  @Expose()
  sameDayDelivery: boolean;
}
