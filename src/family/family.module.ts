import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientModule } from 'src/patient/patient.module';
import { NotificationModule } from 'src/notification/notification.module';
import { FamilyLinkEntity } from './entity/family-link.entity';
import { FamilyService } from './family.service';
import { FamilyController } from './family.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([FamilyLinkEntity, PatientEntity]),
    forwardRef(() => PatientModule),
    NotificationModule,
  ],
  controllers: [FamilyController],
  providers: [FamilyService],
  exports: [FamilyService],
})
export class FamilyModule {}
