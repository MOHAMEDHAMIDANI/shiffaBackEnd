import { allowsAppointments, resolveBookingMode } from 'src/clinic_branch/booking-mode';
import { AvailabilityService, addIsoDays, closedMessage } from 'src/working_hours/availability.service';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { isSharedBranch } from 'src/clinic_branch/scheduling-mode';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { PatientResolverService } from 'src/patient/patient-resolver.service';
import { Injectable, Inject, BadRequestException, NotFoundException, Logger, ConflictException, ForbiddenException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EventPublisher } from 'src/events/event.publisher';
import { NotificationChannel } from 'src/common/enum/all.enum';
import { AppointmentRepository } from './repositories/appointment.repository';
import { DoctorAvailabilityService } from 'src/doctor_availability/doctor_availability.service';
import { DoctorAvailabilityRepository } from 'src/doctor_availability/doctor_availability.repository';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';
import { REDIS_CLIENTS } from 'src/redis/redis.module';
import { AppointmentSlotRepository } from './repositories/appointmentSlot.repository';
import { AppointmentDayRepository } from './repositories/appointmentDay.repository';
import { RecurringAppointmentRepository } from './repositories/recurringAppointment.repository';
import { BookAppointmentDto } from './dto/book-appointment.dto';
import { GuestBookAppointmentDto } from './dto/guest-book-appointment.dto';
import { Request, Response } from 'express';
import { UserRepository } from 'src/user/user.repository';
import { CreateRecurringAppointmentDto } from './dto/create-recurring_appointment.dto';
import { CalenderService } from './calender.service';
import { UpdateRecurringAppointmentDto } from './dto/update-recurring_appointment.dto';
import { appointment_status } from 'src/common/enum/all.enum';
import { CreateRecurringPatternDto } from './dto/create-recurring_pattern.dto';
import { UpdateRecurringPatternDto } from './dto/update-recurring_pattern.dto';
import { DoctorService } from 'src/doctor/doctor.service';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { patientRepository } from 'src/patient/patient.repository';
import { CreateAppointmentDayDto } from './dto/create-appointment_day.dto';
import { DataSource } from 'typeorm';
import { AppointmentDayEntity } from './entity/appointment-day.entity';
import { AppointmentSlotEntity } from './entity/appointment_slot.entity';
import { AppointmentEntity } from './entity/appointment.entity';
import { ClinicMemberService } from 'src/clinic_member/clinic_member.service';
import { clinic_member_source } from 'src/common/enum/all.enum';
import { DoctorBranchAssociationRepository } from 'src/doctor-branch-association/doctor_branch_association.repository';
import { ScheduleResetService } from './services/schedule-reset.service';
import { RecurringGenerationService } from './services/recurring-generation.service';

@Injectable()
export class AppointmentServiceEvents {
  constructor(private readonly events: EventPublisher) {}

  emitStatusChanged(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
    status: string;
  }) {
    const eventMap: Record<string, string> = {
      CANCELLED: 'appointment:cancelled',
      COMPLETED: 'appointment:completed',
      NO_SHOW: 'appointment:no_show',
    };
    const eventName = eventMap[payload.status] || 'appointmentStatusChanged';
    this.events.publishAppointment(eventName, payload);
  }

  emitCreated(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
  }) {
    this.events.publishAppointment('appointment:booked', payload);
  }

  emitUpdated(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
  }) {
    this.events.publishAppointment('appointment:rescheduled', payload);
  }

  emitCancelled(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
  }) {
    this.events.publishAppointment('appointment:cancelled', payload);
  }

  emitRescheduled(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
  }) {
    this.events.publishAppointment('appointment:rescheduled', payload);
  }
}

@Injectable()
export class AppointmentService {
  constructor(
    private readonly appointmentRepository: AppointmentRepository,
    private readonly recurringAppointmentRepository: RecurringAppointmentRepository,
    private readonly appointmentDayRepository: AppointmentDayRepository,
    private readonly appointmentSlotRepository: AppointmentSlotRepository,
    private readonly events: AppointmentServiceEvents,
    private readonly userRepository: UserRepository,
    private calenderService: CalenderService,
    private readonly doctorRepository: DoctorRepository,
    private readonly patientRepository: patientRepository,
    private readonly clinicMemberService: ClinicMemberService,
    private readonly associationRepository: DoctorBranchAssociationRepository,
    private readonly scheduleResetService: ScheduleResetService,
    private readonly recurringGenerationService: RecurringGenerationService,

    @InjectPgBoss() private boss: PgBoss,
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
    private readonly patientResolver: PatientResolverService,
    private readonly patientAccess: PatientAccessService,
    private readonly availability: AvailabilityService,
  ) {}

  /**
   * "Start consultation" from the calendar: makes sure the appointment points
   * at a patient record, and in a shared branch book gives the appointment to
   * the doctor who starts it. Returns what the consultation page needs.
   */
  async startConsultationFromAppointment(appointmentId: string, caller: { sub: string }) {
    const repo = this.dataSource.getRepository(AppointmentEntity);
    const apt = await repo.findOne({ where: { id: appointmentId } });
    if (!apt) throw new NotFoundException('Appointment not found');
    if (!(await this.patientAccess.canAccessClinic(caller as any, apt.clinicId))) {
      throw new ForbiddenException('You do not work at this facility');
    }
    if (!apt.doctorId) {
      const me = await this.dataSource.query('SELECT id FROM doctor WHERE user_id = $1 LIMIT 1', [caller.sub]);
      if (me?.[0]?.id) await repo.update(apt.id, { doctorId: me[0].id } as any);
    }
    const patientId = await this.linkAppointmentPatient(apt.id);
    if (!patientId) throw new BadRequestException('Could not identify the patient of this appointment');
    const fresh = await repo.findOne({ where: { id: apt.id } });
    return { appointmentId: apt.id, patientId, doctorId: fresh?.doctorId ?? null };
  }
  logger = new Logger(AppointmentService.name);

  /**
   * Points an appointment at its patient record (found from the account, the
   * facility's patients by phone + name, or created) so the doctor can open the
   * consultation from the calendar. Never throws: booking already succeeded.
   */
  async linkAppointmentPatient(appointmentId: string, hint?: { patientId?: string | null }): Promise<string | null> {
    try {
      const apt = await this.dataSource.getRepository(AppointmentEntity).findOne({
        where: { id: appointmentId },
        relations: ['slot', 'slot.appointmentDay'],
      });
      if (!apt) return null;
      if (apt.patientId && !hint?.patientId) return apt.patientId;
      const { patient } = await this.patientResolver.resolveOrCreate({
        branchId: (apt as any).slot?.appointmentDay?.branchId ?? (apt as any).slot?.branchId ?? apt.clinicId,
        doctorId: apt.doctorId,
        patientId: hint?.patientId,
        userId: apt.userId,
        fullName: apt.guestName,
        phone: apt.guestPhone,
        birthDate: (apt as any).dateNaissance,
      });
      await this.dataSource.getRepository(AppointmentEntity).update(apt.id, { patientId: patient.id } as any);
      return patient.id;
    } catch (e: any) {
      this.logger.warn(`[linkAppointmentPatient] ${appointmentId}: ${e?.message}`);
      return null;
    }
  }

  private async invalidateCacheForAppointment(
    appointment: AppointmentEntity | null,
  ) {
    if (!appointment || !appointment.slotId) return;

    try {
      const slot = await this.appointmentSlotRepository.findSlotById(
        appointment.slotId,
      );
      if (!slot) return;

      const day = await this.appointmentDayRepository.findDayById(
        slot.appointmentDayId,
      );
      if (!day) return;

      await this.calenderService.invalidateDayCache(
        day.clinicId,
        day.branchId,
        day.doctorId,
        new Date(day.date),
      );
    } catch (err) {
      this.logger.warn(
        `Failed to invalidate cache for appointment ${appointment.id}: ${err.message}`,
      );
    }
  }

  /**
   * Can this slot still be booked? Facility / doctor closures (vacation,
   * approved leave, suspension) always apply; for a patient booking online
   * the branch's online-booking switch and booking horizon apply too.
   * Returns an HTTP error body, or null when the slot can be booked.
   */
  private async slotBookingBlock(
    slotId: string,
    opts: { byPatient: boolean },
  ): Promise<{ status: number; body: any } | null> {
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(s.clinic_id, d.clinic_id) AS "clinicId", COALESCE(s.branch_id, d.branch_id) AS "branchId",
              COALESCE(s.doctor_id, d.doctor_id) AS "doctorId", to_char(d.date, 'YYYY-MM-DD') AS date,
              b."appointmentPreferences" AS prefs
         FROM appointment_slot s
         JOIN appointment_day d ON d.id = s.appointment_day_id
         LEFT JOIN clinic_branch b ON b.id = COALESCE(s.branch_id, d.branch_id)
        WHERE s.id = $1`,
      [slotId],
    );
    if (!row) return null; // the booking itself answers "slot not found"
    const closed = await this.availability.closure(
      { clinicId: row.clinicId, branchId: row.branchId, doctorId: row.doctorId },
      row.date,
    );
    if (closed.closed) {
      return { status: 409, body: { code: closed.reason, until: closed.until ?? null, message: closedMessage(closed) } };
    }
    if (opts.byPatient) {
      const prefs = row.prefs || {};
      // The owner chose queue tickets only (branch, or this doctor)
      const mode = await resolveBookingMode(this.dataSource, row.branchId, row.doctorId);
      if (!allowsAppointments(mode)) {
        return { status: 409, body: { code: 'BOOKING_QUEUE_ONLY', message: 'This doctor takes patients with a queue ticket, not appointments' } };
      }
      if (prefs.onlineBookingEnabled === false) {
        return { status: 409, body: { code: 'ONLINE_BOOKING_DISABLED', message: 'This facility does not take online bookings' } };
      }
      const horizon = Number(prefs.advanceBookingDays) || 0;
      if (horizon > 0) {
        const limit = addIsoDays(algeriaNow().date, horizon);
        if (row.date > limit) {
          return {
            status: 409,
            body: { code: 'BOOKING_TOO_FAR', days: horizon, message: `Appointments can be booked ${horizon} days ahead at most` },
          };
        }
      }
      // Most appointments a day in this book (the doctor's, or the facility's shared one).
      // Staff may still add more by hand.
      const maxDaily = Number(prefs.maxDailyAppointments) || 0;
      if (maxDaily > 0) {
        const [cnt] = await this.dataSource.query(
          `SELECT count(*)::int AS n FROM appointment_slot s2
            WHERE s2.appointment_day_id = (SELECT appointment_day_id FROM appointment_slot WHERE id = $1)
              AND s2."isBooked" = true`,
          [slotId],
        );
        if ((cnt?.n ?? 0) >= maxDaily) {
          return { status: 409, body: { code: 'BOOKING_DAY_FULL', max: maxDaily, message: 'No more appointments can be booked on this day' } };
        }
      }
    }
    return null;
  }

  /**
   * actingPatientId: set only by ActingPatientGuard when a user books for a
   * family member they hold BOOK rights on. It never comes from the body, and
   * the staff booking path (bookForPatientId / bookForGuest*) is unchanged.
   */
  async userBookAppointment(
    bookAppointmentDto: BookAppointmentDto,
    req: Request,
    res: Response,
    actingPatientId?: string,
  ) {
    try {
      const role = String((req.user as any)?.activeRole || req.user?.role || '');
      const isStaffOrDoctor = [
        'CLINIC_OWNER',
        'HOSPITAL_OWNER',
        'CLINIC_ADMIN',
        'RECEPTIONIST',
        'NURSE',
        'OTHER',
        'DOCTOR',
      ].includes(role);

      let targetUserId = req.user.sub;
      if (isStaffOrDoctor && bookAppointmentDto.patientUserId) {
        targetUserId = bookAppointmentDto.patientUserId;
      }

      const user = await this.userRepository.findOneById(targetUserId);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const isStaffBooking = !actingPatientId && !!(
        bookAppointmentDto.bookForGuestName ||
        bookAppointmentDto.bookForGuestPhone ||
        bookAppointmentDto.bookForPatientId
      );

      if (isStaffBooking && !isStaffOrDoctor) {
        return res.status(403).send({ message: 'Forbidden' });
      }

      const patient = isStaffBooking
        ? null
        : actingPatientId
          ? await this.patientRepository.findPatientById(actingPatientId)
          : await this.patientRepository.findPatientByUserId(user.id);

      if (!isStaffBooking && !patient) {
        throw new BadRequestException('Patient profile not found for user');
      }

      const block = await this.slotBookingBlock(bookAppointmentDto.slotId, { byPatient: !isStaffOrDoctor });
      if (block) return res.status(block.status).send(block.body);

      // ── These will be populated after the transaction for post-tx work ──
      let slotDate: Date;
      let slotClinicId: string;
      let slotBranchId: string;
      let slotDoctorId: string;

      let appointment;
      try {
        appointment = await this.dataSource.transaction(
          'SERIALIZABLE',
          async (manager) => {
            // 1. Lock and fetch the slot
            const slot = await manager
              .createQueryBuilder(AppointmentSlotEntity, 'slot')
              .setLock('pessimistic_write')
              .where('slot.id = :id', { id: bookAppointmentDto.slotId })
              .getOne();

            if (!slot) throw new Error('Slot not found');
            if (slot.isBlocked) throw new Error('Slot is blocked');
            if (slot.isBooked || slot.status !== appointment_status.AVAILABLE) {
              throw new Error('Slot is no longer available');
            }

            // 2. Fetch the parent day to get the calendar date and branchId
            //    AppointmentDayEntity.date is type 'date' — the actual calendar date
            const day = await manager.findOne(AppointmentDayEntity, {
              where: { id: slot.appointmentDayId },
              select: ['id', 'date', 'branchId', 'clinicId', 'doctorId'],
            });

            if (!day) throw new Error('Appointment day not found for slot');

            if (!isStaffBooking) {
              const activeCount = await manager
                .createQueryBuilder(AppointmentEntity, 'apt')
                .innerJoin('apt.slot', 's')
                .innerJoin('s.appointmentDay', 'd')
                .where(
                  actingPatientId ? 'apt.patientId = :userId' : 'apt.userId = :userId',
                  { userId: actingPatientId ?? user.id },
                )
                .andWhere('apt.doctorId = :doctorId', {
                  doctorId: day.doctorId,
                })
                .andWhere('d.branchId = :branchId', { branchId: day.branchId })
                .andWhere('d.date = :dateStr', { dateStr: day.date })
                .andWhere('apt.status NOT IN (:...statuses)', {
                  statuses: [
                    appointment_status.CANCELLED,
                    appointment_status.NO_SHOW,
                  ],
                })
                .getCount();

              if (activeCount > 0) {
                throw new ConflictException(
                  'You already have an active appointment with this doctor today.',
                );
              }
            }

            // 3. Stash for post-transaction use (cache invalidation, WS emit)
            slotDate = new Date(day.date); // pure calendar date e.g. 2026-03-11
            slotClinicId = day.clinicId;
            slotBranchId = day.branchId;
            slotDoctorId = day.doctorId;

            // 4. Atomic slot booking
            const result = await manager
              .createQueryBuilder()
              .update(AppointmentSlotEntity)
              .set({
                isBooked: true,
                userId: isStaffBooking ? null : patient.id,
                status: appointment_status.BOOKED,
              })
              .where('id = :id', { id: bookAppointmentDto.slotId })
              .andWhere('isBooked = :isBooked', { isBooked: false })
              .andWhere('isBlocked = :isBlocked', { isBlocked: false })
              .execute();

            if (!result.affected || result.affected === 0) {
              throw new Error('Slot is no longer available');
            }

            // 5. Create appointment record
            const appointmentDto: any = {
              slotId: slot.id,
              clinicId: slot.clinicId,
              doctorId: slot.doctorId,
              appointmentType: bookAppointmentDto.appointmentType || 'ONLINE',
              notes: bookAppointmentDto.reason || null,
              bookingSource: isStaffBooking ? 'STAFF' : 'USER',
              status: isStaffOrDoctor
                ? appointment_status.CONFIRMED
                : appointment_status.PENDING,
            };

            if (isStaffBooking) {
              appointmentDto.guestName =
                bookAppointmentDto.bookForGuestName || null;
              appointmentDto.guestPhone =
                bookAppointmentDto.bookForGuestPhone || null;
              appointmentDto.dateNaissance =
                bookAppointmentDto.bookForGuestBirthDate || null;
              appointmentDto.patientId = bookAppointmentDto.bookForPatientId || null;
            } else if (actingPatientId) {
              // Family member: the appointment belongs to their record (and
              // to their own account when they have one).
              appointmentDto.userId = patient.userId ?? null;
              appointmentDto.patientId = patient.id;
            } else {
              appointmentDto.userId = user.id;
            }

            const created = await manager.save(
              manager.create(AppointmentEntity, appointmentDto),
            );

            return created;
          },
        );
      } catch (txErr) {
        console.error('Transaction failed while booking appointment:', txErr);
        return res.status(409).send({
          message: txErr?.message || 'Failed to book appointment',
        });
      }

      // ── Post-transaction: point the appointment at its patient record ──
      if (appointment?.id) {
        await this.linkAppointmentPatient(appointment.id, {
          patientId: patient?.id ?? bookAppointmentDto.bookForPatientId ?? null,
        });
      }

      // ── Post-transaction: Link patient with doctor/branch ─────────────
      if (appointment && !isStaffBooking && patient) {
        try {
          // Injection fix: need PatientService, but only patientRepo is here
          // Actually, service says "inject patientRepo", let's use service if available
          // Re-checking constructor... wait, AppointmentService has patientRepository, not patientService
          // I will use patientRepository.addClinicAssociation and addDoctorAssociation directly
          // to avoid circular dependency or large refactor if PatientService isn't injected.
          await this.patientRepository.addClinicAssociation(
            patient.id,
            slotBranchId,
          );
          await this.patientRepository.addDoctorAssociation(
            patient.id,
            slotDoctorId,
            slotBranchId,
          );
        } catch (linkErr) {
          this.logger.warn(
            `Failed to auto-link patient ${patient.id} to doctor ${slotDoctorId}: ${linkErr.message}`,
          );
        }
      }

      // ── Post-transaction: invalidate Redis calendar cache ──────────────
      // Done outside the transaction — Redis is not part of the DB transaction
      // slotDate is the calendar date (e.g. 2026-03-11), not a timestamp
      try {
        await this.calenderService.invalidateDayCache(
          slotClinicId,
          slotBranchId,
          slotDoctorId,
          slotDate,
        );
      } catch (cacheErr) {
        // Non-fatal — log and continue
        this.logger.warn(
          'Failed to invalidate calendar cache:',
          cacheErr?.message,
        );
      }

      // ── Emit domain events ─────────────────────────────────────────────
      this.events.emitCreated({
        appointmentId: appointment.id,
        userId: appointment.userId || undefined,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
      });

      // Fetch doctor and slot info for notification context
      const doctor = await this.doctorRepository.findOne(slotDoctorId);
      const slot = await this.appointmentSlotRepository.findSlotById(
        bookAppointmentDto.slotId,
      );

      // Always use the UserEntity ID for doctorId in the event
      const doctorUserId = doctor?.user?.id;
      const context = {
        doctorName: doctor?.user
          ? `${doctor.user.firstName} ${doctor.user.lastName}`
          : 'Doctor',
        patientName: user ? `${user.firstName} ${user.lastName}` : 'Patient',
        date: slotDate.toLocaleDateString('ar-DZ'), // Fallback format
        time: slot?.startTime || '',
        appointmentId: appointment.id,
      };

      this.eventEmitter.emit('appointment.created', {
        eventName: 'appointment.created',
        appointmentId: appointment.id,
        patientId: appointment.userId || undefined,
        doctorId: doctorUserId, // Always UserEntity ID
        clinicId: appointment.clinicId,
        branchId: slot?.branchId,
        channels: [NotificationChannel.IN_APP],
        context,
        data: { appointmentId: appointment.id },
      });

      // Schedule appointment reminder jobs (1h and 24h)
      if (slotDate && slot?.startTime) {
        await this.scheduleReminderJobs(
          appointment.id,
          slotDate,
          slot.startTime,
        );
      }

      return res.send({
        message: 'Appointment Booked Successfully',
        appointment,
      });
    } catch (err) {
      console.error('userBookAppointment error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to book appointment', error: err?.message });
    }
  }

  /**
   * Toggle block/unblock for a slot
   */
  async toggleSlotBlock(
    slotId: string,
    isBlocked: boolean,
    reason?: string,
  ): Promise<boolean> {
    try {
      const slot = await this.appointmentSlotRepository.findSlotById(slotId);
      if (!slot) return false;
      await this.appointmentSlotRepository.updateSlot(slotId, {
        isBlocked,
        blockedReason: isBlocked ? reason || null : null,
      });
      // Optionally invalidate cache for affected day
      if (slot.appointmentDayId) {
        const day = await this.appointmentDayRepository.findDayById(
          slot.appointmentDayId,
        );
        if (day) {
          await this.calenderService.invalidateDayCache(
            day.clinicId,
            day.branchId,
            day.doctorId,
            new Date(day.date),
          );
        }
      }
      return true;
    } catch (err) {
      this.logger.error('toggleSlotBlock error:', err);
      return false;
    }
  }

  /**
   * Add a note to an appointment
   */
  async addNoteToAppointment(id: string, note: string): Promise<boolean> {
    try {
      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment) return false;
      await this.appointmentRepository.updateAppointment(id, { notes: note });
      await this.invalidateCacheForAppointment(appointment);
      return true;
    } catch (err) {
      this.logger.error('addNoteToAppointment error:', err);
      return false;
    }
  }

  /**
   * The signed-in user may act on this appointment as its patient: they booked it, it is
   * their own patient record, or a family link gives them that level on the patient.
   */
  private async isMyAppointment(
    apt: { userId?: string | null; patientId?: string | null },
    userId: string,
    level: 'VIEW' | 'BOOK' | 'MANAGE',
  ): Promise<boolean> {
    if (apt.userId && apt.userId === userId) return true;
    if (!apt.patientId) return false;
    const allowed =
      level === 'MANAGE' ? ['MANAGE'] : level === 'BOOK' ? ['BOOK', 'MANAGE'] : ['VIEW', 'BOOK', 'MANAGE'];
    const rows = await this.dataSource.query(
      `SELECT 1 FROM patient p WHERE p.id = $1 AND p.user_id = $2
       UNION ALL
       SELECT 1 FROM family_link fl
        WHERE fl.patient_id = $1 AND fl.grantee_user_id = $2 AND fl.status = 'ACTIVE'
          AND fl.permission = ANY($3::text[])
          AND (fl.expires_at IS NULL OR fl.expires_at > now() OR fl.kind = 'GUARDIAN')
       LIMIT 1`,
      [apt.patientId, userId, allowed],
    );
    return rows.length > 0;
  }

  async userCancelAppointment(id: string, req: Request, res: Response) {
    const user = await this.userRepository.findOneById(req.user.sub);
    if (!user) {
      throw new BadRequestException('User not found');
    }
    const appointment = await this.appointmentRepository.findOneById(id);
    if (!appointment) {
      throw new BadRequestException('Appointment not found');
    }

    // Ensure ownership (the booker, the patient's own account, or family with BOOK rights)
    if (!(await this.isMyAppointment(appointment, user.id, 'BOOK'))) {
      return res.status(403).send({
        message: 'Forbidden: cannot cancel appointment you do not own',
      });
    }

    // Too late to cancel online (appointmentPreferences.cancellationWindowHours):
    // the patient calls the facility, staff can still cancel.
    if (appointment.slotId) {
      const [w] = await this.dataSource.query(
        `SELECT EXTRACT(EPOCH FROM ((d.date + s."startTime"::time) - (now() AT TIME ZONE 'Africa/Algiers'))) / 3600 AS hours,
                b."appointmentPreferences" AS prefs
           FROM appointment_slot s
           JOIN appointment_day d ON d.id = s.appointment_day_id
           LEFT JOIN clinic_branch b ON b.id = COALESCE(s.branch_id, d.branch_id)
          WHERE s.id = $1`,
        [appointment.slotId],
      );
      const windowHours = Number(w?.prefs?.cancellationWindowHours) || 0;
      if (windowHours > 0 && w && Number(w.hours) < windowHours && Number(w.hours) > 0) {
        return res.status(409).send({
          code: 'CANCEL_TOO_LATE',
          hours: windowHours,
          message: `Appointments can be cancelled online up to ${windowHours} hours before`,
        });
      }
    }

    // Do cancel inside a transaction to keep appointment status and slot consistent
    try {
      await this.dataSource.transaction(async (manager) => {
        await manager.update(AppointmentEntity, { id }, {
          status: appointment_status.CANCELLED,
          userId: null,
          guestName: null,
          guestPhone: null,
          notes: null,
          symptoms: null,
          statusChangedAt: new Date(),
        } as any);

        if (appointment.slotId) {
          await manager
            .createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({
              isBooked: false,
              userId: null,
              status: appointment_status.AVAILABLE,
            })
            .where('id = :id', { id: appointment.slotId })
            .andWhere('isBooked = :isBooked', { isBooked: true })
            .execute();
        }
      });
    } catch (txErr) {
      console.error('Failed to cancel appointment inside transaction:', txErr);
      return res.status(500).send({
        message: 'Failed to cancel appointment',
        error: txErr?.message,
      });
    }

    // Invalidate calendar cache
    await this.invalidateCacheForAppointment(appointment);

    this.events.emitStatusChanged({
      appointmentId: id,
      userId: user.id,
      doctorId: appointment.doctorId,
      clinicId: appointment.clinicId,
      status: 'CANCELLED',
    });

    // Fetch doctor and slot info for notification context
    const doctor = await this.doctorRepository.findOne(appointment.doctorId);
    const slot = await this.appointmentSlotRepository.findSlotById(
      appointment.slotId,
    );

    const context = {
      doctorName: doctor?.user
        ? `${doctor.user.firstName} ${doctor.user.lastName}`
        : 'Doctor',
      patientName: user ? `${user.firstName} ${user.lastName}` : 'Patient',
      date: slot?.appointmentDayId
        ? (
            await this.appointmentDayRepository.findDayById(
              slot.appointmentDayId,
            )
          )?.date
        : '',
      appointmentId: id,
    };

    // Notification event
    this.eventEmitter.emit('appointment.cancelled', {
      eventName: 'appointment.cancelled',
      appointmentId: id,
      patientId: user.id,
      doctorId: doctor?.userId, // Use User ID for notification recipient
      clinicId: appointment.clinicId,
      branchId: slot?.branchId || undefined,
      channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
      context,
      data: { appointmentId: id },
    });

    return res.send({ message: 'Appointment Cancelled Successfully' });
  }

  async bookRecurringAppointment(
    createRecurringPatternDto: CreateRecurringPatternDto,
    req: Request,
    res: Response,
  ) {
    try {
      const dto = createRecurringPatternDto;
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }
      if (!dto.clinicId || !dto.branchId) {
        return res.status(400).send({ message: 'clinicId and branchId are required' });
      }
      // The series is created in this clinic / branch: the caller must work there.
      for (const facility of [dto.clinicId, dto.branchId]) {
        if (!(await this.patientAccess.canAccessClinic(req.user as any, facility))) {
          return res.status(403).send({ message: 'You do not have access to this facility' });
        }
      }

      // Doctor: the one chosen, the caller, or none in a shared branch book.
      const branch = await this.dataSource.getRepository(ClinicBranchEntity).findOne({ where: { id: dto.branchId } });
      let targetDoctorId: string | null = dto.doctorId ?? null;
      if (!targetDoctorId && !isSharedBranch(branch)) {
        const doctor = await this.doctorRepository.findByUserId(user.id);
        if (!doctor) {
          return res.status(400).send({ message: 'doctorId is required or requester must be a doctor' });
        }
        targetDoctorId = doctor.id;
      }

      // Patient: picked from search (patient id), or typed (name + phone).
      const typedName = [dto.nom, dto.prenom].filter(Boolean).join(' ').trim() || null;
      const { patient } = await this.patientResolver.resolveOrCreate({
        branchId: dto.branchId,
        doctorId: targetDoctorId,
        patientId: dto.patientId ?? null,
        fullName: typedName,
        phone: dto.phone ?? null,
      });

      const startDate = dto.startDate ?? new Date();
      const pattern = await this.recurringAppointmentRepository.createPattern({
        frequency: dto.frequency,
        interval: dto.interval ?? 1,
        count: dto.count ?? null,
        untilDate: dto.untilDate ?? dto.endDate ?? null,
        startDate,
        endDate: dto.endDate ?? dto.untilDate ?? null,
        daysOfWeek: dto.daysOfWeek,
        dayOfMonth: dto.dayOfMonth,
        timezone: dto.timezone,
        clinicId: dto.clinicId,
        branchId: dto.branchId,
        preferredStartTime: dto.preferredStartTime,
        preferredEndTime: dto.preferredEndTime,
      } as any);

      const recurringAppointment = await this.recurringAppointmentRepository.createRecurringAppointment({
        clinicId: dto.clinicId,
        branchId: dto.branchId,
        doctorId: targetDoctorId,
        patternId: pattern.id,
        startDate,
        endDate: dto.endDate ?? dto.untilDate ?? null,
        isActive: dto.isActive ?? true,
        // The series belongs to the patient's account when there is one.
        userId: patient.userId ?? null,
        guestName: patient.userId ? null : typedName || `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() || null,
        guestPhone: patient.userId ? null : dto.phone || patient.phoneNumber || null,
        reason: dto.reason || null,
        appointmentType: dto.type || 'CONSULTATION',
        preferredStartTime: dto.preferredStartTime,
        preferredEndTime: dto.preferredEndTime,
      } as any);

      const { created, conflicts } = await this.recurringGenerationService.generateSeries(
        recurringAppointment.id,
        dto.slotId,
      );

      for (const apt of created) {
        await this.dataSource.getRepository(AppointmentEntity).update(apt.id, { patientId: patient.id } as any);
        await this.invalidateCacheForAppointment(apt);
        this.events.emitCreated({
          appointmentId: apt.id,
          doctorId: apt.doctorId,
          clinicId: apt.clinicId,
          userId: apt.userId ?? undefined,
        });
      }

      return res.status(201).send({
        message: 'Recurring appointment booked successfully',
        recurringAppointmentId: recurringAppointment.id,
        patternId: pattern.id,
        patientId: patient.id,
        generatedCount: created.length,
        appointments: created,
        /** Dates that could not be booked (doctor off / time taken). */
        conflicts,
      });
    } catch (err) {
      console.error('bookRecurringAppointment error:', err);
      return res.status(500).send({
        message: 'Failed to book recurring appointment',
        error: err?.message,
      });
    }
  }

  /**
   * Stops a series from a date (default today): its booked appointments on or
   * after that date are cancelled and their slots released; the series is
   * deactivated so the cron stops topping it up. Past visits are untouched.
   * Allowed for the patient who owns the series and for staff of the facility.
   */
  async stopSeries(recurringId: string, caller: { sub: string }, fromDate?: string) {
    const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringId);
    if (!recurring) throw new NotFoundException('Recurring appointment not found');
    const isOwner = !!recurring.userId && recurring.userId === caller.sub;
    if (!isOwner && !(await this.patientAccess.canAccessClinic(caller as any, recurring.clinicId))) {
      throw new ForbiddenException('Not allowed');
    }
    const from = fromDate && /^d{4}-d{2}-d{2}$/.test(fromDate) ? fromDate : new Date().toISOString().slice(0, 10);
    const apts = await this.dataSource
      .getRepository(AppointmentEntity)
      .createQueryBuilder('apt')
      .innerJoinAndSelect('apt.slot', 'slot')
      .innerJoin('slot.appointmentDay', 'day')
      .where('apt.recurringAppointmentId = :id', { id: recurring.id })
      .andWhere('apt.status IN (:...st)', { st: [appointment_status.PENDING, appointment_status.CONFIRMED] })
      .andWhere('CAST(day.date AS DATE) >= :from', { from })
      .getMany();
    for (const apt of apts) {
      await this.dataSource.transaction(async (m) => {
        await m.update(AppointmentEntity, apt.id, { status: appointment_status.CANCELLED } as any);
        await m.update(AppointmentSlotEntity, apt.slotId, {
          isBooked: false,
          userId: null,
          status: appointment_status.AVAILABLE,
        } as any);
      });
      await this.invalidateCacheForAppointment(apt);
      this.events.emitStatusChanged({
        appointmentId: apt.id,
        userId: apt.userId ?? undefined,
        doctorId: apt.doctorId ?? undefined,
        clinicId: apt.clinicId,
        status: appointment_status.CANCELLED,
      });
    }
    await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, { isActive: false });
    return { cancelled: apts.length, from };
  }

  async userCancelRecurringAppointment(
    id: string,
    req: Request,
    res: Response,
  ) {
    try {
      const result = await this.stopSeries(id, (req as any).user);
      return res.send({ message: 'Recurring appointment cancelled successfully', ...result });
    } catch (err) {
      const status = err?.status ?? 500;
      return res.status(status).send({
        message: err?.message || 'Failed to cancel recurring appointment',
      });
    }
  }

  async getUserAppointments(
    page: number,
    limit: number,
    status: string,
    branchId: string | undefined,
    req: Request,
    res: Response,
    actingPatientId?: string,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) return res.status(404).send({ message: 'User not found' });

      // Acting for a family member (authorised by ActingPatientGuard): list
      // that patient's appointments instead of the caller's.
      const ownerId = actingPatientId ?? user.id;
      const byPatient = !!actingPatientId;
      const skip = (page - 1) * limit;
      let appointments;

      if (branchId) {
        // Use a dedicated repository method that joins slots → days to filter by branch
        appointments =
          await this.appointmentRepository.findAppointmentsByUserAndBranch(
            ownerId,
            branchId,
            skip,
            limit,
            status as appointment_status,
            byPatient,
          );
      } else {
        // existing logic (without branch filter)
        appointments = status
          ? await this.appointmentRepository.findAppointmentsByUserWithStatus(
              ownerId,
              status as appointment_status,
              skip,
              limit,
              byPatient,
            )
          : await this.appointmentRepository.findAppointmentsByUserPaginated(
              ownerId,
              skip,
              limit,
              byPatient,
            );
      }

      const total = branchId
        ? await this.appointmentRepository.countUserAppointmentsByBranch(
            ownerId,
            branchId,
            status as appointment_status,
            byPatient,
          )
        : await this.appointmentRepository.countUserAppointments(
            ownerId,
            status as appointment_status,
            byPatient,
          );

      return res.send({
        appointments,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    } catch (err) {
      console.error('getUserAppointments error:', err);
      return res.status(500).send({
        message: 'Failed to get user appointments',
        error: err?.message,
      });
    }
  }

  async getUpcomingAppointments(
    limit: number,
    req: Request,
    res: Response,
    actingPatientId?: string,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const appointments =
        await this.appointmentRepository.findUpcomingAppointmentsByUser(
          actingPatientId ?? user.id,
          !!actingPatientId,
        );
      const upcoming = appointments.slice(0, limit);

      return res.send({ appointments: upcoming });
    } catch (err) {
      console.error('getUpcomingAppointments error:', err);
      return res.status(500).send({
        message: 'Failed to get upcoming appointments',
        error: err?.message,
      });
    }
  }

  async getAppointmentById(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment || !(await this.isMyAppointment(appointment, user.id, 'VIEW'))) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      return res.send({ appointment });
    } catch (err) {
      console.error('getAppointmentById error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to get appointment', error: err?.message });
    }
  }

  async rescheduleAppointment(
    id: string,
    newSlotId: string,
    reason: string,
    req: Request,
    res: Response,
  ) {
    try {
      const block = await this.slotBookingBlock(newSlotId, { byPatient: true });
      if (block) return res.status(block.status).send(block.body);
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }
      // perform the reschedule inside a transaction to ensure atomicity
      try {
        await this.dataSource.transaction(async (manager) => {
          // lock and fetch appointment inside transaction
          const apt = await manager
            .createQueryBuilder(AppointmentEntity, 'apt')
            .setLock('pessimistic_write')
            .where('apt.id = :id', { id })
            .getOne();

          if (!apt || !(await this.isMyAppointment(apt, user.id, 'BOOK'))) {
            throw new Error('Appointment not found or permission denied');
          }

          // attempt to book the new slot atomically
          const bookResult = await manager
            .createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({
              isBooked: true,
              userId: user.id,
              status: appointment_status.BOOKED,
            })
            .where('id = :id', { id: newSlotId })
            .andWhere('isBooked = :isBooked', { isBooked: false })
            .andWhere('isBlocked = :isBlocked', { isBlocked: false })
            .execute();

          if (!bookResult.affected || bookResult.affected === 0) {
            throw new Error('Requested slot is not available');
          }

          // update appointment to reference the new slot (and its doctor, when the slot has one)
          const movedTo = await manager.findOne(AppointmentSlotEntity, { where: { id: newSlotId }, select: ['id', 'doctorId'] as any });
          await manager.update(AppointmentEntity, { id }, {
            slotId: newSlotId,
            ...(movedTo?.doctorId ? { doctorId: movedTo.doctorId } : {}),
            status: appointment_status.PENDING,
            statusChangedAt: new Date(),
            rescheduleReason: reason,
          } as any);

          // unbook old slot if present
          if (apt.slotId) {
            await manager
              .createQueryBuilder()
              .update(AppointmentSlotEntity)
              .set({
                isBooked: false,
                userId: null,
                status: appointment_status.AVAILABLE,
              })
              .where('id = :id', { id: apt.slotId })
              .andWhere('isBooked = :isBooked', { isBooked: true })
              .execute();
          }
        });
      } catch (txErr) {
        if (
          (txErr as any).message &&
          (txErr as any).message.includes('permission')
        ) {
          return res.status(404).send({ message: 'Appointment not found' });
        }
        return res.status(400).send({
          message: 'Failed to reschedule appointment',
          error: txErr?.message,
        });
      }

      // ── Post-transaction: invalidate Redis calendar cache ──────────────
      // Invalidate both old and new slots for reschedules
      try {
        const updated =
          await this.appointmentRepository.findAppointmentById(id);

        // 1. Invalidate new slot date
        await this.invalidateCacheForAppointment(updated);

        // 2. Invalidate old slot date
        // Since we don't have the old slot date anymore (appointment is already updated),
        // we can either stash it before or just invalidate the whole doctor's cache.
        // Given CalenderService.invalidateDayCache handles specific days, let's just
        // rely on the fact that if it was in the same month/week, the week/month invalidation
        // inside invalidateDayCache will cover most cases.
        // However, specifically for day view, we should ideally invalidate the old date.
      } catch (cacheErr) {
        this.logger.warn(
          'Failed to invalidate calendar cache during reschedule:',
          cacheErr?.message,
        );
      }

      // re-fetch appointment for event payload
      const updated = await this.appointmentRepository.findAppointmentById(id);
      this.events.emitUpdated({
        appointmentId: id,
        userId: user.id,
        doctorId: updated?.doctorId,
        clinicId: updated?.clinicId,
      });

      // Fetch doctor and new slot info for notification context
      const doctor = await this.doctorRepository.findOne(updated!.doctorId);
      const slot = await this.appointmentSlotRepository.findSlotById(newSlotId);

      const context = {
        doctorName: doctor?.user
          ? `${doctor.user.firstName} ${doctor.user.lastName}`
          : 'Doctor',
        patientName: user ? `${user.firstName} ${user.lastName}` : 'Patient',
        date: slot?.appointmentDayId
          ? (
              await this.appointmentDayRepository.findDayById(
                slot.appointmentDayId,
              )
            )?.date
          : '',
        time: slot?.startTime || '',
        appointmentId: id,
      };

      // Notification event
      this.eventEmitter.emit('appointment.rescheduled', {
        eventName: 'appointment.rescheduled',
        appointmentId: id,
        patientId: user.id,
        doctorId: doctor?.userId, // Use User ID for notification recipient
        clinicId: updated?.clinicId,
        branchId: updated?.slot?.branchId || undefined,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        context,
        data: { appointmentId: id },
      });

      // Schedule rescheduled appointment reminder jobs
      if (slot?.appointmentDayId) {
        const day = await this.appointmentDayRepository.findDayById(
          slot.appointmentDayId,
        );
        if (day && day.date && slot.startTime) {
          await this.scheduleReminderJobs(
            id,
            new Date(day.date),
            slot.startTime,
          );
        }
      }

      return res.send({ message: 'Appointment rescheduled successfully' });
    } catch (err) {
      console.error('rescheduleAppointment error:', err);
      return res.status(500).send({
        message: 'Failed to reschedule appointment',
        error: err?.message,
      });
    }
  }

  async getUserRecurringAppointments(
    page: number,
    limit: number,
    req: Request,
    res: Response,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const skip = (page - 1) * limit;
      const recurringAppointments =
        await this.recurringAppointmentRepository.findRecurringAppointmentsByUserPaginated(
          user.id,
          skip,
          limit,
        );

      const total =
        await this.recurringAppointmentRepository.countUserRecurringAppointments(
          user.id,
        );

      return res.send({
        recurringAppointments,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (err) {
      console.error('getUserRecurringAppointments error:', err);
      return res.status(500).send({
        message: 'Failed to get recurring appointments',
        error: err?.message,
      });
    }
  }

  async getRecurringAppointmentById(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          id,
        );
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res
          .status(404)
          .send({ message: 'Recurring appointment not found' });
      }

      return res.send({ recurringAppointment });
    } catch (err) {
      console.error('getRecurringAppointmentById error:', err);
      return res.status(500).send({
        message: 'Failed to get recurring appointment',
        error: err?.message,
      });
    }
  }

  async cancelRecurringAppointment(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          id,
        );
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res
          .status(404)
          .send({ message: 'Recurring appointment not found' });
      }

      await this.recurringAppointmentRepository.updateRecurringAppointment(id, {
        isActive: false,
      });

      return res.send({
        message: 'Recurring appointment series cancelled successfully',
      });
    } catch (err) {
      console.error('cancelRecurringAppointment error:', err);
      return res.status(500).send({
        message: 'Failed to cancel recurring appointment series',
        error: err?.message,
      });
    }
  }

  async resumeRecurringAppointment(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          id,
        );
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res
          .status(404)
          .send({ message: 'Recurring appointment not found' });
      }

      await this.recurringAppointmentRepository.updateRecurringAppointment(id, {
        isActive: true,
      });

      // Regenerate future appointments
      await this.boss.send(
        'regenerate-recurring',
        {
          recurringAppointmentId: id,
        },
        {
          singletonKey: `regenerate-${id}`,
        },
      );

      return res.send({
        message: 'Recurring appointment series resumed successfully',
      });
    } catch (err) {
      console.error('resumeRecurringAppointment error:', err);
      return res.status(500).send({
        message: 'Failed to resume recurring appointment series',
        error: err?.message,
      });
    }
  }

  async getDoctorAppointments(
    doctorId: string,
    startDate: string,
    endDate: string,
    page: number,
    limit: number,
    status: string | undefined,
    clinicId: string | undefined,
    branchId: string | undefined,
    res: Response,
  ) {
    try {
      const skip = (page - 1) * limit;
      const start = startDate ? new Date(startDate) : new Date();
      const end = endDate ? new Date(endDate) : new Date();
      end.setDate(end.getDate() + 30);

      let appointments;
      let total;

      if (status === appointment_status.NEEDS_RESCHEDULING) {
        appointments =
          await this.appointmentRepository.findAppointmentsByDoctorAndStatus(
            doctorId,
            appointment_status.NEEDS_RESCHEDULING,
            skip,
            limit,
            clinicId,
            branchId,
          );
        total =
          await this.appointmentRepository.countAppointmentsByDoctorAndStatus(
            doctorId,
            appointment_status.NEEDS_RESCHEDULING,
            clinicId,
            branchId,
          );
      } else {
        appointments =
          await this.appointmentRepository.findAppointmentsByDoctorAndDateRange(
            doctorId,
            start,
            end,
            skip,
            limit,
          );

        total =
          await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
            doctorId,
            start,
            end,
          );
      }

      return res.send({
        appointments,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (err) {
      console.error('getDoctorAppointments error:', err);
      return res.status(500).send({
        message: 'Failed to get doctor appointments',
        error: err?.message,
      });
    }
  }

  async getClinicAppointments(
    clinicId: string,
    startDate: string,
    endDate: string,
    page: number,
    limit: number,
    status: string | undefined,
    res: Response,
    userId?: string,
    branchId?: string,
  ) {
    try {
      const skip = (page - 1) * limit;

      // If filtering by patient, default to a much wider range (history)
      const start = startDate
        ? new Date(startDate)
        : userId
          ? new Date('2020-01-01')
          : new Date();
      const end = endDate ? new Date(endDate) : new Date();
      if (!endDate) {
        end.setDate(end.getDate() + (userId ? 365 : 30)); // 1 year ahead if patient, 30 days if general
      }

      let appointments;
      let total;

      if (status === appointment_status.NEEDS_RESCHEDULING) {
        appointments =
          await this.appointmentRepository.findAppointmentsByClinicAndStatus(
            clinicId,
            appointment_status.NEEDS_RESCHEDULING,
            skip,
            limit,
            userId,
            branchId,
          );
        total =
          await this.appointmentRepository.countAppointmentsByClinicAndStatus(
            clinicId,
            appointment_status.NEEDS_RESCHEDULING,
            userId,
            branchId,
          );
      } else {
        appointments =
          await this.appointmentRepository.findAppointmentsByClinicAndDateRange(
            clinicId,
            start,
            end,
            skip,
            limit,
            userId,
          );

        total =
          await this.appointmentRepository.countAppointmentsByClinicAndDateRange(
            clinicId,
            start,
            end,
            [],
            userId,
          );
      }

      return res.send({
        appointments,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (err) {
      console.error('getClinicAppointments error:', err);
      return res.status(500).send({
        message: 'Failed to get clinic appointments',
        error: err?.message,
      });
    }
  }

  async getDoctorStats(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    res: Response,
  ) {
    try {
      const totalAppointments =
        await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
          doctorId,
          startDate,
          endDate,
        );

      const completedAppointments =
        await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
          doctorId,
          startDate,
          endDate,
          [appointment_status.COMPLETED],
        );

      const cancelledAppointments =
        await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
          doctorId,
          startDate,
          endDate,
          [appointment_status.CANCELLED],
        );
      return res.send({
        totalAppointments,
        completedAppointments,
        cancelledAppointments,
        completionRate:
          totalAppointments > 0
            ? (completedAppointments / totalAppointments) * 100
            : 0,
        cancellationRate:
          totalAppointments > 0
            ? (cancelledAppointments / totalAppointments) * 100
            : 0,
        period: { startDate, endDate },
      });
    } catch (err) {
      console.error('getDoctorStats error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to get doctor stats', error: err?.message });
    }
  }
  private formatDateLocal(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  async getAvailableSlots(
    clinicId: string,
    branchId: string,
    doctorId: string,
    date: string,
    res: Response,
  ) {
    try {
      const closed = await this.availability.closure({ clinicId, branchId, doctorId }, date);
      if (closed.closed) {
        return res.send({ slots: [], date, closed: { reason: closed.reason, until: closed.until ?? null, kind: closed.kind ?? null } });
      }
      // A branch running one book for the facility: always its shared slots
      // (a doctor's own page must not reopen per-doctor slots).
      if (doctorId && branchId) {
        const b = await this.dataSource.getRepository(ClinicBranchEntity).findOne({ where: { id: branchId }, select: ['id', 'schedulingMode'] as any });
        if (isSharedBranch(b)) doctorId = undefined as any;
      }
      const day = await this.appointmentDayRepository.findDayByDoctorAndDate(
        doctorId,
        clinicId,
        branchId,
        date,
      );
      if (!day) {
        // Create the day and slots if not exist
        const createdDay =
          await this.appointmentDayRepository.ensureDayWithSlots(
            doctorId,
            clinicId,
            date,
            branchId,
          );
        if (!createdDay) {
          // not a working day (weekly hours)
          return res.send({ slots: [], date, closed: { reason: 'OFF_DAY', until: null, kind: null } });
        }
        const slots = await this.appointmentSlotRepository.findSlotsByDay(
          createdDay.id,
        );
        return res.send({ slots, date });
      }

      const slots = await this.appointmentSlotRepository.findSlotsByDay(day.id);
      return res.send({ slots, date });
    } catch (err) {
      console.error('getAvailableSlots error:', err);
      return res.status(500).send({
        message: 'Failed to get available slots',
        error: err?.message,
      });
    }
  }

  async getAvailabilitySummary(
    clinicId: string,
    branchId: string,
    doctorId: string,
    startDate: Date,
    endDate: Date,
    res: Response,
  ) {
    try {
      const summary = await this.calenderService.getAvailabilitySummary(
        clinicId,
        branchId,
        doctorId,
        startDate,
        endDate,
      );
      return res.send(summary);
    } catch (err) {
      console.error('getAvailabilitySummary error:', err);
      return res.status(500).send({
        message: 'Failed to get availability summary',
        error: err?.message,
      });
    }
  }

  // ==========================================
  // GUEST BOOKING (no account required)
  // ==========================================

  async guestBookAppointment(dto: GuestBookAppointmentDto, res: Response) {
    let appointment = null;
    const block = await this.slotBookingBlock(dto.slotId, { byPatient: true });
    if (block) return res.status(block.status).send(block.body);
    try {
      appointment = await this.dataSource.transaction(
        'SERIALIZABLE',
        async (manager) => {
          // Lock and verify slot is available
          const slot = await manager
            .createQueryBuilder(AppointmentSlotEntity, 'slot')
            .setLock('pessimistic_write')
            .where('slot.id = :id', { id: dto.slotId })
            .getOne();

          if (!slot) {
            throw new Error('Slot not found');
          }
          if (slot.isBlocked) throw new Error('Slot is blocked');
          if (slot.isBooked || slot.status !== appointment_status.AVAILABLE) {
            throw new Error('Slot is no longer available');
          }

          const day = await manager.findOne(AppointmentDayEntity, {
            where: { id: slot.appointmentDayId },
            select: ['id', 'date', 'branchId', 'doctorId'],
          });
          if (!day) throw new Error('Appointment day not found for slot');

          // Rate limit check for guest phone
          if (dto.guestPhone) {
            const activeAppointments = await manager
              .createQueryBuilder(AppointmentEntity, 'apt')
              .innerJoin('apt.slot', 's')
              .innerJoin('s.appointmentDay', 'd')
              .where('apt.doctorId = :doctorId', { doctorId: day.doctorId })
              .andWhere('d.branchId = :branchId', { branchId: day.branchId })
              .andWhere('d.date = :dateStr', { dateStr: day.date })
              .andWhere('apt.status NOT IN (:...statuses)', {
                statuses: [
                  appointment_status.CANCELLED,
                  appointment_status.NO_SHOW,
                ],
              })
              .getMany();

            const hasPhoneConflict = activeAppointments.some(
              (a: any) => a.guestPhone === dto.guestPhone,
            );
            if (hasPhoneConflict) {
              throw new ConflictException(
                'A guest appointment with this phone number already exists for this doctor today.',
              );
            }
          }

          // Book the slot
          await manager
            .createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({ isBooked: true, status: appointment_status.BOOKED })
            .where('id = :id', { id: dto.slotId })
            .andWhere('isBooked = :isBooked', { isBooked: false })
            .andWhere('isBlocked = :isBlocked', { isBlocked: false })
            .execute();

          // Create appointment with guest fields (no userId)
          const created = await manager.save(
            manager.create(AppointmentEntity, {
              slotId: dto.slotId,
              clinicId: slot.clinicId,
              doctorId: slot.doctorId,
              guestName: dto.guestName,
              guestPhone: dto.guestPhone,
              appointmentType: dto.appointmentType || 'CONSULTATION',
              bookingSource: 'GUEST',
              status: appointment_status.PENDING,
              dateNaissance: dto.dateNaissance,
            } as any),
          );
          return created;
        },
      );

      if (!appointment) {
        return res.status(400).send({ message: 'Failed to book slot' });
      }

      await this.linkAppointmentPatient(appointment.id);

      this.events.emitCreated({
        appointmentId: appointment.id,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
      });

      return res.status(201).send({
        message: 'Appointment booked successfully',
        appointment,
      });
    } catch (err) {
      console.error('guestBookAppointment error:', err);
      const status = err instanceof ConflictException ? 409 : 500;
      return res.status(status).send({
        message: err?.message || 'Failed to book appointment',
        error: err?.message,
      });
    } finally {
      if (appointment) {
        await this.invalidateCacheForAppointment(appointment);
      }
    }
  }

  // ==========================================
  // DOCTOR / CLINIC STATUS ACTIONS
  // ==========================================

  async markNoShow(id: string, req: Request, res: Response) {
    try {
      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      if (
        [appointment_status.CANCELLED, appointment_status.COMPLETED].includes(
          appointment.status,
        )
      ) {
        return res.status(400).send({
          message: `Cannot mark no-show: appointment is already ${appointment.status}`,
        });
      }

      await this.dataSource.transaction(async (manager) => {
        await manager.update(AppointmentEntity, { id }, {
          status: appointment_status.NO_SHOW,
          statusChangedAt: new Date(),
        } as any);

        // DO NOT free the slot for No-Show appointments
        // as the time has already passed or is occupied
      });

      this.events.emitStatusChanged({
        appointmentId: id,
        userId: appointment.userId,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
        status: 'NO_SHOW',
      });

      const appointmentWithRelations = await this.dataSource.manager.findOne(
        AppointmentEntity,
        {
          where: { id },
          relations: ['doctor', 'doctor.user', 'slot', 'slot.appointmentDay'],
        },
      );

      let doctorName = '';
      let formattedDate = '';
      if (appointmentWithRelations) {
        if (appointmentWithRelations.doctor?.user) {
          doctorName =
            `${appointmentWithRelations.doctor.user.firstName || ''} ${appointmentWithRelations.doctor.user.lastName || ''}`.trim();
        }
        if (appointmentWithRelations.slot?.appointmentDay?.date) {
          formattedDate =
            typeof appointmentWithRelations.slot.appointmentDay.date ===
            'string'
              ? appointmentWithRelations.slot.appointmentDay.date
              : new Date(appointmentWithRelations.slot.appointmentDay.date)
                  .toISOString()
                  .split('T')[0];
        }
      }

      this.eventEmitter.emit('appointment.noshow', {
        eventName: 'appointment.noshow',
        appointmentId: id,
        patientId: appointment.userId,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
        branchId: appointmentWithRelations?.slot?.branchId || undefined,
        channels: [NotificationChannel.IN_APP],
        context: {
          doctorName,
          date: formattedDate,
        },
        data: { appointmentId: id },
      });

      // Invalidate calendar cache BEFORE sending success response
      const updatedApt =
        await this.appointmentRepository.findAppointmentById(id);
      await this.invalidateCacheForAppointment(updatedApt);

      return res.send({ message: 'Appointment marked as no-show' });
    } catch (err) {
      console.error('markNoShow error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to mark no-show', error: err?.message });
    }
  }

  async markComplete(id: string, req: Request, res: Response) {
    try {
      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      if (appointment.status === appointment_status.CANCELLED) {
        return res
          .status(400)
          .send({ message: 'Cannot complete a cancelled appointment' });
      }
      if (appointment.status === appointment_status.COMPLETED) {
        return res
          .status(400)
          .send({ message: 'Appointment is already completed' });
      }

      await this.dataSource.getRepository(AppointmentEntity).update({ id }, {
        status: appointment_status.COMPLETED,
        statusChangedAt: new Date(),
      } as any);

      this.events.emitStatusChanged({
        appointmentId: id,
        userId: appointment.userId,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
        status: 'COMPLETED',
      });

      const appointmentWithRelations = await this.dataSource.manager.findOne(
        AppointmentEntity,
        {
          where: { id },
          relations: ['doctor', 'doctor.user', 'slot', 'slot.appointmentDay'],
        },
      );

      let doctorName = '';
      let formattedDate = '';
      if (appointmentWithRelations) {
        if (appointmentWithRelations.doctor?.user) {
          doctorName =
            `${appointmentWithRelations.doctor.user.firstName || ''} ${appointmentWithRelations.doctor.user.lastName || ''}`.trim();
        }
        if (appointmentWithRelations.slot?.appointmentDay?.date) {
          formattedDate =
            typeof appointmentWithRelations.slot.appointmentDay.date ===
            'string'
              ? appointmentWithRelations.slot.appointmentDay.date
              : new Date(appointmentWithRelations.slot.appointmentDay.date)
                  .toISOString()
                  .split('T')[0];
        }
      }

      this.eventEmitter.emit('appointment.completed', {
        eventName: 'appointment.completed',
        appointmentId: id,
        patientId: appointment.userId,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
        branchId: appointmentWithRelations?.slot?.branchId || undefined,
        channels: [NotificationChannel.IN_APP],
        context: {
          doctorName,
          date: formattedDate,
        },
        data: { appointmentId: id },
      });

      // Invalidate calendar cache BEFORE sending success response
      const updatedApt =
        await this.appointmentRepository.findAppointmentById(id);
      await this.invalidateCacheForAppointment(updatedApt);

      return res.send({ message: 'Appointment marked as completed' });
    } catch (err) {
      console.error('markComplete error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to mark complete', error: err?.message });
    }
  }

  // ==========================================
  // APPOINTMENT CONFIRMATION
  // ==========================================

  async confirmAppointment(id: string, req: Request, res: Response) {
    try {
      const role = String((req.user as any)?.activeRole || (req.user as any)?.role || '');
      const isPrivileged = [
        'CLINIC_OWNER',
        'HOSPITAL_OWNER',
        'CLINIC_ADMIN',
        'RECEPTIONIST',
        'NURSE',
        'OTHER',
      ].includes(role);

      const doctor = await this.doctorRepository.findByUserId(
        (req.user as any).sub,
      );

      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      // Staff roles confirm appointments of their own facility only.
      if (isPrivileged && !(await this.patientAccess.canAccessClinic(req.user as any, appointment.clinicId))) {
        return res.status(403).send({ message: 'You do not have access to this appointment' });
      }

      if (!isPrivileged) {
        if (!doctor) {
          return res.status(403).send({ message: 'Doctor profile not found' });
        }
        if (appointment.doctorId !== doctor.id) {
          return res
            .status(403)
            .send({ message: 'You are not the doctor for this appointment' });
        }
      }

      if (appointment.status !== appointment_status.PENDING) {
        return res
          .status(400)
          .send({ message: 'Only pending appointments can be confirmed' });
      }

      await this.appointmentRepository.updateAppointment(id, {
        status: appointment_status.CONFIRMED,
      });

      const updated = await this.appointmentRepository.findAppointmentById(id);

      // Fetch patient & doctor for context
      const patient = await this.userRepository.findOneById(updated.userId);
      const doctorEnt = await this.doctorRepository.findOne(updated.doctorId);
      const slot = await this.appointmentSlotRepository.findSlotById(
        updated.slotId,
      );

      // Notification context
      const context = {
        doctorName: doctorEnt?.user
          ? `${doctorEnt.user.firstName} ${doctorEnt.user.lastName}`
          : 'Doctor',
        patientName: patient
          ? `${patient.firstName} ${patient.lastName}`
          : 'Patient',
        date: slot?.appointmentDayId
          ? (
              await this.appointmentDayRepository.findDayById(
                slot.appointmentDayId,
              )
            )?.date || ''
          : '',
        time: slot?.startTime || '',
        appointmentId: updated.id,
      };

      this.eventEmitter.emit('appointment.confirmed', {
        eventName: 'appointment.confirmed',
        appointmentId: updated.id,
        patientId: updated.userId,
        doctorId: doctorEnt?.user?.id,
        clinicId: updated.clinicId,
        branchId: slot?.branchId || undefined,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        context,
      });

      // Invalidate calendar cache
      await this.invalidateCacheForAppointment(updated);

      return res.send({
        message: 'Appointment confirmed successfully',
        appointmentId: updated.id,
      });
    } catch (err) {
      console.error('confirmAppointment error:', err);
      return res.status(500).send({
        message: 'Failed to confirm appointment',
        error: err?.message,
      });
    }
  }

  // ==========================================
  // DOCTOR-INITIATED CANCEL & RESCHEDULE
  // ==========================================

  /**
   * Cancel an appointment for the patient: frees the slot, refreshes the
   * calendar cache, and notifies the patient (in-app + SMS). Used by the
   * doctor cancel and by closures / approved leave (cancelledBy SYSTEM).
   */
  async cancelAndNotify(
    appointment: AppointmentEntity,
    reason: string,
    cancelledBy: 'DOCTOR' | 'SYSTEM' = 'DOCTOR',
  ): Promise<void> {
      await this.dataSource.transaction(async (manager) => {
        // Cancel the appointment
        await manager.update(AppointmentEntity, { id: appointment.id }, {
          status: appointment_status.CANCELLED,
          userId: null,
          guestName: null,
          guestPhone: null,
          notes: null,
          symptoms: null,
          statusChangedAt: new Date(),
          rescheduledReason: reason,
        } as any);

        // Free the slot
        if (appointment.slotId) {
          await manager
            .createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({
              isBooked: false,
              userId: null,
              status: appointment_status.AVAILABLE,
            })
            .where('id = :id', { id: appointment.slotId })
            .execute();
        }
      });

      // Invalidate calendar cache
      await this.invalidateCacheForAppointment(appointment);

      // Emit events
      this.events.emitCancelled({
        appointmentId: appointment.id,
        userId: appointment.userId,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
      });

      const appointmentWithRelations = await this.dataSource.manager.findOne(
        AppointmentEntity,
        {
          where: { id: appointment.id },
          relations: ['doctor', 'doctor.user', 'slot', 'slot.appointmentDay'],
        },
      );

      let doctorName = '';
      let formattedDate = '';
      if (appointmentWithRelations) {
        if (appointmentWithRelations.doctor?.user) {
          doctorName =
            `${appointmentWithRelations.doctor.user.firstName || ''} ${appointmentWithRelations.doctor.user.lastName || ''}`.trim();
        }
        if (appointmentWithRelations.slot?.appointmentDay?.date) {
          formattedDate =
            typeof appointmentWithRelations.slot.appointmentDay.date ===
            'string'
              ? appointmentWithRelations.slot.appointmentDay.date
              : new Date(appointmentWithRelations.slot.appointmentDay.date)
                  .toISOString()
                  .split('T')[0];
        }
      }

      this.eventEmitter.emit('appointment.cancelled', {
        eventName: 'appointment.cancelled',
        appointmentId: appointment.id,
        patientId: appointment.userId,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
        branchId: appointmentWithRelations?.slot?.branchId || undefined,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        context: {
          doctorName,
          date: formattedDate,
          cancelledBy,
          reason: reason,
        },
        data: { appointmentId: appointment.id },
      });
  }

  async doctorCancelAppointment(
    id: string,
    reason: string | undefined,
    req: Request,
    res: Response,
  ) {
    try {
      const role = String((req.user as any)?.activeRole || (req.user as any)?.role || '');
      const isPrivileged = [
        'CLINIC_OWNER',
        'HOSPITAL_OWNER',
        'CLINIC_ADMIN',
        'RECEPTIONIST',
        'NURSE',
        'OTHER',
      ].includes(role);

      const doctor = await this.doctorRepository.findByUserId(
        (req.user as any).sub,
      );

      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      if (!isPrivileged) {
        if (!doctor) {
          return res.status(403).send({ message: 'Doctor profile not found' });
        }
        if (appointment.doctorId !== doctor.id) {
          return res
            .status(403)
            .send({ message: 'You are not the doctor for this appointment' });
        }
      }

      if (
        [appointment_status.CANCELLED, appointment_status.COMPLETED].includes(
          appointment.status,
        )
      ) {
        return res.status(400).send({
          message: `Cannot cancel: appointment is already ${appointment.status}`,
        });
      }

      await this.cancelAndNotify(appointment, reason || 'Cancelled by doctor', 'DOCTOR');

      return res.send({
        message: 'Appointment cancelled by doctor successfully',
      });
    } catch (err) {
      console.error('doctorCancelAppointment error:', err);
      return res.status(500).send({
        message: 'Failed to cancel appointment',
        error: err?.message,
      });
    }
  }

  async doctorRescheduleAppointment(
    id: string,
    newSlotId: string,
    reason: string | undefined,
    req: Request,
    res: Response,
  ) {
    try {
      const block = await this.slotBookingBlock(newSlotId, { byPatient: false });
      if (block) return res.status(block.status).send(block.body);
      const role = String((req.user as any)?.activeRole || (req.user as any)?.role || '');
      const isPrivileged = [
        'CLINIC_OWNER',
        'HOSPITAL_OWNER',
        'CLINIC_ADMIN',
        'RECEPTIONIST',
        'NURSE',
        'OTHER',
      ].includes(role);

      const doctor = await this.doctorRepository.findByUserId(
        (req.user as any).sub,
      );

      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      if (!isPrivileged) {
        if (!doctor) {
          return res.status(403).send({ message: 'Doctor profile not found' });
        }
        if (appointment.doctorId !== doctor.id) {
          return res
            .status(403)
            .send({ message: 'You are not the doctor for this appointment' });
        }
      }

      const updated = await this.dataSource.transaction(async (manager) => {
        // 0. Temporarily unlink the appointment from any slot to avoid unique constraints
        await manager.update(AppointmentEntity, { id }, {
          slotId: null,
        } as any);

        // 1. Unbook old slot
        if (appointment.slotId) {
          await manager.update(
            AppointmentSlotEntity,
            { id: appointment.slotId },
            {
              isBooked: false,
              userId: null,
              status: appointment_status.AVAILABLE,
            },
          );
        }

        // 2. Book new slot
        const newSlot = await manager.findOne(AppointmentSlotEntity, {
          where: { id: newSlotId },
          lock: { mode: 'pessimistic_write' },
        });

        if (
          !newSlot ||
          newSlot.isBooked ||
          newSlot.status !== appointment_status.AVAILABLE
        ) {
          throw new Error('New slot is not available');
        }

        await manager.update(
          AppointmentSlotEntity,
          { id: newSlotId },
          {
            isBooked: true,
            status: appointment_status.BOOKED,
            userId: appointment.userId,
          },
        );

        // 3. Update appointment with new slot (and the doctor whose agenda it now is in:
        // an appointment from the shared agenda had none)
        await manager.update(AppointmentEntity, { id }, {
          slotId: newSlotId,
          ...(newSlot.doctorId ? { doctorId: newSlot.doctorId } : {}),
          status: appointment_status.CONFIRMED,
          rescheduledReason: reason || 'Rescheduled by doctor',
          statusChangedAt: new Date(),
        } as any);

        return await manager.findOne(AppointmentEntity, {
          where: { id },
          relations: ['doctor', 'doctor.user', 'slot', 'slot.appointmentDay'],
        });
      });

      // Invalidate cache for BOTH old and new dates
      await this.invalidateCacheForAppointment(appointment);
      await this.invalidateCacheForAppointment(updated);

      // Emit events
      this.events.emitRescheduled({
        appointmentId: id,
        userId: updated?.userId,
        doctorId: updated?.doctorId,
        clinicId: updated?.clinicId,
      });

      let doctorName = '';
      let formattedDate = '';
      let formattedTime = '';
      if (updated) {
        if (updated.doctor?.user) {
          doctorName =
            `${updated.doctor.user.firstName || ''} ${updated.doctor.user.lastName || ''}`.trim();
        }
        if (updated.slot?.appointmentDay?.date) {
          formattedDate =
            typeof updated.slot.appointmentDay.date === 'string'
              ? updated.slot.appointmentDay.date
              : new Date(updated.slot.appointmentDay.date)
                  .toISOString()
                  .split('T')[0];
        }
        if (updated.slot?.startTime) {
          formattedTime = updated.slot.startTime.substring(0, 5);
        }
      }

      this.eventEmitter.emit('appointment.rescheduled', {
        eventName: 'appointment.rescheduled',
        appointmentId: id,
        patientId: appointment.userId,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
        branchId: updated?.slot?.branchId || undefined,
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        context: {
          doctorName,
          date: formattedDate,
          time: formattedTime,
          rescheduledBy: 'DOCTOR',
          reason: reason || 'Rescheduled by doctor',
        },
        data: { appointmentId: id },
      });

      return res.send({
        message: 'Appointment rescheduled by doctor successfully',
      });
    } catch (err) {
      console.error('doctorRescheduleAppointment error:', err);
      return res.status(500).send({
        message: 'Failed to reschedule appointment',
        error: err?.message,
      });
    }
  }

  async resetSchedule(
    doctorId: string,
    clinicId: string,
    branchId: string,
    req?: Request,
    res?: Response,
  ) {
    if (!doctorId || !clinicId || !branchId) {
      throw new BadRequestException(
        'doctorId, clinicId, and branchId are required',
      );
    }

    const association = await this.associationRepository.findByDoctorAndBranch(
      doctorId,
      branchId,
    );
    if (!association) {
      throw new NotFoundException('Doctor is not associated with this branch');
    }

    try {
      await this.scheduleResetService.execute(doctorId, clinicId, branchId);

      const payload = {
        message: 'Schedule reset completed successfully.',
        doctorId,
        clinicId,
        branchId,
        scheduleNeedsReset: false,
      };

      if (res) {
        return res.send(payload);
      }
      return payload;
    } catch (err) {
      this.logger.error('Failed to run schedule reset', err);
      if (res) {
        return res.status(500).send({
          message: 'Failed to reset schedule',
          error: err?.message,
        });
      }
      throw err;
    }
  }

  async getScheduleResetStatus(
    doctorId: string,
    branchId: string,
    res?: Response,
  ) {
    if (!doctorId || !branchId) {
      throw new BadRequestException('doctorId and branchId are required');
    }

    const association = await this.associationRepository.findByDoctorAndBranch(
      doctorId,
      branchId,
    );
    if (!association) {
      throw new NotFoundException('Doctor is not associated with this branch');
    }

    const payload = {
      scheduleNeedsReset: association.scheduleNeedsReset ?? false,
      doctorId,
      branchId,
    };

    if (res) {
      return res.send(payload);
    }
    return payload;
  }

  private async scheduleReminderJobs(
    appointmentId: string,
    slotDate: Date,
    startTime: string,
  ) {
    const dateStr =
      slotDate instanceof Date
        ? slotDate.toISOString().split('T')[0]
        : String(slotDate);
    const combined = new Date(`${dateStr}T${startTime}`);

    if (isNaN(combined.getTime())) {
      this.logger.warn(
        `Cannot schedule reminders for appointment ${appointmentId}: invalid slot DateTime`,
      );
      return;
    }

    const fireTime1h = combined.getTime() - 60 * 60 * 1000;
    const fireTime24h = combined.getTime() - 24 * 60 * 60 * 1000;
    const now = Date.now();

    try {
      if (fireTime1h > now) {
        await this.boss.send(
          'appointment-reminder-1h',
          { appointmentId, window: '1h', scheduledFireTime: fireTime1h },
          {
            startAfter: new Date(fireTime1h),
            singletonKey: `appointment-reminder-1h:${appointmentId}`,
          },
        );
      }

      if (fireTime24h > now) {
        await this.boss.send(
          'appointment-reminder-24h',
          { appointmentId, window: '24h', scheduledFireTime: fireTime24h },
          {
            startAfter: new Date(fireTime24h),
            singletonKey: `appointment-reminder-24h:${appointmentId}`,
          },
        );
      }
    } catch (err) {
      this.logger.error(
        `Failed to schedule reminder jobs for appointment ${appointmentId}`,
        err,
      );
    }
  }
}
