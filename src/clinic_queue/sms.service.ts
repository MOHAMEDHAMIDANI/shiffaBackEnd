// TODO: integrate Algerian SMS gateway (Mobilis / Djezzy / Ooredoo)
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  sendSms(phone: string, message: string): void {
    this.logger.log(`[SMS] To: ${phone} | Message: ${message}`);
    console.log(`[SMS] To: ${phone} | Message: ${message}`);
  }
}
