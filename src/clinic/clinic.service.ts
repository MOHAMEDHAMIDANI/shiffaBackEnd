import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';
import { ClinicRepository } from './clinic.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { Request, Response } from 'express';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { UpdateClinicBranchDto } from 'src/clinic_branch/dto/update-clinic_branch.dto';
import { CreateBranchDto } from 'src/clinic_branch/dto/create-clinic_branch.dto';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import {
  ClinicNotFoundException,
  clinicOwnerReachedLImitException,
  ClinicOwnerNotFoundException,
} from 'src/common/exceptions/custom.exceptions';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { role_type } from 'src/common/enum/all.enum';
import { error } from 'console';

@Injectable()
export class ClinicService {
  constructor(
    private readonly clinicRepository: ClinicRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly clinicStaffRepository: ClinicStaffRepository,
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly doctorBranchRepo: Repository<DoctorBranchAssociationEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) { }

  private readonly logger = new Logger(ClinicService.name);

  async createClinicWithFirstBranch(
    createClinicDto: CreateClinicDto,
    request: Request,
  ): Promise<ClinicEntity> {
    this.logger.log(
      `Creating clinic with first branch for the user with ID: ${request.user.sub}`,
    );
    const clinic_owner = await this.clinicOwnerRepository.findOneById(
      request.user.sub,
    );
    if (!clinic_owner) {
      throw new ClinicOwnerNotFoundException();
    }
    if (clinic_owner.clinics.length >= clinic_owner.maxClinics) {
      throw new clinicOwnerReachedLImitException(
        'Clinic owner has reached the maximum number of clinics allowed',
      );
    }
    const clinic = await this.clinicRepository.createClinic(
      createClinicDto,
      clinic_owner,
    );
    const branch =
      await this.clinicBranchRepository.createBranchAndAttachToAClinic(
        createClinicDto.firstBranch,
        clinic,
        createClinicDto.firstBranch.isMainBranch,
      );
    clinic_owner.clinics.push(clinic);
    clinic.branches = [branch];
    await this.clinicOwnerRepository['clinicOwnerRepository'].save(
      clinic_owner,
    );
    const savedClinic = await this.clinicRepository.save(clinic);

    // Emit events for chat creation
    this.eventEmitter.emit('clinic.created', {
      clinicId: savedClinic.id,
      clinicOwnerId: request.user.sub,
    });

    this.eventEmitter.emit('branch.created', {
      branchId: branch.id,
      clinicId: savedClinic.id,
      clinicOwnerId: request.user.sub,
    });

    return savedClinic;
  }

  async updateBranch(
    clinicId: string,
    branchId: string,
    updateBranchDto: UpdateClinicBranchDto,
    request: Request,
  ): Promise<ClinicBranchEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOneById(
      request.user.sub,
    );
    if (!clinic_owner) {
      throw new ClinicOwnerNotFoundException();
    }
    const clinic = await this.clinicRepository.findOneById(
      clinicId,
      clinic_owner.id,
    );
    if (!clinic) {
      throw new ClinicNotFoundException();
    }
    const updatedBranch = await this.clinicBranchRepository.updateBranch(
      branchId,
      updateBranchDto,
    );
    clinic.branches = clinic.branches.map((branch) => {
      if (branch.id === branchId) {
        return { ...branch, ...updatedBranch };
      }
      return branch;
    });
    clinic_owner.clinics = clinic_owner.clinics.map((clinicItem) => {
      if (clinicItem.id === clinicId) {
        return clinic;
      }
      return clinicItem;
    });
    await this.clinicRepository.save(clinic);

    this.eventEmitter.emit('branch.updated', {
      branchId,
      clinicId,
      clinicOwnerId: request.user.sub,
    });

    return updatedBranch;
  }
  async createBranch(
    clinicId: string,
    createBranchDto: CreateBranchDto,
    request: Request,
  ): Promise<ClinicBranchEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOneById(
      request.user.sub,
    );
    if (!clinic_owner) {
      throw new error('Clinic owner not found from createBranch');
    }

    const clinic = await this.clinicRepository.findOneById(
      clinicId,
      clinic_owner.id,
    );
    if (!clinic) {
      throw new ClinicNotFoundException('Clinic not found');
    }
    if (
      clinic_owner.clinics.find((c) => c.id === clinicId).branches.length >=
      clinic.maxBranches
    ) {
      throw new clinicOwnerReachedLImitException(
        'Clinic owner has reached the maximum number of branches allowed for this clinic',
      );
    }
    const branch =
      await this.clinicBranchRepository.createBranchAndAttachToAClinic(
        createBranchDto,
        clinic,
        createBranchDto.isMainBranch,
      );
    clinic.branches.push(branch);
    await this.clinicRepository.save(clinic);

    // Emit event for branch creation chat
    this.eventEmitter.emit('branch.created', {
      branchId: branch.id,
      clinicId,
      clinicOwnerId: request.user.sub,
    });

    return branch;
  }
  async deleteBranch(
    clinicId: string,
    branchId: string,
    request: Request,
    response: Response,
  ): Promise<Response> {
    const clinic_owner = await this.clinicOwnerRepository.findOneById(
      request.user.sub,
    );
    if (!clinic_owner) {
      throw new Error('Clinic owner not found');
    }
    const clinic = await this.clinicRepository.findOneById(
      clinicId,
      clinic_owner.id,
    );
    if (!clinic) {
      throw new Error('Clinic not found');
    }
    const effected = await this.clinicBranchRepository.removeBranch(branchId);
    if (!effected) {
      throw new Error('Branch could not be deleted');
    }
    clinic.branches = clinic.branches.filter(
      (branch) => branch.id !== branchId,
    );
    await this.clinicRepository.save(clinic);

    this.eventEmitter.emit('branch.deleted', {
      branchId,
      clinicId,
      clinicOwnerId: request.user.sub,
    });

    return response.send({ message: 'Branch deleted successfully' });
  }
  async findAllClinics(request: Request): Promise<ClinicEntity[]> {
    const userId = request.user.sub;
    const userRole = request.user.role;

    // Clinic owner path
    if (userRole === role_type.CLINIC_OWNER) {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!clinic_owner) throw new NotFoundException('Clinic owner not found');
      return clinic_owner.clinics;
    }

    // Doctor path — find clinics via branch associations
    if (userRole === role_type.DOCTOR) {
      const associations = await this.doctorBranchRepo.find({
        where: { doctor: { userId } },
        relations: ['branch', 'branch.clinic'],
      });
      const clinicIds = new Set<string>();
      for (const a of associations) {
        if (a.branch?.clinic) clinicIds.add(a.branch.clinic.id);
      }
      // Reload clinics with branches relation
      const clinics: ClinicEntity[] = [];
      for (const id of clinicIds) {
        const clinic = await this.clinicRepository.findByIdWithBranches(id);
        if (clinic) clinics.push(clinic);
      }
      return clinics;
    }

    // Staff path (NURSE, RECEPTIONIST, CLINIC_ADMIN, etc.)
    const staffRecords = await this.clinicStaffRepository.findByUser(userId);
    if (!staffRecords.length)
      throw new NotFoundException('No clinic association found for this user');
    const clinicIds = new Set<string>();
    for (const staff of staffRecords) {
      if (staff.clinic) clinicIds.add(staff.clinic.id);
    }
    // Reload clinics with branches relation
    const clinics: ClinicEntity[] = [];
    for (const id of clinicIds) {
      const clinic = await this.clinicRepository.findByIdWithBranches(id);
      if (clinic) clinics.push(clinic);
    }
    return clinics;
  }

  async findAllBranches(
    request: Request,
    clinic_id: string,
  ): Promise<ClinicBranchEntity[]> {
    const userId = request.user.sub;
    const userRole = request.user.role;

    // Clinic owner — return all branches
    if (userRole === role_type.CLINIC_OWNER) {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!clinic_owner) throw new NotFoundException('Clinic owner not found');
      const clinic = await this.clinicRepository.findOneById(
        clinic_id,
        clinic_owner.id,
      );
      if (!clinic) throw new NotFoundException('Clinic not found');
      return clinic.branches;
    }

    // Doctor — return branches they're associated with in that clinic
    if (userRole === role_type.DOCTOR) {
      const associations = await this.doctorBranchRepo.find({
        where: { doctor: { userId }, branch: { clinicId: clinic_id } },
        relations: ['branch'],
      });
      return associations.map((a) => a.branch).filter(Boolean);
    }

    // Staff — return branches they work in (or all clinic branches if clinic-wide)
    const staffRecords = await this.clinicStaffRepository.findByUser(userId);
    const staffInClinic = staffRecords.filter((s) => s.clinicId === clinic_id);
    if (!staffInClinic.length)
      throw new NotFoundException('No access to this clinic');

    // If any staff record has no branch (clinic-wide), return all branches
    if (staffInClinic.some((s) => !s.branchId)) {
      const clinic =
        await this.clinicRepository.findByIdWithBranches(clinic_id);
      if (!clinic) throw new NotFoundException('Clinic not found');
      return clinic.branches;
    }

    return staffInClinic.map((s) => s.branch).filter(Boolean);
  }

  async findOneById(id: string, request: Request): Promise<ClinicEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOneById(
      request.user.sub,
    );
    if (!clinic_owner) {
      throw new Error('Clinic owner not found');
    }
    return this.clinicRepository.findOneById(id, clinic_owner.id);
  }

  async updateClinic(
    clinicId: string,
    userId: string,
    dto: UpdateClinicDto,
  ): Promise<ClinicEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
    if (!clinic_owner) {
      throw new Error('Clinic owner not found');
    }
    const updated = await this.clinicRepository.update(
      clinicId,
      clinic_owner.id,
      dto,
    );
    this.eventEmitter.emit('clinic.updated', {
      clinicId: updated.id,
      clinicOwnerId: userId,
    });
    return updated;
  }

  async deleteClinic(
    id: string,
    request: Request,
    response: Response,
  ): Promise<Response> {
    const clinic_owner = await this.clinicOwnerRepository.findOneById(
      request.user.sub,
    );
    const ownerHasClinic =
      this.clinicRepository.checkIfClinicOwnerHasSpecificClinic(
        id,
        clinic_owner.id,
      );
    if (!ownerHasClinic) {
      throw new Error('You do not own this clinic');
    }

    const clinic = await this.clinicRepository.findOneById(id, clinic_owner.id);
    const branchIds = clinic?.branches?.map((branch) => branch.id) ?? [];

    await this.clinicRepository.delete(id);

    this.eventEmitter.emit('clinic.deleted', {
      clinicId: id,
      clinicOwnerId: request.user.sub,
      branchIds,
    });

    return response.send({ message: 'Clinic deleted successfully' });
  }

  async uploadImage(
    type: string,
    id: string,
    file: string,
    UserId: string,
    imageType: 'logo' | 'banner',
  ): Promise<{ url: string }> {
    // Validate file
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    const owner = await this.clinicOwnerRepository.findOneById(UserId);
    if (!owner) {
      throw new NotFoundException('Clinic owner not found');
    }
    if (type === 'clinic') {
      const clinic = await this.clinicRepository.findOneById(id, owner.id);
      if (!clinic) {
        throw new NotFoundException('Clinic not found');
      }
      // Verify ownership
      if (clinic.ownerId !== owner.id) {
        throw new ForbiddenException('You do not own this clinic');
      }
      if (imageType === 'logo') {
        clinic.logoImageUrl = file;
      } else {
        clinic.bannerImageUrl = file;
      }
      await this.clinicRepository.save(clinic);
    } else if (type === 'branch') {
      const branch = await this.clinicBranchRepository.findById(id);
      if (!branch) {
        throw new NotFoundException('Branch not found');
      }
      if (branch.clinic.ownerId !== owner.id) {
        throw new ForbiddenException('You do not own the clinic of this branch');
      }
      if (imageType === 'logo') {
        branch.logoImageUrl = file;
      } else {
        branch.bannerImageUrl = file;
      }
      await this.clinicBranchRepository.save(branch);
    } else {
      throw new BadRequestException('Invalid type. Must be "clinic" or "branch"');
    }

    return { url: file };
  }

}
