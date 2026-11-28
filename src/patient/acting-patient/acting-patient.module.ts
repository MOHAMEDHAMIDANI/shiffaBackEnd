import { Global, Module } from '@nestjs/common';
import { ActingPatientService } from './acting-patient.service';

@Global()
@Module({
  providers: [ActingPatientService],
  exports: [ActingPatientService],
})
export class ActingPatientModule {}
