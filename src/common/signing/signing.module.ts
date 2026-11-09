import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DoctorSigningKeyEntity } from 'src/prescription/entity/doctor-signing-key.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { DocumentSigningService } from './document-signing.service';

@Module({
  imports: [TypeOrmModule.forFeature([DoctorSigningKeyEntity, DoctorEntity])],
  providers: [DocumentSigningService],
  exports: [DocumentSigningService],
})
export class SigningModule {}
