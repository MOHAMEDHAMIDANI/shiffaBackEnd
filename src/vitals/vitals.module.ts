import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VitalsLogEntity } from './entity/vitals_log.entity';
import { VitalsService } from './vitals.service';
import { VitalsController } from './vitals.controller';
import { PatientModule } from 'src/patient/patient.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([VitalsLogEntity]),
    forwardRef(() => PatientModule),
  ],
  controllers: [VitalsController],
  providers: [VitalsService],
  exports: [VitalsService],
})
export class VitalsModule {}
