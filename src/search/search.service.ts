import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets } from 'typeorm';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { PharmacyEntity } from 'src/pharmacy/entity/pharmacy.entity';
import { PharmacyBranchEntity } from 'src/pharmacy/entity/pharmacy_branch.entity';
import { LaboratoryEntity } from 'src/laboratory/entity/laboratory.entity';
import { LaboratoryBranchEntity } from 'src/laboratory/entity/laboratory_branch.entity';
import { PharmacyMedicationStockEntity } from 'src/pharmacy/entity/pharmacy_medication_stock.entity';
import { stock_status } from 'src/common/enum/all.enum';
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
    @InjectRepository(PharmacyEntity)
    private readonly pharmacyRepo: Repository<PharmacyEntity>,
    @InjectRepository(PharmacyBranchEntity)
    private readonly pharmacyBranchRepo: Repository<PharmacyBranchEntity>,
    @InjectRepository(LaboratoryEntity)
    private readonly labRepo: Repository<LaboratoryEntity>,
    @InjectRepository(LaboratoryBranchEntity)
    private readonly labBranchRepo: Repository<LaboratoryBranchEntity>,
    @InjectRepository(PharmacyMedicationStockEntity)
    private readonly stockRepo: Repository<PharmacyMedicationStockEntity>,
  ) {}

  async search(params: SearchDto) {
    const limit = params.limit ? Number(params.limit) : 20;
    const latitude =
      params.latitude !== undefined ? Number(params.latitude) : undefined;
    const longitude =
      params.longitude !== undefined ? Number(params.longitude) : undefined;
    const radiusKm = params.radiusKm ? Number(params.radiusKm) : 5;

    // 1. Search Branches (with Geo if provided)
    const branchResults = await this.searchBranches(
      params,
      latitude,
      longitude,
      radiusKm,
      limit,
    );
    const nearbyBranchIds = branchResults.map((b) => b.branchId);

    // 2. Search Doctors
    const doctors = await this.searchDoctors(params, nearbyBranchIds, limit);

    // 3. Search Clinics
    const clinics = await this.searchClinics(params, nearbyBranchIds, limit);

    // 4. Search Pharmacies
    const pharmacies = await this.searchPharmacies(
      params,
      latitude,
      longitude,
      radiusKm,
      limit,
    );

    // 5. Search Laboratories
    const laboratories = await this.searchLaboratories(
      params,
      latitude,
      longitude,
      radiusKm,
      limit,
    );

    return {
      doctors,
      clinics,
      branches: branchResults,
      pharmacies,
      laboratories,
      nearbyBranchIds,
    };
  }

  async searchDoctorsOnly(params: SearchDoctorsDto) {
    const limit = params.limit ? Number(params.limit) : 20;
    const latitude =
      params.latitude !== undefined ? Number(params.latitude) : undefined;
    const longitude =
      params.longitude !== undefined ? Number(params.longitude) : undefined;
    const radiusKm = params.radiusKm ? Number(params.radiusKm) : undefined;

    const query = this.doctorRepo
      .createQueryBuilder('doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('doctor.primaryBranch', 'primaryBranch')
      .leftJoinAndSelect('primaryBranch.clinic', 'clinic')
      .addSelect(['primaryBranch.latitude', 'primaryBranch.longitude'])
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
            .orWhere('clinic.name ILIKE :text', { text: `%${searchText}%` });
        }),
      );
    }

    // Exact specialization filter
    if (params.specialization) {
      query.andWhere('doctor.specialization ILIKE :spec', {
        spec: `%${params.specialization}%`,
      });
    }

    if (params.clinicName) {
      query.andWhere('clinic.name ILIKE :clinicName', {
        clinicName: `%${params.clinicName}%`,
      });
    }

    if (params.clinicType) {
      query.andWhere('clinic.type = :type', { type: params.clinicType });
    }

    if (params.wilaya) {
      query.andWhere('primaryBranch.wilaya ILIKE :wilaya', {
        wilaya: `%${params.wilaya}%`,
      });
    }

    // Geo-proximity filter using Haversine on the doctor's primary branch
    if (
      latitude !== undefined &&
      longitude !== undefined &&
      radiusKm !== undefined
    ) {
      const distanceSql = `(6371 * acos(cos(radians(:docLat)) * cos(radians("primaryBranch".latitude)) * cos(radians("primaryBranch".longitude) - radians(:docLng)) + sin(radians(:docLat)) * sin(radians("primaryBranch".latitude))))`;
      query.setParameter('docLat', latitude).setParameter('docLng', longitude);
      query.andWhere(`${distanceSql} <= :docRadius`, { docRadius: radiusKm });
      query.addSelect(distanceSql, 'distance');
      query.orderBy('distance', 'ASC');
    }

    const results = await query.take(limit).getMany();

    return results.map((d) => ({
      id: d.id,
      doctorId: d.id,
      doctorName: `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim(),
      name: `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim(),
      specialization: d.specialization,
      clinicName: (d.primaryBranch as any)?.clinic?.name || 'Independent',
      clinicType: (d.primaryBranch as any)?.clinic?.type,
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
  }

  private async searchDoctors(
    params: SearchDto,
    branchIds: string[],
    limit: number,
  ) {
    const query = this.doctorRepo
      .createQueryBuilder('doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('doctor.primaryBranch', 'primaryBranch')
      .leftJoinAndSelect('primaryBranch.clinic', 'clinic')
      .addSelect(['primaryBranch.latitude', 'primaryBranch.longitude'])
      .where('doctor.isAvailable = :isAvailable', { isAvailable: true });

    const searchText = params.doctorName || params.q;
    if (searchText) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('user.firstName ILIKE :text', { text: `%${searchText}%` })
            .orWhere('user.lastName ILIKE :text', { text: `%${searchText}%` })
            .orWhere('doctor.specialization ILIKE :text', {
              text: `%${searchText}%`,
            })
            .orWhere('clinic.name ILIKE :text', { text: `%${searchText}%` });
        }),
      );
    }

    if (params.clinicType) {
      query.andWhere('clinic.type = :type', { type: params.clinicType });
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

    const results = await query.take(limit).getMany();

    return results.map((d) => ({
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
      isVerified: d.isVerified,
      isAvailable: d.isAvailable,
      latitude: d.primaryBranch?.latitude,
      longitude: d.primaryBranch?.longitude,
      primaryBranchSubdomain: (d.primaryBranch as any)?.clinic?.subdomain,
      logoImageUrl:
        (d.primaryBranch as any)?.clinic?.logoImageUrl ||
        d.user?.profileImageUrl,
    }));
  }

  private async searchClinics(
    params: SearchDto,
    branchIds: string[],
    limit: number,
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
      query.andWhere('clinic.type = :type', { type: params.clinicType });
    }

    const results = await query.take(limit).getMany();

    return results.map((c) => ({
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
    limit: number = 20,
  ) {
    const query = this.branchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.clinic', 'clinic')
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
      query.andWhere('clinic.type = :type', { type: params.clinicType });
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

    const results = await query.take(limit).getMany();

    return results.map((b) => ({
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
      onlineBookingEnabled:
        b.appointmentPreferences?.onlineBookingEnabled ?? false,
      latitude: b.latitude,
      longitude: b.longitude,
      logoImageUrl: b.logoImageUrl || b.clinic?.logoImageUrl,
    }));
  }

  private async searchPharmacies(
    params: SearchDto,
    latitude?: number,
    longitude?: number,
    radiusKm = 10,
    limit = 20,
  ) {
    const query = this.pharmacyBranchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.pharmacy', 'pharmacy')
      .where('branch.isActive = :active', { active: true })
      .andWhere('pharmacy.isActive = :pActive', { pActive: true });

    const searchText = params.q;
    if (searchText) {
      query.andWhere(
        '(pharmacy.name ILIKE :text OR branch.address ILIKE :text OR branch.wilaya ILIKE :text)',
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

    const results = await query.take(limit).getMany();
    return results.map((b) => ({
      id: b.id,
      pharmacyId: b.pharmacyId,
      branchId: b.id,
      type: 'pharmacy',
      name: b.pharmacy.name,
      address: b.address,
      wilaya: b.wilaya,
      commune: b.commune,
      phoneNumber: b.phoneNumber,
      isVerified: b.pharmacy.isVerified,
      latitude: b.latitude,
      longitude: b.longitude,
      logoImageUrl: b.logoImageUrl || b.pharmacy.logoImageUrl,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openDays: b.openDays,
    }));
  }

  private async searchLaboratories(
    params: SearchDto,
    latitude?: number,
    longitude?: number,
    radiusKm = 10,
    limit = 20,
  ) {
    const query = this.labBranchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.laboratory', 'lab')
      .where('branch.isActive = :active', { active: true })
      .andWhere('lab.isActive = :lActive', { lActive: true });

    const searchText = params.q;
    if (searchText) {
      query.andWhere(
        '(lab.name ILIKE :text OR branch.address ILIKE :text OR branch.wilaya ILIKE :text)',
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

    const results = await query.take(limit).getMany();
    return results.map((b) => ({
      id: b.id,
      labId: b.laboratoryId,
      branchId: b.id,
      type: 'laboratory',
      name: b.laboratory.name,
      accreditation: b.laboratory.accreditation,
      address: b.address,
      wilaya: b.wilaya,
      commune: b.commune,
      phoneNumber: b.phoneNumber,
      isVerified: b.laboratory.isVerified,
      latitude: b.latitude,
      longitude: b.longitude,
      logoImageUrl: b.laboratory.logoImageUrl,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openDays: b.openDays,
    }));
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
      .leftJoinAndSelect('stock.pharmacy', 'pharmacy')
      .leftJoinAndSelect('stock.branch', 'branch')
      .leftJoinAndSelect('stock.medication', 'medication')
      .where('stock.status = :status', { status: stock_status.IN_STOCK })
      .andWhere('pharmacy.isActive = :active', { active: true })
      .andWhere('branch.isActive = :bActive', { bActive: true });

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

    // Group by pharmacy
    const pharmacyMap = new Map<string, any>();
    for (const stock of results) {
      const pid = stock.pharmacyId;
      if (!pharmacyMap.has(pid)) {
        pharmacyMap.set(pid, {
          id: stock.pharmacy.id,
          name: stock.pharmacy.name,
          address: stock.branch.address,
          wilaya: stock.branch.wilaya,
          commune: stock.branch.commune,
          phoneNumber: stock.branch.phoneNumber,
          latitude: stock.branch.latitude,
          longitude: stock.branch.longitude,
          logoImageUrl:
            stock.branch.logoImageUrl || stock.pharmacy.logoImageUrl,
          isVerified: stock.pharmacy.isVerified,
          openingTime: stock.branch.openingTime,
          closingTime: stock.branch.closingTime,
          openDays: stock.branch.openDays,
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
