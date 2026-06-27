import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { InvoiceEntity } from './entity/invoice.entity';
import { invoice_status } from 'src/common/enum/all.enum';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';

@Injectable()
export class OverdueTrackingJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(OverdueTrackingJob.name);

  constructor(
    @InjectRepository(InvoiceEntity)
    private readonly invoiceRepo: Repository<InvoiceEntity>,
    @InjectPgBoss() private readonly boss: PgBoss,
  ) {}

  async onApplicationBootstrap() {
    await this.boss.createQueue('cron-overdue-invoices');
    await this.boss.createQueue('cron-overdue-invoices__state__failed');

    await this.boss.work('cron-overdue-invoices', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      for (const job of jobArray) {
        try {
          await this.handleOverdueInvoices();
        } catch (error) {
          this.logger.error(
            `Overdue invoices tracking failed: ${error.message}`,
            error.stack,
          );
          throw error; // Let pg-boss retry
        }
      }
    });

    // Observability for dead-letter/failed jobs
    await this.boss.work(
      'cron-overdue-invoices__state__failed',
      async (jobs: any) => {
        const jobArray = Array.isArray(jobs) ? jobs : [jobs];
        for (const job of jobArray) {
          this.logger.error(
            `[CRON DEAD-LETTER] Billing overdue job permanently failed: ${JSON.stringify(job.data?.error || 'Unknown error')}`,
            job,
          );
        }
      },
    );
  }

  async handleOverdueInvoices() {
    this.logger.log('Running overdue invoices tracking job...');

    // Find all UNPAID invoices where dueDate has passed
    const overdueInvoices = await this.invoiceRepo.find({
      where: {
        status: invoice_status.FINALIZED,
        dueDate: LessThan(new Date()),
      },
    });

    if (overdueInvoices.length === 0) {
      this.logger.log('No overdue invoices found.');
      return;
    }

    // Update their status to OVERDUE
    for (const invoice of overdueInvoices) {
      invoice.status = invoice_status.OVERDUE;
    }

    await this.invoiceRepo.save(overdueInvoices);
    this.logger.log(
      `Successfully marked ${overdueInvoices.length} invoices as OVERDUE.`,
    );
  }
}
