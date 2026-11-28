import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength, Min } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { CashService } from './cash.service';
import { CashMovementType } from './entity/cash.entity';

class OpenSessionDto {
  @IsUUID() registerId: string;
  @IsNumber() @Min(0) openingFloat: number;
}
class CashMovementDto {
  @IsEnum(CashMovementType) type: CashMovementType;
  @IsNumber() @Min(0.01) amount: number;
  @IsString() @MaxLength(255) label: string;
}
class CloseSessionDto {
  @IsObject() countDetail: Record<string, number>;
  @IsOptional() @IsNumber() @Min(0) countedCash?: number;
  @IsOptional() @IsString() @MaxLength(255) varianceReason?: string;
}
class RegisterDto {
  @IsString() @MaxLength(60) name: string;
}
class UpdateRegisterDto {
  @IsOptional() @IsString() @MaxLength(60) name?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class SessionQueryDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

/** Cash register / caisse (plan step 05). */
@ApiTags('Pharmacy · Cash')
@ApiBearerAuth()
@Controller('pharmacy/cash')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_CASH)
@RequireFeature('pharmacy_cash')
export class CashController {
  constructor(private readonly cash: CashService) {}

  @Get('registers')
  @PharmacyPermission(P.PHARMACY_CASH, P.PHARMACY_POS)
  registers(@PharmacyCtx() ctx: PharmacyContext) {
    return this.cash.listRegisters(ctx);
  }

  @Post('registers')
  createRegister(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: RegisterDto) {
    return this.cash.createRegister(ctx, dto.name);
  }

  /** Rename or (de)activate a register — owner only. */
  @Patch('registers/:id')
  updateRegister(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRegisterDto) {
    return this.cash.updateRegister(ctx, id, dto);
  }

  /** The current user's open session (null when closed), used by the POS header. */
  @Get('sessions/current')
  @PharmacyPermission(P.PHARMACY_CASH, P.PHARMACY_POS)
  current(@PharmacyCtx() ctx: PharmacyContext) {
    return this.cash.current(ctx);
  }

  @Post('sessions/open')
  open(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: OpenSessionDto) {
    return this.cash.open(ctx, dto.registerId, dto.openingFloat);
  }

  @Post('sessions/:id/movements')
  movement(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CashMovementDto) {
    return this.cash.addManualMovement(ctx, id, dto.type, dto.amount, dto.label);
  }

  @Post('sessions/:id/close')
  close(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseSessionDto) {
    return this.cash.close(ctx, id, dto.countDetail, dto.countedCash, dto.varianceReason);
  }

  @Get('sessions')
  @PharmacyPermission(P.PHARMACY_CASH, P.PHARMACY_REPORTS)
  sessions(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SessionQueryDto) {
    return this.cash.list(ctx, q);
  }

  @Get('sessions/:id')
  @PharmacyPermission(P.PHARMACY_CASH, P.PHARMACY_REPORTS)
  session(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.cash.get(ctx, id);
  }

  @Get('sessions/:id/z-report')
  @PharmacyPermission(P.PHARMACY_CASH, P.PHARMACY_REPORTS)
  zReport(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.cash.zReport(ctx, id);
  }
}
