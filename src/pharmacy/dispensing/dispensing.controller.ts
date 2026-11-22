import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { DispensingService } from './dispensing.service';
import { CreateExternalPrescriptionDto, DispenseDto, DispenseHistoryQueryDto, PatientSearchDto } from './dto/dispensing.dto';

/** Prescription dispensing — 4 intake channels, partial, substitution, register (plan step 07). */
@ApiTags('Pharmacy · Dispensing')
@ApiBearerAuth()
@RequireFeature('dispensing')
@Controller('pharmacy/dispensing')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.DISPENSE_MEDICATION)
export class DispensingController {
  constructor(private readonly service: DispensingService) {}

  /** Channel A: scanned QR / verification token. */
  @Get('rx/by-token/:token')
  byToken(@PharmacyCtx() ctx: PharmacyContext, @Param('token') token: string) {
    return this.service.byToken(ctx, token.trim());
  }

  /** Channel B: patient phone (+ optional birth year), rate-limited, every result logged. */
  @Get('patients/search')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  searchPatient(@PharmacyCtx() ctx: PharmacyContext, @Query() q: PatientSearchDto) {
    return this.service.searchPatient(ctx, q.phone, q.birthYear, q.name);
  }

  /** Re-open a prescription reached through A/B (or already dispensed here). */
  @Get('rx/:id')
  open(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.openPrescription(ctx, id);
  }

  /** Channel D: paper prescription from a prescriber outside Shiffa. */
  @Post('external')
  createExternal(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateExternalPrescriptionDto) {
    return this.service.createExternal(ctx, dto);
  }

  @Get('external/:id')
  external(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.openExternal(ctx, id);
  }

  @Post('dispense')
  dispense(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: DispenseDto) {
    return this.service.dispense(ctx, dto);
  }

  /** Ordonnancier (dispensing register). */
  @Get('history')
  @PharmacyPermission(P.DISPENSE_MEDICATION, P.PHARMACY_REPORTS)
  history(@PharmacyCtx() ctx: PharmacyContext, @Query() q: DispenseHistoryQueryDto) {
    return this.service.history(ctx, q);
  }

  @Get('history/:id')
  @PharmacyPermission(P.DISPENSE_MEDICATION, P.PHARMACY_REPORTS)
  dispenseDetail(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getDispense(ctx.clinicId, id);
  }

  /** Controlled-drug register (pharmacist / owner only, checked in the service). */
  @Get('psychotrope-register')
  psychotropes(@PharmacyCtx() ctx: PharmacyContext, @Query() q: DispenseHistoryQueryDto) {
    return this.service.psychotropeRegister(ctx, q);
  }
}
