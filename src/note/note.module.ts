import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { NoteController } from './note.controller';
import { NoteService } from './note.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NoteEntity } from './entity/note.entity';
import { NoteRepository } from './note.repository';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicMemberModule } from 'src/clinic_member/clinic_member.module';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { PatientAccessGuard } from 'src/patient/patient-access.guard';

@Module({
  imports: [
    TypeOrmModule.forFeature([NoteEntity]),
    JwtModule.register({}),
    PatientModule,
    ClinicMemberModule,
  ],
  controllers: [NoteController],
  providers: [NoteService, NoteRepository, PatientAccessService, PatientAccessGuard],
  exports: [NoteService, NoteRepository, TypeOrmModule],
})
export class NoteModule {}
