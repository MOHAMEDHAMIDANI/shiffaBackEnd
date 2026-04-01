import { BadRequestException, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { SubscriptionService } from './subscription.service';
import { GetUserClinicId } from 'src/common/decorators/user.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { role_type } from 'src/common/enum/all.enum';

import { Public } from 'src/common/decorators/public.decorator';
import { SKIP_SUBSCRIPTION_CHECK } from './subscription.guard';
import { SetMetadata } from '@nestjs/common';

@ApiTags('Subscription')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@Controller('subscription')
export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  @Get('status')
  getStatus(
    @GetUserClinicId() clinicIdFromToken: string,
    @Query('clinicId') clinicIdFromQuery?: string,
  ) {
    const clinicId = clinicIdFromToken || clinicIdFromQuery;
    if (!clinicId) throw new BadRequestException('clinicId is required');
    return this.subscriptionService.getSubscription(clinicId);
  }

  @Get('plans')
  getPlans() {
    // Plans are seeded by the service; expose for frontend plan selection
    return this.subscriptionService.listActivePlans();
  }

  /**
   * Manual activation: mark a clinic as paid for 1 year.
   * Intended for admin backoffice until payment provider is integrated.
   */
  @Post('mark-paid/:clinicId')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  markPaid(@Param('clinicId') clinicId: string) {
    return this.subscriptionService.markPaidForOneYear(clinicId);
  }
}
