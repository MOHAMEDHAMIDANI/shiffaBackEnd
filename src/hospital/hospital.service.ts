import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource, In, EntityManager } from 'typeorm';
import { DepartmentEntity } from './entity/department.entity';
import { WardEntity } from './entity/ward.entity';
import { RoomEntity } from './entity/room.entity';
import { BedEntity } from './entity/bed.entity';
import { BedAssignmentEntity } from './entity/bed_assignment.entity';
import { bed_status, department_type, inpatient_status, service_request_status } from 'src/common/enum/all.enum';
import { InpatientAdmissionEntity } from 'src/inpatient/entity/inpatient_admission.entity';
import { TECHNICAL_DEPARTMENT_TYPES } from './dto/hospital-service.dto';
import { ServiceRequestEntity } from 'src/service_request/entity/service_request.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PatientService } from 'src/patient/patient.service';
import { ServiceRequestService } from 'src/service_request/service_request.service';

@Injectable()
export class HospitalService {
  private readonly logger = new Logger(HospitalService.name);

  constructor(
    @InjectRepository(DepartmentEntity)
    private readonly deptRepo: Repository<DepartmentEntity>,
    @InjectRepository(WardEntity)
    private readonly wardRepo: Repository<WardEntity>,
    @InjectRepository(RoomEntity)
    private readonly roomRepo: Repository<RoomEntity>,
    @InjectRepository(BedEntity)
    private readonly bedRepo: Repository<BedEntity>,
    @InjectRepository(BedAssignmentEntity)
    private readonly assignmentRepo: Repository<BedAssignmentEntity>,
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
    private readonly patientService: PatientService,
    private readonly serviceRequestService: ServiceRequestService,
  ) {}

  // ─── Department ──────────────────────────────────────────

  async createDepartment(
    data: Partial<DepartmentEntity>,
  ): Promise<DepartmentEntity> {
    this.assertClinicalType(data?.type);
    return this.deptRepo.save(this.deptRepo.create(data));
  }

  async getDepartments(clinicId: string): Promise<DepartmentEntity[]> {
    return this.deptRepo.find({
      where: { clinicId, isActive: true },
      relations: ['wards'],
      order: { name: 'ASC' },
    });
  }

  async getDepartmentById(id: string): Promise<DepartmentEntity> {
    const dept = await this.deptRepo.findOne({
      where: { id },
      relations: ['wards'],
    });
    if (!dept) throw new NotFoundException(`Department ${id} not found`);
    return dept;
  }

  async updateDepartment(
    id: string,
    data: Partial<DepartmentEntity>,
  ): Promise<DepartmentEntity> {
    await this.getDepartmentById(id);
    this.assertClinicalType(data?.type);
    await this.deptRepo.update(id, data);
    return this.getDepartmentById(id);
  }

  /** Lab / pharmacy / radiology are internal facilities, not services with beds. */
  private assertClinicalType(type?: department_type) {
    if (type && TECHNICAL_DEPARTMENT_TYPES.includes(type)) {
      throw new BadRequestException({
        code: 'SERVICE_TYPE_IS_FACILITY',
        message: 'Laboratory, pharmacy and radiology are created as internal facilities',
      });
    }
  }

  // ─── Ward ────────────────────────────────────────────────

  async createWard(data: Partial<WardEntity>): Promise<WardEntity> {
    return this.wardRepo.save(this.wardRepo.create(data));
  }

  async getWards(departmentId: string): Promise<WardEntity[]> {
    return this.wardRepo.find({
      where: { departmentId, isActive: true },
      relations: ['rooms'],
      order: { name: 'ASC' },
    });
  }

  async updateWard(id: string, data: Partial<WardEntity>): Promise<WardEntity> {
    await this.wardRepo.update(id, data);
    return this.wardRepo.findOne({ where: { id }, relations: ['rooms'] });
  }

  // ─── Room ────────────────────────────────────────────────

  async createRoom(data: Partial<RoomEntity>): Promise<RoomEntity> {
    return this.roomRepo.save(this.roomRepo.create(data));
  }

  async getRooms(wardId: string): Promise<RoomEntity[]> {
    return this.roomRepo.find({
      where: { wardId, isActive: true },
      relations: ['beds'],
      order: { roomNumber: 'ASC' },
    });
  }

  async updateRoom(id: string, data: Partial<RoomEntity>): Promise<RoomEntity> {
    await this.roomRepo.update(id, data);
    return this.roomRepo.findOne({ where: { id }, relations: ['beds'] });
  }

  // ─── Bed ─────────────────────────────────────────────────

  async createBed(data: Partial<BedEntity>): Promise<BedEntity> {
    return this.bedRepo.save(this.bedRepo.create(data));
  }

  async getBeds(roomId: string): Promise<BedEntity[]> {
    return this.bedRepo.find({
      where: { roomId },
      order: { bedNumber: 'ASC' },
    });
  }

  async updateBed(id: string, data: Partial<BedEntity>): Promise<BedEntity> {
    await this.bedRepo.update(id, data);
    return this.bedRepo.findOne({ where: { id } });
  }

  async getAvailableBeds(clinicId: string): Promise<BedEntity[]> {
    return this.bedRepo
      .createQueryBuilder('bed')
      .innerJoin('room', 'room', 'room.id = bed.room_id')
      .innerJoin('ward', 'ward', 'ward.id = room.ward_id')
      .innerJoin('department', 'dept', 'dept.id = ward.department_id')
      .where('dept.clinic_id = :clinicId', { clinicId })
      .andWhere('bed.status = :status', { status: bed_status.AVAILABLE })
      .getMany();
  }

  // ─── Bed Assignment ──────────────────────────────────────

  async assignBed(data: {
    bedId: string;
    patientId: string;
    admissionId?: string;
    reason?: string;
    assignedById?: string;
    clinicId?: string;
  }): Promise<BedAssignmentEntity> {
    const saved = await this.dataSource.transaction((m) => this.occupyBed(m, data));
    this.emitBed('inpatient.bed.assigned', saved.bedId, bed_status.OCCUPIED, {
      patientId: saved.patientId,
      clinicId: data.clinicId,
    });
    return saved;
  }

  /**
   * Put a patient in a bed inside the caller's transaction. The bed row is
   * locked, and the unique open-assignment index is the last safety net:
   * two admissions can never hold the same bed.
   */
  async occupyBed(
    m: EntityManager,
    data: { bedId: string; patientId: string; admissionId?: string | null; reason?: string | null; assignedById?: string | null },
  ): Promise<BedAssignmentEntity> {
    const bed = await m.getRepository(BedEntity).findOne({
      where: { id: data.bedId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!bed) throw new NotFoundException(`Bed ${data.bedId} not found`);
    const open = await m.getRepository(BedAssignmentEntity).findOne({
      where: { bedId: data.bedId, dischargeDate: IsNull() },
    });
    if (open || bed.status === bed_status.OCCUPIED) {
      throw new ConflictException({ code: 'BED_OCCUPIED', message: 'This bed is already occupied' });
    }
    if (!bed.isActive || ![bed_status.AVAILABLE, bed_status.RESERVED].includes(bed.status)) {
      throw new ConflictException({ code: 'BED_NOT_AVAILABLE', message: 'This bed is not available' });
    }

    try {
      const saved = await m.getRepository(BedAssignmentEntity).save(
        m.getRepository(BedAssignmentEntity).create({
          bedId: data.bedId,
          patientId: data.patientId,
          admissionId: data.admissionId || null,
          admissionDate: new Date(),
          reason: data.reason || null,
          assignedById: data.assignedById || null,
        }),
      );
      await m.getRepository(BedEntity).update(data.bedId, { status: bed_status.OCCUPIED });
      return saved;
    } catch (err: any) {
      if (err?.code === '23505') {
        throw new ConflictException({ code: 'BED_OCCUPIED', message: 'This bed is already occupied' });
      }
      throw err;
    }
  }

  /** Close an open assignment inside the caller's transaction; the bed goes to cleaning. */
  async releaseBed(m: EntityManager, assignment: BedAssignmentEntity): Promise<BedAssignmentEntity> {
    if (assignment.dischargeDate) return assignment;
    assignment.dischargeDate = new Date();
    const saved = await m.getRepository(BedAssignmentEntity).save(assignment);
    await m.getRepository(BedEntity).update(assignment.bedId, { status: bed_status.CLEANING });
    return saved;
  }

  /** Where a bed is: numbers for display + the clinical service owning its ward. */
  async bedLocation(m: EntityManager | null, bedId: string) {
    const [row] = await (m ?? this.dataSource.manager).query(
      `SELECT b."bedNumber" AS "bedNumber", r."roomNumber" AS "roomNumber",
              w.id AS "wardId", w.name AS "wardName", d.id AS "serviceId", d.clinic_id AS "clinicId"
         FROM bed b JOIN room r ON r.id = b.room_id
         JOIN ward w ON w.id = r.ward_id JOIN department d ON d.id = w.department_id
        WHERE b.id = $1`,
      [bedId],
    );
    if (!row) throw new NotFoundException(`Bed ${bedId} not found`);
    return row as {
      bedNumber: string; roomNumber: string; wardId: string; wardName: string; serviceId: string; clinicId: string;
    };
  }

  /** Nursing tasks tied to a stay in a bed end with it. */
  async cancelBedTasks(assignmentId: string) {
    const activeTasks = await this.dataSource.manager.find(ServiceRequestEntity, {
      where: {
        bedAssignmentId: assignmentId,
        status: In([
          service_request_status.PENDING,
          service_request_status.ASSIGNED,
          service_request_status.IN_PROGRESS,
        ]),
      },
    });
    for (const task of activeTasks) {
      await this.serviceRequestService.cancelTask(task.id);
    }
  }

  /** Live bed board event; the clinic is looked up when the caller does not give it (SSE filters on it). */
  emitBed(event: string, bedId: string, status: bed_status, extra: Record<string, any> = {}) {
    if (extra.clinicId || typeof (this.dataSource as any)?.query !== 'function') {
      this.eventEmitter.emit(event, { eventName: event, bedId, status, ...extra });
      return;
    }
    this.dataSource
      .query(
        `SELECT d.clinic_id, d.branch_id FROM bed b JOIN room r ON r.id = b.room_id JOIN ward w ON w.id = r.ward_id
           JOIN department d ON d.id = w.department_id WHERE b.id = $1`,
        [bedId],
      )
      .then(([row]: any[]) =>
        this.eventEmitter.emit(event, { eventName: event, bedId, status, clinicId: row?.clinic_id, branchId: row?.branch_id, ...extra }),
      )
      .catch(() => undefined);
  }

  /**
   * Free a bed. When the stay belongs to an admission, the admission is
   * discharged too, so beds and admissions never drift apart.
   */
  async dischargeBed(assignmentId: string, userId?: string): Promise<BedAssignmentEntity> {
    const saved = await this.dataSource.transaction(async (m) => {
      const assignment = await m.getRepository(BedAssignmentEntity).findOne({
        where: { id: assignmentId },
      });
      if (!assignment) throw new NotFoundException(`Bed assignment ${assignmentId} not found`);
      const released = await this.releaseBed(m, assignment);
      if (assignment.admissionId) {
        const repo = m.getRepository(InpatientAdmissionEntity);
        const admission = await repo.findOne({ where: { id: assignment.admissionId } });
        if (admission && admission.status !== inpatient_status.DISCHARGED) {
          admission.status = inpatient_status.DISCHARGED;
          admission.dischargeDate = released.dischargeDate;
          admission.dischargedById = userId ?? null;
          admission.updatedById = userId ?? admission.updatedById;
          admission.auditTrail = [
            ...(admission.auditTrail || []),
            { action: 'DISCHARGED', by: userId ?? null, at: new Date(), from: 'BED' },
          ];
          await repo.save(admission);
        }
      }
      return released;
    });

    await this.cancelBedTasks(saved.id);
    this.emitBed('inpatient.bed.discharged', saved.bedId, bed_status.CLEANING);
    return saved;
  }

  /** Throws when the bed cannot take a patient now (quick admit checks before creating the patient). */
  async assertBedFree(bedId: string): Promise<void> {
    const [row] = await this.dataSource.query(
      `SELECT b.status, b."isActive",
              EXISTS (SELECT 1 FROM bed_assignment a WHERE a.bed_id = b.id AND a.discharge_date IS NULL) AS taken
         FROM bed b WHERE b.id = $1`,
      [bedId],
    );
    if (!row || !row.isActive) throw new NotFoundException({ code: 'BED_NOT_FOUND', message: 'Bed not found' });
    if (row.taken) throw new ConflictException({ code: 'BED_OCCUPIED', message: 'This bed is already taken' });
    if (row.status !== bed_status.AVAILABLE && row.status !== bed_status.RESERVED) {
      throw new ConflictException({ code: 'BED_NOT_AVAILABLE', message: 'This bed is not available (cleaning / maintenance)' });
    }
  }

  /** Patient record created for an admission — same path as patient management. */
  createPatientForAdmission(dto: any, actorUserId?: string) {
    return this.patientService.createClinicPatient(dto, actorUserId);
  }

  // ─── Bed Assignment with Inline Patient Creation ────────

  async assignBedWithNewPatient(data: {
    bedId: string;
    firstName: string;
    lastName: string;
    phoneNumber?: string;
    civilId?: string;
    dateOfBirth?: string;
    reason?: string;
    clinicId: string;
    assignedById?: string;
  }): Promise<{ patient: any; assignment: BedAssignmentEntity }> {
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      // 1. Create minimal patient record
      const patient = await this.patientService.createClinicPatient({
        firstName: data.firstName,
        lastName: data.lastName,
        phoneNumber: data.phoneNumber,
        civilId: data.civilId,
        dateOfBirth: data.dateOfBirth,
        clinicId: data.clinicId,
        requiresFullRegistration: true,
      });

      // 2. Assign bed
      const assignment = await this.assignBed({
        bedId: data.bedId,
        patientId: patient.id,
        reason: data.reason,
        assignedById: data.assignedById,
        clinicId: data.clinicId,
      } as any);

      await qr.commitTransaction();
      return { patient, assignment };
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  }

  async getActiveAssignments(clinicId: string): Promise<BedAssignmentEntity[]> {
    return this.assignmentRepo
      .createQueryBuilder('assignment')
      .leftJoinAndSelect('assignment.bed', 'bed')
      .leftJoinAndSelect('assignment.patient', 'patient')
      .innerJoin('room', 'room', 'room.id = bed.room_id')
      .innerJoin('ward', 'ward', 'ward.id = room.ward_id')
      .innerJoin('department', 'dept', 'dept.id = ward.department_id')
      .where('dept.clinic_id = :clinicId', { clinicId })
      .andWhere('assignment.discharge_date IS NULL')
      .getMany();
  }

  async getBedHistory(bedId: string): Promise<BedAssignmentEntity[]> {
    return this.assignmentRepo.find({
      where: { bedId },
      relations: ['patient'],
      order: { admissionDate: 'DESC' },
    });
  }

  async getPatientBedHistory(
    patientId: string,
    clinicId: string,
    branchId?: string,
  ): Promise<BedAssignmentEntity[]> {
    const qb = this.assignmentRepo
      .createQueryBuilder('assignment')
      .leftJoinAndSelect('assignment.bed', 'bed')
      .leftJoinAndSelect('bed.room', 'room')
      .leftJoinAndSelect('room.ward', 'ward')
      .leftJoinAndSelect('ward.department', 'dept')
      .where('assignment.patient_id = :patientId', { patientId })
      .andWhere('dept.clinic_id = :clinicId', { clinicId })
      .orderBy('assignment.admission_date', 'DESC');

    if (branchId) {
      qb.andWhere('dept.branch_id = :branchId', { branchId });
    }

    return qb.getMany();
  }

  // ─── Unit census (bed management list) ───────────────────

  /**
   * One row per bed (service → ward → room → bed) with its current stay: patient, days in,
   * attending doctor, reason, open / overdue tasks. Feeds the census list and the board.
   */
  async getCensus(clinicId: string, branchId?: string) {
    const depts = await this.getFullHierarchy(clinicId, branchId, false);
    const beds: any[] = [];
    for (const d of depts) {
      for (const w of d.wards ?? []) {
        for (const r of w.rooms ?? []) {
          for (const b of r.beds ?? []) {
            beds.push({ service: d, ward: w, room: r, bed: b, stay: (b as any).activeAssignment ?? null });
          }
        }
      }
    }
    const assignmentIds = beds.map((x) => x.stay?.id).filter(Boolean);
    const admissionIds = beds.map((x) => x.stay?.admissionId).filter(Boolean);
    const [tasks, admissions] = await Promise.all([
      assignmentIds.length
        ? this.dataSource.query(
            `SELECT bed_assignment_id AS id,
                    COUNT(*) FILTER (WHERE status IN ('PENDING','ASSIGNED','IN_PROGRESS','ESCALATED','OVERDUE'))::int AS open,
                    COUNT(*) FILTER (WHERE status IN ('OVERDUE','ESCALATED')
                                     OR (status IN ('PENDING','ASSIGNED') AND scheduled_time < now()))::int AS overdue
               FROM service_request WHERE bed_assignment_id = ANY($1::uuid[]) GROUP BY bed_assignment_id`,
            [assignmentIds],
          )
        : [],
      admissionIds.length
        ? this.dataSource.query(
            `SELECT a.id, a.doctor_id, NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), '') AS doctor_name
               FROM inpatient_admission a LEFT JOIN doctor d ON d.id = a.doctor_id LEFT JOIN "user" u ON u.id = d.user_id
              WHERE a.id = ANY($1::uuid[])`,
            [admissionIds],
          )
        : [],
    ]);
    const taskBy = new Map<string, any>(tasks.map((t: any) => [t.id, t]));
    const admBy = new Map<string, any>(admissions.map((a: any) => [a.id, a]));
    const day = 24 * 3600 * 1000;
    return {
      services: depts.map((d) => ({
        id: d.id,
        name: d.name,
        type: d.type,
        wards: (d.wards ?? []).map((w) => ({ id: w.id, name: w.name, floor: (w as any).floor ?? null })),
      })),
      rows: beds.map(({ service, ward, room, bed, stay }) => {
        const p: any = stay?.patient;
        const adm = stay?.admissionId ? admBy.get(stay.admissionId) : null;
        const t = stay ? taskBy.get(stay.id) : null;
        return {
          serviceId: service.id,
          serviceName: service.name,
          wardId: ward.id,
          wardName: ward.name,
          roomId: room.id,
          roomNumber: room.roomNumber,
          roomType: room.roomType ?? null,
          bedId: bed.id,
          bedNumber: bed.bedNumber,
          bedStatus: bed.status,
          equipment: { oxygen: !!(bed as any).hasOxygen, monitor: !!(bed as any).hasMonitor, electric: !!(bed as any).isElectric },
          stay: stay
            ? {
                assignmentId: stay.id,
                admissionId: stay.admissionId ?? null,
                since: stay.admissionDate,
                days: Math.max(0, Math.floor((Date.now() - new Date(stay.admissionDate).getTime()) / day)),
                reason: stay.reason ?? null,
                patient: p
                  ? { id: p.id, firstName: p.firstName, lastName: p.lastName, dateOfBirth: p.dateOfBirth ?? null, gender: p.gender ?? null }
                  : null,
                doctorId: adm?.doctor_id ?? null,
                doctorName: adm?.doctor_name ?? null,
                openTasks: t?.open ?? 0,
                overdueTasks: t?.overdue ?? 0,
              }
            : null,
        };
      }),
    };
  }

  // ─── Full Hierarchy ──────────────────────────────────────

  async getFullHierarchy(
    clinicId: string,
    branchId?: string,
    includeArchived: boolean = false,
  ): Promise<DepartmentEntity[]> {
    const base: any = { clinicId };
    if (!includeArchived) {
      base.isActive = true;
    }
    // A service with no branch belongs to the whole hospital: shown on every branch's board
    // (services are created hospital-wide on Clinic/Services).
    const where: any = branchId ? [{ ...base, branchId }, { ...base, branchId: IsNull() }] : base;

    return this.deptRepo
      .find({
        where,
        relations: [
          'wards',
          'wards.rooms',
          'wards.rooms.beds',
          'wards.rooms.beds.assignments',
          'wards.rooms.beds.assignments.patient',
        ],
        order: { name: 'ASC' },
      })
      .then((depts) => {
        depts.forEach((d) => {
          d.wards?.forEach((w) => {
            w.rooms?.forEach((r) => {
              r.beds?.forEach((b) => {
                // Extract the single active assignment if it exists
                const active = b.assignments?.find((a) => !a.dischargeDate);
                (b as any).activeAssignment = active || null;
                // Remove the full assignments array to reduce payload size
                delete b.assignments;
              });
            });
          });
        });
        // Manual filtering for sub-relations if not including archived
        if (!includeArchived) {
          depts.forEach((d) => {
            d.wards = d.wards?.filter((w) => w.isActive) || [];
            d.wards.forEach((w) => {
              w.rooms = w.rooms?.filter((r) => r.isActive) || [];
              w.rooms.forEach((r) => {
                r.beds = r.beds?.filter((b) => b.isActive) || [];
              });
            });
          });
        }
        return depts;
      });
  }
  async deleteDepartment(id: string): Promise<void> {
    const dept = await this.deptRepo.findOne({
      where: { id },
      relations: ['wards'],
    });
    if (!dept) throw new NotFoundException(`Department ${id} not found`);
    // Check if any sub-entities are active
    const hasActiveWards = dept.wards?.some((w) => w.isActive);
    if (hasActiveWards) {
      throw new ConflictException(
        'Cannot archive department with active wards',
      );
    }
    await this.deptRepo.update(id, { isActive: false });
  }

  /**
   * Beds still holding a patient (occupied / reserved, or an open bed assignment) among the
   * given beds — a ward or room can't be archived while someone lies there.
   */
  private async bedsWithPatients(bedIds: string[]): Promise<number> {
    if (!bedIds.length) return 0;
    const [row] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM bed b
        WHERE b.id = ANY($1::uuid[]) AND b."isActive" = true
          AND (b.status::text IN ('OCCUPIED', 'RESERVED')
               OR EXISTS (SELECT 1 FROM bed_assignment ba WHERE ba.bed_id = b.id AND ba.discharge_date IS NULL))`,
      [bedIds],
    );
    return Number(row?.n ?? 0);
  }

  /** Archive a ward with its rooms and free beds (refused while a patient is in one of them). */
  async deleteWard(id: string): Promise<void> {
    const ward = await this.wardRepo.findOne({ where: { id }, relations: ['rooms', 'rooms.beds'] });
    if (!ward) throw new NotFoundException(`Ward ${id} not found`);
    const rooms = ward.rooms ?? [];
    const bedIds = rooms.flatMap((r) => (r.beds ?? []).map((b) => b.id));
    if (await this.bedsWithPatients(bedIds)) {
      throw new ConflictException({ code: 'WARD_HAS_PATIENTS', message: 'A patient is still in a bed of this ward' });
    }
    await this.dataSource.transaction(async (m) => {
      if (bedIds.length) await m.getRepository(BedEntity).update(bedIds, { isActive: false });
      if (rooms.length) await m.getRepository(RoomEntity).update(rooms.map((r) => r.id), { isActive: false });
      await m.getRepository(WardEntity).update(id, { isActive: false });
    });
  }

  /** Archive a room with its free beds (refused while a patient is in one of them). */
  async deleteRoom(id: string): Promise<void> {
    const room = await this.roomRepo.findOne({ where: { id }, relations: ['beds'] });
    if (!room) throw new NotFoundException(`Room ${id} not found`);
    const bedIds = (room.beds ?? []).map((b) => b.id);
    if (await this.bedsWithPatients(bedIds)) {
      throw new ConflictException({ code: 'ROOM_HAS_PATIENTS', message: 'A patient is still in a bed of this room' });
    }
    await this.dataSource.transaction(async (m) => {
      if (bedIds.length) await m.getRepository(BedEntity).update(bedIds, { isActive: false });
      await m.getRepository(RoomEntity).update(id, { isActive: false });
    });
  }

  async deleteBed(id: string): Promise<void> {
    const bed = await this.bedRepo.findOne({ where: { id } });
    if (!bed) throw new NotFoundException(`Bed ${id} not found`);
    if (bed.status === bed_status.OCCUPIED) {
      throw new ConflictException(
        'Cannot archive an occupied bed. Discharge the patient first.',
      );
    }
    // We keep the bed in DB but mark as inactive to preserve BedAssignment history
    await this.bedRepo.update(id, { isActive: false });
  }

  async restoreDepartment(id: string): Promise<void> {
    await this.deptRepo.update(id, { isActive: true });
  }
  async restoreWard(id: string): Promise<void> {
    await this.wardRepo.update(id, { isActive: true });
  }
  async restoreRoom(id: string): Promise<void> {
    await this.roomRepo.update(id, { isActive: true });
  }
  async restoreBed(id: string): Promise<void> {
    await this.bedRepo.update(id, { isActive: true });
  }
}
