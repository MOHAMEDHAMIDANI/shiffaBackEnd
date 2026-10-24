import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ForbiddenException,
  Res,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BillingService } from './billing.service';
import { InvoicePdfService } from './invoice-pdf.service';
import { BillingReportsService } from './billing-reports.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { InvoiceEntity } from './entity/invoice.entity';
import {
  CreateInvoiceDto,
  UpdateInvoiceDto,
  AddInvoiceItemDto,
  RecordPaymentDto,
  CreatePriceListDto,
  CreateInsuranceProviderDto,
  CreateInsurancePlanDto,
  CreateCorporateAccountDto,
  CreateRefundDto,
  ApproveRefundDto,
} from './dto/billing.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import {
  GetUserClinicId,
  GetUserId,
} from 'src/common/decorators/user.decorator';

@ApiTags('Billing')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly pdfService: InvoicePdfService,
    private readonly reportsService: BillingReportsService,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
    private readonly patientAccessService: PatientAccessService,
  ) {}

  private async verifyClinicAccess(user: any, clinicId: string) {
    if (!clinicId || clinicId === 'undefined' || clinicId === 'null') {
      throw new BadRequestException('clinicId is required');
    }
    const allowed = await this.patientAccessService.canAccessClinic(
      user,
      clinicId,
    );
    if (!allowed) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
  }

  // ─── Reports ──────────────────────────────────────────────────────────────

  @Get('reports/revenue')
  async getRevenueReport(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('startDate') start: string,
    @Query('endDate') end: string,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.reportsService.getRevenueReport(
      clinicId,
      new Date(start),
      new Date(end),
      branchId,
      doctorId,
    );
  }

  @Get('reports/aging')
  async getAgingReport(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.reportsService.getAgingReport(clinicId, branchId, doctorId);
  }

  @Get('reports/collections')
  async getCollectionsReport(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('startDate') start: string,
    @Query('endDate') end: string,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.reportsService.getCollectionsSummary(
      clinicId,
      new Date(start),
      new Date(end),
      branchId,
      doctorId,
    );
  }

  @Get('reports/date-range')
  async getInvoiceDateRange(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.reportsService.getInvoiceDateRange(
      clinicId,
      branchId,
      doctorId,
    );
  }

  @Get('reports/doctors')
  async getDoctorPerformanceReport(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;
    return this.reportsService.getDoctorPerformanceReport(
      clinicId,
      branchId,
      start,
      end,
      doctorId,
    );
  }

  @Get('reports/patients')
  async getPatientBalanceReport(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.reportsService.getPatientBalanceReport(
      clinicId,
      branchId,
      doctorId,
    );
  }

  // ─── Invoices ─────────────────────────────────────────────────────────────

  @Get('my-invoices')
  async getMyInvoices(
    @GetUserId() userId: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') clinicId?: string,
  ) {
    if (!userId) return [];
    const patient = await this.patientRepo.findOne({
      where: { userId },
      select: ['id'],
    });
    if (!patient) return [];
    return this.billingService.findInvoicesForPatient(
      patient.id,
      branchId,
      clinicId,
    );
  }

  @Get('invoices/:id/pdf')
  async getInvoicePdf(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res,
  ) {
    let invoice: InvoiceEntity;
    if (clinicId) {
      invoice = await this.billingService.findInvoice(clinicId, id);
    } else {
      invoice = await this.billingService.findInvoiceById(id);
      // Verify patient access
      const patient = await this.patientRepo.findOne({
        where: { userId },
        select: ['id'],
      });
      if (!patient || invoice.patientId !== patient.id) {
        throw new ForbiddenException('Access to invoice denied');
      }
    }

    if (!invoice.pdfUrl) {
      const pdfUrl = await this.pdfService.generateAndUpload(invoice);
      invoice.pdfUrl = pdfUrl;
      await this.billingService.updateInvoicePdfUrl(
        invoice.clinicId,
        id,
        pdfUrl,
      );
    }

    const buffer = await this.pdfService.downloadAndDecrypt(invoice.pdfUrl);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename=invoice-${invoice.invoiceNumber || id}.pdf`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Post('invoices/:id/pdf/regenerate')
  async regenerateInvoicePdf(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const invoice = await this.billingService.findInvoice(clinicId, id);
    const pdfUrl = await this.pdfService.generateAndUpload(invoice);
    await this.billingService.updateInvoicePdfUrl(clinicId, id, pdfUrl);
    return { pdfUrl };
  }

  @Post('invoices')
  async createInvoice(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateInvoiceDto,
    @Req() req: any,
  ) {
    const cid = clinicId || dto.clinicId;
    await this.verifyClinicAccess(req.user, cid);
    if (dto.patientId) {
      const canAccess = await this.patientAccessService.canClinicalPatient(
        req.user,
        dto.patientId,
      );
      if (!canAccess) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
    }
    return this.billingService.createInvoice(cid, userId, dto);
  }

  @Get('invoices')
  async findInvoices(
    @GetUserClinicId() clinicId: string,
    @Req() req: any,
    @Query('patientId') patientId?: string,
    @Query('doctorId') doctorId?: string,
    @Query('visitId') visitId?: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') queryClinicId?: string,
  ) {
    const cid = clinicId || queryClinicId;
    await this.verifyClinicAccess(req.user, cid);
    if (patientId) {
      const canAccess = await this.patientAccessService.canReadPatient(
        req.user,
        patientId,
      );
      if (!canAccess) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
    }
    return this.billingService.findInvoices(
      cid,
      patientId,
      doctorId,
      visitId,
      branchId,
    );
  }

  @Get('invoices/:id')
  async findInvoice(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.billingService.findInvoice(clinicId, id);
  }

  @Patch('invoices/:id')
  updateInvoice(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInvoiceDto,
  ) {
    const cid = clinicId || (dto as any).clinicId; // In case it's in body
    if (!cid) throw new BadRequestException('clinicId is required');
    return this.billingService.updateInvoice(cid, id, userId, dto);
  }

  @Post('invoices/:id/cancel')
  cancelInvoice(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('reason') reason: string,
  ) {
    if (!reason)
      throw new BadRequestException('reason is required to cancel an invoice');
    return this.billingService.cancelInvoice(clinicId, id, userId, reason);
  }

  @Post('invoices/:id/finalize')
  finalizeInvoice(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.finalizeInvoice(clinicId, id, userId);
  }

  @Post('invoices/:id/items')
  addItem(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddInvoiceItemDto,
  ) {
    return this.billingService.addItem(clinicId, id, dto);
  }

  @Delete('invoices/:id/items/:itemId')
  removeItem(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.billingService.removeItem(clinicId, id, itemId);
  }

  @Patch('invoices/:id/finalize')
  @HttpCode(HttpStatus.OK)
  finalize(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.finalizeInvoice(clinicId, id, userId);
  }

  @Post('invoices/:id/payments')
  recordPayment(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPaymentDto,
  ) {
    return this.billingService.recordPayment(clinicId, id, userId, dto);
  }

  @Get('invoices/:id/payments')
  getPayments(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.getPayments(clinicId, id);
  }

  // ─── Refunds ──────────────────────────────────────────────────────────────

  @Post('refunds')
  createRefund(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateRefundDto,
  ) {
    return this.billingService.createRefund(clinicId, userId, dto);
  }

  @Patch('refunds/:id/approve')
  approveRefund(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.approveRefund(clinicId, id, userId);
  }

  @Patch('refunds/:id/reject')
  rejectRefund(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('notes') notes: string,
  ) {
    return this.billingService.rejectRefund(clinicId, id, userId, notes);
  }

  @Get('refunds')
  getRefunds(
    @GetUserClinicId() clinicId: string,
    @Query('invoiceId') invoiceId?: string,
  ) {
    return this.billingService.getRefunds(clinicId, invoiceId);
  }

  // ─── Price List ────────────────────────────────────────────────────────────

  @Post('price-list')
  createPriceListItem(
    @GetUserClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreatePriceListDto,
  ) {
    const cid = clinicId || dto.clinicId;
    if (!cid || cid === 'undefined' || cid === 'null') {
      throw new BadRequestException(
        'clinicId is required for price list items',
      );
    }
    return this.billingService.createPriceListItem(cid, userId, dto);
  }

  @Get('price-list')
  getPriceList(
    @GetUserClinicId() clinicId: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') queryClinicId?: string,
  ) {
    const cid = clinicId || queryClinicId;
    if (!cid) throw new BadRequestException('clinicId is required');
    return this.billingService.getPriceList(cid, branchId);
  }

  // ─── Insurance & Corporate ─────────────────────────────────────────────────

  @Get('insurance-providers')
  getInsuranceProviders() {
    return this.billingService.getInsuranceProviders();
  }

  @Get('corporate-accounts')
  getCorporateAccounts(
    @GetUserClinicId() clinicId: string,
    @Query('clinicId') queryClinicId?: string,
  ) {
    const cid = clinicId || queryClinicId;
    if (!cid) throw new BadRequestException('clinicId is required');
    return this.billingService.getCorporateAccounts(cid);
  }

  @Post('insurance-providers')
  createInsuranceProvider(@Body() dto: CreateInsuranceProviderDto) {
    return this.billingService.createInsuranceProvider(dto);
  }

  @Post('insurance-providers/:id/plans')
  createInsurancePlan(
    @Param('id') providerId: string,
    @Body() dto: CreateInsurancePlanDto,
  ) {
    return this.billingService.createInsurancePlan(providerId, dto);
  }

  @Post('corporate-accounts')
  createCorporateAccount(
    @GetUserClinicId() clinicId: string,
    @Body() dto: CreateCorporateAccountDto,
  ) {
    const cid = clinicId || dto.clinicId;
    if (!cid || cid === 'undefined' || cid === 'null') {
      throw new BadRequestException(
        'clinicId is required for corporate accounts',
      );
    }
    return this.billingService.createCorporateAccount(cid, dto);
  }

  // ─── Delete Operations ─────────────────────────────────────────────────────

  @Delete('price-list/:id')
  deletePriceListItem(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('clinicId') queryClinicId?: string,
  ) {
    const cid = clinicId || queryClinicId;
    if (!cid || cid === 'undefined' || cid === 'null') {
      throw new BadRequestException(
        'clinicId is required to delete price list item',
      );
    }
    return this.billingService.deletePriceListItem(cid, id);
  }

  @Delete('insurance-providers/:id')
  deleteInsuranceProvider(@Param('id', ParseUUIDPipe) id: string) {
    return this.billingService.deleteInsuranceProvider(id);
  }

  @Delete('insurance-providers/:providerId/plans/:id')
  deleteInsurancePlan(
    @Param('providerId', ParseUUIDPipe) providerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.deleteInsurancePlan(providerId, id);
  }

  @Delete('corporate-accounts/:id')
  deleteCorporateAccount(
    @GetUserClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('clinicId') queryClinicId?: string,
  ) {
    const cid = clinicId || queryClinicId;
    if (!cid || cid === 'undefined' || cid === 'null') {
      throw new BadRequestException(
        'clinicId is required to delete corporate account',
      );
    }
    return this.billingService.deleteCorporateAccount(cid, id);
  }
}
