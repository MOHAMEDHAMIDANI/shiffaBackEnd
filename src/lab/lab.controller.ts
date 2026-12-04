import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { FacilityScoped } from 'src/common/decorators/facility-scoped.decorator';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { LabCatalogService } from './lab-catalog.service';
import { LabOrderService } from './lab-order.service';
import { LabLabelPdfService } from './lab-label-pdf.service';
import { LabReportService } from './lab-report.service';
import { LabReportPdfService } from './lab-report-pdf.service';
import { LabScope, LabScopeService } from './lab-scope.service';
import {
  CatalogItemIdsDto,
  EnableCatalogDto,
  FindRequestsDto,
  LabelsDto,
  RejectSpecimenDto,
  ReopenDto,
  SaveResultsDto,
  PatientSexDto,
  OwnTestBodyDto,
  UpdateOwnTestBodyDto,
  RangesBodyDto,
  SignReportDto,
  SuggestDto,
  TechValidateDto,
  UpdateCatalogItemDto,
  WalkInDto,
} from './dto/lab.dto';

const uuid = new ParseUUIDPipe();
const SECTIONS = ['HEMATO', 'COAG', 'BIOCHIMIE', 'HORMONO', 'SEROLOGIE', 'IMMUNO', 'MICROBIO', 'PARASITO', 'URINES'];

/**
 * Laboratory staff. Every route checks the caller against THIS lab and the
 * branch they work in (x-branch-id; staff attached to a branch are held to it):
 *  - reading: any member of the lab
 *  - intake, tubes: MANAGE_LAB_ORDERS
 *  - results, technical validation: UPDATE_LAB_RESULTS
 *  - biological validation & signature: a doctor linked to the lab (biologist)
 *  - catalog & prices: MANAGE_SETTINGS
 * (owners and managers hold every staff permission).
 */
/** What a doctor linked to the lab (biologist) may do besides signing. */
const BIOLOGIST_PERMISSIONS = ['MANAGE_LAB_ORDERS', 'UPDATE_LAB_RESULTS', 'LAB_QUALITY', 'LAB_HOME_VISITS'];

@Controller('lab/:clinicId')
@UseGuards(AuthGuard)
@FacilityScoped()
export class LabController {
  constructor(
    private readonly catalog: LabCatalogService,
    private readonly orders: LabOrderService,
    private readonly labels: LabLabelPdfService,
    private readonly reports: LabReportService,
    private readonly reportPdf: LabReportPdfService,
    private readonly scopes: LabScopeService,
    private readonly access: PatientAccessService,
  ) {}

  private scope(req: any, clinicId: string, branch?: string): Promise<LabScope> {
    return this.scopes.resolve(req.user, clinicId, branch);
  }
  private async can(req: any, clinicId: string, permission: string) {
    if (await this.access.hasFacilityPermission(req.user, clinicId, permission)) return;
    // The biologist (doctor linked to this lab) handles requests and results himself too.
    if (BIOLOGIST_PERMISSIONS.includes(permission) && (await this.access.getFacilityDoctorId(req.user, clinicId))) return;
    throw new ForbiddenException(`Permission required: ${permission}`);
  }

  // ─── Me ────────────────────────────────────────────────────────────────────
  /** What the caller may do here (drives the buttons; the API enforces the same). */
  @Get('me')
  async me(@Param('clinicId', uuid) clinicId: string, @Headers('x-branch-id') branch: string, @Req() req: any) {
    const scope = await this.scope(req, clinicId, branch);
    const [orders, results, settings, doctorId] = await Promise.all([
      this.access.hasFacilityPermission(req.user, clinicId, 'MANAGE_LAB_ORDERS'),
      this.access.hasFacilityPermission(req.user, clinicId, 'UPDATE_LAB_RESULTS'),
      this.access.hasFacilityPermission(req.user, clinicId, 'MANAGE_SETTINGS'),
      this.access.getFacilityDoctorId(req.user, clinicId),
    ]);
    return { branchId: scope.branchId, manageOrders: orders || !!doctorId, enterResults: results || !!doctorId, manageCatalog: settings, sign: !!doctorId };
  }

  // ─── Dashboard ─────────────────────────────────────────────────────────────
  @Get('dashboard')
  async dashboard(@Param('clinicId', uuid) clinicId: string, @Headers('x-branch-id') branch: string, @Req() req: any) {
    return this.orders.dashboard(await this.scope(req, clinicId, branch));
  }

  // ─── Catalog (lab-wide) ────────────────────────────────────────────────────
  @RequireFeature('lis_catalog')
  @Get('master')
  async master(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.scope(req, clinicId);
    return this.catalog.master(clinicId);
  }
  @RequireFeature('lis_catalog')
  @Get('catalog')
  async listCatalog(@Param('clinicId', uuid) clinicId: string, @Query('all') all: string, @Req() req: any) {
    await this.scope(req, clinicId);
    return this.catalog.list(clinicId, all === '1' || all === 'true');
  }
  @RequireFeature('lis_catalog')
  @Post('catalog')
  async enable(@Param('clinicId', uuid) clinicId: string, @Body() dto: EnableCatalogDto, @Req() req: any) {
    await this.can(req, clinicId, 'LAB_CATALOG');
    return this.catalog.enable(clinicId, dto.entries);
  }
  @RequireFeature('lis_catalog')
  @Post('catalog/enable-all')
  async enableAll(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.can(req, clinicId, 'LAB_CATALOG');
    return this.catalog.enableAll(clinicId);
  }
  @RequireFeature('lis_catalog')
  @Patch('catalog/:itemId')
  async updateItem(
    @Param('clinicId', uuid) clinicId: string,
    @Param('itemId', uuid) itemId: string,
    @Body() dto: UpdateCatalogItemDto,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'LAB_CATALOG');
    return this.catalog.update(clinicId, itemId, dto);
  }
  /** A test the master catalog does not have (the lab's own code, unit and ranges). */
  @RequireFeature('lis_catalog')
  @Post('tests')
  async createOwnTest(@Param('clinicId', uuid) clinicId: string, @Body() dto: OwnTestBodyDto, @Req() req: any) {
    await this.can(req, clinicId, 'LAB_CATALOG');
    return this.catalog.createOwnTest(clinicId, dto as any);
  }
  @RequireFeature('lis_catalog')
  @Patch('tests/:testId')
  async updateOwnTest(
    @Param('clinicId', uuid) clinicId: string,
    @Param('testId', uuid) testId: string,
    @Body() dto: UpdateOwnTestBodyDto,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'LAB_CATALOG');
    return this.catalog.updateOwnTest(clinicId, testId, dto as any);
  }
  /** The lab's own reference ranges for any test (empty list = back to the master ranges). */
  @RequireFeature('lis_catalog')
  @Put('tests/:testId/ranges')
  async replaceRanges(
    @Param('clinicId', uuid) clinicId: string,
    @Param('testId', uuid) testId: string,
    @Body() dto: RangesBodyDto,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'LAB_CATALOG');
    return this.catalog.replaceRanges(clinicId, testId, dto.ranges as any);
  }
  @RequireFeature('lis_catalog')
  @Post('catalog/suggest')
  async suggest(@Param('clinicId', uuid) clinicId: string, @Body() dto: SuggestDto, @Req() req: any) {
    await this.scope(req, clinicId);
    return this.catalog.suggest(clinicId, dto.requested);
  }

  // ─── Requests ──────────────────────────────────────────────────────────────
  @RequireFeature('lis_requests')
  @Get('orders')
  async inbox(
    @Param('clinicId', uuid) clinicId: string,
    @Query('status') status: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    const allowed = ['SUBMITTED', 'SCHEDULED', 'RECEIVED', 'IN_PROGRESS', 'RESULT_READY', 'COMPLETED'];
    return this.orders.inbox(await this.scope(req, clinicId, branch), { status: allowed.includes(status) ? status : undefined });
  }
  @RequireFeature('lis_requests')
  @Get('requests/search')
  async findRequests(@Param('clinicId', uuid) clinicId: string, @Query() q: FindRequestsDto, @Headers('x-branch-id') branch: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    return this.orders.findRequests(await this.scope(req, clinicId, branch), q);
  }
  @RequireFeature('lis_requests')
  @Post('requests/:orderId/take-over')
  async takeOver(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    return this.orders.takeOver(await this.scope(req, clinicId, branch), orderId, req.user.sub);
  }
  @RequireFeature('lis_requests')
  @Post('orders')
  async walkIn(@Param('clinicId', uuid) clinicId: string, @Body() dto: WalkInDto, @Headers('x-branch-id') branch: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    return this.orders.createWalkIn(await this.scope(req, clinicId, branch), req.user.sub, dto);
  }
  @RequireFeature('lis_requests')
  @Get('orders/:orderId')
  async detail(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    return this.orders.orderDetail(await this.scope(req, clinicId, branch), orderId);
  }
  @RequireFeature('lis_requests')
  @Post('orders/:orderId/receive')
  async receive(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: CatalogItemIdsDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    return this.orders.receive(await this.scope(req, clinicId, branch), orderId, req.user.sub, dto.catalogItemIds);
  }

  // ─── Tubes ─────────────────────────────────────────────────────────────────
  @RequireFeature('lis_specimens')
  @Get('specimens/pending')
  async pending(@Param('clinicId', uuid) clinicId: string, @Headers('x-branch-id') branch: string, @Req() req: any) {
    return this.orders.pendingSpecimens(await this.scope(req, clinicId, branch));
  }
  @RequireFeature('lis_specimens')
  @Post('specimens/:specimenId/collect')
  async collect(
    @Param('clinicId', uuid) clinicId: string,
    @Param('specimenId', uuid) id: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    return this.orders.collect(await this.scope(req, clinicId, branch), id, req.user.sub);
  }
  @RequireFeature('lis_specimens')
  @Post('specimens/:specimenId/reject')
  async reject(
    @Param('clinicId', uuid) clinicId: string,
    @Param('specimenId', uuid) id: string,
    @Body() dto: RejectSpecimenDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    return this.orders.reject(await this.scope(req, clinicId, branch), id, dto.reason);
  }
  @RequireFeature('lis_specimens')
  @Post('orders/:orderId/labels')
  async printLabels(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: LabelsDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const data = await this.orders.labelData(await this.scope(req, clinicId, branch), orderId, dto.specimenIds);
    const pdf = await this.labels.render(data);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="etiquettes-${orderId.slice(0, 8)}.pdf"`,
      'Content-Length': pdf.length,
    });
    res.end(pdf);
  }

  // ─── Analysis ──────────────────────────────────────────────────────────────
  @RequireFeature('lis_worklist')
  @Get('worklist')
  async worklist(
    @Param('clinicId', uuid) clinicId: string,
    @Query('section') section: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    return this.orders.worklist(await this.scope(req, clinicId, branch), SECTIONS.includes(section) ? section : undefined);
  }
  @RequireFeature('lis_results')
  @Put('orders/:orderId/results')
  async saveResults(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: SaveResultsDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'UPDATE_LAB_RESULTS');
    return this.orders.saveResults(await this.scope(req, clinicId, branch), orderId, req.user.sub, dto.results);
  }
  /** Sex was unknown: record it (once) so sex-specific reference ranges apply. */
  @RequireFeature('lis_results')
  @Put('orders/:orderId/patient-sex')
  async setPatientSex(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: PatientSexDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'UPDATE_LAB_RESULTS');
    return this.orders.setPatientSex(await this.scope(req, clinicId, branch), orderId, req.user.sub, dto.gender);
  }
  @RequireFeature('lis_results')
  @Post('orders/:orderId/tech-validate')
  async techValidate(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: TechValidateDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'UPDATE_LAB_RESULTS');
    return this.orders.techValidate(await this.scope(req, clinicId, branch), orderId, req.user.sub, dto.itemIds);
  }

  // ─── Biologist: validation, signature, reports ─────────────────────────────
  @RequireFeature('lis_reports')
  @Get('to-sign')
  async toSign(@Param('clinicId', uuid) clinicId: string, @Headers('x-branch-id') branch: string, @Req() req: any) {
    return this.reports.toSign(await this.scope(req, clinicId, branch));
  }
  @RequireFeature('lis_reports')
  @Post('orders/:orderId/sign')
  async sign(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: SignReportDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    return this.reports.sign(await this.scope(req, clinicId, branch), orderId, req.user, dto);
  }
  @RequireFeature('lis_reports')
  @Post('orders/:orderId/reopen')
  async reopen(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Body() dto: ReopenDto,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    return this.reports.reopen(await this.scope(req, clinicId, branch), orderId, req.user, dto.itemIds, dto.reason);
  }
  @RequireFeature('lis_reports')
  @Get('orders/:orderId/report')
  async report(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
  ) {
    await this.orders.ownOrder(await this.scope(req, clinicId, branch), orderId);
    return this.reports.reportView(orderId);
  }
  @RequireFeature('lis_reports')
  @Get('orders/:orderId/report/pdf')
  async reportPdfRoute(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Headers('x-branch-id') branch: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    await this.orders.ownOrder(await this.scope(req, clinicId, branch), orderId);
    const { buffer, fileName } = await this.reportPdf.generate(orderId);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${fileName}"`, 'Content-Length': buffer.length });
    res.end(buffer);
  }
}
