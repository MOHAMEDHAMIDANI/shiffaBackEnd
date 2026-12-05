import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { PrescriptionService } from 'src/prescription/prescription.service';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { PharmacyRxCopyService } from './rx-copy.service';

class RxCopyNoteDto {
  @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsString() @MaxLength(500) lineNote?: string | null;
  @IsOptional() @IsBoolean() refused?: boolean;
}

/** The pharmacy's own copies of the prescriptions it worked on ("Ordonnances"). */
@ApiTags('Pharmacy · Prescriptions')
@ApiBearerAuth()
@RequireFeature('dispensing')
@Controller('pharmacy/rx-copies')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.DISPENSE_MEDICATION, P.MANAGE_PRESCRIPTIONS, P.PHARMACY_REPORTS)
export class PharmacyRxCopyController {
  constructor(
    private readonly service: PharmacyRxCopyService,
    private readonly prescriptions: PrescriptionService,
  ) {}

  @Get()
  list(
    @PharmacyCtx() ctx: PharmacyContext,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.list(ctx.clinicId, { status, search, page: Number(page), pageSize: Number(pageSize) });
  }

  @Get(':id')
  get(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(ctx.clinicId, id);
  }

  /**
   * The prescription itself (PDF) for a Shiffa prescription this pharmacy holds a copy of.
   * Access = the copy belongs to this pharmacy (the patient brought it here); paper
   * prescriptions have no PDF.
   */
  @Get(':id/prescription.pdf')
  async prescriptionPdf(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const copy = await this.service.get(ctx.clinicId, id);
    if (!copy.prescriptionId) throw new NotFoundException('No PDF for a paper prescription');
    const buffer = await this.prescriptions.generatePdf(copy.prescriptionId);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="ordonnance-${copy.prescriptionNumber ?? copy.prescriptionId}.pdf"`,
      'Content-Length': String(buffer.length),
      'Cache-Control': 'private, no-store',
    });
    res.end(buffer);
  }

  @Patch(':id')
  @PharmacyPermission(P.DISPENSE_MEDICATION, P.MANAGE_PRESCRIPTIONS)
  annotate(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RxCopyNoteDto) {
    return this.service.annotate(ctx.clinicId, id, ctx.userId, dto);
  }
}
