import { Global, Module, OnModuleDestroy, OnModuleInit, Provider, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PgBoss } from 'pg-boss';

export const PG_BOSS = 'PG_BOSS';

@Global()
@Module({
  providers: [
    {
      provide: PG_BOSS,
      useFactory: (configService: ConfigService) => {
        const host = configService.get<string>('DB_HOST');
        const port = configService.get<number>('DB_PORT');
        const user = configService.get<string>('DB_USERNAME');
        const password = configService.get<string>('DB_PASSWORD');
        const database = configService.get<string>('DB_NAME');

        const ssl = configService.get<boolean>('DB_SSL');

        const boss = new PgBoss({
          connectionString: `postgres://${user}:${password}@${host}:${port}/${database}`,
          schema: 'pgboss',
          application_name: 'shiffa-boss',
          ssl: ssl ? { rejectUnauthorized: false } : false,
        });

        // Add error listeners to prevent unhandled error crashes
        boss.on('error', (err) => {
          console.error('PgBoss main error:', err);
        });

        boss.on('warning', (wrn) => {
          console.warn('PgBoss warning:', wrn);
        });

        return boss;
      },
      inject: [ConfigService],
    },
  ],
  exports: [PG_BOSS],
})
export class PgBossModule implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(PG_BOSS) private readonly boss: PgBoss) {}

  async onModuleInit() {
    await this.boss.start();
    console.log('PgBoss initialized and started');

    // Pre-create all known queues to avoid "Queue does not exist" errors in workers
    try {
      const queues = [
        'notification-delivery',
        'appointment-generation',
        'queue-processing',
        'generate-recurring-initial',
        'generate-availability-lookahead',
        'generate-recurring',
        'regenerate-recurring',
      ];

      for (const queue of queues) {
        await this.boss.createQueue(queue);
      }
      console.log('PgBoss queues ensured');
    } catch (err) {
      console.error('Error creating PgBoss queues:', err);
    }
  }

  async onModuleDestroy() {
    await this.boss.stop();
  }
}

export const InjectPgBoss = () => Inject(PG_BOSS);
