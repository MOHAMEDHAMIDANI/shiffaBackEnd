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
} from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { Observable } from 'rxjs';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InpatientService } from './inpatient.service';
import {
  AdmitPatientDto,
  UpdateInpatientDto,
  AddDailyNoteDto,
} from './dto/inpatient.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { GetUserClinicId, GetUserId } from 'src/common/decorators';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';

@ApiTags('Inpatient')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@RequireFeature('inpatient')
@Controller('inpatient')
export class InpatientController {
  constructor(private readonly inpatientService: InpatientService) {}

  @Scope({ kind: 'clinic', in: 'context' })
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
  findAll(
    @GetUserClinicId() clinicId: string,
    @Query('patientId') patientId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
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
  findOne(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.inpatientService.findOne(clinicId, id);
  }

  @Scope({ kind: 'clinic', in: 'context' })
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
