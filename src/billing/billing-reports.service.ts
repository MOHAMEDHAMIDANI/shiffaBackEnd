import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, MoreThanOrEqual, LessThanOrEqual } from 'typeorm';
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

  async getInvoiceDateRange(
    clinicId: string,
    branchId?: string,
    doctorId?: string,
  ) {
    const whereClause: any = { clinicId };
    if (branchId) whereClause.branchId = branchId;
    if (doctorId) whereClause.doctorId = doctorId;

    const first = await this.invoiceRepo.findOne({
      where: whereClause,
      order: { createdAt: 'ASC' },
    });
    const last = await this.invoiceRepo.findOne({
      where: whereClause,
      order: { createdAt: 'DESC' },
    });
    return {
      firstDate: first?.createdAt ?? null,
      lastDate: last?.createdAt ?? null,
    };
  }

  async getRevenueReport(
    clinicId: string,
    startDate: Date,
    endDate: Date,
    branchId?: string,
    doctorId?: string,
  ) {
    const whereClause: any = {
      clinicId,
      createdAt: Between(startDate, endDate),
      status: invoice_status.PAID,
    };
    if (branchId) whereClause.branchId = branchId;
    if (doctorId) whereClause.doctorId = doctorId;

    const invoices = await this.invoiceRepo.find({
      where: whereClause,
      order: { createdAt: 'ASC' },
    });

    const totalRevenue = invoices.reduce(
      (acc, inv) => acc + Number(inv.totalAmount),
      0,
    );
    const count = invoices.length;

    const trendMap = new Map<string, { revenue: number; count: number }>();
    for (
      let d = new Date(startDate);
      d <= endDate;
      d.setDate(d.getDate() + 1)
    ) {
      const dateStr = d.toISOString().split('T')[0];
      trendMap.set(dateStr, { revenue: 0, count: 0 });
    }

    invoices.forEach((inv) => {
      const dateStr = inv.createdAt.toISOString().split('T')[0];
      if (trendMap.has(dateStr)) {
        const current = trendMap.get(dateStr)!;
        current.revenue += Number(inv.totalAmount);
        current.count += 1;
      }
    });

    const trend = Array.from(trendMap.entries()).map(([date, data]) => ({
      date,
      revenue: data.revenue,
      count: data.count,
    }));

    return {
      totalRevenue,
      invoiceCount: count,
      period: { startDate, endDate },
      trend,
    };
  }

  async getAgingReport(clinicId: string, branchId?: string, doctorId?: string) {
    const whereClause: any = {
      clinicId,
      status: invoice_status.FINALIZED,
    };
    if (branchId) whereClause.branchId = branchId;
    if (doctorId) whereClause.doctorId = doctorId;

    const overdueInvoices = await this.invoiceRepo.find({
      where: whereClause,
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
      const targetDate = inv.dueDate || inv.createdAt;
      if (!targetDate || targetDate > now) {
        buckets.current += Number(inv.totalAmount) - Number(inv.paidAmount);
        return;
      }
      const diffDays = Math.floor(
        (now.getTime() - targetDate.getTime()) / (1000 * 3600 * 24),
      );
      const balance = Number(inv.totalAmount) - Number(inv.paidAmount);
      if (diffDays <= 30) buckets['1-30 days'] += balance;
      else if (diffDays <= 60) buckets['31-60 days'] += balance;
      else if (diffDays <= 90) buckets['61-90 days'] += balance;
      else buckets['90+ days'] += balance;
    });

    return buckets;
  }

  async getDoctorPerformanceReport(
    clinicId: string,
    branchId?: string,
    startDate?: Date,
    endDate?: Date,
    doctorId?: string,
  ) {
    const whereClause: any = { clinicId };
    if (branchId) whereClause.branchId = branchId;
    if (doctorId) whereClause.doctorId = doctorId;
    if (startDate && endDate) {
      whereClause.createdAt = Between(startDate, endDate);
    } else if (startDate) {
      whereClause.createdAt = MoreThanOrEqual(startDate);
    } else if (endDate) {
      whereClause.createdAt = LessThanOrEqual(endDate);
    }

    const invoices = await this.invoiceRepo.find({
      where: whereClause,
      relations: ['doctor', 'doctor.user'],
    });

    const doctorMap = new Map<
      string,
      {
        doctorId: string;
        doctorName: string;
        totalBilled: number;
        totalCollected: number;
        totalOutstanding: number;
        invoiceCount: number;
      }
    >();

    invoices.forEach((inv) => {
      if (!inv.doctorId) return;
      const docId = inv.doctorId;
      const doctorName = inv.doctor?.user
        ? `${inv.doctor.user.firstName} ${inv.doctor.user.lastName}`
        : 'Unknown';

      if (!doctorMap.has(docId)) {
        doctorMap.set(docId, {
          doctorId: docId,
          doctorName,
          totalBilled: 0,
          totalCollected: 0,
          totalOutstanding: 0,
          invoiceCount: 0,
        });
      }

      const entry = doctorMap.get(docId)!;
      const total = Number(inv.totalAmount);
      const paid = Number(inv.paidAmount);
      entry.totalBilled += total;
      entry.totalCollected += paid;
      if (inv.status !== invoice_status.CANCELLED) {
        entry.totalOutstanding += Math.max(0, total - paid);
      }
      entry.invoiceCount += 1;
    });

    return {
      type: 'doctor',
      period: startDate && endDate ? { startDate, endDate } : null,
      doctors: Array.from(doctorMap.values()).sort(
        (a, b) => b.totalBilled - a.totalBilled,
      ),
    };
  }

  async getPatientBalanceReport(
    clinicId: string,
    branchId?: string,
    doctorId?: string,
  ) {
    const whereClause: any = { clinicId };
    if (branchId) whereClause.branchId = branchId;
    if (doctorId) whereClause.doctorId = doctorId;

    const invoices = await this.invoiceRepo.find({
      where: whereClause,
      relations: ['patient'],
    });

    const patientMap = new Map<
      string,
      {
        patientId: string | null;
        patientName: string;
        totalBilled: number;
        totalPaid: number;
        totalOwed: number;
        invoiceCount: number;
      }
    >();

    invoices.forEach((inv) => {
      const key = inv.patientId ?? `walkin_${inv.patientName}`;
      const patientName =
        inv.patientName ??
        (inv.patient
          ? `${inv.patient.firstName} ${inv.patient.lastName}`
          : 'Unknown');

      if (!patientMap.has(key)) {
        patientMap.set(key, {
          patientId: inv.patientId,
          patientName,
          totalBilled: 0,
          totalPaid: 0,
          totalOwed: 0,
          invoiceCount: 0,
        });
      }

      const entry = patientMap.get(key)!;
      const total = Number(inv.totalAmount);
      const paid = Number(inv.paidAmount);
      entry.totalBilled += total;
      entry.totalPaid += paid;
      if (inv.status !== invoice_status.CANCELLED) {
        entry.totalOwed += Math.max(0, total - paid);
      }
      entry.invoiceCount += 1;
    });

    return {
      type: 'patient',
      patients: Array.from(patientMap.values()).sort(
        (a, b) => b.totalBilled - a.totalBilled,
      ),
    };
  }

  async getCollectionsSummary(
    clinicId: string,
    startDate: Date,
    endDate: Date,
    branchId?: string,
    doctorId?: string,
  ) {
    const query = this.paymentRepo
      .createQueryBuilder('p')
      .innerJoin('billing_invoice', 'i', 'i.id = p.invoice_id')
      .where('i.clinic_id = :clinicId', { clinicId })
      .andWhere('p.paid_at BETWEEN :start AND :end', {
        start: startDate,
        end: endDate,
      });

    if (branchId) {
      query.andWhere('i.branch_id = :branchId', { branchId });
    }
    if (doctorId) {
      query.andWhere('i.doctor_id = :doctorId', { doctorId });
    }

    const payments = await query.getMany();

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
