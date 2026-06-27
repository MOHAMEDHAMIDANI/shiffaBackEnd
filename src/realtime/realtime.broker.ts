import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

/**
 * ============================================================================
 * Realtime Broker — Redesigned for cost optimization (local EventEmitter)
 * ============================================================================
 * Replaces Redis pub/sub with a local EventEmitter2 approach.
 * This removes dependency on Redis while maintaining real-time capabilities
 * in a single-instance environment.
 * ============================================================================
 */
@Injectable()
export class RealtimeBroker implements OnModuleInit {
  private readonly logger = new Logger(RealtimeBroker.name);

  constructor(private readonly eventEmitter: EventEmitter2) {
    this.logger.log(
      'RealtimeBroker initialized with local EventEmitter (Redis pub/sub removed)',
    );
  }

  async onModuleInit() {
    this.logger.log('RealtimeBroker ready');
  }

  /**
   * Publishes a message to a channel.
   * In the new local mode, this just emits an event on the local emitter.
   */
  async publish(channel: string, payload: any) {
    this.eventEmitter.emit(`realtime:${channel}`, payload);
  }

  /**
   * Subscribes to a channel.
   * In the new local mode, this listens for local events.
   */
  async subscribe(channel: string, handler: (payload: any) => void) {
    this.eventEmitter.on(`realtime:${channel}`, (payload) => {
      try {
        handler(payload);
      } catch (err) {
        this.logger.error(
          `Error in realtime handler for channel ${channel}: ${err.message}`,
        );
      }
    });
  }
}

/* ============================================================================
 * ORIGINAL REDIS PUB/SUB CODE — UNCOMMENT TO RESTORE REDIS
 * ============================================================================
 *
 * import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
 * import Redis, { Redis as RedisClient } from 'ioredis';
 * import { REDIS_CLIENTS } from 'src/redis/redis.module';
 *
 * @Injectable()
 * export class RealtimeBroker implements OnModuleInit, OnModuleDestroy {
 *   private readonly logger = new Logger(RealtimeBroker.name);
 *   private subscriber: RedisClient;
 *
 *   constructor(@Inject(REDIS_CLIENTS.CACHE) private readonly pub: RedisClient) {}
 *
 *   async onModuleInit() {
 *     this.subscriber = this.pub.duplicate();
 *     this.logger.log('RealtimeBroker subscriber connected');
 *   }
 *
 *   async onModuleDestroy() {
 *     if (this.subscriber) await this.subscriber.quit();
 *   }
 *
 *   async publish(channel: string, payload: any) {
 *     await this.pub.publish(channel, JSON.stringify(payload));
 *   }
 *
 *   async subscribe(channel: string, handler: (payload: any) => void) {
 *     await this.subscriber.subscribe(channel);
 *     this.subscriber.on('message', (ch, msg) => {
 *       if (ch !== channel) return;
 *       try {
 *         handler(JSON.parse(msg));
 *       } catch {
 *         handler(msg);
 *       }
 *     });
 *   }
 * }
 * ============================================================================ */
