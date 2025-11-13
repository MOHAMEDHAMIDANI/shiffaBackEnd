import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { AppointmentEntity } from './entity/appointment.entity';
import { AppointmentSlotEntity } from './entity/appointment_slot.entity';
import { AppointmentDayEntity } from './entity/appointment-day.entity';
import { RecurringAppointmentEntity } from './entity/recurring-appointment.entity';
import { RecurringPatternEntity } from './entity/recurring-pattern.entity';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { appointment_status } from 'src/common/enum/all.enum';
//TODO : improve the logic and add more methods as needed for the repository
//TODO : separate the repository into multiple repositories if it gets too large
//TODO : make it scalable for future features and add queue via bullmq and setup up the process to handle the queues
@Injectable()
export class AppointmentRepository {
  constructor(
    @InjectRepository(AppointmentEntity)
    private readonly appointmentRepository: Repository<AppointmentEntity>,
    @InjectRepository(AppointmentSlotEntity)
    private readonly appointmentSlotRepository: Repository<AppointmentSlotEntity>,
    @InjectRepository(AppointmentDayEntity)
    private readonly appointmentDayRepository: Repository<AppointmentDayEntity>,
    @InjectRepository(RecurringAppointmentEntity)
    private readonly recurringAppointmentRepository: Repository<RecurringAppointmentEntity>,
    @InjectRepository(RecurringPatternEntity)
    private readonly recurringPatternRepository: Repository<RecurringPatternEntity>,
  ) {}

  // ==================== APPOINTMENT ENTITY CRUD ====================

  async createAppointment(
    dto: CreateAppointmentDto,
  ): Promise<AppointmentEntity> {
    const entity = this.appointmentRepository.create(dto as any);
    return this.appointmentRepository.save(entity as any);
  }

  async findAppointmentById(id: string): Promise<AppointmentEntity | null> {
    return this.appointmentRepository.findOne({
      where: { id } as any,
      relations: ['user', 'doctor', 'clinic', 'slot'],
    });
  }

  async findAllAppointments(): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      order: { createdAt: 'DESC' } as any,
    });
  }

  async updateAppointment(
    id: string,
    dto: UpdateAppointmentDto,
  ): Promise<AppointmentEntity> {
    const existing = await this.findAppointmentById(id);
    if (!existing) throw new NotFoundException('Appointment not found');
    Object.assign(existing, dto);
    return this.appointmentRepository.save(existing as any);
  }

  async removeAppointment(id: string): Promise<void> {
    const res = await this.appointmentRepository.delete(id);
    if (!res.affected) throw new NotFoundException('Appointment not found');
  }

  // ==================== APPOINTMENT QUERY METHODS ====================

  async findAppointmentsByUser(userId: string): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { userId } as any,
      order: { createdAt: 'DESC' } as any,
    });
  }

  async findAppointmentsByDoctor(
    doctorId: string,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { doctorId } as any,
      order: { createdAt: 'DESC' } as any,
    });
  }

  async findAppointmentsByClinic(
    clinicId: string,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { clinicId } as any,
      order: { createdAt: 'DESC' } as any,
    });
  }

  async findAppointmentsByStatus(
    status: appointment_status,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { status } as any,
      order: { createdAt: 'DESC' } as any,
    });
  }

  async findAppointmentsByDateRange(
    startDate: Date,
    endDate: Date,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: {
        createdAt: Between(startDate, endDate) as any,
      } as any,
      order: { createdAt: 'DESC' } as any,
    });
  }

  async findUpcomingAppointmentsByUser(
    userId: string,
  ): Promise<AppointmentEntity[]> {
    const now = new Date();
    return this.appointmentRepository.find({
      where: {
        userId,
        status: appointment_status.PENDING as any,
      } as any,
      relations: ['slot'],
      order: { createdAt: 'ASC' } as any,
    });
  }

  async findAppointmentsBySlotId(
    slotId: string,
  ): Promise<AppointmentEntity | null> {
    return this.appointmentRepository.findOne({ where: { slotId } as any });
  }

  // ==================== APPOINTMENT SLOT CRUD ====================

  async createSlot(
    data: Partial<AppointmentSlotEntity>,
  ): Promise<AppointmentSlotEntity> {
    const entity = this.appointmentSlotRepository.create(data as any);
    return this.appointmentSlotRepository.save(entity as any);
  }

  async findSlotById(id: string): Promise<AppointmentSlotEntity | null> {
    return this.appointmentSlotRepository.findOne({
      where: { id } as any,
      relations: ['appointmentDay', 'user', 'doctor', 'clinic'],
    });
  }

  async findAllSlots(): Promise<AppointmentSlotEntity[]> {
    return this.appointmentSlotRepository.find({
      order: { startTime: 'ASC' } as any,
    });
  }

  async updateSlot(
    id: string,
    attrs: Partial<AppointmentSlotEntity>,
  ): Promise<AppointmentSlotEntity> {
    const existing = await this.findSlotById(id);
    if (!existing) throw new NotFoundException('Slot not found');
    Object.assign(existing, attrs);
    return this.appointmentSlotRepository.save(existing as any);
  }

  async removeSlot(id: string): Promise<void> {
    await this.appointmentSlotRepository.delete(id);
  }

  // ==================== APPOINTMENT SLOT QUERY METHODS ====================

  async findAvailableSlots(
    doctorId: string,
    clinicId: string,
    date: Date,
  ): Promise<AppointmentSlotEntity[]> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    return this.appointmentSlotRepository.find({
      where: {
        doctorId,
        clinicId,
        startTime: Between(startOfDay, endOfDay) as any,
        isBooked: false,
        isBlocked: false,
      } as any,
      order: { startTime: 'ASC' } as any,
    });
  }

  async findSlotsByDay(
    appointmentDayId: string,
  ): Promise<AppointmentSlotEntity[]> {
    return this.appointmentSlotRepository.find({
      where: { appointmentDayId } as any,
      order: { slotNumber: 'ASC' } as any,
    });
  }

  async findSlotsByDoctorAndDate(
    doctorId: string,
    date: Date,
  ): Promise<AppointmentSlotEntity[]> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    return this.appointmentSlotRepository.find({
      where: {
        doctorId,
        startTime: Between(startOfDay, endOfDay) as any,
      } as any,
      order: { startTime: 'ASC' } as any,
    });
  }

  async bookSlot(
    slotId: string,
    userId: string,
  ): Promise<AppointmentSlotEntity> {
    const slot = await this.findSlotById(slotId);
    if (!slot) throw new NotFoundException('Slot not found');
    if (slot.isBooked) throw new Error('Slot is already booked');
    if (slot.isBlocked) throw new Error('Slot is blocked');

    slot.isBooked = true;
    slot.userId = userId;
    slot.status = appointment_status.BOOKED as any;
    return this.appointmentSlotRepository.save(slot as any);
  }

  async unbookSlot(slotId: string): Promise<AppointmentSlotEntity> {
    const slot = await this.findSlotById(slotId);
    if (!slot) throw new NotFoundException('Slot not found');

    slot.isBooked = false;
    slot.userId = null;
    slot.status = appointment_status.PENDING as any;
    return this.appointmentSlotRepository.save(slot as any);
  }

  async blockSlot(
    slotId: string,
    reason?: string,
  ): Promise<AppointmentSlotEntity> {
    const slot = await this.findSlotById(slotId);
    if (!slot) throw new NotFoundException('Slot not found');

    slot.isBlocked = true;
    if (reason) slot.blockedReason = reason;
    return this.appointmentSlotRepository.save(slot as any);
  }

  // ==================== APPOINTMENT DAY CRUD ====================

  async createDay(
    data: Partial<AppointmentDayEntity>,
  ): Promise<AppointmentDayEntity> {
    const entity = this.appointmentDayRepository.create(data as any);
    return this.appointmentDayRepository.save(entity as any);
  }

  async findDayById(id: string): Promise<AppointmentDayEntity | null> {
    return this.appointmentDayRepository.findOne({
      where: { id } as any,
      relations: ['slots', 'doctor', 'clinic'],
    });
  }

  async findAllDays(): Promise<AppointmentDayEntity[]> {
    return this.appointmentDayRepository.find({
      order: { date: 'DESC' } as any,
    });
  }

  async updateDay(
    id: string,
    attrs: Partial<AppointmentDayEntity>,
  ): Promise<AppointmentDayEntity> {
    const existing = await this.findDayById(id);
    if (!existing) throw new NotFoundException('Day not found');
    Object.assign(existing, attrs);
    return this.appointmentDayRepository.save(existing as any);
  }

  async removeDay(id: string): Promise<void> {
    await this.appointmentDayRepository.delete(id);
  }

  // ==================== APPOINTMENT DAY QUERY METHODS ====================

  async findDayByDoctorAndDate(
    doctorId: string,
    date: Date,
  ): Promise<AppointmentDayEntity | null> {
    return this.appointmentDayRepository.findOne({
      where: {
        doctorId,
        date: date as any,
      } as any,
    });
  }

  async findDaysByDoctor(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<AppointmentDayEntity[]> {
    const where: any = { doctorId };
    if (startDate && endDate) {
      where.date = Between(startDate, endDate);
    } else if (startDate) {
      where.date = MoreThanOrEqual(startDate);
    } else if (endDate) {
      where.date = LessThanOrEqual(endDate);
    }

    return this.appointmentDayRepository.find({
      where: where as any,
      order: { date: 'ASC' } as any,
    });
  }

  async findActiveDaysByDoctor(
    doctorId: string,
  ): Promise<AppointmentDayEntity[]> {
    return this.appointmentDayRepository.find({
      where: {
        doctorId,
        isActive: true,
      } as any,
      order: { date: 'ASC' } as any,
    });
  }

  // ==================== RECURRING PATTERN CRUD ====================

  async createPattern(
    data: Partial<RecurringPatternEntity>,
  ): Promise<RecurringPatternEntity> {
    const entity = this.recurringPatternRepository.create(data as any);
    return this.recurringPatternRepository.save(entity as any);
  }

  async findPatternById(id: string): Promise<RecurringPatternEntity | null> {
    return this.recurringPatternRepository.findOne({
      where: { id } as any,
      relations: ['recurringAppointments'],
    });
  }

  async findAllPatterns(): Promise<RecurringPatternEntity[]> {
    return this.recurringPatternRepository.find({
      order: { createdAt: 'DESC' } as any,
    });
  }

  async updatePattern(
    id: string,
    attrs: Partial<RecurringPatternEntity>,
  ): Promise<RecurringPatternEntity> {
    const existing = await this.findPatternById(id);
    if (!existing) throw new NotFoundException('Pattern not found');
    Object.assign(existing, attrs);
    return this.recurringPatternRepository.save(existing as any);
  }

  async removePattern(id: string): Promise<void> {
    await this.recurringPatternRepository.delete(id);
  }

  // ==================== RECURRING APPOINTMENT CRUD ====================

  async createRecurringAppointment(
    data: Partial<RecurringAppointmentEntity>,
  ): Promise<RecurringAppointmentEntity> {
    const entity = this.recurringAppointmentRepository.create(data as any);
    return this.recurringAppointmentRepository.save(entity as any);
  }

  async findRecurringAppointmentById(
    id: string,
  ): Promise<RecurringAppointmentEntity | null> {
    return this.recurringAppointmentRepository.findOne({
      where: { id } as any,
      relations: ['pattern', 'user', 'doctor', 'clinic'],
    });
  }

  async findAllRecurringAppointments(): Promise<RecurringAppointmentEntity[]> {
    return this.recurringAppointmentRepository.find({
      order: { createdAt: 'DESC' } as any,
    });
  }

  async updateRecurringAppointment(
    id: string,
    attrs: Partial<RecurringAppointmentEntity>,
  ): Promise<RecurringAppointmentEntity> {
    const existing = await this.findRecurringAppointmentById(id);
    if (!existing)
      throw new NotFoundException('Recurring appointment not found');
    Object.assign(existing, attrs);
    return this.recurringAppointmentRepository.save(existing as any);
  }

  async removeRecurringAppointment(id: string): Promise<void> {
    await this.recurringAppointmentRepository.delete(id);
  }

  // ==================== RECURRING APPOINTMENT QUERY METHODS ====================

  async findRecurringAppointmentsByUser(
    userId: string,
  ): Promise<RecurringAppointmentEntity[]> {
    return this.recurringAppointmentRepository.find({
      where: { userId } as any,
      relations: ['pattern'],
      order: { createdAt: 'DESC' } as any,
    });
  }

  async findActiveRecurringAppointments(): Promise<
    RecurringAppointmentEntity[]
  > {
    return this.recurringAppointmentRepository.find({
      where: { isActive: true } as any,
      relations: ['pattern'],
      order: { createdAt: 'DESC' } as any,
    });
  }

  async findRecurringAppointmentsByPattern(
    patternId: string,
  ): Promise<RecurringAppointmentEntity[]> {
    return this.recurringAppointmentRepository.find({
      where: { patternId } as any,
      relations: ['user', 'doctor', 'clinic'],
      order: { createdAt: 'DESC' } as any,
    });
  }

  async countDoctorAppointmentsInRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    statuses: appointment_status[],
  ): Promise<number> {
    if (!statuses?.length) {
      return 0;
    }

    return this.appointmentRepository
      .createQueryBuilder('appointment')
      .leftJoin('appointment.slot', 'slot')
      .where('appointment.doctorId = :doctorId', { doctorId })
      .andWhere('slot.startTime BETWEEN :startDate AND :endDate', {
        startDate,
        endDate,
      })
      .andWhere('appointment.status IN (:...statuses)', { statuses })
      .getCount();
  }

  async findDoctorAppointmentsWithSlotsInRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    statuses: appointment_status[],
  ): Promise<AppointmentEntity[]> {
    if (!statuses?.length) {
      return [];
    }

    return this.appointmentRepository
      .createQueryBuilder('appointment')
      .leftJoinAndSelect('appointment.slot', 'slot')
      .where('appointment.doctorId = :doctorId', { doctorId })
      .andWhere('slot.startTime < :endDate', { endDate })
      .andWhere('slot.endTime > :startDate', { startDate })
      .andWhere('appointment.status IN (:...statuses)', { statuses })
      .getMany();
  }
}
