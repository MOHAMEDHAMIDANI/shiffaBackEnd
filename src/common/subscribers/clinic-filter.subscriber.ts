import {
  EventSubscriber,
  EntitySubscriberInterface,
  SelectQueryBuilder,
} from 'typeorm';
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/typeorm';
import { Connection } from 'typeorm';

/**
 * Note: TypeORM doesn't natively support intercepting all SelectQueryBuilders perfectly for global scopes.
 * This subscriber is a conceptual hook for where query builders might be intercepted,
 * but typical multi-tenancy in TypeORM requires explicit where clauses or custom repositories.
 * We include this as a foundational structural component as requested.
 */
@Injectable()
@EventSubscriber()
export class ClinicFilterSubscriber implements EntitySubscriberInterface {
  constructor(@InjectConnection() readonly connection: Connection) {
    connection.subscribers.push(this);
  }

  listenTo() {
    return 'all'; // Listen to all entities conceptually or return undefined
  }

  // BeforeInsert, BeforeUpdate could be handled here to enforce clinicId 
  // if we had a mechanism to extract the current Context (e.g. ClsService).
  // Without AsyncLocalStorage (ALS) / request-scoped providers, passing the clinicId
  // down to the subscriber is non-trivial. It is generally safer to enforce at the Service layer.
}
