import { isOpenNow } from 'src/common/utils/open-now';
import { facilityBasePath } from 'src/common/utils/facility-page';
import { AvailabilityService } from 'src/working_hours/availability.service';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ClinicBranchRepository } from './clinic_branch.repository';
import {
  PublicBranchProfileDto,
  PublicBranchClinicDto,
  PublicSiblingBranchDto,
  PublicBranchDoctorDto,
  PublicPharmacyInfoDto,
  PublicDepartmentDto,
} from './dto/public-branch.dto';
import { ClinicBranchEntity } from './entity/clinic_branch.entity';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { RatingRepository } from '../rating/rating.repository';

@Injectable()
export class ClinicBranchService {
  constructor(
    private readonly repo: ClinicBranchRepository,
    private readonly ratingRepository: RatingRepository,
    private readonly dataSource: DataSource,
    private readonly availability: AvailabilityService,
  ) {}

  /** Closed today (vacation, holiday, suspension)? Shown as a banner on the public page. */
  private async publicClosure(clinicId: string, branchId: string | null) {
    const a = await this.availability.closure({ clinicId, branchId });
    if (!a.closed) return null;
    return { reason: a.reason, until: a.until ?? null, kind: a.kind ?? null, note: a.note ?? null };
  }

  /** Public pharmacy services (delivery, Chifa, prescription requests). */
  private async pharmacyInfo(clinicId: string, facilityType?: string): Promise<PublicPharmacyInfoDto | null> {
    if (facilityType !== 'PHARMACY') return null;
    const [s] = await this.dataSource.query(
      `SELECT accepts_rx_requests, delivery_enabled, delivery_radius_km, delivery_fee, chifa_enabled
         FROM pharmacy_settings WHERE clinic_id = $1`,
      [clinicId],
    );
    return {
      acceptsRequests: s ? !!s.accepts_rx_requests : true,
      deliveryEnabled: !!s?.delivery_enabled,
      deliveryRadiusKm: s?.delivery_enabled ? Number(s.delivery_radius_km) : null,
      deliveryFee: s?.delivery_enabled ? Number(s.delivery_fee) : null,
      chifaEnabled: !!s?.chifa_enabled,
    };
  }

  /**
   * Public branch portfolio — no auth required.
   * Returns branch data + sibling branches + assigned doctors.
   * Sensitive fields (owner, internal config, financials) are excluded. The position is
   * public (it is already shown on the search map).
   */
  async getPublicBranchProfile(
    branchId: string,
  ): Promise<PublicBranchProfileDto> {
    const branch = await this.repo.findPublicBranchById(branchId);
    if (!branch) throw new NotFoundException('Branch not found');

    const [siblings, associations] = await Promise.all([
      this.repo.findSiblingBranches(branch.clinicId, branchId),
      this.repo.findActiveDoctorsByBranchId(branchId),
    ]);

    const reviews = await this.ratingRepository.findByBranch(branchId);
    const closure = await this.publicClosure(branch.clinicId, branch.id);

    return {
      id: branch.id,
      closure,
      address: branch.address,
      wilaya: branch.wilaya ?? null,
      logoImageUrl: branch.logoImageUrl ?? null,
      bannerImageUrl: branch.bannerImageUrl ?? null,
      services: branch.services ?? null,
      commune: branch.commune ?? null,
      phoneNumber: branch.phoneNumber ?? null,
      phones: branch.phones ?? null,
      email: branch.email ?? null,
      rating: branch.rating,
      ratingCount: branch.ratingCount,
      isMainBranch: branch.isMainBranch,
      openingTime: branch.openingTime,
      closingTime: branch.closingTime,
      openDays: branch.openDays ?? null,
      closedDays: branch.closedDays ?? null,
      openState: closure ? false : branch.openState,
      openNow: !closure && isOpenNow(branch),
      appointmentPreferences: branch.appointmentPreferences ?? null,
      schedulingMode: branch.schedulingMode ?? 'PER_DOCTOR',
      queue: {
        onlineJoinEnabled: branch.branchQueueSettings?.onlineJoinEnabled !== false,
        maxQueueSize: branch.branchQueueSettings?.maxQueueSize ?? null,
      },
      acceptedInsurance: branch.acceptedInsurance ?? [],
      clinic: this.mapClinic(branch),
      latitude: branch.latitude != null ? Number(branch.latitude) : null,
      longitude: branch.longitude != null ? Number(branch.longitude) : null,
      pharmacy: await this.pharmacyInfo(branch.clinicId, (branch.clinic as any)?.facilityType),
      ...(await this.hierarchy(branch.clinicId, (branch.clinic as any)?.parentClinicId)),
      faqs: branch.faqs ?? [],
      avgTime: branch.appointmentDuration ?? null,
      siblingBranches: siblings.map(this.mapSiblingBranch),
      doctors: associations.map((a: any) => this.mapDoctor(a)),
      reviews: reviews.map((r: any) => ({
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        user: {
          name: r.user
            ? (r.user.name ?? `${r.user.firstName} ${r.user.lastName}`)
            : '',
          profileImageUrl: r.user?.profileImageUrl ?? '',
        },
      })),
    };
  }

  /**
   * Internal departments of a facility and, for a department, its parent.
   * Public data only: names, types and the parent's address on Shiffa.
   */
  private async hierarchy(clinicId: string, parentClinicId?: string | null) {
    const ds = this.dataSource;
    // What each department is, when it is open and a taste of what it does (its card on the page).
    const rows: any[] = await ds.query(
      `SELECT c.id, c.name, c.facility_type::text AS "facilityType",
              COALESCE(c."bannerImageUrl", c."logoImageUrl", b."bannerImageUrl", b."logoImageUrl") AS image,
              b.address, b.commune, b."phoneNumber", b."openingTime", b."closingTime", b."openDays", b."openState", b."openStatus",
              o.n AS "offerCount", o.sample AS offers
         FROM clinic c
         LEFT JOIN LATERAL (
           SELECT * FROM clinic_branch x WHERE x.clinic_id = c.id AND x."isActive" ORDER BY x."isMainBranch" DESC LIMIT 1
         ) b ON true
         LEFT JOIN LATERAL (
           SELECT count(*)::int AS n, to_json((array_agg(to_json(q) ORDER BY q.price IS NULL, q."nameFr"))[1:3]) AS sample
             FROM (
               SELECT e.name AS "nameFr", NULL::text AS "nameEn", NULL::text AS "nameAr", NULLIF(e.price, 0)::float AS price
                 FROM radiology_exam e WHERE e.clinic_id = c.id AND e.is_active
               UNION ALL
               SELECT COALESCE(p.name_fr, t.name_fr), COALESCE(p.name_en, t.name_en), COALESCE(p.name_ar, t.name_ar), NULLIF(i.price, 0)::float
                 FROM lab_catalog_item i LEFT JOIN lab_panel p ON p.id = i.panel_id LEFT JOIN lab_test t ON t.id = i.test_id
                WHERE i.clinic_id = c.id AND i.active
             ) q
         ) o ON true
        WHERE c.parent_clinic_id = $1 AND c."isActive" IS NOT FALSE ORDER BY c.name`,
      [clinicId],
    );
    const departments: PublicDepartmentDto[] = rows.map(({ openState, openStatus, ...d }) => ({
      ...d,
      address: d.address === 'Internal Department' ? null : d.address,
      offers: d.offers ?? [],
      openNow: isOpenNow({ ...d, openState, openStatus }),
    }));
    let parent = null;
    if (parentClinicId) {
      const [p] = await ds.query(
        `SELECT id, name, subdomain, "logoImageUrl", facility_type AS "facilityType" FROM clinic WHERE id = $1`,
        [parentClinicId],
      );
      parent = p
        ? { id: p.id, name: p.name, subdomain: p.subdomain, path: facilityBasePath(p.subdomain), logoImageUrl: p.logoImageUrl ?? null, facilityType: p.facilityType }
        : null;
    }
    return { departments, parent };
  }

  /**
   * Public page of an internal department, reached under its parent's address
   * (/<parentSubdomain>/departments/<id>). The department must belong to that parent.
   */
  async getPublicDepartmentProfile(parentSubdomain: string, departmentId: string): Promise<PublicBranchProfileDto> {
    const parent = await this.repo.findClinicBySubdomain(parentSubdomain);
    if (!parent) throw new NotFoundException('Clinic not found');
    const ds = this.dataSource;
    const [dept] = await ds.query(
      `SELECT subdomain FROM clinic WHERE id = $1 AND parent_clinic_id = $2 AND "isActive" IS NOT FALSE`,
      [departmentId, parent.id],
    );
    if (!dept) throw new NotFoundException('Department not found');
    return this.getPublicClinicProfile(dept.subdomain);
  }

  /**
   * Public clinic portfolio by subdomain — no auth required.
   * Returns clinic data + all branches + all doctors from those branches.
   */
  async getPublicClinicProfile(
    subdomain: string,
  ): Promise<PublicBranchProfileDto> {
    const clinic = await this.repo.findClinicBySubdomain(subdomain);
    if (!clinic) throw new NotFoundException('Clinic not found');

    const branches = await this.repo.findActiveByClinicId(clinic.id);
    const mainBranch = branches.find((b) => b.isMainBranch) ?? branches[0];

    const branchIds = branches.map((b) => b.id);
    const associations =
      await this.repo.findActiveDoctorsByBranchIds(branchIds);

    const seenDoctorIds = new Set<string>();
    const doctors: PublicBranchDoctorDto[] = [];
    for (const assoc of associations) {
      if (assoc.doctor && !seenDoctorIds.has(assoc.doctor.id)) {
        seenDoctorIds.add(assoc.doctor.id);
        doctors.push(this.mapDoctor(assoc));
      }
    }

    const reviews = mainBranch
      ? await this.ratingRepository.findByBranch(mainBranch.id)
      : [];

    const closure = await this.publicClosure(clinic.id, mainBranch?.id ?? null);
    return {
      closure,
      id: mainBranch ? mainBranch.id : clinic.id,
      address: mainBranch?.address ?? '',
      wilaya: mainBranch?.wilaya ?? null,
      commune: mainBranch?.commune ?? null,
      phoneNumber: mainBranch?.phoneNumber ?? null,
      phones: mainBranch?.phones ?? null,
      email: mainBranch?.email ?? null,
      rating: mainBranch ? mainBranch.rating : 0,
      ratingCount: mainBranch ? mainBranch.ratingCount : 0,
      isMainBranch: true,
      openingTime: mainBranch?.openingTime ?? '08:00',
      closingTime: mainBranch?.closingTime ?? '17:00',
      openDays: mainBranch?.openDays ?? null,
      closedDays: mainBranch?.closedDays ?? null,
      openState: closure ? false : (mainBranch?.openState ?? false),
      openNow: !closure && !!mainBranch && isOpenNow(mainBranch),
      schedulingMode: mainBranch?.schedulingMode ?? 'PER_DOCTOR',
      queue: {
        onlineJoinEnabled: mainBranch?.branchQueueSettings?.onlineJoinEnabled !== false,
        maxQueueSize: mainBranch?.branchQueueSettings?.maxQueueSize ?? null,
      },
      acceptedInsurance: mainBranch?.acceptedInsurance ?? [],
      logoImageUrl: clinic.logoImageUrl ?? mainBranch?.logoImageUrl ?? null,
      bannerImageUrl:
        clinic.bannerImageUrl ?? mainBranch?.bannerImageUrl ?? null,
      services: mainBranch?.services ?? null,
      appointmentPreferences: mainBranch?.appointmentPreferences ?? null,
      clinic: {
        id: clinic.id,
        name: clinic.name,
        description: clinic.description,
        type: clinic.type,
        logoImageUrl: clinic.logoImageUrl ?? null,
        bannerImageUrl: clinic.bannerImageUrl ?? null,
        faqs: clinic.faqs ?? [],
        biography: clinic.biography ?? null,
        isVerified: clinic.isVerified,
        subdomain: clinic.subdomain,
        facilityType: (clinic as any).facilityType,
      },
      pharmacy: await this.pharmacyInfo(clinic.id, (clinic as any).facilityType),
      ...(await this.hierarchy(clinic.id, (clinic as any).parentClinicId)),
      latitude: mainBranch?.latitude != null ? Number(mainBranch.latitude) : null,
      longitude: mainBranch?.longitude != null ? Number(mainBranch.longitude) : null,
      siblingBranches: branches.map(this.mapSiblingBranch),
      doctors,
      reviews: reviews.map((r: any) => ({
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        user: {
          name: r.user
            ? (r.user.name ?? `${r.user.firstName} ${r.user.lastName}`)
            : '',
          profileImageUrl: r.user?.profileImageUrl ?? '',
        },
      })),
      faqs:
        clinic.faqs && Array.isArray(clinic.faqs) && clinic.faqs.length > 0
          ? clinic.faqs
          : (mainBranch?.faqs ?? []),
      avgTime: mainBranch?.appointmentDuration ?? null,
    };
  }

  private mapClinic(branch: ClinicBranchEntity): PublicBranchClinicDto {
    const c = branch.clinic;
    return {
      id: c.id,
      name: c.name,
      description: c.description,
      type: c.type,
      logoImageUrl: c.logoImageUrl ?? null,
      bannerImageUrl: c.bannerImageUrl ?? null,
      faqs: c.faqs ?? [],
      biography: c.biography ?? null,
      isVerified: c.isVerified,
      subdomain: c.subdomain,
      facilityType: (c as any).facilityType,
    };
  }

  private mapSiblingBranch(b: ClinicBranchEntity): PublicSiblingBranchDto {
    return {
      id: b.id,
      address: b.address,
      wilaya: b.wilaya ?? null,
      commune: b.commune ?? null,
      phoneNumber: b.phoneNumber ?? null,
      phones: b.phones ?? null,
      email: b.email ?? null,
      rating: b.rating,
      ratingCount: b.ratingCount,
      isMainBranch: b.isMainBranch,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openDays: b.openDays ?? null,
      openState: b.openState,
      openNow: isOpenNow(b),
      appointmentPreferences: b.appointmentPreferences ?? null,
    };
  }

  private mapDoctor(
    assoc: DoctorBranchAssociationEntity,
  ): PublicBranchDoctorDto {
    const d = assoc.doctor;
    const u = d?.user;
    return {
      id: d.id,
      fullName: u ? `${u.firstName} ${u.lastName}` : '',
      specialization: d.specialization,
      subSpecializations: d.subSpecializations ?? [],
      rating: d.rating,
      ratingCount: d.ratingCount,
      isVerified: d.isVerified,
      isAvailable: d.isAvailable,
      yearsOfExperience: d.yearsOfExperience ?? null,
      profileImageUrl: d.profileImageUrl ?? null,
      associationType: assoc.associationType,
      consultationFee: assoc.consultationFee
        ? Number(assoc.consultationFee)
        : null,
      availability: d.availabilities ?? [],
    };
  }
  async rateBranch(
    branchId: string,
    userId: string,
    rating: number,
    comment?: string,
  ) {
    return this.repo.rateBranch(branchId, userId, rating, comment);
  }
}
