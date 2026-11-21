import { Controller, Get, Param, Res, NotFoundException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from 'src/common/decorators/public.decorator';
import { VisitService } from './visit.service';
import { VisitLetterPdfService } from './services/visit-letter-pdf.service';
import { VisitReportPdfService } from './services/visit-report-pdf.service';

@ApiTags('Public Verification')
@Controller('verify')
export class VisitVerifyController {
  constructor(
    private readonly visitService: VisitService,
    private readonly visitLetterPdfService: VisitLetterPdfService,
    private readonly visitReportPdfService: VisitReportPdfService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('public/report/:id')
  @ApiOperation({
    summary: 'Public digital verification of a consultation report by ID',
  })
  async verifyReport(@Param('id') id: string) {
    return this.visitService.verifyReportPublic(id);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Get('public/report/:id/pdf')
  @ApiOperation({
    summary: 'Public PDF download/stream of a consultation report by ID',
  })
  async getPublicReportPdf(
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if (!isUuid) throw new NotFoundException('Consultation report not found');

    const reportData = await this.visitService.getVisitReportData('', id);
    const pdfBuffer = await this.visitReportPdfService.generatePdf(reportData);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="rapport-consultation-${id}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('public/letter/:token')
  @ApiOperation({
    summary:
      'Public digital verification of a medical certificate or letter by token or ID',
  })
  async verifyLetter(@Param('token') token: string) {
    return this.visitService.verifyLetterPublic(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Get('public/letter/:token/pdf')
  @ApiOperation({
    summary:
      'Public PDF download/stream of a medical certificate or letter by token or ID',
  })
  async getPublicLetterPdf(
    @Param('token') token: string,
    @Res() res: Response,
  ) {
    const letter = await this.visitService.getLetterById(token);
    const pdfBuffer = await this.visitLetterPdfService.generatePdf(letter);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="document-${letter.qrToken || letter.id}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }
}
