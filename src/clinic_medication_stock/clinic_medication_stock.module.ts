// PatientAccessService only needs DataSource; provided directly to avoid the
// module cycle Patient → Notification → ClinicQueue → Prescription → this module.
import { PatientAccessService } from 'src/patient/patient-access.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicMedicationStockController } from './clinic_medication_stock.controller';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { ClinicStockMovementEntity } from 'src/clinic_stock/entity/clinic_stock_movement.entity';
import { ClinicStockAuditEntity } from 'src/clinic_stock/entity/clinic_stock_audit.entity';
import { ClinicMedicationStockRepository } from './clinic_medication_stock.repository';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ClinicMedicationStockEntity,
      ClinicStockMovementEntity,
      ClinicStockAuditEntity,
    ]),
    ClinicOwnerModule,
  ],
  controllers: [ClinicMedicationStockController],
  providers: [
    ClinicMedicationStockService,
    ClinicMedicationStockRepository,
    PatientAccessService,
  ],
  exports: [ClinicMedicationStockService, ClinicMedicationStockRepository],
})
export class ClinicMedicationStockModule {}
