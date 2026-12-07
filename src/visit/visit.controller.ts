import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  Res,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Req,
} from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';
import { Request, Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VisitService } from './visit.service';
import { VisitLetterPdfService } from './services/visit-letter-pdf.service';
import { VisitReportPdfService } from './services/visit-report-pdf.service';
import {
  CreateVisitDto,
  CreateVisitLetterDto,
  UpdateVisitDto,
  VisitFilterDto,
  LetterPreviewDto,
  ReportPreviewDto,
} from './dto/visit.dto';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { GetUserClinicId, GetUserId } from 'src/common/decorators';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientAccessGuard, PatientAccess } from 'src/patient/patient-access.guard';

@ApiTags('Visits')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@RequireFeature('medical_records')
@Controller(['visits', 'visit'])
export class VisitController {
  constructor(
    private readonly visitService: VisitService,
    private readonly visitLetterPdfService: VisitLetterPdfService,
    private readonly visitReportPdfService: VisitReportPdfService,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
    private readonly patientAccessService: PatientAccessService,
  ) {}

  // --- Live previews & digital signatures ---------------------------------

  /** Live PDF preview of a letter being written. Nothing is saved. */
  @Scope({ kind: 'clinic', in: 'context' })
  @AuthorizedInHandler('canClinicalPatient on the letter patient')
  @Post('letter/preview')
  async previewLetter(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Req() req: Request,
    @Body() dto: LetterPreviewDto,
    @Res() res: Response,
  ) {
    const letter = await this.visitService.buildLetterPreview(clinicId, userId, dto);
    if (!(await this.patientAccessService.canClinicalPatient(req.user as any, letter.patientId))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    const pdf = await this.visitLetterPdfService.generatePdf(letter, {
      printConfig: dto.printConfig,
    });
    this.sendPdf(res, pdf, 'apercu-document.pdf');
  }

  /** Digitally sign a letter / certificate (issuing doctor only). */
  @AuthorizedInHandler('VisitService.signLetter: issuing doctor only')
  @Patch('letter/:letterId/sign')
  signLetter(
    @GetUserId() userId: string,
    @Param('letterId', ParseUUIDPipe) letterId: string,
  ) {
    return this.visitService.signLetter(letterId, userId);
  }

  private sendPdf(res: Response, pdf: Buffer, filename: string) {
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': pdf.length,
      'Cache-Control': 'no-store',
    });
    res.end(pdf);
  }

  @Get('my-letters')
  @ActingPatientAware('VIEW')
  async getMyLetters(
    @ActingPatientId() actingPatientId: string | undefined,
    @GetUserId() userId: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') clinicId?: string,
  ) {
    if (!userId) return [];
    const patient = await this.patientRepo.findOne({
      where: actingPatientId ? { id: actingPatientId } : { userId },
      select: ['id'],
    });
    if (!patient) return [];
    return this.visitService.getLettersByPatient(
      clinicId,
      patient.id,
      branchId,
    );
  }

  /** Patient portal: returns completed visits for this patient at a given branch */
  @Get('my-visits')
  @ActingPatientAware('VIEW')
  async getMyVisits(
    @ActingPatientId() actingPatientId: string | undefined,
    @GetUserId() userId: string,
    @Query('branchId') branchId?: string,
  ) {
    if (!userId) return [];
    const patient = await this.patientRepo.findOne({
      where: actingPatientId ? { id: actingPatientId } : { userId },
      select: ['id'],
    });
    if (!patient) return [];
    return this.visitService.getVisitsForPatientPortal(patient.id, branchId);
  }

  /** Patient portal: returns consultation report PDF for a completed visit belonging to this patient */
  @Get('my-visits/:id/pdf')
  @ActingPatientAware('VIEW')
  async getMyVisitReportPdf(
    @ActingPatientId() actingPatientId: string | undefined,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    if (!userId) throw new BadRequestException('User ID required');
    const patient = await this.patientRepo.findOne({
      where: actingPatientId ? { id: actingPatientId } : { userId },
      select: ['id'],
    });
    if (!patient) throw new NotFoundException('Patient record not found');

    const reportData = await this.visitService.getVisitReportData('', id);
    if (!reportData?.visit) throw new NotFoundException('Visit not found');

    if (reportData.visit.patientId !== patient.id) {
      throw new ForbiddenException('You are not authorized to view this consultation report');
    }

    const pdfBuffer = await this.visitReportPdfService.generatePdf(reportData);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="rapport-consultation-${id}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'body', paramName: 'patientId' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Post()
  create(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateVisitDto,
  ) {
    return this.visitService.create(clinicId, userId, dto);
  }

  @Scope({ kind: 'clinic', in: 'context' })
  @AuthorizedInHandler('canReadPatient when filtered by patient, else clinic filter')
  @Get()
  async findAll(
    @GetUserClinicId() clinicId: string,
    @Query() filter: VisitFilterDto,
    @Req() req: Request,
  ) {
    // A patient's history is not filtered by clinic (doctor / branch views): the caller
    // must be allowed to read that patient.
    if (filter?.patientId && !(await this.patientAccessService.canReadPatient(req.user as any, filter.patientId))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    return this.visitService.findAll(clinicId, filter);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Get('patient/:patientId')
  getByPatient(
    @GetUserClinicId() clinicId: string,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    return this.visitService.getVisitsByPatient(clinicId, patientId);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Get(':id')
  findOne(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.visitService.findOne(clinicId, id);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Patch(':id')
  update(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVisitDto,
  ) {
    return this.visitService.update(clinicId, id, userId, dto);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('manage', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.visitService.remove(clinicId, id);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Post(':id/letter')
  createLetter(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) visitId: string,
    @Body() dto: CreateVisitLetterDto,
  ) {
    return this.visitService.createLetter(clinicId, visitId, userId, dto);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Get(':id/letters')
  getLetters(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) visitId: string,
  ) {
    return this.visitService.getLettersByVisit(clinicId, visitId);
  }

  @Scope({ kind: 'patient_letter', key: 'letterId' })
  @Get('letter/:letterId')
  getLetterById(@Param('letterId', ParseUUIDPipe) letterId: string) {
    return this.visitService.getLetterById(letterId);
  }

  @Scope({ kind: 'patient_letter', key: 'letterId', patient: 'clinical' })
  @Put('letter/:letterId')
  updateLetter(
    @Param('letterId', ParseUUIDPipe) letterId: string,
    @Body() dto: Partial<CreateVisitLetterDto>,
  ) {
    return this.visitService.updateLetter(letterId, dto);
  }

  @Scope({ kind: 'patient_letter', key: 'letterId', patient: 'clinical' })
  @Delete('letter/:letterId')
  async deleteLetter(@Param('letterId', ParseUUIDPipe) letterId: string) {
    await this.visitService.deleteLetter(letterId);
    return { success: true };
  }

  /** Create a letter directly for a patient (no visit context required) */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'body', paramName: 'patientId' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Post('patient-letter')
  createStandaloneLetter(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateVisitLetterDto,
  ) {
    return this.visitService.createStandaloneLetter(clinicId, userId, dto);
  }

  /** All letters for a patient (from all visits + standalone) */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Get('patient/:patientId/letters')
  getLettersByPatient(
    @GetUserClinicId() clinicId: string,
    @Query('clinicId') queryClinicId: string,
    @Query('branchId') branchId: string,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    return this.visitService.getLettersByPatient(
      queryClinicId || clinicId,
      patientId,
      branchId,
    );
  }

  /** Live PDF preview of the consultation report with unsaved edits. */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Post(':id/report/preview')
  async previewReport(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReportPreviewDto,
    @Res() res: Response,
  ) {
    const data = await this.visitService.buildReportPreview(clinicId, id, dto);
    const pdf = await this.visitReportPdfService.generatePdf(data, undefined, {
      printConfig: dto.printConfig,
    });
    this.sendPdf(res, pdf, `apercu-rapport-${id}.pdf`);
  }

  /** Digitally sign the consultation report (visit doctor only). */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Patch(':id/sign-report')
  signReport(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.visitService.signReport(clinicId, id, userId);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id', via: 'visit' })
  @Scope({ kind: 'clinic', in: 'context' })
  @Get(':id/pdf')
  async getVisitReportPdf(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const reportData = await this.visitService.getVisitReportData(clinicId, id);
    const pdfBuffer = await this.visitReportPdfService.generatePdf(reportData);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="rapport-consultation-${id}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }

  @Scope({ kind: 'patient_letter', key: 'letterId' })
  @Get('letter/:letterId/pdf')
  async getLetterPdf(
    @Param('letterId', ParseUUIDPipe) letterId: string,
    @Res() res: Response,
  ) {
    const letter = await this.visitService.getLetterById(letterId);
    const pdfBuffer = await this.visitLetterPdfService.generatePdf(letter);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="document-${letterId}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }
}
