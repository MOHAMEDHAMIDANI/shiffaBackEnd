import { Injectable } from '@nestjs/common';
import { PrescriptionHistoryRepository } from './prescription_history.repository';
import { PrescriptionHistoryEntity } from './entity/prescription_history.entity';

@Injectable()
export class PrescriptionHistoryService {
  constructor(private readonly repository: PrescriptionHistoryRepository) {}

  async logAction(
    prescriptionId: string,
    action: string,
    performedBy: string,
    performedByType: string,
    changeDetails?: any,
    notes?: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<PrescriptionHistoryEntity> {
    return this.repository.create({
      prescriptionId,
      action,
      performedBy,
      performedByType,
      changeDetails,
      notes,
      ipAddress,
      userAgent,
    });
  }

  async getHistory(
    prescriptionId: string,
  ): Promise<PrescriptionHistoryEntity[]> {
    return this.repository.findByPrescription(prescriptionId);
  }
}
