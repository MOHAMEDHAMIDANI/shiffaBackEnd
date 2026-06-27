import {
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource, In } from 'typeorm';
import { DepartmentEntity } from './entity/department.entity';
import { WardEntity } from './entity/ward.entity';
import { RoomEntity } from './entity/room.entity';
import { BedEntity } from './entity/bed.entity';
import { BedAssignmentEntity } from './entity/bed_assignment.entity';
import { bed_status, service_request_status } from 'src/common/enum/all.enum';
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
    await this.deptRepo.update(id, data);
    return this.getDepartmentById(id);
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
  }): Promise<BedAssignmentEntity> {
    // Check for double-booking: no active assignment for this bed
    const existing = await this.assignmentRepo.findOne({
      where: { bedId: data.bedId, dischargeDate: IsNull() },
    });
    if (existing) {
      throw new ConflictException(
        `Bed ${data.bedId} is already occupied by patient ${existing.patientId}`,
      );
    }

    // Mark bed as occupied
    await this.bedRepo.update(data.bedId, { status: bed_status.OCCUPIED });

    const assignment = this.assignmentRepo.create({
      bedId: data.bedId,
      patientId: data.patientId,
      admissionId: data.admissionId || null,
      admissionDate: new Date(),
      reason: data.reason || null,
      assignedById: data.assignedById || null,
    });
    const saved = await this.assignmentRepo.save(assignment);

    // Emit event for real-time map
    this.eventEmitter.emit('inpatient.bed.assigned', {
      eventName: 'inpatient.bed.assigned',
      bedId: saved.bedId,
      patientId: saved.patientId,
      clinicId: (data as any).clinicId, // Pass through if available
      status: bed_status.OCCUPIED,
    });

    return saved;
  }

  async dischargeBed(assignmentId: string): Promise<BedAssignmentEntity> {
    const assignment = await this.assignmentRepo.findOne({
      where: { id: assignmentId },
    });
    if (!assignment)
      throw new NotFoundException(`Bed assignment ${assignmentId} not found`);

    assignment.dischargeDate = new Date();
    const saved = await this.assignmentRepo.save(assignment);

    // Mark bed as cleaning
    await this.bedRepo.update(assignment.bedId, {
      status: bed_status.CLEANING,
    });

    // Cancel all pending/in-progress tasks for this bed assignment via proper cancelTask
    const activeTasks = await this.dataSource.manager.find(
      ServiceRequestEntity,
      {
        where: {
          bedAssignmentId: assignment.id,
          status: In([
            service_request_status.PENDING,
            service_request_status.ASSIGNED,
            service_request_status.IN_PROGRESS,
          ]),
        },
      },
    );
    for (const task of activeTasks) {
      await this.serviceRequestService.cancelTask(task.id);
    }

    this.eventEmitter.emit('inpatient.bed.discharged', {
      eventName: 'inpatient.bed.discharged',
      bedId: saved.bedId,
      status: bed_status.CLEANING,
    });

    return saved;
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

  // ─── Full Hierarchy ──────────────────────────────────────

  async getFullHierarchy(
    clinicId: string,
    branchId?: string,
    includeArchived: boolean = false,
  ): Promise<DepartmentEntity[]> {
    const where: any = { clinicId };
    if (!includeArchived) {
      where.isActive = true;
    }
    if (branchId) {
      where.branchId = branchId;
    }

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

  async deleteWard(id: string): Promise<void> {
    const ward = await this.wardRepo.findOne({
      where: { id },
      relations: ['rooms'],
    });
    if (!ward) throw new NotFoundException(`Ward ${id} not found`);
    const hasActiveRooms = ward.rooms?.some((r) => r.isActive);
    if (hasActiveRooms) {
      throw new ConflictException('Cannot archive ward with active rooms');
    }
    await this.wardRepo.update(id, { isActive: false });
  }

  async deleteRoom(id: string): Promise<void> {
    const room = await this.roomRepo.findOne({
      where: { id },
      relations: ['beds'],
    });
    if (!room) throw new NotFoundException(`Room ${id} not found`);
    const hasActiveBeds = room.beds?.some((b) => b.isActive);
    if (hasActiveBeds) {
      throw new ConflictException('Cannot archive room with active beds');
    }
    await this.roomRepo.update(id, { isActive: false });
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
