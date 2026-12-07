import { Logger } from '@nestjs/common';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';

/**
 * Safety net: TypeORM's release() hands the connection back to the pool even
 * when a transaction on it is still open (a `return` between startTransaction
 * and commit). Every later request that gets that connection then runs inside
 * the forgotten transaction, and after one failed query all of them fail with
 * "current transaction is aborted". Roll back here before the connection goes
 * back, and say where it happened so the leak gets fixed.
 */
const logger = new Logger('QueryRunnerGuard');
const proto = PostgresQueryRunner.prototype as any;

if (!proto.__releaseGuarded) {
  const release = proto.release;
  proto.release = async function (this: PostgresQueryRunner, ...args: any[]) {
    if (this.isTransactionActive && !this.isReleased) {
      logger.warn(
        `Connection released with an open transaction: rolled back.\n${new Error().stack?.split('\n').slice(2, 6).join('\n')}`,
      );
      try {
        await this.rollbackTransaction();
      } catch {
        /* the connection is dropped below if it is unusable */
      }
    }
    return release.apply(this, args);
  };
  proto.__releaseGuarded = true;
}
