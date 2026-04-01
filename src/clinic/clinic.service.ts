import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, InternalServerErrorException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SubscriptionService } from 'src/subscription/subscription.service';
import { SubscriptionStatus } from 'src/common/enum/all.enum';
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
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { v4 as uuidv4 } from 'uuid';
import {
  ClinicNotFoundException,
  clinicOwnerReachedLImitException,
  ClinicOwnerNotFoundException,
} from 'src/common/exceptions/custom.exceptions';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { role_type, ClinicMode } from 'src/common/enum/all.enum';
import { DataSource } from 'typeorm';
import { SearchIndexerService } from 'src/search/search.indexer.service';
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
    private readonly dataSource: DataSource,
    private readonly searchIndexer: SearchIndexerService,
    private readonly subscriptionService: SubscriptionService,
  ) { }

  private readonly logger = new Logger(ClinicService.name);

  async createClinicWithFirstBranch(
    createClinicDto: CreateClinicDto,
    request: Request,
  ): Promise<ClinicEntity> {
    this.logger.log(
      `Creating clinic with first branch for the user with ID: ${request.user.sub}`,
    );

    const result = await this.dataSource.transaction(async (manager) => {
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

      // We use the repositories but we should ideally use manager for transaction
      // However, if the repositories use the default connection, it might not be transactional
      // Let's assume for now we use manager to save entities directly if repositories aren't transaction-aware
      const clinic = manager.create(ClinicEntity, {
        id: uuidv4(),
        owner: clinic_owner,
        ownerId: clinic_owner.id,
        ...createClinicDto,
      });
      const savedClinic = await manager.save(ClinicEntity, clinic);

      // Branch creation logic (simplified version of Repository.createBranchAndAttachToAClinic)
      const { firstBranch } = createClinicDto;
      const branch = manager.create(ClinicBranchEntity, {
        id: uuidv4(),
        clinicId: savedClinic.id,
        clinic: savedClinic,
        address: firstBranch.address,
        acceptedInsurance: firstBranch.acceptedInsurance,
        appointmentDuration: firstBranch.appointmentDuration,
        commune: firstBranch.commune,
        email: firstBranch.email,
        isActive: firstBranch.isActive,
        latitude: firstBranch.latitude,
        longitude: firstBranch.longitude,
        phoneNumber: firstBranch.phoneNumber,
        wilaya: firstBranch.wilaya,
        isMainBranch: firstBranch.isMainBranch,
        openingTime: firstBranch.openingTime || '08:00',
        openDays: firstBranch.openDays,
        closingTime: firstBranch.closingTime || '17:00',
      });
      const savedBranch = await manager.save(ClinicBranchEntity, branch);

      clinic_owner.clinics.push(savedClinic);
      await manager.save(ClinicOwnerEntity, clinic_owner);

      return { savedClinic, savedBranch };
    });

    const { savedClinic, savedBranch } = result;

    // Post-transaction work
    this.eventEmitter.emit('clinic.created', {
      clinicId: savedClinic.id,
      clinicOwnerId: request.user.sub,
    });

    this.eventEmitter.emit('branch.created', {
      branchId: savedBranch.id,
      clinicId: savedClinic.id,
      clinicOwnerId: request.user.sub,
    });

    // Explicit reindexing
    try {
      await Promise.all([
        this.searchIndexer.reindexClinicById(savedClinic.id),
        this.searchIndexer.reindexBranchById(savedBranch.id, savedClinic.id),
      ]);
    } catch (err) {
      this.logger.error(`Failed to reindex clinic/branch after creation: ${err.message}`);
    }

    return savedClinic;
  }

  async updateBranch(
    clinicId: string,
    branchId: string,
    updateBranchDto: UpdateClinicBranchDto,
    request: Request,
  ): Promise<ClinicBranchEntity> {
    const updatedBranch = await this.dataSource.transaction(async (manager) => {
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

      const branch = await manager.findOne(ClinicBranchEntity, { where: { id: branchId } });
      if (!branch) {
        throw new Error('Branch not found');
      }

      // Update branch fields
      Object.assign(branch, updateBranchDto);
      const savedBranch = await manager.save(ClinicBranchEntity, branch);

      // We might need to update the clinic/owner if they have cached branch data
      // But usually, it's enough to save the branch itself.
      // Re-saving clinic just to be sure if there's logic tied to it
      await manager.save(ClinicEntity, clinic);

      return savedBranch;
    });

    this.eventEmitter.emit('branch.updated', {
      branchId,
      clinicId,
      clinicOwnerId: request.user.sub,
    });

    // Post-commit reindexing
    try {
      await this.searchIndexer.reindexBranchById(branchId, clinicId);
    } catch (err) {
      this.logger.error(`Failed to reindex branch after update: ${err.message}`);
    }

    return updatedBranch;
  }
  async createBranch(
    clinicId: string,
    createBranchDto: CreateBranchDto,
    request: Request,
  ): Promise<ClinicBranchEntity> {
    const branch = await this.dataSource.transaction(async (manager) => {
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

      // Strict subscription check
      const sub = await this.subscriptionService.getSubscription(clinicId);
      if (!sub || ![SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(sub.status)) {
        throw new ForbiddenException('A valid active subscription is required to add more branches');
      }

      const currentBranches = clinic_owner.clinics.find((c) => c.id === clinicId)?.branches || [];
      const branchLimit = sub.plan?.maxBranches ?? 1; // Default to 1 if plan somehow missing limit

      if (currentBranches.length >= branchLimit) {
        throw new ForbiddenException(
          `Clinic has reached the limit of ${branchLimit} branches allowed for your current plan (${sub.plan?.name || 'N/A'})`,
        );
      }

      const newBranch = manager.create(ClinicBranchEntity, {
        id: uuidv4(),
        clinicId,
        clinic,
        address: createBranchDto.address,
        acceptedInsurance: createBranchDto.acceptedInsurance,
        appointmentDuration: createBranchDto.appointmentDuration,
        commune: createBranchDto.commune,
        email: createBranchDto.email,
        isActive: createBranchDto.isActive,
        latitude: createBranchDto.latitude,
        longitude: createBranchDto.longitude,
        phoneNumber: createBranchDto.phoneNumber,
        wilaya: createBranchDto.wilaya,
        isMainBranch: createBranchDto.isMainBranch,
        openingTime: createBranchDto.openingTime || '08:00',
        openDays: createBranchDto.openDays,
        closingTime: createBranchDto.closingTime || '17:00',
      });
      const savedBranch = await manager.save(ClinicBranchEntity, newBranch);

      clinic.branches.push(savedBranch);
      await manager.save(ClinicEntity, clinic);

      return savedBranch;
    });

    // Emit event for branch creation chat
    this.eventEmitter.emit('branch.created', {
      branchId: branch.id,
      clinicId,
      clinicOwnerId: request.user.sub,
    });

    // Post-commit reindexing
    try {
      await this.searchIndexer.reindexBranchById(branch.id, clinicId);
    } catch (err) {
      this.logger.error(`Failed to reindex branch after creation: ${err.message}`);
    }

    return branch;
  }
  async deleteBranch(
    clinicId: string,
    branchId: string,
    request: Request,
    response: Response,
  ): Promise<Response> {
    await this.dataSource.transaction(async (manager) => {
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

      const branch = await manager.findOne(ClinicBranchEntity, { where: { id: branchId } });
      if (!branch) {
        throw new Error('Branch not found');
      }

      await manager.delete(ClinicBranchEntity, branchId);

      clinic.branches = clinic.branches.filter(
        (branch) => branch.id !== branchId,
      );
      await manager.save(ClinicEntity, clinic);
    });

    this.eventEmitter.emit('branch.deleted', {
      branchId,
      clinicId,
      clinicOwnerId: request.user.sub,
    });

    // Post-commit removal from index
    try {
      await this.searchIndexer.removeBranchById(branchId, clinicId);
    } catch (err) {
      this.logger.error(`Failed to remove branch from index: ${err.message}`);
    }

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
    const updated = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!clinic_owner) {
        throw new Error('Clinic owner not found');
      }
      const clinic = await manager.findOne(ClinicEntity, {
        where: { id: clinicId, ownerId: clinic_owner.id },
        relations: ['branches'],
      });
      if (!clinic) {
        throw new Error('Clinic not found');
      }

      // If firstBranch is provided, update the main branch
      if (dto.firstBranch) {
        const mainBranch =
          clinic.branches?.find((b) => b.isMainBranch) || clinic.branches?.[0];
        if (mainBranch) {
          Object.assign(mainBranch, dto.firstBranch);
          await manager.save(ClinicBranchEntity, mainBranch);
        }
        delete dto.firstBranch;
      }

      Object.assign(clinic, dto);
      return await manager.save(ClinicEntity, clinic);
    });

    this.eventEmitter.emit('clinic.updated', {
      clinicId: updated.id,
      clinicOwnerId: userId,
    });

    // Post-commit reindexing
    try {
      await this.searchIndexer.reindexClinicById(updated.id);
    } catch (err) {
      this.logger.error(`Failed to reindex clinic after update: ${err.message}`);
    }

    return updated;
  }

  async upgradeToFullClinic(
    clinicId: string,
    userId: string,
  ): Promise<ClinicEntity> {
    const updated = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!clinic_owner) {
        throw new Error('Clinic owner not found');
      }
      const clinic = await manager.findOne(ClinicEntity, {
        where: { id: clinicId, ownerId: clinic_owner.id },
      });
      if (!clinic) {
        throw new Error('Clinic not found or you do not own it');
      }

      if (clinic.mode === ClinicMode.FULL) {
        return clinic;
      }

      clinic.mode = ClinicMode.FULL;
      // You could update maxDoctors / maxBranches here or let Subscription module handles limits.
      // Default limits for full clinic (can be overridden by sub system)
      clinic.maxBranches = Math.max(clinic.maxBranches, 3);

      return await manager.save(ClinicEntity, clinic);
    });

    this.eventEmitter.emit('clinic.upgraded', {
      clinicId: updated.id,
      clinicOwnerId: userId,
    });

    try {
      await this.searchIndexer.reindexClinicById(updated.id);
    } catch (err) {
      this.logger.error(`Failed to reindex clinic after upgrade: ${err.message}`);
    }

    return updated;
  }

  async deleteClinic(
    id: string,
    request: Request,
    response: Response,
  ): Promise<Response> {
    const branchIds = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(
        request.user.sub,
      );
      const clinic = await manager.findOne(ClinicEntity, { where: { id, ownerId: clinic_owner.id }, relations: ['branches'] });
      if (!clinic) {
        throw new Error('You do not own this clinic or it does not exist');
      }

      const ids = clinic.branches?.map((branch) => branch.id) ?? [];

      // TypeORM delete does not trigger subscribers/listeners but we are doing reindexing manually
      await manager.delete(ClinicEntity, id);

      return ids;
    });

    this.eventEmitter.emit('clinic.deleted', {
      clinicId: id,
      clinicOwnerId: request.user.sub,
      branchIds,
    });

    // Post-commit removal from index
    try {
      await this.searchIndexer.removeClinicById(id, branchIds);
    } catch (err) {
      this.logger.error(`Failed to remove clinic from index: ${err.message}`);
    }

    return response.send({ message: 'Clinic deleted successfully' });
  }

  async uploadImage(
    type: string,
    id: string,
    file: string,
    UserId: string,
    imageType: 'logo' | 'banner',
  ): Promise<{ publicUrl: string }> {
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
      
      // Explicit reindexing
      try {
        await this.searchIndexer.reindexClinicById(clinic.id);
      } catch (err) {
        this.logger.error(`Failed to reindex clinic after image upload: ${err.message}`);
      }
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

      // Explicit reindexing
      try {
        await this.searchIndexer.reindexBranchById(branch.id, branch.clinicId);
      } catch (err) {
        this.logger.error(`Failed to reindex branch after image upload: ${err.message}`);
      }
    } else {
      throw new BadRequestException('Invalid type. Must be "clinic" or "branch"');
    }

    return { publicUrl: file };
  }

}
