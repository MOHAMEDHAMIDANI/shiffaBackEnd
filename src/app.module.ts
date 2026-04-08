import {
  Module,
  MiddlewareConsumer,
  NestModule,
  forwardRef,
} from '@nestjs/common';
import { PatientDoctorModule } from './patient/patient-doctor.module';
import { ScheduleModule } from '@nestjs/schedule';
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
import { PermissionAuditLogModule } from './permission_audit_log/permission_audit_log.module';
import { CategoryModule } from './category/category.module';
import { ClinicStockModule } from './clinic_stock/clinic_stock.module';
import { ClinicMedicationStockModule } from './clinic_medication_stock/clinic_medication_stock.module';
import { DoctorLeaveModule } from './doctor_leave/doctor_leave.module';
import { ChatSystemModule } from './chat_message/chat_system.module';
import { DoctorAvailabilityModule } from './doctor_availability/doctor_availability.module';
import { NoteModule } from './note/note.module';
import { MedicationCatalogModule } from './medication_catalog/medication_catalog.module';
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
import { BullModule } from '@nestjs/bullmq';
import { ThrottlerModule } from '@nestjs/throttler';
import { ClinicJoinRequestModule } from './clinic_join_request/clinic_join_request.module';
import { ClinicApplicationModule } from './clinic_application/clinic_application.module';
import { EncryptionService } from './encryption/encryption.service';
import { EncryptionModule } from './encryption/encryption.module';
import { PrescriptionTemplateModule } from './prescription_template/prescription_template.module';
import { ClinicMemberModule } from './clinic_member/clinic_member.module';
import { ClinicStaffModule } from './clinic_staff/clinic_staff.module';
import { NotificationModule } from './notification/notification.module';
import { CommonModule } from './common/common.module';
import { HealthModule } from './health/health.module';
import { configValidationSchema } from './config/config.validation';
import { CsrfMiddleware } from './common/middleware/csrf.middleware';
import { CsrfController } from './common/middleware/csrf.middleware';
import { APP_GUARD } from '@nestjs/core';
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
import { SupabaseModule } from './supabase/supabase.module';
import { SubscriptionGuard } from './subscription/subscription.guard';
import { SubscriptionPlanGuard } from './common/guards/subscription-plan.guard';
import { AuthGuard } from './auth/auth.guard';
import Redis from 'ioredis';

@Module({
  imports: [
    SupabaseModule,
    CommonModule,
    DoctorBranchAssociationModule,
    ClinicJoinRequestModule,
    ClinicApplicationModule,
    EncryptionModule,
    PrescriptionTemplateModule,
    ClinicMemberModule,
    ClinicStaffModule,
    NotificationModule,
    HealthModule,
    RatingModule,
    PatientDoctorModule,
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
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
        autoLoadEntities: true,
        entities: [__dirname + '/**/*.entity{.ts,.js}'],
        synchronize: configService.get<string>('NODE_ENV') !== 'production',
        migrations: [__dirname + '/database/migrations/*{.ts,.js}'],
        migrationsRun: false,
        logging: false,
        retryAttempts: 10,
        retryDelay: 3000,
      }),
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      name: 'medicationDB',
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('GLOBAL_DB_HOST'),
        port: parseInt(config.get('GLOBAL_DB_PORT'), 10),
        username: config.get('GLOBAL_DB_USERNAME'),
        password: config.get('GLOBAL_DB_PASSWORD'),
        database: config.get('GLOBAL_DB_NAME'),
        autoLoadEntities: true,
        synchronize: true, // TEMP: enable to auto-create tables
        retryAttempts: 10,
        retryDelay: 3000,
      }),
    }),
    SearchModule,
    AuthModule,
    UserModule,
    forwardRef(() => ClinicModule),
    DoctorModule,
    AppointmentModule,
    MedicalDocumentModule,
    MedicalRecordModule,
    DocumentRecordLinkModule,
    DocumentPermissionModule,
    PermissionAuditLogModule,
    CategoryModule,
    ClinicStockModule,
    ClinicMedicationStockModule,
    DoctorLeaveModule,
    ChatSystemModule,
    DoctorAvailabilityModule,
    NoteModule,
    MedicationCatalogModule,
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
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const redisUrl =
          configService.get('QUEUE_REDIS_URL') ||
          configService.get('REDIS_URL');
        const useTls =
          configService.get('REDIS_USE_TLS') === 'true' ||
          configService.get('QUEUE_REDIS_TLS') === 'true' ||
          configService.get('REDIS_CACHE_TLS') === 'true' ||
          configService.get('REDIS_GEO_TLS') === 'true' ||
          (redisUrl && redisUrl.startsWith('rediss://'));

        const redisOptions: any = {
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
          retryStrategy: (times) => {
            if (times > 3) return null;
            return Math.min(times * 200, 1000);
          },
        };

        if (useTls) {
          redisOptions.tls = { rejectUnauthorized: false };
        }

        const redis = redisUrl
          ? new Redis(redisUrl, redisOptions)
          : new Redis({
              host: configService.get('QUEUE_REDIS_HOST'),
              port: configService.get('QUEUE_REDIS_PORT', 6379),
              password: configService.get('QUEUE_REDIS_PASSWORD'),
              ...redisOptions,
            });

        redis.on('error', (err) => {
          console.error('Bull Queue Redis Error:', err);
        });

        return {
          connection: redis,
          defaultJobOptions: {
            removeOnComplete: { count: 50 },
            removeOnFail: { count: 20 },
          },
        };
      },
    }),
    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60000,
          limit: 60,
        },
      ],
    }),
  ],
  controllers: [CsrfController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: UserThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SubscriptionGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SubscriptionPlanGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CsrfMiddleware).forRoutes('*');
  }
}
