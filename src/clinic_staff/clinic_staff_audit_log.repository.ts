import { Injectable } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { ClinicStaffAuditLogEntity } from './entity/clinic_staff_audit_log.entity';

@Injectable()
export class ClinicStaffAuditLogRepository extends Repository<ClinicStaffAuditLogEntity> {
  constructor(private dataSource: DataSource) {
    super(ClinicStaffAuditLogEntity, dataSource.createEntityManager());
  }

  async findByClinic(clinicId: string): Promise<ClinicStaffAuditLogEntity[]> {
    return this.find({
      where: { clinicId },
      order: { createdAt: 'DESC' },
      relations: ['changedBy', 'staff', 'staff.user'],
    });
  }

  async findByStaff(staffId: string): Promise<ClinicStaffAuditLogEntity[]> {
    return this.find({
      where: { staffId },
      order: { createdAt: 'DESC' },
      relations: ['changedBy'],
    });
  }
}
