import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

@Injectable()
export class PatientClinicRepository {
  constructor(
    @InjectRepository(PatientClinicEntity)
    private readonly patientClinicRepository: Repository<PatientClinicEntity>,
    private readonly clinicBranchRepository: ClinicBranchRepository,
  ) {}

  async getClinicsForPatient(patientId: string): Promise<ClinicBranchEntity[]> {
    const associations = await this.patientClinicRepository.find({
      where: { patientId, isActive: true },
      select: ['branchId'],
    });
    return this.clinicBranchRepository.findByIds(
      associations.map((a) => a.branchId),
    );
  }
}
