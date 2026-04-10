import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets } from 'typeorm';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { SearchDto } from './dto/search.dto';

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    @InjectRepository(DoctorEntity)
    private readonly doctorRepo: Repository<DoctorEntity>,
    @InjectRepository(ClinicEntity)
    private readonly clinicRepo: Repository<ClinicEntity>,
    @InjectRepository(ClinicBranchEntity)
    private readonly branchRepo: Repository<ClinicBranchEntity>,
  ) {}

  async search(params: SearchDto) {
    const limit = params.limit ? Number(params.limit) : 20;
    const latitude = params.latitude !== undefined ? Number(params.latitude) : undefined;
    const longitude = params.longitude !== undefined ? Number(params.longitude) : undefined;
    const radiusKm = params.radiusKm ? Number(params.radiusKm) : 5;

    // 1. Search Branches (with Geo if provided)
    const branchResults = await this.searchBranches(params, latitude, longitude, radiusKm, limit);
    const nearbyBranchIds = branchResults.map(b => b.branchId);

    // 2. Search Doctors
    const doctors = await this.searchDoctors(params, nearbyBranchIds, limit);

    // 3. Search Clinics
    const clinics = await this.searchClinics(params, nearbyBranchIds, limit);

    return {
      doctors,
      clinics,
      branches: branchResults,
      nearbyBranchIds,
    };
  }

  private async searchDoctors(params: SearchDto, branchIds: string[], limit: number) {
    const query = this.doctorRepo.createQueryBuilder('doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('doctor.primaryBranch', 'primaryBranch')
      .leftJoin('primaryBranch.clinic', 'clinic')
      .addSelect(['clinic.name', 'clinic.type'])
      .where('doctor.isAvailable = :isAvailable', { isAvailable: true });

    const searchText = params.doctorName || params.q;
    if (searchText) {
      query.andWhere(new Brackets(qb => {
        qb.where('user.firstName ILIKE :text', { text: `%${searchText}%` })
          .orWhere('user.lastName ILIKE :text', { text: `%${searchText}%` })
          .orWhere('doctor.specialization ILIKE :text', { text: `%${searchText}%` })
          .orWhere('clinic.name ILIKE :text', { text: `%${searchText}%` });
      }));
    }

    if (params.clinicType) {
      query.andWhere('clinic.type = :type', { type: params.clinicType });
    }

    if (params.wilaya) {
      // Join with branches to check wilaya if needed, or check primary branch
      query.andWhere('primaryBranch.wilaya ILIKE :wilaya', { wilaya: `%${params.wilaya}%` });
    }

    if (branchIds.length > 0) {
      // If we have nearby branches, we could filter by them. 
      // For now, let's keep it simple or join with associations.
    }

    const results = await query.take(limit).getMany();

    return results.map(d => ({
      id: d.id,
      score: 1, // SQL doesn't give ES-style score easily without complex FTS
      doctorId: d.id,
      doctorName: `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim(),
      name: `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim(),
      specialization: d.specialization,
      clinicName: (d.primaryBranch as any)?.clinic?.name || 'Independent',
      clinicType: (d.primaryBranch as any)?.clinic?.type,
      branchWilayas: d.primaryBranch?.wilaya ? [d.primaryBranch.wilaya] : [],
      primaryBranchId: d.primaryBranchId,
      primaryBranchSubdomain: (d.primaryBranch as any)?.clinic?.subdomain,
      isVerified: d.isVerified,
      isAvailable: d.isAvailable,
    }));
  }

  private async searchClinics(params: SearchDto, branchIds: string[], limit: number) {
    const query = this.clinicRepo.createQueryBuilder('clinic')
      .where('clinic.isActive = :isActive', { isActive: true });

    const searchText = params.clinicName || params.q;
    if (searchText) {
      query.andWhere(new Brackets(qb => {
        qb.where('clinic.name ILIKE :text', { text: `%${searchText}%` })
          .orWhere('clinic.description ILIKE :text', { text: `%${searchText}%` });
      }));
    }

    if (params.clinicType) {
      query.andWhere('clinic.type = :type', { type: params.clinicType });
    }

    const results = await query.take(limit).getMany();

    return results.map(c => ({
      id: c.id,
      score: 1,
      clinicId: c.id,
      clinicName: c.name,
      name: c.name,
      subdomain: c.subdomain,
      description: c.description,
      type: c.type,
      services: [], // Services are on branches
      branchWilayas: [], // Would need join
      isActive: c.isActive,
    }));
  }

  private async searchBranches(
    params: SearchDto,
    latitude?: number,
    longitude?: number,
    radiusKm: number = 5,
    limit: number = 20
  ) {
    const query = this.branchRepo.createQueryBuilder('branch')
      .leftJoinAndSelect('branch.clinic', 'clinic')
      .where('branch.isActive = :isActive', { isActive: true });

    const searchText = params.q || params.clinicName;
    if (searchText) {
      query.andWhere(new Brackets(qb => {
        qb.where('clinic.name ILIKE :text', { text: `%${searchText}%` })
          .orWhere('branch.address ILIKE :text', { text: `%${searchText}%` })
          .orWhere('branch.wilaya ILIKE :text', { text: `%${searchText}%` })
          .orWhere('branch.commune ILIKE :text', { text: `%${searchText}%` });
      }));
    }

    if (params.wilaya) {
      query.andWhere('branch.wilaya ILIKE :wilaya', { wilaya: `%${params.wilaya}%` });
    }

    if (params.clinicType) {
      query.andWhere('clinic.type = :type', { type: params.clinicType });
    }

    // Haversine formula for distance
    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(${latitude})) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(${longitude})) + sin(radians(${latitude})) * sin(radians(branch.latitude))))`;
      query.andWhere(`${distanceSql} <= :radius`, { radius: radiusKm });
      query.addSelect(distanceSql, 'distance');
      query.orderBy('distance', 'ASC');
    }

    const results = await query.take(limit).getMany();

    return results.map(b => ({
      id: b.id,
      score: 1,
      branchId: b.id,
      clinicId: b.clinicId,
      clinicName: b.clinic.name,
      clinicType: b.clinic.type,
      clinicSubdomain: b.clinic.subdomain,
      address: b.address,
      wilaya: b.wilaya,
      commune: b.commune,
      phoneNumber: b.phoneNumber,
      email: b.email,
      isActive: b.isActive,
      rating: b.rating,
      ratingCount: b.ratingCount,
      openDays: b.openDays,
      closedDays: b.closedDays,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openState: b.openState,
      openStatus: b.openStatus,
      onlineBookingEnabled: b.appointmentPreferences?.onlineBookingEnabled ?? false,
    }));
  }
}
