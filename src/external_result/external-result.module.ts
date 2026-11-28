import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { MedicalDocumentModule } from 'src/medical_document/medical_document.module';
import { OtpModule } from 'src/otp/otp.module';
import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { ExternalResultOtpEntity, ExternalResultSubmissionEntity } from './external-result.entity';
import { ExternalResultService } from './external-result.service';
import { ExternalResultController, PublicResultDepositController } from './external-result.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([ExternalResultSubmissionEntity, ExternalResultOtpEntity, AncillaryOrderEntity, PatientEntity]),
    MedicalDocumentModule,
    OtpModule,
    PatientResolverModule,
  ],
  controllers: [PublicResultDepositController, ExternalResultController],
  providers: [ExternalResultService],
  exports: [ExternalResultService],
})
export class ExternalResultModule {}
