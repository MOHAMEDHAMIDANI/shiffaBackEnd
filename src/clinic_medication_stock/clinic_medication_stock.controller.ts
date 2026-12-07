import {
  Body,
  Controller,
  ForbiddenException,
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
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('clinic-medication-stock')
@UseGuards(AuthGuard)
@AuthorizedInHandler('assertClinicAccess / assertItemAccess in every handler')
export class ClinicMedicationStockController {
  constructor(
    private readonly service: ClinicMedicationStockService,
    private readonly access: PatientAccessService,
  ) {}

  /** Throws unless the caller is affiliated with the clinic (or branch) owning the stock. */
  private async assertClinicAccess(user: any, clinicOrBranchId?: string) {
    if (!clinicOrBranchId || !(await this.access.canAccessClinic(user, clinicOrBranchId))) {
      throw new ForbiddenException('You do not have access to this clinic stock');
    }
  }

  private async assertItemAccess(user: any, id: string) {
    const item = await this.service.findOne(id);
    await this.assertClinicAccess(user, item?.clinicId);
    return item;
  }

  @Post()
  async create(@Req() req: any, @Body() dto: CreateClinicMedicationStockDto) {
    await this.assertClinicAccess(req.user, dto.clinicId);
    return this.service.create(dto);
  }

  @Get()
  async findAll(
    @Req() req: any,
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
  ) {
    if (branchId) {
      await this.assertClinicAccess(req.user, branchId);
      return this.service.findByBranchId(branchId);
    }
    if (clinicId) {
      await this.assertClinicAccess(req.user, clinicId);
      return this.service.findByClinicId(clinicId);
    }
    // Unscoped listing is platform-admin only.
    if (!this.access.isPlatformAdmin(req.user)) {
      throw new ForbiddenException('clinicId or branchId is required');
    }
    return this.service.findAll();
  }

  @Post('movement')
  async applyMovement(@Req() req: any, @Body() dto: any) {
    await this.assertItemAccess(req.user, dto?.itemId);
    dto.userId = req.user?.sub;
    return this.service.applyMovement(dto);
  }

  @Get(':id/history')
  async getHistory(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    await this.assertItemAccess(req.user, id);
    return this.service.findHistory(id);
  }

  @Get(':id')
  async findOne(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.assertItemAccess(req.user, id);
  }

  @Patch(':id')
  async update(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicMedicationStockDto,
  ) {
    await this.assertItemAccess(req.user, id);
    return this.service.update(id, dto, req.user?.sub);
  }

  @Delete(':id')
  async remove(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    await this.assertItemAccess(req.user, id);
    return this.service.remove(id, req.user?.sub);
  }
}
