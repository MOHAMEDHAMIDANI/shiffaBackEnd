import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
  Query,
  Req,
} from '@nestjs/common';
import { ParseUUIDPipe, BadRequestException } from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { AuthGuard } from '../auth/auth.guard';
import { ClinicStockService } from './clinic_stock.service';
import { CreateClinicStockDto } from './dto/create-clinic_stock.dto';
import { UpdateClinicStockDto } from './dto/update-clinic_stock.dto';

@Controller('clinic-stock')
@UseGuards(AuthGuard)
export class ClinicStockController {
  constructor(private readonly service: ClinicStockService) {}

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId' }, { kind: 'clinic', in: 'body', key: 'branchId', optional: true })
  @Post()
  create(@Body() dto: CreateClinicStockDto) {
    return this.service.create(dto);
  }

  @Get()
  @Scope(
    { kind: 'clinic', in: 'query', key: 'clinicId', optional: true },
    { kind: 'clinic', in: 'query', key: 'branchId', optional: true },
  )
  findAll(
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
  ) {
    if (!clinicId && !branchId) {
      throw new BadRequestException('clinicId or branchId is required');
    }
    if (branchId) {
      return this.service.findByBranchId(branchId);
    }
    if (clinicId) {
      return this.service.findByClinicId(clinicId);
    }
  }

  @Scope({ kind: 'stock_item', in: 'body', key: 'itemId' })
  @Post('movement')
  applyMovement(@Req() req: any, @Body() dto: any) {
    dto.userId = req.user?.sub;
    return this.service.applyMovement(dto);
  }

  @Scope({ kind: 'stock_item' })
  @Get(':id/history')
  getHistory(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findHistory(id);
  }

  @Scope({ kind: 'stock_item' })
  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('branch/:branchId/pending-returns')
  getPendingReturns(
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
  ) {
    return this.service.findPendingReturns(branchId);
  }

  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('branch/:branchId/audit')
  getAuditLog(
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
  ) {
    return this.service.findAuditLog(branchId);
  }

  @Scope({ kind: 'stock_item' })
  @Patch(':id')
  update(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicStockDto,
  ) {
    return this.service.update(id, dto, req.user?.sub);
  }

  @Scope({ kind: 'stock_item' })
  @Delete(':id')
  remove(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.remove(id, req.user?.sub);
  }
}
