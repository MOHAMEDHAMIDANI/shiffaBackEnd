import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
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
import { ALL_CLINIC_ROLES, role_type } from 'src/common/enum/all.enum';
import { PatientAccessService } from 'src/patient/patient-access.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { AnalyticsService } from './analytics.service';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';

@Controller('analytics')
@UseGuards(AuthGuard)
export class AnalyticsController {
  private readonly logger = new Logger(AnalyticsController.name);

  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly access: PatientAccessService,
  ) {}

  /** The doctor themself, or a manager of one of the doctor's facilities. */
  private async canSeeDoctor(user: any, doctorId: string): Promise<boolean> {
    if (!UUID_RE.test(doctorId)) return false;
    if (this.access.isPlatformAdmin(user)) return true;
    const links = await this.access.getDoctorLinks(doctorId);
    if (!links.userId) return false;
    if (links.userId === user.sub) return true;
    for (const clinicId of links.clinicIds) {
      if (await this.access.canManageClinic(user, clinicId)) return true;
    }
    return false;
  }

  @Get('patient')
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @UseGuards(RolesGuard)
  @Roles(role_type.PATIENT, role_type.USER)
  @ActingPatientAware('VIEW')
  async getPatientAnalytics(
    @Req() req: Request,
    @Res() res: Response,
    @ActingPatientId() actingPatientId?: string,
  ) {
    try {
      const userId = req.user.sub;
      const data = await this.analyticsService.getPatientAnalytics(userId, actingPatientId);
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
  @RequireFeature('analytics')
  async getDoctorAnalytics(
    @Req() req: Request,
    @Res() res: Response,
    @Query('doctorId') doctorId?: string,
  ) {
    try {
      const currentUserId = req.user.sub;
      // Another doctor's statistics: only for a manager of one of their facilities.
      if (doctorId && !(await this.canSeeDoctor(req.user, doctorId))) {
        return res.status(403).send({ message: 'No access to this doctor' });
      }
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
  @Roles(...ALL_CLINIC_ROLES)
  @RequireFeature('analytics')
  async getClinicOwnerAnalytics(
    @Req() req: Request,
    @Res() res: Response,
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
    @Query('scope') scope?: string,
  ) {
    try {
      const user: any = req.user;
      // "All my facilities" stays available to owners; otherwise the facility
      // selected in the portal (query, header, then the token's context).
      if (scope === 'all') {
        const data = await this.analyticsService.getClinicOwnerAnalytics(user.sub);
        return res.send(data);
      }
      const facilityId = clinicId || (req.headers['x-clinic-id'] as string) || user.activeFacilityId;
      if (!facilityId || !UUID_RE.test(facilityId)) {
        return res.status(400).send({ message: 'Select a facility' });
      }
      const allowed =
        (await this.access.canManageClinic(user, facilityId)) ||
        (await this.access.hasFacilityPermission(user, facilityId, 'VIEW_ANALYTICS'));
      if (!allowed) return res.status(403).send({ message: 'No access to the statistics of this facility' });
      const facility = await this.access.resolveToClinicId(facilityId);
      const data = await this.analyticsService.getClinicOwnerAnalytics(user.sub, {
        facilityId: facility,
        branchId: branchId && UUID_RE.test(branchId) ? branchId : null,
      });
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
