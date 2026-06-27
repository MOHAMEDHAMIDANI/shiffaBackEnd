import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VisitService } from './visit.service';
import {
  CreateVisitDto,
  UpdateVisitDto,
  VisitFilterDto,
} from './dto/visit.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { GetUserClinicId, GetUserId } from 'src/common/decorators';
import { RequirePlan } from 'src/common/decorators/require-plan.decorator';
import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

@ApiTags('Visits')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@RequirePlan([
  SubscriptionPlanTier.SOLO,
  SubscriptionPlanTier.CLINIC,
  SubscriptionPlanTier.PREMIUM,
  SubscriptionPlanTier.ENTERPRISE,
])
@Controller('visits')
export class VisitController {
  constructor(private readonly visitService: VisitService) {}

  @Post()
  create(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateVisitDto,
  ) {
    return this.visitService.create(clinicId, userId, dto);
  }

  @Get()
  findAll(
    @GetUserClinicId() clinicId: string,
    @Query() filter: VisitFilterDto,
  ) {
    return this.visitService.findAll(clinicId, filter);
  }

  @Get('patient/:patientId')
  getByPatient(
    @GetUserClinicId() clinicId: string,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    return this.visitService.getVisitsByPatient(clinicId, patientId);
  }

  @Get(':id')
  findOne(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.visitService.findOne(clinicId, id);
  }

  @Patch(':id')
  update(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVisitDto,
  ) {
    return this.visitService.update(clinicId, id, userId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.visitService.remove(clinicId, id);
  }
}
