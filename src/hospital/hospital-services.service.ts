import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';
import { FacilityType } from 'src/common/enum/all.enum';
import { DepartmentEntity } from './entity/department.entity';
import {
  DOCTOR_SERVICE_ROLES,
  ServiceMemberEntity,
  service_member_role,
} from './entity/service_member.entity';
import {
  AddServiceMemberDto,
  CreateHospitalServiceDto,
  UpdateHospitalServiceDto,
} from './dto/hospital-service.dto';

export interface ServiceMemberView {
  id: string;
  serviceId: string;
  role: service_member_role;
  isActive: boolean;
  userId: string;
  doctorId: string | null;
  staffId: string | null;
  name: string;
  specialization: string | null;
  profileImageUrl: string | null;
}

/**
 * Hospital services.
 *  - CLINICAL services are `department` rows (wards/beds, members, head).
 *  - TECHNICAL services are the hospital's internal facilities (child
 *    `clinic` rows: lab, pharmacy, radiology). They are derived on read, so
 *    renaming / deactivating the facility can never leave a stale copy.
 */
@Injectable()
export class HospitalServicesService {
  constructor(
    @InjectRepository(DepartmentEntity)
    private readonly deptRepo: Repository<DepartmentEntity>,
    @InjectRepository(ServiceMemberEntity)
    private readonly memberRepo: Repository<ServiceMemberEntity>,
    private readonly dataSource: DataSource,
  ) {}

  // ─── Services ────────────────────────────────────────────

  async listServices(clinicId: string, includeArchived = false) {
    const clinic = await this.getClinic(clinicId);

    const qb = this.deptRepo
      .createQueryBuilder('d')
      .leftJoinAndSelect('d.headDoctor', 'head')
      .leftJoinAndSelect('head.user', 'headUser')
      .loadRelationCountAndMap('d.wardCount', 'd.wards', 'w', (w) =>
        w.andWhere('w.isActive = true'),
      )
      .where('d.clinicId = :clinicId', { clinicId })
      .orderBy('d.name', 'ASC');
    if (!includeArchived) qb.andWhere('d.isActive = true');
    const departments = await qb.getMany();

    const counts = departments.length
      ? await this.dataSource.query(
          `SELECT service_id AS "serviceId", COUNT(*)::int AS n
             FROM service_member WHERE is_active AND service_id = ANY($1)
            GROUP BY service_id`,
          [departments.map((d) => d.id)],
        )
      : [];
    const countBy = new Map<string, number>(
      counts.map((r: any) => [r.serviceId, r.n]),
    );

    const technical = await this.dataSource.getRepository(ClinicEntity).find({
      where: { parentClinicId: clinicId, isActive: true },
      select: ['id', 'name', 'facilityType', 'parentBranchId', 'logoImageUrl'],
      order: { name: 'ASC' },
    });

    return {
      facilityType: clinic.facilityType,
      clinical: departments.map((d: any) => ({
        id: d.id,
        kind: 'CLINICAL' as const,
        name: d.name,
        type: d.type,
        specialty: d.specialty,
        description: d.description,
        openDays: d.openDays,
        openingTime: d.openingTime,
        closingTime: d.closingTime,
        branchId: d.branchId,
        isActive: d.isActive,
        wardCount: d.wardCount ?? 0,
        memberCount: countBy.get(d.id) ?? 0,
        head: d.headDoctor
          ? {
              doctorId: d.headDoctor.id,
              name: this.fullName(d.headDoctor.user),
              profileImageUrl:
                d.headDoctor.profileImageUrl ?? d.headDoctor.user?.profileImageUrl ?? null,
            }
          : null,
      })),
      technical: technical.map((c) => ({
        id: c.id,
        kind: 'TECHNICAL' as const,
        name: c.name,
        facilityType: c.facilityType,
        branchId: c.parentBranchId,
        logoImageUrl: c.logoImageUrl,
      })),
    };
  }

  async createService(dto: CreateHospitalServiceDto): Promise<DepartmentEntity> {
    const clinic = await this.getClinic(dto.clinicId);
    if (clinic.facilityType !== FacilityType.HOSPITAL) {
      throw new ForbiddenException({
        code: 'SERVICES_HOSPITAL_ONLY',
        message: 'Services are only available for hospitals',
      });
    }
    if (dto.branchId) await this.assertBranchOf(dto.branchId, dto.clinicId);
    return this.deptRepo.save(
      this.deptRepo.create({
        clinicId: dto.clinicId,
        branchId: dto.branchId ?? null,
        name: dto.name.trim(),
        type: dto.type,
        description: dto.description ?? null,
        specialty: dto.specialty?.trim() || null,
        ...this.hoursPatch(dto),
        isActive: true,
      }),
    );
  }

  async updateService(id: string, dto: UpdateHospitalServiceDto) {
    await this.getService(id);
    const patch: Partial<DepartmentEntity> = {};
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.type !== undefined) patch.type = dto.type;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.specialty !== undefined) patch.specialty = dto.specialty?.trim() || null;
    Object.assign(patch, this.hoursPatch(dto));
    if (Object.keys(patch).length) await this.deptRepo.update(id, patch);
    return this.getService(id);
  }

  // ─── Members ─────────────────────────────────────────────

  async listMembers(serviceId: string): Promise<ServiceMemberView[]> {
    await this.getService(serviceId);
    const rows = await this.memberRepo.find({
      where: { serviceId },
      relations: ['doctor', 'staff'],
      order: { createdAt: 'ASC' },
    });
    const rank = Object.values(service_member_role);
    return rows
      .map((m) => this.toView(m))
      .sort((a, b) => rank.indexOf(a.role) - rank.indexOf(b.role));
  }

  async addMember(serviceId: string, dto: AddServiceMemberDto): Promise<ServiceMemberView> {
    const service = await this.getService(serviceId);
    if (!!dto.doctorId === !!dto.staffId) {
      throw new BadRequestException({
        code: 'SERVICE_MEMBER_ONE_PERSON',
        message: 'Give either a doctor or a staff member',
      });
    }
    const isDoctor = !!dto.doctorId;
    this.assertRoleFits(dto.role, isDoctor);

    let userId: string;
    if (isDoctor) {
      const doctor = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { id: dto.doctorId } });
      if (!doctor) throw new NotFoundException('Doctor not found');
      await this.assertDoctorWorksAt(doctor.id, service.clinicId);
      userId = doctor.userId;
    } else {
      const staff = await this.dataSource.getRepository(ClinicStaffEntity).findOne({
        where: { id: dto.staffId, clinicId: service.clinicId },
      });
      if (!staff) {
        throw new BadRequestException({
          code: 'SERVICE_MEMBER_NOT_IN_FACILITY',
          message: 'This person does not work in this hospital',
        });
      }
      userId = staff.userId;
    }

    const saved = await this.dataSource.transaction(async (m) => {
      const repo = m.getRepository(ServiceMemberEntity);
      const existing = await repo.findOne({ where: { serviceId, userId } });
      if (existing?.isActive) {
        throw new ConflictException({
          code: 'SERVICE_MEMBER_EXISTS',
          message: 'This person is already in the service',
        });
      }
      const member = existing
        ? Object.assign(existing, { role: dto.role, isActive: true })
        : repo.create({
            serviceId,
            userId,
            doctorId: dto.doctorId ?? null,
            staffId: dto.staffId ?? null,
            role: dto.role,
          });
      const row = await repo.save(member);
      if (dto.role === service_member_role.HEAD) await this.makeHead(m, serviceId, row);
      return row;
    });
    return this.getMemberView(saved.id);
  }

  async updateMember(memberId: string, dto: { role?: service_member_role; isActive?: boolean }) {
    const member = await this.memberRepo.findOne({ where: { id: memberId } });
    if (!member) throw new NotFoundException('Service member not found');
    if (dto.role) this.assertRoleFits(dto.role, !!member.doctorId);

    await this.dataSource.transaction(async (m) => {
      const repo = m.getRepository(ServiceMemberEntity);
      const wasHead = member.role === service_member_role.HEAD;
      if (dto.role !== undefined) member.role = dto.role;
      if (dto.isActive !== undefined) member.isActive = dto.isActive;
      await repo.save(member);
      const isHead = member.role === service_member_role.HEAD && member.isActive;
      if (isHead && !wasHead) await this.makeHead(m, member.serviceId, member);
      if (wasHead && !isHead) {
        await m.getRepository(DepartmentEntity).update(member.serviceId, { headDoctorId: null });
      }
    });
    return this.getMemberView(memberId);
  }

  async removeMember(memberId: string): Promise<void> {
    const member = await this.memberRepo.findOne({ where: { id: memberId } });
    if (!member) throw new NotFoundException('Service member not found');
    await this.dataSource.transaction(async (m) => {
      if (member.role === service_member_role.HEAD) {
        await m.getRepository(DepartmentEntity).update(member.serviceId, { headDoctorId: null });
      }
      await m.getRepository(ServiceMemberEntity).delete(memberId);
    });
  }

  /** Services the signed-in user belongs to (optionally inside one hospital). */
  async myServices(userId: string, clinicId?: string) {
    const qb = this.memberRepo
      .createQueryBuilder('m')
      .innerJoinAndSelect('m.service', 'd')
      .where('m.userId = :userId', { userId })
      .andWhere('m.isActive = true')
      .andWhere('d.isActive = true')
      .orderBy('d.name', 'ASC');
    if (clinicId) qb.andWhere('d.clinicId = :clinicId', { clinicId });
    const rows = await qb.getMany();
    return rows.map((m) => ({
      serviceId: m.serviceId,
      name: m.service.name,
      type: m.service.type,
      clinicId: m.service.clinicId,
      role: m.role,
    }));
  }

  // ─── Helpers ─────────────────────────────────────────────

  /** Service ticket hours: both times or none, opening before closing. */
  private hoursPatch(dto: { openDays?: string[] | null; openingTime?: string | null; closingTime?: string | null }) {
    const patch: Partial<DepartmentEntity> = {};
    if (dto.openDays !== undefined) patch.openDays = dto.openDays?.length ? dto.openDays : null;
    if (dto.openingTime !== undefined || dto.closingTime !== undefined) {
      const open = dto.openingTime || null;
      const close = dto.closingTime || null;
      if (!!open !== !!close || (open && close && open >= close)) {
        throw new BadRequestException({
          code: 'SERVICE_HOURS_INVALID',
          message: 'Give both an opening and a closing time, opening first',
        });
      }
      patch.openingTime = open;
      patch.closingTime = close;
    }
    return patch;
  }

  /** Only one HEAD per service; the previous head becomes a plain doctor. */
  private async makeHead(m: any, serviceId: string, head: ServiceMemberEntity) {
    await m
      .getRepository(ServiceMemberEntity)
      .createQueryBuilder()
      .update()
      .set({ role: service_member_role.DOCTOR })
      .where('service_id = :serviceId AND role = :head AND id <> :id', {
        serviceId,
        head: service_member_role.HEAD,
        id: head.id,
      })
      .execute();
    await m.getRepository(DepartmentEntity).update(serviceId, { headDoctorId: head.doctorId });
  }

  private assertRoleFits(role: service_member_role, isDoctor: boolean) {
    const doctorRole = DOCTOR_SERVICE_ROLES.includes(role);
    if (doctorRole !== isDoctor) {
      throw new BadRequestException({
        code: isDoctor ? 'SERVICE_ROLE_FOR_STAFF' : 'SERVICE_ROLE_FOR_DOCTOR',
        message: isDoctor
          ? 'This role is for staff members, not doctors'
          : 'This role is for doctors only',
      });
    }
  }

  private async assertDoctorWorksAt(doctorId: string, clinicId: string) {
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM doctor_branch_associations a
         JOIN clinic_branch b ON b.id = a.branch_id
        WHERE a.doctor_id = $1 AND b.clinic_id = $2 AND a."isActive" = true
        LIMIT 1`,
      [doctorId, clinicId],
    );
    if (!row) {
      throw new BadRequestException({
        code: 'SERVICE_MEMBER_NOT_IN_FACILITY',
        message: 'This person does not work in this hospital',
      });
    }
  }

  private async assertBranchOf(branchId: string, clinicId: string) {
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM clinic_branch WHERE id = $1 AND clinic_id = $2`,
      [branchId, clinicId],
    );
    if (!row) throw new BadRequestException('The branch does not belong to this hospital');
  }

  private async getClinic(clinicId: string): Promise<ClinicEntity> {
    const clinic = await this.dataSource
      .getRepository(ClinicEntity)
      .findOne({ where: { id: clinicId }, select: ['id', 'facilityType'] });
    if (!clinic) throw new NotFoundException('Facility not found');
    return clinic;
  }

  private async getService(id: string): Promise<DepartmentEntity> {
    const service = await this.deptRepo.findOne({ where: { id } });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }

  private async getMemberView(id: string): Promise<ServiceMemberView> {
    const m = await this.memberRepo.findOne({ where: { id }, relations: ['doctor', 'staff'] });
    if (!m) throw new NotFoundException('Service member not found');
    return this.toView(m);
  }

  private toView(m: ServiceMemberEntity): ServiceMemberView {
    const user = m.doctor?.user ?? m.staff?.user;
    return {
      id: m.id,
      serviceId: m.serviceId,
      role: m.role,
      isActive: m.isActive,
      userId: m.userId,
      doctorId: m.doctorId,
      staffId: m.staffId,
      name: this.fullName(user),
      specialization: m.doctor?.specialization ?? null,
      profileImageUrl: m.doctor?.profileImageUrl ?? user?.profileImageUrl ?? null,
    };
  }

  private fullName(user: any): string {
    return [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();
  }
}
