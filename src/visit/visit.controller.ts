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
} from '@nestjs/common';
import { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VisitService } from './visit.service';
import { VisitLetterPdfService } from './services/visit-letter-pdf.service';
import { VisitReportPdfService } from './services/visit-report-pdf.service';
import {
  CreateVisitDto,
  CreateVisitLetterDto,
  UpdateVisitDto,
  VisitFilterDto,
} from './dto/visit.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { GetUserClinicId, GetUserId } from 'src/common/decorators';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';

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
  ) {}

  @Post()
  create(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateVisitDto,
  ) {
    return this.visitService.create(clinicId, userId, dto);
  }

  @Get()
  findAll(
    @GetUserClinicId() clinicId: string,
    @Query() filter: VisitFilterDto,
  ) {
    return this.visitService.findAll(clinicId, filter);
  }

  @Get('patient/:patientId')
  getByPatient(
    @GetUserClinicId() clinicId: string,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    return this.visitService.getVisitsByPatient(clinicId, patientId);
  }

  @Get(':id')
  findOne(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.visitService.findOne(clinicId, id);
  }

  @Patch(':id')
  update(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVisitDto,
  ) {
    return this.visitService.update(clinicId, id, userId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.visitService.remove(clinicId, id);
  }

  @Post(':id/letter')
  createLetter(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) visitId: string,
    @Body() dto: CreateVisitLetterDto,
  ) {
    return this.visitService.createLetter(clinicId, visitId, userId, dto);
  }

  @Get(':id/letters')
  getLetters(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) visitId: string,
  ) {
    return this.visitService.getLettersByVisit(clinicId, visitId);
  }

  @Get('letter/:letterId')
  getLetterById(@Param('letterId', ParseUUIDPipe) letterId: string) {
    return this.visitService.getLetterById(letterId);
  }

  @Put('letter/:letterId')
  updateLetter(
    @Param('letterId', ParseUUIDPipe) letterId: string,
    @Body() dto: Partial<CreateVisitLetterDto>,
  ) {
    return this.visitService.updateLetter(letterId, dto);
  }

  @Delete('letter/:letterId')
  async deleteLetter(@Param('letterId', ParseUUIDPipe) letterId: string) {
    await this.visitService.deleteLetter(letterId);
    return { success: true };
  }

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


