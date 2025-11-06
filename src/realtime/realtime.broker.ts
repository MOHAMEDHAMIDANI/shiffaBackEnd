import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis, { Redis as RedisClient } from 'ioredis';
import { REDIS_CLIENTS } from 'src/redis/redis.module';

@Injectable()
export class RealtimeBroker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeBroker.name);
  private subscriber: RedisClient;

  constructor(@Inject(REDIS_CLIENTS.CACHE) private readonly pub: RedisClient) {}

  async onModuleInit() {
    this.subscriber = this.pub.duplicate();
    this.logger.log('RealtimeBroker subscriber connected');
  }

  async onModuleDestroy() {
    if (this.subscriber) await this.subscriber.quit();
  }

  async publish(channel: string, payload: any) {
    await this.pub.publish(channel, JSON.stringify(payload));
  }

  async subscribe(channel: string, handler: (payload: any) => void) {
    await this.subscriber.subscribe(channel);
    this.subscriber.on('message', (ch, msg) => {
      if (ch !== channel) return;
      try {
        handler(JSON.parse(msg));
      } catch {
        handler(msg);
      }
    });
  }
}


