import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DoctorEntity } from './entity/doctor.entity';
import { CreateDoctorDto } from './dto/create-doctor.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';
import { DoctorRepository } from './doctor.repository';
import { DoctorClinicRepository } from 'src/doctor_clinic/doctor_clinic.repository';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';

@Injectable()
export class DoctorService {
  constructor(
    private readonly repository: DoctorRepository,
    private readonly doctorClinicRepository: DoctorClinicRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
  ) {}

  async create(dto: CreateDoctorDto, ownerId?: string): Promise<DoctorEntity> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const { clinicBranchIds = [], ...rest } = dto;
    const primaryClinicId = this.resolvePrimaryClinicId(
      rest.primaryClinicId,
      ownerContext,
    );

    const doctorPayload = {
      ...rest,
      primaryClinicId,
    } as CreateDoctorDto;

    const doctor = await this.repository.create(doctorPayload);

    await this.syncDoctorBranchAssignments(
      doctor.id,
      primaryClinicId,
      clinicBranchIds,
      ownerContext,
    );

    return doctor;
  }

  async findAll(): Promise<DoctorEntity[]> {
    return this.repository.findAll();
  }

  async findOne(id: string): Promise<DoctorEntity> {
    return this.repository.findOne(id);
  }

  async update(
    id: string,
    dto: UpdateDoctorDto,
    ownerId?: string,
  ): Promise<DoctorEntity> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const existingDoctor = await this.repository.findOne(id);

    if (!ownerContext.clinicIds.has(existingDoctor.primaryClinicId))
      throw new ForbiddenException('Doctor not assigned to your clinics');

    const { clinicBranchIds, ...rest } = dto;
    const primaryClinicId = this.resolvePrimaryClinicId(
      rest.primaryClinicId ?? existingDoctor.primaryClinicId,
      ownerContext,
    );

    const doctor = await this.repository.update(id, {
      ...rest,
      primaryClinicId,
    } as UpdateDoctorDto);

    if (clinicBranchIds !== undefined || rest.primaryClinicId) {
      await this.syncDoctorBranchAssignments(
        doctor.id,
        primaryClinicId,
        clinicBranchIds ?? [],
        ownerContext,
      );
    }

    return doctor;
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }

  async createRaw(payload: Record<string, any>): Promise<DoctorEntity> {
    return this.repository.create(payload as CreateDoctorDto);
  }

  async updateRaw(
    id: string,
    payload: Record<string, any>,
  ): Promise<DoctorEntity> {
    return this.repository.update(id, payload as UpdateDoctorDto);
  }

  private async syncDoctorBranchAssignments(
    doctorId: string,
    primaryClinicId: string,
    clinicBranchIds: string[],
    ownerContext: OwnerContext,
  ): Promise<void> {
    const assignments = this.buildAssignments(
      primaryClinicId,
      clinicBranchIds,
      ownerContext,
    );

    await this.doctorClinicRepository.replaceDoctorAssignments(
      doctorId,
      assignments,
    );
  }

  private buildAssignments(
    primaryClinicId: string,
    clinicBranchIds: string[],
    ownerContext: OwnerContext,
  ): Array<{ clinicId: string; clinicBranchId?: string }> {
    if (!clinicBranchIds?.length) {
      return [{ clinicId: primaryClinicId }];
    }

    const uniqueIds = [...new Set(clinicBranchIds)];
    const assignments: Array<{ clinicId: string; clinicBranchId?: string }> =
      [];

    for (const branchId of uniqueIds) {
      const branchClinicId = ownerContext.branchToClinic.get(branchId);
      if (!branchClinicId)
        throw new ForbiddenException('Clinic branch not found for this owner');

      assignments.push({ clinicId: branchClinicId, clinicBranchId: branchId });
    }

    if (
      !assignments.some(
        ({ clinicId, clinicBranchId }) =>
          clinicId === primaryClinicId && clinicBranchId === undefined,
      )
    ) {
      assignments.push({ clinicId: primaryClinicId });
    }

    return assignments;
  }

  private async resolveOwnerContext(ownerId?: string): Promise<OwnerContext> {
    if (!ownerId)
      throw new ForbiddenException('Clinic owner context is required');

    const owner = await this.clinicOwnerRepository.findOneById(ownerId);
    if (!owner) throw new NotFoundException('Clinic owner not found');

    if (!owner.clinics?.length)
      throw new BadRequestException('Clinic owner does not own any clinics');

    const clinicIds = new Set(owner.clinics.map((clinic) => clinic.id));
    const branchToClinic = new Map<string, string>();

    owner.clinics.forEach((clinic) => {
      clinic.branches?.forEach((branch) => {
        branchToClinic.set(branch.id, clinic.id);
      });
    });

    return { owner, clinicIds, branchToClinic };
  }

  private resolvePrimaryClinicId(
    requestedPrimary: string | undefined,
    ownerContext: OwnerContext,
  ): string {
    const primary = requestedPrimary ?? ownerContext.owner.clinics[0].id;

    if (!ownerContext.clinicIds.has(primary))
      throw new ForbiddenException('Clinic not owned by this clinic owner');

    return primary;
  }
}

interface OwnerContext {
  owner: ClinicOwnerEntity;
  clinicIds: Set<string>;
  branchToClinic: Map<string, string>;
}
