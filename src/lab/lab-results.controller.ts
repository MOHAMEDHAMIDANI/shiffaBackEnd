import { Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { LabExtrasService } from './lab-extras.service';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { ActingPatient, ActingPatientAware, ActingPatientContext } from 'src/patient/acting-patient';
import { LabReportService } from './lab-report.service';
import { LabCatalogService } from './lab-catalog.service';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { role_type, ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';
import { LabReportPdfService } from './lab-report-pdf.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const uuid = new ParseUUIDPipe();

class HomeVisitRequestDto {
  @IsUUID() clinicId: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsString() @MaxLength(500) address: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(60) wilaya?: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) preferredDate: string;
  @IsOptional() @IsIn(['MORNING', 'AFTERNOON']) preferredSlot?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsUUID() prescriptionDocumentId?: string;
}

function sendPdf(res: Response, buffer: Buffer, fileName: string) {
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename="${fileName}"`,
    'Content-Length': buffer.length,
    'Cache-Control': 'private, no-store',
  });
  res.end(buffer);
}

/**
 * Lab results outside the lab portal:
 *  - patients (and the family members acting for them): their requests,
 *    signed reports, PDF and trends;
 *  - doctors / clinics allowed to read the order: the signed report and PDF,
 *    and the acknowledgement of critical values.
 */
@Controller('lab-results')
@UseGuards(AuthGuard)
@AuthorizedInHandler('LabReportsService.assertCanRead / reportForReader / ackCritical check the order, home sampling is public lab info')
export class LabResultsController {
  constructor(
    private readonly reports: LabReportService,
    private readonly pdf: LabReportPdfService,
    private readonly extras: LabExtrasService,
    private readonly catalog: LabCatalogService,
  ) {}

  /**
   * Shared test catalog for prescribers (doctor order modal): codes and names only, no
   * prices. Ordering by catalog code lets the receiving lab map the request exactly.
   */
  @Get('catalog')
  @UseGuards(RolesGuard)
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  async prescriberCatalog() {
    const { tests, panels } = await this.catalog.master();
    return [
      ...panels.map((p: any) => ({
        kind: 'PANEL', code: p.code, nameFr: p.nameFr, nameEn: p.nameEn, nameAr: p.nameAr,
        section: p.section, synonyms: p.synonyms ?? [], testCodes: p.testCodes ?? [],
      })),
      ...tests
        .filter((t: any) => t.resultType !== 'CALCULATED')
        .map((t: any) => ({
          kind: 'TEST', code: t.code, nameFr: t.nameFr, nameEn: t.nameEn, nameAr: t.nameAr,
          section: t.section, synonyms: t.synonyms ?? [], fasting: !!t.fasting,
        })),
    ];
  }

  private patientOf(acting?: ActingPatientContext): string {
    if (!acting?.patientId) throw new ForbiddenException('No patient profile');
    return acting.patientId;
  }

  // ─── Patient (my results) ──────────────────────────────────────────────────
  @Get('my/requests')
  @ActingPatientAware('VIEW')
  myRequests(@ActingPatient() acting: ActingPatientContext, @Query('clinicId') clinicId?: string) {
    const lab = clinicId && /^[0-9a-f-]{36}$/i.test(clinicId) ? clinicId : undefined;
    return this.reports.patientRequests(this.patientOf(acting), lab);
  }

  @Get('my/tests')
  @ActingPatientAware('VIEW')
  myTests(@ActingPatient() acting: ActingPatientContext) {
    return this.reports.trendableTests(this.patientOf(acting));
  }

  @Get('my/trend/:code')
  @ActingPatientAware('VIEW')
  myTrend(@ActingPatient() acting: ActingPatientContext, @Param('code') code: string) {
    return this.reports.trend(this.patientOf(acting), code);
  }

  // ─── Home sampling ─────────────────────────────────────────────────────────
  /** Whether a lab takes samples at home (shown on its page in My clinics). */
  @Get('labs/:clinicId/home-sampling')
  homeSampling(@Param('clinicId', uuid) clinicId: string) {
    return this.extras.homeSamplingStatus(clinicId);
  }

  @Get('my/home-visits')
  @ActingPatientAware('VIEW')
  myHomeVisits(@ActingPatient() acting: ActingPatientContext) {
    return this.extras.myHomeVisits(this.patientOf(acting));
  }

  @Post('my/home-visits')
  @ActingPatientAware('MANAGE')
  requestHomeVisit(@ActingPatient() acting: ActingPatientContext, @Body() dto: HomeVisitRequestDto, @Req() req: any) {
    return this.extras.requestHomeVisit(this.patientOf(acting), req.user.sub, dto);
  }

  @Post('my/home-visits/:id/cancel')
  @ActingPatientAware('MANAGE')
  cancelHomeVisit(@ActingPatient() acting: ActingPatientContext, @Param('id', uuid) id: string) {
    return this.extras.cancelMyHomeVisit(this.patientOf(acting), id);
  }

  @Get('my/:orderId')
  @ActingPatientAware('VIEW')
  myReport(@ActingPatient() acting: ActingPatientContext, @Param('orderId', uuid) orderId: string) {
    return this.reports.patientReport(this.patientOf(acting), orderId);
  }

  @Get('my/:orderId/pdf')
  @ActingPatientAware('VIEW')
  async myPdf(@ActingPatient() acting: ActingPatientContext, @Param('orderId', uuid) orderId: string, @Res() res: Response) {
    await this.reports.assertPatientOrder(this.patientOf(acting), orderId);
    const { buffer, fileName } = await this.pdf.generate(orderId);
    sendPdf(res, buffer, fileName);
  }

  // ─── Doctor / clinic ───────────────────────────────────────────────────────
  @Get('orders/:orderId')
  forReader(@Param('orderId', uuid) orderId: string, @Req() req: any) {
    return this.reports.reportForReader(req.user, orderId);
  }

  @Get('orders/:orderId/pdf')
  async readerPdf(@Param('orderId', uuid) orderId: string, @Req() req: any, @Res() res: Response) {
    await this.reports.assertCanRead(req.user, orderId);
    const { buffer, fileName } = await this.pdf.generate(orderId);
    sendPdf(res, buffer, fileName);
  }

  @Post('orders/:orderId/critical-ack')
  ackCritical(@Param('orderId', uuid) orderId: string, @Req() req: any) {
    return this.reports.ackCritical(req.user, orderId);
  }
}

/** Public verification of a printed lab report (QR code), like radiology. */
@Controller('verify')
export class LabVerifyController {
  constructor(
    private readonly reports: LabReportService,
    private readonly pdf: LabReportPdfService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('public/lab/:token')
  verify(@Param('token') token: string) {
    return this.reports.verifyPublic(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Get('public/lab/:token/pdf')
  async pdfRoute(@Param('token') token: string, @Res() res: Response) {
    const orderId = await this.reports.reportIdForToken(token);
    const { buffer, fileName } = await this.pdf.generate(orderId);
    sendPdf(res, buffer, fileName);
  }
}
