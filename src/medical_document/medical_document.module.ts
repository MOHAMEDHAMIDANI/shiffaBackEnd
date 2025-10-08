import { Module } from '@nestjs/common';
import { MedicalDocumentController } from './medical_document.controller';
import { MedicalDocumentService } from './medical_document.service';

@Module({
  controllers: [MedicalDocumentController],
  providers: [MedicalDocumentService]
})
export class MedicalDocumentModule {}
