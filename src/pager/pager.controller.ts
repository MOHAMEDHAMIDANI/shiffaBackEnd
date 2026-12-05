import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard } from 'src/auth/auth.guard';
import { PagerService } from './pager.service';
import { FacilityScoped } from 'src/common/decorators/facility-scoped.decorator';

class CreatePageDto {
  @IsUUID() clinicId: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() serviceId?: string;
  @IsOptional() @IsUUID() patientId?: string;
  @IsOptional() @IsUUID() bedId?: string;
  @IsOptional() @IsUUID() admissionId?: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @IsOptional() @IsIn(['NORMAL', 'URGENT', 'EMERGENCY']) priority?: 'NORMAL' | 'URGENT' | 'EMERGENCY';
  @IsString() @MaxLength(500) reason: string;
  @IsIn(['ROLE', 'SERVICE_ROLE', 'PERSON']) targetKind: 'ROLE' | 'SERVICE_ROLE' | 'PERSON';
  @IsOptional() @IsString() @MaxLength(60) targetRole?: string;
  @IsOptional() @IsUUID() targetUserId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) escalateAfterMin?: number;
}

/** Pager: call a role, a role of a service or a person, with acknowledgement and escalation. */
@ApiTags('Pager')
@ApiBearerAuth()
// Membership of the facility is checked in PagerService (assertMember / recipients)
@FacilityScoped()
@Controller('pager')
@UseGuards(AuthGuard)
export class PagerController {
  constructor(private readonly pager: PagerService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreatePageDto) {
    return this.pager.create(req.user.sub, dto);
  }

  /** Pages to answer (and the ones I sent), last 12 h */
  @Get('active')
  active(@Req() req: any) {
    return this.pager.active(req.user.sub);
  }

  @Get('clinic/:clinicId')
  log(@Req() req: any, @Param('clinicId', ParseUUIDPipe) clinicId: string, @Query('days') days?: string) {
    return this.pager.log(req.user.sub, clinicId, Number(days) || 7);
  }

  /** Counts of what can be paged (Doctors: branch links + service members). */
  @Get('clinic/:clinicId/targets')
  targets(@Req() req: any, @Param('clinicId', ParseUUIDPipe) clinicId: string, @Query('branchId') branchId?: string) {
    const b = branchId && /^[0-9a-f-]{36}$/i.test(branchId) ? branchId : null;
    return this.pager.targets(req.user.sub, clinicId, b);
  }

  @Get('clinic/:clinicId/people')
  people(@Req() req: any, @Param('clinicId', ParseUUIDPipe) clinicId: string, @Query('q') q?: string) {
    return this.pager.people(req.user.sub, clinicId, q ?? '');
  }

  @Post(':id/ack')
  ack(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.pager.ack(req.user.sub, id);
  }

  @Post(':id/decline')
  decline(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.pager.decline(req.user.sub, id);
  }

  @Post(':id/resolve')
  resolve(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.pager.resolve(req.user.sub, id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.pager.cancel(req.user.sub, id);
  }
}
