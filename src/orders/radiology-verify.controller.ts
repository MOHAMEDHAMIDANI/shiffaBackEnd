import { Controller, Get, Param, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from 'src/common/decorators/public.decorator';
import { OrdersService } from './orders.service';
import { RadiologyReportPdfService } from './services/radiology-report-pdf.service';

/**
 * Public verification of a printed radiology report (QR code), like
 * /verify/public/letter and /verify/public/report. The token is a 128-bit
 * random value printed only on signed reports.
 */
@ApiTags('Public Verification')
@Controller('verify')
export class RadiologyVerifyController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly pdfService: RadiologyReportPdfService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('public/radiology/:token')
  @ApiOperation({ summary: 'Public verification of a radiology report (QR token)' })
  verify(@Param('token') token: string) {
    return this.ordersService.verifyRadiologyReportPublic(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Get('public/radiology/:token/pdf')
  @ApiOperation({ summary: 'Public PDF of a signed radiology report (QR token)' })
  async pdf(@Param('token') token: string, @Res() res: Response) {
    const { buffer, fileName } = await this.pdfService.generateForToken(token);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Content-Length': buffer.length,
      'Cache-Control': 'private, no-store',
    });
    res.end(buffer);
  }
}
