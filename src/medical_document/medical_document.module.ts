import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { DocumentPermissionModule } from 'src/document_permission/document_permission.module';
import { MedicalDocumentController } from './medical_document.controller';
import { MedicalDocumentService } from './medical_document.service';
import { MedicalDocumentRepository } from './medical_document.repository';
import { MedicalDocumentEntity } from './entity/medical_document.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([MedicalDocumentEntity]),
    DocumentPermissionModule,
    JwtModule.register({}),
    ConfigModule,
  ],
  controllers: [MedicalDocumentController],
  providers: [MedicalDocumentService, MedicalDocumentRepository],
  exports: [MedicalDocumentService, MedicalDocumentRepository],
})
export class MedicalDocumentModule {}
