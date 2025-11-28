import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DoctorClinicEntity } from './entity/doctor_clinic.entity';

@Injectable()
export class DoctorClinicRepository {
  constructor(
    @InjectRepository(DoctorClinicEntity)
    private readonly repository: Repository<DoctorClinicEntity>,
  ) {}

  async replaceDoctorAssignments(
    doctorId: string,
    assignments: Array<Pick<DoctorClinicEntity, 'clinicId' | 'clinicBranchId'>>,
  ): Promise<void> {
    await this.repository.delete({ doctorId });
    if (!assignments.length) return;

    const entities = assignments.map((assignment) =>
      this.repository.create({
        doctorId,
        clinicId: assignment.clinicId,
        clinicBranchId: assignment.clinicBranchId,
      } as DoctorClinicEntity),
    );
    await this.repository.save(entities);
  }

  async findAssignmentsForDoctor(
    doctorId: string,
  ): Promise<DoctorClinicEntity[]> {
    return this.repository.find({ where: { doctorId } });
  }

  async findDoctorIdsByClinicIds(clinicIds: string[]): Promise<string[]> {
    if (!clinicIds.length) return [];

    const associations = await this.repository
      .createQueryBuilder('assoc')
      .innerJoin('assoc.branch', 'branch')
      .where('branch.clinicId IN (:...clinicIds)', { clinicIds })
      .andWhere('assoc.isActive = :isActive', { isActive: true })
      .select('assoc.doctorId')
      .getMany();

    return [...new Set(associations.map((assoc) => assoc.doctorId))];
  }
}
