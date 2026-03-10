import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { DocumentPermissionModule } from 'src/document_permission/document_permission.module';
import { UserModule } from 'src/user/user.module';
import { DoctorModule } from 'src/doctor/doctor.module';
import { MedicalDocumentController } from './medical_document.controller';
import { MedicalDocumentService } from './medical_document.service';
import { MedicalDocumentRepository } from './medical_document.repository';
import { MedicalDocumentEntity } from './entity/medical_document.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([MedicalDocumentEntity]),
    DocumentPermissionModule,
    UserModule,
    DoctorModule,
    JwtModule.register({}),
    ConfigModule,
    MulterModule.register({
      limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
    }),
  ],
  controllers: [MedicalDocumentController],
  providers: [MedicalDocumentService, MedicalDocumentRepository],
  exports: [MedicalDocumentService, MedicalDocumentRepository],
})
export class MedicalDocumentModule {}
