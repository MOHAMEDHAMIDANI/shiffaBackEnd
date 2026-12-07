import {
  Controller,
  Post,
  Query,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { SubscriptionRenewalService } from 'src/subscription/subscription-renewal.service';
import { AdminSupportService } from './admin-support.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/**
 * Facility side of the support chat. Owners and clinic admins open their
 * facility's conversation with the Shiffa team — also when the subscription
 * has expired, since that is when they most need help.
 */
@ApiTags('Support')
@ApiBearerAuth()
@Controller('support')
@UseGuards(AuthGuard)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@AuthorizedInHandler('resolveManagedClinicId (owner / manager of the facility)')
export class SupportController {
  constructor(
    private readonly support: AdminSupportService,
    private readonly renewal: SubscriptionRenewalService,
  ) {}

  @Post('conversation')
  async open(@Req() req: any, @Query('clinicId') clinicId?: string) {
    const id = await this.renewal.resolveManagedClinicId(req.user, clinicId);
    const conv = await this.support.forFacility(id, req.user.sub);
    return { conversationId: conv.id };
  }
}
