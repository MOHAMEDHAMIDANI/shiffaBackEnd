import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ClinicMemberEntity } from './entity/clinic_member.entity';
import { ClinicMemberRepository } from './clinic_member.repository';
import { ClinicMemberService } from './clinic_member.service';
import { ClinicMemberController } from './clinic_member.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClinicMemberEntity]),
    JwtModule.register({}),
  ],
  controllers: [ClinicMemberController],
  providers: [ClinicMemberRepository, ClinicMemberService],
  exports: [ClinicMemberRepository, ClinicMemberService],
})
export class ClinicMemberModule {}
