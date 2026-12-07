import { Body, Controller, Delete, ForbiddenException, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { ActingPatient, ActingPatientAware, ActingPatientContext } from 'src/patient/acting-patient';
import { BookletActor, BookletService } from './booklet.service';
import { BookletPdfService } from './booklet-pdf.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const uuid = new ParseUUIDPipe();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['immunization', 'growth', 'condition', 'screening'] as const;
type Kind = (typeof KINDS)[number];

class ImmunizationDto {
  @IsOptional() @IsUUID() vaccineId?: string;
  @IsOptional() @IsUUID() scheduleDoseId?: string;
  @IsOptional() @IsString() @MaxLength(160) label?: string;
  @Matches(DAY) administeredOn: string;
  @IsOptional() @IsString() @MaxLength(60) lotNumber?: string;
  @IsOptional() @IsString() @MaxLength(40) site?: string;
  @IsOptional() @IsUUID() documentId?: string;
  @IsOptional() @IsUUID() visitId?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class UpdateImmunizationDto {
  @IsOptional() @Matches(DAY) administeredOn?: string;
  @IsOptional() @IsString() @MaxLength(60) lotNumber?: string;
  @IsOptional() @IsUUID() documentId?: string;
  @IsOptional() @IsUUID() scheduleDoseId?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class GrowthDto {
  @Matches(DAY) measuredOn: string;
  @IsOptional() @IsNumber() @Min(0.3) @Max(400) weightKg?: number;
  @IsOptional() @IsNumber() @Min(20) @Max(260) heightCm?: number;
  @IsOptional() @IsNumber() @Min(20) @Max(80) headCm?: number;
  @IsOptional() @IsUUID() visitId?: string;
}
class ConditionDto {
  @IsIn(['CHRONIC', 'ALLERGY', 'ANTECEDENT_MEDICAL', 'ANTECEDENT_SURGICAL', 'FAMILY_HISTORY']) kind: string;
  @IsString() @MaxLength(200) label: string;
  @IsOptional() @IsString() @MaxLength(30) code?: string;
  @IsOptional() @IsString() @MaxLength(20) relative?: string;
  @IsOptional() @Matches(DAY) onsetDate?: string;
  @IsOptional() @IsIn(['ACTIVE', 'RESOLVED']) status?: string;
  @IsOptional() @IsIn(['MILD', 'MODERATE', 'SEVERE']) severity?: string;
  @IsOptional() @IsString() @MaxLength(500) reaction?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class UpdateConditionDto {
  @IsOptional() @IsString() @MaxLength(200) label?: string;
  @IsOptional() @IsString() @MaxLength(30) code?: string;
  @IsOptional() @IsString() @MaxLength(20) relative?: string;
  @IsOptional() @Matches(DAY) onsetDate?: string;
  @IsOptional() @IsIn(['ACTIVE', 'RESOLVED']) status?: string;
  @IsOptional() @IsIn(['MILD', 'MODERATE', 'SEVERE']) severity?: string;
  @IsOptional() @IsString() @MaxLength(500) reaction?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class ScreeningDto {
  @IsUUID() ruleId: string;
  @Matches(DAY) doneOn: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
class PregnancyDto {
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @Matches(DAY) lmpDate?: string;
  @IsOptional() @Matches(DAY) edd?: string;
  @IsOptional() @IsInt() @Min(0) @Max(30) gravida?: number;
  @IsOptional() @IsInt() @Min(0) @Max(30) para?: number;
  @IsOptional() @IsString() @MaxLength(1000) riskNote?: string;
  @IsOptional() @IsIn(['DELIVERED', 'ENDED']) status?: string;
  @IsOptional() @Matches(DAY) endedOn?: string;
  @IsOptional() @IsString() @MaxLength(20) outcome?: string;
}
class VitalsDto {
  @IsOptional() @IsNumber() @Min(30) @Max(45) temperature?: number;
  @IsOptional() @Matches(/^\d{2,3}\/\d{2,3}$/) bloodPressure?: string;
  @IsOptional() @IsInt() @Min(20) @Max(250) heartRate?: number;
  @IsOptional() @IsNumber() @Min(50) @Max(100) oxygenSaturation?: number;
  @IsOptional() @IsNumber() @Min(0.1) @Max(1000) bloodSugar?: number;
  @IsOptional() @IsNumber() @Min(0.3) @Max(400) weight?: number;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
class ShareDto {
  @IsOptional() @IsInt() @Min(1) @Max(168) hours?: number;
}
class StickerQuery {
  @IsOptional() @IsBoolean() regenerate?: boolean;
}

function sendPdf(res: Response, buf: Buffer, name: string) {
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Content-Length': buf.length, 'Cache-Control': 'private, no-store' });
  res.end(buf);
}

/**
 * Carnet de santé. `me/*` follows the family member chosen in the patient
 * portal (x-acting-patient-id): reading needs VIEW, writing MANAGE. Doctors
 * write verified entries under `patients/:patientId/*`.
 */
@Controller('booklet')
@UseGuards(AuthGuard)
@AuthorizedInHandler('BookletService: assertCanRead (canReadPatient) / doctorActor (canClinicalPatient), own booklet for my routes')
export class BookletController {
  constructor(
    private readonly booklet: BookletService,
    private readonly pdf: BookletPdfService,
  ) {}

  private me(acting: ActingPatientContext | undefined, userId: string): { patientId: string; actor: BookletActor } {
    if (!acting?.patientId) throw new ForbiddenException('No health profile');
    return { patientId: acting.patientId, actor: { userId, verified: false, source: acting.isSelf ? 'SELF' : 'FAMILY' } };
  }
  private kind(k: string): Kind {
    if (!(KINDS as readonly string[]).includes(k)) throw new ForbiddenException('Unknown entry type');
    return k as Kind;
  }

  // ─── Patient / family ──────────────────────────────────────────────────────
  @Get('me')
  @ActingPatientAware('VIEW')
  summary(@ActingPatient() acting: ActingPatientContext, @Req() req: any) {
    return this.booklet.summary(this.me(acting, req.user.sub).patientId);
  }
  @Get('me/pdf')
  @ActingPatientAware('VIEW')
  async summaryPdf(@ActingPatient() acting: ActingPatientContext, @Req() req: any, @Res() res: Response) {
    const s = await this.booklet.summary(this.me(acting, req.user.sub).patientId);
    sendPdf(res, await this.pdf.summary(s), 'carnet-de-sante.pdf');
  }
  @Post('me/immunizations')
  @ActingPatientAware('MANAGE')
  addImmunization(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Body() dto: ImmunizationDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.addImmunization(patientId, actor, dto);
  }
  @Patch('me/immunizations/:id')
  @ActingPatientAware('MANAGE')
  updateImmunization(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Param('id', uuid) id: string, @Body() dto: UpdateImmunizationDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.updateImmunization(patientId, id, actor, dto);
  }
  @Post('me/growth')
  @ActingPatientAware('MANAGE')
  addGrowth(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Body() dto: GrowthDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.addGrowth(patientId, actor, dto);
  }
  @Post('me/conditions')
  @ActingPatientAware('MANAGE')
  addCondition(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Body() dto: ConditionDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.addCondition(patientId, actor, dto);
  }
  @Patch('me/conditions/:id')
  @ActingPatientAware('MANAGE')
  updateCondition(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Param('id', uuid) id: string, @Body() dto: UpdateConditionDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.updateCondition(patientId, id, actor, dto);
  }
  @Post('me/screenings')
  @ActingPatientAware('MANAGE')
  addScreening(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Body() dto: ScreeningDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.addScreening(patientId, actor, dto);
  }
  @Post('me/pregnancy')
  @ActingPatientAware('MANAGE')
  pregnancy(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Body() dto: PregnancyDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.savePregnancy(patientId, actor, dto);
  }
  @Post('me/vitals')
  @ActingPatientAware('MANAGE')
  vitals(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Body() dto: VitalsDto) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.addVitals(patientId, actor, dto);
  }
  @Delete('me/:kind/:id')
  @ActingPatientAware('MANAGE')
  remove(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Param('kind') kind: string, @Param('id', uuid) id: string) {
    const { patientId, actor } = this.me(a, req.user.sub);
    return this.booklet.remove(patientId, this.kind(kind), id, actor);
  }
  @Post('me/share')
  @ActingPatientAware('MANAGE')
  share(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Body() dto: ShareDto) {
    return this.booklet.createShare(this.me(a, req.user.sub).patientId, req.user.sub, dto.hours ?? 1);
  }
  @Delete('me/share')
  @ActingPatientAware('MANAGE')
  revokeShares(@ActingPatient() a: ActingPatientContext, @Req() req: any) {
    return this.booklet.revokeShares(this.me(a, req.user.sub).patientId);
  }
  @Get('me/sticker')
  @ActingPatientAware('MANAGE')
  async coverSticker(@ActingPatient() a: ActingPatientContext, @Req() req: any, @Query() q: StickerQuery, @Res() res: Response) {
    const { patientId } = this.me(a, req.user.sub);
    const { token } = await this.booklet.sticker(patientId, req.user.sub, String(q.regenerate) === 'true');
    const s = await this.booklet.summary(patientId);
    sendPdf(res, await this.pdf.coverSticker(token, `${s.patient.lastName ?? ''} ${s.patient.firstName ?? ''}`), 'etiquette-carnet.pdf');
  }

  @Get('me/pages')
  @ActingPatientAware('VIEW')
  pages(@ActingPatient() a: ActingPatientContext, @Req() req: any) {
    return this.booklet.pages(this.me(a, req.user.sub).patientId);
  }
  @Throttle({ default: { limit: 20, ttl: 600000 } })
  @Post('me/pages')
  @ActingPatientAware('MANAGE')
  @UseInterceptors(FilesInterceptor('files', 15, { limits: { fileSize: 15 * 1024 * 1024, files: 15 } }))
  addPages(@ActingPatient() a: ActingPatientContext, @Req() req: any, @UploadedFiles() files: any[]) {
    return this.booklet.addPages(this.me(a, req.user.sub).patientId, req.user.sub, files ?? []);
  }

  // ─── Sticker scanned by a signed-in user ───────────────────────────────────
  @Get('sticker/:token')
  stickerScan(@Param('token') token: string, @Req() req: any) {
    return this.booklet.stickerScan(token, req.user);
  }

  // ─── Doctor ────────────────────────────────────────────────────────────────
  @Get('patients/:patientId')
  async forDoctor(@Param('patientId', uuid) patientId: string, @Req() req: any) {
    await this.booklet.assertCanRead(req.user, patientId);
    return this.booklet.summary(patientId);
  }
  @Post('patients/:patientId/immunizations')
  async docImmunization(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: ImmunizationDto) {
    return this.booklet.addImmunization(patientId, await this.booklet.doctorActor(req.user, patientId), dto);
  }
  @Post('patients/:patientId/growth')
  async docGrowth(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: GrowthDto) {
    return this.booklet.addGrowth(patientId, await this.booklet.doctorActor(req.user, patientId), dto);
  }
  @Post('patients/:patientId/conditions')
  async docCondition(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: ConditionDto) {
    return this.booklet.addCondition(patientId, await this.booklet.doctorActor(req.user, patientId), dto);
  }
  @Patch('patients/:patientId/conditions/:id')
  async docUpdateCondition(@Param('patientId', uuid) patientId: string, @Param('id', uuid) id: string, @Req() req: any, @Body() dto: UpdateConditionDto) {
    return this.booklet.updateCondition(patientId, id, await this.booklet.doctorActor(req.user, patientId), dto);
  }
  @Post('patients/:patientId/screenings')
  async docScreening(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: ScreeningDto) {
    return this.booklet.addScreening(patientId, await this.booklet.doctorActor(req.user, patientId), dto);
  }
  @Post('patients/:patientId/pregnancy')
  async docPregnancy(@Param('patientId', uuid) patientId: string, @Req() req: any, @Body() dto: PregnancyDto) {
    return this.booklet.savePregnancy(patientId, await this.booklet.doctorActor(req.user, patientId), dto);
  }
  @Post('patients/:patientId/confirm/:kind/:id')
  async docConfirm(@Param('patientId', uuid) patientId: string, @Param('kind') kind: string, @Param('id', uuid) id: string, @Req() req: any) {
    return this.booklet.confirm(patientId, this.kind(kind), id, await this.booklet.doctorActor(req.user, patientId));
  }
  @Delete('patients/:patientId/:kind/:id')
  async docRemove(@Param('patientId', uuid) patientId: string, @Param('kind') kind: string, @Param('id', uuid) id: string, @Req() req: any) {
    return this.booklet.remove(patientId, this.kind(kind), id, await this.booklet.doctorActor(req.user, patientId));
  }
  /** Sticker for the paper booklet, next to the vaccination the doctor just recorded. */
  @Get('patients/:patientId/immunizations/:id/sticker')
  async docSticker(@Param('patientId', uuid) patientId: string, @Param('id', uuid) id: string, @Req() req: any, @Res() res: Response) {
    await this.booklet.assertCanRead(req.user, patientId);
    const data = await this.booklet.immunizationForSticker(patientId, id);
    const { token } = await this.booklet.sticker(patientId, req.user.sub);
    sendPdf(res, await this.pdf.vaccineSticker(data, token), 'etiquette-vaccin.pdf');
  }
}

/** Public, read-only, time-limited view of a shared booklet. */
@Controller('public/booklet')
export class PublicBookletController {
  constructor(private readonly booklet: BookletService) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('share/:token')
  share(@Param('token') token: string) {
    return this.booklet.publicShare(token);
  }

  /** The QR sticker alone reveals nothing: it only says the booklet exists. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('sticker/:token')
  async sticker(@Param('token') token: string) {
    await this.booklet.patientOfSticker(token);
    return { exists: true };
  }
}
