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
import { DoctorBranchAssociationRepository } from 'src/doctor-branch-association/doctor_branch_association.repository';

@Injectable()
export class DoctorService {
  constructor(
    private readonly repository: DoctorRepository,
    private readonly doctorClinicRepository: DoctorClinicRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly doctorBranchAssociationRepository: DoctorBranchAssociationRepository,
  ) { }

  async create(dto: CreateDoctorDto, ownerId?: string): Promise<DoctorEntity> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    
    // ✅ CORRECTED: Use branchIds instead of clinicBranchIds
    const { branchIds = [], ...rest } = dto;
    
    // ✅ CORRECTED: Use primaryBranchId from the DTO
    const primaryBranchId = this.resolvePrimaryBranchId(
      rest.primaryBranchId, // ✅ Now using primaryBranchId
      ownerContext,
    );

    const doctorPayload = {
      ...rest,
      primaryBranchId,
    } as CreateDoctorDto;

    const doctor = await this.repository.create(doctorPayload);

    await this.syncDoctorBranchAssociations(
      doctor.id,
      primaryBranchId,
      branchIds,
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

    // 🆕 UPDATED: Check ownership through primary branch's clinic
    if (!await this.isDoctorOwnedByClinics(existingDoctor, ownerContext)) {
      throw new ForbiddenException('Doctor not assigned to your clinics');
    }

    const { branchIds, ...rest } = dto;

    // 🆕 UPDATED: Use primaryBranchId instead of primaryClinicId
    const primaryBranchId = this.resolvePrimaryBranchId(
      rest.primaryBranchId ?? existingDoctor.primaryBranchId,
      ownerContext,
    );

    const doctor = await this.repository.update(id, {
      ...rest,
      primaryBranchId, // 🆕 UPDATED: Now using primaryBranchId
    } as UpdateDoctorDto);

    if (branchIds !== undefined || rest.primaryBranchId) {
      // 🆕 UPDATED: Sync branch associations instead of clinic assignments
      await this.syncDoctorBranchAssociations(
        doctor.id,
        primaryBranchId,
        branchIds ?? [],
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


  private resolvePrimaryClinicId(
    requestedPrimary: string | undefined,
    ownerContext: OwnerContext,
  ): string {
    const primary = requestedPrimary ?? ownerContext.owner.clinics[0].id;

    if (!ownerContext.clinicIds.has(primary))
      throw new ForbiddenException('Clinic not owned by this clinic owner');

    return primary;
  }

  private async syncDoctorBranchAssociations(
    doctorId: string,
    primaryBranchId: string,
    branchIds: string[],
    ownerContext: OwnerContext,
  ): Promise<void> {
    // Ensure primary branch is included in branch associations
    const allBranchIds = [...new Set([primaryBranchId, ...branchIds])];

    // Validate all branches belong to owner's clinics
    for (const branchId of allBranchIds) {
      if (!ownerContext.branchToClinic.has(branchId)) {
        throw new ForbiddenException(`Branch ${branchId} not owned by this clinic owner`);
      }
    }

    // Replace doctor's branch associations
    await this.doctorBranchAssociationRepository.replaceDoctorAssociations(
      doctorId,
      allBranchIds,
    );
  }

  // 🆕 NEW: Check if doctor is owned by clinics through branch associations
  private async isDoctorOwnedByClinics(
    doctor: DoctorEntity,
    ownerContext: OwnerContext,
  ): Promise<boolean> {
    // Check primary branch first
    if (doctor.primaryBranchId) {
      const primaryBranchClinicId = ownerContext.branchToClinic.get(doctor.primaryBranchId);
      if (primaryBranchClinicId && ownerContext.clinicIds.has(primaryBranchClinicId)) {
        return true;
      }
    }

    // Check all branch associations
    const associations = await this.doctorBranchAssociationRepository.findByDoctorId(doctor.id);
    const clinicIdsFromAssociations = associations
      .map(assoc => assoc.branch?.clinicId)
      .filter(Boolean);

    return clinicIdsFromAssociations.some(clinicId =>
      ownerContext.clinicIds.has(clinicId!)
    );
  }

  private async resolveOwnerContext(ownerId?: string): Promise<OwnerContext> {
    if (!ownerId) {
      throw new ForbiddenException('Clinic owner context is required');
    }

    const owner = await this.clinicOwnerRepository.findOneById(ownerId);
    if (!owner) throw new NotFoundException('Clinic owner not found');

    if (!owner.clinics?.length) {
      throw new BadRequestException('Clinic owner does not own any clinics');
    }

    const clinicIds = new Set(owner.clinics.map((clinic) => clinic.id));
    const branchToClinic = new Map<string, string>();

    owner.clinics.forEach((clinic) => {
      clinic.branches?.forEach((branch) => {
        branchToClinic.set(branch.id, clinic.id);
      });
    });

    return { owner, clinicIds, branchToClinic };
  }

  // 🆕 UPDATED: Resolve primary branch ID instead of clinic ID
  private resolvePrimaryBranchId(
    requestedPrimary: string | undefined,
    ownerContext: OwnerContext,
  ): string {
    if (!requestedPrimary) {
      // Use first available branch from owner's clinics
      const firstBranch = Array.from(ownerContext.branchToClinic.keys())[0];
      if (!firstBranch) {
        throw new BadRequestException('No branches available for this clinic owner');
      }
      return firstBranch;
    }

    // Validate the requested primary branch belongs to owner
    if (!ownerContext.branchToClinic.has(requestedPrimary)) {
      throw new ForbiddenException('Primary branch not owned by this clinic owner');
    }

    return requestedPrimary;
  }
}


interface OwnerContext {
  owner: ClinicOwnerEntity;
  clinicIds: Set<string>;
  branchToClinic: Map<string, string>;
}
