import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PharmacyService } from './pharmacy.service';
import { Public } from 'src/common/decorators/public.decorator';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { Patch } from '@nestjs/common';

@Controller('pharmacy')
@UseGuards(AuthGuard, RolesGuard)
export class PharmacyController {
  constructor(private readonly pharmacyService: PharmacyService) {}

  @Post()
  @Roles(role_type.PHARMACY_OWNER)
  async create(@Req() req: any, @Body() body: any) {
    return this.pharmacyService.create(req.user.sub, body);
  }

  @Get('my')
  @Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
  async getMyPharmacies(@Req() req: any) {
    return this.pharmacyService.findByOwner(req.user.sub);
  }

  @Get('search')
  @Public()
  async search(
    @Query('q') q: string,
    @Query('latitude') lat?: string,
    @Query('longitude') lng?: string,
    @Query('radius') radius?: string,
    @Query('limit') limit?: string,
  ) {
    return this.pharmacyService.search(
      q,
      lat ? Number(lat) : undefined,
      lng ? Number(lng) : undefined,
      radius ? Number(radius) : 10,
      limit ? Number(limit) : 20,
    );
  }

  @Get(':id')
  @Public()
  async findById(@Param('id') id: string) {
    return this.pharmacyService.findById(id);
  }

  @Patch(':id')
  @Roles(role_type.PHARMACY_OWNER)
  async update(@Param('id') id: string, @Body() body: any) {
    return this.pharmacyService.update(id, body);
  }

  @Delete(':id')
  @Roles(role_type.PHARMACY_OWNER)
  async delete(@Param('id') id: string) {
    return this.pharmacyService.softDelete(id);
  }

  // Branch Endpoints
  @Post(':pharmacyId/branches')
  @Roles(role_type.PHARMACY_OWNER)
  async createBranch(
    @Param('pharmacyId') pharmacyId: string,
    @Body() body: any,
  ) {
    return this.pharmacyService.createBranch(pharmacyId, body);
  }

  @Patch('branches/:branchId')
  @Roles(role_type.PHARMACY_OWNER)
  async updateBranch(@Param('branchId') branchId: string, @Body() body: any) {
    return this.pharmacyService.updateBranch(branchId, body);
  }

  @Delete('branches/:branchId')
  @Roles(role_type.PHARMACY_OWNER)
  async deleteBranch(@Param('branchId') branchId: string) {
    return this.pharmacyService.removeBranch(branchId);
  }

  @Get(':pharmacyId/branches')
  @Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
  async findAllBranches(@Param('pharmacyId') pharmacyId: string) {
    return this.pharmacyService.findAllBranches(pharmacyId);
  }

  @Get('branches/:branchId/inventory')
  @Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
  async findAllBranchInventory(@Param('branchId') branchId: string) {
    return this.pharmacyService.findAllBranchInventory(branchId);
  }

  @Get('branches/:branchId/stats')
  @Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
  async getStats(@Param('branchId') branchId: string) {
    return this.pharmacyService.getStats(branchId);
  }

  @Post(':pharmacyId/:branchId/stock')
  @Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
  async addStock(
    @Param('pharmacyId') pharmacyId: string,
    @Param('branchId') branchId: string,
    @Body() body: any,
  ) {
    return this.pharmacyService.addStock(pharmacyId, branchId, body);
  }

  @Patch('branches/stock/:stockId')
  @Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
  async updateStock(@Param('stockId') stockId: string, @Body() body: any) {
    return this.pharmacyService.updateStock(stockId, body);
  }

  @Delete('branches/stock/:stockId')
  @Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
  async deleteStock(@Param('stockId') stockId: string) {
    return this.pharmacyService.deleteStock(stockId);
  }
}
