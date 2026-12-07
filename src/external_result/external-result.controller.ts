import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { ActingPatient, ActingPatientAware, ActingPatientContext } from 'src/patient/acting-patient';
import { ExternalResultService, MAX_FILE_BYTES } from './external-result.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const uuid = new ParseUUIDPipe();
const UPLOAD = { limits: { fileSize: MAX_FILE_BYTES, files: 10 } };

class DepositDto {
  /** Optional: lets the same facility correct its deposit within 24 h. */
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsString() @MaxLength(200) facilityName: string;
  @IsOptional() @IsString() @MaxLength(60) wilaya?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

class PatientDepositDto {
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

/**
 * Public result deposit for paper orders (token = the "Déposer le résultat" QR printed on the
 * paper order; random, never the accession number). Rate limited per IP and per order; the
 * result is shown to the doctor and the patient as "external, not verified".
 */
@Controller('public/result-deposit')
export class PublicResultDepositController {
  constructor(private readonly svc: ExternalResultService) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get(':token')
  summary(@Param('token') token: string) {
    return this.svc.publicSummary(token);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 600000 } })
  @Post(':token')
  @UseInterceptors(FilesInterceptor('files', 10, UPLOAD))
  deposit(@Param('token') token: string, @Body() dto: DepositDto, @UploadedFiles() files: any[], @Req() req: any) {
    return this.svc.deposit(token, dto, files ?? [], req.ip);
  }
}

/** Signed-in readers: prescriber / clinic, and the patient (or family). */
@Controller('external-results')
@UseGuards(AuthGuard)
@AuthorizedInHandler('ExternalResultService: canAccessOrder / prescriber or canClinicalPatient')
export class ExternalResultController {
  constructor(private readonly svc: ExternalResultService) {}

  @Get('orders/:orderId')
  list(@Param('orderId', uuid) orderId: string, @Req() req: any) {
    return this.svc.listForReader(req.user, orderId);
  }

  @Post('orders/:orderId/:submissionId/review')
  review(@Param('orderId', uuid) orderId: string, @Param('submissionId', uuid) id: string, @Req() req: any) {
    return this.svc.review(req.user, orderId, id);
  }

  @Get('my/:orderId')
  @ActingPatientAware('VIEW')
  async mine(@ActingPatient() acting: ActingPatientContext, @Param('orderId', uuid) orderId: string, @Req() req: any) {
    if (!acting?.patientId) throw new ForbiddenException('No patient profile');
    return this.svc.listForReader(req.user, orderId);
  }

  @Throttle({ default: { limit: 10, ttl: 600000 } })
  @Post('my/:orderId')
  @ActingPatientAware('MANAGE')
  @UseInterceptors(FilesInterceptor('files', 10, UPLOAD))
  async add(
    @ActingPatient() acting: ActingPatientContext,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: PatientDepositDto,
    @UploadedFiles() files: any[],
    @Req() req: any,
  ) {
    if (!acting?.patientId) throw new ForbiddenException('No patient profile');
    return this.svc.patientDeposit(acting.patientId, req.user.sub, orderId, files ?? [], dto.note);
  }
}
