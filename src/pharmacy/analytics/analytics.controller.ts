import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { PharmacyAnalyticsService } from './analytics.service';
import { PharmacyReportsService } from './pharmacy-reports.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

class RangeDto {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string;
}
class SeriesDto extends RangeDto {
  @ApiPropertyOptional({ enum: ['day', 'week', 'month'] }) @IsOptional() @IsIn(['day', 'week', 'month']) granularity?: 'day' | 'week' | 'month';
}
class TopDto extends RangeDto {
  @ApiPropertyOptional({ enum: ['revenue', 'qty', 'margin'] }) @IsOptional() @IsIn(['revenue', 'qty', 'margin']) by?: 'revenue' | 'qty' | 'margin';
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
class ReportDto extends RangeDto {
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
  @ApiPropertyOptional({ description: 'Stock valuation at this date' }) @IsOptional() @Matches(DATE) asOf?: string;
  @ApiPropertyOptional({ description: 'Expiry window in days' }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(730) days?: number;
}

/** Statistics and reports (plan step 16). */
@ApiTags('Pharmacy · Analytics')
@ApiBearerAuth()
@Controller('pharmacy/analytics')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_REPORTS)
export class PharmacyAnalyticsController {
  constructor(
    private readonly analytics: PharmacyAnalyticsService,
    private readonly reports: PharmacyReportsService,
  ) {}

  /** Home dashboard: every pharmacy member sees it. */
  @Get('dashboard')
  @PharmacyPermission()
  dashboard(@PharmacyCtx() ctx: PharmacyContext) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.dashboard(ctx));
  }

  @Get('summary')
  summary(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.summary(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('sales-over-time')
  salesOverTime(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SeriesDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.salesOverTime(ctx, q.from, q.to, q.granularity));
  }

  @RequireFeature('analytics')
  @Get('payment-mix')
  paymentMix(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.paymentMix(ctx, q));
  }

  @RequireFeature('analytics')
  @Get('top-products')
  topProducts(@PharmacyCtx() ctx: PharmacyContext, @Query() q: TopDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.topProducts(ctx, q.from, q.to, q.by, q.limit));
  }

  @RequireFeature('analytics')
  @Get('abc')
  abc(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.abc(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('families')
  families(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.families(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('hourly-heatmap')
  heatmap(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.hourlyHeatmap(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('staff')
  staff(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.staff(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('suppliers')
  suppliers(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.suppliers(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('stock-health')
  stockHealth(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.stockHealth(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('rx-funnel')
  rxFunnel(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.rxFunnel(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('prescribers')
  prescribers(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.prescribers(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('patients')
  patients(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.patients(ctx, q.from, q.to));
  }

  @RequireFeature('analytics')
  @Get('chifa')
  chifa(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RangeDto) {
    return this.analytics.forBranch(ctx.branchId, () => this.analytics.chifa(ctx, q.from, q.to));
  }

  // ── Downloadable reports ───────────────────────────────────────────────

  @RequireFeature('analytics')
  @Get('reports/stock-valuation')
  stockValuation(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ReportDto) {
    return this.reports.stockValuation(ctx, q.asOf, q.format ?? 'xlsx');
  }

  @RequireFeature('analytics')
  @Get('reports/expiry')
  expiry(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ReportDto) {
    return this.reports.expiry(ctx, q.days, q.format ?? 'xlsx');
  }

  @RequireFeature('analytics')
  @Get('reports/purchases')
  purchases(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ReportDto) {
    return this.reports.purchases(ctx, q.from, q.to, q.format ?? 'xlsx');
  }

  @RequireFeature('analytics')
  @Get('reports/chifa-receivables')
  chifaReceivables(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ReportDto) {
    return this.reports.chifaReceivables(ctx, q.format ?? 'xlsx');
  }

  @RequireFeature('analytics')
  @Get('reports/vat')
  vat(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ReportDto) {
    return this.reports.vat(ctx, q.from, q.to, q.format ?? 'xlsx');
  }
}
