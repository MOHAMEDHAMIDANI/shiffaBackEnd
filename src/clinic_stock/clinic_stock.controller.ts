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

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicStockDto,
  ) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
