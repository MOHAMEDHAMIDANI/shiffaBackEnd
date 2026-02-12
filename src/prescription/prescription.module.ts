import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PrescriptionController } from './prescription.controller';
import { PrescriptionService } from './prescription.service';
import { PrescriptionEntity } from './entity/prescription.entity';
import { PrescriptionRepository } from './prescription.repository';
import { PrescriptionExpiryScheduler } from './schedulers/prescription-expiry.scheduler';
import { PrescriptionPdfService } from './services/prescription-pdf.service';
import { StockReservationListener } from './listeners/stock-reservation.listener';
import { PrescriptionItemModule } from 'src/prescription_item/prescription_item.module';
import { PrescriptionHistoryModule } from 'src/prescription_history/prescription_history.module';
import { ClinicMedicationStockModule } from 'src/clinic_medication_stock/clinic_medication_stock.module';
import { PrescriptionTemplateModule } from 'src/prescription_template/prescription_template.module';
import { MedicationCatalogModule } from 'src/medication_catalog/medication_catalog.module';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicMemberModule } from 'src/clinic_member/clinic_member.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([PrescriptionEntity]),
    JwtModule,
    ConfigModule,
    PrescriptionItemModule,
    PrescriptionHistoryModule,
    ClinicMedicationStockModule,
    PrescriptionTemplateModule,
    MedicationCatalogModule,
    PatientModule,
    ClinicMemberModule,
  ],
  controllers: [PrescriptionController],
  providers: [
    PrescriptionService,
    PrescriptionRepository,
    PrescriptionExpiryScheduler,
    PrescriptionPdfService,
    StockReservationListener,
  ],
  exports: [PrescriptionService],
})
export class PrescriptionModule {}
