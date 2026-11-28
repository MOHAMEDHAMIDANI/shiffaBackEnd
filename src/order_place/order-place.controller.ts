import { Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsDateString, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { ActingPatient, ActingPatientAware, ActingPatientContext } from 'src/patient/acting-patient';
import { OrderPlaceService } from './order-place.service';

const uuid = new ParseUUIDPipe();

class OriginDto {
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsNumber() @Min(2) @Max(60) radiusKm?: number;
}

class PlaceDto {
  @IsUUID() clinicId: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() examId?: string;
  @IsOptional() @IsDateString() slotStart?: string;
}

/** Patient side: place a paper lab / imaging order at a nearby facility. */
@Controller('order-place/my')
@UseGuards(AuthGuard)
export class OrderPlaceController {
  constructor(private readonly svc: OrderPlaceService) {}

  private patientOf(acting?: ActingPatientContext): string {
    if (!acting?.patientId) throw new ForbiddenException('No patient profile');
    return acting.patientId;
  }

  @Get('prompts')
  @ActingPatientAware('VIEW')
  prompts(@Req() req: any, @ActingPatient() acting: ActingPatientContext) {
    return this.svc.prompts(req.user.sub, this.patientOf(acting));
  }

  @Post('prompts/:orderId/dismiss')
  @ActingPatientAware('VIEW')
  dismiss(@Param('orderId', uuid) orderId: string, @Req() req: any) {
    return this.svc.resolvePrompt(req.user.sub, orderId, 'DISMISSED');
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post(':orderId/labs')
  @ActingPatientAware('VIEW')
  labs(@Param('orderId', uuid) orderId: string, @Body() dto: OriginDto, @ActingPatient() acting: ActingPatientContext) {
    return this.svc.matchLabs(orderId, this.patientOf(acting), dto);
  }

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post(':orderId/centers')
  @ActingPatientAware('VIEW')
  centers(@Param('orderId', uuid) orderId: string, @Body() dto: OriginDto, @ActingPatient() acting: ActingPatientContext) {
    return this.svc.matchCenters(orderId, this.patientOf(acting), dto);
  }

  @Post(':orderId/place')
  @ActingPatientAware('BOOK')
  place(
    @Param('orderId', uuid) orderId: string,
    @Body() dto: PlaceDto,
    @Req() req: any,
    @ActingPatient() acting: ActingPatientContext,
  ) {
    return this.svc.place(orderId, { userId: req.user.sub, patientId: this.patientOf(acting) }, dto);
  }
}
