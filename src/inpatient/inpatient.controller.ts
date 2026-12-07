import { RequireFacilityType } from 'src/common/guards/facility-type.guard';
import { FacilityType } from 'src/common/enum/all.enum';
import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  Sse,
  MessageEvent,
  Req,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { Observable } from 'rxjs';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InpatientService } from './inpatient.service';
import {
  AdmitPatientDto,
  UpdateInpatientDto,
  AddDailyNoteDto,
  TransferBedDto,
} from './dto/inpatient.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { GetUserClinicId, GetUserId } from 'src/common/decorators';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@ApiTags('Inpatient')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('inpatient')
@AuthorizedInHandler('writes: token facility must be a hospital (RequireFacilityType), reads: canReadPatient when not facility-filtered')
export class InpatientController {
  constructor(
    private readonly inpatientService: InpatientService,
    private readonly access: PatientAccessService,
  ) {}

  @Scope({ kind: 'clinic', in: 'context' })
  // Admitting / changing a stay: hospitals only (reading past stays works everywhere)
  @RequireFacilityType(FacilityType.HOSPITAL)
  @RequireFeature('inpatient')
  @Post('admit')
  admit(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: AdmitPatientDto,
  ) {
    return this.inpatientService.admit(clinicId, userId, dto);
  }

  @Scope({ kind: 'clinic', in: 'context' })
  @Get()
  async findAll(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('patientId') patientId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    // A patient's stays are not always filtered by facility (doctor view): check the patient.
    if (patientId && !(await this.access.canReadPatient(req.user, patientId))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    return this.inpatientService.findAll(clinicId, patientId, doctorId);
  }

  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Sse('live-events')
  liveEvents(
    @Query('clinicId') clinicId: string,
    @Query('branchId') branchId?: string,
  ): Observable<MessageEvent> {
    return this.inpatientService.getLiveEvents(clinicId, branchId);
  }

  @Scope({ kind: 'clinic', in: 'context' })
  @Get(':id')
  async findOne(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
  ) {
    const admission = await this.inpatientService.findOne(clinicId, id);
    // No facility in context: the lookup was not filtered by facility, so check the patient.
    if (!clinicId && !(await this.access.canReadPatient(req.user, admission.patientId))) {
      throw new NotFoundException('Admission not found');
    }
    return admission;
  }

  @Scope({ kind: 'clinic', in: 'context' })
  // Admitting / changing a stay: hospitals only (reading past stays works everywhere)
  @RequireFacilityType(FacilityType.HOSPITAL)
  @RequireFeature('inpatient')
  @Patch(':id')
  update(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInpatientDto,
  ) {
    return this.inpatientService.update(clinicId, id, userId, dto);
  }

  @Scope({ kind: 'clinic', in: 'context' })
  // Admitting / changing a stay: hospitals only (reading past stays works everywhere)
  @RequireFacilityType(FacilityType.HOSPITAL)
  @RequireFeature('inpatient')
  @Post(':id/daily-note')
  addDailyNote(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddDailyNoteDto,
  ) {
    return this.inpatientService.addDailyNote(clinicId, id, userId, dto);
  }

  @Scope({ kind: 'clinic', in: 'context' })
  // Admitting / changing a stay: hospitals only (reading past stays works everywhere)
  @RequireFacilityType(FacilityType.HOSPITAL)
  @RequireFeature('inpatient')
  @Post(':id/transfer')
  @HttpCode(HttpStatus.OK)
  transfer(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferBedDto,
  ) {
    return this.inpatientService.transfer(clinicId, id, userId, dto);
  }

  @Scope({ kind: 'clinic', in: 'context' })
  // Admitting / changing a stay: hospitals only (reading past stays works everywhere)
  @RequireFacilityType(FacilityType.HOSPITAL)
  @RequireFeature('inpatient')
  @Post(':id/discharge')
  @HttpCode(HttpStatus.OK)
  discharge(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('dischargeSummary') dischargeSummary?: string,
  ) {
    return this.inpatientService.discharge(
      clinicId,
      id,
      userId,
      dischargeSummary,
    );
  }
}
