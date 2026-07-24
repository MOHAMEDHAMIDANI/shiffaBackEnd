import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ParseUUIDPipe } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';
import { PrescriptionPrintConfigService } from './prescription_print_config.service';
import { CreatePrescriptionPrintConfigDto } from './dto/create-print-config.dto';
import { UpdatePrescriptionPrintConfigDto } from './dto/update-print-config.dto';

@Controller('prescription-print-config')
@UseGuards(AuthGuard, RolesGuard)
export class PrescriptionPrintConfigController {
  constructor(private readonly service: PrescriptionPrintConfigService) {}

  /**
   * GET /prescription-print-config/effective?doctorId=<uuid>
   * Returns the resolved fieldMap for a doctor (with system-default fallback).
   */
  @Get('effective')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  getEffective(
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    return this.service.findEffectiveConfig(doctorId);
  }

  /**
   * GET /prescription-print-config/doctor/:doctorId
   * Returns the raw saved config (null if not set).
   */
  @Get('doctor/:doctorId')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  getByDoctor(
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    return this.service.findByDoctor(doctorId);
  }

  @Post()
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  create(@Body() dto: CreatePrescriptionPrintConfigDto) {
    return this.service.create(dto);
  }

  @Patch(':id')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdatePrescriptionPrintConfigDto,
  ) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
