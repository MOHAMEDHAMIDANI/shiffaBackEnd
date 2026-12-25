import { NavCountsModule } from './nav-counts/nav-counts.module';
import {
  Module,
  MiddlewareConsumer,
  NestModule,
  forwardRef,
} from '@nestjs/common';
import { PatientDoctorModule } from './patient/patient-doctor.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { RedisModule } from './redis/redis.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SearchModule } from './search/search.module';
import { AuthModule } from './auth/auth.module';
import { UserModule } from './user/user.module';
import { ClinicModule } from './clinic/clinic.module';
import { DoctorModule } from './doctor/doctor.module';
import { AppointmentModule } from './appointment/appointment.module';
import { MedicalDocumentModule } from './medical_document/medical_document.module';
import { MedicalRecordModule } from './medical_record/medical_record.module';
import { DocumentRecordLinkModule } from './document_record_link/document_record_link.module';
import { DocumentPermissionModule } from './document_permission/document_permission.module';
import { ReferralModule } from './referral/referral.module';
import { PermissionAuditLogModule } from './permission_audit_log/permission_audit_log.module';
import { CategoryModule } from './category/category.module';
import { ClinicStockModule } from './clinic_stock/clinic_stock.module';
import { ClinicMedicationStockModule } from './clinic_medication_stock/clinic_medication_stock.module';
import { PharmacyModule } from './pharmacy/pharmacy.module';
import { DoctorLeaveModule } from './doctor_leave/doctor_leave.module';
import { LeaveModule } from './leave/leave.module';
import { ChatSystemModule } from './chat_message/chat_system.module';
import { DoctorAvailabilityModule } from './doctor_availability/doctor_availability.module';
import { NoteModule } from './note/note.module';
import { CalendarModule } from './calendar/calendar.module';
import { MedicationCatalogModule } from './medication_catalog/medication_catalog.module';
import { MedicalCatalogModule } from './medical_catalog/medical_catalog.module';
import { VideoConsultationModule } from './video_consultation/video_consultation.module';
import { PrescriptionModule } from './prescription/prescription.module';
import { PrescriptionItemModule } from './prescription_item/prescription_item.module';
import { PrescriptionHistoryModule } from './prescription_history/prescription_history.module';
import { PatientModule } from './patient/patient.module';
import { ClinicQueueModule } from './clinic_queue/clinic_queue.module';
import { ClinicOwnerModule } from './clinic_owner/clinic_owner.module';
import { ClinicBranchModule } from './clinic_branch/clinic_branch.module';
import { DoctorClinicModule } from './doctor_clinic/doctor_clinic.module';
import { OtpModule } from './otp/otp.module';
import { RealtimeModule } from './realtime/realtime.module';
import { DicomAgentModule } from './dicom_agent/dicom-agent.module';
import { RadiologyBookingModule } from './radiology_booking/radiology-booking.module';
import { ImagingStudyModule } from './imaging_study/imaging-study.module';
import { WorkingHoursModule } from './working_hours/working-hours.module';

import { ThrottlerModule } from '@nestjs/throttler';
import { ClinicJoinRequestModule } from './clinic_join_request/clinic_join_request.module';
import { ClinicApplicationModule } from './clinic_application/clinic_application.module';
import { AdminModule } from './admin/admin.module';
import { DatabaseInitializerService } from './common/database-initializer.service';
import { EncryptionService } from './encryption/encryption.service';
import { EncryptionModule } from './encryption/encryption.module';
import { PrescriptionTemplateModule } from './prescription_template/prescription_template.module';
import { PrescriptionPrintConfigModule } from './prescription_print_config/prescription_print_config.module';
import { ClinicMemberModule } from './clinic_member/clinic_member.module';
import { ClinicStaffModule } from './clinic_staff/clinic_staff.module';
import { NotificationModule } from './notification/notification.module';
import { CommonModule } from './common/common.module';
import { HealthModule } from './health/health.module';
import { configValidationSchema } from './config/config.validation';
import { CsrfMiddleware } from './common/middleware/csrf.middleware';
import { CsrfController } from './common/middleware/csrf.middleware';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { RequestActorInterceptor } from './common/request-actor';
import { ScopeGuard } from './common/scope/scope.guard';
import { ActingPatientGuard, ActingPatientModule } from './patient/acting-patient';
import { ScopeResolver } from './common/scope/scope-resolver.service';
import { PatientAccessService } from './patient/patient-access.service';
import { ThrottlerGuard } from '@nestjs/throttler';
import { UserThrottlerGuard } from './common/guards/user-throttler.guard';
import { DoctorBranchAssociationModule } from './doctor-branch-association/doctor-branch-association.module';
import { RatingModule } from './rating/rating.module';
import { AnalyticsModule } from './analytics/analytics.module';

// New Modules
import { VisitModule } from './visit/visit.module';
import { InpatientModule } from './inpatient/inpatient.module';
import { BillingModule } from './billing/billing.module';
import { SubscriptionModule } from './subscription/subscription.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { StorageModule } from './storage/storage.module';
import { SubscriptionGuard } from './subscription/subscription.guard';
import { SubscriptionPlanGuard } from './common/guards/subscription-plan.guard';
import { FacilityTypeGuard } from './common/guards/facility-type.guard';
import { AuthGuard } from './auth/auth.guard';
import { SecurityAuditGuard } from './common/guards/security-audit.guard';
// import Redis from 'ioredis'; // COMMENTED OUT
import { MemoryCacheModule } from './cache/memory-cache.module';
import { PgBossModule } from './common/pg-boss/pg-boss.module';
import { PdfThemeModule } from './common/pdf/pdf-theme.module';

// Healthcare Ecosystem Modules
// LaboratoryModule deprecated — unified into ClinicEntity with facilityType.
// (The old PharmacyModule was removed; the new ./pharmacy module is the XpertPharm-style back office.)
// import { LaboratoryModule } from './laboratory/laboratory.module';
import { HospitalModule } from './hospital/hospital.module';
import { FacilityClosureModule } from './facility_closure/facility-closure.module';
import { ServiceRequestModule } from './service_request/service_request.module';
import { VitalsModule } from './vitals/vitals.module';
import { CommunityRequestModule } from './community_request/community-request.module';
import { HealthArticleModule } from './health_article/health-article.module';
import { MedicationReminderModule } from './medication_reminder/medication-reminder.module';

// Specialty Modules (dedicated pages per medical specialty)
import { SpecialtyModule } from './specialty/specialty.module';
import { OrdersModule } from './orders/orders.module';
import { ProgramModule } from './programs/program.module';
import { AppReleaseModule } from './app_release/app-release.module';
import { BookletModule } from './booklet/booklet.module';
import { FamilyModule } from './family/family.module';
import { ExternalResultModule } from './external_result/external-result.module';
import { LabModule } from './lab/lab.module';
import { OrderPlaceModule } from './order_place/order-place.module';
import { PagerModule } from './pager/pager.module';
import { LabBookingModule } from './lab_booking/lab-booking.module';

@Module({
  imports: [
    PgBossModule,
    StorageModule,
    PdfThemeModule,
    CommonModule,
    DoctorBranchAssociationModule,
    ClinicJoinRequestModule,
    ClinicApplicationModule,
    AdminModule,
    EncryptionModule,
    PrescriptionTemplateModule,
    PrescriptionPrintConfigModule,
    ClinicMemberModule,
    ClinicStaffModule,
    NotificationModule,
    HealthModule,
    RatingModule,
    PatientDoctorModule,
    EventEmitterModule.forRoot({ wildcard: true, delimiter: '.' }),
    MemoryCacheModule,
    RedisModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: configValidationSchema,
      validationOptions: {
        abortEarly: true,
      },
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST'),
        port: configService.get<number>('DB_PORT'),
        username: configService.get<string>('DB_USERNAME'),
        password: configService.get<string>('DB_PASSWORD'),
        database: configService.get<string>('DB_NAME'),
        ssl: configService.get<boolean>('DB_SSL')
          ? { rejectUnauthorized: false }
          : false,
        autoLoadEntities: true,
        entities: [__dirname + '/**/*.entity{.ts,.js}'],
        synchronize: false,
        migrations: [__dirname + '/database/migrations/*.{ts,js}'],
        migrationsRun: configService.get<string>('NODE_ENV') === 'production',
        logging: false,
        retryAttempts: 10,
        retryDelay: 3000,
      }),
    }),
    SearchModule,
    NavCountsModule,
    AuthModule,
    UserModule,
    forwardRef(() => ClinicModule),
    DoctorModule,
    AppointmentModule,
    MedicalDocumentModule,
    MedicalRecordModule,
    DocumentRecordLinkModule,
    DocumentPermissionModule,
    ReferralModule,
    PermissionAuditLogModule,
    CategoryModule,
    ClinicStockModule,
    ClinicMedicationStockModule,
    PharmacyModule,
    DoctorLeaveModule,
    LeaveModule,
    ChatSystemModule,
    DoctorAvailabilityModule,
    NoteModule,
    CalendarModule,
    MedicationCatalogModule,
    MedicalCatalogModule,
    VideoConsultationModule,
    PrescriptionModule,
    PrescriptionItemModule,
    PrescriptionHistoryModule,
    PatientModule,
    ClinicQueueModule,
    ClinicOwnerModule,
    ClinicBranchModule,
    DoctorClinicModule,
    OtpModule,
    RealtimeModule,
    AnalyticsModule,
    VisitModule,
    InpatientModule,
    BillingModule,
    SubscriptionModule,
    OnboardingModule,
    // LaboratoryModule deprecated — replaced by unified ClinicEntity with facilityType
    // LaboratoryModule,
    HospitalModule,
    FacilityClosureModule,
    ServiceRequestModule,
    VitalsModule,
    CommunityRequestModule,
    SpecialtyModule,
    HealthArticleModule,
    MedicationReminderModule,

    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60000,
          limit: 60,
        },
      ],
    }),

    OrdersModule,
    DicomAgentModule,
    RadiologyBookingModule,
    ImagingStudyModule,
    WorkingHoursModule,
    ActingPatientModule,
    LabModule,
    OrderPlaceModule,
    ExternalResultModule,
    FamilyModule,
    BookletModule,
    ProgramModule,
    AppReleaseModule,
    PagerModule,
    LabBookingModule,
  ],
  controllers: [CsrfController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: UserThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SubscriptionGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SubscriptionPlanGuard,
    },
    {
      // @RequireFacilityType(...) — e.g. beds / inpatient are hospital-only
      provide: APP_GUARD,
      useClass: FacilityTypeGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SecurityAuditGuard,
    },
    {
      // Facility / branch scoping for routes annotated with @Scope(...)
      provide: APP_GUARD,
      useClass: ScopeGuard,
    },
    {
      // x-acting-patient-id: act for a family member on @ActingPatientAware routes
      provide: APP_GUARD,
      useClass: ActingPatientGuard,
    },
    {
      // Who is acting (currentActorId): nobody is notified of their own action
      provide: APP_INTERCEPTOR,
      useClass: RequestActorInterceptor,
    },
    ScopeResolver,
    PatientAccessService,
    DatabaseInitializerService,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CsrfMiddleware).forRoutes('*');
  }
}
