import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import {
  PharmacyAccessGuard,
  PharmacyContext,
  PharmacyCtx,
  PharmacyPermission,
} from '../common/pharmacy-access.guard';
import { LegacyStockMigrationService } from './legacy-stock-migration.service';
import { FileImportService, ReviewDecision } from './file-import.service';
import { IMPORT_FIELDS, ImportType } from './import-presets';

const TYPES = Object.keys(IMPORT_FIELDS) as ImportType[];

class ValidateImportDto {
  @IsObject() mapping: Record<string, string>;
  @IsOptional() @IsIn(['SET', 'ADD']) mode?: 'SET' | 'ADD';
  @IsOptional() updateExisting?: boolean;
}

class CommitImportDto {
  @IsOptional() @IsObject() decisions?: Record<string, ReviewDecision>;
}

/** Data migration & import (XpertPharm plan step 17). Owner-level (PHARMACY_IMPORT). */
@ApiTags('Pharmacy · Import')
@ApiBearerAuth()
@RequireFeature('pharmacy_import')
@Controller('pharmacy/import')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_IMPORT)
export class ImportController {
  constructor(
    private readonly legacy: LegacyStockMigrationService,
    private readonly files: FileImportService,
  ) {}

  // ── Existing Shiffa stock ──────────────────────────────────────────────
  @RequireFeature('inventory')
  @Get('legacy-stock')
  legacyStatus(@PharmacyCtx() ctx: PharmacyContext) {
    return this.legacy.status(ctx.clinicId);
  }

  @RequireFeature('inventory')
  @Post('legacy-stock')
  migrateLegacy(@PharmacyCtx() ctx: PharmacyContext) {
    return this.legacy.migrate(ctx);
  }

  // ── File import wizard ─────────────────────────────────────────────────
  @Get('templates/:type')
  template(@Param('type') type: string) {
    if (!TYPES.includes(type as ImportType)) throw new BadRequestException('Unknown import type');
    return this.files.template(type as ImportType);
  }

  @Get('jobs')
  jobs(@PharmacyCtx() ctx: PharmacyContext) {
    return this.files.list(ctx.clinicId);
  }

  /** Step 1: upload (.xlsx / .xls / .csv, ≤ 20 MB) → headers + suggested mapping. */
  @Post('jobs')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  upload(
    @PharmacyCtx() ctx: PharmacyContext,
    @Query('type') type: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!TYPES.includes(type as ImportType)) throw new BadRequestException('Unknown import type');
    if (!file) throw new BadRequestException('No file uploaded');
    return this.files.upload(ctx, type as ImportType, file);
  }

  @Get('jobs/:id')
  job(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.files.get(ctx.clinicId, id);
  }

  /** Step 2: mapping + dry run (nothing is written). */
  @Post('jobs/:id/validate')
  validate(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ValidateImportDto) {
    return this.files.validate(ctx, id, dto.mapping, { mode: dto.mode, updateExisting: dto.updateExisting });
  }

  /** Step 3: import, with the user's decisions for rows needing review. */
  @Post('jobs/:id/commit')
  commit(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CommitImportDto) {
    return this.files.commit(ctx, id, dto.decisions ?? {});
  }

  @Post('jobs/:id/cancel')
  cancel(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.files.cancel(ctx.clinicId, id);
  }

  @Get('jobs/:id/issues')
  issues(
    @PharmacyCtx() ctx: PharmacyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('format') format: 'csv' | 'xlsx' | 'pdf' = 'xlsx',
  ) {
    return this.files.issuesExport(ctx.clinicId, id, format === 'csv' ? 'csv' : 'xlsx');
  }
}
