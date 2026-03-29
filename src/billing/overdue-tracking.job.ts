import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { InvoiceEntity } from './entity/invoice.entity';
import { invoice_status } from 'src/common/enum/all.enum';

@Injectable()
export class OverdueTrackingJob {
  private readonly logger = new Logger(OverdueTrackingJob.name);

  constructor(
    @InjectRepository(InvoiceEntity)
    private readonly invoiceRepo: Repository<InvoiceEntity>,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handleOverdueInvoices() {
    this.logger.log('Running overdue invoices tracking job...');
    
    const now = new Date();
    const overdue = await this.invoiceRepo.find({
      where: {
        status: invoice_status.FINALIZED, // Or PARTIALLY_PAID
        dueDate: LessThan(now),
      },
    });

    this.logger.log(`Found ${overdue.length} overdue invoices.`);

    for (const inv of overdue) {
      inv.status = invoice_status.OVERDUE;
      // Optional: Apply late fee if configured
      // inv.lateFeeAmount = ...
      await this.invoiceRepo.save(inv);
    }

    this.logger.log('Overdue tracking job completed.');
  }
}
