import { resolveSpecialty } from 'src/specialty/catalog/specialty-catalog.service';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { PostHog } from 'posthog-node';
import * as Mixpanel from 'mixpanel';
import { Repository, Between, In } from 'typeorm';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { AppointmentDayEntity } from 'src/appointment/entity/appointment-day.entity';
import { AppointmentSlotEntity } from 'src/appointment/entity/appointment_slot.entity';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { patientRepository } from 'src/patient/patient.repository';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { UserRepository } from 'src/user/user.repository';
import { MedicalRecordEntity } from 'src/medical_record/entity/medical_record.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { ClinicMedicationStockEntity } from 'src/clinic_medication_stock/entity/clinic_medication_stock.entity';
import { ClinicJoinRequestEntity } from 'src/clinic_join_request/entity/clinic_join_request.entity';
import { ClinicMemberEntity } from 'src/clinic_member/entity/clinic_member.entity';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { InvoiceEntity } from 'src/billing/entity/invoice.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { appointment_status, invoice_status } from 'src/common/enum/all.enum';
import { QueueRepository } from 'src/clinic_queue/clinic_queue.repository';

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @InjectRepository(AppointmentEntity)
    private readonly appointmentRepo: Repository<AppointmentEntity>,
    @InjectRepository(AppointmentDayEntity)
    private readonly dayRepo: Repository<AppointmentDayEntity>,
    @InjectRepository(AppointmentSlotEntity)
    private readonly slotRepo: Repository<AppointmentSlotEntity>,
    @InjectRepository(MedicalRecordEntity)
    private readonly medicalRecordRepo: Repository<MedicalRecordEntity>,
    @InjectRepository(PrescriptionEntity)
    private readonly prescriptionRepo: Repository<PrescriptionEntity>,
    @InjectRepository(ClinicMedicationStockEntity)
    private readonly stockRepo: Repository<ClinicMedicationStockEntity>,
    @InjectRepository(ClinicJoinRequestEntity)
    private readonly joinRequestRepo: Repository<ClinicJoinRequestEntity>,
    @InjectRepository(ClinicMemberEntity)
    private readonly memberRepo: Repository<ClinicMemberEntity>,
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly doctorBranchRepo: Repository<DoctorBranchAssociationEntity>,
    @InjectRepository(InvoiceEntity)
    private readonly invoiceRepo: Repository<InvoiceEntity>,
    private readonly doctorRepository: DoctorRepository,
    private readonly patientRepository: patientRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly userRepository: UserRepository,
    private readonly queueRepository: QueueRepository,
    private readonly configService: ConfigService,
  ) {}

  private posthog: PostHog | null = null;
  private mixpanelClient: Mixpanel.Mixpanel | null = null;

  async onModuleInit() {
    const posthogKey = this.configService.get<string>('POSTHOG_API_KEY');
    if (posthogKey) {
      this.posthog = new PostHog(posthogKey, {
        host:
          this.configService.get<string>('POSTHOG_HOST') ||
          'https://app.posthog.com',
      });
      this.logger.log('PostHog initialized');
    }

    const mixpanelKey = this.configService.get<string>('MIXPANEL_TOKEN');
    if (mixpanelKey) {
      this.mixpanelClient = Mixpanel.init(mixpanelKey);
      this.logger.log('Mixpanel initialized');
    }
  }

  async onModuleDestroy() {
    if (this.posthog) {
      await this.posthog.shutdown();
    }
  }

  /**
   * Tracks an event across PostHog and Mixpanel
   */
  trackEvent(
    userId: string,
    eventName: string,
    properties?: Record<string, any>,
  ) {
    try {
      if (this.posthog) {
        this.posthog.capture({
          distinctId: userId,
          event: eventName,
          properties,
        });
      }
      if (this.mixpanelClient) {
        this.mixpanelClient.track(eventName, {
          distinct_id: userId,
          ...properties,
        });
      }
    } catch (error) {
      this.logger.error(`Error tracking event ${eventName}: ${error.message}`);
    }
  }

  /**
   * Evaluates a feature flag using PostHog
   */
  async isFeatureEnabled(
    flagKey: string,
    userId: string,
    clinicId?: string,
  ): Promise<boolean> {
    if (!this.posthog) return false;
    try {
      const isEnabled = await this.posthog.isFeatureEnabled(flagKey, userId, {
        groups: clinicId ? { clinic: clinicId } : undefined,
      });
      return !!isEnabled;
    } catch (error) {
      this.logger.error(
        `Error checking feature flag ${flagKey}: ${error.message}`,
      );
      return false;
    }
  }

  // ══════════════════════════════════════════════════════════════
  //  PATIENT DASHBOARD  —  GET /analytics/patient
  // ══════════════════════════════════════════════════════════════

  /** actingPatientId: dashboard of a family member (authorised by ActingPatientGuard). */
  async getPatientAnalytics(userId: string, actingPatientId?: string) {
    const user = await this.userRepository.findOneById(userId);
    const member = actingPatientId
      ? await this.patientRepository.findPatientById(actingPatientId)
      : null;
    const patientName = member
      ? `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim()
      : user
        ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim()
        : 'Patient';
    const owner: any = actingPatientId ? { patientId: actingPatientId } : { userId };

    // Counts
    const upcomingCount = await this.appointmentRepo.count({
      where: {
        ...owner,
        status: In([
          appointment_status.PENDING,
          appointment_status.CONFIRMED,
          appointment_status.BOOKED,
        ]),
      },
    });

    const pastCount = await this.appointmentRepo.count({
      where: {
        ...owner,
        status: In([
          appointment_status.COMPLETED,
          appointment_status.CANCELLED,
          appointment_status.NO_SHOW,
        ]),
      },
    });

    const documentCount = await this.medicalRecordRepo
      .count({
        where: { patientId: actingPatientId ?? userId },
      })
      .catch(() => 0);

    // Active queue ticket
    const queueTickets =
      actingPatientId
        ? await this.queueRepository.getActiveTicketByPatient(actingPatientId)
        : await this.queueRepository.getActiveTicketByUser(userId);
    const activeQueueTicket = queueTickets.length > 0 ? queueTickets[0] : null;

    const stats = [
      {
        value: String(upcomingCount),
        label: 'RDV à venir',
        color: 'blue',
        icon: 'calendar',
      },
      {
        value: String(pastCount),
        label: 'Visites passées',
        color: 'green',
        icon: 'check-circle',
      },
      {
        value: String(documentCount),
        label: 'Documents',
        color: 'purple',
        icon: 'file-text',
      },
      {
        value: String(activeQueueTicket ? 1 : 0),
        label: 'Ticket actif',
        color: 'orange',
        icon: 'ticket',
      },
    ];

    // Upcoming appointments with details
    const upcomingAppointmentsRaw = await this.appointmentRepo.find({
      where: {
        ...owner,
        status: In([
          appointment_status.PENDING,
          appointment_status.CONFIRMED,
          appointment_status.BOOKED,
        ]),
      },
      relations: [
        'slot',
        'slot.appointmentDay',
        'doctor',
        'doctor.user',
        'clinic',
      ],
      order: { createdAt: 'ASC' },
      take: 5,
    });

    const appointments = upcomingAppointmentsRaw.map((apt) => {
      const day = apt.slot?.appointmentDay;
      const dateObj = day?.date ? new Date(day.date) : new Date(apt.createdAt);
      const months = [
        'Jan',
        'Fév',
        'Mar',
        'Avr',
        'Mai',
        'Juin',
        'Juil',
        'Août',
        'Sep',
        'Oct',
        'Nov',
        'Déc',
      ];
      return {
        id: apt.id,
        doctor: apt.doctor?.user
          ? `Dr. ${apt.doctor.user.firstName ?? ''} ${apt.doctor.user.lastName ?? ''}`.trim()
          : 'Médecin',
        specialty: resolveSpecialty(apt.doctor?.specialization) ?? apt.doctor?.specialization ?? 'GENERAL_MEDICINE',
        day: String(dateObj.getDate()).padStart(2, '0'),
        month: months[dateObj.getMonth()],
        time: apt.slot?.startTime
          ? String(apt.slot.startTime).slice(0, 5)
          : '—',
        location: apt.clinic?.name ?? 'Clinique',
        status: apt.status,
        statusColor:
          apt.status === appointment_status.CONFIRMED ? 'green' : 'blue',
      };
    });

    // Active ticket (from queue system)
    const activeTicket = activeQueueTicket
      ? {
          id: activeQueueTicket.id,
          title:
            activeQueueTicket.ticketDisplay ||
            `Ticket #${activeQueueTicket.ticketNumber}`,
          clinic: activeQueueTicket.queueSession?.clinic?.name || 'Clinique',
          doctor: activeQueueTicket.queueSession?.doctor?.user
            ? `Dr. ${activeQueueTicket.queueSession.doctor.user.firstName} ${activeQueueTicket.queueSession.doctor.user.lastName}`
            : null,
          date: new Date(activeQueueTicket.createdAt).toLocaleDateString(
            'fr-FR',
          ),
          status: activeQueueTicket.status,
          statusColor:
            activeQueueTicket.status === 'IN_PROGRESS' ? 'green' : 'yellow',
          priority: 'Normal',
          priorityColor: 'blue',
          position: activeQueueTicket.positionInQueue,
          estimatedWaitMinutes: activeQueueTicket.estimatedWaitMinutes,
          branchId: activeQueueTicket.queueSession?.branchId,
          commune: activeQueueTicket.queueSession?.branch?.commune,
          wilaya: activeQueueTicket.queueSession?.branch?.wilaya,
        }
      : null;

    // Get user's clinics (via registered branch and appointments)
    const accentColors = ['blue', 'emerald', 'purple', 'amber', 'rose'];
    const clinicMap = new Map<string, { id: string; name: string; address: string; accent: string; tag: string }>();

    // 1. Patient's registered primary branch (if exists)
    try {
      const patient = actingPatientId
        ? member
        : await this.patientRepository.findPatientByUserId(userId);
      if (patient?.branch) {
        const b = patient.branch as any;
        const bName = b.clinic?.name || b.name || 'Clinique';
        clinicMap.set(b.id, {
          id: b.id,
          name: bName,
          address: b.address || `${b.commune || ''} ${b.wilaya || ''}`.trim(),
          accent: accentColors[0],
          tag: 'Patient',
        });
      }
    } catch (err) {
      this.logger.warn(`Failed to fetch patient branch for clinics: ${err}`);
    }

    // 2. Patient's appointments (using left joins so appointments without slots or direct clinicId are not dropped)
    try {
      const appointmentsWithClinics = await this.appointmentRepo
        .createQueryBuilder('apt')
        .leftJoinAndSelect('apt.clinic', 'clinic')
        .leftJoinAndSelect('apt.slot', 'slot')
        .where(actingPatientId ? 'apt.patientId = :userId' : 'apt.userId = :userId', { userId: actingPatientId ?? userId })
        .getMany();

      let colorIdx = clinicMap.size;
      for (const apt of appointmentsWithClinics) {
        const branchId = apt.slot?.branchId || apt.clinicId;
        if (branchId && !clinicMap.has(branchId)) {
          clinicMap.set(branchId, {
            id: branchId,
            name: apt.clinic?.name ?? 'Clinique',
            address: '',
            accent: accentColors[colorIdx % accentColors.length],
            tag: 'Patient',
          });
          colorIdx++;
        }
      }
    } catch (err) {
      this.logger.warn(`Failed to fetch appointment clinics: ${err}`);
    }

    const myClinics = Array.from(clinicMap.values());

    return { patientName, stats, appointments, activeTicket, myClinics };
  }

  // ══════════════════════════════════════════════════════════════
  //  DOCTOR DASHBOARD  —  GET /analytics/doctor
  // ══════════════════════════════════════════════════════════════

  async getDoctorAnalytics(currentUserId: string, specificDoctorId?: string) {
    let doctor;
    if (specificDoctorId) {
      try {
        doctor = await this.doctorRepository.findOne(specificDoctorId);
      } catch (err) {
        this.logger.warn(
          `Specific doctor ${specificDoctorId} not found, falling back to current user`,
        );
      }
    }

    if (!doctor) {
      doctor = await this.doctorRepository.findByUserId(currentUserId);
    }

    const user = doctor?.user;
    const doctorName = user
      ? `Dr. ${user.firstName ?? ''} ${user.lastName ?? ''}`.trim()
      : 'Docteur';

    const doctorId = doctor?.id;
    if (!doctorId) {
      return this.emptyDoctorAnalytics(doctorName);
    }

    // Today's date range
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    // Today's appointments
    const todayAppointmentsRaw = await this.appointmentRepo
      .createQueryBuilder('apt')
      .leftJoinAndSelect('apt.slot', 'slot')
      .leftJoinAndSelect('slot.appointmentDay', 'day')
      .leftJoinAndSelect('apt.user', 'u')
      .where('apt.doctorId = :doctorId', { doctorId })
      .andWhere('day.date = :today', { today: todayStr })
      .orderBy('slot.startTime', 'ASC')
      .getMany();

    const todayAppointments = todayAppointmentsRaw.map((apt) => ({
      id: apt.id,
      patientName: apt.user
        ? `${apt.user.firstName ?? ''} ${apt.user.lastName ?? ''}`.trim()
        : (apt.guestName ?? 'Patient sans compte'),
      time: apt.slot?.startTime ? String(apt.slot.startTime).slice(0, 5) : '—',
      type: apt.appointmentType ?? 'Consultation',
      status: apt.status,
      period: this.getTimePeriod(apt.slot?.startTime),
    }));

    // Total unique patients
    const totalPatients = await this.patientRepository
      .countPatientsByDoctorId(doctorId)
      .catch(() => 0);

    // Total medical records
    const totalMedicalRecords = await this.medicalRecordRepo
      .createQueryBuilder('mr')
      .where('mr.doctorId = :doctorId', { doctorId })
      .getCount()
      .catch(() => 0);

    // Stock alerts — find low-stock items at doctor's branches
    const branchIds =
      doctor.associations
        ?.filter((a) => a.isActive)
        ?.map((a) => a.branch?.id)
        .filter(Boolean) ?? [];

    let stockAlertsCount = 0;
    let urgentStockAlerts: any[] = [];
    if (branchIds.length) {
      const lowStockItems = await this.stockRepo
        .createQueryBuilder('stock')
        .where('stock.branchId IN (:...branchIds)', { branchIds })
        .andWhere('stock.quantity <= stock.threshold')
        .take(5)
        .getMany()
        .catch(() => []);

      stockAlertsCount = lowStockItems.length;
      urgentStockAlerts = lowStockItems.map((s) => ({
        id: s.id,
        product: s.customMedicationName ?? 'Produit',
        remaining: s.quantity ?? 0,
        threshold: s.threshold ?? 10,
      }));
    }

    // Chart data — appointment trends (week, month, quarter)
    const chartData = await this.buildDoctorChartData(doctorId);

    // Consultation types breakdown
    const typeBreakdown = await this.appointmentRepo
      .createQueryBuilder('apt')
      .select('apt.appointmentType', 'type')
      .addSelect('COUNT(*)', 'count')
      .where('apt.doctorId = :doctorId', { doctorId })
      .groupBy('apt.appointmentType')
      .getRawMany();

    const totalConsultations = typeBreakdown.reduce(
      (sum, t) => sum + parseInt(t.count, 10),
      0,
    );
    const typeColors = {
      ONLINE: { color: 'text-blue-500', barColor: 'bg-blue-500' },
      IN_PERSON: { color: 'text-emerald-500', barColor: 'bg-emerald-500' },
      FOLLOW_UP: { color: 'text-purple-500', barColor: 'bg-purple-500' },
      EMERGENCY: { color: 'text-red-500', barColor: 'bg-red-500' },
    };

    const consultationTypes: Record<string, any> = {};
    for (const t of typeBreakdown) {
      const key = t.type ?? 'OTHER';
      const count = parseInt(t.count, 10);
      const colors = typeColors[key] ?? {
        color: 'text-gray-500',
        barColor: 'bg-gray-500',
      };
      consultationTypes[key] = {
        label: this.formatConsultationType(key),
        count,
        percentage:
          totalConsultations > 0
            ? Math.round((count / totalConsultations) * 100)
            : 0,
        ...colors,
      };
    }

    // Pending join requests
    const pendingJoinRequests = await this.joinRequestRepo
      .createQueryBuilder('jr')
      .leftJoinAndSelect('jr.clinic', 'c')
      .where('jr.doctorId = :doctorId', { doctorId })
      .andWhere('jr.status = :status', { status: 'PENDING' })
      .take(5)
      .getMany()
      .catch(() => []);

    const formattedJoinRequests = pendingJoinRequests.map((jr: any) => ({
      id: jr.id,
      patientName: jr.clinic?.name ?? 'Clinique',
      date: new Date(jr.createdAt).toLocaleDateString('fr-FR'),
    }));

    return {
      doctorName,
      todayAppointments,
      totalPatients,
      totalMedicalRecords,
      stockAlertsCount,
      chartData,
      consultationTypes,
      totalConsultations,
      averageDuration: 25, // Default — no session duration tracking yet
      satisfaction: 92, // Default — no satisfaction survey yet
      pendingJoinRequests: formattedJoinRequests,
      urgentStockAlerts,
    };
  }

  // ══════════════════════════════════════════════════════════════
  //  CLINIC OWNER DASHBOARD  —  GET /analytics/clinic-owner
  // ══════════════════════════════════════════════════════════════

  /**
   * Facility statistics. With `scope.facilityId` only that facility (optionally
   * one branch) is counted; otherwise every facility the user owns.
   * The controller checks access to the facility before calling this.
   */
  async getClinicOwnerAnalytics(userId: string, scope: { facilityId?: string | null; branchId?: string | null } = {}) {
    let clinics: any[];
    if (scope.facilityId) {
      const clinic = await this.invoiceRepo.manager.getRepository(ClinicEntity).findOne({
        where: { id: scope.facilityId },
        relations: ['branches'],
      });
      if (!clinic) return this.emptyClinicOwnerAnalytics();
      const branches = (clinic.branches ?? []).filter((b: any) => !scope.branchId || b.id === scope.branchId);
      clinics = [{ ...clinic, branches }];
    } else {
      const owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!owner) {
        return this.emptyClinicOwnerAnalytics();
      }
      clinics = owner.clinics ?? [];
    }
    const totalClinics = clinics.length;
    const totalBranches = clinics.reduce(
      (sum, c) => sum + (c.branches?.length ?? 0),
      0,
    );
    const clinicIds = clinics.map((c) => c.id);
    const branchIds = clinics.flatMap((c) =>
      (c.branches ?? []).map((b) => b.id),
    );

    // Total doctors across all clinics
    let totalDoctors = 0;
    let newDoctors = 0;
    if (branchIds.length) {
      totalDoctors = await this.doctorBranchRepo.count({
        where: { branchId: In(branchIds), isActive: true },
      });

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      newDoctors = await this.doctorBranchRepo
        .createQueryBuilder('dba')
        .where('dba.branchId IN (:...branchIds)', { branchIds })
        .andWhere('dba.isActive = true')
        .andWhere('dba.createdAt >= :since', { since: thirtyDaysAgo })
        .getCount();
    }

    // Total unique patients
    let totalPatients = 0;
    let newPatients = 0;
    if (branchIds.length) {
      totalPatients = await this.patientRepository
        .countPatientsByBranchIds(branchIds)
        .catch(() => 0);

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      newPatients = await this.patientRepository
        .countPatientsByBranchIds(branchIds, thirtyDaysAgo)
        .catch(() => 0);
    }

    // Revenue calculation
    let monthlyRevenue = 0;
    let revenueGrowth = 0;

    if (clinicIds.length) {
      const now = new Date();
      const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);

      const thisMonthStartStr = thisMonthStart.toISOString().split('T')[0];
      const lastMonthStartStr = lastMonthStart.toISOString().split('T')[0];
      const lastMonthEndStr = lastMonthEnd.toISOString().split('T')[0];

      // Revenue for this month (using billing invoices)
      const thisMonthInvoices = await this.invoiceRepo
        .createQueryBuilder('inv')
        .where('inv.clinicId IN (:...clinicIds)', { clinicIds })
        .andWhere('inv.createdAt >= :start', { start: thisMonthStartStr })
        .andWhere('inv.status IN (:...statuses)', {
          statuses: [
            invoice_status.PAID,
            invoice_status.PARTIALLY_PAID,
            invoice_status.FINALIZED,
          ],
        })
        .select('SUM(inv.paidAmount)', 'total')
        .getRawOne();

      monthlyRevenue = thisMonthInvoices?.total
        ? parseInt(thisMonthInvoices.total, 10)
        : 0;

      // Revenue for last month
      const lastMonthInvoices = await this.invoiceRepo
        .createQueryBuilder('inv')
        .where('inv.clinicId IN (:...clinicIds)', { clinicIds })
        .andWhere('inv.createdAt BETWEEN :start AND :end', {
          start: lastMonthStartStr,
          end: lastMonthEndStr,
        })
        .andWhere('inv.status IN (:...statuses)', {
          statuses: [
            invoice_status.PAID,
            invoice_status.PARTIALLY_PAID,
            invoice_status.FINALIZED,
          ],
        })
        .select('SUM(inv.paidAmount)', 'total')
        .getRawOne();

      const lastMonthRevenue = lastMonthInvoices?.total
        ? parseInt(lastMonthInvoices.total, 10)
        : 0;

      // Calculate growth
      if (lastMonthRevenue > 0) {
        revenueGrowth = Math.round(
          ((monthlyRevenue - lastMonthRevenue) / lastMonthRevenue) * 100,
        );
      } else if (monthlyRevenue > 0) {
        revenueGrowth = 100;
      }
    }

    const globalStats = {
      totalDoctors,
      newDoctors,
      totalPatients,
      newPatients,
      monthlyRevenue,
      revenueGrowth,
    };

    // Patient evolution chart (last 6 months)
    const patientsData = await this.buildPatientEvolutionChart(branchIds);

    // Occupancy rate (booked / total slots this month)
    let occupancyRate = 0;
    let avgAppointmentsPerDay = 0;
    if (branchIds.length) {
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const monthStartStr = monthStart.toISOString().split('T')[0];
      const todayStr = new Date().toISOString().split('T')[0];

      const totalSlots = await this.slotRepo
        .createQueryBuilder('slot')
        .innerJoin('slot.appointmentDay', 'day')
        .where('day.branchId IN (:...branchIds)', { branchIds })
        .andWhere('day.date BETWEEN :start AND :end', {
          start: monthStartStr,
          end: todayStr,
        })
        .getCount();

      const bookedSlots = await this.slotRepo
        .createQueryBuilder('slot')
        .innerJoin('slot.appointmentDay', 'day')
        .where('day.branchId IN (:...branchIds)', { branchIds })
        .andWhere('day.date BETWEEN :start AND :end', {
          start: monthStartStr,
          end: todayStr,
        })
        .andWhere('slot.isBooked = true')
        .getCount();

      occupancyRate =
        totalSlots > 0 ? Math.round((bookedSlots / totalSlots) * 100) : 0;

      const dayCount = Math.max(1, new Date().getDate());
      avgAppointmentsPerDay = Math.round(bookedSlots / dayCount);
    }

    const avgPatientsPerDoctor =
      totalDoctors > 0 ? Math.round(totalPatients / totalDoctors) : 0;

    // Available doctors list
    const availableDoctors = await this.getAvailableDoctorsForOwner(branchIds);

    return {
      totalClinics,
      totalBranches,
      globalStats,
      patientsData,
      occupancyRate,
      avgPatientsPerDoctor,
      avgAppointmentsPerDay,
      availableDoctors,
    };
  }

  // ══════════════════════════════════════════════════════════════
  //  HELPERS
  // ══════════════════════════════════════════════════════════════

  private getTimePeriod(startTime: any): string {
    if (!startTime) return 'Matin';
    const hour =
      typeof startTime === 'string'
        ? parseInt(startTime.split(':')[0], 10)
        : new Date(startTime).getHours();
    return hour < 12 ? 'Matin' : 'Après-midi';
  }

  private formatConsultationType(type: string): string {
    const labels: Record<string, string> = {
      ONLINE: 'En ligne',
      IN_PERSON: 'En personne',
      FOLLOW_UP: 'Suivi',
      EMERGENCY: 'Urgence',
      CONSULTATION: 'Consultation',
    };
    return labels[type] ?? type;
  }

  private formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private async buildDoctorChartData(doctorId: string) {
    const now = new Date();

    // Week data — last 7 days
    const weekLabels: string[] = [];
    const weekCounts: number[] = [];
    const dayNames = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = this.formatDate(d);
      weekLabels.push(dayNames[d.getDay()]);
      const count = await this.appointmentRepo
        .createQueryBuilder('apt')
        .innerJoin('apt.slot', 'slot')
        .innerJoin('slot.appointmentDay', 'day')
        .where('apt.doctorId = :doctorId', { doctorId })
        .andWhere('day.date = :date', { date: dateStr })
        .getCount();
      weekCounts.push(count);
    }

    // Month data — last 4 weeks
    const monthLabels: string[] = [];
    const monthCounts: number[] = [];
    for (let w = 3; w >= 0; w--) {
      const weekEnd = new Date(now);
      weekEnd.setDate(weekEnd.getDate() - w * 7);
      const weekStart = new Date(weekEnd);
      weekStart.setDate(weekStart.getDate() - 6);
      monthLabels.push(`S${4 - w}`);
      const count = await this.appointmentRepo
        .createQueryBuilder('apt')
        .innerJoin('apt.slot', 'slot')
        .innerJoin('slot.appointmentDay', 'day')
        .where('apt.doctorId = :doctorId', { doctorId })
        .andWhere('day.date BETWEEN :start AND :end', {
          start: this.formatDate(weekStart),
          end: this.formatDate(weekEnd),
        })
        .getCount();
      monthCounts.push(count);
    }

    // Quarter data — last 3 months
    const quarterLabels: string[] = [];
    const quarterCounts: number[] = [];
    const monthNames = [
      'Jan',
      'Fév',
      'Mar',
      'Avr',
      'Mai',
      'Juin',
      'Juil',
      'Août',
      'Sep',
      'Oct',
      'Nov',
      'Déc',
    ];
    for (let m = 2; m >= 0; m--) {
      const mDate = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const mEnd = new Date(now.getFullYear(), now.getMonth() - m + 1, 0);
      quarterLabels.push(monthNames[mDate.getMonth()]);
      const count = await this.appointmentRepo
        .createQueryBuilder('apt')
        .innerJoin('apt.slot', 'slot')
        .innerJoin('slot.appointmentDay', 'day')
        .where('apt.doctorId = :doctorId', { doctorId })
        .andWhere('day.date BETWEEN :start AND :end', {
          start: this.formatDate(mDate),
          end: this.formatDate(mEnd),
        })
        .getCount();
      quarterCounts.push(count);
    }

    const weekTotal = weekCounts.reduce((a, b) => a + b, 0);
    const monthTotal = monthCounts.reduce((a, b) => a + b, 0);
    const quarterTotal = quarterCounts.reduce((a, b) => a + b, 0);

    return {
      week: {
        title: 'Cette semaine',
        data: weekLabels.map((label, i) => ({ label, count: weekCounts[i] })),
        trend: `${weekTotal} consultations`,
      },
      month: {
        title: 'Ce mois',
        data: monthLabels.map((label, i) => ({ label, count: monthCounts[i] })),
        trend: `${monthTotal} consultations`,
      },
      quarter: {
        title: 'Ce trimestre',
        data: quarterLabels.map((label, i) => ({
          label,
          count: quarterCounts[i],
        })),
        trend: `${quarterTotal} consultations`,
      },
    };
  }

  private async buildPatientEvolutionChart(branchIds: string[]) {
    const labels: string[] = [];
    const values: number[] = [];
    if (!branchIds.length) return { labels, values };

    const monthNames = [
      'Jan',
      'Fév',
      'Mar',
      'Avr',
      'Mai',
      'Juin',
      'Juil',
      'Août',
      'Sep',
      'Oct',
      'Nov',
      'Déc',
    ];
    const now = new Date();

    for (let m = 5; m >= 0; m--) {
      const mDate = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const mEnd = new Date(now.getFullYear(), now.getMonth() - m + 1, 0);
      labels.push(monthNames[mDate.getMonth()]);

      const count = await this.patientRepository
        .countPatientsByBranchIds(branchIds, undefined, mEnd)
        .catch(() => 0);

      values.push(count);
    }

    return { labels, values };
  }

  private async getAvailableDoctorsForOwner(branchIds: string[]) {
    if (!branchIds.length) return [];

    const associations = await this.doctorBranchRepo.find({
      where: { branchId: In(branchIds), isActive: true },
      relations: ['doctor', 'doctor.user', 'branch', 'branch.clinic'],
      take: 20,
    });

    const seen = new Set<string>();
    return associations
      .filter((a) => {
        if (!a.doctor || seen.has(a.doctor.id)) return false;
        seen.add(a.doctor.id);
        return true;
      })
      .map((a) => ({
        id: a.doctor.id,
        name: a.doctor.user
          ? `Dr. ${a.doctor.user.firstName ?? ''} ${a.doctor.user.lastName ?? ''}`.trim()
          : 'Docteur',
        specialty: resolveSpecialty(a.doctor.specialization) ?? a.doctor.specialization ?? 'GENERAL_MEDICINE',
        clinic: a.branch?.clinic?.name ?? 'Clinique',
      }));
  }

  private emptyDoctorAnalytics(doctorName: string) {
    return {
      doctorName,
      todayAppointments: [],
      totalPatients: 0,
      totalMedicalRecords: 0,
      stockAlertsCount: 0,
      chartData: {
        week: { title: 'Cette semaine', data: [], trend: '0 consultations' },
        month: { title: 'Ce mois', data: [], trend: '0 consultations' },
        quarter: { title: 'Ce trimestre', data: [], trend: '0 consultations' },
      },
      consultationTypes: {},
      totalConsultations: 0,
      averageDuration: 0,
      satisfaction: 0,
      pendingJoinRequests: [],
      urgentStockAlerts: [],
    };
  }

  private emptyClinicOwnerAnalytics() {
    return {
      totalClinics: 0,
      totalBranches: 0,
      globalStats: {
        totalDoctors: 0,
        newDoctors: 0,
        totalPatients: 0,
        newPatients: 0,
        monthlyRevenue: 0,
        revenueGrowth: 0,
      },
      patientsData: { labels: [], values: [] },
      occupancyRate: 0,
      avgPatientsPerDoctor: 0,
      avgAppointmentsPerDay: 0,
      availableDoctors: [],
    };
  }
}
