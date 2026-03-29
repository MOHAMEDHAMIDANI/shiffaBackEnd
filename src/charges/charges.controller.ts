import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Request } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { ChargesService } from './charges.service';
import {
  CreateChargeDto,
  UpdateChargeDto,
  FilterChargesDto,
  RecordPaymentDto,
  ReportQueryDto,
  CreateChargePresetDto,
  UpdateChargePresetDto,
} from './charges.dto';

@ApiTags('Gestion des Frais')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('charges')
export class ChargesController {
  constructor(private readonly chargesService: ChargesService) {}

  @Post()
  @ApiOperation({ summary: 'Créer une nouvelle charge/facture' })
  @ApiResponse({ status: 201, description: 'Charge créée avec succès' })
  create(@Body() dto: CreateChargeDto, @Req() req: Request) {
    const createdById = req.user?.sub;
    return this.chargesService.create(dto, createdById);
  }

  @Get('clinic/:clinicId')
  @ApiOperation({
    summary: "Lister toutes les charges d'une clinique (paginé + filtres)",
  })
  findAll(
    @Param('clinicId', ParseUUIDPipe) clinicId: string,
    @Query() filter: FilterChargesDto,
  ) {
    return this.chargesService.findAll(clinicId, filter);
  }

  @Get('clinic/:clinicId/dashboard')
  @ApiOperation({
    summary: "Statistiques du tableau de bord",
  })
  getDashboard(
    @Param('clinicId', ParseUUIDPipe) clinicId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.chargesService.getDashboardStats(clinicId, branchId);
  }

  @Get('clinic/:clinicId/report')
  @ApiOperation({ summary: 'Rapport de revenus par période' })
  getReport(
    @Param('clinicId', ParseUUIDPipe) clinicId: string,
    @Query() dto: ReportQueryDto,
  ) {
    return this.chargesService.getRevenueReport(clinicId, dto);
  }

  @Get('clinic/:clinicId/patient/:patientId')
  @ApiOperation({ summary: "Résumé complet des charges d'un patient" })
  getPatientSummary(
    @Param('clinicId', ParseUUIDPipe) clinicId: string,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    return this.chargesService.getPatientSummary(patientId, clinicId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtenir les détails d’une charge' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    // Service findOne already includes relations or we update it there
    return this.chargesService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Mettre à jour une charge' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChargeDto,
  ) {
    return this.chargesService.update(id, dto);
  }

  @Post(':id/payment')
  @ApiOperation({ summary: 'Enregistrer un paiement pour une charge' })
  recordPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPaymentDto,
  ) {
    return this.chargesService.recordPayment(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Supprimer une charge' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.chargesService.remove(id);
  }

  // ─── Presets ──────────────────────────────────────────────────────────────

  @Get('presets/:clinicId')
  @ApiOperation({ summary: "Lister les presets d'une clinique" })
  findAllPresets(@Param('clinicId', ParseUUIDPipe) clinicId: string) {
    return this.chargesService.findAllPresets(clinicId);
  }

  @Post('presets')
  @ApiOperation({ summary: 'Créer un nouveau preset' })
  createPreset(@Body() dto: CreateChargePresetDto) {
    return this.chargesService.createPreset(dto);
  }

  @Patch('presets/:id')
  @ApiOperation({ summary: 'Mettre à jour un preset' })
  updatePreset(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChargePresetDto,
  ) {
    return this.chargesService.updatePreset(id, dto);
  }

  @Delete('presets/:id')
  @ApiOperation({ summary: 'Supprimer un preset' })
  deletePreset(@Param('id', ParseUUIDPipe) id: string) {
    return this.chargesService.deletePreset(id);
  }
}
