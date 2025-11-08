import { Injectable } from '@nestjs/common';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';
import { ClinicRepository } from './clinic.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { Request, Response } from 'express';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { UpdateClinicBranchDto } from 'src/clinic_branch/dto/update-clinic_branch.dto';
import { CreateBranchDto } from 'src/clinic_branch/dto/create-clinic_branch.dto';

@Injectable()
export class ClinicService {
  constructor(private readonly clinicRepository: ClinicRepository, private readonly clinicBranchRepository: ClinicBranchRepository, private readonly clinicOwnerRepository: ClinicOwnerRepository) { }

  async createClinicWithFirstBranch(createClinicDto: CreateClinicDto, request: Request): Promise<ClinicEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOne(request.user.sub);
    if (!clinic_owner) {
      throw new Error('Clinic owner not found');
    }
    if (clinic_owner.clinics.length >= clinic_owner.maxClinics) {
      throw new Error('Clinic owner has reached the maximum number of clinics allowed');
    }
    const clinic = await this.clinicRepository.create(createClinicDto);
    const branch = await this.clinicBranchRepository.createBranchAndAttachToAClinic(createClinicDto.firstBranch, clinic, createClinicDto.firstBranch.isMainBranch);
    clinic_owner.clinics.push(clinic);
    clinic.branches = [branch];
    await this.clinicOwnerRepository['clinicOwnerRepository'].save(clinic_owner);
    return this.clinicRepository.create(createClinicDto);
  }

  async updateBranch(clinicId: string, branchId: string, updateBranchDto: UpdateClinicBranchDto, request: Request): Promise<ClinicEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOne(request.user.sub);
    if (!clinic_owner) {
      throw new Error('Clinic owner not found');
    }
    const clinic = await this.clinicRepository.findOne(clinicId);
    if (!clinic) {
      throw new Error('Clinic not found');
    }
    await this.clinicBranchRepository.updateBranch(branchId, updateBranchDto);
    clinic.branches = clinic.branches.map(branch => {
      if (branch.id === branchId) {
        return { ...branch, ...updateBranchDto };
      }
      return branch;
    });
    clinic_owner.clinics = clinic_owner.clinics.map(clinicItem => {
      if (clinicItem.id === clinicId) {
        return clinic;
      }
      return clinicItem;
    });
    return this.clinicRepository.save(clinic);
  }
  async createBranch(clinicId: string, createBranchDto: CreateBranchDto, request: Request): Promise<ClinicEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOne(request.user.sub);
    if (!clinic_owner) {
      throw new Error('Clinic owner not found');
    }

    const clinic = await this.clinicRepository.findOne(clinicId);
    if (!clinic) {
      throw new Error('Clinic not found');
    }
    if (clinic_owner.clinics.find(c => c.id === clinicId).branches.length >= clinic.maxBranches) {
      throw new Error('Clinic has reached the maximum number of branches allowed');
    }
    const branch = await this.clinicBranchRepository.createBranchAndAttachToAClinic(createBranchDto, clinic, createBranchDto.isMainBranch);
    clinic.branches.push(branch);
    return this.clinicRepository.save(clinic);
  }
  async deleteBranch(clinicId: string, branchId: string, request: Request): Promise<ClinicEntity> {
    const clinic_owner = await this.clinicOwnerRepository.findOne(request.user.sub);
    if (!clinic_owner) {
      throw new Error('Clinic owner not found');
    }
    const clinic = await this.clinicRepository.findOne(clinicId);
    if (!clinic) {
      throw new Error('Clinic not found');
    }
    const effected = await this.clinicBranchRepository.removeBranch(branchId);
    if (!effected) {
      throw new Error('Branch could not be deleted');
    }
    clinic.branches = clinic.branches.filter(branch => branch.id !== branchId);
    return this.clinicRepository.save(clinic);
  }
  async findAll(): Promise<ClinicEntity[]> {
    return this.clinicRepository.findAll();
  }

  async findOne(id: string): Promise<ClinicEntity> {
    return this.clinicRepository.findOne(id);
  }

  async update(id: string, dto: UpdateClinicDto): Promise<ClinicEntity> {
    return this.clinicRepository.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    return this.clinicRepository.remove(id);
  }
}
