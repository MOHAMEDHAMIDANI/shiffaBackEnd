import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ParseUUIDPipe } from '@nestjs/common';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';

@Controller('clinic-medication-stock')
export class ClinicMedicationStockController {
  constructor(private readonly service: ClinicMedicationStockService) {}

  @Post()
  create(@Body() dto: CreateClinicMedicationStockDto) {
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
    @Body() dto: UpdateClinicMedicationStockDto,
  ) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
