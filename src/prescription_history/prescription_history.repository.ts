import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PrescriptionHistoryEntity } from './entity/prescription_history.entity';

@Injectable()
export class PrescriptionHistoryRepository {
  constructor(
    @InjectRepository(PrescriptionHistoryEntity)
    private readonly repository: Repository<PrescriptionHistoryEntity>,
  ) {}

  async create(
    data: Partial<PrescriptionHistoryEntity>,
  ): Promise<PrescriptionHistoryEntity> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  async findByPrescription(
    prescriptionId: string,
  ): Promise<PrescriptionHistoryEntity[]> {
    return this.repository.find({
      where: { prescriptionId },
      order: { timestamp: 'DESC' },
    });
  }
}
