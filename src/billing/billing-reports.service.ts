import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { InvoiceEntity } from './entity/invoice.entity';
import { BillingPaymentEntity } from './entity/payment.entity';
import { invoice_status } from 'src/common/enum/all.enum';

@Injectable()
export class BillingReportsService {
  constructor(
    @InjectRepository(InvoiceEntity)
    private readonly invoiceRepo: Repository<InvoiceEntity>,
    @InjectRepository(BillingPaymentEntity)
    private readonly paymentRepo: Repository<BillingPaymentEntity>,
  ) {}

  async getRevenueReport(clinicId: string, startDate: Date, endDate: Date) {
    const invoices = await this.invoiceRepo.find({
      where: {
        clinicId,
        createdAt: Between(startDate, endDate),
        status: invoice_status.PAID,
      },
    });

    const totalRevenue = invoices.reduce(
      (acc, inv) => acc + Number(inv.totalAmount),
      0,
    );
    const count = invoices.length;

    return {
      totalRevenue,
      invoiceCount: count,
      period: { startDate, endDate },
    };
  }

  async getAgingReport(clinicId: string) {
    const overdueInvoices = await this.invoiceRepo.find({
      where: {
        clinicId,
        status: invoice_status.FINALIZED, // Or PARTIALLY_PAID
      },
    });

    const now = new Date();
    const buckets = {
      current: 0,
      '1-30 days': 0,
      '31-60 days': 0,
      '61-90 days': 0,
      '90+ days': 0,
    };

    overdueInvoices.forEach((inv) => {
      if (!inv.dueDate || inv.dueDate > now) {
        buckets.current += Number(inv.totalAmount) - Number(inv.paidAmount);
        return;
      }

      const diffDays = Math.floor(
        (now.getTime() - inv.dueDate.getTime()) / (1000 * 3600 * 24),
      );
      const balance = Number(inv.totalAmount) - Number(inv.paidAmount);

      if (diffDays <= 30) buckets['1-30 days'] += balance;
      else if (diffDays <= 60) buckets['31-60 days'] += balance;
      else if (diffDays <= 90) buckets['61-90 days'] += balance;
      else buckets['90+ days'] += balance;
    });

    return buckets;
  }

  async getCollectionsSummary(
    clinicId: string,
    startDate: Date,
    endDate: Date,
  ) {
    const payments = await this.paymentRepo
      .createQueryBuilder('p')
      .innerJoin('billing_invoice', 'i', 'i.id = p.invoice_id')
      .where('i.clinic_id = :clinicId', { clinicId })
      .andWhere('p.paid_at BETWEEN :start AND :end', {
        start: startDate,
        end: endDate,
      })
      .getMany();

    const byMethod = payments.reduce((acc, p) => {
      acc[p.method] = (acc[p.method] || 0) + Number(p.amount);
      return acc;
    }, {});

    return {
      totalCollected: payments.reduce((acc, p) => acc + Number(p.amount), 0),
      byMethod,
    };
  }
}
