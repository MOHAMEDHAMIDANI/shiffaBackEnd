import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { SubscriptionService } from './subscription.service';
import { GetUserClinicId } from 'src/common/decorators/user.decorator';

@ApiTags('Subscription')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('subscription')
export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  @Get('status')
  getStatus(@GetUserClinicId() clinicId: string) {
    return this.subscriptionService.getSubscription(clinicId);
  }

  @Get('plans')
  getPlans() {
    // Plans are seeded by the service; expose for frontend plan selection
    return [];
  }
}
