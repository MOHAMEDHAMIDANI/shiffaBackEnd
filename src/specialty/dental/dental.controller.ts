import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthGuard } from '../../auth/auth.guard';
import { DentalService } from './dental.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { role_type } from '../../common/enum/all.enum';
import { Public } from '../../common/decorators/public.decorator';
import { GetUserId } from '../../common/decorators';
import { PatientEntity } from '../../patient/entity/patient.entity';
import {
  PatientAccessGuard,
  PatientAccess,
} from '../../patient/patient-access.guard';
import {
  ClinicAccessGuard,
  ClinicAccess,
} from '../../patient/clinic-access.guard';

/**
 * Dental specialty REST controller.
 *
 * All endpoints are branch-scoped — branchId comes from query param
 * Pattern: /specialty/dental/patient/:patientId/{resource}
 */
@Controller('specialty/dental')
@UseGuards(AuthGuard, RolesGuard, PatientAccessGuard)
export class DentalController {
  constructor(
    private readonly dentalService: DentalService,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
  ) {}

  // ─── Helpers ────────────────────────────────────────────────────

  private getUserId(req: Request): string {
    const userId = req.user?.sub;
    if (!userId) throw new BadRequestException('User ID not found in token');
    return userId;
  }

  private requireBranch(branchId?: string): string {
    if (!branchId)
      throw new BadRequestException('branchId query parameter is required');
    return branchId;
  }

  // ════════════════════════════════════════════════════════════════
  //  TOOTH MAP
  // ════════════════════════════════════════════════════════════════

  /** Patient portal: read-only access to their own tooth chart */
  @Get('my-teeth')
  async getMyTeeth(
    @GetUserId() userId: string,
    @Query('branchId') branchId: string,
  ) {
    if (!userId) return [];
    const patient = await this.patientRepo.findOne({
      where: { userId },
      select: ['id'],
    });
    if (!patient) return [];
    return this.dentalService.getTeeth(patient.id, this.requireBranch(branchId));
  }

  @Get('patient/:patientId/teeth')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getTeeth(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getTeeth(patientId, this.requireBranch(branchId));
  }

  @Post('patient/:patientId/teeth/:toothNumber')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async upsertToothStatus(
    @Req() req: Request,
    @Param('patientId') patientId: string,
    @Param('toothNumber') toothNumber: string,
    @Query('branchId') branchId: string,
    @Body()
    body: {
      status: string;
      surfaces?: Record<string, string>;
      visitId?: string;
      notes?: string;
    },
  ) {
    return this.dentalService.upsertToothStatus(
      patientId,
      this.requireBranch(branchId),
      parseInt(toothNumber, 10),
      body.status,
      body.surfaces || {},
      this.getUserId(req),
      body.visitId,
      body.notes,
    );
  }

  @Get('patient/:patientId/teeth/:toothNumber/history')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getToothHistory(
    @Param('patientId') patientId: string,
    @Param('toothNumber') toothNumber: string,
  ) {
    return this.dentalService.getToothHistory(
      patientId,
      parseInt(toothNumber, 10),
    );
  }

  // ════════════════════════════════════════════════════════════════
  //  TREATMENT PLANS
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/treatment-plans')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getPlans(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getPlans(patientId, this.requireBranch(branchId));
  }

  @Post('patient/:patientId/treatment-plans')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createPlan(
    @Req() req: Request,
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.createPlan({
      ...body,
      patientId,
      branchId: this.requireBranch(branchId),
      createdBy: this.getUserId(req),
    });
  }

  @Patch('patient/:patientId/treatment-plans/:planId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updatePlan(
    @Param('planId') planId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.updatePlan(
      planId,
      this.requireBranch(branchId),
      body,
    );
  }

  @Get('patient/:patientId/treatment-plans/:planId')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getPlan(
    @Param('planId') planId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getPlan(planId, this.requireBranch(branchId));
  }

  // ════════════════════════════════════════════════════════════════
  //  PERIODONTAL CHARTING
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/perio-charts')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getPerioCharts(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getPerioCharts(
      patientId,
      this.requireBranch(branchId),
    );
  }

  @Post('patient/:patientId/perio-charts')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createPerioChart(
    @Req() req: Request,
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.createPerioChart({
      ...body,
      patientId,
      branchId: this.requireBranch(branchId),
      recordedBy: this.getUserId(req),
    });
  }

  // ════════════════════════════════════════════════════════════════
  //  DENTAL SCANS (3D + 2D)
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/scans')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getScans(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getScans(patientId, this.requireBranch(branchId));
  }

  @Get('patient/:patientId/scans/:scanId')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getScan(
    @Param('scanId') scanId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getScan(scanId, this.requireBranch(branchId));
  }

  @Post('patient/:patientId/scans')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('contribute', { source: 'param', paramName: 'patientId' })
  async createScan(
    @Req() req: Request,
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.createScan({
      ...body,
      patientId,
      branchId: this.requireBranch(branchId),
      recordedBy: this.getUserId(req),
    });
  }

  @Delete('patient/:patientId/scans/:scanId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async deleteScan(
    @Param('scanId') scanId: string,
    @Query('branchId') branchId: string,
  ) {
    await this.dentalService.deleteScan(scanId, this.requireBranch(branchId));
    return { message: 'Scan deleted successfully' };
  }

  @Patch('patient/:patientId/scans/:scanId/annotate')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updateAnnotations(
    @Param('scanId') scanId: string,
    @Query('branchId') branchId: string,
    @Body() body: { annotations: Record<string, any> },
  ) {
    return this.dentalService.updateScanAnnotations(
      scanId,
      this.requireBranch(branchId),
      body.annotations,
    );
  }

  @Post('patient/:patientId/scans/:scanId/share')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async generateShareLink(
    @Param('scanId') scanId: string,
    @Query('branchId') branchId: string,
    @Body() body: { expiresInHours?: number },
  ) {
    return this.dentalService.generateShareToken(
      scanId,
      this.requireBranch(branchId),
      body.expiresInHours,
    );
  }

  /** Public endpoint — lab tech opens shared scan without auth */
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('shared/:shareToken')
  @Public()
  async getSharedScan(@Param('shareToken') shareToken: string) {
    return this.dentalService.getScanByShareToken(shareToken);
  }

  // ════════════════════════════════════════════════════════════════
  //  IMPLANT / MATERIALS REGISTRY
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/implants')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getImplants(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getImplants(
      patientId,
      this.requireBranch(branchId),
    );
  }

  @Post('patient/:patientId/implants')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createImplant(
    @Req() req: Request,
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.createImplant({
      ...body,
      patientId,
      branchId: this.requireBranch(branchId),
      recordedBy: this.getUserId(req),
    });
  }

  @Patch('patient/:patientId/implants/:implantId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updateImplant(
    @Param('implantId') implantId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.updateImplant(
      implantId,
      this.requireBranch(branchId),
      body,
    );
  }

  // ════════════════════════════════════════════════════════════════
  //  ENDODONTICS
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/endo-treatments')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
  )
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getEndoTreatments(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
  ) {
    return this.dentalService.getEndoTreatments(
      patientId,
      this.requireBranch(branchId),
    );
  }

  @Post('patient/:patientId/endo-treatments')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createEndoTreatment(
    @Req() req: Request,
    @Param('patientId') patientId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.createEndoTreatment({
      ...body,
      patientId,
      branchId: this.requireBranch(branchId),
      recordedBy: this.getUserId(req),
    });
  }

  @Patch('patient/:patientId/endo-treatments/:treatmentId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updateEndoTreatment(
    @Param('treatmentId') treatmentId: string,
    @Query('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.dentalService.updateEndoTreatment(
      treatmentId,
      this.requireBranch(branchId),
      body,
    );
  }

  // ════════════════════════════════════════════════════════════════
  //  ANALYTICS
  // ════════════════════════════════════════════════════════════════

  @Get('analytics')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  @UseGuards(ClinicAccessGuard)
  @ClinicAccess('access', { source: 'query', paramName: 'branchId' })
  async getAnalytics(@Query('branchId') branchId: string) {
    return this.dentalService.getAnalytics(this.requireBranch(branchId));
  }
}
