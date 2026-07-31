import {
  Controller,
  Get,
  UseGuards,
  Req,
  Res,
  Query,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, SubscriptionPlanTier } from 'src/common/enum/all.enum';
import { AnalyticsService } from './analytics.service';
import { RequirePlan } from 'src/common/decorators/require-plan.decorator';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';

@Controller('analytics')
@UseGuards(AuthGuard)
export class AnalyticsController {
  private readonly logger = new Logger(AnalyticsController.name);

  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('patient')
  @RequirePlan([])
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @UseGuards(RolesGuard)
  @Roles(role_type.PATIENT, role_type.USER)
  async getPatientAnalytics(@Req() req: Request, @Res() res: Response) {
    try {
      const userId = req.user.sub;
      const data = await this.analyticsService.getPatientAnalytics(userId);
      return res.send(data);
    } catch (err) {
      this.logger.error('getPatientAnalytics error:', err);
      return res.status(500).send({
        message: 'Failed to load patient analytics',
        error: err?.message,
      });
    }
  }

  @Get('doctor')
  @UseGuards(RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @RequirePlan([
    SubscriptionPlanTier.CLINIC,
    SubscriptionPlanTier.PREMIUM,
    SubscriptionPlanTier.ENTERPRISE,
  ])
  async getDoctorAnalytics(
    @Req() req: Request,
    @Res() res: Response,
    @Query('doctorId') doctorId?: string,
  ) {
    try {
      const currentUserId = req.user.sub;
      const data = await this.analyticsService.getDoctorAnalytics(
        currentUserId,
        doctorId,
      );
      return res.send(data);
    } catch (err) {
      this.logger.error('getDoctorAnalytics error:', err);
      return res.status(500).send({
        message: 'Failed to load doctor analytics',
        error: err?.message,
      });
    }
  }

  @Get('clinic-owner')
  @UseGuards(RolesGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.RECEPTIONIST, role_type.NURSE)
  @RequirePlan([
    SubscriptionPlanTier.CLINIC,
    SubscriptionPlanTier.PREMIUM,
    SubscriptionPlanTier.ENTERPRISE,
  ])
  async getClinicOwnerAnalytics(@Req() req: Request, @Res() res: Response) {
    try {
      const userId = req.user.sub;
      const data = await this.analyticsService.getClinicOwnerAnalytics(userId);
      return res.send(data);
    } catch (err) {
      this.logger.error('getClinicOwnerAnalytics error:', err);
      return res.status(500).send({
        message: 'Failed to load clinic owner analytics',
        error: err?.message,
      });
    }
  }
}
