import { Module } from '@nestjs/common';
import { ClinicOwnerController } from './clinic_owner.controller';
import { ClinicOwnerService } from './clinic_owner.service';

@Module({
  controllers: [ClinicOwnerController],
  providers: [ClinicOwnerService],
})
export class ClinicOwnerModule {}
