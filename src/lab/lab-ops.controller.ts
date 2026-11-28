import { FacilityInvoiceDto } from 'src/radiology_booking/dto/radiology-booking.dto';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { FacilityScoped } from 'src/common/decorators/facility-scoped.decorator';
import {
  Body,
  Controller,
  Delete,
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
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { LabScopeService } from './lab-scope.service';
import { LabBillingService } from './lab-billing.service';
import { LabAnalyticsService } from './lab-analytics.service';
import { LabExtrasService } from './lab-extras.service';
import { DicomAgentService } from 'src/dicom_agent/dicom-agent.service';

const uuid = new ParseUUIDPipe();
const DAY = /^\d{4}-\d{2}-\d{2}$/;

class ChargeDto {
  @IsOptional() @IsUUID() conventionId?: string;
  @IsOptional() @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsIn(['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'CCP', 'BARIDIMOB', 'OTHER']) method?: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  @IsOptional() @IsBoolean() payLater?: boolean;
}
class CollectDto {
  @IsOptional() @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsIn(['CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_PAYMENT', 'CHEQUE', 'CCP', 'BARIDIMOB', 'OTHER']) method?: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
}
class ConventionDto {
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsIn(['CNAS', 'CASNOS', 'COMPANY', 'MUTUAL', 'OTHER']) type?: string;
  @IsOptional() @IsNumber() @Min(0) coveragePct?: number;
  @IsOptional() capPerExam?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class MaterialDto {
  @IsOptional() @IsUUID() testId?: string;
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsIn(['LOW', 'NORMAL', 'HIGH']) level?: string;
  @IsOptional() @IsString() @MaxLength(60) lot?: string;
  @IsOptional() @IsNumber() targetMean?: number;
  @IsOptional() @IsNumber() @Min(0.0001) targetSd?: number;
  @IsOptional() @Matches(DAY) expiresOn?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
class RunDto {
  @IsNumber() value: number;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}
class HomeVisitUpdateDto {
  @IsOptional() @IsIn(['SCHEDULED', 'DONE', 'CANCELLED']) status?: string;
  @IsOptional() @IsString() @MaxLength(40) scheduledAt?: string;
  @IsOptional() collectorUserId?: string | null;
  @IsOptional() @IsString() @MaxLength(300) cancelReason?: string;
}
class HomeSamplingDto {
  @IsBoolean() enabled: boolean;
}
class InstrumentDto {
  @IsString() @MaxLength(120) name: string;
  @IsIn(['ASTM', 'HL7']) protocol: string;
  @IsOptional() @IsInt() @Min(1024) @Max(65535) port?: number;
  @IsOptional() @IsString() @MaxLength(120) host?: string;
}
class CodeMapDto {
  @IsString() @MaxLength(40) code: string;
  @IsUUID() testId: string;
  @IsOptional() @IsNumber() @Min(0.000001) factor?: number;
}
class InstrumentUpdateDto {
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(1024) @Max(65535) port?: number;
  @IsOptional() @IsString() @MaxLength(120) host?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => CodeMapDto) codes?: CodeMapDto[];
}
class IngestRowDto {
  @IsString() @MaxLength(40) barcode: string;
  @IsString() @MaxLength(40) code: string;
  @IsOptional() value: string | number;
  @IsOptional() @IsString() @MaxLength(40) at?: string;
}
class IngestDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => IngestRowDto) results: IngestRowDto[];
}

/** Lab billing, analytics, quality control, home sampling and analyzers (phases B3/B4). */
/** What a doctor linked to the lab (biologist) may do besides signing. */
const BIOLOGIST_PERMISSIONS = ['MANAGE_LAB_ORDERS', 'UPDATE_LAB_RESULTS'];

@Controller('lab/:clinicId')
@UseGuards(AuthGuard)
@FacilityScoped()
export class LabOpsController {
  constructor(
    private readonly scopes: LabScopeService,
    private readonly billing: LabBillingService,
    private readonly analytics: LabAnalyticsService,
    private readonly extras: LabExtrasService,
    private readonly access: PatientAccessService,
  ) {}

  private scope(req: any, clinicId: string, branch?: string) {
    return this.scopes.resolve(req.user, clinicId, branch);
  }
  private async can(req: any, clinicId: string, permission: string) {
    if (await this.access.hasFacilityPermission(req.user, clinicId, permission)) return;
    // The biologist (doctor linked to this lab) handles requests and results himself too.
    if (BIOLOGIST_PERMISSIONS.includes(permission) && (await this.access.getFacilityDoctorId(req.user, clinicId))) return;
    throw new ForbiddenException(`Permission required: ${permission}`);
  }

  // ─── Billing ───────────────────────────────────────────────────────────────
  @Get('orders/:orderId/quote')
  async quote(@Param('clinicId', uuid) clinicId: string, @Param('orderId', uuid) orderId: string, @Query('conventionId') conventionId: string, @Headers('x-branch-id') b: string, @Req() req: any) {
    return this.billing.quote(await this.scope(req, clinicId, b), orderId, conventionId || null);
  }
  @Post('orders/:orderId/charge')
  async charge(@Param('clinicId', uuid) clinicId: string, @Param('orderId', uuid) orderId: string, @Body() dto: ChargeDto, @Headers('x-branch-id') b: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.charge(await this.scope(req, clinicId, b), orderId, req.user.sub, dto);
  }
  @RequireFeature('billing')
  @Get('billing/conventions')
  async conventions(@Param('clinicId', uuid) clinicId: string, @Query('all') all: string, @Req() req: any) {
    await this.scope(req, clinicId);
    return this.billing.facility.listConventions(clinicId, all === '1' || all === 'true');
  }
  @RequireFeature('billing')
  @Post('billing/conventions')
  async addConvention(@Param('clinicId', uuid) clinicId: string, @Body() dto: ConventionDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.billing.facility.saveConvention(clinicId, dto as any);
  }
  @RequireFeature('billing')
  @Patch('billing/conventions/:id')
  async editConvention(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Body() dto: ConventionDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.billing.facility.saveConvention(clinicId, dto as any, id);
  }
  @RequireFeature('billing')
  @Get('billing/day')
  async day(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    const day: any = await this.billing.facility.day(clinicId, date || new Date().toISOString().slice(0, 10));
    if (day?.invoices) day.invoices = await this.billing.labelRows(day.invoices);
    return day;
  }
  @RequireFeature('billing')
  @Get('billing/unpaid')
  async unpaid(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.labelRows(await this.billing.facility.unpaid(clinicId));
  }
  @RequireFeature('billing')
  @Get('billing/statement')
  async statement(@Param('clinicId', uuid) clinicId: string, @Query('conventionId') conventionId: string, @Query('month') month: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.facility.conventionStatement(clinicId, conventionId, month);
  }
  // Same routes as the radiology cashier (shared billing page).
  @RequireFeature('billing')
  @Get('billing/conventions/:id/statement')
  async statementById(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Query('month') month: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.facility.conventionStatement(clinicId, id, month);
  }
  @RequireFeature('billing')
  @Get('billing/invoices')
  async invoices(@Param('clinicId', uuid) clinicId: string, @Query('from') from: string, @Query('to') to: string, @Query('status') status: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.labelRows(await this.billing.facility.invoices(clinicId, from, to, status));
  }
  /** Cashier invoice from the lab's own catalog (tests / panels at their catalog price). */
  @RequireFeature('billing')
  @Post('billing/invoices')
  async createInvoice(@Param('clinicId', uuid) clinicId: string, @Body() dto: FacilityInvoiceDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.facility.facilityInvoice(clinicId, req.user.sub, 'LAB', dto);
  }
  @RequireFeature('billing')
  @Get('billing/report')
  async report(@Param('clinicId', uuid) clinicId: string, @Query('from') from: string, @Query('to') to: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.facility.report(clinicId, from, to);
  }
  @RequireFeature('billing')
  @Get('billing/settings')
  async billingSettings(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.scope(req, clinicId);
    return { policy: await this.billing.facility.getPolicy(clinicId) };
  }
  @RequireFeature('billing')
  @Put('billing/settings')
  async setBillingSettings(@Param('clinicId', uuid) clinicId: string, @Body() body: { policy: any }, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.billing.facility.setPolicy(clinicId, body?.policy);
  }
  @RequireFeature('billing')
  @Post('billing/invoices/:invoiceId/collect')
  async collect(@Param('clinicId', uuid) clinicId: string, @Param('invoiceId', uuid) id: string, @Body() dto: CollectDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.facility.collect(clinicId, id, req.user.sub, dto as any);
  }

  // ─── Analytics ─────────────────────────────────────────────────────────────
  @RequireFeature('analytics')
  @Get('analytics')
  async stats(@Param('clinicId', uuid) clinicId: string, @Query('from') from: string, @Query('to') to: string, @Headers('x-branch-id') b: string, @Req() req: any) {
    const scope = await this.scope(req, clinicId, b);
    await this.can(req, clinicId, 'VIEW_ANALYTICS');
    return this.analytics.overview(scope, from, to);
  }

  // ─── Quality control ───────────────────────────────────────────────────────
  @RequireFeature('lis_qc')
  @Get('qc/materials')
  async materials(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.scope(req, clinicId);
    return this.extras.qcMaterials(clinicId);
  }
  @RequireFeature('lis_qc')
  @Post('qc/materials')
  async addMaterial(@Param('clinicId', uuid) clinicId: string, @Body() dto: MaterialDto, @Req() req: any) {
    await this.can(req, clinicId, 'UPDATE_LAB_RESULTS');
    return this.extras.saveMaterial(clinicId, dto);
  }
  @RequireFeature('lis_qc')
  @Patch('qc/materials/:id')
  async editMaterial(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Body() dto: MaterialDto, @Req() req: any) {
    await this.can(req, clinicId, 'UPDATE_LAB_RESULTS');
    return this.extras.saveMaterial(clinicId, dto, id);
  }
  @RequireFeature('lis_qc')
  @Post('qc/materials/:id/runs')
  async run(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Body() dto: RunDto, @Req() req: any) {
    await this.can(req, clinicId, 'UPDATE_LAB_RESULTS');
    return this.extras.addRun(clinicId, id, req.user.sub, dto.value, dto.comment);
  }
  @RequireFeature('lis_qc')
  @Get('qc/materials/:id/chart')
  async chart(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Req() req: any) {
    await this.scope(req, clinicId);
    return this.extras.qcChart(clinicId, id);
  }

  // ─── Home sampling ─────────────────────────────────────────────────────────
  @Get('settings/home-sampling')
  async homeStatus(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.scope(req, clinicId);
    return this.extras.homeSamplingStatus(clinicId);
  }
  @Put('settings/home-sampling')
  async setHome(@Param('clinicId', uuid) clinicId: string, @Body() dto: HomeSamplingDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.extras.setHomeSampling(clinicId, dto.enabled);
  }
  @RequireFeature('lis_home_sampling')
  @Get('home-visits')
  async homeVisits(@Param('clinicId', uuid) clinicId: string, @Query('status') status: string, @Headers('x-branch-id') b: string, @Req() req: any) {
    const ok = ['REQUESTED', 'SCHEDULED', 'DONE', 'CANCELLED'];
    return this.extras.labHomeVisits(await this.scope(req, clinicId, b), ok.includes(status) ? status : undefined);
  }
  @RequireFeature('lis_home_sampling')
  @Patch('home-visits/:id')
  async homeVisit(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Body() dto: HomeVisitUpdateDto, @Headers('x-branch-id') b: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    return this.extras.updateHomeVisit(await this.scope(req, clinicId, b), id, dto);
  }

  // ─── Analyzers ─────────────────────────────────────────────────────────────
  @RequireFeature('lis_analyzers')
  @Get('instruments')
  async instruments(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.extras.instruments(clinicId);
  }
  @RequireFeature('lis_analyzers')
  @Post('instruments')
  async addInstrument(@Param('clinicId', uuid) clinicId: string, @Body() dto: InstrumentDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.extras.createInstrument(clinicId, dto.name, dto.protocol, dto.port, dto.host);
  }
  @RequireFeature('lis_analyzers')
  @Patch('instruments/:id')
  async editInstrument(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Body() dto: InstrumentUpdateDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.extras.updateInstrument(clinicId, id, dto);
  }
  @RequireFeature('lis_analyzers')
  @Delete('instruments/:id')
  async removeInstrument(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.extras.deleteInstrument(clinicId, id);
  }
}

/** Analyzer results pushed by the Shiffa gateway (authenticated by the analyzer key). */
@Controller('lab-instrument')
export class LabInstrumentController {
  constructor(
    private readonly extras: LabExtrasService,
    private readonly agents: DicomAgentService,
  ) {}

  /** The paired Shiffa Gateway pulls its analyzer list (no hand-edited analyzers.json). */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('gateway/instruments')
  async gatewayInstruments(@Headers('x-clinic-id') clinicId: string, @Headers('x-agent-secret') secret: string) {
    const clinic = await this.agents.verifyAgentSecret(clinicId, secret);
    return this.extras.gatewayInstruments(clinic.id);
  }

  /** Results from an analyzer, pushed by the facility's paired gateway. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Post('gateway/:instrumentId/results')
  async gatewayResults(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Param('instrumentId', uuid) instrumentId: string,
    @Body() dto: IngestDto,
  ) {
    const clinic = await this.agents.verifyAgentSecret(clinicId, secret);
    return this.extras.ingestFromGateway(clinic.id, instrumentId, dto.results);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Post('results')
  ingest(@Headers('x-lab-instrument-key') key: string, @Body() dto: IngestDto) {
    return this.extras.ingest(key, dto.results);
  }
}
