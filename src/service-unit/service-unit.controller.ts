import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { ServiceUnitService } from './service-unit.service';
import { CreateServiceUnitDto } from './dto/create-service-unit.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { SubscriptionGuard } from 'src/subscription/subscription.guard';

@Controller('service-unit')
@UseGuards(AuthGuard, RolesGuard, SubscriptionGuard)
export class ServiceUnitController {
  constructor(private readonly serviceUnitService: ServiceUnitService) {}

  @Post()
  @Roles(role_type.CLINIC_OWNER, role_type.ADMIN)
  // For now we don't have a specific feature flag string like "allowInternalPharmacy",
  // but this is where we would attach a @RequiredFeature() decorator later.
  async create(@Body() createDto: CreateServiceUnitDto) {
    return this.serviceUnitService.create(createDto);
  }

  @Get('clinic/:clinicId')
  async getByClinic(@Param('clinicId') clinicId: string) {
    return this.serviceUnitService.findByClinic(clinicId);
  }

  @Get('branch/:branchId')
  async getByBranch(@Param('branchId') branchId: string) {
    return this.serviceUnitService.findByBranch(branchId);
  }

  @Delete(':id')
  @Roles(role_type.CLINIC_OWNER, role_type.ADMIN)
  async delete(@Param('id') id: string) {
    await this.serviceUnitService.deactivate(id);
    return { success: true };
  }
}
