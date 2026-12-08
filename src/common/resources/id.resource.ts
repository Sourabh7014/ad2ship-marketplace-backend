import { Expose } from 'class-transformer';
import { BaseResource } from './base.resource';

/** `{ id }` — what a delete answers with. */
export class IdResource extends BaseResource {
  @Expose()
  id: string;
}
