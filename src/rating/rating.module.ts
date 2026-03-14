import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DoctorModule } from '../doctor/doctor.module';
import { forwardRef } from '@nestjs/common';
import { ClinicBranchModule } from '../clinic_branch/clinic_branch.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Rating } from './rating.entity';
import { RatingRepository } from './rating.repository';
import { RatingController } from './rating.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Rating]),
    JwtModule,
    DoctorModule,
    forwardRef(() => ClinicBranchModule),
  ],
  providers: [RatingRepository],
  controllers: [RatingController],
  exports: [RatingRepository],
})
export class RatingModule {}
