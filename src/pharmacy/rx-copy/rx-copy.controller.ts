import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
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
  constructor(private readonly service: PharmacyRxCopyService) {}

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

  @Patch(':id')
  @PharmacyPermission(P.DISPENSE_MEDICATION, P.MANAGE_PRESCRIPTIONS)
  annotate(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RxCopyNoteDto) {
    return this.service.annotate(ctx.clinicId, id, ctx.userId, dto);
  }
}
