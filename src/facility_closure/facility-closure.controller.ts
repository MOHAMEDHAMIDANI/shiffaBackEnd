import { Body, Controller, Delete, Get, Param, ParseBoolPipe, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Scope } from 'src/common/scope/scope.decorator';
import { GetUserId } from 'src/common/decorators/user.decorator';
import { ALL_CLINIC_ROLES, role_type } from 'src/common/enum/all.enum';
import { FacilityClosureService } from './facility-closure.service';
import { ClosureRangeDto, CreateFacilityClosureDto, NationalHolidaysDto } from './dto/facility-closure.dto';

/** Facility closures (vacation, holidays, works). Owner / director manage them. */
@Controller('facility-closures')
@UseGuards(RolesGuard)
@Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
export class FacilityClosureController {
  constructor(private readonly closures: FacilityClosureService) {}

  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId' })
  @Get()
  list(
    @Query('clinicId', ParseUUIDPipe) clinicId: string,
    @Query('includePast', new ParseBoolPipe({ optional: true })) includePast?: boolean,
  ) {
    return this.closures.list(clinicId, !!includePast);
  }

  /** What the closure would cancel (shown before confirming). */
  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId', level: 'manage' })
  @Post('preview')
  preview(@Body() dto: ClosureRangeDto) {
    return this.closures.preview(dto);
  }

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId', level: 'manage' })
  @Post()
  create(@Body() dto: CreateFacilityClosureDto, @GetUserId() userId: string) {
    return this.closures.create(dto, userId);
  }

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId', level: 'manage' })
  @Post('national-holidays')
  holidays(@Body() dto: NationalHolidaysDto, @GetUserId() userId: string) {
    return this.closures.addNationalHolidays(dto.clinicId, dto.year, userId);
  }

  @Scope({ kind: 'facility_closure', level: 'manage' })
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.closures.remove(id);
  }
}
