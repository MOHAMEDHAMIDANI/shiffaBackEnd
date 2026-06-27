import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  SetMetadata,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { OnboardingService } from './onboarding.service';
import { InitOnboardingDto, CompleteStepDto } from './dto/onboarding.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { GetUserId } from 'src/common/decorators/user.decorator';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';

@ApiTags('Onboarding')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  @Post('init')
  @HttpCode(HttpStatus.OK)
  init(@GetUserId() userId: string, @Body() dto: InitOnboardingDto) {
    return this.onboardingService.initializeForUser(
      userId,
      dto.track,
      dto.clinicId,
    );
  }

  @Get('progress')
  getProgress(@GetUserId() userId: string) {
    return this.onboardingService.getProgress(userId);
  }

  @Patch('advance')
  @HttpCode(HttpStatus.OK)
  completeStep(@GetUserId() userId: string, @Body() dto: CompleteStepDto) {
    return this.onboardingService.advance(userId, dto.completedStep);
  }

  @Patch('skip')
  @HttpCode(HttpStatus.OK)
  skip(@GetUserId() userId: string) {
    return this.onboardingService.skipOnboarding(userId);
  }

  // Admin only - resets progress for testing
  @Post('reset')
  @HttpCode(HttpStatus.OK)
  reset(@GetUserId() userId: string) {
    return this.onboardingService.resetOnboarding(userId);
  }
}
