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
import { ParseUUIDPipe } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { ClinicStockService } from './clinic_stock.service';
import { CreateClinicStockDto } from './dto/create-clinic_stock.dto';
import { UpdateClinicStockDto } from './dto/update-clinic_stock.dto';

@Controller('clinic-stock')
@UseGuards(AuthGuard)
export class ClinicStockController {
  constructor(private readonly service: ClinicStockService) {}

  @Post()
  create(@Body() dto: CreateClinicStockDto) {
    return this.service.create(dto);
  }

  @Get()
  findAll(
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
  ) {
    if (branchId) {
      return this.service.findByBranchId(branchId);
    }
    if (clinicId) {
      return this.service.findByClinicId(clinicId);
    }
    return this.service.findAll();
  }

  @Post('movement')
  applyMovement(@Req() req: any, @Body() dto: any) {
    dto.userId = req.user?.sub;
    return this.service.applyMovement(dto);
  }

  @Get(':id/history')
  getHistory(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findHistory(id);
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Get('branch/:branchId/pending-returns')
  getPendingReturns(
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
  ) {
    return this.service.findPendingReturns(branchId);
  }

  @Get('branch/:branchId/audit')
  getAuditLog(
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
  ) {
    return this.service.findAuditLog(branchId);
  }

  @Patch(':id')
  update(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicStockDto,
  ) {
    return this.service.update(id, dto, req.user?.sub);
  }

  @Delete(':id')
  remove(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.remove(id, req.user?.sub);
  }
}
