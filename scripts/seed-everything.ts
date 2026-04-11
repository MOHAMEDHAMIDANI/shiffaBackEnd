/**
 * COMPLETE System Seed — seeds ALL tables for full testing
 *
 * Usage:
 *   cd shiffa
 *   npx ts-node -r tsconfig-paths/register scripts/seed-everything.ts
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import * as crypto from 'crypto';

import { UserEntity } from '../src/user/entity/user.entity';
import { DoctorEntity } from '../src/doctor/entity/doctor.entity';
import { PatientEntity } from '../src/patient/entity/patient.entity';
import { ClinicEntity } from '../src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from '../src/clinic_branch/entity/clinic_branch.entity';
import { ClinicOwnerEntity } from '../src/clinic_owner/entity/clinic_owner.entity';
import { DoctorBranchAssociationEntity } from '../src/doctor-branch-association/doctor_branch_associations.entity';
import { DoctorClinicEntity } from '../src/doctor_clinic/entity/doctor_clinic.entity';
import { DoctorAvailabilityEntity } from '../src/doctor_availability/entity/doctor_availability.entity';
import { ClinicStaffEntity } from '../src/clinic_staff/entity/clinic_staff.entity';
import { ClinicRoleEntity } from '../src/clinic_staff/entity/clinic_role.entity';
import { StaffScheduleEntity } from '../src/clinic_staff/entity/staff_schedule.entity';
import { StaffLeaveEntity } from '../src/clinic_staff/entity/staff_leave.entity';
import { ClinicMemberEntity } from '../src/clinic_member/entity/clinic_member.entity';
import { PatientClinicEntity } from '../src/patient/entity/patient-clinic.entity';
import { PatientDoctorEntity, PatientDoctorRelationship } from '../src/patient/entity/patient-doctor.entity';
import { AppointmentDayEntity } from '../src/appointment/entity/appointment-day.entity';
import { AppointmentSlotEntity } from '../src/appointment/entity/appointment_slot.entity';
import { AppointmentEntity } from '../src/appointment/entity/appointment.entity';
import { PrescriptionEntity } from '../src/prescription/entity/prescription.entity';
import { PrescriptionItemEntity } from '../src/prescription_item/entity/prescription_item.entity';
import { PrescriptionTemplateEntity } from '../src/prescription_template/entity/prescription_template.entity';
import { PrescriptionTemplateItemEntity } from '../src/prescription_template/entity/prescription_template_item.entity';
import { PrescriptionHistoryEntity } from '../src/prescription_history/entity/prescription_history.entity';
import { QueueSessionEntity } from '../src/clinic_queue/entity/queue_session.entity';
import { QueueTicketEntity } from '../src/clinic_queue/entity/queue_ticket.entity';
import { QueuePriorityCategoryEntity } from '../src/clinic_queue/entity/queue_priority_category.entity';
import { DoctorQueueScheduleEntity } from '../src/clinic_queue/entity/doctor_queue_schedule.entity';
import { BranchQueueEntity } from '../src/clinic_queue/entity/branch_queue.entity';
import { NotificationEntity } from '../src/notification/entity/notification.entity';
import { NotificationPreferenceEntity } from '../src/notification/entity/notification-preference.entity';
import { NotificationQuietHoursEntity } from '../src/notification/entity/notification-quiet-hours.entity';
import { MedicalDocumentEntity } from '../src/medical_document/entity/medical_document.entity';
import { MedicalRecordEntity } from '../src/medical_record/entity/medical_record.entity';
import { DocumentRecordLinkEntity } from '../src/document_record_link/entity/document_record_link.entity';
import { NoteEntity } from '../src/note/entity/note.entity';
import { CategoryEntity } from '../src/category/entity/category.entity';
import { ClinicStockEntity } from '../src/clinic_stock/entity/clinic_stock.entity';
import { ClinicMedicationStockEntity } from '../src/clinic_medication_stock/entity/clinic_medication_stock.entity';
import { ConversationEntity } from '../src/chat_message/entity/conversation.entity';
import { ConversationParticipantEntity } from '../src/chat_message/entity/conversation_participant.entity';
import { MessageEntity } from '../src/chat_message/entity/message.entity';
import { VideoConsultationEntity } from '../src/video_consultation/entity/video_consultation.entity';
import { DoctorLeaveRequestEntity } from '../src/doctor_leave/entity/doctor_leave.entity';
import { DoctorLeaveBranchEntity } from '../src/doctor_leave/entity/doctor_leave_branch.entity';
import { ClinicApplication } from '../src/clinic_application/entity/clinic_application.entity';
import { ClinicJoinRequestEntity } from '../src/clinic_join_request/entity/clinic_join_request.entity';
import { RecurringPatternEntity } from '../src/appointment/entity/recurring-pattern.entity';
import { RecurringAppointmentEntity } from '../src/appointment/entity/recurring-appointment.entity';
import { SubscriptionPlanEntity } from '../src/subscription/entity/subscription_plan.entity';
import { ClinicSubscriptionEntity } from '../src/subscription/entity/clinic_subscription.entity';
import { InpatientAdmissionEntity } from '../src/inpatient/entity/inpatient_admission.entity';
import { VisitEntity } from '../src/visit/entity/visit.entity';
import { InvoiceEntity } from '../src/billing/entity/invoice.entity';
import { InvoiceItemEntity } from '../src/billing/entity/invoice_item.entity';
import { Rating as RatingEntity } from '../src/rating/rating.entity';
import { BillingPaymentEntity } from '../src/billing/entity/payment.entity';
import { MedicationCatalogEntity } from '../src/medication_catalog/entity/medication_catalog.entity';
import { ClinicMedicationEntity } from '../src/medication_catalog/entity/clinic_medication.entity';
import { DoctorMedicationEntity } from '../src/medication_catalog/entity/doctor_medication.entity';
import { OnboardingProgressEntity } from '../src/onboarding/entity/onboarding_progress.entity';
import { PermissionAuditLogEntity } from '../src/permission_audit_log/entity/permission_audit_log.entity';
import { JobExecutionLogEntity } from '../src/subscription/entity/job_execution_log.entity';

import {
  role_type,
  gender_type,
  blood_type,
  staff_role_type,
  staff_permission,
  staff_status,
  employment_type,
  clinic_type,
  appointment_status,
  prescription_status,
  prescription_type,
  dosage_form,
  medical_specialty,
  stock_status,
  CategoryType,
  queue_session_status,
  queue_ticket_status,
  queue_entry_type,
  queue_hold_behavior,
  queue_dispatch_mode,
  notification_category,
  NotificationChannel,
  NotificationStatus,
  leave_type,
  leave_request_status,
  DaysOfTheWeek,
  uploader_type,
  security_level,
  document_status,
  ConversationType,
  ParticipantType,
  ParticipantRole,
  MessageType,
  frequency_type,
  clinic_member_source,
  SubscriptionPlanTier,
  SubscriptionStatus,
  visit_type,
  visit_status,
  inpatient_status,
  invoice_status,
  payment_method,
  TaxType,
  ClinicMode,
  OnboardingTrack,
  job_execution_status,
} from '../src/common/enum/all.enum';

// ──────────────────────────────────────────────
// helpers
// ──────────────────────────────────────────────
const today = new Date();
const todayStr = today.toISOString().slice(0, 10);
const tomorrow = new Date(today);
tomorrow.setDate(today.getDate() + 1);
const yesterday = new Date(today);
yesterday.setDate(today.getDate() - 1);
const nextWeek = new Date(today);
nextWeek.setDate(today.getDate() + 7);
const lastMonth = new Date(today);
lastMonth.setMonth(today.getMonth() - 1);
const nextMonth = new Date(today);
nextMonth.setMonth(today.getMonth() + 1);
const nextYear = new Date(today);
nextYear.setFullYear(today.getFullYear() + 1);
const threeMonthsLater = new Date(today);
threeMonthsLater.setMonth(today.getMonth() + 3);

function dateStr(d: Date) {
  return d.toISOString().slice(0, 10);
}

async function seed() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const ds = app.get(DataSource);

  // --- RELIABILITY HELPERS ---
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const withRetry = async <T>(
    operation: () => Promise<T>,
    name: string,
    maxRetries = 5,
  ): Promise<T> => {
    let lastError: any;
    for (let i = 0; i < maxRetries; i++) {
      try {
        return await operation();
      } catch (err: any) {
        lastError = err;
        // Check for common connection errors
        const isConnError = 
          err.message?.toLowerCase().includes('connection terminated') ||
          err.message?.toLowerCase().includes('timeout') ||
          err.message?.toLowerCase().includes('econnreset') ||
          err.code === '57P01' || // admin_shutdown
          err.code === '57P03';   // cannot_connect_now
          
        if (isConnError && i < maxRetries - 1) {
          const delay = (i + 1) * 1000;
          console.log(`   ⚠️ [${name}] Connection issue, retrying in ${delay}ms... (Attempt ${i + 1}/${maxRetries})`);
          await sleep(delay);
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  };

  const userRepo = ds.getRepository(UserEntity);
  const ownerRepo = ds.getRepository(ClinicOwnerEntity);
  const clinicRepo = ds.getRepository(ClinicEntity);
  const branchRepo = ds.getRepository(ClinicBranchEntity);
  const doctorRepo = ds.getRepository(DoctorEntity);
  const doctorClinicRepo = ds.getRepository(DoctorClinicEntity);
  const assocRepo = ds.getRepository(DoctorBranchAssociationEntity);
  const availRepo = ds.getRepository(DoctorAvailabilityEntity);
  const patientRepo = ds.getRepository(PatientEntity);
  const patientClinicRepo = ds.getRepository(PatientClinicEntity);
  const memberRepo = ds.getRepository(ClinicMemberEntity);
  const staffRepo = ds.getRepository(ClinicStaffEntity);
  const roleRepo = ds.getRepository(ClinicRoleEntity);
  const scheduleRepo = ds.getRepository(StaffScheduleEntity);
  const staffLeaveRepo = ds.getRepository(StaffLeaveEntity);
  const dayRepo = ds.getRepository(AppointmentDayEntity);
  const slotRepo = ds.getRepository(AppointmentSlotEntity);
  const apptRepo = ds.getRepository(AppointmentEntity);
  const rxRepo = ds.getRepository(PrescriptionEntity);
  const rxItemRepo = ds.getRepository(PrescriptionItemEntity);
  const rxTemplateRepo = ds.getRepository(PrescriptionTemplateEntity);
  const rxTemplateItemRepo = ds.getRepository(PrescriptionTemplateItemEntity);
  const rxHistoryRepo = ds.getRepository(PrescriptionHistoryEntity);
  const queueSessionRepo = ds.getRepository(QueueSessionEntity);
  const queueTicketRepo = ds.getRepository(QueueTicketEntity);
  const queuePriorityRepo = ds.getRepository(QueuePriorityCategoryEntity);
  const doctorQueueRepo = ds.getRepository(DoctorQueueScheduleEntity);
  const branchQueueRepo = ds.getRepository(BranchQueueEntity);
  const notifRepo = ds.getRepository(NotificationEntity);
  const notifPrefRepo = ds.getRepository(NotificationPreferenceEntity);
  const quietRepo = ds.getRepository(NotificationQuietHoursEntity);
  const medDocRepo = ds.getRepository(MedicalDocumentEntity);
  const medRecRepo = ds.getRepository(MedicalRecordEntity);
  const docRecLinkRepo = ds.getRepository(DocumentRecordLinkEntity);
  const noteRepo = ds.getRepository(NoteEntity);
  const categoryRepo = ds.getRepository(CategoryEntity);
  const stockRepo = ds.getRepository(ClinicStockEntity);
  const medStockRepo = ds.getRepository(ClinicMedicationStockEntity);
  const convoRepo = ds.getRepository(ConversationEntity);
  const participantRepo = ds.getRepository(ConversationParticipantEntity);
  const messageRepo = ds.getRepository(MessageEntity);
  const videoRepo = ds.getRepository(VideoConsultationEntity);
  const doctorLeaveRepo = ds.getRepository(DoctorLeaveRequestEntity);
  const leaveBranchRepo = ds.getRepository(DoctorLeaveBranchEntity);
  const clinicAppRepo = ds.getRepository(ClinicApplication);
  const joinReqRepo = ds.getRepository(ClinicJoinRequestEntity);
  const recurPatternRepo = ds.getRepository(RecurringPatternEntity);
  const recurApptRepo = ds.getRepository(RecurringAppointmentEntity);
  const patientDoctorRepo = ds.getRepository(PatientDoctorEntity);
  const subPlanRepo = ds.getRepository(SubscriptionPlanEntity);
  const subRepo = ds.getRepository(ClinicSubscriptionEntity);
  const inpatientRepo = ds.getRepository(InpatientAdmissionEntity);
  const visitRepo = ds.getRepository(VisitEntity);
  const invoiceRepo = ds.getRepository(InvoiceEntity);
  const invItemRepo = ds.getRepository(InvoiceItemEntity);
  const ratingRepo = ds.getRepository(RatingEntity);
  const paymentRepo = ds.getRepository(BillingPaymentEntity);
  const medCatalogRepo = ds.getRepository(MedicationCatalogEntity);
  const clinicMedRepo = ds.getRepository(ClinicMedicationEntity);
  const doctorMedRepo = ds.getRepository(DoctorMedicationEntity);
  const onboardingRepo = ds.getRepository(OnboardingProgressEntity);
  const auditRepo = ds.getRepository(PermissionAuditLogEntity);
  const jobLogRepo = ds.getRepository(JobExecutionLogEntity);

  console.log('\n🌱 ═══════════════════════════════════════════');
  console.log('   SHIFFA — FULL DATABASE SEED');
  console.log('═══════════════════════════════════════════\n');

  // ═══════════════════════════════════════════════
  // CLEAR DATABASE
  // ═══════════════════════════════════════════════
  console.log('🌱 Starting database seed...')
  
  // Verify encryption key
  const encryptionKey = process.env.ENCRYPTION_KEY?.trim();
  if (!encryptionKey) {
    console.error('❌ ENCRYPTION_KEY not found in environment variables!');
    process.exit(1);
  }
  const keyHash = crypto.createHash('sha256').update(encryptionKey).digest('hex').substring(0, 8);
  console.log(`🛡️  Encryption Key Verified. Hash: [${keyHash}]`);
  console.log('   (Ensure this matches the [Key Hash] in your backend startup logs)');

  const tableNames = [
    'medication_catalog',
    'clinic_medication',
    'doctor_medication',
    'onboarding_progress',
    'permission_audit_log',
    'job_execution_log',
    'recurring_appointment',
    'recurring_pattern',
    'clinic_join_request',
    'clinic_applications',
    'doctor_leave_branch',
    'doctor_leave_request',
    'leave_credit_transactions',
    'leave_appointment_conflicts',
    'video_consultation',
    'message',
    'typing_indicator',
    'message_read_receipt',
    'file_attachment',
    'conversation_participant',
    'conversation',
    'patient_doctor',
    'patient_clinic',
    'clinic_medication_stock',
    'clinic_stock',
    'category',
    'note',
    'document_record_link',
    'medical_record',
    'medical_document',
    'emergency_access',
    'compliance_report',
    'document_access_log',
    'access_policy',
    'security_event',
    'patient_consent',
    'permission_request',
    'notification_quiet_hours',
    'notification_preference',
    'notification',
    'branch_queue',
    'doctor_queue_schedule',
    'queue_priority_category',
    'queue_ticket',
    'queue_session',
    'prescription_history',
    'prescription_template_item',
    'prescription_template',
    'prescription_item',
    'prescription',
    'appointment_slot',
    'appointment_day',
    'staff_leave',
    'staff_schedule',
    'clinic_staff_audit_log',
    'clinic_role',
    'clinic_staff',
    'clinic_member',
    'patient',
    'patient_insurance',
    'appointment',
    'doctor_clinic',
    'doctor_branch_associations',
    'doctor_availability',
    'doctor',
    'clinic_branch',
    'clinic_owner',
    'clinic',
    'billing_refund',
    'billing_price_list',
    'billing_payment',
    'billing_invoice_sequence',
    'billing_invoice_item',
    'billing_invoice',
    'billing_corporate_account',
    'insurance_provider',
    'insurance_plan',
    'visit',
    'inpatient_admission',
    'clinic_subscription',
    'subscription_plan',
    'ratings',
    '"user"',
  ];

  for (const tableName of tableNames) {
    await withRetry(async () => {
      await ds.query(`TRUNCATE TABLE ${tableName} CASCADE;`);
    }, `Truncate ${tableName}`);
  }

  console.log('   ✅ Database cleared');
  
  // ═══════════════════════════════════════════════
  // 0. SUBSCRIPTION PLANS
  // ═══════════════════════════════════════════════
  console.log('💎 Creating Subscription Plans...');
  
  const soloPlan = await withRetry(() => subPlanRepo.save(subPlanRepo.create({
    name: 'Plan Solo',
    tier: SubscriptionPlanTier.SOLO,
    maxDoctors: 1,
    maxBranches: 1,
    monthlyPriceUSD: 29.99,
    features: {
      billing: true,
      chat: true,
      analytics: false,
      inpatient: false,
    },
  })), 'Solo Plan');

  const clinicPlan = await withRetry(() => subPlanRepo.save(subPlanRepo.create({
    name: 'Plan Clinique',
    tier: SubscriptionPlanTier.CLINIC,
    maxDoctors: 10,
    maxBranches: 3,
    monthlyPriceUSD: 99.99,
    features: {
      billing: true,
      chat: true,
      analytics: true,
      inpatient: true,
    },
  })), 'Clinic Plan');

  const premiumPlan = await withRetry(() => subPlanRepo.save(subPlanRepo.create({
    name: 'Plan Premium',
    tier: SubscriptionPlanTier.PREMIUM,
    maxDoctors: 100,
    maxBranches: 20,
    monthlyPriceUSD: 249.99,
    features: {
      billing: true,
      chat: true,
      analytics: true,
      inpatient: true,
      priority_support: true,
    },
  })), 'Premium Plan');

  console.log('   ✅ 3 subscription plans ready');
  await sleep(500);
  // 1. USERS
  // ═══════════════════════════════════════════════
  console.log('👤 Creating Users...');
  await sleep(200);

  const makeUser = async (data: Partial<UserEntity>) => {
    return withRetry(async () => {
      let u = await userRepo.findOne({
        where: [
          ...(data.email ? [{ email: data.email }] : []),
          ...(data.phoneNumber ? [{ phoneNumber: data.phoneNumber }] : []),
        ],
      });
      if (!u)
        u = (await userRepo.save(
          userRepo.create({
            isActive: true,
            isPhoneVerified: true,
            isEmailVerified: true,
            ...data,
          } as any),
        )) as any;
      return u!;
    }, `User ${data.email || data.phoneNumber}`);
  };

  // Clinic owners
  const ownerUser1 = await makeUser({
    firstName: 'Chems',
    lastName: 'Benmoussa',
    email: 'chems@shiffa.dz',
    phoneNumber: '213550000001',
    role: role_type.CLINIC_OWNER,
    preferredLanguage: 'fr',
  });
  const ownerUser2 = await makeUser({
    firstName: 'Mohamed',
    lastName: 'Larbi',
    email: 'mohamed@shiffa.dz',
    phoneNumber: '213550000002',
    role: role_type.CLINIC_OWNER,
    preferredLanguage: 'ar',
  });
  const ownerUser3 = await makeUser({
    firstName: 'Chems Eddine',
    lastName: 'Bourabia',
    email: 'bourabiachemseddine@gmail.com',
    phoneNumber: '0553081189',
    role: role_type.CLINIC_OWNER,
    preferredLanguage: 'fr',
  });

  // Doctor users
  const docUser1 = await makeUser({
    firstName: 'Sarah',
    lastName: 'Khelifi',
    email: 'dr.sarah@shiffa.dz',
    phoneNumber: '213551111001',
    role: role_type.DOCTOR,
  });
  const docUser5 = await makeUser({
    firstName: 'Lydia',
    lastName: 'Djeghlaf',
    email: 'djeghlaf.habiba@gmail.com',
    phoneNumber: '0672571181',
    role: role_type.DOCTOR,
  });
  const docUser2 = await makeUser({
    firstName: 'Karim',
    lastName: 'Benali',
    email: 'dr.karim@shiffa.dz',
    phoneNumber: '213551111002',
    role: role_type.DOCTOR,
  });
  const docUser3 = await makeUser({
    firstName: 'Amina',
    lastName: 'Zerrouki',
    email: 'dr.amina@shiffa.dz',
    phoneNumber: '213551111003',
    role: role_type.DOCTOR,
  });
  const docUser4 = await makeUser({
    firstName: 'Reda',
    lastName: 'Hamidi',
    email: 'dr.reda@shiffa.dz',
    phoneNumber: '213551111004',
    role: role_type.DOCTOR,
  });

  // Staff users
  const staffUser1 = await makeUser({
    firstName: 'Nadia',
    lastName: 'Saidi',
    email: 'nadia@shiffa.dz',
    phoneNumber: '213552222001',
    role: role_type.RECEPTIONIST,
  });
  const staffUser2 = await makeUser({
    firstName: 'Omar',
    lastName: 'Bouaziz',
    email: 'omar@shiffa.dz',
    phoneNumber: '213552222002',
    role: role_type.NURSE,
  });
  const staffUser3 = await makeUser({
    firstName: 'Fatima',
    lastName: 'Djellali',
    email: 'fatima@shiffa.dz',
    phoneNumber: '213552222003',
    role: role_type.PHARMACIST,
  });
  const staffUser4 = await makeUser({
    firstName: 'Yacine',
    lastName: 'Merad',
    email: 'yacine@shiffa.dz',
    phoneNumber: '213552222004',
    role: role_type.LAB_TECHNICIAN,
  });
  const staffUser5 = await makeUser({
    firstName: 'Lina',
    lastName: 'Bouzidi',
    email: 'lina@shiffa.dz',
    phoneNumber: '213552222005',
    role: role_type.CLINIC_ADMIN,
  });
  const staffUser6 = await makeUser({
    firstName: 'Amine',
    lastName: 'Cherif',
    email: 'amine@shiffa.dz',
    phoneNumber: '213552222006',
    role: role_type.RECEPTIONIST,
  });

  // Patient users
  const patUser1 = await makeUser({
    firstName: 'Yassine',
    lastName: 'Ouali',
    email: 'yassine@patient.dz',
    phoneNumber: '213553333001',
    role: role_type.PATIENT,
  });
  const patUser2 = await makeUser({
    firstName: 'Amel',
    lastName: 'Kassa',
    email: 'amel@patient.dz',
    phoneNumber: '213553333002',
    role: role_type.PATIENT,
  });
  const patUser3 = await makeUser({
    firstName: 'Rachid',
    lastName: 'Toumi',
    email: 'rachid@patient.dz',
    phoneNumber: '213553333003',
    role: role_type.PATIENT,
  });
  const patUser4 = await makeUser({
    firstName: 'Samira',
    lastName: 'Mansouri',
    email: 'samira@patient.dz',
    phoneNumber: '213553333004',
    role: role_type.PATIENT,
  });
  const patUser9 = await makeUser({
    firstName: 'Mohammed',
    lastName: 'Hamidani',
    email: 'mohamidani1@gmail.com',
    phoneNumber: '0781075189',
    role: role_type.PATIENT,
  });
  const patUser5 = await makeUser({
    firstName: 'Bilal',
    lastName: 'Hadj',
    email: 'bilal@patient.dz',
    phoneNumber: '213553333005',
    role: role_type.PATIENT,
  });
  const patUser6 = await makeUser({
    firstName: 'Nour',
    lastName: 'Ferhat',
    email: 'nour@patient.dz',
    phoneNumber: '213553333006',
    role: role_type.PATIENT,
  });
  const patUser7 = await makeUser({
    firstName: 'Zineb',
    lastName: 'Brahimi',
    email: 'zineb@patient.dz',
    phoneNumber: '213553333007',
    role: role_type.PATIENT,
  });
  const patUser8 = await makeUser({
    firstName: 'Omar',
    lastName: 'Kader',
    email: 'omar@patient.dz',
    phoneNumber: '213553333008',
    role: role_type.PATIENT,
  });

  // Admin user
  const adminUser = await makeUser({
    firstName: 'Super',
    lastName: 'Admin',
    email: 'admin@shiffa.dz',
    phoneNumber: '213550000099',
    role: role_type.SUPER_ADMIN,
  });

  console.log(`   ✅ ${19} users ready`);
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 2. CLINIC OWNERS
  // ═══════════════════════════════════════════════
  console.log('🏢 Creating Clinic Owners...');

  const makeOwner = async (userId: string, maxClinics = 5) => {
    return withRetry(async () => {
      let o = await ownerRepo.findOne({ where: { userId } });
      if (!o)
        o = await ownerRepo.save(
          ownerRepo.create({ userId, isVerified: true, maxClinics }),
        );
      return o;
    }, `Owner ${userId}`);
  };

  const owner1 = await makeOwner(ownerUser1.id, 1);
  const owner2 = await makeOwner(ownerUser2.id, 3);
  const owner3 = await makeOwner(ownerUser3.id, 10);
  console.log('   ✅ 3 clinic owners ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 3. CLINICS
  // ═══════════════════════════════════════════════
  console.log('🏥 Creating Clinics...');
  await sleep(200);

  const makeClinic = async (data: any) => {
    return withRetry(async () => {
      let c = await clinicRepo.findOne({ where: { subdomain: data.subdomain } });
      if (!c) c = (await clinicRepo.save(clinicRepo.create(data))) as any;
      return c!;
    }, `Clinic ${data.subdomain}`);
  };

  const clinic1 = await makeClinic({
    name: "Centre Cardiologique d'Alger",
    subdomain: 'cardio-alger',
    ownerId: owner2.id,
    description:
      'Centre spécialisé en cardiologie et médecine vasculaire à Alger.',
    type: clinic_type.CARDIOLOGY,
    mode: ClinicMode.FULL,
    isActive: true,
    isVerified: true,
    verifiedAt: lastMonth,
    maxBranches: 5,
    subscriptionPlan: 'PREMIUM',
    status: 'ACTIVE',
    documentUploadEnabled: true,
    biography: 'Fondé en 2010, le centre offre des soins cardiaques de pointe.',
    faqs: [
      {
        question: 'Quels sont vos horaires?',
        answer: 'Du dimanche au jeudi, 8h-17h',
      },
      {
        question: 'Acceptez-vous la CNAS?',
        answer: 'Oui, nous acceptons CNAS et CASNOS.',
      },
    ],
  });

  const clinic2 = await makeClinic({
    name: 'Clinique Orthopédique Oran',
    subdomain: 'ortho-oran',
    ownerId: owner2.id,
    description: 'Clinique spécialisée en orthopédie et traumatologie.',
    type: clinic_type.ORTHOPEDIC,
    mode: ClinicMode.FULL,
    isActive: true,
    isVerified: true,
    verifiedAt: lastMonth,
    maxBranches: 3,
    subscriptionPlan: 'STANDARD',
    status: 'ACTIVE',
    documentUploadEnabled: true,
    faqs: [
      {
        question: 'Faites-vous les radiographies sur place?',
        answer: 'Oui, nous disposons d\'un service d\'imagerie complet.',
      },
      {
        question: 'Prenez-vous les urgences?',
        answer: 'Oui, 24h/24 pour la traumatologie.',
      },
    ],
  });

  const clinic3 = await makeClinic({
    name: 'Cabinet Médical Général Blida',
    subdomain: 'general-blida',
    ownerId: owner1.id,
    description: 'Cabinet de médecine générale et consultations familiales.',
    type: clinic_type.GENERAL,
    mode: ClinicMode.FULL,
    isActive: true,
    isVerified: true,
    verifiedAt: lastMonth,
    maxBranches: 2,
    subscriptionPlan: 'MANAGEMENT',
    status: 'ACTIVE',
    faqs: [
      {
        question: 'Faites-vous les visites à domicile?',
        answer: 'Oui, dans un rayon de 10km autour du cabinet.',
      },
      {
        question: 'Quels documents apporter?',
        answer: 'Votre carte Chifa et votre carnet de santé.',
      },
    ],
  });

  const clinic4 = await makeClinic({
    name: 'Cabinet de Dermatologie Dr. Hamidi',
    subdomain: 'dr-hamidi',
    ownerId: owner1.id, // Solo doctor can be their own owner or linked to one
    description: 'Cabinet spécialisé en dermatologie et soins de la peau.',
    type: clinic_type.DERMATOLOGY,
    mode: ClinicMode.SOLO,
    soloDoctorUserId: docUser4.id,
    isActive: true,
    isVerified: true,
    verifiedAt: lastMonth,
    maxBranches: 1,
    subscriptionPlan: 'SOLO',
    status: 'ACTIVE',
    faqs: [
      {
        question: 'Faites-vous du laser?',
        answer: 'Oui, nous disposons d\'un plateau technique laser complet.',
      },
    ],
  });

  const clinicShiffa = await makeClinic({
    name: 'Shiffa Premium Medical Center',
    subdomain: 'shiffa',
    ownerId: owner3.id,
    description: 'Centre médical d\'excellence offrant des soins premium et personnalisés.',
    type: clinic_type.SPECIALIZED,
    mode: ClinicMode.FULL,
    isActive: true,
    isVerified: true,
    verifiedAt: today,
    maxBranches: 10,
    subscriptionPlan: 'PREMIUM',
    status: 'ACTIVE',
    documentUploadEnabled: true,
    biography: 'Shiffa est une plateforme de santé innovante visant à moderniser les soins en Algérie.',
    faqs: [
      {
        question: 'Comment prendre RDV?',
        answer: 'Via notre application mobile ou directement sur le site web.',
      },
      {
        question: 'Quelles sont les spécialités disponibles?',
        answer: 'Cardiologie, Dermatologie, Gynécologie, et plus encore.',
      },
    ],
  });

  console.log('   ✅ 5 clinics ready (including Shiffa)');

  console.log('   ✅ 5 clinics ready (including Shiffa)');

  // ═══════════════════════════════════════════════
  // 3b. CLINIC SUBSCRIPTIONS
  // ═══════════════════════════════════════════════
  console.log('🎫 Creating Clinic Subscriptions...');

  const subShiffa = await withRetry(() => subRepo.save(subRepo.create({
    clinicId: clinicShiffa.id,
    planId: premiumPlan.id,
    status: SubscriptionStatus.ACTIVE,
    startDate: lastMonth,
    endDate: nextYear,
  })), 'Sub Shiffa');

  const sub1 = await withRetry(() => subRepo.save(subRepo.create({
    clinicId: clinic1.id,
    planId: premiumPlan.id,
    status: SubscriptionStatus.ACTIVE,
    startDate: lastMonth,
    endDate: nextYear,
  })), 'Sub 1');

  const sub2 = await withRetry(() => subRepo.save(subRepo.create({
    clinicId: clinic2.id,
    planId: clinicPlan.id,
    status: SubscriptionStatus.ACTIVE,
    startDate: lastMonth,
    endDate: nextYear,
  })), 'Sub 2');

  const sub3 = await withRetry(() => subRepo.save(subRepo.create({
    clinicId: clinic3.id,
    planId: soloPlan.id,
    status: SubscriptionStatus.ACTIVE,
    startDate: lastMonth,
    endDate: nextYear,
  })), 'Sub 3');

  const sub4 = await withRetry(() => subRepo.save(subRepo.create({
    clinicId: clinic4.id,
    planId: soloPlan.id,
    status: SubscriptionStatus.ACTIVE,
    startDate: lastMonth,
    endDate: nextYear,
  })), 'Sub 4');

  console.log('   ✅ 4 clinic subscriptions ready');

  // ═══════════════════════════════════════════════
  // 4. BRANCHES
  // ═══════════════════════════════════════════════
  console.log('🏗️  Creating Branches...');
  await sleep(200);
  const makeBranch = async (data: any, label: string) => {
    return withRetry(async () => {
      console.log(`   - Creating branch: ${label}...`);
      let b = await branchRepo.findOne({
        where: { phoneNumber: data.phoneNumber },
      });
      if (!b) b = (await branchRepo.save(branchRepo.create(data))) as any;
      console.log(`   - Branch ${label} ready`);
      return b!;
    }, `Branch ${label}`);
  };

  // Clinic 1 branches (Cardiology Algiers)
  const branch1a = await makeBranch({
    clinicId: clinic1.id,
    address: '12 Rue Didouche Mourad, Alger Centre',
    wilaya: 'Alger',
    commune: "Sidi M'Hamed",
    phoneNumber: '213021666001',
    email: 'centre@cardio-alger.dz',
    isMainBranch: true,
    isActive: true,
    latitude: 36.7538,
    longitude: 3.0588,
    openingTime: '08:00:00',
    closingTime: '17:00:00',
    openState: true,
    openStatus: true,
    acceptedInsurance: ['CNAS', 'CASNOS', 'MGen'],
    maxDoctors: 10,
    services: [
      { name: 'Consultation Cardiologique', price: 3000, duration: 30 },
      { name: 'Électrocardiogramme (ECG)', price: 1500, duration: 15 },
      { name: 'Échographie Cardiaque', price: 5000, duration: 45 },
      { name: 'Holter Tensionnel (MAPA)', price: 4000, duration: 15 },
      { name: 'Holter ECG (24h)', price: 6000, duration: 20 },
      { name: 'Épreuve d\'Effort', price: 7000, duration: 60 },
    ],
    appointmentDuration: '30 minutes',
    branchQueueSettings: { maxTicketsPerSession: 50, autoCloseTime: '17:00' },
  }, 'Branch 1a');

  const branch1b = await makeBranch({
    clinicId: clinic1.id,
    address: '45 Route de Zeralda, Zeralda',
    wilaya: 'Alger',
    commune: 'Zeralda',
    phoneNumber: '213021666002',
    email: 'zeralda@cardio-alger.dz',
    isMainBranch: false,
    isActive: true,
    latitude: 36.7113,
    longitude: 2.8577,
    openingTime: '09:00:00',
    closingTime: '16:00:00',
    openState: true,
    openStatus: true,
    acceptedInsurance: ['CNAS'],
    maxDoctors: 5,
    services: [
      { name: 'Consultation Cardiologique', price: 3000, duration: 30 },
      { name: 'Électrocardiogramme (ECG)', price: 1500, duration: 15 },
      { name: 'Échographie Cardiaque', price: 5000, duration: 45 },
      { name: 'Contrôle Stimulateur', price: 4000, duration: 30 },
      { name: 'Échographie Doppler', price: 4500, duration: 40 },
      { name: 'Réadaptation Cardiaque', price: 2500, duration: 60 },
    ],
    appointmentDuration: '30 minutes',
  }, 'Branch 1b');

  // Clinic 2 branches (Orthopedic Oran)
  const branch2a = await makeBranch({
    clinicId: clinic2.id,
    address: '8 Place du 1er Novembre, Oran Centre',
    wilaya: 'Oran',
    commune: 'Oran',
    phoneNumber: '213041222001',
    email: 'contact@ortho-oran.dz',
    isMainBranch: true,
    isActive: true,
    latitude: 35.6969,
    longitude: -0.6331,
    openingTime: '08:00:00',
    closingTime: '17:00:00',
    openState: true,
    openStatus: true,
    acceptedInsurance: ['CNAS', 'CASNOS'],
    maxDoctors: 8,
    services: [
      { name: 'Consultation Orthopédique', price: 2500, duration: 30 },
      { name: 'Radiographie Standard', price: 2000, duration: 20 },
      { name: 'Pose de Plâtre', price: 4500, duration: 40 },
      { name: 'Infiltration Articulaire', price: 3500, duration: 15 },
      { name: 'Rééducation Post-Op', price: 3000, duration: 45 },
      { name: 'Petite Chirurgie', price: 12000, duration: 90 },
    ],
    appointmentDuration: '30 minutes',
  }, 'Branch 2a');

  const branch2b = await makeBranch({
    clinicId: clinic2.id,
    address: '15 Boulevard Emir Abdelkader, Es Senia',
    wilaya: 'Oran',
    commune: 'Es Senia',
    phoneNumber: '213041222002',
    email: 'essenia@ortho-oran.dz',
    isMainBranch: false,
    isActive: true,
    latitude: 35.6472,
    longitude: -0.6367,
    openingTime: '09:00:00',
    closingTime: '16:00:00',
    openState: true,
    openStatus: true,
    acceptedInsurance: ['CNAS'],
    maxDoctors: 4,
    services: [
      { name: 'Consultation Orthopédique', price: 2500, duration: 30 },
      { name: 'Pansement Complexe', price: 1500, duration: 20 },
      { name: 'Réduction Fractures', price: 8000, duration: 60 },
      { name: 'Avis Spécialisé', price: 3000, duration: 30 },
      { name: 'Ponction Articulaire', price: 2500, duration: 20 },
      { name: 'Traitement Entorses', price: 4000, duration: 40 },
    ],
    appointmentDuration: '20 minutes',
  }, 'Branch 2b');

  // Clinic 3 branch (General Blida)
  const branch3a = await makeBranch({
    clinicId: clinic3.id,
    address: '22 Rue Ben Boulaid, Blida Centre',
    wilaya: 'Blida',
    commune: 'Blida',
    phoneNumber: '213025333001',
    email: 'contact@general-blida.dz',
    isMainBranch: true,
    isActive: true,
    latitude: 36.4688,
    longitude: 2.8277,
    openingTime: '08:30:00',
    closingTime: '16:30:00',
    openState: true,
    openStatus: true,
    acceptedInsurance: ['CNAS', 'CASNOS'],
    maxDoctors: 3,
    services: [
      { name: 'Consultation Générale', price: 1500, duration: 20 },
      { name: 'Certificat Aptitude', price: 1000, duration: 10 },
      { name: 'Prise Tension/Glycémie', price: 500, duration: 5 },
      { name: 'Lavage d\'Oreilles', price: 2000, duration: 15 },
      { name: 'Sutures de Plaies', price: 3000, duration: 30 },
      { name: 'Vaccination', price: 1000, duration: 10 },
    ],
    appointmentDuration: '20 minutes',
  }, 'Branch 3a');

  // Clinic 4 branch (Solo Dermatology)
  const branch4a = await makeBranch({
    clinicId: clinic4.id,
    address: '10 Rue des Frères Bouadou, Bir Mourad Rais',
    wilaya: 'Alger',
    commune: 'Bir Mourad Rais',
    phoneNumber: '213021555001',
    email: 'reda.hamidi@dermato.dz',
    isMainBranch: true,
    isActive: true,
    latitude: 36.7333,
    longitude: 3.0500,
    openingTime: '09:00:00',
    closingTime: '16:00:00',
    openState: true,
    openStatus: true,
    acceptedInsurance: ['CNAS'],
    maxDoctors: 1,
    services: [
      { name: 'Consultation Dermatologique', price: 2500, duration: 20 },
      { name: 'Séance Laser', price: 8000, duration: 45 },
      { name: 'Cryothérapie', price: 3000, duration: 15 },
    ],
    appointmentDuration: '20 minutes',
  }, 'Branch 4a');

  // Shiffa Branch
  const branchShiffa = await makeBranch({
    clinicId: clinicShiffa.id,
    address: 'Lotissement El Feth, El Biar, Alger',
    wilaya: 'Alger',
    commune: 'El Biar',
    phoneNumber: '023456789',
    email: 'contact@shiffa.dz',
    isMainBranch: true,
    isActive: true,
    latitude: 36.7667,
    longitude: 3.0333,
    openingTime: '08:00:00',
    closingTime: '18:00:00',
    openState: true,
    openStatus: true,
    acceptedInsurance: ['CNAS', 'CASNOS', 'SAA'],
    maxDoctors: 20,
    services: [
      { name: 'Consultation Spécialisée', price: 4000, duration: 30 },
      { name: 'Bilan de Santé Premium', price: 15000, duration: 120 },
      { name: 'Échographie de Point', price: 6000, duration: 45 },
    ],
    appointmentDuration: '30 minutes',
  }, 'Shiffa Main Branch');

  console.log('   ✅ 7 branches ready (including Shiffa)');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 5. DOCTORS
  // ═══════════════════════════════════════════════
  console.log('🩺 Creating Doctors...');

  const makeDoctor = async (userId: string, data: any) => {
    let d = await doctorRepo.findOne({ where: { userId } });
    if (!d)
      d = (await doctorRepo.save(
        doctorRepo.create({
          userId,
          isAvailable: true,
          isVerified: true,
          ...data,
        }),
      )) as any;
    return d!;
  };

  const doctor1 = await makeDoctor(docUser1.id, {
    specialization: 'Cardiology',
    subSpecializations: ['Interventional Cardiology', 'Echocardiography'],
    languages: ['fr', 'ar', 'en'],
    bio: "Cardiologue interventionnelle avec 15 ans d'expérience.",
    education: "Faculté de Médecine d'Alger, CHU Mustapha Pacha",
    yearsOfExperience: 15,
    isPremium: true,
    primaryBranchId: branch1a.id,
    rating: 4.8,
    ratingCount: 120,
  });

  const doctor2 = await makeDoctor(docUser2.id, {
    specialization: 'Orthopedics',
    subSpecializations: ['Sports Medicine', 'Joint Replacement'],
    languages: ['fr', 'ar'],
    bio: 'Spécialiste en chirurgie orthopédique et traumatologie du sport.',
    education: "Université d'Oran, Formation en France",
    yearsOfExperience: 12,
    primaryBranchId: branch2a.id,
    rating: 4.6,
    ratingCount: 85,
  });

  const doctor3 = await makeDoctor(docUser3.id, {
    specialization: 'Médecine Générale',
    languages: ['fr', 'ar'],
    bio: 'Médecin généraliste, consultations familiales.',
    education: 'Faculté de Médecine de Blida',
    yearsOfExperience: 8,
    primaryBranchId: branch3a.id,
    rating: 4.5,
    ratingCount: 200,
  });

  const doctor4 = await makeDoctor(docUser4.id, {
    specialization: 'Dermatology',
    languages: ['fr', 'ar', 'en'],
    bio: 'Dermatologue spécialisé en laser et dermato-cosmétique.',
    education: "Faculté de Médecine d'Alger",
    yearsOfExperience: 10,
    primaryBranchId: branch4a.id,
    rating: 4.7,
    ratingCount: 60,
  });

  const doctor5 = await makeDoctor(docUser5.id, {
    specialization: 'Gynécologie-Obstétrique',
    languages: ['fr', 'ar', 'en'],
    bio: 'Spécialiste en fertilité et suivi de grossesse à haut risque.',
    education: "Faculté de Médecine d'Alger",
    yearsOfExperience: 12,
    primaryBranchId: branchShiffa.id,
    rating: 5.0,
    ratingCount: 15,
  });

  console.log('   ✅ 5 doctors ready (including Dr. Djeghlaf)');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 6. DOCTOR-CLINIC + DOCTOR-BRANCH ASSOCIATIONS
  // ═══════════════════════════════════════════════
  console.log('🔗 Creating Doctor associations...');

  const makeDoctorClinic = async (data: any) => {
    let dc = await doctorClinicRepo.findOne({
      where: { doctorId: data.doctorId, clinicId: data.clinicId },
    });
    if (!dc)
      dc = (await doctorClinicRepo.save(doctorClinicRepo.create(data))) as any;
    return dc;
  };

  const makeBranchAssoc = async (data: any) => {
    let a = await assocRepo.findOne({
      where: { doctorId: data.doctorId, branchId: data.branchId },
    });
    if (!a) a = (await assocRepo.save(assocRepo.create(data))) as any;
    return a;
  };

  // Doctor1 (Cardio) → Clinic1 branch1a(main) + branch1b
  await makeDoctorClinic({
    doctorId: doctor1.id,
    clinicId: clinic1.id,
    clinicBranchId: branch1a.id,
    consultationFee: 3000,
    isActive: true,
    startDate: dateStr(lastMonth),
  });
  const assoc1a = await makeBranchAssoc({
    doctorId: doctor1.id,
    branchId: branch1a.id,
    associationType: 'PRIMARY',
    employmentType: 'FULL_TIME',
    isActive: true,
    consultationFee: 3000,
    leaveCredits: 20,
    appointmentDuration: 30,
    maxPatientsPerSlot: 1,
    workingHours: {
      0: { start: '08:00', end: '12:00' },
      1: { start: '08:00', end: '17:00' },
      2: { start: '08:00', end: '17:00' },
      3: { start: '08:00', end: '17:00' },
      4: { start: '08:00', end: '12:00' },
    },
  });
  const assoc1b = await makeBranchAssoc({
    doctorId: doctor1.id,
    branchId: branch1b.id,
    associationType: 'PART_TIME',
    employmentType: 'PART_TIME',
    isActive: true,
    consultationFee: 3000,
    leaveCredits: 10,
    appointmentDuration: 30,
  });

  // Doctor1 (Sarah) also works at Clinic 2 Branch 2a (Oran) part-time
  await makeDoctorClinic({
    doctorId: doctor1.id,
    clinicId: clinic2.id,
    clinicBranchId: branch2a.id,
    consultationFee: 4000,
    isActive: true,
    startDate: dateStr(lastMonth),
  });
  await makeBranchAssoc({
    doctorId: doctor1.id,
    branchId: branch2a.id,
    associationType: 'PART_TIME',
    employmentType: 'CONTRACTOR',
    isActive: true,
    consultationFee: 4000,
    appointmentDuration: 45,
  });

  // Doctor5 (Gyno) → Clinic Shiffa branchShiffa
  await makeDoctorClinic({
    doctorId: doctor5.id,
    clinicId: clinicShiffa.id,
    clinicBranchId: branchShiffa.id,
    consultationFee: 4000,
    isActive: true,
    startDate: dateStr(yesterday),
  });
  await makeBranchAssoc({
    doctorId: doctor5.id,
    branchId: branchShiffa.id,
    associationType: 'PRIMARY',
    employmentType: 'FULL_TIME',
    isActive: true,
    consultationFee: 4000,
    appointmentDuration: 30,
    workingHours: {
      0: { start: '08:00', end: '16:00' },
      1: { start: '08:00', end: '16:00' },
      2: { start: '08:00', end: '16:00' },
      3: { start: '08:00', end: '16:00' },
      4: { start: '08:00', end: '16:00' },
    },
  });

  // Doctor2 (Ortho) → Clinic2 branch2a
  await makeDoctorClinic({
    doctorId: doctor2.id,
    clinicId: clinic2.id,
    clinicBranchId: branch2a.id,
    consultationFee: 2500,
    isActive: true,
    startDate: dateStr(lastMonth),
  });
  const assoc2a = await makeBranchAssoc({
    doctorId: doctor2.id,
    branchId: branch2a.id,
    associationType: 'PRIMARY',
    employmentType: 'FULL_TIME',
    isActive: true,
    consultationFee: 2500,
    leaveCredits: 20,
    appointmentDuration: 30,
    maxPatientsPerSlot: 1,
    workingHours: {
      0: { start: '08:00', end: '17:00' },
      1: { start: '08:00', end: '17:00' },
      2: { start: '08:00', end: '17:00' },
      3: { start: '08:00', end: '17:00' },
      4: { start: '08:00', end: '12:00' },
    },
  });

  // Doctor3 (General) → Clinic3 branch3a
  await makeDoctorClinic({
    doctorId: doctor3.id,
    clinicId: clinic3.id,
    clinicBranchId: branch3a.id,
    consultationFee: 1500,
    isActive: true,
    startDate: dateStr(lastMonth),
  });
  const assoc3a = await makeBranchAssoc({
    doctorId: doctor3.id,
    branchId: branch3a.id,
    associationType: 'PRIMARY',
    employmentType: 'FULL_TIME',
    isActive: true,
    consultationFee: 1500,
    leaveCredits: 15,
    appointmentDuration: 20,
    maxPatientsPerSlot: 1,
    workingHours: {
      0: { start: '08:30', end: '16:30' },
      1: { start: '08:30', end: '16:30' },
      2: { start: '08:30', end: '16:30' },
      3: { start: '08:30', end: '16:30' },
      4: { start: '08:30', end: '12:00' },
    },
  });

  // Doctor4 (Cardio2) → Clinic1 branch1a
  await makeDoctorClinic({
    doctorId: doctor4.id,
    clinicId: clinic1.id,
    clinicBranchId: branch1a.id,
    consultationFee: 3000,
    isActive: true,
    startDate: dateStr(lastMonth),
  });
  const assoc4a = await makeBranchAssoc({
    doctorId: doctor4.id,
    branchId: branch1a.id,
    associationType: 'PART_TIME',
    employmentType: 'PART_TIME',
    isActive: true,
    consultationFee: 3000,
    leaveCredits: 10,
    appointmentDuration: 30,
  });

  console.log('   ✅ Doctor associations ready');

  // ═══════════════════════════════════════════════
  // 7. DOCTOR AVAILABILITY
  // ═══════════════════════════════════════════════
  console.log('📅 Creating Doctor Availability...');

  const makeAvail = async (data: any) => {
    return withRetry(async () => {
      let a = await availRepo.findOne({
        where: {
          doctorId: data.doctorId,
          branchId: data.branchId,
          dayOfWeek: data.dayOfWeek,
        },
      });
      if (!a) a = (await availRepo.save(availRepo.create(data))) as any;
      return a;
    }, `Avail ${data.doctorId}-${data.dayOfWeek}`);
  };

  // Doctor1 availability at branch1a: Sun-Thu 8-17
  for (const day of [0, 1, 2, 3, 4]) {
    await makeAvail({
      doctorId: doctor1.id,
      clinicId: clinic1.id,
      branchId: branch1a.id,
      dayOfWeek: day,
      startTime: '08:00',
      endTime: '17:00',
      isAvailable: true,
      slotDuration: '30 minutes',
      breakStartTime: '12:00',
      breakEndTime: '13:00',
    });
  }
  // Doctor2 availability at branch2a: Sun-Thu 8-17
  for (const day of [0, 1, 2, 3, 4]) {
    await makeAvail({
      doctorId: doctor2.id,
      clinicId: clinic2.id,
      branchId: branch2a.id,
      dayOfWeek: day,
      startTime: '08:00',
      endTime: '17:00',
      isAvailable: true,
      slotDuration: '30 minutes',
      breakStartTime: '12:00',
      breakEndTime: '13:00',
    });
  }
  // Doctor3 availability at branch3a: Sun-Thu 8:30-16:30
  for (const day of [0, 1, 2, 3, 4]) {
    await makeAvail({
      doctorId: doctor3.id,
      clinicId: clinic3.id,
      branchId: branch3a.id,
      dayOfWeek: day,
      startTime: '08:30',
      endTime: '16:30',
      isAvailable: true,
      slotDuration: '20 minutes',
      breakStartTime: '12:00',
      breakEndTime: '13:00',
    });
  }
  // Doctor4 availability at branch1a: Sun, Tue, Thu
  for (const day of [0, 2, 4]) {
    await makeAvail({
      doctorId: doctor4.id,
      clinicId: clinic1.id,
      branchId: branch1a.id,
      dayOfWeek: day,
      startTime: '09:00',
      endTime: '15:00',
      isAvailable: true,
      slotDuration: '30 minutes',
      breakStartTime: '12:00',
      breakEndTime: '13:00',
    });
  }

  console.log('   ✅ Doctor availability ready');

  // ═══════════════════════════════════════════════
  // 8. PATIENTS
  // ═══════════════════════════════════════════════
  console.log('🤒 Creating Patients...');
  await sleep(200);

  const makePatient = async (userId: string, data: any) => {
    return withRetry(async () => {
      let p = await patientRepo.findOne({ where: { userId } });
      if (!p)
        p = (await patientRepo.save(
          patientRepo.create({ userId, ...data }),
        )) as any;
      return p!;
    }, `Patient ${userId}`);
  };

  const patient1 = await makePatient(patUser1.id, {
    firstName: 'Yassine',
    lastName: 'Ouali',
    dateOfBirth: new Date('1990-05-15'),
    gender: gender_type.MALE,
    bloodType: blood_type.A_POSITIVE,
    height: 175,
    weight: 78,
    allergies: ['Pénicilline'],
    chronicConditions: ['Hypertension'],
    address: '45 Rue des Frères Bouadou, Bir Mourad Raïs, Alger',
    emergencyContactName: 'Karim Ouali',
    emergencyContactPhone: '213555999001',
    emergencyContactRelation: 'Frère',
    documentConsent: true,
  });
  const patient2 = await makePatient(patUser2.id, {
    firstName: 'Amel',
    lastName: 'Kassa',
    dateOfBirth: new Date('1985-11-20'),
    gender: gender_type.FEMALE,
    bloodType: blood_type.O_POSITIVE,
    height: 162,
    weight: 58,
    allergies: [],
    chronicConditions: ['Diabète type 2'],
    address: '12 Cité des Oliviers, Blida Centre',
    emergencyContactName: 'Samir Kassa',
    emergencyContactPhone: '213555999002',
    emergencyContactRelation: 'Époux',
    documentConsent: true,
  });
  const patient3 = await makePatient(patUser3.id, {
    firstName: 'Rachid',
    lastName: 'Toumi',
    dateOfBirth: new Date('1978-03-08'),
    gender: gender_type.MALE,
    bloodType: blood_type.B_POSITIVE,
    height: 180,
    weight: 90,
    allergies: ['Aspirine', 'Ibuprofène'],
    chronicConditions: ['Arthrose'],
    address: '7 Boulevard Front de Mer, Oran',
    emergencyContactName: 'Leila Toumi',
    emergencyContactPhone: '213555999003',
    emergencyContactRelation: 'Épouse',
    documentConsent: true,
  });
  const patient4 = await makePatient(patUser4.id, {
    firstName: 'Samira',
    lastName: 'Mansouri',
    dateOfBirth: new Date('1995-07-22'),
    gender: gender_type.FEMALE,
    bloodType: blood_type.AB_POSITIVE,
    height: 168,
    weight: 62,
    allergies: [],
    chronicConditions: [],
    address: "33 Rue Larbi Ben M'Hidi, Alger Centre",
    documentConsent: true,
  });
  const patient5 = await makePatient(patUser5.id, {
    firstName: 'Bilal',
    lastName: 'Hadj',
    dateOfBirth: new Date('2000-01-10'),
    gender: gender_type.MALE,
    bloodType: blood_type.O_NEGATIVE,
    height: 172,
    weight: 70,
    allergies: ['Codéine'],
    chronicConditions: [],
    address: '18 Cité Beau Séjour, Es Senia, Oran',
    documentConsent: false,
  });
  const patient6 = await makePatient(patUser6.id, {
    firstName: 'Nour',
    lastName: 'Ferhat',
    dateOfBirth: new Date('1992-09-05'),
    gender: gender_type.FEMALE,
    bloodType: blood_type.A_NEGATIVE,
    height: 158,
    weight: 52,
    allergies: [],
    chronicConditions: ['Asthme'],
    address: '5 Rue de la Liberté, Blida',
    documentConsent: true,
  });
  const patient7 = await makePatient(patUser7.id, {
    firstName: 'Zineb',
    lastName: 'Brahimi',
    dateOfBirth: new Date('1988-12-12'),
    gender: gender_type.FEMALE,
    bloodType: blood_type.B_POSITIVE,
    height: 165,
    weight: 58,
    address: 'Tipaza Centre, Wilaya de Tipaza',
    documentConsent: true,
  });
  const patient8 = await makePatient(patUser8.id, {
    address: 'Quartier Nord, Blida',
    documentConsent: true,
  });
  const patientHamidani = await makePatient(patUser9.id, {
    firstName: 'Mohammed',
    lastName: 'Hamidani',
    dateOfBirth: new Date('1980-05-15'),
    gender: gender_type.MALE,
    bloodType: blood_type.A_POSITIVE,
    height: 178,
    weight: 75,
    address: '15 Rue de Palestine, Kouba, Alger',
    emergencyContactName: 'Fatma Hamidani',
    emergencyContactPhone: '0770112233',
    emergencyContactRelation: 'Épouse',
    documentConsent: true,
  });
  const patient9 = await makePatient(null, {
    firstName: 'Ahmed',
    lastName: 'Mansouri',
    dateOfBirth: new Date('1955-03-12'),
    gender: gender_type.MALE,
    bloodType: blood_type.A_POSITIVE,
    address: 'Cité Belle Vue, Constantine',
    chronicConditions: ['Hypertension', 'Problèmes Cardiaques'],
    documentConsent: true,
  });
  const patient10 = await makePatient(null, {
    firstName: 'Malika',
    lastName: 'Benmoussa',
    dateOfBirth: new Date('1980-07-25'),
    gender: gender_type.FEMALE,
    bloodType: blood_type.O_POSITIVE,
    address: 'Cité de la Plaine, Annaba',
    chronicConditions: ['Migraines'],
    documentConsent: true,
  });
  const patient11 = await makePatient(null, {
    firstName: 'Said',
    lastName: 'Larbi',
    dateOfBirth: new Date('1970-11-05'),
    gender: gender_type.MALE,
    bloodType: blood_type.B_POSITIVE,
    address: 'Cité des 1000 Logements, Sétif',
    documentConsent: true,
  });
  const patient12 = await makePatient(null, {
    firstName: 'Fatiha',
    lastName: 'Khedidja',
    dateOfBirth: new Date('1962-09-18'),
    gender: gender_type.FEMALE,
    bloodType: blood_type.AB_NEGATIVE,
    address: 'El Kifane, Tlemcen',
    chronicConditions: ['Ostéoporose'],
    documentConsent: true,
  });
  const patient13 = await makePatient(null, {
    firstName: 'Yacine',
    lastName: 'Brahimi',
    dateOfBirth: new Date('1995-12-30'),
    gender: gender_type.MALE,
    bloodType: blood_type.O_POSITIVE,
    address: 'Boukhalfa, Béjaïa',
    documentConsent: true,
  });

  console.log('   ✅ 13 patients ready (8 with accounts, 5 local)');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 9. PATIENT-CLINIC ASSOCIATIONS
  // ═══════════════════════════════════════════════
  console.log('🔗 Linking Patients to Clinics...');

  const makePatientClinic = async (patientId: string, branchId: string) => {
    return withRetry(async () => {
      let pc = await patientClinicRepo.findOne({
        where: { patientId, branchId },
      });
      if (!pc) {
        pc = await patientClinicRepo.save(
          patientClinicRepo.create({ patientId, branchId, isActive: true }),
        );
      }
      return pc;
    }, `PatientClinic ${patientId}-${branchId}`);
  };

  const makePatientDoctor = async (patientId: string, doctorId: string, branchId?: string) => {
    return withRetry(async () => {
      let pd = await patientDoctorRepo.findOne({
        where: { patientId, doctorId, branchId: branchId || null },
      });
      if (!pd) {
        pd = await patientDoctorRepo.save(
          patientDoctorRepo.create({
            patientId,
            doctorId,
            branchId,
            relationship: PatientDoctorRelationship.PRIMARY,
            isActive: true
          }),
        );
      }
      return pd;
    }, `PatientDoctor ${patientId}-${doctorId}`);
  };

  await makePatientClinic(patient1.id, branch1a.id);
  await makePatientClinic(patient1.id, branch1b.id);
  await makePatientClinic(patient1.id, branch2a.id); // Patient 1 visits clinic 1 and 2
  await makePatientClinic(patient2.id, branch1a.id);
  await makePatientClinic(patient2.id, branch2a.id); // Patient 2 visits clinic 2 too
  await makePatientClinic(patient2.id, branch3a.id); // Patient 2 visits all 3 clinics
  await makePatientClinic(patient3.id, branch2a.id);
  await makePatientClinic(patient3.id, branch1a.id); // Patient 3 visits clinic 1 and 2
  await makePatientClinic(patient4.id, branch1a.id);
  await makePatientClinic(patient4.id, branch3a.id); // Patient 4 visits clinic 1 and 3
  await makePatientClinic(patient5.id, branch2a.id);
  await makePatientClinic(patient5.id, branch1b.id); // Patient 5 visits clinic 1 and 2
  await makePatientClinic(patient6.id, branch3a.id);
  await makePatientClinic(patient6.id, branch2b.id); // Patient 6 visits clinic 3 and 2
  await makePatientClinic(patientHamidani.id, branchShiffa.id);

  console.log('   ✅ Patient-clinic links ready');
  await sleep(500);

  console.log('🔗 Linking Patients to Doctors...');
  await makePatientDoctor(patient1.id, doctor1.id, branch1a.id);
  await makePatientDoctor(patient1.id, doctor2.id, branch2a.id);
  await makePatientDoctor(patient2.id, doctor1.id, branch1a.id);
  await makePatientDoctor(patient2.id, doctor2.id, branch2a.id);
  await makePatientDoctor(patient2.id, doctor3.id, branch3a.id);
  await makePatientDoctor(patient3.id, doctor2.id, branch2a.id);
  await makePatientDoctor(patient6.id, doctor3.id, branch3a.id);
  
  // Cross-clinic link: Patient 5 (Oran) visited Doctor 1 (Algiers) in Oran
  await makePatientDoctor(patient5.id, doctor1.id, branch2a.id);
  // Also link Patient 3 to Doctor 1 globally
  await makePatientDoctor(patient3.id, doctor1.id);

  // --- NEW HORS CLINIQUE TEST CASES ---
  // Patient 7 (Account, No Clinic) -> Linked to doctor 1 at branch 1a
  await makePatientDoctor(patient7.id, doctor1.id, branch1a.id);
  
  // Patient 8 (Account, Clinic 3) -> Linked to doctor 1 at branch 1a
  await makePatientClinic(patient8.id, branch3a.id); 
  await makePatientDoctor(patient8.id, doctor1.id, branch1a.id);

  // Patient 9-13 (No Account, Local to Clinic 1)
  await makePatientClinic(patient9.id, branch1a.id);
  await makePatientDoctor(patient9.id, doctor1.id, branch1a.id);
  await makePatientClinic(patient10.id, branch1a.id);
  await makePatientDoctor(patient10.id, doctor4.id, branch1a.id);
  await makePatientClinic(patient11.id, branch1b.id);
  await makePatientClinic(patient12.id, branch2a.id);
  await makePatientClinic(patient13.id, branch3a.id);
  await makePatientDoctor(patientHamidani.id, doctor5.id, branchShiffa.id);

  console.log('   ✅ Patient-doctor links ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 10. CLINIC MEMBERS
  // ═══════════════════════════════════════════════
  console.log('👥 Creating Clinic Members...');
  await sleep(200);

  const makeMember = async (
    clinicId: string,
    userId: string,
    sourceType: clinic_member_source,
  ) => {
    return withRetry(async () => {
      let m = await memberRepo.findOne({ where: { clinicId, userId } });
      if (!m)
        m = await memberRepo.save(
          memberRepo.create({ clinicId, userId, sourceType }),
        );
      return m;
    }, `Member ${clinicId}-${userId}`);
  };

  await makeMember(clinic1.id, patUser1.id, clinic_member_source.APPOINTMENT);
  await makeMember(clinic1.id, patUser2.id, clinic_member_source.APPOINTMENT);
  await makeMember(clinic1.id, patUser4.id, clinic_member_source.APPOINTMENT);
  await makeMember(clinic2.id, patUser3.id, clinic_member_source.APPOINTMENT);
  await makeMember(clinic2.id, patUser5.id, clinic_member_source.APPOINTMENT);
  await makeMember(clinic3.id, patUser6.id, clinic_member_source.APPOINTMENT);
  await makeMember(clinic3.id, patUser2.id, clinic_member_source.PRESCRIPTION);
  await makeMember(clinicShiffa.id, patUser9.id, clinic_member_source.APPOINTMENT);

  console.log('   ✅ Clinic members ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 11. CLINIC STAFF + CUSTOM ROLES
  // ═══════════════════════════════════════════════
  console.log('🧑‍💼 Creating Staff & Custom Roles...');
  await sleep(200);

  // Custom roles
  const makeRole = async (data: any) => {
    let r = await roleRepo.findOne({
      where: { clinicId: data.clinicId, name: data.name },
    });
    if (!r) r = (await roleRepo.save(roleRepo.create(data))) as any;
    return r;
  };

  const roleAdmin1 = await makeRole({
    clinicId: clinic1.id,
    name: 'Administrateur Principal',
    permissions: [
      staff_permission.MANAGE_STAFF,
      staff_permission.MANAGE_SETTINGS,
      staff_permission.MANAGE_QUEUE,
      staff_permission.MANAGE_APPOINTMENTS,
      staff_permission.VIEW_MEDICAL_RECORDS,
      staff_permission.MANAGE_BILLING,
      staff_permission.MANAGE_STOCK,
      staff_permission.MANAGE_SCHEDULES,
    ],
  });
  const roleReceptionist1 = await makeRole({
    clinicId: clinic1.id,
    name: 'Réceptionniste',
    permissions: [
      staff_permission.MANAGE_QUEUE,
      staff_permission.MANAGE_APPOINTMENTS,
      staff_permission.VIEW_MEDICAL_RECORDS,
    ],
  });
  const roleNurse1 = await makeRole({
    clinicId: clinic1.id,
    name: 'Infirmier(e)',
    permissions: [
      staff_permission.MANAGE_QUEUE,
      staff_permission.VIEW_MEDICAL_RECORDS,
      staff_permission.EDIT_MEDICAL_RECORDS,
    ],
  });

  const makeStaff = async (data: any) => {
    let s = await staffRepo.findOne({
      where: { userId: data.userId, clinicId: data.clinicId },
    });
    if (!s) s = (await staffRepo.save(staffRepo.create(data))) as any;
    return s;
  };

  // Clinic1 staff
  const staff1 = await makeStaff({
    clinicId: clinic1.id,
    userId: staffUser1.id,
    branchId: branch1a.id,
    role: staff_role_type.RECEPTIONIST,
    customRoleId: roleReceptionist1.id,
    permissions: [
      staff_permission.MANAGE_QUEUE,
      staff_permission.MANAGE_APPOINTMENTS,
    ],
    status: staff_status.ACTIVE,
    employmentType: employment_type.FULL_TIME,
    hiredAt: lastMonth,
    baseSalary: 45000,
    notes: 'Réceptionniste principale',
  });
  const staff2 = await makeStaff({
    clinicId: clinic1.id,
    userId: staffUser2.id,
    branchId: branch1a.id,
    role: staff_role_type.NURSE,
    customRoleId: roleNurse1.id,
    permissions: [
      staff_permission.MANAGE_QUEUE,
      staff_permission.VIEW_MEDICAL_RECORDS,
      staff_permission.EDIT_MEDICAL_RECORDS,
    ],
    status: staff_status.ACTIVE,
    employmentType: employment_type.FULL_TIME,
    hiredAt: lastMonth,
    baseSalary: 55000,
  });
  const staff3 = await makeStaff({
    clinicId: clinic1.id,
    userId: staffUser3.id,
    branchId: branch1a.id,
    role: staff_role_type.PHARMACIST,
    permissions: [
      staff_permission.MANAGE_STOCK,
      staff_permission.VIEW_MEDICAL_RECORDS,
    ],
    status: staff_status.ACTIVE,
    employmentType: employment_type.FULL_TIME,
    hiredAt: lastMonth,
    baseSalary: 60000,
  });
  const staff4 = await makeStaff({
    clinicId: clinic1.id,
    userId: staffUser4.id,
    branchId: branch1b.id,
    role: staff_role_type.LAB_TECHNICIAN,
    permissions: [
      staff_permission.VIEW_MEDICAL_RECORDS,
      staff_permission.EDIT_MEDICAL_RECORDS,
    ],
    status: staff_status.ACTIVE,
    employmentType: employment_type.PART_TIME,
    hiredAt: lastMonth,
    hourlyRate: 800,
  });
  const staff5 = await makeStaff({
    clinicId: clinic1.id,
    userId: staffUser5.id,
    branchId: branch1a.id,
    role: staff_role_type.CLINIC_ADMIN,
    customRoleId: roleAdmin1.id,
    permissions: Object.values(staff_permission),
    status: staff_status.ACTIVE,
    employmentType: employment_type.FULL_TIME,
    hiredAt: lastMonth,
    baseSalary: 70000,
  });

  // Clinic2 staff
  const staff6 = await makeStaff({
    clinicId: clinic2.id,
    userId: staffUser6.id,
    branchId: branch2a.id,
    role: staff_role_type.RECEPTIONIST,
    permissions: [
      staff_permission.MANAGE_QUEUE,
      staff_permission.MANAGE_APPOINTMENTS,
    ],
    status: staff_status.ACTIVE,
    employmentType: employment_type.FULL_TIME,
    hiredAt: lastMonth,
    baseSalary: 40000,
  });

  console.log('   ✅ 6 staff + 3 custom roles ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 12. STAFF SCHEDULES
  // ═══════════════════════════════════════════════
  console.log('🗓️  Creating Staff Schedules...');

  const days = [
    DaysOfTheWeek.SUNDAY,
    DaysOfTheWeek.MONDAY,
    DaysOfTheWeek.TUESDAY,
    DaysOfTheWeek.WEDNESDAY,
    DaysOfTheWeek.THURSDAY,
  ];

  for (const staff of [staff1, staff2, staff3, staff5]) {
    for (const day of days) {
      const exists = await scheduleRepo.findOne({
        where: { staffId: staff.id, dayOfWeek: day },
      });
      if (!exists) {
        await scheduleRepo.save(
          scheduleRepo.create({
            staffId: staff.id,
            dayOfWeek: day,
            isWorkingDay: true,
            startTime: '08:00',
            endTime: '17:00',
            breakStartTime: '12:00',
            breakEndTime: '13:00',
          }),
        );
      }
    }
    // Friday + Saturday off
    for (const day of [DaysOfTheWeek.FRIDAY, DaysOfTheWeek.SATURDAY]) {
      const exists = await scheduleRepo.findOne({
        where: { staffId: staff.id, dayOfWeek: day },
      });
      if (!exists) {
        await scheduleRepo.save(
          scheduleRepo.create({
            staffId: staff.id,
            dayOfWeek: day,
            isWorkingDay: false,
          }),
        );
      }
    }
  }

  console.log('   ✅ Staff schedules ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 13. STAFF LEAVE
  // ═══════════════════════════════════════════════
  console.log('🏖️  Creating Staff Leave Requests...');
  await sleep(200);

  const makeStaffLeave = async (data: any) => {
    const existing = await staffLeaveRepo.find({
      where: { staffId: data.staffId },
    });
    if (existing.length === 0)
      return await staffLeaveRepo.save(staffLeaveRepo.create(data));
    return existing[0];
  };

  await makeStaffLeave({
    staffId: staff2.id,
    startDate: nextWeek,
    endDate: new Date(nextWeek.getTime() + 3 * 86400000),
    leaveType: leave_type.VACATION,
    status: leave_request_status.APPROVED,
    reason: 'Vacances familiales',
    approvedById: ownerUser1.id,
  });
  await makeStaffLeave({
    staffId: staff1.id,
    startDate: nextMonth,
    endDate: new Date(nextMonth.getTime() + 1 * 86400000),
    leaveType: leave_type.PERSONAL,
    status: leave_request_status.PENDING,
    reason: 'Rendez-vous personnel',
  });

  console.log('   ✅ Staff leave requests ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 14. CATEGORIES
  // ═══════════════════════════════════════════════
  console.log('📂 Creating Categories...');
  await sleep(200);

  const makeCat = async (data: any) => {
    return withRetry(async () => {
      let c = await categoryRepo.findOne({
        where: { clinicId: data.clinicId, name: data.name },
      });
      if (!c) c = (await categoryRepo.save(categoryRepo.create(data))) as any;
      return c;
    }, `Category ${data.name}`);
  };

  const catMed1 = await makeCat({
    clinicId: clinic1.id,
    name: 'Médicaments cardiaques',
    type: CategoryType.MEDICATION,
    description: 'Médicaments pour le traitement cardiaque',
  });
  const catEquip1 = await makeCat({
    clinicId: clinic1.id,
    name: 'Équipement ECG',
    type: CategoryType.EQUIPMENT,
    description: 'Matériel pour électrocardiogramme',
  });
  const catSupply1 = await makeCat({
    clinicId: clinic1.id,
    name: 'Consommables médicaux',
    type: CategoryType.SUPPLIES,
    description: 'Seringues, gants, compresses',
  });
  const catMed2 = await makeCat({
    clinicId: clinic2.id,
    name: 'Anti-inflammatoires',
    type: CategoryType.MEDICATION,
    description: 'AINS et corticostéroïdes',
  });
  const catEquip2 = await makeCat({
    clinicId: clinic2.id,
    name: 'Matériel orthopédique',
    type: CategoryType.EQUIPMENT,
    description: 'Attelles, plâtres, bandages',
  });

  console.log('   ✅ Categories ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 15. CLINIC STOCK
  // ═══════════════════════════════════════════════
  console.log('📦 Creating Clinic Stock...');

  const makeStock = async (data: any) => {
    return withRetry(async () => {
      const existing = await stockRepo.find({
        where: { clinicId: data.clinicId, itemName: data.itemName },
      });
      if (existing.length === 0)
        return await stockRepo.save(stockRepo.create(data));
      return existing[0];
    }, `Stock ${data.itemName}`);
  };

  await makeStock({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    itemName: 'Électrodes ECG',
    quantity: 500,
    unit: 'pièce',
    categoryId: catEquip1.id,
    threshold: 50,
    status: stock_status.IN_STOCK,
    unitCost: 25,
  });
  await makeStock({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    itemName: 'Gants latex (boîte 100)',
    quantity: 30,
    unit: 'boîte',
    categoryId: catSupply1.id,
    threshold: 10,
    status: stock_status.IN_STOCK,
    unitCost: 450,
  });
  await makeStock({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    itemName: 'Seringues 5ml',
    quantity: 8,
    unit: 'boîte',
    categoryId: catSupply1.id,
    threshold: 10,
    status: stock_status.LOW_STOCK,
    unitCost: 350,
  });
  await makeStock({
    clinicId: clinic1.id,
    branchId: branch1b.id,
    itemName: 'Compresses stériles',
    quantity: 0,
    unit: 'paquet',
    categoryId: catSupply1.id,
    threshold: 20,
    status: stock_status.OUT_OF_STOCK,
    unitCost: 120,
  });
  await makeStock({
    clinicId: clinic2.id,
    branchId: branch2a.id,
    itemName: 'Attelles doigt',
    quantity: 25,
    unit: 'pièce',
    categoryId: catEquip2.id,
    threshold: 5,
    status: stock_status.IN_STOCK,
    unitCost: 200,
  });
  await makeStock({
    clinicId: clinic2.id,
    branchId: branch2a.id,
    itemName: 'Bandes plâtrées',
    quantity: 40,
    unit: 'rouleau',
    categoryId: catEquip2.id,
    threshold: 10,
    status: stock_status.IN_STOCK,
    unitCost: 150,
  });

  console.log('   ✅ Clinic stock ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 16. MEDICATION STOCK
  // ═══════════════════════════════════════════════
  console.log('💊 Creating Medication Stock...');
  await sleep(200);

  const makeMedStock = async (data: any) => {
    return withRetry(async () => {
      const existing = await medStockRepo.find({
        where: {
          clinicId: data.clinicId,
          customMedicationName: data.customMedicationName,
        },
      });
      if (existing.length === 0)
        return await medStockRepo.save(medStockRepo.create(data));
      return existing[0];
    }, `MedStock ${data.customMedicationName}`);
  };

  await makeMedStock({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    customMedicationName: 'Amlodipine 5mg',
    dosage: '5mg',
    quantity: 200,
    unit: 'comprimé',
    categoryId: catMed1.id,
    threshold: 30,
    status: stock_status.IN_STOCK,
    batchNumber: 'AML-2026-001',
    purchaseDate: dateStr(lastMonth),
    supplier: 'Saidal',
    unitCost: 15,
    expiryDate: dateStr(threeMonthsLater),
  });
  await makeMedStock({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    customMedicationName: 'Aspirine Cardio 100mg',
    dosage: '100mg',
    quantity: 150,
    unit: 'comprimé',
    categoryId: catMed1.id,
    threshold: 25,
    status: stock_status.IN_STOCK,
    batchNumber: 'ASP-2026-001',
    supplier: 'Sanofi Algérie',
    unitCost: 8,
    expiryDate: dateStr(threeMonthsLater),
  });
  await makeMedStock({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    customMedicationName: 'Clopidogrel 75mg',
    dosage: '75mg',
    quantity: 5,
    unit: 'comprimé',
    categoryId: catMed1.id,
    threshold: 20,
    status: stock_status.LOW_STOCK,
    batchNumber: 'CLO-2026-001',
    supplier: 'Biopharm',
    unitCost: 45,
    expiryDate: dateStr(nextMonth),
  });
  await makeMedStock({
    clinicId: clinic2.id,
    branchId: branch2a.id,
    customMedicationName: 'Ibuprofène 400mg',
    dosage: '400mg',
    quantity: 300,
    unit: 'comprimé',
    categoryId: catMed2.id,
    threshold: 50,
    status: stock_status.IN_STOCK,
    batchNumber: 'IBU-2026-001',
    supplier: 'Saidal',
    unitCost: 12,
    expiryDate: dateStr(threeMonthsLater),
  });
  await makeMedStock({
    clinicId: clinic2.id,
    branchId: branch2a.id,
    customMedicationName: 'Diclofénac gel 1%',
    dosage: '1%',
    quantity: 45,
    unit: 'tube',
    categoryId: catMed2.id,
    threshold: 10,
    status: stock_status.IN_STOCK,
    batchNumber: 'DIC-2026-001',
    supplier: 'El Kendi',
    unitCost: 180,
    expiryDate: dateStr(threeMonthsLater),
  });

  console.log('   ✅ Medication stock ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 17. APPOINTMENT DAYS + SLOTS + APPOINTMENTS
  // ═══════════════════════════════════════════════
  console.log('📋 Creating Appointments...');
  await sleep(200);

  // Create appointment days for today and tomorrow for doctor1 at branch1a
  const makeDay = async (data: any) => {
    return withRetry(async () => {
      let d = await dayRepo.findOne({
        where: {
          doctorId: data.doctorId,
          clinicId: data.clinicId,
          branchId: data.branchId,
          date: data.date,
        },
      });
      if (!d) d = (await dayRepo.save(dayRepo.create(data))) as any;
      return d;
    }, `Day ${data.date}-${data.doctorId}`);
  };

  const day1 = await makeDay({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    doctorId: doctor1.id,
    date: todayStr,
    startTime: '08:00',
    endTime: '17:00',
    slotDuration: '30 minutes',
    isActive: true,
    breaks: [{ start: '12:00', end: '13:00' }],
  });
  const day2 = await makeDay({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    doctorId: doctor1.id,
    date: dateStr(tomorrow),
    startTime: '08:00',
    endTime: '17:00',
    slotDuration: '30 minutes',
    isActive: true,
    breaks: [{ start: '12:00', end: '13:00' }],
  });
  const day3 = await makeDay({
    clinicId: clinic2.id,
    branchId: branch2a.id,
    doctorId: doctor2.id,
    date: todayStr,
    startTime: '08:00',
    endTime: '17:00',
    slotDuration: '30 minutes',
    isActive: true,
    breaks: [{ start: '12:00', end: '13:00' }],
  });
  const day4 = await makeDay({
    clinicId: clinic3.id,
    branchId: branch3a.id,
    doctorId: doctor3.id,
    date: todayStr,
    startTime: '08:30',
    endTime: '16:30',
    slotDuration: '20 minutes',
    isActive: true,
    breaks: [{ start: '12:00', end: '13:00' }],
  });

  const dayShiffa = await makeDay({
    clinicId: clinicShiffa.id,
    branchId: branchShiffa.id,
    doctorId: doctor5.id,
    date: todayStr,
    startTime: '08:00',
    endTime: '17:00',
    slotDuration: '30 minutes',
    isActive: true,
    breaks: [{ start: '12:00', end: '13:00' }],
  });

  // Create slots
  const makeSlot = async (data: any) => {
    return withRetry(async () => {
      let s = await slotRepo.findOne({
        where: {
          appointmentDayId: data.appointmentDayId,
          startTime: data.startTime,
        },
      });
      if (!s) s = (await slotRepo.save(slotRepo.create(data))) as any;
      return s;
    }, `Slot ${data.startTime}`);
  };

  const slotsForDay1: any[] = [];
  const times30 = [
    '08:00',
    '08:30',
    '09:00',
    '09:30',
    '10:00',
    '10:30',
    '11:00',
    '11:30',
    '13:00',
    '13:30',
    '14:00',
    '14:30',
    '15:00',
    '15:30',
    '16:00',
    '16:30',
  ];
  for (let i = 0; i < times30.length; i++) {
    const endT = times30[i + 1] || '17:00';
    const s = await makeSlot({
      appointmentDayId: day1.id,
      clinicId: clinic1.id,
      branchId: branch1a.id,
      doctorId: doctor1.id,
      startTime: times30[i] + ':00',
      endTime: endT + ':00',
      status: appointment_status.AVAILABLE,
      slotNumber: i + 1,
    });
    slotsForDay1.push(s);
  }

  // A few slots for day3 (doctor2)
  const times30_d2: string[] = [
    '08:00',
    '08:30',
    '09:00',
    '09:30',
    '10:00',
    '10:30',
    '11:00',
    '11:30',
    '13:00',
    '13:30',
    '14:00',
    '14:30',
    '15:00',
    '15:30',
    '16:00',
    '16:30',
  ];
  const slotsForDay3: any[] = [];
  for (let i = 0; i < times30_d2.length; i++) {
    const endT = times30_d2[i + 1] || '17:00';
    const s = await makeSlot({
      appointmentDayId: day3.id,
      clinicId: clinic2.id,
      branchId: branch2a.id,
      doctorId: doctor2.id,
      startTime: times30_d2[i] + ':00',
      endTime: endT + ':00',
      status: appointment_status.AVAILABLE,
      slotNumber: i + 1,
    });
    slotsForDay3.push(s);
  }

  // Slots for dayShiffa (doctor5 @ Shiffa)
  const slotsForShiffa: any[] = [];
  for (let i = 0; i < times30.length; i++) {
    const endT = times30[i + 1] || '17:00';
    const s = await makeSlot({
      appointmentDayId: dayShiffa.id,
      clinicId: clinicShiffa.id,
      branchId: branchShiffa.id,
      doctorId: doctor5.id,
      startTime: times30[i] + ':00',
      endTime: endT + ':00',
      status: appointment_status.AVAILABLE,
      slotNumber: i + 1,
    });
    slotsForShiffa.push(s);
  }

  // Create actual appointments
  const makeAppt = async (data: any) => {
    return withRetry(async () => {
      let a = await apptRepo.findOne({ where: { slotId: data.slotId } });
      if (!a) a = (await apptRepo.save(apptRepo.create(data))) as any;
      return a;
    }, `Appt ${data.userId || data.guestName}`);
  };

  // Patient1 → Doctor1 today 09:00 (CONFIRMED)
  const appt1 = await makeAppt({
    slotId: slotsForDay1[2].id,
    userId: patUser1.id,
    clinicId: clinic1.id,
    doctorId: doctor1.id,
    status: appointment_status.CONFIRMED,
    appointmentType: 'Consultation cardiaque',
    price: 3000,
    bookingSource: 'ONLINE',
    queueNumber: 1,
  });
  // Mark slot as booked
  await slotRepo.update(slotsForDay1[2].id, {
    isBooked: true,
    status: appointment_status.BOOKED,
    userId: patient1.id,
  });

  // Patient2 → Doctor1 today 09:30 (CHECKED_IN)
  const appt2 = await makeAppt({
    slotId: slotsForDay1[3].id,
    userId: patUser2.id,
    clinicId: clinic1.id,
    doctorId: doctor1.id,
    status: appointment_status.CHECKED_IN,
    appointmentType: 'Suivi cardiaque',
    price: 3000,
    bookingSource: 'ONLINE',
    queueNumber: 2,
  });
  await slotRepo.update(slotsForDay1[3].id, {
    isBooked: true,
    status: appointment_status.BOOKED,
    userId: patient2.id,
  });

  // Patient4 → Doctor1 today 10:00 (PENDING)
  const appt3 = await makeAppt({
    slotId: slotsForDay1[4].id,
    userId: patUser4.id,
    clinicId: clinic1.id,
    doctorId: doctor1.id,
    status: appointment_status.PENDING,
    appointmentType: 'Première consultation',
    price: 3000,
    bookingSource: 'ONLINE',
    queueNumber: 3,
  });
  await slotRepo.update(slotsForDay1[4].id, {
    isBooked: true,
    status: appointment_status.BOOKED,
    userId: patient4.id,
  });

  // Patient1 → Doctor1 yesterday (COMPLETED) - we need a completed one
  const dayYesterday = await makeDay({
    clinicId: clinic1.id,
    branchId: branch1a.id,
    doctorId: doctor1.id,
    date: dateStr(yesterday),
    startTime: '08:00',
    endTime: '17:00',
    slotDuration: '30 minutes',
    isActive: true,
  });
  const slotYest = await makeSlot({
    appointmentDayId: dayYesterday.id,
    clinicId: clinic1.id,
    branchId: branch1a.id,
    doctorId: doctor1.id,
    startTime: '09:00:00',
    endTime: '09:30:00',
    status: appointment_status.COMPLETED,
    slotNumber: 1,
    isBooked: true,
    userId: patient1.id,
  });
  const appt4 = await makeAppt({
    slotId: slotYest.id,
    userId: patUser1.id,
    clinicId: clinic1.id,
    doctorId: doctor1.id,
    status: appointment_status.COMPLETED,
    appointmentType: 'ECG de contrôle',
    price: 1500,
    bookingSource: 'WALK_IN',
    queueNumber: 1,
    hasNotes: true,
  });

  // Patient3 → Doctor2 today 09:00 (CONFIRMED)
  const appt5 = await makeAppt({
    slotId: slotsForDay3[2].id,
    userId: patUser3.id,
    clinicId: clinic2.id,
    doctorId: doctor2.id,
    status: appointment_status.CONFIRMED,
    appointmentType: 'Consultation orthopédique',
    price: 2500,
    bookingSource: 'ONLINE',
    queueNumber: 1,
  });
  await slotRepo.update(slotsForDay3[2].id, {
    isBooked: true,
    status: appointment_status.BOOKED,
    userId: patient3.id,
  });

  // Patient5 → Doctor2 today 10:00 (PENDING)
  const appt6 = await makeAppt({
    slotId: slotsForDay3[4].id,
    userId: patUser5.id,
    clinicId: clinic2.id,
    doctorId: doctor2.id,
    status: appointment_status.PENDING,
    appointmentType: 'Radiographie genou',
    price: 2000,
    bookingSource: 'ONLINE',
    queueNumber: 2,
  });
  await slotRepo.update(slotsForDay3[4].id, {
    isBooked: true,
    status: appointment_status.BOOKED,
    userId: patient5.id,
  });

  // Hamidani Mohammed @ Shiffa — COMPLETED
  const apptShiffa = await makeAppt({
    slotId: slotsForShiffa[4].id,
    userId: patUser9.id,
    clinicId: clinicShiffa.id,
    doctorId: doctor5.id,
    status: appointment_status.COMPLETED,
    appointmentType: 'Consultation Obstétrique',
    price: 4500,
    bookingSource: 'MOBILE',
    hasNotes: true,
    queueNumber: 1,
  });
  await slotRepo.update(slotsForShiffa[4].id, {
    isBooked: true,
    status: appointment_status.COMPLETED,
    userId: patientHamidani.id,
  });

  // Walk-in guest appointment
  const appt7 = await makeAppt({
    slotId: slotsForDay1[6].id,
    clinicId: clinic1.id,
    doctorId: doctor1.id,
    status: appointment_status.PENDING,
    guestName: 'Ali Bouziane',
    guestPhone: '213555777888',
    appointmentType: 'Consultation',
    price: 3000,
    bookingSource: 'WALK_IN',
    queueNumber: 4,
  });
  await slotRepo.update(slotsForDay1[6].id, {
    isBooked: true,
    status: appointment_status.BOOKED,
  });

  console.log('   ✅ 7 appointments (+ slots/days) ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 18. QUEUE SYSTEM
  // ═══════════════════════════════════════════════
  console.log('🎫 Creating Queue System...');
  await sleep(200);

  // Priority categories
  const makePriority = async (data: any) => {
    return withRetry(async () => {
      let p = await queuePriorityRepo.findOne({
        where: { clinicId: data.clinicId, code: data.code },
      });
      if (!p)
        p = (await queuePriorityRepo.save(queuePriorityRepo.create(data))) as any;
      return p;
    }, `Priority ${data.code}`);
  };

  const prioNormal1 = await makePriority({
    clinicId: clinic1.id,
    name: 'Normal',
    code: 'NOR',
    priorityScore: 3,
    color: '#3B82F6',
    isDefault: true,
    description: 'Patient sans priorité particulière',
  });
  const prioUrgent1 = await makePriority({
    clinicId: clinic1.id,
    name: 'Urgent',
    code: 'URG',
    priorityScore: 1,
    color: '#EF4444',
    description: 'Cas urgent nécessitant attention immédiate',
  });
  const prioElderly1 = await makePriority({
    clinicId: clinic1.id,
    name: 'Personne âgée',
    code: 'AGE',
    priorityScore: 2,
    color: '#F59E0B',
    description: 'Patient de plus de 65 ans',
  });
  const prioPregnant1 = await makePriority({
    clinicId: clinic1.id,
    name: 'Femme enceinte',
    code: 'ENC',
    priorityScore: 2,
    color: '#EC4899',
    description: 'Patiente enceinte',
  });

  const prioNormal2 = await makePriority({
    clinicId: clinic2.id,
    name: 'Normal',
    code: 'NOR',
    priorityScore: 3,
    color: '#3B82F6',
    isDefault: true,
  });
  const prioUrgent2 = await makePriority({
    clinicId: clinic2.id,
    name: 'Urgent',
    code: 'URG',
    priorityScore: 1,
    color: '#EF4444',
  });

  // Doctor queue schedules
  const makeDqSched = async (data: any) => {
    return withRetry(async () => {
      let d = await doctorQueueRepo.findOne({
        where: { doctorId: data.doctorId, branchId: data.branchId },
      });
      if (!d)
        d = (await doctorQueueRepo.save(doctorQueueRepo.create(data))) as any;
      return d;
    }, `DqSched ${data.doctorId}-${data.branchId}`);
  };

  await makeDqSched({
    doctorId: doctor1.id,
    branchId: branch1a.id,
    morningOpenTime: '08:00',
    morningCloseTime: '12:00',
    afternoonOpenTime: '13:00',
    afternoonCloseTime: '17:00',
  });
  await makeDqSched({
    doctorId: doctor2.id,
    branchId: branch2a.id,
    morningOpenTime: '08:00',
    morningCloseTime: '12:00',
    afternoonOpenTime: '13:00',
    afternoonCloseTime: '17:00',
  });
  await makeDqSched({
    doctorId: doctor3.id,
    branchId: branch3a.id,
    morningOpenTime: '08:30',
    morningCloseTime: '12:00',
    afternoonOpenTime: '13:00',
    afternoonCloseTime: '16:30',
  });

  // Branch queues
  const makeBranchQueue = async (data: any) => {
    return withRetry(async () => {
      let b = await branchQueueRepo.findOne({
        where: { branchId: data.branchId, date: data.date },
      });
      if (!b)
        b = (await branchQueueRepo.save(branchQueueRepo.create(data))) as any;
      return b;
    }, `BranchQueue ${data.branchId}-${data.date}`);
  };

  await makeBranchQueue({
    branchId: branch1a.id,
    clinicId: clinic1.id,
    date: todayStr,
    isSharedQueue: false,
    status: queue_session_status.OPEN,
    dispatchMode: queue_dispatch_mode.MANUAL,
  });
  await makeBranchQueue({
    branchId: branch2a.id,
    clinicId: clinic2.id,
    date: todayStr,
    isSharedQueue: true,
    status: queue_session_status.OPEN,
    dispatchMode: queue_dispatch_mode.ROUND_ROBIN,
  });

  // Queue sessions
  const makeSession = async (data: any) => {
    return withRetry(async () => {
      let s = await queueSessionRepo.findOne({
        where: {
          doctorId: data.doctorId,
          branchId: data.branchId,
          date: data.date,
        },
      });
      if (!s)
        s = (await queueSessionRepo.save(queueSessionRepo.create(data))) as any;
      return s;
    }, `QueueSession ${data.doctorId}-${data.date}`);
  };

  const session1 = await makeSession({
    doctorId: doctor1.id,
    branchId: branch1a.id,
    clinicId: clinic1.id,
    date: todayStr,
    status: queue_session_status.OPEN,
    currentTicketNumber: 4,
    openedAt: new Date(),
    openedById: ownerUser1.id,
    holdBehavior: queue_hold_behavior.KEEP_POSITION,
  });
  const session2 = await makeSession({
    doctorId: doctor2.id,
    branchId: branch2a.id,
    clinicId: clinic2.id,
    date: todayStr,
    status: queue_session_status.OPEN,
    currentTicketNumber: 2,
    openedAt: new Date(),
    openedById: ownerUser2.id,
  });

  // Queue tickets
  const makeTicket = async (data: any) => {
    return withRetry(async () => {
      const existing = await queueTicketRepo.find({
        where: {
          queueSessionId: data.queueSessionId,
          ticketNumber: data.ticketNumber,
        },
      });
      if (existing.length === 0)
        return await queueTicketRepo.save(queueTicketRepo.create(data));
      return existing[0];
    }, `Ticket ${data.ticketNumber}`);
  };

  const ticket1 = await makeTicket({
    queueSessionId: session1.id,
    patientId: patient1.id,
    userId: patUser1.id,
    appointmentId: appt1.id,
    ticketNumber: 1,
    ticketDisplay: 'A-001',
    priorityCategoryId: prioNormal1.id,
    priorityScore: 3,
    status: queue_ticket_status.IN_PROGRESS,
    entryType: queue_entry_type.APPOINTMENT,
    patientName: 'Yassine Ouali',
    joinedAt: new Date(),
    calledAt: new Date(),
    serviceStartAt: new Date(),
    estimatedWaitMinutes: 0,
    positionInQueue: 0,
    calledById: staffUser1.id,
  });
  const ticket2 = await makeTicket({
    queueSessionId: session1.id,
    patientId: patient2.id,
    userId: patUser2.id,
    appointmentId: appt2.id,
    ticketNumber: 2,
    ticketDisplay: 'A-002',
    priorityCategoryId: prioNormal1.id,
    priorityScore: 3,
    status: queue_ticket_status.WAITING,
    entryType: queue_entry_type.APPOINTMENT,
    patientName: 'Amel Kassa',
    joinedAt: new Date(),
    estimatedWaitMinutes: 15,
    positionInQueue: 1,
  });
  const ticket3 = await makeTicket({
    queueSessionId: session1.id,
    patientId: patient4.id,
    userId: patUser4.id,
    appointmentId: appt3.id,
    ticketNumber: 3,
    ticketDisplay: 'A-003',
    priorityCategoryId: prioNormal1.id,
    priorityScore: 3,
    status: queue_ticket_status.WAITING,
    entryType: queue_entry_type.APPOINTMENT,
    patientName: 'Samira Mansouri',
    joinedAt: new Date(),
    estimatedWaitMinutes: 30,
    positionInQueue: 2,
  });
  const ticket4 = await makeTicket({
    queueSessionId: session1.id,
    ticketNumber: 4,
    ticketDisplay: 'W-004',
    priorityCategoryId: prioUrgent1.id,
    priorityScore: 1,
    status: queue_ticket_status.WAITING,
    entryType: queue_entry_type.WALK_IN,
    patientName: 'Ali Bouziane',
    patientPhone: '213555777888',
    joinedAt: new Date(),
    estimatedWaitMinutes: 10,
    positionInQueue: 1,
  });

  const ticket5 = await makeTicket({
    queueSessionId: session2.id,
    patientId: patient3.id,
    userId: patUser3.id,
    appointmentId: appt5.id,
    ticketNumber: 1,
    ticketDisplay: 'B-001',
    priorityCategoryId: prioNormal2.id,
    priorityScore: 3,
    status: queue_ticket_status.WAITING,
    entryType: queue_entry_type.APPOINTMENT,
    patientName: 'Rachid Toumi',
    joinedAt: new Date(),
    estimatedWaitMinutes: 0,
    positionInQueue: 1,
  });
  const ticket6 = await makeTicket({
    queueSessionId: session2.id,
    patientId: patient5.id,
    userId: patUser5.id,
    appointmentId: appt6.id,
    ticketNumber: 2,
    ticketDisplay: 'B-002',
    priorityCategoryId: prioNormal2.id,
    priorityScore: 3,
    status: queue_ticket_status.WAITING,
    entryType: queue_entry_type.APPOINTMENT,
    patientName: 'Bilal Hadj',
    joinedAt: new Date(),
    estimatedWaitMinutes: 15,
    positionInQueue: 2,
  });

  console.log('   ✅ Queue system (priorities + sessions + tickets) ready');
  await sleep(500);

  // ═══════════════════════════════════════════════
  // 19. PRESCRIPTIONS
  // ═══════════════════════════════════════════════
  console.log('📝 Creating Prescriptions...');
  await sleep(200);

  // Prescription for completed appointment (appt4 - yesterday)
  const makeRx = async (data: any) => {
    return withRetry(async () => {
      let rx = await rxRepo.findOne({
        where: { prescriptionNumber: data.prescriptionNumber },
      });
      if (!rx) rx = (await rxRepo.save(rxRepo.create(data))) as any;
      return rx;
    }, `Rx ${data.prescriptionNumber}`);
  };

  const rx1 = await makeRx({
    userId: patUser1.id,
    doctorId: doctor1.id,
    clinicId: clinic1.id,
    appointmentId: appt4.id,
    prescriptionNumber: 'RX-2026-0001',
    prescriptionType: prescription_type.SIMPLE,
    prescriptionDate: dateStr(yesterday),
    expiryDate: dateStr(threeMonthsLater),
    status: prescription_status.ACTIVE,
    diagnosis: 'Hypertension artérielle essentielle - contrôle satisfaisant',
    notes: 'Poursuite du traitement en cours. Contrôle dans 1 mois.',
    allergies: 'Pénicilline',
    isRenewable: true,
    numberOfRenewals: 3,
    validityPeriodDays: 90,
    isElectronic: true,
  });

  const rx2 = await makeRx({
    userId: patUser3.id,
    doctorId: doctor2.id,
    clinicId: clinic2.id,
    prescriptionNumber: 'RX-2026-0002',
    prescriptionType: prescription_type.SIMPLE,
    prescriptionDate: dateStr(lastMonth),
    expiryDate: dateStr(nextMonth),
    status: prescription_status.FILLED,
    diagnosis: 'Gonarthrose bilatérale',
    notes: 'Repos et traitement anti-inflammatoire pendant 15 jours.',
    isRenewable: false,
    isDispensed: true,
    dispensedAt: lastMonth,
    dispensedBy: 'Pharmacie Centrale Oran',
  });

  const rx3 = await makeRx({
    userId: patUser2.id,
    doctorId: doctor3.id,
    clinicId: clinic3.id,
    prescriptionNumber: 'RX-2026-0003',
    prescriptionType: prescription_type.BIZONE,
    prescriptionDate: dateStr(today),
    expiryDate: dateStr(threeMonthsLater),
    status: prescription_status.ACTIVE,
    diagnosis: 'Diabète type 2 - suivi trimestriel',
    notes: 'Adaptation posologie Metformine. HbA1c à contrôler dans 3 mois.',
    isALD: true,
    isRenewable: true,
    numberOfRenewals: 6,
    validityPeriodDays: 90,
    isElectronic: true,
  });

  const rxShiffa = await makeRx({
    userId: patUser9.id,
    doctorId: doctor5.id,
    clinicId: clinicShiffa.id,
    prescriptionNumber: 'RX-SHIFFA-0001',
    prescriptionType: prescription_type.SIMPLE,
    prescriptionDate: dateStr(today),
    expiryDate: dateStr(nextMonth),
    status: prescription_status.ACTIVE,
    diagnosis: 'Suivi de grossesse - Hypertension gravidique légère',
    notes: 'Repos conseillé. Régime désodé léger. À revoir dans 15 jours.',
    isRenewable: false,
    validityPeriodDays: 30,
    isElectronic: true,
  });

  // Prescription items
  const makeRxItem = async (data: any) => {
    return withRetry(async () => {
      const existing = await rxItemRepo.find({
        where: {
          prescriptionId: data.prescriptionId,
          medicationName: data.medicationName,
        },
      });
      if (existing.length === 0)
        return await rxItemRepo.save(rxItemRepo.create(data));
      return existing[0];
    }, `RxItem ${data.medicationName}`);
  };

  // Rx1 items (cardiac)
  await makeRxItem({
    prescriptionId: rx1.id,
    medicationName: 'Amlodipine',
    dosage: '5mg',
    dosageForm: dosage_form.COMP,
    frequency: '1 comprimé le matin',
    route: 'Voie orale',
    quantity: 30,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Prendre le matin à jeun',
    isGenericAllowed: true,
    sequenceNumber: 1,
    unitPrice: 15,
    totalPrice: 450,
  });
  await makeRxItem({
    prescriptionId: rx1.id,
    medicationName: 'Aspirine Protect',
    dosage: '100mg',
    dosageForm: dosage_form.COMP_PELL,
    frequency: '1 comprimé par jour',
    route: 'Voie orale',
    quantity: 30,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Prendre pendant le repas',
    isGenericAllowed: false,
    sequenceNumber: 2,
    unitPrice: 8,
    totalPrice: 240,
  });
  await makeRxItem({
    prescriptionId: rx1.id,
    medicationName: 'Bisoprolol',
    dosage: '2.5mg',
    dosageForm: dosage_form.COMP,
    frequency: '1 comprimé le matin',
    route: 'Voie orale',
    quantity: 30,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Ne pas arrêter brutalement',
    isPriorityMedication: true,
    sequenceNumber: 3,
    unitPrice: 25,
    totalPrice: 750,
  });

  // Rx2 items (ortho)
  await makeRxItem({
    prescriptionId: rx2.id,
    medicationName: 'Ibuprofène',
    dosage: '400mg',
    dosageForm: dosage_form.COMP,
    frequency: '1 comprimé 3 fois/jour',
    route: 'Voie orale',
    quantity: 45,
    unit: 'comprimés',
    durationDays: 15,
    instructions: 'Prendre au milieu du repas. Ne pas dépasser 3 prises/jour.',
    warnings: 'Contre-indiqué si ulcère gastrique',
    sequenceNumber: 1,
    unitPrice: 12,
    totalPrice: 540,
  });
  await makeRxItem({
    prescriptionId: rx2.id,
    medicationName: 'Diclofénac gel',
    dosage: '1%',
    dosageForm: dosage_form.GEL,
    frequency: '3 applications par jour',
    route: 'Application cutanée',
    quantity: 2,
    unit: 'tubes',
    durationDays: 15,
    instructions: 'Appliquer sur le genou en massant légèrement',
    sequenceNumber: 2,
    unitPrice: 180,
    totalPrice: 360,
  });

  // Rx3 items (diabetes - bizone)
  await makeRxItem({
    prescriptionId: rx3.id,
    medicationName: 'Metformine',
    dosage: '1000mg',
    dosageForm: dosage_form.COMP,
    frequency: '1 comprimé matin et soir',
    route: 'Voie orale',
    quantity: 60,
    unit: 'comprimés',
    durationDays: 30,
    instructions:
      'Prendre pendant les repas pour minimiser les troubles digestifs',
    sequenceNumber: 1,
    unitPrice: 10,
    totalPrice: 600,
  });
  await makeRxItem({
    prescriptionId: rx3.id,
    medicationName: 'Gliclazide',
    dosage: '30mg',
    dosageForm: dosage_form.COMP,
    frequency: '1 comprimé le matin',
    route: 'Voie orale',
    quantity: 30,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Prendre au petit-déjeuner',
    warnings: "Risque d'hypoglycémie - surveiller la glycémie",
    sequenceNumber: 2,
    unitPrice: 20,
    totalPrice: 600,
  });

  // rxShiffa items (Prenatal)
  await makeRxItem({
    prescriptionId: rxShiffa.id,
    medicationName: 'Acide Folique',
    dosage: '5mg',
    dosageForm: dosage_form.COMP,
    frequency: '1 comprimé par jour',
    route: 'Voie orale',
    quantity: 30,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Prendre le matin avant le petit déjeuner',
    isGenericAllowed: true,
    sequenceNumber: 1,
  });
  await makeRxItem({
    prescriptionId: rxShiffa.id,
    medicationName: 'Spasfon',
    dosage: '80mg',
    dosageForm: dosage_form.COMP,
    frequency: '2 comprimés si douleurs',
    route: 'Voie orale',
    quantity: 20,
    unit: 'comprimés',
    durationDays: 10,
    instructions: 'Ne pas dépasser 6 comprimés par jour',
    isGenericAllowed: true,
    sequenceNumber: 2,
  });

  console.log('   ✅ 3 prescriptions + 7 items ready');

  // ═══════════════════════════════════════════════
  // 20. PRESCRIPTION TEMPLATES
  // ═══════════════════════════════════════════════
  console.log('📋 Creating Prescription Templates...');

  const makeTemplate = async (data: any) => {
    let t = await rxTemplateRepo.findOne({ where: { name: data.name } });
    if (!t) t = (await rxTemplateRepo.save(rxTemplateRepo.create(data))) as any;
    return t;
  };

  const template1 = await makeTemplate({
    name: 'HTA - Traitement standard',
    nameAr: 'ارتفاع ضغط الدم - علاج قياسي',
    specialty: medical_specialty.CARDIOLOGY,
    prescriptionType: prescription_type.SIMPLE,
    description: "Protocole standard pour l'hypertension artérielle",
    diagnosis: 'Hypertension artérielle essentielle',
    defaultDurationDays: 30,
    isRenewable: true,
    numberOfRenewals: 6,
    validityPeriodDays: 90,
    createdByDoctorId: doctor1.id,
    clinicId: clinic1.id,
    isGlobal: false,
    isActive: true,
  });

  const template2 = await makeTemplate({
    name: 'Diabète type 2 - Bizone',
    specialty: medical_specialty.ENDOCRINOLOGY,
    prescriptionType: prescription_type.BIZONE,
    description: 'Ordonnance bizone pour diabète type 2',
    diagnosis: 'Diabète sucré type 2',
    defaultDurationDays: 30,
    isRenewable: true,
    numberOfRenewals: 12,
    validityPeriodDays: 90,
    isGlobal: true,
    isALD: true,
    isActive: true,
  });

  // Template items
  const makeTplItem = async (data: any) => {
    const existing = await rxTemplateItemRepo.find({
      where: {
        templateId: data.templateId,
        medicationName: data.medicationName,
      },
    });
    if (existing.length === 0)
      return await rxTemplateItemRepo.save(rxTemplateItemRepo.create(data));
    return existing[0];
  };

  await makeTplItem({
    templateId: template1.id,
    medicationName: 'Amlodipine',
    dosage: '5mg',
    dosageForm: dosage_form.COMP,
    strength: '5mg',
    posology: '1 comprimé par jour le matin',
    route: 'Voie orale',
    quantity: 30,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Prendre le matin à jeun',
    sequenceNumber: 1,
  });
  await makeTplItem({
    templateId: template1.id,
    medicationName: 'Aspirine Protect',
    dosage: '100mg',
    dosageForm: dosage_form.COMP_PELL,
    strength: '100mg',
    posology: '1 comprimé par jour',
    route: 'Voie orale',
    quantity: 30,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Au milieu du repas',
    sequenceNumber: 2,
  });

  await makeTplItem({
    templateId: template2.id,
    medicationName: 'Metformine',
    dosage: '1000mg',
    dosageForm: dosage_form.COMP,
    strength: '1000mg',
    posology: '1 comprimé matin et soir',
    route: 'Voie orale',
    quantity: 60,
    unit: 'comprimés',
    durationDays: 30,
    instructions: 'Pendant les repas',
    sequenceNumber: 1,
  });

  console.log('   ✅ 2 templates + items ready');

  // ═══════════════════════════════════════════════
  // 21. PRESCRIPTION HISTORY
  // ═══════════════════════════════════════════════
  console.log('📜 Creating Prescription History...');

  const makeRxHistory = async (data: any) => {
    const existing = await rxHistoryRepo.find({
      where: { prescriptionId: data.prescriptionId, action: data.action },
    });
    if (existing.length === 0)
      return await rxHistoryRepo.save(rxHistoryRepo.create(data));
    return existing[0];
  };

  await makeRxHistory({
    prescriptionId: rx1.id,
    action: 'CREATED',
    performedBy: docUser1.id,
    performedByType: 'DOCTOR',
    notes: 'Ordonnance créée après consultation',
  });
  await makeRxHistory({
    prescriptionId: rx1.id,
    action: 'FINALIZED',
    performedBy: docUser1.id,
    performedByType: 'DOCTOR',
    notes: 'Ordonnance validée et signée',
  });
  await makeRxHistory({
    prescriptionId: rx2.id,
    action: 'CREATED',
    performedBy: docUser2.id,
    performedByType: 'DOCTOR',
  });
  await makeRxHistory({
    prescriptionId: rx2.id,
    action: 'DISPENSED',
    performedBy: 'Pharmacie Centrale',
    performedByType: 'PHARMACY',
    notes: 'Dispensée le ' + dateStr(lastMonth),
  });

  console.log('   ✅ Prescription history ready');

  // ═══════════════════════════════════════════════
  // 22. NOTIFICATIONS
  // ═══════════════════════════════════════════════
  console.log('🔔 Creating Notifications...');

  const makeNotif = async (data: any) => {
    // Don't dedup notifications, just create a few
    return await notifRepo.save(notifRepo.create(data));
  };

  // Check if notifications already exist
  const existingNotifs = await notifRepo.count();
  if (existingNotifs < 5) {
    await makeNotif({
      userId: patUser1.id,
      type: 'APPOINTMENT',
      category: notification_category.APPOINTMENT_CONFIRMED,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      title: 'Rendez-vous confirmé',
      message:
        "Votre rendez-vous avec Dr. Sarah Khelifi est confirmé pour aujourd'hui à 09:00.",
      isRead: false,
      deliveredAt: new Date(),
    });
    await makeNotif({
      userId: patUser1.id,
      type: 'QUEUE',
      category: notification_category.QUEUE_CALLED,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.SENT,
      title: "C'est votre tour!",
      message: 'Veuillez vous présenter au cabinet du Dr. Sarah Khelifi.',
      isRead: false,
    });
    await makeNotif({
      userId: patUser2.id,
      type: 'APPOINTMENT',
      category: notification_category.APPOINTMENT_REMINDER,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      title: 'Rappel de rendez-vous',
      message: 'Votre rendez-vous avec Dr. Sarah Khelifi est dans 1 heure.',
      isRead: true,
      readAt: new Date(),
      deliveredAt: new Date(),
    });
    await makeNotif({
      userId: patUser3.id,
      type: 'PRESCRIPTION',
      category: notification_category.PRESCRIPTION_READY,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      title: 'Ordonnance disponible',
      message: 'Une nouvelle ordonnance a été créée par Dr. Karim Benali.',
      isRead: false,
      deliveredAt: new Date(),
    });
    await makeNotif({
      userId: docUser1.id,
      type: 'QUEUE',
      category: notification_category.QUEUE_SESSION_OPENED,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      title: "File d'attente ouverte",
      message: "Votre file d'attente a été ouverte à la branche Alger Centre.",
      isRead: true,
      readAt: new Date(),
      deliveredAt: new Date(),
    });
    await makeNotif({
      userId: ownerUser1.id,
      type: 'SYSTEM',
      category: notification_category.STOCK_ALERT,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      title: 'Alerte stock faible',
      message: 'Le stock de Clopidogrel 75mg est faible (5 restants).',
      isRead: false,
      deliveredAt: new Date(),
    });
    await makeNotif({
      userId: staffUser1.id,
      type: 'APPOINTMENT',
      category: notification_category.APPOINTMENT_CHECK_IN,
      channel: NotificationChannel.IN_APP,
      status: NotificationStatus.DELIVERED,
      title: 'Patient enregistré',
      message: "Amel Kassa s'est présentée pour son rendez-vous.",
      isRead: false,
      deliveredAt: new Date(),
    });
  }

  console.log('   ✅ Notifications ready');

  // ═══════════════════════════════════════════════
  // 23. NOTIFICATION PREFERENCES + QUIET HOURS + DEVICES
  // ═══════════════════════════════════════════════
  console.log('⚙️  Creating Notification Preferences...');

  const makePref = async (userId: string, category: notification_category) => {
    let p = await notifPrefRepo.findOne({ where: { userId, category } });
    if (!p)
      p = await notifPrefRepo.save(
        notifPrefRepo.create({
          userId,
          category,
          inAppEnabled: true,
          emailEnabled: true,
          smsEnabled: false,
        }),
      );
    return p;
  };

  for (const cat of [
    notification_category.APPOINTMENT_REMINDER,
    notification_category.APPOINTMENT_CONFIRMED,
    notification_category.QUEUE_CALLED,
    notification_category.PRESCRIPTION_READY,
    notification_category.NEW_MESSAGE,
  ]) {
    await makePref(patUser1.id, cat);
    await makePref(patUser2.id, cat);
    await makePref(docUser1.id, cat);
  }

  // Quiet hours
  const makeQuiet = async (userId: string) => {
    return withRetry(async () => {
      let q = await quietRepo.findOne({ where: { userId } });
      if (!q)
        q = await quietRepo.save(
          quietRepo.create({
            userId,
            enabled: true,
            startTime: '22:00',
            endTime: '07:00',
            timezone: 'Africa/Algiers',
          }),
        );
      return q;
    }, `QuietHours ${userId}`);
  };

  await makeQuiet(patUser1.id);
  await makeQuiet(docUser1.id);

  console.log('   ✅ Notification preferences, quiet hours ready');

  // ═══════════════════════════════════════════════
  // 24. MEDICAL DOCUMENTS
  // ═══════════════════════════════════════════════
  console.log('📄 Creating Medical Documents...');
  await sleep(200);

  const makeDoc = async (data: any) => {
    return withRetry(async () => {
      const existing = await medDocRepo.find({
        where: { title: data.title, patientId: data.patientId },
      });
      if (existing.length === 0)
        return (await medDocRepo.save(medDocRepo.create(data))) as any;
      return existing[0];
    }, `Doc ${data.title}`);
  };

  const doc1 = await makeDoc({
    userId: patUser1.id,
    patientId: patient1.id,
    branchId: branch1a.id,
    uploaderId: docUser1.id,
    uploaderType: uploader_type.DOCTOR,
    documentType: 'ECG',
    title: 'ECG de repos - Contrôle HTA',
    fileUrl: '/uploads/medical-documents/ecg-patient1-001.pdf',
    fileHash: 'sha256_ecg_001_hash',
    fileSize: 245000,
    fileExtension: 'pdf',
    description: 'ECG 12 dérivations - rythme sinusal normal',
    appointmentId: appt4.id,
    securityLevel: security_level.PRIVATE,
    isVerified: true,
    verifiedById: docUser1.id,
    tags: ['ECG', 'HTA', 'contrôle'],
    pages: 2,
    documentDate: dateStr(yesterday),
  });
  const doc2 = await makeDoc({
    userId: patUser3.id,
    patientId: patient3.id,
    branchId: branch2a.id,
    uploaderId: docUser2.id,
    uploaderType: uploader_type.DOCTOR,
    documentType: 'Radiographie',
    title: 'Radiographie genoux face + profil',
    fileUrl: '/uploads/medical-documents/xray-patient3-001.pdf',
    fileHash: 'sha256_xray_001_hash',
    fileSize: 1200000,
    fileExtension: 'pdf',
    description:
      "Gonarthrose bilatérale modérée, pincement de l'interligne fémoro-tibial interne",
    securityLevel: security_level.PRIVATE,
    isVerified: true,
    verifiedById: docUser2.id,
    tags: ['radiographie', 'genou', 'arthrose'],
    pages: 4,
    documentDate: dateStr(lastMonth),
  });
  const doc3 = await makeDoc({
    userId: patUser2.id,
    patientId: patient2.id,
    branchId: branch3a.id,
    uploaderId: docUser3.id,
    uploaderType: uploader_type.DOCTOR,
    documentType: 'Bilan sanguin',
    title: 'Bilan glycémique trimestriel',
    fileUrl: '/uploads/medical-documents/lab-patient2-001.pdf',
    fileHash: 'sha256_lab_001_hash',
    fileSize: 180000,
    fileExtension: 'pdf',
    description: 'HbA1c: 7.2%, Glycémie à jeun: 1.35g/L',
    securityLevel: security_level.PRIVATE,
    tags: ['biologie', 'diabète', 'HbA1c'],
    pages: 1,
    documentDate: dateStr(today),
  });

  console.log('   ✅ 3 medical documents ready');

  // ═══════════════════════════════════════════════
  // 25. MEDICAL RECORDS
  // ═══════════════════════════════════════════════
  console.log('📋 Creating Medical Records...');
  await sleep(200);

  const makeRecord = async (data: any) => {
    return withRetry(async () => {
      const existing = await medRecRepo.find({
        where: { patientId: data.patientId, recordType: data.recordType },
      });
      if (existing.length === 0)
        return (await medRecRepo.save(medRecRepo.create(data))) as any;
      return existing[0];
    }, `Record ${data.recordType}`);
  };

  const rec1 = await makeRecord({
    userId: patUser1.id,
    patientId: patient1.id,
    branchId: branch1a.id,
    recordType: 'consultation',
    data: {
      chiefComplaint: 'Contrôle routine HTA',
      diagnosis: 'Hypertension artérielle (HTA)',
      treatment: 'Amlodipine 5mg 1x/jour',
      notes: 'Patient stable, tension artérielle 130/85.',
      followUp: 'Contrôle dans 3 mois',
    },
    createdBy: docUser1.id,
    createdByType: 'DOCTOR',
  });
  const rec2 = await makeRecord({
    userId: patUser3.id,
    patientId: patient3.id,
    branchId: branch2a.id,
    recordType: 'consultation',
    data: {
      chiefComplaint: 'Douleurs genoux bilatérales',
      diagnosis: 'Gonarthrose bilatérale débutante',
      treatment: 'Paracétamol 1g si besoin, Kinésithérapie 10 séances',
      notes: 'Douleur à la marche, pas de signe inflammatoire majeur.',
      followUp: 'Revoir après les séances de kiné',
    },
    createdBy: docUser2.id,
    createdByType: 'DOCTOR',
  });
  const rec3 = await makeRecord({
    userId: patUser2.id,
    patientId: patient2.id,
    branchId: branch3a.id,
    recordType: 'lab_result',
    data: {
      testName: 'Glycémie à jeun',
      value: '1.35',
      unit: 'g/dL',
      referenceRange: '0.70 - 1.10',
      labName: 'BioAl Lab',
      status: 'abnormal',
    },
    createdBy: docUser3.id,
    createdByType: 'DOCTOR',
  });
  const rec4 = await makeRecord({
    userId: patUser2.id,
    patientId: patient2.id,
    branchId: branch1b.id,
    recordType: 'vital_signs',
    data: {
      systolic: 120,
      diastolic: 80,
      blood_pressure: '120/80 mmHg',
      heart_rate: '72 bpm',
      pulse: 72,
      temperature: 36.6,
      o2Saturation: '98%',
      weight: '58 kg',
      height: '162 cm',
      notes: 'Constant vitals, patient feels good.'
    },
    createdBy: docUser1.id,
    createdByType: 'DOCTOR',
  });
  
  // Rich record for Bilal (Patient 5) with Doctor 1 (Sarah)
  await makeRecord({
    userId: patUser5.id,
    patientId: patient5.id,
    branchId: branch2a.id,
    recordType: 'consultation',
    data: {
      visit_reason: 'Palpitations occasionnelles',
      diagnosis: 'Tachycardie sinusale bénigne',
      exam_details: 'Auscultation normale. ECG de repos normal.',
      medications: ['Magnésium B6 1 comprimé x2/jour'],
      lifestyle_advice: 'Réduire la consommation de caféine. Améliorer la qualité du sommeil.',
      next_checkup: 'Dans 6 mois ou si symptômes persistent.'
    },
    createdBy: docUser1.id,
    createdByType: 'DOCTOR',
  });
  const rec5 = await makeRecord({
    userId: patUser3.id,
    patientId: patient3.id,
    branchId: branch2b.id,
    recordType: 'imaging',
    data: {
      modality: 'xray',
      bodyPart: 'Genou bilatéral',
      finding: 'Pincement interligne articulaire, ostéophytes.',
      radiologist: 'Dr. Radiologue Center',
      conclusion: 'Signes de gonarthrose.',
    },
    createdBy: docUser2.id,
    createdByType: 'DOCTOR',
  });
  const rec6 = await makeRecord({
    userId: patUser1.id,
    patientId: patient1.id,
    branchId: branch1a.id,
    recordType: 'allergy',
    data: {
      allergen: 'Pénicilline',
      reaction: 'skin',
      severity: 'moderate',
      notes: 'Urticaire généralisé après injection.'
    },
    createdBy: docUser1.id,
    createdByType: 'DOCTOR',
  });
  const rec7 = await makeRecord({
    userId: patUser4.id,
    patientId: patient4.id,
    branchId: branch1a.id,
    recordType: 'vaccination',
    data: {
      vaccineName: 'Pfizer COVID-19',
      doseNumber: '2ème dose',
      batchNumber: 'PZ-12345',
      site: 'left_arm',
      nextDoseDate: '2026-12-01'
    },
    createdBy: docUser1.id,
    createdByType: 'DOCTOR',
  });

  // Record for Hamidani Mohammed @ Shiffa
  await makeRecord({
    userId: patUser9.id,
    patientId: patientHamidani.id,
    branchId: branchShiffa.id,
    recordType: 'consultation',
    data: {
      chiefComplaint: 'Première consultation de suivi de grossesse',
      diagnosis: 'Grossesse évolutive 12 SA',
      treatment: 'Repos, Acide folique 5mg',
      notes: 'Premier examen prénatal. Tension artérielle 13/8. Patiente en bonne santé.',
      followUp: 'Bilan biologique du premier trimestre à faire',
    },
    createdBy: docUser5.id,
    createdByType: 'DOCTOR',
  });

  // Link documents to records
  const makeDocLink = async (documentId: string, recordId: string) => {
    return withRetry(async () => {
      const existing = await docRecLinkRepo.find({
        where: { documentId, recordId },
      });
      if (existing.length === 0)
        return await docRecLinkRepo.save(
          docRecLinkRepo.create({
            documentId,
            recordId,
            relationshipType: 'ATTACHMENT',
          } as any),
        );
      return existing[0];
    }, `DocLink ${documentId}-${recordId}`);
  };

  await makeDocLink(doc1.id, rec1.id);
  await makeDocLink(doc2.id, rec2.id);
  await makeDocLink(doc3.id, rec3.id);

  console.log('   ✅ 3 records + document links ready');

  // ═══════════════════════════════════════════════
  // 26. NOTES
  // ═══════════════════════════════════════════════
  console.log('📝 Creating Notes...');
  await sleep(200);

  const makeNote = async (data: any) => {
    return withRetry(async () => {
      const existing = await noteRepo.find({
        where: { patientId: data.patientId, title: data.title },
      });
      if (existing.length === 0)
        return await noteRepo.save(noteRepo.create(data));
      return existing[0];
    }, `Note ${data.title}`);
  };

  await makeNote({
    title: 'Note de consultation - Suivi HTA',
    content:
      'Patient stable sous traitement. TA 130/85. ECG normal. Prochain contrôle dans 1 mois.',
    noteType: 'CONSULTATION',
    patientId: patient1.id,
    appointmentId: appt4.id,
    userId: docUser1.id,
    branchId: branch1a.id,
    doctorId: doctor1.id,
    isAfterVisitNote: true,
    summary: 'HTA contrôlée, poursuite traitement',
    followUpInstructions: 'Contrôle TA quotidien. Revenir dans 1 mois.',
    prescriptionDetails: 'Amlodipine 5mg, Aspirine 100mg, Bisoprolol 2.5mg',
    status: document_status.FINALIZED,
    isVisibleToPatient: true,
    nextAppointmentDate: dateStr(nextMonth),
  });
  await makeNote({
    title: 'Compte-rendu orthopédique',
    content:
      'Gonarthrose bilatérale confirmée par radiographie. Traitement conservateur en première intention.',
    noteType: 'CONSULTATION',
    patientId: patient3.id,
    userId: docUser2.id,
    branchId: branch2a.id,
    doctorId: doctor2.id,
    summary: 'Gonarthrose bilatérale - traitement conservateur',
    followUpInstructions: 'Kiné 3 séances/semaine. Contrôle dans 15 jours.',
    status: document_status.FINALIZED,
    isVisibleToPatient: true,
  });
  await makeNote({
    title: 'Note interne - Suivi diabète',
    content:
      'HbA1c légèrement élevée. Adaptation posologie Metformine à 1000mg x2. Surveillance rapprochée.',
    noteType: 'INTERNAL',
    patientId: patient2.id,
    userId: docUser3.id,
    branchId: branch3a.id,
    doctorId: doctor3.id,
    status: document_status.DRAFT,
    isVisibleToPatient: false,
  });

  console.log('   ✅ 3 notes ready');

  // ═══════════════════════════════════════════════
  // 27. DOCTOR LEAVE REQUESTS
  // ═══════════════════════════════════════════════
  console.log('🏖️  Creating Doctor Leave Requests...');
  await sleep(200);

  const makeDoctorLeave = async (data: any) => {
    return withRetry(async () => {
      const existing = await doctorLeaveRepo.find({
        where: { doctorId: data.doctorId, startDate: data.startDate },
      });
      if (existing.length === 0) {
        const leave = (await doctorLeaveRepo.save(
          doctorLeaveRepo.create(data),
        )) as any;
        return leave;
      }
      return existing[0];
    }, `DoctorLeave ${data.doctorId}-${data.startDate}`);
  };

  const docLeave1 = await makeDoctorLeave({
    doctorId: doctor1.id,
    clinicId: clinic1.id,
    startDate: dateStr(nextMonth),
    endDate: dateStr(new Date(nextMonth.getTime() + 5 * 86400000)),
    reason: 'Congrès international de cardiologie',
    leaveType: leave_type.CONFERENCE,
    status: leave_request_status.APPROVED,
    approvedById: ownerUser1.id,
    approvedAt: new Date(),
  });
  const docLeave2 = await makeDoctorLeave({
    doctorId: doctor2.id,
    clinicId: clinic2.id,
    startDate: dateStr(nextWeek),
    endDate: dateStr(new Date(nextWeek.getTime() + 2 * 86400000)),
    reason: 'Congé maladie',
    leaveType: leave_type.SICK,
    status: leave_request_status.PENDING,
  });

  // Leave-branch entries
  const makeLeaveBranch = async (leaveId: string, clinicBranchId: string) => {
    return withRetry(async () => {
      const existing = await leaveBranchRepo.find({
        where: { leaveId, clinicBranchId },
      });
      if (existing.length === 0)
        return await leaveBranchRepo.save(
          leaveBranchRepo.create({ leaveId, clinicBranchId }),
        );
      return existing[0];
    }, `LeaveBranch ${leaveId}-${clinicBranchId}`);
  };

  await makeLeaveBranch(docLeave1.id, branch1a.id);
  await makeLeaveBranch(docLeave1.id, branch1b.id);
  await makeLeaveBranch(docLeave2.id, branch2a.id);

  console.log('   ✅ Doctor leave requests ready');

  // ═══════════════════════════════════════════════
  // 28. CONVERSATIONS & MESSAGES
  // ═══════════════════════════════════════════════
  console.log('💬 Creating Conversations & Messages...');
  await sleep(200);

  const makeConvo = async (data: any) => {
    return withRetry(async () => {
      // Try to find by type + clinic + name
      const where: any = { type: data.type, clinicId: data.clinicId };
      if (data.name) where.name = data.name;
      if (data.patientId) where.patientId = data.patientId;
      let c = await convoRepo.findOne({ where });
      if (!c) c = (await convoRepo.save(convoRepo.create(data))) as any;
      return c;
    }, `Convo ${data.name || data.type}`);
  };

  // Clinic staff group chat
  const convo1 = await makeConvo({
    type: ConversationType.CLINIC_STAFF,
    clinicId: clinic1.id,
    name: 'Équipe Cardio Alger',
    description: "Groupe de discussion de l'équipe",
    isGroup: true,
    isClinicStaffOnly: true,
    isPermanent: true,
    createdBy: ownerUser1.id,
    lastMessageAt: new Date(),
    allowVoiceMessages: true,
    allowFileSharing: true,
    messageCount: 3,
    participantCount: 4,
  });

  // Patient-Doctor chat
  const convo2 = await makeConvo({
    type: ConversationType.PATIENT_DOCTOR,
    clinicId: clinic1.id,
    patientId: patUser1.id,
    doctorId: doctor1.id,
    name: 'Yassine Ouali - Dr. Khelifi',
    isGroup: false,
    createdBy: patUser1.id,
    lastMessageAt: new Date(),
    messageCount: 2,
    participantCount: 2,
  });

  // Branch staff chat
  const convo3 = await makeConvo({
    type: ConversationType.BRANCH_STAFF,
    clinicId: clinic1.id,
    branchId: branch1a.id,
    name: 'Staff Branche Alger Centre',
    isGroup: true,
    isClinicStaffOnly: true,
    isPermanent: true,
    createdBy: ownerUser1.id,
    participantCount: 3,
  });
  
  // Cross-clinic chat (Sarah in Algiers with Bilal in Oran)
  const convo4 = await makeConvo({
    type: ConversationType.PATIENT_DOCTOR,
    clinicId: clinic2.id, // Patient is in Oran
    patientId: patUser5.id,
    doctorId: doctor1.id,
    name: 'Bilal Hadj - Dr. Khelifi',
    isGroup: false,
    createdBy: docUser1.id,
    lastMessageAt: new Date(),
    messageCount: 1,
    participantCount: 2,
  });

  // Add participants
  const makeParticipant = async (data: any) => {
    return withRetry(async () => {
      let p = await participantRepo.findOne({
        where: {
          conversationId: data.conversationId,
          participantId: data.participantId,
          participantType: data.participantType,
        },
      });
      if (!p)
        p = (await participantRepo.save(participantRepo.create(data))) as any;
      return p;
    }, `Participant ${data.participantId}`);
  };

  // Convo1 participants (clinic staff group)
  await makeParticipant({
    conversationId: convo1.id,
    participantId: ownerUser1.id,
    participantType: ParticipantType.CLINIC_MANAGER,
    role: ParticipantRole.OWNER,
    isActive: true,
    notificationsEnabled: true,
    canLeave: false,
  });
  await makeParticipant({
    conversationId: convo1.id,
    participantId: docUser1.id,
    participantType: ParticipantType.DOCTOR,
    role: ParticipantRole.MEMBER,
    isActive: true,
  });
  await makeParticipant({
    conversationId: convo1.id,
    participantId: staffUser1.id,
    participantType: ParticipantType.NURSE,
    role: ParticipantRole.MEMBER,
    isActive: true,
  });
  await makeParticipant({
    conversationId: convo1.id,
    participantId: staffUser2.id,
    participantType: ParticipantType.NURSE,
    role: ParticipantRole.MEMBER,
    isActive: true,
  });

  // Convo2 participants (patient-doctor)
  await makeParticipant({
    conversationId: convo2.id,
    participantId: patUser1.id,
    participantType: ParticipantType.PATIENT,
    role: ParticipantRole.MEMBER,
    isActive: true,
  });
  await makeParticipant({
    conversationId: convo2.id,
    participantId: docUser1.id,
    participantType: ParticipantType.DOCTOR,
    role: ParticipantRole.MEMBER,
    isActive: true,
  });

  // Convo4 participants (Cross-clinic)
  await makeParticipant({
    conversationId: convo4.id,
    participantId: patUser5.id,
    participantType: ParticipantType.PATIENT,
    role: ParticipantRole.MEMBER,
    isActive: true,
  });
  await makeParticipant({
    conversationId: convo4.id,
    participantId: docUser1.id,
    participantType: ParticipantType.DOCTOR,
    role: ParticipantRole.MEMBER,
    isActive: true,
  });

  // Messages
  const makeMsg = async (data: any) => {
    return withRetry(async () => {
      const existing = await messageRepo.count({
        where: { conversationId: data.conversationId },
      });
      if (existing < 5) return await messageRepo.save(messageRepo.create(data));
      return null;
    }, `Msg ${data.conversationId}`);
  };

  await makeMsg({
    conversationId: convo1.id,
    senderId: ownerUser1.id,
    senderType: ParticipantType.CLINIC_MANAGER,
    content:
      "Bonjour à tous! Rappel: nous avons une réunion d'équipe cet après-midi à 14h.",
    messageType: MessageType.TEXT,
  });
  await makeMsg({
    conversationId: convo1.id,
    senderId: docUser1.id,
    senderType: ParticipantType.DOCTOR,
    content: 'Bien reçu, je serai présente. Merci.',
    messageType: MessageType.TEXT,
  });
  await makeMsg({
    conversationId: convo1.id,
    senderId: staffUser1.id,
    senderType: ParticipantType.NURSE,
    content: "D'accord! Je prépare la salle.",
    messageType: MessageType.TEXT,
  });

  await makeMsg({
    conversationId: convo2.id,
    senderId: patUser1.id,
    senderType: ParticipantType.PATIENT,
    content:
      "Bonjour Docteur, j'ai une question concernant mon traitement. Dois-je prendre le Bisoprolol avant ou après le repas?",
    messageType: MessageType.TEXT,
  });
  await makeMsg({
    conversationId: convo2.id,
    senderId: docUser1.id,
    senderType: ParticipantType.DOCTOR,
    content:
      "Bonjour Yassine, le Bisoprolol peut être pris indifféremment avant ou pendant le repas, de préférence le matin. L'important est de le prendre à heure fixe.",
    messageType: MessageType.TEXT,
  });

  await makeMsg({
    conversationId: convo4.id,
    senderId: docUser1.id,
    senderType: ParticipantType.DOCTOR,
    content: "Bonjour Bilal, j'ai bien reçu vos résultats d'ECG. Tout semble normal, nous en discuterons lors de notre prochaine consultation.",
    messageType: MessageType.TEXT,
  });

  console.log('   ✅ 3 conversations + messages ready');

  // ═══════════════════════════════════════════════
  // 29. VIDEO CONSULTATIONS
  // ═══════════════════════════════════════════════
  console.log('🎥 Creating Video Consultations...');
  await sleep(200);

  const makeVideo = async (data: any) => {
    return withRetry(async () => {
      const existing = await videoRepo.find({
        where: {
          userId: data.userId,
          doctorId: data.doctorId,
          scheduledAt: data.scheduledAt,
        },
      });
      if (existing.length === 0)
        return await videoRepo.save(videoRepo.create(data));
      return existing[0];
    }, `Video ${data.userId}-${data.scheduledAt}`);
  };

  await makeVideo({
    userId: patUser4.id,
    doctorId: doctor1.id,
    clinicId: clinic1.id,
    status: 'SCHEDULED',
    consultationType: 'FOLLOW_UP',
    scheduledAt: tomorrow,
    duration: 0,
    notes: 'Suivi post-consultation cardiaque',
    symptoms: 'Palpitations occasionnelles',
    meetingId: 'shiffa-meet-' + Date.now(),
    meetingUrl: 'https://meet.shiffa.dz/room-001',
    consultationFee: 2500,
  });
  await makeVideo({
    userId: patUser1.id,
    doctorId: doctor1.id,
    clinicId: clinic1.id,
    status: 'COMPLETED',
    consultationType: 'INITIAL',
    scheduledAt: lastMonth,
    startedAt: lastMonth,
    endedAt: new Date(lastMonth.getTime() + 20 * 60000),
    duration: 1200,
    notes: 'Première téléconsultation',
    diagnosis: 'Suspicion HTA - bilan demandé',
    recommendations: 'ECG + bilan sanguin à réaliser',
    isPaid: true,
    consultationFee: 3000,
  });

  console.log('   ✅ Video consultations ready');

  // ═══════════════════════════════════════════════
  // 30. CLINIC APPLICATIONS
  // ═══════════════════════════════════════════════
  console.log('📝 Creating Clinic Applications...');
  await sleep(200);

  const makeClinicApp = async (data: any) => {
    return withRetry(async () => {
      const existing = await clinicAppRepo.find({
        where: { clinicName: data.clinicName },
      });
      if (existing.length === 0)
        return await clinicAppRepo.save(clinicAppRepo.create(data));
      return existing[0];
    }, `ClinicApp ${data.clinicName}`);
  };

  await makeClinicApp({
    clinicName: 'Clinique Dermatologique Tizi-Ouzou',
    licenseNumber: 'DZ-15-2026-0042',
    foundedYear: 2018,
    capacity: 15,
    address: '10 Rue Abane Ramdane, Tizi-Ouzou',
    contactName: 'Dr. Lydia Ait Ahmed',
    phone: '213026334455',
    email: 'contact@derm-tizi.dz',
    specialties: ['Dermatologie', 'Cosmétique'],
    message:
      'Nous souhaitons rejoindre la plateforme Shiffa pour la gestion de nos rendez-vous.',
    status: 'PENDING',
  });
  await makeClinicApp({
    clinicName: 'Centre Ophtalmologique Constantine',
    licenseNumber: 'DZ-25-2026-0101',
    foundedYear: 2015,
    capacity: 25,
    address: '5 Boulevard Zighoud Youcef, Constantine',
    contactName: 'Dr. Hamza Mebarki',
    phone: '213031556677',
    email: 'info@ophta-constantine.dz',
    specialties: ['Ophtalmologie'],
    status: 'APPROVED',
  });

  console.log('   ✅ Clinic applications ready');

  // ═══════════════════════════════════════════════
  // 31. CLINIC JOIN REQUESTS
  // ═══════════════════════════════════════════════
  console.log('🤝 Creating Clinic Join Requests...');
  await sleep(200);

  const makeJoinReq = async (data: any) => {
    return withRetry(async () => {
      const existing = await joinReqRepo.find({
        where: { clinicId: data.clinicId, doctorCode: data.doctorCode },
      });
      if (existing.length === 0)
        return await joinReqRepo.save(joinReqRepo.create(data));
      return existing[0];
    }, `JoinReq ${data.doctorCode}`);
  };

  await makeJoinReq({
    clinicId: clinic1.id,
    branchIds: [branch1a.id],
    doctorCode: 'dr.amina@shiffa.dz',
    doctorId: doctor3.id,
    status: 'PENDING',
    message:
      'Je souhaite rejoindre votre centre comme médecin généraliste consultant.',
    proposedFee: 2000,
    proposedAssociationType: 'VISITING',
    requestedById: ownerUser1.id,
  });

  console.log('   ✅ Join requests ready');

  // ═══════════════════════════════════════════════
  // 32. RECURRING PATTERNS + APPOINTMENTS
  // ═══════════════════════════════════════════════
  console.log('🔄 Creating Recurring Appointments...');
  await sleep(200);

  const makeRecurPattern = async (data: any) => {
    return withRetry(async () => {
      return (await recurPatternRepo.save(recurPatternRepo.create(data))) as any;
    }, `RecurPattern ${data.frequency}`);
  };

  const existingPatterns = await recurPatternRepo.count();
  if (existingPatterns === 0) {
    const pattern1 = await makeRecurPattern({
      frequency: frequency_type.WEEKLY,
      interval: 1,
      daysOfWeek: [1],
      startDate: dateStr(today),
      untilDate: dateStr(threeMonthsLater),
      timezone: 'Africa/Algiers',
      isActive: true,
    });

    const recurAppt1 = await withRetry(() => recurApptRepo.save(
      recurApptRepo.create({
        userId: patUser2.id,
        doctorId: doctor3.id,
        clinicId: clinic3.id,
        branchId: branch3a.id,
        patternId: pattern1.id,
        preferredStartTime: '09:00',
        preferredEndTime: '09:20',
        appointmentType: 'Suivi diabète',
        notes: 'Contrôle glycémique hebdomadaire',
        startDate: dateStr(today),
        endDate: dateStr(threeMonthsLater),
        totalOccurrences: 12,
        isActive: true,
      }),
    ), 'RecurAppt 1');
  }

  console.log('   ✅ Recurring appointments ready');

  // ═══════════════════════════════════════════════
  // VISITS (clinical visit records)
  // ═══════════════════════════════════════════════
  console.log('🩺 Creating Visit records...');
  await sleep(200);

  const visit1 = await withRetry(() => visitRepo.save(visitRepo.create({
    clinicId: clinic1.id,
    patientId: patient1.id,
    doctorId: doctor1.id,
    branchId: branch1a.id,
    visitType: visit_type.SCHEDULED,
    chiefComplaint: 'Douleur thoracique et palpitations',
    vitals: { weight: 78, height: 175, bp: '130/85', pulse: 92, temp: 37.1, spo2: 97 },
    notes: 'Patient présente une tachycardie sinusale. ECG réalisé. Suivi recommandé.',
    diagnosis: [{ code: 'I49.9', label: 'Arythme cardiaque, sans précision' }],
    medications: [{ name: 'Bisoprolol', dosage: '5mg', frequency: '1x/jour' }],
    procedures: [{ name: 'ECG 12 dérivations', code: 'ECG001' }],
    status: visit_status.COMPLETED,
    durationMinutes: 30,
    followUpDate: nextMonth,
  })), 'Visit 1');

  const visit2 = await withRetry(() => visitRepo.save(visitRepo.create({
    clinicId: clinic1.id,
    patientId: patient2.id,
    doctorId: doctor1.id,
    branchId: branch1a.id,
    visitType: visit_type.WALK_IN,
    chiefComplaint: 'Contrôle tensionnel',
    vitals: { weight: 65, height: 162, bp: '145/90', pulse: 78, temp: 36.8, spo2: 98 },
    notes: 'Hypertension non contrôlée. Ajustement du traitement.',
    diagnosis: [{ code: 'I10', label: 'Hypertension essentielle (primaire)' }],
    medications: [{ name: 'Amlodipine', dosage: '10mg', frequency: '1x/jour' }],
    status: visit_status.COMPLETED,
    durationMinutes: 25,
  })), 'Visit 2');

  const visit3 = await withRetry(() => visitRepo.save(visitRepo.create({
    clinicId: clinic2.id,
    patientId: patient3.id,
    doctorId: doctor2.id,
    branchId: branch2a.id,
    visitType: visit_type.FOLLOW_UP,
    chiefComplaint: 'Douleur genou droite post-opératoire',
    vitals: { weight: 90, height: 180, bp: '120/80', pulse: 70, temp: 36.6 },
    notes: 'Cicatrisation satisfaisante. Kinésithérapie recommandée 3x/semaine.',
    diagnosis: [{ code: 'M17.1', label: 'Gonarthrose primaire, unilatérale' }],
    procedures: [{ name: 'Radiographie genou', code: 'RAD002' }],
    status: visit_status.COMPLETED,
    durationMinutes: 20,
  })), 'Visit 3');

  const visit4 = await withRetry(() => visitRepo.save(visitRepo.create({
    clinicId: clinic1.id,
    patientId: patient4.id,
    doctorId: doctor4.id,
    branchId: branch1a.id,
    visitType: visit_type.EMERGENCY,
    chiefComplaint: 'Palpitations brutales et malaise',
    vitals: { weight: 55, height: 158, bp: '100/60', pulse: 140, temp: 37.5, spo2: 95 },
    notes: 'TSV (Tachycardie supra-ventriculaire). Réduction pharmacologique réalisée.',
    diagnosis: [{ code: 'I47.1', label: 'Tachycardie supraventriculaire' }],
    medications: [{ name: 'Adénosine', dosage: '6mg IV', frequency: 'dose unique' }],
    status: visit_status.COMPLETED,
    durationMinutes: 45,
  })), 'Visit 4');

  const visit5 = await withRetry(() => visitRepo.save(visitRepo.create({
    clinicId: clinic3.id,
    patientId: patient5.id,
    doctorId: doctor3.id,
    branchId: branch3a.id,
    visitType: visit_type.SCHEDULED,
    chiefComplaint: 'Rhinite allergique saisonnière',
    vitals: { weight: 70, height: 170, bp: '118/75', pulse: 68, temp: 37.0 },
    notes: 'Allergies au pollen. Traitement antihistaminique initié.',
    diagnosis: [{ code: 'J30.1', label: 'Rhinite allergique due au pollen' }],
    medications: [{ name: 'Loratadine', dosage: '10mg', frequency: '1x/jour' }],
    status: visit_status.COMPLETED,
    durationMinutes: 15,
  })), 'Visit 5');

  // In-progress visit for today
  const visit6 = await withRetry(() => visitRepo.save(visitRepo.create({
    clinicId: clinic1.id,
    patientId: patient1.id,
    doctorId: doctor1.id,
    branchId: branch1b.id,
    visitType: visit_type.FOLLOW_UP,
    chiefComplaint: 'Suivi arythmie cardiaque',
    status: visit_status.IN_PROGRESS,
  })), 'Visit 6');

  console.log('   ✅ 6 visits ready');

  // ═══════════════════════════════════════════════
  // INPATIENT ADMISSIONS (clinic 1 & 2 — CLINIC/PREMIUM plans only)
  // ═══════════════════════════════════════════════
  console.log('🏥 Creating Inpatient Admissions...');
  await sleep(200);

  const admission1 = await withRetry(() => inpatientRepo.save(inpatientRepo.create({
    clinicId: clinic1.id,
    patientId: patient2.id,
    doctorId: doctor1.id,
    branchId: branch1a.id,
    visitId: visit2.id,
    roomNumber: 'C-12',
    bedNumber: 'B-2',
    admissionDate: lastMonth,
    dischargeDate: yesterday,
    status: inpatient_status.DISCHARGED,
    treatmentPlan: 'Monitoring tensionnel continu, ajustement du traitement antihypertenseur, régime hyposodé.',
    medicationSchedule: [
      { name: 'Amlodipine', dosage: '10mg', frequency: '1x matin', route: 'oral', startDate: dateStr(lastMonth) },
      { name: 'Furosémide', dosage: '40mg', frequency: '1x matin', route: 'oral', startDate: dateStr(lastMonth) },
    ],
    dailyNotes: [
      { date: dateStr(lastMonth), authorName: 'Dr. Khelifi', note: 'Admission confirmée. TA 145/90. Traitement initié.', vitals: { bp: '145/90', pulse: 78 } },
      { date: dateStr(yesterday), authorName: 'Dr. Khelifi', note: 'TA stabilisée 125/80. Sortie autorisée.', vitals: { bp: '125/80', pulse: 72 } },
    ],
    dischargedById: docUser1.id,
    dischargeSummary: 'Patient stable. TA contrôlée sous traitement. Suivi ambulatoire mensuel recommandé.',
    auditTrail: [
      { event: 'ADMITTED', actorId: docUser1.id, timestamp: lastMonth.toISOString() },
      { event: 'DISCHARGED', actorId: docUser1.id, timestamp: yesterday.toISOString() },
    ],
  })), 'Admission 1');

  const admission2 = await withRetry(() => inpatientRepo.save(inpatientRepo.create({
    clinicId: clinic1.id,
    patientId: patient4.id,
    doctorId: doctor4.id,
    branchId: branch1a.id,
    visitId: visit4.id,
    roomNumber: 'C-07',
    bedNumber: 'B-1',
    admissionDate: yesterday,
    status: inpatient_status.UNDER_TREATMENT,
    treatmentPlan: 'Surveillance cardio continue, traitement anti-arythmique, bilan cardiaque complet.',
    medicationSchedule: [
      { name: 'Propafénone', dosage: '150mg', frequency: '3x/jour', route: 'oral', startDate: dateStr(yesterday) },
    ],
    dailyNotes: [
      { date: dateStr(yesterday), authorName: 'Dr. Hamidi', note: 'Admission après TSV réfractaire. Monotoring continu.', vitals: { bp: '100/70', pulse: 95, spo2: 97 } },
    ],
    auditTrail: [
      { event: 'ADMITTED', actorId: docUser4.id, timestamp: yesterday.toISOString() },
    ],
  })), 'Admission 2');

  const admission3 = await withRetry(() => inpatientRepo.save(inpatientRepo.create({
    clinicId: clinic2.id,
    patientId: patient3.id,
    doctorId: doctor2.id,
    branchId: branch2a.id,
    roomNumber: 'B-03',
    bedNumber: 'L-1',
    admissionDate: lastMonth,
    dischargeDate: lastMonth,
    status: inpatient_status.DISCHARGED,
    treatmentPlan: 'Prothèse totale du genou. Kinésithérapie post-opératoire.',
    dailyNotes: [
      { date: dateStr(lastMonth), authorName: 'Dr. Benali', note: 'Chirurgie PTG réussie. Réveil sans complications.', vitals: { bp: '130/80', pulse: 82 } },
    ],
    dischargedById: docUser2.id,
    dischargeSummary: 'Prothèse totale droite bien posée. Rééducation intensive 6 semaines.',
    auditTrail: [
      { event: 'ADMITTED', actorId: docUser2.id, timestamp: lastMonth.toISOString() },
      { event: 'DISCHARGED', actorId: docUser2.id, timestamp: lastMonth.toISOString() },
    ],
  })), 'Admission 3');

  console.log('   ✅ 3 inpatient admissions ready');

  // ═══════════════════════════════════════════════
  // INVOICES & PAYMENTS
  // ═══════════════════════════════════════════════
  console.log('💰 Creating Invoices & Payments...');
  await sleep(200);

  const invoice1 = await withRetry(() => invoiceRepo.save(invoiceRepo.create({
    clinicId: clinic1.id,
    patientId: patient1.id,
    doctorId: doctor1.id,
    branchId: branch1a.id,
    visitId: visit1.id,
    status: invoice_status.PAID,
    invoiceNumber: 'INV-2025-0001',
    subtotal: 4500,
    discountPct: 0,
    discountAmount: 0,
    taxType: TaxType.EXEMPT,
    taxRate: 0,
    taxAmount: 0,
    isTaxExempt: true,
    insuranceCoverage: 1500,
    totalAmount: 3000,
    paidAmount: 3000,
    currency: 'DZD',
    dueDays: 30,
    dueDate: nextMonth,
    finalizedAt: yesterday,
    notes: 'Consultation + ECG',
  })), 'Invoice 1');

  const invItem1 = await withRetry(() => invItemRepo.save(invItemRepo.create({
    invoiceId: invoice1.id,
    description: 'Consultation Cardiologie',
    quantity: 1,
    unitPrice: 3000,
    discountPct: 0,
    total: 3000,
  })), 'InvItem 1');
  const invItem2 = await withRetry(() => invItemRepo.save(invItemRepo.create({
    invoiceId: invoice1.id,
    description: 'ECG 12 dérivations',
    quantity: 1,
    unitPrice: 1500,
    discountPct: 0,
    total: 1500,
  })), 'InvItem 2');

  await withRetry(() => paymentRepo.save(paymentRepo.create({
    invoiceId: invoice1.id,
    amount: 3000,
    method: payment_method.CASH,
    notes: 'Paiement intégral en espèces',
  })), 'Payment 1');

  const invoice2 = await withRetry(() => invoiceRepo.save(invoiceRepo.create({
    clinicId: clinic1.id,
    patientId: patient2.id,
    doctorId: doctor1.id,
    branchId: branch1a.id,
    visitId: visit2.id,
    status: invoice_status.PARTIALLY_PAID,
    invoiceNumber: 'INV-2025-0002',
    subtotal: 3000,
    discountPct: 10,
    discountAmount: 300,
    taxType: TaxType.EXEMPT,
    taxRate: 0,
    taxAmount: 0,
    isTaxExempt: true,
    insuranceCoverage: 1000,
    totalAmount: 1700,
    paidAmount: 700,
    currency: 'DZD',
    dueDays: 30,
    dueDate: nextMonth,
    notes: 'Remboursement CNAS partiel attendu',
  })), 'Invoice 2');

  const invItem3 = await withRetry(() => invItemRepo.save(invItemRepo.create({
    invoiceId: invoice2.id,
    description: 'Consultation Cardiologie urgente',
    quantity: 1,
    unitPrice: 3000,
    discountPct: 10,
    total: 2700,
  })), 'InvItem 3');

  await withRetry(() => paymentRepo.save(paymentRepo.create({
    invoiceId: invoice2.id,
    amount: 700,
    method: payment_method.CASH,
    notes: 'Acompte patient',
  })), 'Payment 2');

  const invoice3 = await withRetry(() => invoiceRepo.save(invoiceRepo.create({
    clinicId: clinic2.id,
    patientId: patient3.id,
    doctorId: doctor2.id,
    branchId: branch2a.id,
    visitId: visit3.id,
    status: invoice_status.PAID,
    invoiceNumber: 'INV-2025-0003',
    subtotal: 4500,
    discountPct: 0,
    discountAmount: 0,
    taxType: TaxType.EXEMPT,
    taxRate: 0,
    taxAmount: 0,
    isTaxExempt: true,
    insuranceCoverage: 2000,
    totalAmount: 2500,
    paidAmount: 2500,
    currency: 'DZD',
    dueDays: 30,
    finalizedAt: yesterday,
    notes: 'Consultation Orthopédique + Radiographie',
  })), 'Invoice 3');

  await withRetry(() => invItemRepo.save(invItemRepo.create({
    invoiceId: invoice3.id,
    description: 'Consultation Orthopédique',
    quantity: 1,
    unitPrice: 2500,
    discountPct: 0,
    total: 2500,
  })), 'InvItem 3a');
  await withRetry(() => invItemRepo.save(invItemRepo.create({
    invoiceId: invoice3.id,
    description: 'Radiographie numérique',
    quantity: 1,
    unitPrice: 2000,
    discountPct: 0,
    total: 2000,
  })), 'InvItem 3b');

  await withRetry(() => paymentRepo.save(paymentRepo.create({
    invoiceId: invoice3.id,
    amount: 2500,
    method: payment_method.CARD,
    notes: 'CIB',
  })), 'Payment 3');

  // Draft invoice for in-progress visit
  const invoice4 = await withRetry(() => invoiceRepo.save(invoiceRepo.create({
    clinicId: clinic3.id,
    patientId: patient5.id,
    doctorId: doctor3.id,
    branchId: branch3a.id,
    visitId: visit5.id,
    status: invoice_status.DRAFT,
    invoiceNumber: null,
    subtotal: 1500,
    discountPct: 0,
    discountAmount: 0,
    taxType: TaxType.EXEMPT,
    taxRate: 0,
    taxAmount: 0,
    isTaxExempt: true,
    insuranceCoverage: 0,
    totalAmount: 1500,
    paidAmount: 0,
    currency: 'DZD',
    dueDays: 30,
    notes: 'Consultation médecine générale',
  })), 'Invoice 4');

  await withRetry(() => invItemRepo.save(invItemRepo.create({
    invoiceId: invoice4.id,
    description: 'Consultation Médecine Générale',
    quantity: 1,
    unitPrice: 1500,
    discountPct: 0,
    total: 1500,
  })), 'InvItem 4');

  console.log('   ✅ 4 invoices + items + payments ready');

  // ═══════════════════════════════════════════════
  // RATINGS (doctor & branch reviews)
  // ═══════════════════════════════════════════════
  console.log('⭐ Creating Ratings & Reviews...');
  await sleep(200);

  const reviewComments = [
    { rating: 5, comment: 'Excellent médecin, très professionnel et à l\'écoute. Je recommande vivement!' },
    { rating: 5, comment: 'Prise en charge rapide et efficace. Le personnel est très accueillant.' },
    { rating: 4, comment: 'Très bon accueil, médecin compétent. Un peu d\'attente en salle.' },
    { rating: 4, comment: 'Cabinet propre et moderne. Consultation de qualité.' },
    { rating: 5, comment: 'Je suis très satisfait de mon opération. Le suivi post-op est parfait.' },
    { rating: 3, comment: 'Médecin correct mais beaucoup de retard sur les rendez-vous.' },
    { rating: 5, comment: 'Une équipe formidable. Merci pour votre patience et votre gentillesse.' },
    { rating: 4, comment: 'Bonne expérience globale. Les explications étaient claires.' },
    { rating: 2, comment: 'Difficile de stationner et trop de monde en salle d\'attente.' },
    { rating: 5, comment: 'Le meilleur cardiologue d\'Alger, sans hésitation.' },
    { rating: 5, comment: 'Service impeccable du début à la fin.' },
    { rating: 4, comment: 'Pratique et efficace. Application facile à utiliser pour prendre RDV.' },
    { rating: 5, comment: 'Highly recommended! Professional staff and clean environment.' },
    { rating: 5, comment: 'بارك الله فيكم، خدمة ممتازة وطاقم محترف' },
    { rating: 4, comment: 'طبيب كفء، لكن الموعد تأخر قليلا' },
  ];

  const patientsWithAccounts = [patUser1, patUser2, patUser3, patUser4, patUser5, patUser6, patUser7, patUser8, patUser9];
  const doctors = [doctor1, doctor2, doctor3, doctor4, doctor5];
  const branches = [branch1a, branch1b, branch2a, branch2b, branch3a, branchShiffa];

  let ratingCount = 0;

  // Seed Doctor Ratings
  for (const doc of doctors) {
    // Each doctor gets 4-6 random reviews
    const numReviews = 4 + Math.floor(Math.random() * 3);
    const shuffledPatients = [...patientsWithAccounts].sort(() => 0.5 - Math.random());
    
    for (let i = 0; i < numReviews; i++) {
        const patient = shuffledPatients[i];
        const review = reviewComments[Math.floor(Math.random() * reviewComments.length)];
        
        try {
            await withRetry(() => ratingRepo.save(ratingRepo.create({
                userId: patient.id,
                doctorId: doc.id,
                rating: review.rating,
                comment: review.comment,
                createdAt: new Date(Date.now() - Math.random() * 30 * 86400000) // Random date in last 30 days
            })), `Rating doc ${doc.id}`);
            ratingCount++;
        } catch (e) {
            // Likely unique constraint [userId, doctorId]
        }
    }
  }

  // Seed Branch Ratings
  for (const br of branches) {
    // Each branch gets 2-4 reviews
    const numReviews = 2 + Math.floor(Math.random() * 3);
    const shuffledPatients = [...patientsWithAccounts].sort(() => 0.5 - Math.random());
    
    for (let i = 0; i < numReviews; i++) {
        const patient = shuffledPatients[i];
        const review = reviewComments[Math.floor(Math.random() * reviewComments.length)];
        
        try {
            await withRetry(() => ratingRepo.save(ratingRepo.create({
                userId: patient.id,
                branchId: br.id,
                rating: review.rating,
                comment: review.comment,
                createdAt: new Date(Date.now() - Math.random() * 30 * 86400000)
            })), `Rating branch ${br.id}`);
            ratingCount++;
        } catch (e) {
            // Likely unique constraint [userId, branchId]
        }
    }
  }

  console.log(`   ✅ ${ratingCount} ratings & reviews created`);

  // ═══════════════════════════════════════════════
  // MEDICATION CATALOG
  // ═══════════════════════════════════════════════
  console.log('💊 Seeding Medication Catalog...');
  const medications = [
    { dci: 'Paracétamol', nom_de_marque: 'Doliprane', forme: 'Gélule', dosage: '500mg', laboratoire: 'Sanofi-Aventis Al Djazaïr', pays: 'Algérie' },
    { dci: 'Paracétamol', nom_de_marque: 'Doliprane', forme: 'Comprimé', dosage: '1g', laboratoire: 'Sanofi-Aventis Al Djazaïr', pays: 'Algérie' },
    { dci: 'Amoxicilline', nom_de_marque: 'Clamoxyl', forme: 'Gélule', dosage: '500mg', laboratoire: 'GSK', pays: 'Algérie' },
    { dci: 'Ibuprofène', nom_de_marque: 'Advil', forme: 'Gélule', dosage: '200mg', laboratoire: 'Pfizer', pays: 'Algérie' },
    { dci: 'Metformine', nom_de_marque: 'Glucophage', forme: 'Comprimé', dosage: '850mg', laboratoire: 'Merck', pays: 'Algérie' },
    { dci: 'Amlodipine', nom_de_marque: 'Amlor', forme: 'Gélule', dosage: '5mg', laboratoire: 'Pfizer', pays: 'Algérie' },
    { dci: 'Salbutamol', nom_de_marque: 'Ventoline', forme: 'Aérosol', dosage: '100µg', laboratoire: 'GSK', pays: 'Algérie' },
    { dci: 'Oméprazole', nom_de_marque: 'Mopral', forme: 'Gélule', dosage: '200mg', laboratoire: 'AstraZeneca', pays: 'Algérie' },
  ];

  const catalogEntries = [];
  for (const med of medications) {
    catalogEntries.push(await withRetry(() => medCatalogRepo.save(medCatalogRepo.create({
      ...med,
      status: 'ACTIVE',
      isActive: true,
    })), `MedCatalog ${med.nom_de_marque}`));
  }
  console.log(`   ✅ ${catalogEntries.length} medication catalog items ready`);

  // ═══════════════════════════════════════════════
  // CLINIC & DOCTOR MEDICATIONS
  // ═══════════════════════════════════════════════
  console.log('🏥 Linking medications to clinics/doctors...');
  await withRetry(() => clinicMedRepo.save(clinicMedRepo.create({
    clinicId: clinic1.id,
    ...medications[0],
    isActive: true,
  })), 'Clinic Medication');
  await withRetry(() => doctorMedRepo.save(doctorMedRepo.create({
    doctorId: doctor1.id,
    ...medications[2],
    isActive: true,
  })), 'Doctor Medication');
  console.log('   ✅ Clinic & Doctor medications ready');

  // ═══════════════════════════════════════════════
  // ONBOARDING PROGRESS
  // ═══════════════════════════════════════════════
  console.log('🚀 Seeding Onboarding Progress...');
  await withRetry(() => onboardingRepo.save(onboardingRepo.create({
    userId: ownerUser1.id,
    track: OnboardingTrack.OWNER,
    currentStep: 'branch_setup',
    completedSteps: ['profile_creation', 'clinic_creation'],
    isComplete: false,
  })), 'Onboarding Owner');
  await withRetry(() => onboardingRepo.save(onboardingRepo.create({
    userId: docUser4.id,
    track: OnboardingTrack.SOLO,
    currentStep: 'verification',
    completedSteps: ['profile_creation', 'clinic_creation', 'branch_setup'],
    isComplete: false,
  })), 'Onboarding Solo');
  console.log('   ✅ Onboarding progress ready');

  // ═══════════════════════════════════════════════
  // PERMISSION AUDIT LOG & JOB LOG
  // ═══════════════════════════════════════════════
  console.log('📋 Seeding Audit Logs & Job Logs...');
  await sleep(200);
  await withRetry(() => auditRepo.save(auditRepo.create({
    action: 'PERMISSION_UPDATE',
    changedById: ownerUser1.id,
    newValues: { role: 'admin' },
  })), 'Audit Log');
  await withRetry(() => jobLogRepo.save(jobLogRepo.create({
    jobName: 'subscription_expiry_check',
    status: job_execution_status.SUCCESS,
    recordsProcessed: 42,
  })), 'Job Log');
  console.log('   ✅ Audit & Job logs ready');

  // ═══════════════════════════════════════════════
  // DONE
  // ═══════════════════════════════════════════════
  console.log('\n═══════════════════════════════════════════');
  console.log('🎉 FULL DATABASE SEED COMPLETE!');
  console.log('═══════════════════════════════════════════');
  console.log('\n📊 Summary:');
  console.log(
    '   • 22 Users (3 owners, 5 doctors, 6 staff, 7 patients, 1 admin)',
  );
  console.log('   • 3 Clinic Owners');
  console.log('   • 3 Subscription Plans (Solo, Clinic, Premium)');
  console.log('   • 5 Clinics with active subscriptions (including 1 SOLO + 1 Premium Shiffa)');
  console.log('   • 6 Branches across 4 wilayas with realistic services each');
  console.log('   • 5 Doctors with associations & availability');
  console.log('   • 14 Patients (9 with accounts + 5 local clinic profiles)');
  console.log('   • 6 Staff with roles, schedules & leave');
  console.log('   • 8 Appointments (various statuses)');
  console.log('   • Queue system (priorities, sessions, 6 tickets)');
  console.log('   • 4 Prescriptions + 10 items + 2 templates');
  console.log('   • 7 Notifications + preferences + devices');
  console.log('   • 3 Medical documents + 4 records + links');
  console.log('   • 4 Clinical notes');
  console.log('   • Doctor leave requests');
  console.log('   • 3 Conversations + messages');
  console.log('   • 2 Video consultations');
  console.log('   • 6 Stock items + 5 medication stock entries');
  console.log('   • 8 Medication catalog items + 2 clinic/doctor links');
  console.log('   • 5 Categories');
  console.log('   • 2 Clinic applications + 1 join request');
  console.log('   • 1 Recurring appointment pattern');
  console.log('   • 2 Onboarding progress entries');
  console.log('   • 6 Visit records (completed + in-progress)');
  console.log('   • 3 Inpatient admissions (discharged + active)');
  console.log('   • 4 Invoices + items + 3 payments (DZD)');
  console.log(`   • ${ratingCount} Doctor & Branch ratings`);
  console.log('\n🔑 Test Accounts:');
  console.log('   Owner:   chems@shiffa.dz / 213550000001');
  console.log('   Owner2:  mohamed@shiffa.dz / 213550000002');
  console.log('   Doctor:  dr.sarah@shiffa.dz / 213551111001');
  console.log('   Patient: yassine@patient.dz / 213553333001');
  console.log('   Staff:   nadia@shiffa.dz / 213552222001');
  console.log('   Admin:   admin@shiffa.dz / 213550000099');
  console.log('');

  try {
    await app.close();
  } catch {}
  process.exit(0);
}

seed().catch((err) => {
  console.error('❌ Seeding failed:', err);
  process.exit(1);
});
