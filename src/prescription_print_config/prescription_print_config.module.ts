import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PrescriptionPrintConfigController } from './prescription_print_config.controller';
import { PrescriptionPrintConfigService } from './prescription_print_config.service';
import { PrescriptionPrintConfigRepository } from './prescription_print_config.repository';
import { PrescriptionPrintConfigEntity } from './entity/prescription_print_config.entity';
import { PrescriptionPrintConfigFieldEntity } from './entity/prescription_print_config_field.entity';

import { PrescriptionPrintConfigTemplateService } from './prescription_print_config_template.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PrescriptionPrintConfigEntity,
      PrescriptionPrintConfigFieldEntity,
    ]),
    JwtModule,
    ConfigModule,
  ],
  controllers: [PrescriptionPrintConfigController],
  providers: [
    PrescriptionPrintConfigService,
    PrescriptionPrintConfigTemplateService,
    PrescriptionPrintConfigRepository,
  ],
  exports: [
    PrescriptionPrintConfigService,
    PrescriptionPrintConfigTemplateService,
  ],
})
export class PrescriptionPrintConfigModule {}
