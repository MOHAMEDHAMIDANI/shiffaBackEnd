import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DepartmentEntity } from './entity/department.entity';
import { WardEntity } from './entity/ward.entity';
import { RoomEntity } from './entity/room.entity';
import { BedEntity } from './entity/bed.entity';
import { BedAssignmentEntity } from './entity/bed_assignment.entity';
import { HospitalService } from './hospital.service';
import { HospitalController } from './hospital.controller';
import { PatientModule } from 'src/patient/patient.module';
import { ServiceRequestModule } from 'src/service_request/service_request.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DepartmentEntity,
      WardEntity,
      RoomEntity,
      BedEntity,
      BedAssignmentEntity,
    ]),
    forwardRef(() => PatientModule),
    forwardRef(() => ServiceRequestModule),
  ],
  controllers: [HospitalController],
  providers: [HospitalService],
  exports: [HospitalService],
})
export class HospitalModule {}

