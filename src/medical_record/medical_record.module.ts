import { Module } from '@nestjs/common';
import { MedicalRecordController } from './medical_record.controller';
import { MedicalRecordService } from './medical_record.service';

@Module({
  controllers: [MedicalRecordController],
  providers: [MedicalRecordService]
})
export class MedicalRecordModule {}
