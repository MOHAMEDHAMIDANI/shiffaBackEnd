import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { VitalsLogEntity } from './entity/vitals_log.entity';

@Injectable()
export class VitalsService {
  constructor(
    @InjectRepository(VitalsLogEntity)
    private readonly vitalsRepo: Repository<VitalsLogEntity>,
  ) {}

  async logVitals(data: Partial<VitalsLogEntity>): Promise<VitalsLogEntity> {
    const entry = this.vitalsRepo.create({
      ...data,
      loggedAt: data.loggedAt || new Date(),
    });
    return this.vitalsRepo.save(entry);
  }

  async getVitalsForPatient(
    patientId: string,
    limit = 50,
  ): Promise<VitalsLogEntity[]> {
    return this.vitalsRepo.find({
      where: { patientId },
      order: { loggedAt: 'DESC' },
      take: limit,
    });
  }

  async getVitalsTrend(
    patientId: string,
    fromDate: Date,
    toDate: Date,
  ): Promise<VitalsLogEntity[]> {
    return this.vitalsRepo
      .createQueryBuilder('v')
      .where('v.patient_id = :patientId', { patientId })
      .andWhere('v.logged_at BETWEEN :from AND :to', {
        from: fromDate,
        to: toDate,
      })
      .orderBy('v.logged_at', 'ASC')
      .getMany();
  }
}
