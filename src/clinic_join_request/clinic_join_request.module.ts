import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicJoinRequestController } from './clinic_join_request.controller';
import { ClinicJoinRequestService } from './clinic_join_request.service';
import { ClinicJoinRequestRepository } from './clinic_join_request.repository';
import { ClinicJoinRequestEntity } from './entity/clinic_join_request.entity';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { DoctorModule } from 'src/doctor/doctor.module';
import { DoctorBranchAssociationModule } from 'src/doctor-branch-association/doctor-branch-association.module';
import { UserModule } from 'src/user/user.module';
import { NotificationModule } from 'src/notification/notification.module';
import { JwtModule } from '@nestjs/jwt';
import { ChatSystemModule } from 'src/chat_message/chat_system.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClinicJoinRequestEntity]),
    ClinicOwnerModule,
    ClinicBranchModule,
    DoctorModule,
    DoctorBranchAssociationModule,
    UserModule,
    NotificationModule,
    JwtModule,
    ChatSystemModule,
  ],
  controllers: [ClinicJoinRequestController],
  providers: [ClinicJoinRequestService, ClinicJoinRequestRepository],
  exports: [ClinicJoinRequestService, ClinicJoinRequestRepository],
})
export class ClinicJoinRequestModule {}
