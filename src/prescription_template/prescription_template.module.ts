import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { PrescriptionTemplateController } from './prescription_template.controller';
import { PrescriptionTemplateService } from './prescription_template.service';
import { PrescriptionTemplateEntity } from './entity/prescription_template.entity';
import { PrescriptionTemplateItemEntity } from './entity/prescription_template_item.entity';
import { PrescriptionTemplateRepository } from './prescription_template.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PrescriptionTemplateEntity,
      PrescriptionTemplateItemEntity,
    ]),
    JwtModule,
    ConfigModule,
    PatientResolverModule,
  ],
  controllers: [PrescriptionTemplateController],
  providers: [PrescriptionTemplateService, PrescriptionTemplateRepository],
  exports: [PrescriptionTemplateService],
})
export class PrescriptionTemplateModule {}
