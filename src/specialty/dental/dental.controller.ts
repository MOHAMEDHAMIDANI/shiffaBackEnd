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
  Res,
  UseGuards,
  BadRequestException,
  ForbiddenException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthGuard } from '../../auth/auth.guard';
import { DentalService } from './dental.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { role_type } from '../../common/enum/all.enum';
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
import { SpecialtyRecordService } from '../records/specialty-record.service';
import {
  CreateScanDto,
  CreateTreatmentPlanDto,
  EndoDto,
  ImplantDto,
  PerioChartDto,
  UpdateEndoDto,
  UpdateImplantDto,
  UpdateScanDto,
  UpdateTreatmentPlanDto,
} from './dto/dental.dto';
import { DentalDevisPdfService, devisNumber } from './dental-devis-pdf.service';
import { DentalPerioPdfService } from './dental-perio-pdf.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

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
    private readonly records: SpecialtyRecordService,
    private readonly devisPdf: DentalDevisPdfService,
    private readonly perioPdfService: DentalPerioPdfService,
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
  @AuthorizedInHandler('own record only (GetUserId)')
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

  /**
   * Plans, gum charts, materials, root canals and X-rays are written by dental
   * practitioners only (their catalog specialty carries the DENTAL_CARE module).
   */
  private async dentist(req: Request): Promise<string> {
    const modules = await this.records.readerModules(req.user);
    if (!modules.includes('DENTAL_CARE')) {
      throw new ForbiddenException('Reserved to dental practitioners');
    }
    return this.getUserId(req);
  }

  // ════════════════════════════════════════════════════════════════
  //  TREATMENT PLANS
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/treatment-plans')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  getPlans(@Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string) {
    return this.dentalService.getPlans(patientId, this.requireBranch(branchId));
  }

  @Post('patient/:patientId/treatment-plans')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createPlan(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string, @Body() body: CreateTreatmentPlanDto) {
    return this.dentalService.createPlan(patientId, this.requireBranch(branchId), await this.dentist(req), body);
  }

  @Patch('patient/:patientId/treatment-plans/:planId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updatePlan(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('planId', ParseUUIDPipe) planId: string, @Query('branchId') branchId: string, @Body() body: UpdateTreatmentPlanDto) {
    return this.dentalService.updatePlan(patientId, this.requireBranch(branchId), planId, await this.dentist(req), body);
  }

  @Delete('patient/:patientId/treatment-plans/:planId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async deletePlan(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('planId', ParseUUIDPipe) planId: string, @Query('branchId') branchId: string) {
    await this.dentist(req);
    await this.dentalService.deletePlan(patientId, this.requireBranch(branchId), planId);
    return { ok: true };
  }

  /** The estimate (devis) of a plan, on the dentist's letterhead. */
  @Get('patient/:patientId/treatment-plans/:planId/devis')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async devis(@Param('patientId', ParseUUIDPipe) patientId: string, @Param('planId', ParseUUIDPipe) planId: string, @Query('branchId') branchId: string, @Res() res: Response) {
    const plan = await this.dentalService.getPlan(patientId, this.requireBranch(branchId), planId);
    const buf = await this.devisPdf.generate(plan);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${devisNumber(plan)}.pdf"`,
      'Content-Length': buf.length,
    });
    res.end(buf);
  }

  @Get('patient/:patientId/treatment-plans/:planId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  getPlan(@Param('patientId', ParseUUIDPipe) patientId: string, @Param('planId', ParseUUIDPipe) planId: string, @Query('branchId') branchId: string) {
    return this.dentalService.getPlan(patientId, this.requireBranch(branchId), planId);
  }

  // ════════════════════════════════════════════════════════════════
  //  PERIODONTAL CHARTING
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/perio-charts')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  getPerioCharts(@Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string) {
    return this.dentalService.getPerioCharts(patientId, this.requireBranch(branchId));
  }

  @Post('patient/:patientId/perio-charts')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createPerioChart(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string, @Body() body: PerioChartDto) {
    return this.dentalService.createPerioChart(patientId, this.requireBranch(branchId), await this.dentist(req), body);
  }

  /** The chart on paper, with the previous one dashed for comparison. */
  @Get('patient/:patientId/perio-charts/:chartId/pdf')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async perioPdf(@Param('patientId', ParseUUIDPipe) patientId: string, @Param('chartId', ParseUUIDPipe) chartId: string, @Query('branchId') branchId: string, @Res() res: Response) {
    const { chart, previous } = await this.dentalService.perioWithPrevious(patientId, this.requireBranch(branchId), chartId);
    const buf = await this.perioPdfService.generate(chart, previous);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="parodontogramme-${chart.createdAt.toISOString().slice(0, 10)}.pdf"`,
      'Content-Length': buf.length,
    });
    res.end(buf);
  }

  @Patch('patient/:patientId/perio-charts/:chartId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updatePerioChart(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('chartId', ParseUUIDPipe) chartId: string, @Query('branchId') branchId: string, @Body() body: PerioChartDto) {
    return this.dentalService.updatePerioChart(patientId, this.requireBranch(branchId), chartId, await this.dentist(req), body);
  }

  @Delete('patient/:patientId/perio-charts/:chartId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async deletePerioChart(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('chartId', ParseUUIDPipe) chartId: string, @Query('branchId') branchId: string) {
    await this.dentalService.deletePerioChart(patientId, this.requireBranch(branchId), chartId, await this.dentist(req));
    return { ok: true };
  }

  // ════════════════════════════════════════════════════════════════
  //  X-RAYS / SCANS (files are patient documents)
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/scans')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  getScans(@Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string) {
    return this.dentalService.getScans(patientId, this.requireBranch(branchId));
  }

  @Get('patient/:patientId/scans/:scanId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  getScan(@Param('patientId', ParseUUIDPipe) patientId: string, @Param('scanId', ParseUUIDPipe) scanId: string, @Query('branchId') branchId: string) {
    return this.dentalService.getScan(patientId, this.requireBranch(branchId), scanId);
  }

  @Post('patient/:patientId/scans')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createScan(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string, @Body() body: CreateScanDto) {
    return this.dentalService.createScan(patientId, this.requireBranch(branchId), await this.dentist(req), body);
  }

  @Patch('patient/:patientId/scans/:scanId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updateScan(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('scanId', ParseUUIDPipe) scanId: string, @Query('branchId') branchId: string, @Body() body: UpdateScanDto) {
    await this.dentist(req);
    return this.dentalService.updateScan(patientId, this.requireBranch(branchId), scanId, body);
  }

  @Delete('patient/:patientId/scans/:scanId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async deleteScan(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('scanId', ParseUUIDPipe) scanId: string, @Query('branchId') branchId: string) {
    await this.dentist(req);
    await this.dentalService.deleteScan(patientId, this.requireBranch(branchId), scanId);
    return { ok: true };
  }

  // ════════════════════════════════════════════════════════════════
  //  IMPLANT / MATERIALS REGISTRY
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/implants')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  getImplants(@Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string) {
    return this.dentalService.getImplants(patientId, this.requireBranch(branchId));
  }

  @Post('patient/:patientId/implants')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createImplant(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string, @Body() body: ImplantDto) {
    return this.dentalService.createImplant(patientId, this.requireBranch(branchId), await this.dentist(req), body);
  }

  @Patch('patient/:patientId/implants/:implantId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updateImplant(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('implantId', ParseUUIDPipe) implantId: string, @Query('branchId') branchId: string, @Body() body: UpdateImplantDto) {
    await this.dentist(req);
    return this.dentalService.updateImplant(patientId, this.requireBranch(branchId), implantId, body);
  }

  // ════════════════════════════════════════════════════════════════
  //  ENDODONTICS
  // ════════════════════════════════════════════════════════════════

  @Get('patient/:patientId/endo-treatments')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.NURSE, role_type.CLINIC_ADMIN)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  getEndoTreatments(@Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string) {
    return this.dentalService.getEndoTreatments(patientId, this.requireBranch(branchId));
  }

  @Post('patient/:patientId/endo-treatments')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async createEndoTreatment(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Query('branchId') branchId: string, @Body() body: EndoDto) {
    return this.dentalService.createEndoTreatment(patientId, this.requireBranch(branchId), await this.dentist(req), body);
  }

  @Patch('patient/:patientId/endo-treatments/:treatmentId')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @PatientAccess('clinical', { source: 'param', paramName: 'patientId' })
  async updateEndoTreatment(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string, @Param('treatmentId', ParseUUIDPipe) treatmentId: string, @Query('branchId') branchId: string, @Body() body: UpdateEndoDto) {
    await this.dentist(req);
    return this.dentalService.updateEndoTreatment(patientId, this.requireBranch(branchId), treatmentId, body);
  }

  /** The facility's price list, for the fees of a treatment plan. */
  @Get('price-list')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER)
  @UseGuards(ClinicAccessGuard)
  @ClinicAccess('access', { source: 'query', paramName: 'branchId' })
  priceList(@Query('branchId') branchId: string) {
    return this.dentalService.priceList(this.requireBranch(branchId));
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
