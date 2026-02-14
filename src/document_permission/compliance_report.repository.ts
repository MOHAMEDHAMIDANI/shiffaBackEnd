import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ComplianceReportEntity } from './entity/compliance_report.entity';

@Injectable()
export class ComplianceReportRepository {
  constructor(
    @InjectRepository(ComplianceReportEntity)
    private readonly complianceReportRepository: Repository<ComplianceReportEntity>,
  ) {}

  async createReport(
    payload: Partial<ComplianceReportEntity>,
  ): Promise<ComplianceReportEntity> {
    const report = this.complianceReportRepository.create(payload);
    return this.complianceReportRepository.save(report);
  }

  async listReports(limit: number = 50): Promise<ComplianceReportEntity[]> {
    return this.complianceReportRepository.find({
      order: { generatedAt: 'DESC' },
      take: limit,
    });
  }

  async findById(reportId: string): Promise<ComplianceReportEntity | null> {
    return this.complianceReportRepository.findOne({
      where: { id: reportId },
    });
  }
}
