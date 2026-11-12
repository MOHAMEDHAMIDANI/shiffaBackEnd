import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsEnum, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { DeliveriesService } from './deliveries.service';
import { DeliveryFailureReason, DeliveryStatus } from './delivery-state';

class AssignDeliveryDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) courierName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) courierPhone?: string;
}

class DeliveryStatusDto {
  @ApiProperty({ enum: [DeliveryStatus.PICKED_UP, DeliveryStatus.EN_ROUTE, DeliveryStatus.FAILED, DeliveryStatus.RETURNED] })
  @IsIn([DeliveryStatus.PICKED_UP, DeliveryStatus.EN_ROUTE, DeliveryStatus.FAILED, DeliveryStatus.RETURNED])
  status: DeliveryStatus;

  @ApiPropertyOptional({ enum: DeliveryFailureReason }) @IsOptional() @IsEnum(DeliveryFailureReason) failureReason?: DeliveryFailureReason;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) note?: string;
}

class ConfirmDeliveryDto {
  @ApiPropertyOptional({ description: '4-digit code given by the patient' }) @IsOptional() @IsString() @Matches(/^\d{4}$/) otp?: string;
  @ApiPropertyOptional({ description: 'Pharmacist override when the code cannot be checked (audited)' })
  @IsOptional()
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  overrideReason?: string;
}

/** Home deliveries run by the pharmacy (plan step 09 §4). */
@ApiTags('Pharmacy · Deliveries')
@ApiBearerAuth()
@Controller('pharmacy/deliveries')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.DISPENSE_MEDICATION)
export class DeliveriesController {
  constructor(private readonly service: DeliveriesService) {}

  @Get()
  list(@PharmacyCtx() ctx: PharmacyContext, @Query('status') status?: string) {
    return this.service.list(ctx, status);
  }

  @Post(':id/assign')
  assign(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDeliveryDto) {
    return this.service.assign(ctx, id, dto.courierName, dto.courierPhone);
  }

  @Post(':id/status')
  setStatus(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DeliveryStatusDto) {
    return this.service.setStatus(ctx, id, dto.status, dto.failureReason, dto.note);
  }

  @Post(':id/confirm')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  confirm(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmDeliveryDto) {
    return this.service.confirm(ctx, id, dto.otp, dto.overrideReason);
  }

  @Post(':id/cancel')
  cancel(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancel(ctx, id);
  }
}
