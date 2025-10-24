import { Module } from '@nestjs/common';
import { RedisModule } from './redis/redis.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OtpModule } from './otp/otp.module';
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
import { ChatMessageModule } from './chat_message/chat_message.module';
import { EventSeriesModule } from './event_series/event_series.module';
import { RecurrencePatternModule } from './recurrence_pattern/recurrence_pattern.module';
import { EventSeriesRecurrenceModule } from './event_series_recurrence/event_series_recurrence.module';
import { RecurrenceExceptionModule } from './recurrence_exception/recurrence_exception.module';
import { DoctorAvailabilityModule } from './doctor_availability/doctor_availability.module';
import { AppointmentSlotModule } from './appointment_slot/appointment_slot.module';
import { NoteModule } from './note/note.module';
import { MedicationCatalogModule } from './medication_catalog/medication_catalog.module';
import { VideoConsultationModule } from './video_consultation/video_consultation.module';
import { ClinicChatRoomModule } from './clinic_chat_room/clinic_chat_room.module';
import { ClinicChatMessageModule } from './clinic_chat_message/clinic_chat_message.module';
import { ClinicChatMemberModule } from './clinic_chat_member/clinic_chat_member.module';
import { PrescriptionModule } from './prescription/prescription.module';
import { PrescriptionItemModule } from './prescription_item/prescription_item.module';
import { PrescriptionHistoryModule } from './prescription_history/prescription_history.module';
import { PatientModule } from './patient/patient.module';
import { ClinicQueueController } from './clinic_queue/clinic_queue.controller';
import { ClinicQueueService } from './clinic_queue/clinic_queue.service';
import { ClinicQueueModule } from './clinic_queue/clinic_queue.module';

@Module({
  imports: [
    RedisModule,
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      name: 'globalDB',
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST'),
        port: configService.get<number>('DB_PORT'),
        username: configService.get<string>('DB_USERNAME'),
        password: configService.get<string>('DB_PASSWORD'),
        database: configService.get<string>('DB_NAME'),
        autoLoadEntities: true,
        entities: [__dirname + '/**/*.entity{.ts,.js}'],
        synchronize: true,
        logging: true,
        retryAttempts: 10,
        retryDelay: 3000,
      })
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
        synchronize: true,
        retryAttempts: 10,
        retryDelay: 3000,
      }),
    }),
    OtpModule,
    SearchModule,
    AuthModule,
    UserModule,
    ClinicModule,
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
    ChatMessageModule,
    EventSeriesModule,
    RecurrencePatternModule,
    EventSeriesRecurrenceModule,
    RecurrenceExceptionModule,
    DoctorAvailabilityModule,
    AppointmentSlotModule,
    NoteModule,
    MedicationCatalogModule,
    VideoConsultationModule,
    ClinicChatRoomModule,
    ClinicChatMessageModule,
    ClinicChatMemberModule,
    PrescriptionModule,
    PrescriptionItemModule,
    PrescriptionHistoryModule,
    PatientModule,
    ClinicQueueModule,
  ],
  controllers: [ClinicQueueController],
  providers: [ClinicQueueService],
})
export class AppModule { }