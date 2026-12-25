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
  SetMetadata,
} from '@nestjs/common';
import { Request } from 'express';
import { ClinicJoinRequestService } from './clinic_join_request.service';
import { CreateClinicJoinRequestDto } from './dto/create-clinic-join-request.dto';
import { RespondJoinRequestDto } from './dto/respond-join-request.dto';
import { JoinRequestStatus } from './entity/clinic_join_request.entity';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';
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
   * Requests sent by a facility (clinicId), else by the caller
   */
  @Get('sent')
  @UseGuards(RolesGuard)
  @Roles(...ALL_CLINIC_ROLES) // owners, and staff allowed to manage doctors (checked in the service)
  async getSentRequests(
    @Req() req: Request,
    @Query('status') status?: JoinRequestStatus,
    @Query('clinicId', new ParseUUIDPipe({ optional: true })) clinicId?: string,
  ) {
    const requests = await this.joinRequestService.getSentRequests(
      req.user.sub,
      status,
      clinicId,
    );
    return {
      success: true,
      data: requests,
    };
  }

  /** Send a pending invitation again */
  @Post(':id/resend')
  @UseGuards(RolesGuard)
  @Roles(...ALL_CLINIC_ROLES) // owners, and staff allowed to manage doctors (checked in the service)
  async resendRequest(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return { success: true, data: await this.joinRequestService.resendRequest(id, req.user.sub) };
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
  // An owner or staff member may also be a doctor; the subscription of their own facility does not matter here.
  @AuthorizedInHandler('ClinicJoinRequestService: the invited doctor only')
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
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
  // An owner or staff member may also be a doctor; the subscription of their own facility does not matter here.
  @AuthorizedInHandler('ClinicJoinRequestService: the invited doctor only')
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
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
