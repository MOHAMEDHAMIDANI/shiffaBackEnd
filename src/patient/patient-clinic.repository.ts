import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';

@Injectable()
export class PatientClinicRepository {
  constructor(
    @InjectRepository(PatientClinicEntity)
    private readonly patientClinicRepository: Repository<PatientClinicEntity>,
    @InjectRepository(ClinicEntity)
    private readonly clinicRepository: Repository<ClinicEntity>,
  ) {}

  async getClinicsForPatient(patientId: string): Promise<ClinicEntity[]> {
    const associations = await this.patientClinicRepository.find({
      where: { patientId, isActive: true },
      select: ['clinicId'],
    });
    const clinicIds = associations.map((a) => a.clinicId);
    if (!clinicIds.length) return [];
    return this.clinicRepository.findByIds(clinicIds);
  }
}
