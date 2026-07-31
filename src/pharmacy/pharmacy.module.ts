import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PharmacyEntity } from './entity/pharmacy.entity';
import { PharmacyBranchEntity } from './entity/pharmacy_branch.entity';
import { PharmacyMedicationStockEntity } from './entity/pharmacy_medication_stock.entity';
import { PharmacyService } from './pharmacy.service';
import { PharmacyController } from './pharmacy.controller';
import { PharmacyDispensingController } from './pharmacy_dispensing.controller';
import { PharmacyStockService } from './pharmacy_stock.service';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PharmacyEntity,
      PharmacyBranchEntity,
      PharmacyMedicationStockEntity,
      PrescriptionEntity,
      PrescriptionItemEntity,
      PatientEntity,
      UserEntity,
    ]),
  ],
  controllers: [PharmacyController, PharmacyDispensingController],
  providers: [PharmacyService, PharmacyStockService],
  exports: [PharmacyService, PharmacyStockService],
})
export class PharmacyModule {}
