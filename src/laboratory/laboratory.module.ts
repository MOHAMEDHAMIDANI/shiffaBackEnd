import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LaboratoryEntity } from './entity/laboratory.entity';
import { LaboratoryBranchEntity } from './entity/laboratory_branch.entity';
import { LabRequestEntity } from './entity/lab_request.entity';
import { LabResultEntity } from './entity/lab_result.entity';
import { LaboratoryService } from './laboratory.service';
import { LaboratoryController } from './laboratory.controller';
import { PatientModule } from 'src/patient/patient.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LaboratoryEntity,
      LaboratoryBranchEntity,
      LabRequestEntity,
      LabResultEntity,
    ]),
    forwardRef(() => PatientModule),
  ],
  controllers: [LaboratoryController],
  providers: [LaboratoryService],
  exports: [LaboratoryService],
})
export class LaboratoryModule {}
