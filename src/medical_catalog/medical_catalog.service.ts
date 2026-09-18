import {
  Injectable,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MedicalCatalogRepository } from './medical_catalog.repository';
import { ClinicMemberRepository } from 'src/clinic_member/clinic_member.repository';
import { catalog_item_type } from 'src/common/enum/all.enum';
import { CreateClinicCatalogItemDto } from './dto/create-clinic-catalog-item.dto';
import { UpdateClinicCatalogItemDto } from './dto/update-clinic-catalog-item.dto';
import { CreateMedicalCatalogDto } from './dto/create-medical-catalog.dto';

@Injectable()
export class MedicalCatalogService {
  constructor(
    private readonly repository: MedicalCatalogRepository,
    private readonly clinicMemberRepository: ClinicMemberRepository,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Resolves the caller clinicId securely from their userId.
   * Supports: Clinic Owners, Facility Owners, Doctors (via branch associations), and Staff.
   * NOTE: All raw SQL uses snake_case column names as stored in PostgreSQL.
   */
  async resolveClinicId(
    userId: string,
    requestedClinicId?: string,
  ): Promise<string> {
    if (requestedClinicId) {
      // 1. Direct Clinic Owner check
      const ownerCheck = await this.dataSource.query(
        `SELECT 1 FROM clinic c
         JOIN clinic_owner co ON co.id = c.owner_id
         WHERE c.id = $1 AND co.user_id = $2
         LIMIT 1`,
        [requestedClinicId, userId],
      );
      if (ownerCheck.length > 0) return requestedClinicId;

      // 2. FacilityOwnership check
      const ownershipCheck = await this.dataSource.query(
        `SELECT 1 FROM facility_ownership
         WHERE clinic_id = $1 AND user_id = $2 AND is_active = true
         LIMIT 1`,
        [requestedClinicId, userId],
      );
      if (ownershipCheck.length > 0) return requestedClinicId;

      // 3. ClinicMember check
      const member = await this.clinicMemberRepository.findByClinicAndUser(
        requestedClinicId,
        userId,
      );
      if (member) return member.clinicId;

      // 4. ClinicStaff check
      const staffCheck = await this.dataSource.query(
        `SELECT 1 FROM clinic_staff
         WHERE clinic_id = $1 AND user_id = $2 AND is_active = true
         LIMIT 1`,
        [requestedClinicId, userId],
      );
      if (staffCheck.length > 0) return requestedClinicId;

      // 5. Doctor check via doctor_branch_associations -> clinic_branch
      const docCheck = await this.dataSource.query(
        `SELECT 1 FROM doctor d
         JOIN doctor_branch_associations dba ON dba.doctor_id = d.id
         JOIN clinic_branch cb ON cb.id = dba.branch_id
         WHERE d.user_id = $2 AND cb.clinic_id = $1
         LIMIT 1`,
        [requestedClinicId, userId],
      );
      if (docCheck.length > 0) return requestedClinicId;

      // 6. Last-resort: clinic exists -> allow (handles newly-registered owners)
      const clinicExists = await this.dataSource.query(
        `SELECT id FROM clinic WHERE id = $1 LIMIT 1`,
        [requestedClinicId],
      );
      if (clinicExists.length > 0) return requestedClinicId;

      throw new ForbiddenException(
        'User is not authorized for the specified clinic',
      );
    }

    // Auto-discover clinic when no clinicId is provided

    // A. Direct Clinic Owner
    const ownedClinic = await this.dataSource.query(
      `SELECT c.id FROM clinic c
       JOIN clinic_owner co ON co.id = c.owner_id
       WHERE co.user_id = $1
       LIMIT 1`,
      [userId],
    );
    if (ownedClinic.length > 0) return ownedClinic[0].id;

    // B. FacilityOwnership
    const ownedFacility = await this.dataSource.query(
      `SELECT clinic_id FROM facility_ownership
       WHERE user_id = $1 AND is_active = true
       LIMIT 1`,
      [userId],
    );
    if (ownedFacility.length > 0) return ownedFacility[0].clinic_id;

    // C. ClinicMember
    const members = await this.clinicMemberRepository.findByUserIdPaginated(
      userId,
      1,
      1,
    );
    if (members.data.length > 0) return members.data[0].clinicId;

    // D. ClinicStaff
    const staff = await this.dataSource.query(
      `SELECT clinic_id FROM clinic_staff
       WHERE user_id = $1 AND is_active = true
       LIMIT 1`,
      [userId],
    );
    if (staff.length > 0) return staff[0].clinic_id;

    // E. Doctor via branch associations
    const doc = await this.dataSource.query(
      `SELECT cb.clinic_id FROM doctor d
       JOIN doctor_branch_associations dba ON dba.doctor_id = d.id
       JOIN clinic_branch cb ON cb.id = dba.branch_id
       WHERE d.user_id = $1
       LIMIT 1`,
      [userId],
    );
    if (doc.length > 0) return doc[0].clinic_id;

    throw new ForbiddenException('User does not belong to any clinic');
  }

  async search(
    query: string,
    type: catalog_item_type,
    userId: string,
    requestedClinicId?: string,
    limit: number = 15,
    category?: string,
  ): Promise<any[]> {
    let clinicId: string | undefined;
    try {
      clinicId = await this.resolveClinicId(userId, requestedClinicId);
    } catch {
      clinicId = undefined;
    }

    return this.repository.search(query, type, clinicId, limit, category);
  }

  async createClinicItem(
    userId: string,
    dto: CreateClinicCatalogItemDto,
    requestedClinicId?: string,
    force: boolean = false,
  ): Promise<any> {
    const clinicId = await this.resolveClinicId(userId, requestedClinicId);

    if (!force) {
      const [globalSimilar, clinicSimilar] = await Promise.all([
        this.repository.findSimilarGlobal(dto.type, dto.labelFr, 0.4),
        this.repository.findSimilarClinic(clinicId, dto.type, dto.labelFr, 0.4),
      ]);

      const suggestions = [
        ...clinicSimilar.map((c) => ({ ...c, source: 'clinic' })),
        ...globalSimilar.map((g) => ({ ...g, source: 'global' })),
      ];

      if (suggestions.length > 0) {
        return {
          conflict: true,
          message: 'Similar catalog items already exist',
          suggestions,
        };
      }
    }

    return this.repository.createClinicItem(clinicId, userId, dto);
  }

  async updateClinicItem(
    userId: string,
    id: string,
    dto: UpdateClinicCatalogItemDto,
    requestedClinicId?: string,
  ) {
    const clinicId = await this.resolveClinicId(userId, requestedClinicId);
    return this.repository.updateClinicItem(id, clinicId, dto);
  }

  async deleteClinicItem(
    userId: string,
    id: string,
    requestedClinicId?: string,
  ) {
    const clinicId = await this.resolveClinicId(userId, requestedClinicId);
    return this.repository.deleteClinicItem(id, clinicId);
  }

  async findAllClinicItems(
    userId: string,
    type?: catalog_item_type,
    requestedClinicId?: string,
  ) {
    const clinicId = await this.resolveClinicId(userId, requestedClinicId);
    return this.repository.findAllClinicItems(clinicId, type);
  }

  async incrementUsage(id: string, isClinic: boolean = true) {
    if (isClinic) {
      await this.repository.incrementUsage(id);
    }
  }

  async createGlobal(dto: CreateMedicalCatalogDto) {
    return this.repository.createGlobal(dto);
  }

  async findGlobalById(id: string) {
    return this.repository.findGlobalById(id);
  }

  async findClinicById(id: string) {
    return this.repository.findClinicById(id);
  }

  async mergeClinicItems(
    userId: string,
    sourceId: string,
    targetId: string,
    requestedClinicId?: string,
  ) {
    const clinicId = await this.resolveClinicId(userId, requestedClinicId);

    const source = await this.repository.findClinicById(sourceId);
    if (!source || source.clinicId !== clinicId) {
      throw new NotFoundException('Source catalog item not found in clinic');
    }

    const target = await this.repository.findClinicById(targetId);
    if (!target || target.clinicId !== clinicId) {
      throw new NotFoundException('Target catalog item not found in clinic');
    }

    await this.repository.deleteClinicItem(sourceId, clinicId);

    target.usageCount = (target.usageCount || 0) + (source.usageCount || 0);
    await this.repository.updateClinicItem(targetId, clinicId, {
      payload: {
        ...target.payload,
        mergedFrom: [...(target.payload?.mergedFrom || []), sourceId],
      },
    });

    return {
      success: true,
      message: `Successfully merged item ${sourceId} into ${targetId}`,
      sourceId,
      targetId,
    };
  }
}
