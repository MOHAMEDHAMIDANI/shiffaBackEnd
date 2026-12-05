import {
  matchSpecialtyKeys,
  resolveSpecialty,
  specialtyStoredValues,
} from 'src/specialty/catalog/specialty-catalog.service';
import { AvailabilityService } from 'src/working_hours/availability.service';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets } from 'typeorm';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicMedicationStockEntity } from 'src/clinic_medication_stock/entity/clinic_medication_stock.entity';
import { stock_status } from 'src/common/enum/all.enum';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';

import { SearchDto } from './dto/search.dto';
import { SearchDoctorsDto } from './dto/search-doctors.dto';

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
    @InjectRepository(ClinicMedicationStockEntity)
    private readonly stockRepo: Repository<ClinicMedicationStockEntity>,
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly associationRepo: Repository<DoctorBranchAssociationEntity>,
    private readonly availability: AvailabilityService,
  ) {}

  async search(params: SearchDto) {
    const limit = params.limit ? Number(params.limit) : 20;
    const page = params.page ? Number(params.page) : 1;
    const skip = (page - 1) * limit;
    const latitude =
      params.latitude !== undefined ? Number(params.latitude) : undefined;
    const longitude =
      params.longitude !== undefined ? Number(params.longitude) : undefined;
    const radiusKm = params.radiusKm ? Number(params.radiusKm) : 5;

    // 1. Search Branches (with Geo if provided)
    const { data: branchResults, total: totalBranches } =
      await this.searchBranches(
        params,
        latitude,
        longitude,
        radiusKm,
        limit,
        skip,
      );
    const nearbyBranchIds = branchResults.map((b) => b.branchId);

    // Facility breakdown counts for tabs
    const totalClinicsCount = await this.countBranchesByType(
      'CLINIC',
      params,
      latitude,
      longitude,
      radiusKm,
    );
    const totalHospitalsCount = await this.countBranchesByType(
      'HOSPITAL',
      params,
      latitude,
      longitude,
      radiusKm,
    );
    const totalRadiologyCount = await this.countBranchesByType(
      'RADIOLOGY',
      params,
      latitude,
      longitude,
      radiusKm,
    );

    // 2. Search Doctors (independent of facility tab filter)
    const { data: doctors, total: totalDoctors } = await this.searchDoctors(
      { ...params, clinicType: undefined },
      nearbyBranchIds,
      limit,
      skip,
    );

    // 3. Search Clinics
    const { data: clinics, total: totalClinics } = await this.searchClinics(
      params,
      nearbyBranchIds,
      limit,
      skip,
    );

    // 4. Search Pharmacies
    const { data: pharmacies, total: totalPharmacies } =
      await this.searchPharmacies(
        params,
        latitude,
        longitude,
        radiusKm,
        limit,
        skip,
      );

    // 5. Search Laboratories
    const { data: laboratories, total: totalLaboratories } =
      await this.searchLaboratories(
        params,
        latitude,
        longitude,
        radiusKm,
        limit,
        skip,
      );

    return {
      doctors,
      clinics,
      branches: branchResults,
      pharmacies,
      laboratories,
      nearbyBranchIds,
      totals: {
        doctors: totalDoctors,
        clinics: totalClinicsCount,
        hospitals: totalHospitalsCount,
        radiology: totalRadiologyCount,
        branches: totalBranches,
        pharmacies: totalPharmacies,
        laboratories: totalLaboratories,
      },
    };
  }

  async searchDoctorsOnly(params: SearchDoctorsDto) {
    const limit = params.limit ? Number(params.limit) : 20;
    const page = params.page ? Number(params.page) : 1;
    const skip = (page - 1) * limit;

    // Step 1: Find matching doctors
    const query = this.doctorRepo
      .createQueryBuilder('doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('doctor.primaryBranch', 'primaryBranch')
      .leftJoinAndSelect('primaryBranch.clinic', 'primaryClinic')
      .where('doctor.isAvailable = :isAvailable', { isAvailable: true });

    // Free-text search across name, specialization, clinic name
    const searchText = params.doctorName || params.q;
    if (searchText) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('user.firstName ILIKE :text', { text: `%${searchText}%` })
            .orWhere('user.lastName ILIKE :text', { text: `%${searchText}%` })
            .orWhere('doctor.specialization ILIKE :text', {
              text: `%${searchText}%`,
            })
            .orWhere('LOWER(doctor.specialization) IN (:...textSpecs)', {
              textSpecs: textSpecialties(searchText),
            })
            .orWhere('primaryClinic.name ILIKE :text', {
              text: `%${searchText}%`,
            });
        }),
      );
    }

    // Specialty filter: the catalog key and its sub-specialties
    const specFilter = params.specialty || params.specialization;
    if (specFilter) {
      const key = resolveSpecialty(specFilter);
      if (key) {
        query.andWhere('LOWER(doctor.specialization) IN (:...specs)', {
          specs: specialtyStoredValues(key),
        });
      } else {
        query.andWhere('doctor.specialization ILIKE :spec', { spec: `%${specFilter}%` });
      }
    }

    if (params.clinicName) {
      query.andWhere('primaryClinic.name ILIKE :clinicName', {
        clinicName: `%${params.clinicName}%`,
      });
    }

    if (params.clinicType) {
      query.andWhere('primaryClinic.facilityType = :type', {
        type: params.clinicType,
      });
    }

    if (params.wilaya) {
      query.andWhere('primaryBranch.wilaya ILIKE :wilaya', {
        wilaya: `%${params.wilaya}%`,
      });
    }

    const [doctors, total] = await query
      .take(limit)
      .skip(skip)
      .getManyAndCount();

    if (doctors.length === 0) return { data: [], total: 0 };

    // Step 2: Fetch ALL active branch associations for these doctors
    const doctorIds = doctors.map((d) => d.id);
    const associations = await this.associationRepo
      .createQueryBuilder('assoc')
      .leftJoinAndSelect('assoc.branch', 'branch')
      .leftJoinAndSelect('branch.clinic', 'clinic')
      .where('assoc.doctorId IN (:...doctorIds)', { doctorIds })
      .andWhere('assoc.isActive = :isActive', { isActive: true })
      .andWhere('branch.isActive = :branchActive', { branchActive: true })
      .getMany();

    // Group associations by doctorId
    const assocMap = new Map<string, typeof associations>();
    for (const assoc of associations) {
      const arr = assocMap.get(assoc.doctorId) || [];
      arr.push(assoc);
      assocMap.set(assoc.doctorId, arr);
    }

    // Step 3: Build response with all branches per doctor
    const data = doctors.map((d) => {
      const doctorAssocs = assocMap.get(d.id) || [];

      const branches = doctorAssocs.map((assoc) => ({
        branchId: assoc.branchId,
        clinicId: assoc.branch?.clinicId,
        clinicName: assoc.branch?.clinic?.name || 'Unknown',
        clinicSubdomain: (assoc.branch?.clinic as any)?.subdomain,
        associationType: assoc.associationType,
        consultationFee: assoc.consultationFee,
        appointmentDuration: assoc.appointmentDuration,
        address: assoc.branch?.address,
        wilaya: assoc.branch?.wilaya,
        commune: assoc.branch?.commune,
        latitude: assoc.branch?.latitude,
        longitude: assoc.branch?.longitude,
        phoneNumber: assoc.branch?.phoneNumber,
        openingTime: assoc.branch?.openingTime,
        closingTime: assoc.branch?.closingTime,
        openDays: assoc.branch?.openDays,
        onlineBookingEnabled:
          assoc.branch?.appointmentPreferences?.onlineBookingEnabled ?? false,
        logoImageUrl:
          assoc.branch?.logoImageUrl || assoc.branch?.clinic?.logoImageUrl,
      }));

      return {
        doctorId: d.id,
        doctorName:
          `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim(),
        specialization: d.specialization,
        subSpecializations: d.subSpecializations,
        languages: d.languages,
        rating: d.rating,
        ratingCount: d.ratingCount,
        isVerified: d.isVerified,
        isAvailable: d.isAvailable,
        yearsOfExperience: d.yearsOfExperience,
        profileImageUrl: d.profileImageUrl || d.user?.profileImageUrl,
        branches,
      };
    });

    return { data, total };
  }

  private async searchDoctors(
    params: SearchDto,
    branchIds: string[],
    limit: number,
    skip: number = 0,
  ) {
    const query = this.doctorRepo
      .createQueryBuilder('doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('doctor.primaryBranch', 'primaryBranch')
      .leftJoinAndSelect('primaryBranch.clinic', 'clinic')
      .addSelect(['primaryBranch.latitude', 'primaryBranch.longitude'])
      .where('doctor.isAvailable = :isAvailable', { isAvailable: true })
      // Radiologists / biologists of an imaging center or lab are not booked as doctors.
      .andWhere("(clinic.id IS NULL OR clinic.facilityType NOT IN ('RADIOLOGY', 'LABORATORY', 'PHARMACY'))");

    const searchText = params.doctorName || params.q;
    if (searchText) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('user.firstName ILIKE :text', { text: `%${searchText}%` })
            .orWhere('user.lastName ILIKE :text', { text: `%${searchText}%` })
            .orWhere('doctor.specialization ILIKE :text', {
              text: `%${searchText}%`,
            })
            .orWhere('LOWER(doctor.specialization) IN (:...textSpecs)', {
              textSpecs: textSpecialties(searchText),
            })
            .orWhere('clinic.name ILIKE :text', { text: `%${searchText}%` });
        }),
      );
    }

    // Specialty filter (catalog key or alias): the specialty and its sub-specialties.
    if (params.specialty) {
      const key = resolveSpecialty(params.specialty);
      if (key) {
        query.andWhere('LOWER(doctor.specialization) IN (:...specs)', { specs: specialtyStoredValues(key) });
      } else {
        query.andWhere('doctor.specialization ILIKE :spec', { spec: `%${params.specialty}%` });
      }
    }

    if (params.clinicType) {
      query.andWhere('clinic.facilityType = :type', {
        type: params.clinicType,
      });
    }

    if (params.wilaya) {
      // Join with branches to check wilaya if needed, or check primary branch
      query.andWhere('primaryBranch.wilaya ILIKE :wilaya', {
        wilaya: `%${params.wilaya}%`,
      });
    }

    if (branchIds.length > 0) {
      // If we have nearby branches, we could filter by them.
      // For now, let's keep it simple or join with associations.
    }

    const [results, total] = await query
      .take(limit)
      .skip(skip)
      .getManyAndCount();

    const data = results.map((d) => ({
      id: d.id,
      score: 1, // SQL doesn't give ES-style score easily without complex FTS
      doctorId: d.id,
      doctorName: `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim(),
      name: `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim(),
      specialization: d.specialization,
      clinicName: (d.primaryBranch as any)?.clinic?.name || 'Independent',
      clinicId: (d.primaryBranch as any)?.clinic?.id,
      clinicType: (d.primaryBranch as any)?.clinic?.facilityType,
      branchWilayas: d.primaryBranch?.wilaya ? [d.primaryBranch.wilaya] : [],
      primaryBranchId: d.primaryBranchId,
      isVerified: d.isVerified,
      isAvailable: d.isAvailable,
      latitude: d.primaryBranch?.latitude,
      longitude: d.primaryBranch?.longitude,
      primaryBranchSubdomain: (d.primaryBranch as any)?.clinic?.subdomain,
      logoImageUrl:
        (d.primaryBranch as any)?.clinic?.logoImageUrl ||
        d.user?.profileImageUrl,
    }));

    return { data, total };
  }

  private async searchClinics(
    params: SearchDto,
    branchIds: string[],
    limit: number,
    skip: number = 0,
  ) {
    const query = this.clinicRepo
      .createQueryBuilder('clinic')
      .where('clinic.isActive = :isActive', { isActive: true });

    const searchText = params.clinicName || params.q;
    if (searchText) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('clinic.name ILIKE :text', {
            text: `%${searchText}%`,
          }).orWhere('clinic.description ILIKE :text', {
            text: `%${searchText}%`,
          });
        }),
      );
    }

    if (params.clinicType) {
      query.andWhere('clinic.facilityType = :type', {
        type: params.clinicType,
      });
    }

    const [results, total] = await query
      .take(limit)
      .skip(skip)
      .getManyAndCount();

    const data = results.map((c) => ({
      id: c.id,
      score: 1,
      clinicId: c.id,
      clinicName: c.name,
      name: c.name,
      subdomain: c.subdomain,
      description: c.description,
      type: c.facilityType,
      services: [], // Services are on branches
      branchWilayas: [], // Would need join
      isActive: c.isActive,
    }));

    return { data, total };
  }

  /**
   * Public page of a search result. An internal facility (lab, radiology,
   * pharmacy inside a clinic / hospital) has no page of its own: it opens its
   * parent's page (the branch it sits in). Internal subdomains never leak.
   */
  private pageOf(b: any): { subdomain: string | null; branchId: string | null; isDepartment: boolean } {
    const isPublic = (sub?: string | null) => !!sub && !sub.startsWith('internal-');
    const clinic = b.clinic;
    if (!clinic?.parentClinicId) {
      return { subdomain: isPublic(clinic?.subdomain) ? clinic.subdomain : null, branchId: b.id, isDepartment: false };
    }
    const parentSub = clinic.parentClinic?.subdomain;
    return {
      subdomain: isPublic(parentSub) ? parentSub : null,
      branchId: clinic.parentBranchId ?? clinic.parentClinic?.mainBranchId ?? null,
      isDepartment: true,
    };
  }

  private async searchBranches(
    params: SearchDto,
    latitude?: number,
    longitude?: number,
    radiusKm: number = 5,
    limit: number = 20,
    skip: number = 0,
  ) {
    const query = this.branchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.clinic', 'clinic')
      .leftJoinAndSelect('clinic.parentClinic', 'parentClinic')
      .addSelect(['branch.latitude', 'branch.longitude'])
      .where('branch.isActive = :isActive', { isActive: true });

    const searchText = params.q || params.clinicName;
    if (searchText) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('clinic.name ILIKE :text', { text: `%${searchText}%` })
            .orWhere('branch.address ILIKE :text', { text: `%${searchText}%` })
            .orWhere('branch.wilaya ILIKE :text', { text: `%${searchText}%` })
            .orWhere('branch.commune ILIKE :text', { text: `%${searchText}%` });
        }),
      );
    }

    if (params.wilaya) {
      query.andWhere('branch.wilaya ILIKE :wilaya', {
        wilaya: `%${params.wilaya}%`,
      });
    }

    if (params.clinicType) {
      query.andWhere('clinic.facilityType = :type', {
        type: params.clinicType,
      });
    }

    // Haversine formula for distance (parameterized)
    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(:branchLat)) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(:branchLng)) + sin(radians(:branchLat)) * sin(radians(branch.latitude))))`;
      query
        .setParameter('branchLat', latitude)
        .setParameter('branchLng', longitude);
      query.andWhere(`${distanceSql} <= :radius`, { radius: radiusKm });
      query.addSelect(distanceSql, 'distance');
      query.orderBy('distance', 'ASC');
    }

    const [results, total] = await query
      .take(limit)
      .skip(skip)
      .getManyAndCount();

    const closedNow = await this.availability.closedFacilities([...new Set(results.map((b) => b.clinicId))]);
    const data = results.map((b) => ({
      id: b.id,
      score: 1,
      closedUntil: closedNow.has(b.clinicId) ? closedNow.get(b.clinicId) ?? 'unknown' : null,
      branchId: b.id,
      clinicId: b.clinicId,
      clinicName: b.clinic.name,
      clinicType: b.clinic.facilityType,
      // internal department → its parent's page
      clinicSubdomain: this.pageOf(b).subdomain,
      pageBranchId: this.pageOf(b).branchId,
      isDepartment: this.pageOf(b).isDepartment,
      parentName: (b.clinic as any).parentClinic?.name ?? null,
      address: b.address,
      wilaya: b.wilaya,
      commune: b.commune,
      phoneNumber: b.phoneNumber,
      phones: b.phones ?? null,
      email: b.email,
      isActive: b.isActive,
      rating: b.rating,
      ratingCount: b.ratingCount,
      openDays: b.openDays,
      closedDays: b.closedDays,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openState: closedNow.has(b.clinicId) ? false : b.openState,
      openStatus: closedNow.has(b.clinicId) ? false : b.openStatus,
      onlineBookingEnabled:
        b.appointmentPreferences?.onlineBookingEnabled ?? false,
      latitude: b.latitude,
      longitude: b.longitude,
      logoImageUrl: b.logoImageUrl || b.clinic?.logoImageUrl,
    }));

    return { data, total };
  }

  private async countBranchesByType(
    facilityType: string,
    params: SearchDto,
    latitude?: number,
    longitude?: number,
    radiusKm = 5,
  ): Promise<number> {
    const query = this.branchRepo
      .createQueryBuilder('branch')
      .leftJoin('branch.clinic', 'clinic')
      .where('branch.isActive = :isActive', { isActive: true })
      .andWhere('clinic.facilityType = :facilityType', { facilityType });

    const searchText = params.q || params.clinicName;
    if (searchText) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('clinic.name ILIKE :text', { text: `%${searchText}%` })
            .orWhere('branch.address ILIKE :text', { text: `%${searchText}%` })
            .orWhere('branch.wilaya ILIKE :text', { text: `%${searchText}%` })
            .orWhere('branch.commune ILIKE :text', { text: `%${searchText}%` });
        }),
      );
    }

    if (params.wilaya) {
      query.andWhere('branch.wilaya ILIKE :wilaya', {
        wilaya: `%${params.wilaya}%`,
      });
    }

    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(:branchLat)) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(:branchLng)) + sin(radians(:branchLat)) * sin(radians(branch.latitude))))`;
      query
        .setParameter('branchLat', latitude)
        .setParameter('branchLng', longitude);
      query.andWhere(`${distanceSql} <= :radius`, { radius: radiusKm });
    }

    return query.getCount();
  }

  private async searchPharmacies(
    params: SearchDto,
    latitude?: number,
    longitude?: number,
    radiusKm = 10,
    limit = 20,
    skip = 0,
  ) {
    const query = this.branchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.clinic', 'clinic')
      // internal pharmacies (departments) open their parent clinic's page
      .leftJoinAndSelect('clinic.parentClinic', 'parentClinic')
      .where('branch.isActive = :active', { active: true })
      .andWhere('clinic.isActive = :cActive', { cActive: true })
      .andWhere('clinic.facilityType = :fType', { fType: 'PHARMACY' });

    const searchText = params.q;
    if (searchText) {
      query.andWhere(
        '(clinic.name ILIKE :text OR branch.address ILIKE :text OR branch.wilaya ILIKE :text)',
        { text: `%${searchText}%` },
      );
    }

    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(:pharmLat)) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(:pharmLng)) + sin(radians(:pharmLat)) * sin(radians(branch.latitude))))`;
      query
        .setParameter('pharmLat', latitude)
        .setParameter('pharmLng', longitude);
      query.andWhere(`${distanceSql} <= :radius`, { radius: radiusKm });
      query.addSelect(distanceSql, 'distance');
      query.orderBy('distance', 'ASC');
    }

    const [results, total] = await query
      .take(limit)
      .skip(skip)
      .getManyAndCount();
    const isPublic = (sub?: string | null) => !!sub && !sub.startsWith('internal-');
    const data = results.map((b) => {
      const clinic: any = b.clinic;
      const own = isPublic(clinic?.subdomain);
      // A pharmacy inside a clinic (department) has no page of its own:
      // "View pharmacy" opens the parent clinic's branch page instead.
      const parentSub = clinic?.parentClinic?.subdomain;
      const page =
        own
          ? { subdomain: clinic.subdomain, branchId: b.id }
          : isPublic(parentSub) && clinic?.parentBranchId
            ? { subdomain: parentSub, branchId: clinic.parentBranchId }
            : null;
      return {
      id: b.id,
      pharmacyId: b.clinicId, // Map for backward compatibility
      branchId: b.id,
      // Public page /<subdomain>/branches/<pageBranchId>
      clinicSubdomain: page?.subdomain ?? null,
      pageBranchId: page?.branchId ?? null,
      isDepartment: !!clinic?.parentClinicId,
      type: 'pharmacy',
      name: b.clinic.name,
      address: b.address,
      wilaya: b.wilaya,
      commune: b.commune,
      phoneNumber: b.phoneNumber,
      phones: b.phones ?? null,
      isVerified: b.clinic.isVerified,
      latitude: b.latitude,
      longitude: b.longitude,
      logoImageUrl: b.logoImageUrl || b.clinic.logoImageUrl,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openDays: b.openDays,
      };
    });

    return { data, total };
  }

  private async searchLaboratories(
    params: SearchDto,
    latitude?: number,
    longitude?: number,
    radiusKm = 10,
    limit = 20,
    skip = 0,
  ) {
    const query = this.branchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.clinic', 'clinic')
      .leftJoinAndSelect('clinic.parentClinic', 'parentClinic')
      .where('branch.isActive = :active', { active: true })
      .andWhere('clinic.isActive = :cActive', { cActive: true })
      .andWhere('clinic.facilityType = :fType', { fType: 'LABORATORY' });

    const searchText = params.q;
    if (searchText) {
      query.andWhere(
        '(clinic.name ILIKE :text OR branch.address ILIKE :text OR branch.wilaya ILIKE :text)',
        { text: `%${searchText}%` },
      );
    }

    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(:labLat)) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(:labLng)) + sin(radians(:labLat)) * sin(radians(branch.latitude))))`;
      query.setParameter('labLat', latitude).setParameter('labLng', longitude);
      query.andWhere(`${distanceSql} <= :radius`, { radius: radiusKm });
      query.addSelect(distanceSql, 'distance');
      query.orderBy('distance', 'ASC');
    }

    const [results, total] = await query
      .take(limit)
      .skip(skip)
      .getManyAndCount();
    const data = results.map((b) => ({
      id: b.id,
      labId: b.clinicId, // Map for backward compatibility
      branchId: b.id,
      // Public page /<clinicSubdomain>/branches/<pageBranchId>: always the lab's own page (its tests
      // and prices); an internal lab uses its parent's public address in the URL.
      clinicSubdomain: this.pageOf(b).subdomain,
      pageBranchId: b.id,
      isDepartment: this.pageOf(b).isDepartment,
      parentName: (b.clinic as any).parentClinic?.name ?? null,
      type: 'laboratory',
      name: b.clinic.name,
      accreditation: b.clinic.facilityConfig?.accreditation || null,
      address: b.address,
      wilaya: b.wilaya,
      commune: b.commune,
      phoneNumber: b.phoneNumber,
      phones: b.phones ?? null,
      isVerified: b.clinic.isVerified,
      latitude: b.latitude,
      longitude: b.longitude,
      logoImageUrl: b.clinic.logoImageUrl,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openDays: b.openDays,
    }));

    return { data, total };
  }

  /**
   * Search pharmacy medication stock across ALL pharmacies.
   * Input sanitization: max 20 medication names, max 100 chars each.
   */
  async searchPharmacyByMedications(
    medicationNames: string[],
    latitude?: number,
    longitude?: number,
    radiusKm: number = 50,
  ) {
    // Sanitize input
    const sanitized = medicationNames
      .map((n) => n.trim().substring(0, 100))
      .filter((n) => n.length >= 2)
      .slice(0, 20);

    if (sanitized.length === 0) return [];

    const query = this.stockRepo
      .createQueryBuilder('stock')
      .leftJoinAndSelect('stock.clinic', 'clinic')
      .leftJoinAndSelect('stock.branch', 'branch')
      .leftJoinAndSelect('stock.medication', 'medication')
      .where('stock.status = :status', { status: stock_status.IN_STOCK })
      .andWhere('clinic.isActive = :active', { active: true })
      .andWhere('clinic.facilityType = :fType', { fType: 'PHARMACY' });

    // Build medication name matching (OR across all names)
    const nameConditions = sanitized.map((_, i) => {
      return `(stock.customMedicationName ILIKE :med${i} OR medication.nom_de_marque ILIKE :med${i} OR medication.dci ILIKE :med${i})`;
    });
    const params: Record<string, string> = {};
    sanitized.forEach((name, i) => {
      params[`med${i}`] = `%${name}%`;
    });
    query.andWhere(`(${nameConditions.join(' OR ')})`, params);

    // Geo filter (parameterized)
    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(:stockLat)) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(:stockLng)) + sin(radians(:stockLat)) * sin(radians(branch.latitude))))`;
      query
        .setParameter('stockLat', latitude)
        .setParameter('stockLng', longitude);
      query.andWhere(`${distanceSql} <= :stockRadius`, {
        stockRadius: radiusKm,
      });
      query.addSelect(distanceSql, 'distance');
      query.orderBy('distance', 'ASC');
    }

    query.limit(100); // Cap total stock rows

    const results = await query.getMany();

    // Group by clinic (pharmacy facility)
    const pharmacyMap = new Map<string, any>();
    for (const stock of results) {
      const pid = stock.clinicId;
      if (!pharmacyMap.has(pid)) {
        pharmacyMap.set(pid, {
          id: stock.clinic.id,
          name: stock.clinic.name,
          address: stock.branch?.address,
          wilaya: stock.branch?.wilaya,
          commune: stock.branch?.commune,
          phoneNumber: stock.branch?.phoneNumber,
          latitude: stock.branch?.latitude,
          longitude: stock.branch?.longitude,
          logoImageUrl: stock.branch?.logoImageUrl || stock.clinic.logoImageUrl,
          isVerified: stock.clinic.isVerified,
          openingTime: stock.branch?.openingTime,
          closingTime: stock.branch?.closingTime,
          openDays: stock.branch?.openDays,
          matchedMedications: [],
        });
      }
      pharmacyMap.get(pid).matchedMedications.push({
        name:
          stock.customMedicationName ||
          stock.medication?.nom_de_marque ||
          'Unknown',
        dci: stock.medication?.dci || null,
        dosage: stock.dosage,
        quantity: stock.quantity,
        status: stock.status,
      });
    }

    return Array.from(pharmacyMap.values());
  }
}

/** Stored specialization values matching a free-text query (a sentinel keeps IN() valid). */
function textSpecialties(text: string): string[] {
  const keys = matchSpecialtyKeys(text);
  const vals = keys.flatMap((k) => specialtyStoredValues(k));
  return vals.length ? Array.from(new Set(vals)) : ['__none__'];
}
