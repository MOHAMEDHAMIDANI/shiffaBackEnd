import { Body, Controller, Delete, ForbiddenException, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { IsArray, IsIn, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { ActingPatient, ActingPatientAware, ActingPatientContext } from 'src/patient/acting-patient';
import { PatientAccess, PatientAccessGuard } from 'src/patient/patient-access.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { role_type } from 'src/common/enum/all.enum';
import { SpecialtyPresetService } from './specialty-preset.service';
import { SpecialtyRecordService } from './specialty-record.service';
import { SpecialtyRecordPdfService } from './specialty-record-pdf.service';
import { EPISODE_KINDS, RECORD_TYPES } from './record-types';

const uuid = new ParseUUIDPipe();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const RECORD_KEYS = RECORD_TYPES.map((r) => r.key);
const EPISODE_KEYS = EPISODE_KINDS.map((e) => e.key);

class CreateRecordDto {
  @IsIn(RECORD_KEYS) recordType: string;
  @IsObject() data: Record<string, any>;
  @IsOptional() @Matches(DAY) recordedOn?: string;
  @IsOptional() @IsUUID() episodeId?: string;
  @IsOptional() @IsUUID() visitId?: string;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) attachments?: string[];
  /** Pictures of the 3D charts, per chart field (checked by the service). */
  @IsOptional() @IsObject() chartImages?: Record<string, string>;
}
const DIARY_KEYS = RECORD_TYPES.filter((r) => r.patientDiary).map((r) => r.key);
class DiaryEntryDto {
  @IsIn(DIARY_KEYS) recordType: string;
  @IsObject() data: Record<string, any>;
  @IsOptional() @Matches(DAY) recordedOn?: string;
}
class UpdateDiaryEntryDto {
  @IsOptional() @IsObject() data?: Record<string, any>;
  @IsOptional() @Matches(DAY) recordedOn?: string;
}
class UpdateRecordDto {
  @IsOptional() @IsObject() data?: Record<string, any>;
  @IsOptional() @Matches(DAY) recordedOn?: string;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) attachments?: string[];
  @IsOptional() @IsObject() chartImages?: Record<string, string>;
}
class PreviewDto {
  @IsIn(RECORD_KEYS) recordType: string;
  @IsOptional() @IsObject() data?: Record<string, any>;
  @IsOptional() @Matches(DAY) recordedOn?: string;
  @IsOptional() @IsUUID() episodeId?: string;
}
class CreateEpisodeDto {
  @IsIn(EPISODE_KEYS) kind: string;
  @IsObject() data: Record<string, any>;
  @IsOptional() @Matches(DAY) startedOn?: string;
}
class UpdateEpisodeDto {
  @IsObject() data: Record<string, any>;
}
class CloseEpisodeDto {
  @IsString() @MaxLength(20) status: string;
  @IsOptional() @Matches(DAY) endedOn?: string;
}
class PresetQuery {
  @IsString() @MaxLength(40) recordType: string;
}
class CreatePresetDto {
  @IsString() @MaxLength(40) recordType: string;
  @IsString() @MaxLength(80) @Matches(/\S/) name: string;
  @IsObject() data: Record<string, any>;
}
class LangQuery {
  @IsOptional() @IsIn(['fr', 'en', 'ar']) lang?: 'fr' | 'en' | 'ar';
}
class ModuleQuery {
  @IsOptional() @IsString() @MaxLength(30) module?: string;
}

/**
 * Specialty records: one API for every specialty module (pregnancy,
 * cardiology, ophthalmology…). What a record contains is described by its
 * record type (src/specialty/records/record-types).
 */
@Controller('specialty')
@UseGuards(AuthGuard)
export class SpecialtyRecordController {
  constructor(
    private readonly svc: SpecialtyRecordService,
    private readonly pdf: SpecialtyRecordPdfService,
    private readonly presets: SpecialtyPresetService,
  ) {}

  // ─── The doctor's favorites (own ones only) ─────────────────────────────
  @Get('presets')
  @UseGuards(RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  listPresets(@Req() req: any, @Query() q: PresetQuery) {
    return this.presets.list(req.user.sub ?? req.user.id, q.recordType);
  }

  @Post('presets')
  @UseGuards(RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  createPreset(@Req() req: any, @Body() dto: CreatePresetDto) {
    return this.presets.create(req.user.sub ?? req.user.id, dto);
  }

  @Delete('presets/:id')
  @UseGuards(RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  removePreset(@Req() req: any, @Param('id', uuid) id: string) {
    return this.presets.remove(req.user.sub ?? req.user.id, id);
  }

  private async sendPdf(res: Response, input: Awaited<ReturnType<SpecialtyRecordService['printInput']>>) {
    const buf = await this.pdf.generate(input);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${input.def.key.toLowerCase()}-${input.recordedOn}.pdf"`,
      'Content-Length': buf.length,
    });
    res.end(buf);
  }

  /** Record types and episode kinds (fields, sections, charts) for the generic UI. */
  @Get('record-types')
  @Public() // static form definitions, no patient data (like GET /specialty/catalog)
  definitions() {
    return this.svc.definitions();
  }

  // ─── Patient / family (read; diaries written) ──────────────────────────────
  @Get('me/records')
  @ActingPatientAware('VIEW')
  mine(@ActingPatient() acting: ActingPatientContext, @Query() q: ModuleQuery) {
    if (!acting?.patientId) throw new ForbiddenException('No health profile');
    return this.svc.overview(acting.patientId, q.module);
  }

  /** PDF of a document record (glasses prescription, audiogram) for the patient. */
  @Get('me/records/:id/pdf')
  @ActingPatientAware('VIEW')
  async minePdf(@ActingPatient() acting: ActingPatientContext, @Param('id', uuid) id: string, @Res() res: Response) {
    if (!acting?.patientId) throw new ForbiddenException('No health profile');
    return this.sendPdf(res, await this.svc.printInput(acting.patientId, id, { patientView: true }));
  }

  /** Diaries (seizures, headaches, blood glucose) the patient keeps for their doctor. */
  @Post('me/diary')
  @ActingPatientAware('MANAGE')
  addDiary(@ActingPatient() acting: ActingPatientContext, @Req() req: any, @Body() dto: DiaryEntryDto) {
    if (!acting?.patientId) throw new ForbiddenException('No health profile');
    return this.svc.createDiaryEntry(acting.patientId, req.user.sub ?? req.user.id, dto);
  }

  @Patch('me/diary/:id')
  @ActingPatientAware('MANAGE')
  editDiary(@ActingPatient() acting: ActingPatientContext, @Param('id', uuid) id: string, @Body() dto: UpdateDiaryEntryDto) {
    if (!acting?.patientId) throw new ForbiddenException('No health profile');
    return this.svc.updateDiaryEntry(acting.patientId, id, dto);
  }

  @Delete('me/diary/:id')
  @ActingPatientAware('MANAGE')
  removeDiary(@ActingPatient() acting: ActingPatientContext, @Param('id', uuid) id: string) {
    if (!acting?.patientId) throw new ForbiddenException('No health profile');
    return this.svc.deleteDiaryEntry(acting.patientId, id);
  }

  // ─── Doctor ────────────────────────────────────────────────────────────────
  @Get('patients/:patientId/records')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async overview(@Param('patientId', uuid) patientId: string, @Req() req: any, @Query() q: ModuleQuery) {
    await this.svc.assertCanRead(req.user, patientId);
    return this.svc.overview(patientId, q.module, await this.svc.readerModules(req.user));
  }

  @Post('patients/:patientId/records/preview')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async preview(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: PreviewDto) {
    await this.svc.assertCanRead(req.user, patientId);
    return this.svc.preview(patientId, dto.recordType, dto);
  }

  @Post('patients/:patientId/records')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async create(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: CreateRecordDto) {
    return this.svc.createRecord(patientId, await this.svc.doctorActor(req.user, patientId), dto);
  }

  /** This visit's specialty records as text lines (the consultation note's "specialty follow-up" paragraph). */
  @Get('patients/:patientId/visits/:visitId/summary')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async visitSummary(@Param('patientId', uuid) patientId: string, @Param('visitId', uuid) visitId: string, @Req() req: any, @Query() q: LangQuery) {
    await this.svc.assertCanRead(req.user, patientId);
    return this.svc.printableForVisit(visitId, q.lang ?? 'fr', patientId);
  }

  @Get('patients/:patientId/records/:id/pdf')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async recordPdf(@Param('patientId', uuid) patientId: string, @Param('id', uuid) id: string, @Req() req: any, @Res() res: Response) {
    await this.svc.assertCanRead(req.user, patientId);
    return this.sendPdf(res, await this.svc.printInput(patientId, id, { patientView: false, readerModules: await this.svc.readerModules(req.user) }));
  }

  @Patch('patients/:patientId/records/:id')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async update(@Param('patientId', uuid) patientId: string, @Param('id', uuid) id: string, @Req() req: any, @Body() dto: UpdateRecordDto) {
    return this.svc.updateRecord(patientId, id, await this.svc.doctorActor(req.user, patientId), dto);
  }

  @Delete('patients/:patientId/records/:id')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async remove(@Param('patientId', uuid) patientId: string, @Param('id', uuid) id: string, @Req() req: any) {
    return this.svc.deleteRecord(patientId, id, await this.svc.doctorActor(req.user, patientId));
  }

  @Post('patients/:patientId/episodes')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createEpisode(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: CreateEpisodeDto) {
    return this.svc.createEpisode(patientId, await this.svc.doctorActor(req.user, patientId), dto);
  }

  @Patch('patients/:patientId/episodes/:id')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updateEpisode(@Param('patientId', uuid) patientId: string, @Param('id', uuid) id: string, @Req() req: any, @Body() dto: UpdateEpisodeDto) {
    return this.svc.updateEpisode(patientId, id, await this.svc.doctorActor(req.user, patientId), dto);
  }

  @Post('patients/:patientId/episodes/:id/close')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async closeEpisode(@Param('patientId', uuid) patientId: string, @Param('id', uuid) id: string, @Req() req: any, @Body() dto: CloseEpisodeDto) {
    return this.svc.closeEpisode(patientId, id, await this.svc.doctorActor(req.user, patientId), dto);
  }
}
