import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Request } from 'express';
import { ClinicJoinRequestService } from './clinic_join_request.service';
import { CreateClinicJoinRequestDto } from './dto/create-clinic-join-request.dto';
import { RespondJoinRequestDto } from './dto/respond-join-request.dto';
import { JoinRequestStatus } from './entity/clinic_join_request.entity';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { ALL_CLINIC_ROLES, role_type } from 'src/common/enum/all.enum';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('clinic-join-requests')
@UseGuards(AuthGuard)
export class ClinicJoinRequestController {
  constructor(private readonly joinRequestService: ClinicJoinRequestService) {}

  // ==================== CLINIC OWNER ENDPOINTS ====================

  /**
   * Create a new join request (Clinic Owner only)
   */
  @Post()
  @UseGuards(RolesGuard)
  @Roles(...ALL_CLINIC_ROLES) // owners, and staff allowed to manage doctors (checked in the service)
  async createRequest(
    @Body() dto: CreateClinicJoinRequestDto,
    @Req() req: Request,
  ) {
    const request = await this.joinRequestService.createRequest(
      dto,
      req.user.sub,
    );
    return {
      success: true,
      message: 'Join request sent successfully',
      data: request,
    };
  }

  /**
   * Get all requests sent by the clinic owner
   */
  @Get('sent')
  @UseGuards(RolesGuard)
  @Roles(...ALL_CLINIC_ROLES) // owners, and staff allowed to manage doctors (checked in the service)
  async getSentRequests(
    @Req() req: Request,
    @Query('status') status?: JoinRequestStatus,
  ) {
    const requests = await this.joinRequestService.getSentRequests(
      req.user.sub,
      status,
    );
    return {
      success: true,
      data: requests,
    };
  }

  /**
   * Cancel a pending request (Clinic Owner only)
   */
  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(...ALL_CLINIC_ROLES) // owners, and staff allowed to manage doctors (checked in the service)
  async cancelRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    await this.joinRequestService.cancelRequest(id, req.user.sub);
    return {
      success: true,
      message: 'Join request cancelled successfully',
    };
  }

  // ==================== DOCTOR ENDPOINTS ====================

  /**
   * Get all requests received by the doctor
   */
  @Get('received')
  @UseGuards(RolesGuard)
  @Roles(role_type.DOCTOR)
  async getReceivedRequests(
    @Req() req: Request,
    @Query('status') status?: JoinRequestStatus,
  ) {
    const requests = await this.joinRequestService.getReceivedRequests(
      req.user.sub,
      status,
    );
    return {
      success: true,
      data: requests,
    };
  }

  /**
   * Respond to a join request (Doctor only)
   */
  @Post(':id/respond')
  @UseGuards(RolesGuard)
  @Roles(role_type.DOCTOR)
  async respondToRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RespondJoinRequestDto,
    @Req() req: Request,
  ) {
    const request = await this.joinRequestService.respondToRequest(
      id,
      req.user.sub,
      dto,
    );
    return {
      success: true,
      message: dto.approve
        ? 'Request approved successfully'
        : 'Request rejected',
      data: request,
    };
  }

  // ==================== SHARED ENDPOINTS ====================

  /**
   * Get a single request by ID (accessible by both owner and doctor)
   */
  @AuthorizedInHandler('JoinRequestService.getRequestById: requester or managers only')
  @Get(':id')
  async getRequestById(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const request = await this.joinRequestService.getRequestById(
      id,
      req.user.sub,
    );
    return {
      success: true,
      data: request,
    };
  }
}
