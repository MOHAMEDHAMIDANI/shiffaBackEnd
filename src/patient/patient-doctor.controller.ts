import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  ForbiddenException,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { PatientDoctorService } from './patient-doctor.service';
import {
  CreatePatientDoctorDto,
  PatientDoctorResponseDto,
  UpdatePatientDoctorDto,
} from './dto/patient-doctor.dto';
import { PatientAccessService } from './patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/**
 * Patient ↔ doctor junction. Every route is access-checked:
 * reads need canReadPatient, writes need clinical access on the patient
 * (or being the doctor of the relation).
 */
@Controller('patient-doctors')
@AuthorizedInHandler('canClinicalPatient / canReadPatient / canAccessDoctorPatients / assertCanWrite')
export class PatientDoctorController {
  constructor(
    private readonly service: PatientDoctorService,
    private readonly access: PatientAccessService,
  ) {}

  @Post()
  async create(
    @Body() dto: CreatePatientDoctorDto,
    @Req() req: Request,
  ): Promise<PatientDoctorResponseDto> {
    if (!(await this.access.canClinicalPatient(req.user as any, dto.patientId))) {
      throw new ForbiddenException('You cannot link a doctor to this patient');
    }
    const relation = await this.service.create(dto);
    return PatientDoctorResponseDto.fromEntity(relation);
  }

  /** Accepts a patient id OR the patient's user id (patient portal). */
  @Get('patient/:patientId')
  async findByPatient(
    @Param('patientId', ParseUUIDPipe) patientOrUserId: string,
    @Req() req: Request,
  ): Promise<PatientDoctorResponseDto[]> {
    const patientId = await this.service.resolvePatientId(patientOrUserId);
    if (!patientId) return [];
    if (!(await this.access.canReadPatient(req.user as any, patientId))) {
      throw new ForbiddenException('You cannot view this patient');
    }
    const relations = await this.service.findAllForPatient(patientId);
    return relations.map(PatientDoctorResponseDto.fromEntity);
  }

  @Get('doctor/:doctorId')
  async findByDoctor(
    @Param('doctorId', ParseUUIDPipe) doctorId: string,
    @Req() req: Request,
  ): Promise<PatientDoctorResponseDto[]> {
    const resolved = await this.service.resolveDoctorId(doctorId);
    if (!resolved) return [];
    if (!(await this.access.canAccessDoctorPatients(req.user as any, resolved))) {
      throw new ForbiddenException('You cannot view this doctor\'s patients');
    }
    const relations = await this.service.findAllForDoctor(resolved);
    return relations.map(PatientDoctorResponseDto.fromEntity);
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ): Promise<PatientDoctorResponseDto> {
    const relation = await this.service.findOne(id);
    if (!(await this.access.canReadPatient(req.user as any, relation.patientId))) {
      throw new ForbiddenException('You cannot view this relation');
    }
    return PatientDoctorResponseDto.fromEntity(relation);
  }

  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePatientDoctorDto,
    @Req() req: Request,
  ): Promise<PatientDoctorResponseDto> {
    await this.assertCanWrite(id, req);
    const relation = await this.service.update(id, dto);
    return PatientDoctorResponseDto.fromEntity(relation);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request): Promise<void> {
    await this.assertCanWrite(id, req);
    await this.service.remove(id);
  }

  private async assertCanWrite(id: string, req: Request) {
    const relation = await this.service.findOne(id);
    const user = req.user as any;
    if (await this.access.canClinicalPatient(user, relation.patientId)) return;
    if (await this.service.isDoctorUser(relation.doctorId, user?.sub)) return;
    throw new ForbiddenException('You cannot modify this relation');
  }
}
