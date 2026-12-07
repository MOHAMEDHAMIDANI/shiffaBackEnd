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
import { FacilityScoped } from 'src/common/decorators/facility-scoped.decorator';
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
  CollectDto,
  CancelPaymentDto,
  UpdatePriceListDto,
} from './dto/billing.dto';
import { ReceiptPdfService, receiptNumber } from './receipt-pdf.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { GetUserId } from 'src/common/decorators/user.decorator';
import {
  BillingClinicGuard,
  BillingClinicId,
  BillingNoFacility,
  BillingPlatformAdmin,
} from './billing-clinic.guard';

@ApiTags('Billing')
@ApiBearerAuth()
@UseGuards(AuthGuard, BillingClinicGuard)
@FacilityScoped() // BillingClinicGuard: facility membership, MANAGE_BILLING for writes
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly pdfService: InvoicePdfService,
    private readonly reportsService: BillingReportsService,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
    private readonly patientAccessService: PatientAccessService,
    private readonly receiptPdf: ReceiptPdfService,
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
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
    @Req() req: any,
    @Query('branchId') branchId?: string,
    @Query('doctorId') doctorId?: string,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.reportsService.getAgingReport(clinicId, branchId, doctorId);
  }

  @Get('reports/collections')
  async getCollectionsReport(
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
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
  @BillingNoFacility()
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
  @BillingNoFacility()
  async getInvoicePdf(
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
    @Res() res,
  ) {
    // Staff of the invoice's facility, or the patient the invoice is for.
    const invoice: InvoiceEntity = await this.billingService.findInvoiceById(id);
    const isStaff = await this.patientAccessService.canAccessClinic(
      req.user,
      invoice.clinicId,
    );
    if (!isStaff) {
      const patient = await this.patientRepo.findOne({
        where: { userId },
        select: ['id'],
      });
      if (!patient || invoice.patientId !== patient.id) {
        throw new ForbiddenException('Access to invoice denied');
      }
    }

    // Rendered from the invoice as it is now — never a stale saved copy.
    const buffer = await this.pdfService.render(invoice, { devis: req.query?.as === 'devis' });
    // A copy stored by an older version is no longer needed: remove it.
    if (invoice.pdfUrl) {
      const previous = await this.billingService.updateInvoicePdfUrl(invoice.clinicId, id, null);
      await this.pdfService.deleteStored(previous);
    }
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename=invoice-${invoice.invoiceNumber || id}.pdf`,
      'Content-Length': buffer.length,
      // rendered fresh each time: never let the browser show an older copy
      'Cache-Control': 'no-store',
    });
    res.end(buffer);
  }

  @Post('invoices/:id/pdf/regenerate')
  async regenerateInvoicePdf(
    @BillingClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    // PDFs are rendered fresh on every download; nothing to rebuild. Kept for
    // compatibility — clears any copy stored by an older version.
    const invoice = await this.billingService.findInvoice(clinicId, id);
    if (invoice.pdfUrl) {
      const previous = await this.billingService.updateInvoicePdfUrl(clinicId, id, null);
      await this.pdfService.deleteStored(previous);
    }
    return { regenerated: true };
  }

  @Post('invoices')
  async createInvoice(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateInvoiceDto,
    @Req() req: any,
  ) {
    const cid = clinicId || dto.clinicId;
    await this.verifyClinicAccess(req.user, cid);
    if (dto.patientId) {
      // Front desk / cashier staff bill patients of their facility.
      const canAccess = await this.patientAccessService.canReadPatient(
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
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
  ) {
    await this.verifyClinicAccess(req.user, clinicId);
    return this.billingService.findInvoice(clinicId, id);
  }

  @Patch('invoices/:id')
  updateInvoice(
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.finalizeInvoice(clinicId, id, userId);
  }

  @Post('invoices/:id/items')
  addItem(
    @BillingClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddInvoiceItemDto,
  ) {
    return this.billingService.addItem(clinicId, id, dto);
  }

  @Delete('invoices/:id/items/:itemId')
  removeItem(
    @BillingClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.billingService.removeItem(clinicId, id, itemId);
  }

  @Patch('invoices/:id/finalize')
  @HttpCode(HttpStatus.OK)
  finalize(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.finalizeInvoice(clinicId, id, userId);
  }

  @Post('invoices/:id/payments')
  recordPayment(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPaymentDto,
  ) {
    return this.billingService.recordPayment(clinicId, id, userId, dto);
  }

  /** Encaisser: finalize the draft if needed and record the payment(s), all or nothing. */
  @Post('invoices/:id/collect')
  @HttpCode(HttpStatus.OK)
  collect(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CollectDto,
  ) {
    return this.billingService.collect(clinicId, id, userId, dto);
  }

  /** A payment entered by mistake, the same day (kept, marked cancelled). */
  @Post('payments/:paymentId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelPayment(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: CancelPaymentDto,
  ) {
    return this.billingService.cancelPayment(clinicId, paymentId, userId, dto.reason);
  }

  @Get('payments/:paymentId/receipt')
  async paymentReceipt(
    @BillingClinicId() clinicId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Res() res,
  ) {
    const payment = await this.billingService.findPayment(clinicId, paymentId);
    const invoice = await this.billingService.findInvoice(clinicId, payment.invoiceId);
    const buffer = await this.receiptPdf.receipt(invoice, payment);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename=${receiptNumber(payment)}.pdf`,
      'Content-Length': buffer.length,
      'Cache-Control': 'no-store',
    });
    res.end(buffer);
  }

  /** Caisse du jour: what came in, by method and cashier, cancelled, refunded, still due. */
  @Get('cash-day')
  cashDay(
    @BillingClinicId() clinicId: string,
    @Query('date') date?: string,
    @Query('branchId') branchId?: string,
    @Query('cashierId') cashierId?: string,
  ) {
    return this.billingService.cashDay(clinicId, { date, branchId, cashierId });
  }

  @Get('cash-day/pdf')
  async cashDayPdf(
    @BillingClinicId() clinicId: string,
    @Req() req: any,
    @Res() res,
    @Query('date') date?: string,
    @Query('branchId') branchId?: string,
  ) {
    const day = await this.billingService.cashDay(clinicId, { date, branchId });
    const [me] = await this.patientRepo.query(`SELECT TRIM(CONCAT("firstName", ' ', "lastName")) AS name FROM "user" WHERE id = $1`, [req.user.sub]);
    const buffer = await this.receiptPdf.cashDay(clinicId, branchId ?? null, day, me?.name);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename=caisse-${day.date}.pdf`,
      'Content-Length': buffer.length,
      'Cache-Control': 'no-store',
    });
    res.end(buffer);
  }

  @Get('invoices/:id/payments')
  getPayments(
    @BillingClinicId() clinicId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.getPayments(clinicId, id);
  }

  // ─── Refunds ──────────────────────────────────────────────────────────────

  @Post('refunds')
  createRefund(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Body() dto: CreateRefundDto,
  ) {
    return this.billingService.createRefund(clinicId, userId, dto);
  }

  @Patch('refunds/:id/approve')
  approveRefund(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.approveRefund(clinicId, id, userId);
  }

  @Patch('refunds/:id/reject')
  rejectRefund(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('notes') notes: string,
  ) {
    return this.billingService.rejectRefund(clinicId, id, userId, notes);
  }

  @Get('refunds')
  getRefunds(
    @BillingClinicId() clinicId: string,
    @Query('invoiceId') invoiceId?: string,
  ) {
    return this.billingService.getRefunds(clinicId, invoiceId);
  }

  // ─── Price List ────────────────────────────────────────────────────────────

  @Post('price-list')
  createPriceListItem(
    @BillingClinicId() clinicId: string,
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

  /** Edit an act of the tariff list, or confirm one a doctor proposed. */
  @Patch('price-list/:id')
  updatePriceListItem(
    @BillingClinicId() clinicId: string,
    @GetUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePriceListDto,
  ) {
    return this.billingService.updatePriceListItem(clinicId, id, userId, dto);
  }

  @Get('price-list')
  getPriceList(
    @BillingClinicId() clinicId: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') queryClinicId?: string,
  ) {
    const cid = clinicId || queryClinicId;
    if (!cid) throw new BadRequestException('clinicId is required');
    return this.billingService.getPriceList(cid, branchId);
  }

  // ─── Insurance & Corporate ─────────────────────────────────────────────────

  @Get('insurance-providers')
  @BillingNoFacility()
  getInsuranceProviders() {
    return this.billingService.getInsuranceProviders();
  }

  @Get('corporate-accounts')
  getCorporateAccounts(
    @BillingClinicId() clinicId: string,
    @Query('clinicId') queryClinicId?: string,
  ) {
    const cid = clinicId || queryClinicId;
    if (!cid) throw new BadRequestException('clinicId is required');
    return this.billingService.getCorporateAccounts(cid);
  }

  @Post('insurance-providers')
  @BillingPlatformAdmin()
  createInsuranceProvider(@Body() dto: CreateInsuranceProviderDto) {
    return this.billingService.createInsuranceProvider(dto);
  }

  @Post('insurance-providers/:id/plans')
  @BillingPlatformAdmin()
  createInsurancePlan(
    @Param('id') providerId: string,
    @Body() dto: CreateInsurancePlanDto,
  ) {
    return this.billingService.createInsurancePlan(providerId, dto);
  }

  @Post('corporate-accounts')
  createCorporateAccount(
    @BillingClinicId() clinicId: string,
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
    @BillingClinicId() clinicId: string,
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
  @BillingPlatformAdmin()
  deleteInsuranceProvider(@Param('id', ParseUUIDPipe) id: string) {
    return this.billingService.deleteInsuranceProvider(id);
  }

  @Delete('insurance-providers/:providerId/plans/:id')
  @BillingPlatformAdmin()
  deleteInsurancePlan(
    @Param('providerId', ParseUUIDPipe) providerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.billingService.deleteInsurancePlan(providerId, id);
  }

  @Delete('corporate-accounts/:id')
  deleteCorporateAccount(
    @BillingClinicId() clinicId: string,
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
