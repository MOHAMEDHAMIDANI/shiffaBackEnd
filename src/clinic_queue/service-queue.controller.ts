import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from 'src/common/decorators';
import { GetUserId } from 'src/common/decorators/user.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Scope } from 'src/common/scope/scope.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { ServiceQueueService } from './service-queue.service';
import { JoinQueueDto, OnlineJoinQueueDto } from './dto/join-queue.dto';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const HOSPITAL_STAFF = [
  role_type.DOCTOR,
  role_type.LAB_TECHNICIAN,
  role_type.RADIOLOGIST,
  role_type.RADIOLOGY_TECHNICIAN,
  role_type.LAB_OWNER,
  role_type.RADIOLOGY_OWNER,
  role_type.RECEPTIONIST,
  role_type.NURSE,
  role_type.CLINIC_ADMIN,
  role_type.CLINIC_OWNER,
  role_type.HOSPITAL_OWNER,
];

/** Hospital ticket queues: one per service and day (hospitals have no appointments). */
@ApiTags('Queue')
@Controller('queue/service')
@AuthorizedInHandler('preview is public, online join is for the caller (GetUserId)')
export class ServiceQueueController {
  constructor(private readonly serviceQueue: ServiceQueueService) {}

  /** Services of a hospital that take tickets (public hospital page). */
  @Public()
  @Get('hospital/:clinicId')
  list(@Param('clinicId', ParseUUIDPipe) clinicId: string) {
    return this.serviceQueue.listForHospital(clinicId);
  }

  /** Before taking a ticket: which day / hours and the live numbers. Read-only. */
  @Get(':serviceId/preview')
  preview(@Param('serviceId', ParseUUIDPipe) serviceId: string) {
    return this.serviceQueue.preview(serviceId);
  }

  /** A patient takes a ticket for themself. */
  @Post(':serviceId/join/online')
  @ApiOperation({ summary: 'Take a ticket for a hospital service (for yourself)' })
  joinOnline(
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: OnlineJoinQueueDto,
    @GetUserId() userId: string,
  ) {
    return this.serviceQueue.joinOnline(serviceId, dto, userId);
  }

  /** Reception adds a walk-in patient. */
  @Scope({ kind: 'queue_target', key: 'serviceId' })
  @Post(':serviceId/join')
  @UseGuards(RolesGuard)
  @Roles(...HOSPITAL_STAFF)
  joinWalkIn(
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: JoinQueueDto,
    @GetUserId() userId: string,
  ) {
    return this.serviceQueue.joinWalkIn(serviceId, dto, userId);
  }

  /** Today's queue of the service with its tickets. */
  @Scope({ kind: 'queue_target', key: 'serviceId' })
  @Get(':serviceId/today')
  @UseGuards(RolesGuard)
  @Roles(...HOSPITAL_STAFF)
  today(@Param('serviceId', ParseUUIDPipe) serviceId: string, @GetUserId() userId: string) {
    return this.serviceQueue.today(serviceId, userId);
  }

  /** Call the next patient (doctors of the service, or reception / nurses). */
  @Scope({ kind: 'queue_target', key: 'serviceId' })
  @Post(':serviceId/call-next')
  @HttpCode(200)
  @UseGuards(RolesGuard)
  @Roles(...HOSPITAL_STAFF)
  callNext(@Param('serviceId', ParseUUIDPipe) serviceId: string, @GetUserId() userId: string) {
    return this.serviceQueue.callNext(serviceId, userId);
  }
}
