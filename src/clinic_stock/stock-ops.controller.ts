import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthGuard } from 'src/auth/auth.guard';
import { Scope } from 'src/common/scope/scope.decorator';
import { StockOpsService } from './stock-ops.service';

class CreateLocationDto {
  @IsUUID() clinicId: string;
  @IsUUID() branchId: string;
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsIn(['SERVICE', 'WARD']) kind?: 'SERVICE' | 'WARD';
  @IsOptional() @IsUUID() serviceId?: string;
  @IsOptional() @IsUUID() wardId?: string;
}
class TransferDto {
  @IsUUID() branchId: string;
  @IsIn(['SUPPLY', 'MEDICATION']) itemType: 'SUPPLY' | 'MEDICATION';
  @IsUUID() itemId: string;
  @Type(() => Number) @IsInt() @Min(1) quantity: number;
  @IsOptional() @IsUUID() toLocationId?: string | null;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
class FefoDto {
  @IsUUID() branchId: string;
  @IsOptional() @IsUUID() locationId?: string;
  @IsOptional() @IsUUID() medicationId?: string;
  @IsOptional() @IsString() @MaxLength(255) name?: string;
  @Type(() => Number) @IsInt() @Min(1) quantity: number;
  @IsOptional() @IsString() @MaxLength(100) reason?: string;
  @IsOptional() @IsUUID() recipientUserId?: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

/** Locations, journal, reorder, transfers and FEFO on the clinic / hospital stock. */
@Controller('clinic-stock-ops')
@UseGuards(AuthGuard)
export class StockOpsController {
  constructor(private readonly ops: StockOpsService) {}

  @Scope({ kind: 'clinic', in: 'query', key: 'branchId' })
  @Get('locations')
  locations(@Query('branchId', ParseUUIDPipe) branchId: string) {
    return this.ops.locations(branchId);
  }

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId' }, { kind: 'clinic', in: 'body', key: 'branchId' })
  @Post('locations')
  createLocation(@Body() dto: CreateLocationDto) {
    return this.ops.createLocation(dto);
  }

  @Scope({ kind: 'clinic', in: 'query', key: 'branchId' })
  @Post('locations/:id/archive')
  archiveLocation(@Param('id', ParseUUIDPipe) id: string, @Query('branchId', ParseUUIDPipe) branchId: string) {
    return this.ops.archiveLocation(id, branchId);
  }

  /** Supplies + medications in one list; locationId = a location id, 'MAIN', or empty (all) */
  @Scope({ kind: 'clinic', in: 'query', key: 'branchId' })
  @Get('items')
  items(@Query('branchId', ParseUUIDPipe) branchId: string, @Query('locationId') locationId?: string) {
    return this.ops.overview(branchId, locationId || null);
  }

  @Scope({ kind: 'clinic', in: 'query', key: 'branchId' })
  @Get('movements')
  movements(
    @Query('branchId', ParseUUIDPipe) branchId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('itemType') itemType?: string,
    @Query('type') type?: string,
    @Query('page') page?: string,
  ) {
    return this.ops.movements(branchId, { from, to, itemType, type, page: Number(page) || 1 });
  }

  @Scope({ kind: 'clinic', in: 'query', key: 'branchId' })
  @Get('reorder')
  reorder(@Query('branchId', ParseUUIDPipe) branchId: string) {
    return this.ops.reorder(branchId);
  }

  @Scope({ kind: 'clinic', in: 'body', key: 'branchId' })
  @Post('transfer')
  transfer(@Req() req: any, @Body() dto: TransferDto) {
    return this.ops.transfer(req.user.sub, dto);
  }

  @Scope({ kind: 'clinic', in: 'body', key: 'branchId' })
  @Post('fefo-withdraw')
  fefo(@Req() req: any, @Body() dto: FefoDto) {
    return this.ops.fefoWithdraw(req.user.sub, dto);
  }
}
