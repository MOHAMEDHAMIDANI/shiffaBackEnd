import { Module, forwardRef } from '@nestjs/common';
import { HospitalModule } from 'src/hospital/hospital.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { InpatientAdmissionEntity } from './entity/inpatient_admission.entity';
import { InpatientService } from './inpatient.service';
import { InpatientController } from './inpatient.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([InpatientAdmissionEntity]),
    JwtModule,
    forwardRef(() => HospitalModule),
  ],
  controllers: [InpatientController],
  providers: [InpatientService],
  exports: [InpatientService],
})
export class InpatientModule {}
