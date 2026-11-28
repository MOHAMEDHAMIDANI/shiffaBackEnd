import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { InventoryService } from './inventory.service';
import { CountDto, CreateInventoryDto, InventoryExportDto, InventoryLinesQueryDto, ValidateInventoryDto } from './dto/inventory.dto';

/** Physical inventory (plan step 14). */
@ApiTags('Pharmacy · Inventory')
@ApiBearerAuth()
@Controller('pharmacy/inventory')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_INVENTORY)
@RequireFeature('inventory')
export class InventoryController {
  constructor(private readonly service: InventoryService) {}

  @Get('sessions')
  list(@PharmacyCtx() ctx: PharmacyContext) {
    return this.service.list(ctx);
  }

  /** Running counts — read by the POS / Stock / Dispensing banner. */
  @Get('active')
  @PharmacyPermission()
  active(@PharmacyCtx() ctx: PharmacyContext) {
    return this.service.active(ctx);
  }

  @Post('sessions')
  create(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateInventoryDto) {
    return this.service.create(ctx, dto);
  }

  @Get('sessions/:id')
  get(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(ctx, id);
  }

  @Get('sessions/:id/lines')
  lines(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: InventoryLinesQueryDto) {
    return this.service.lines(ctx, id, q);
  }

  @Post('sessions/:id/start')
  start(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.start(ctx, id);
  }

  @Post('sessions/:id/counts')
  count(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CountDto) {
    return this.service.count(ctx, id, dto);
  }

  @Post('sessions/:id/review')
  review(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.review(ctx, id);
  }

  @Post('sessions/:id/resume')
  resume(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.resume(ctx, id);
  }

  @Post('sessions/:id/validate')
  validate(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ValidateInventoryDto) {
    return this.service.validate(ctx, id, dto);
  }

  @Post('sessions/:id/cancel')
  cancel(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancel(ctx, id);
  }

  @Get('sessions/:id/sheet.pdf')
  sheet(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.pdf(ctx, id, 'sheet');
  }

  @Get('sessions/:id/valuation.pdf')
  valuation(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.pdf(ctx, id, 'valuation');
  }

  @Get('sessions/:id/variance')
  variance(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: InventoryExportDto) {
    return this.service.varianceExport(ctx, id, q.format ?? 'xlsx');
  }
}
