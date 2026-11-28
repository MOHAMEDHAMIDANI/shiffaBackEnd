import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PrescriptionController } from './prescription.controller';
import { PrescriptionService } from './prescription.service';
import { PrescriptionEntity } from './entity/prescription.entity';
import { DoctorSigningKeyEntity } from './entity/doctor-signing-key.entity';
import { PrescriptionRepository } from './prescription.repository';
import { PrescriptionExpiryScheduler } from './schedulers/prescription-expiry.scheduler';
import { PrescriptionPdfService } from './services/prescription-pdf.service';
import { PrescriptionSigningService } from './services/prescription-signing.service';
import { PrescriptionVerifyController } from './prescription-verify.controller';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { DoctorSignatureAssetsService } from 'src/doctor/doctor-signature-assets.service';
import { FacilityStampService } from 'src/clinic/facility-stamp.service';
import { UserEntity } from 'src/user/entity/user.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PrescriptionItemModule } from 'src/prescription_item/prescription_item.module';
import { PrescriptionHistoryModule } from 'src/prescription_history/prescription_history.module';
import { ClinicMedicationStockModule } from 'src/clinic_medication_stock/clinic_medication_stock.module';
import { PrescriptionTemplateModule } from 'src/prescription_template/prescription_template.module';
import { MedicationCatalogModule } from 'src/medication_catalog/medication_catalog.module';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicMemberModule } from 'src/clinic_member/clinic_member.module';
import { forwardRef } from '@nestjs/common';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';
import { PrescriptionPrintConfigModule } from 'src/prescription_print_config/prescription_print_config.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PrescriptionEntity,
      DoctorSigningKeyEntity,
      UserEntity,
      DoctorEntity,
      PatientEntity,
    ]),
    JwtModule,
    ConfigModule,
    PrescriptionItemModule,
    PrescriptionHistoryModule,
    ClinicMedicationStockModule,
    PrescriptionTemplateModule,
    MedicationCatalogModule,
    forwardRef(() => PatientModule),
    ClinicMemberModule,
    forwardRef(() => ClinicQueueModule),
    PrescriptionPrintConfigModule,
  ],
  controllers: [PrescriptionController, PrescriptionVerifyController],
  providers: [
    PrescriptionService,
    PrescriptionSigningService,
    PrescriptionRepository,
    PrescriptionExpiryScheduler,
    PrescriptionPdfService,
    QrBarcodeService,
    // signature / stamp images printed on signed prescriptions
    DoctorSignatureAssetsService,
    FacilityStampService,
  ],
  exports: [PrescriptionService, PrescriptionSigningService],
})
export class PrescriptionModule {}
