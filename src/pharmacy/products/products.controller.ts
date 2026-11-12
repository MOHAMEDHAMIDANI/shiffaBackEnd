import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import {
  PharmacyAccessGuard,
  PharmacyContext,
  PharmacyCtx,
  PharmacyPermission,
} from '../common/pharmacy-access.guard';
import { ProductsService } from './products.service';
import {
  CreateFromCatalogDto,
  CreateProductDto,
  LookupQueryDto,
  ProductQueryDto,
  SearchQueryDto,
  UpdateLotDto,
  UpdateProductDto,
  LinkBarcodeDto,
} from './dto/product.dto';

/** Product cards, lots and catalog search (XpertPharm plan step 02). */
@ApiTags('Pharmacy · Products')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(AuthGuard, PharmacyAccessGuard)
export class ProductsController {
  constructor(private readonly service: ProductsService) {}

  @Get('products')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK, P.PHARMACY_POS, P.PHARMACY_PURCHASING, P.PHARMACY_REPORTS)
  list(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ProductQueryDto) {
    return this.service.list(ctx.clinicId, q, ctx.branchId);
  }

  /** Exact barcode / internal / legacy code lookup (POS, scans). */
  @Get('products/lookup')
  @PharmacyPermission(P.PHARMACY_POS, P.DISPENSE_MEDICATION, P.MANAGE_PHARMACY_STOCK, P.PHARMACY_PURCHASING, P.PHARMACY_INVENTORY)
  lookup(@PharmacyCtx() ctx: PharmacyContext, @Query() q: LookupQueryDto) {
    return this.service.lookup(ctx.clinicId, q.code, q.batch, q.expiry);
  }

  /** Scan-to-link: attach an unknown barcode to a product. */
  @Post('products/:id/barcodes')
  @PharmacyPermission(P.PHARMACY_POS, P.DISPENSE_MEDICATION, P.MANAGE_PHARMACY_STOCK, P.PHARMACY_PURCHASING, P.PHARMACY_INVENTORY)
  linkBarcode(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkBarcodeDto) {
    return this.service.linkBarcode(ctx.clinicId, ctx.userId, id, dto.code);
  }

  /** Autocomplete (top N). */
  @Get('products/search')
  @PharmacyPermission(P.PHARMACY_POS, P.DISPENSE_MEDICATION, P.MANAGE_PHARMACY_STOCK, P.PHARMACY_PURCHASING, P.PHARMACY_INVENTORY)
  search(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SearchQueryDto) {
    return this.service.search(ctx.clinicId, q.q, q.limit);
  }

  @Get('products/:id')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK, P.PHARMACY_POS, P.PHARMACY_PURCHASING)
  get(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(ctx.clinicId, id, ctx.branchId);
  }

  @Get('products/:id/lots')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK, P.PHARMACY_POS, P.DISPENSE_MEDICATION, P.PHARMACY_PURCHASING)
  lots(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.listLots(ctx.clinicId, id);
  }

  @Post('products')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK)
  create(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateProductDto) {
    return this.service.create(ctx, dto);
  }

  @Post('products/from-catalog')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK)
  createFromCatalog(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateFromCatalogDto) {
    return this.service.createFromCatalog(ctx, dto.medicationIds);
  }

  /** Price fields additionally require PHARMACY_PRICING (checked in the service). */
  @Patch('products/:id')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK, P.PHARMACY_PRICING)
  update(
    @PharmacyCtx() ctx: PharmacyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.service.update(ctx, id, dto);
  }

  @Delete('products/:id')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK)
  remove(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(ctx, id);
  }

  /** Lot corrections (batch, expiry, PPA, quarantine) — audited in the ledger. */
  @Patch('lots/:id')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK)
  updateLot(
    @PharmacyCtx() ctx: PharmacyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLotDto,
  ) {
    return this.service.updateLot(ctx, id, dto);
  }

  /** National nomenclature search, flagged with products I already have. */
  @Get('catalog/search')
  @PharmacyPermission()
  searchCatalog(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SearchQueryDto) {
    return this.service.searchCatalog(ctx.clinicId, q.q, q.limit);
  }
}
