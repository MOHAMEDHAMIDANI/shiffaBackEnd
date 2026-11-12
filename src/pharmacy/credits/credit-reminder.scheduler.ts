import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { SmsChannel } from 'src/notification/channels/sms.channel';
import { notification_category } from 'src/common/enum/all.enum';

const MAX_PER_PHARMACY = 200;

/**
 * Daily SMS reminder for customer credit (plan step 13), for pharmacies that
 * turned it on: active accounts that owe money, with no payment for
 * `credit_sms_after_days`, reminded at most every `credit_sms_every_days`.
 */
@Injectable()
export class CreditReminderScheduler {
  private readonly logger = new Logger(CreditReminderScheduler.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly sms: SmsChannel,
  ) {}

  @OnEvent('cron.pharmacy.credit-reminders', { async: true })
  async run() {
    const due: Array<{ id: string; clinic_id: string; name: string; phone: string; balance: string; pharmacy: string; pharmacy_phone: string | null }> =
      await this.dataSource.query(
        `SELECT * FROM (
           SELECT a.id, a.clinic_id, a.name, a.phone, a.balance, c.name AS pharmacy,
                  (SELECT b."phoneNumber" FROM clinic_branch b WHERE b.clinic_id = c.id ORDER BY b."isMainBranch" DESC LIMIT 1) AS pharmacy_phone,
                  ROW_NUMBER() OVER (PARTITION BY a.clinic_id ORDER BY a.balance DESC) AS rn
             FROM pharmacy_customer_account a
             JOIN pharmacy_settings s ON s.clinic_id = a.clinic_id AND s.credit_sms_reminders = true
             JOIN clinic c ON c.id = a.clinic_id
            WHERE a.status = 'ACTIVE' AND a.balance > 0 AND a.phone IS NOT NULL AND a.phone <> ''
              AND COALESCE(a.last_payment_at, a.created_at) < now() - make_interval(days => s.credit_sms_after_days)
              AND (a.last_sms_reminder_at IS NULL OR a.last_sms_reminder_at < now() - make_interval(days => s.credit_sms_every_days))
         ) x WHERE x.rn <= $1`,
        [MAX_PER_PHARMACY],
      );
    if (!due.length) return;

    let sent = 0;
    for (const a of due) {
      const amount = Number(a.balance).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ');
      const message =
        `${a.pharmacy} : bonjour ${a.name}, votre solde à régler est de ${amount} DA. ` +
        `Merci de passer à la pharmacie${a.pharmacy_phone ? ` (${a.pharmacy_phone})` : ''}.`;
      try {
        const res: any = await this.sms.send({
          userId: 'system',
          notificationId: `credit-reminder-${a.id}-${Date.now()}`,
          phoneNumber: a.phone,
          title: a.pharmacy,
          message: message.slice(0, 320),
          category: notification_category.GENERAL_ALERT,
        } as any);
        if (res?.success === false) {
          this.logger.warn(`Credit reminder not sent to account ${a.id}: ${res?.error ?? 'unknown error'}`);
          continue;
        }
        await this.dataSource.query(`UPDATE pharmacy_customer_account SET last_sms_reminder_at = now() WHERE id = $1`, [a.id]);
        sent++;
      } catch (err: any) {
        this.logger.warn(`Credit reminder failed for account ${a.id}: ${err.message}`);
      }
    }
    this.logger.log(`Credit reminders: ${sent}/${due.length} SMS sent`);
  }
}
