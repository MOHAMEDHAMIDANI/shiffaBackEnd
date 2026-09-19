import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ParseUUIDPipe } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';

@Controller('clinic-medication-stock')
@UseGuards(AuthGuard)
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

  @Patch(':id')
  update(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicMedicationStockDto,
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
