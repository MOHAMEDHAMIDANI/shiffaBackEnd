import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PharmacyRxRequestsService } from './pharmacy-rx-requests.service';

/** Every 5 min (pg-boss `cron-pharmacy-rx-request-expiry`): unanswered or uncollected requests expire and release their stock. */
@Injectable()
export class RxRequestScheduler {
  private readonly logger = new Logger(RxRequestScheduler.name);

  constructor(private readonly requests: PharmacyRxRequestsService) {}

  @OnEvent('cron.pharmacy.rx-request-expiry', { async: true })
  async run() {
    try {
      const n = await this.requests.expireDue();
      if (n) this.logger.log(`${n} patient request(s) expired`);
    } catch (err: any) {
      this.logger.error(`Request expiry failed: ${err.message}`);
    }
  }
}
