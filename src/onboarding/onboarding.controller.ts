import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { OnboardingService } from './onboarding.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { GetUserId } from 'src/common/decorators/user.decorator';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/** Onboarding v2: page tours + "Getting started" checklist (progress per user / portal / facility). */
@ApiTags('Onboarding')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@Controller('onboarding')
@AuthorizedInHandler('own onboarding state only (GetUserId)')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  /** Tours done/dismissed, facility facts (checklist ticks + order) and prefs. */
  @Get('state')
  state(@GetUserId() userId: string, @Query('portal') portal: string, @Query('facilityId') facilityId?: string) {
    return this.onboarding.getState(userId, portal, facilityId);
  }

  @Post('tours/:tourId/complete')
  @HttpCode(HttpStatus.OK)
  complete(@GetUserId() userId: string, @Param('tourId') tourId: string, @Body() body: { portal: string; facilityId?: string }) {
    return this.onboarding.setTour(userId, body?.portal, body?.facilityId, tourId, 'COMPLETED');
  }

  @Post('tours/:tourId/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(@GetUserId() userId: string, @Param('tourId') tourId: string, @Body() body: { portal: string; facilityId?: string }) {
    return this.onboarding.setTour(userId, body?.portal, body?.facilityId, tourId, 'DISMISSED');
  }

  /** Replay everything for this portal (and reopen its checklist). */
  @Post('reset')
  @HttpCode(HttpStatus.OK)
  reset(@GetUserId() userId: string, @Body() body: { portal: string; facilityId?: string }) {
    return this.onboarding.reset(userId, body?.portal, body?.facilityId);
  }

  @Patch('prefs')
  prefs(
    @GetUserId() userId: string,
    @Body() body: { autoOffer?: boolean; checklistDismissed?: { portal: string; value: boolean } },
  ) {
    return this.onboarding.updatePrefs(userId, body || {});
  }
}
