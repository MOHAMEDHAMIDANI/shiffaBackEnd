import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicApplication } from './entity/clinic_application.entity';
import { ClinicApplicationService } from './clinic_application.service';
import { ClinicApplicationController } from './clinic_application.controller';
import { JwtModule } from '@nestjs/jwt';

@Module({
    imports: [TypeOrmModule.forFeature([ClinicApplication]), JwtModule],
    controllers: [ClinicApplicationController],
    providers: [ClinicApplicationService],
    exports: [ClinicApplicationService],
})
export class ClinicApplicationModule { }
