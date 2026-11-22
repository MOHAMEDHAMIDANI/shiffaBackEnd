import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  Patch,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ClinicApplicationService } from './clinic_application.service';
import { CreateClinicApplicationDto } from './dto/create-clinic-application.dto';
import { UpdateClinicApplicationDto } from './dto/update-clinic-application.dto';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { role_type } from '../common/enum/all.enum';
import { Public } from 'src/common/decorators';
import { ClinicApplicationStatus } from './entity/clinic_application.entity';

@Controller('clinic-applications')
@UseGuards(ThrottlerGuard)
export class ClinicApplicationController {
  constructor(private readonly service: ClinicApplicationService) {}

  @Post()
  @Public()
  @Throttle({ default: { limit: 5, ttl: 600000 } })
  async createApplication(@Body() dto: CreateClinicApplicationDto) {
    const application = await this.service.createApplication(dto);
    return {
      success: true,
      message: 'Application submitted successfully',
      data: application,
    };
  }

  @Get()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async findApplications(
    @Query(
      'status',
      new ParseEnumPipe(ClinicApplicationStatus, { optional: true }),
    )
    status?: ClinicApplicationStatus,
  ) {
    const applications = await this.service.findApplications(status);
    return {
      success: true,
      data: applications,
    };
  }

  @Patch(':id/status')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async updateStatus(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicApplicationDto,
  ) {
    const application = await this.service.updateApplicationStatus(id, dto);
    return {
      success: true,
      message: 'Application status updated successfully',
      data: application,
    };
  }
}
