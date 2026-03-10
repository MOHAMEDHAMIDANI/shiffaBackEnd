import { Injectable } from '@nestjs/common';
import { QueueRepository } from './clinic_queue.repository';
import { QueueStatsQueryDto } from './dto/queue-filter.dto';

@Injectable()
export class QueueAnalyticsService {
  constructor(private readonly queueRepo: QueueRepository) {}

  async getDailyReport(sessionId: string) {
    return this.queueRepo.getDailyStats(sessionId);
  }

  async getDoctorPerformance(
    doctorId: string,
    dateFrom: string,
    dateTo: string,
  ) {
    const analytics = await this.queueRepo.getAnalytics({
      doctorId,
      dateFrom,
      dateTo,
      groupBy: 'day',
    });

    const totalSessions = analytics.reduce(
      (sum, a) => sum + parseInt(a.sessionCount),
      0,
    );
    const totalServed = analytics.reduce(
      (sum, a) => sum + parseInt(a.totalServed || '0'),
      0,
    );
    const totalNoShow = analytics.reduce(
      (sum, a) => sum + parseInt(a.totalNoShow || '0'),
      0,
    );
    const totalSkipped = analytics.reduce(
      (sum, a) => sum + parseInt(a.totalSkipped || '0'),
      0,
    );
    const avgServiceTime =
      analytics.reduce(
        (sum, a) => sum + parseFloat(a.avgServiceTime || '0'),
        0,
      ) / (totalSessions || 1);

    const totalPatients = totalServed + totalNoShow + totalSkipped;
    const efficiencyScore =
      totalPatients > 0 ? Math.round((totalServed / totalPatients) * 100) : 0;

    return {
      doctorId,
      dateRange: { from: dateFrom, to: dateTo },
      totalSessions,
      totalServed,
      totalNoShow,
      totalSkipped,
      avgPatientsPerDay:
        totalSessions > 0 ? Math.round(totalServed / totalSessions) : 0,
      avgServiceTimeMinutes: Math.round(avgServiceTime * 100) / 100,
      efficiencyScore,
      dailyBreakdown: analytics,
    };
  }

  async getBranchReport(branchId: string, query: QueueStatsQueryDto) {
    const analytics = await this.queueRepo.getAnalytics({
      branchId,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      groupBy: query.groupBy || 'day',
    });

    const totalServed = analytics.reduce(
      (sum, a) => sum + parseInt(a.totalServed || '0'),
      0,
    );
    const totalNoShow = analytics.reduce(
      (sum, a) => sum + parseInt(a.totalNoShow || '0'),
      0,
    );
    const totalSkipped = analytics.reduce(
      (sum, a) => sum + parseInt(a.totalSkipped || '0'),
      0,
    );

    // Find busiest period
    let busiestPeriod = null;
    let maxPatients = 0;
    for (const a of analytics) {
      const patients = parseInt(a.totalServed || '0');
      if (patients > maxPatients) {
        maxPatients = patients;
        busiestPeriod = a.period;
      }
    }

    return {
      branchId,
      dateRange: { from: query.dateFrom, to: query.dateTo },
      totalServed,
      totalNoShow,
      totalSkipped,
      busiestPeriod,
      trends: analytics,
    };
  }

  async getPeakHoursAnalysis(
    branchId: string,
    dateFrom: string,
    dateTo: string,
  ) {
    const data = await this.queueRepo.getPeakHoursAnalysis({
      branchId,
      dateFrom,
      dateTo,
    });

    return data.map((d) => ({
      hour: parseInt(d.hour),
      patientCount: parseInt(d.count),
      avgWaitMinutes: parseFloat(d.avgWaitMinutes) || 0,
    }));
  }

  async getWaitTimeTrends(branchId: string, query: QueueStatsQueryDto) {
    const data = await this.queueRepo.getWaitTimeTrends({
      branchId,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      groupBy: query.groupBy || 'day',
    });

    return data.map((d) => ({
      period: d.period,
      avgWaitMinutes: parseFloat(d.avgWaitMinutes) || 0,
      ticketCount: parseInt(d.ticketCount),
    }));
  }

  async getPredictedWaitTime(sessionId: string): Promise<number> {
    const stats = await this.queueRepo.getDailyStats(sessionId);
    if (!stats) return 15; // fallback

    return stats.avgServiceTimeMinutes > 0
      ? Math.round(stats.avgServiceTimeMinutes)
      : 15;
  }
}
