import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
  Headers,
} from '@nestjs/common';
import { Response } from 'express';
import { OrdersService } from './orders.service';
import { AuthGuard } from 'src/auth/auth.guard';
import {
  ancillary_order_status,
  ancillary_order_type,
} from 'src/common/enum/all.enum';
import { DicomWorklistService } from './dicom-worklist.service';
import { AncillaryOrderPdfService } from './services/ancillary-order-pdf.service';

import { Public } from 'src/common/decorators/public.decorator';

@Controller('orders')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly dicomWorklistService: DicomWorklistService,
    private readonly ancillaryOrderPdfService: AncillaryOrderPdfService,
  ) {}

  // ─── Create Order ──────────────────────────────────────────

  @Post()
  async createOrder(@Body() body: any, @Req() req: any) {
    const { detail, ...orderData } = body;
    orderData.requesterId = req.user?.sub || req.user?.id;
    return this.ordersService.createOrder(orderData, detail);
  }

  // ─── Public Tracking & PDF Endpoints ───────────────────────

  @Get('track/:id')
  @Public()
  async getPublicOrderTrack(@Param('id') id: string) {
    return this.ordersService.findOrderWithDetail(id);
  }

  @Get('track/:id/pdf')
  @Public()
  async getPublicOrderTrackPdf(@Param('id') id: string, @Res() res: Response) {
    const { order, detail } = await this.ordersService.findOrderWithDetail(id);
    const pdfBuffer = await this.ancillaryOrderPdfService.generatePdf(
      order,
      detail,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="demande-${order.accessionNumber || id}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }

  // ─── Get Orders ────────────────────────────────────────────

  @Get(':id/pdf')
  @Public()
  async getOrderPdf(@Param('id') id: string, @Res() res: Response) {
    const { order, detail } = await this.ordersService.findOrderWithDetail(id);
    const pdfBuffer = await this.ancillaryOrderPdfService.generatePdf(
      order,
      detail,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="demande-${order.accessionNumber || id}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }

  @Get(':id')
  async getOrder(@Param('id') id: string) {
    return this.ordersService.findOrderById(id);
  }

  @Put(':id')
  async updateOrder(@Param('id') id: string, @Body() body: any) {
    const { detail, ...orderData } = body;
    return this.ordersService.updateOrder(id, orderData, detail);
  }

  @Delete(':id')
  async deleteOrder(@Param('id') id: string) {
    await this.ordersService.deleteOrder(id);
    return { success: true };
  }

  @Get()
  async getOrders(
    @Query('visitId') visitId?: string,
    @Query('patientId') patientId?: string,
    @Query('userId') userId?: string,
    @Query('serviceUnitId') serviceUnitId?: string,
    @Query('destinationClinicId') destinationClinicId?: string,
    @Query('requesterId') requesterId?: string,
    @Query('status') status?: ancillary_order_status,
    @Query('type') type?: ancillary_order_type,
  ) {
    if (visitId) {
      return this.ordersService.getOrdersForVisit(visitId);
    }
    if (userId) {
      return this.ordersService.getOrdersForUserPatient(userId, type);
    }
    if (patientId) {
      return this.ordersService.getOrdersForPatient(patientId, type);
    }
    if (destinationClinicId) {
      return this.ordersService.getOrdersForDestinationClinic(
        destinationClinicId,
        status,
        type,
      );
    }
    if (serviceUnitId) {
      return this.ordersService.getOrdersForserviceUnit(
        serviceUnitId,
        status,
        type,
      );
    }
    if (requesterId) {
      return this.ordersService.getOrdersForRequester(requesterId);
    }
    return [];
  }

  @Get('shared-radiology-results')
  async getSharedResults(
    @Headers('clinic-id') clinicId: string,
    @Query('patientId') patientId?: string,
  ) {
    return this.ordersService.getSharedResultsForClinic(clinicId, patientId);
  }

  // ─── DICOM Modality Worklist (MWL) ─────────────────────────

  @Get('mwl/:serviceUnitId')
  async getDicomWorklist(
    @Param('serviceUnitId') serviceUnitId: string,
    @Query('date') date?: string,
  ) {
    return this.dicomWorklistService.getWorklistForFacility(
      serviceUnitId,
      date,
    );
  }

  // ─── Update Order Status ───────────────────────────────────

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body()
    body: {
      status: ancillary_order_status;
      reason?: string;
      scheduledFor?: string;
    },
    @Req() req: any,
  ) {
    const userId = req.user?.sub || req.user?.id;
    return this.ordersService.updateOrderStatus(
      id,
      body.status,
      userId,
      body.reason,
      body.scheduledFor,
    );
  }

  @Patch(':id/acknowledge')
  async acknowledgeResult(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub || req.user?.id;
    return this.ordersService.acknowledgeResult(id, userId);
  }

  // ─── Radiology Results ─────────────────────────────────────

  @Post(':id/radiology-result')
  async submitRadiologyResult(@Param('id') id: string, @Body() body: any) {
    return this.ordersService.submitRadiologyResult(id, body);
  }

  @Post(':id/radiology-results/notify-critical')
  async notifyCritical(@Param('id') id: string) {
    await this.ordersService.notifyCriticalFinding(id);
    return { message: 'Critical finding notification sent' };
  }

  @Post(':id/radiology-results/finalize')
  async finalizeRadiologyResult(
    @Param('id') resultId: string,
    @Req() req: any,
  ) {
    const radiologistId = req.user?.sub || req.user?.id;
    return this.ordersService.finalizeResult(resultId, radiologistId);
  }

  @Post(':id/radiology-results/addendum')
  async createAddendum(
    @Param('id') resultId: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const radiologistId = req.user?.sub || req.user?.id;
    return this.ordersService.createAddendum(resultId, radiologistId, body);
  }

  @Get(':id/radiology-result')
  async getRadiologyResult(
    @Param('id') id: string,
    @Headers('clinic-id') clinicId: string,
  ) {
    return this.ordersService.getRadiologyResult(id, clinicId);
  }

  @Get(':id/radiology-detail')
  async getRadiologyDetail(@Param('id') id: string) {
    return this.ordersService.getRadiologyDetail(id);
  }

  // ─── Lab Results ───────────────────────────────────────────

  @Post(':id/lab-result')
  async submitLabResult(@Param('id') id: string, @Body() body: any) {
    return this.ordersService.submitLabResult(id, body);
  }

  @Get(':id/lab-result')
  async getLabResult(@Param('id') id: string) {
    return this.ordersService.getLabResult(id);
  }

  @Get(':id/lab-detail')
  async getLabDetail(@Param('id') id: string) {
    return this.ordersService.getLabDetail(id);
  }

  // ─── Patient Document Upload ───────────────────────────────

  @Post(':id/patient-upload')
  async submitPatientUpload(
    @Param('id') id: string,
    @Body() body: { fileUrl: string },
    @Req() req: any,
  ) {
    const patientId = req.user?.sub || req.user?.id;
    return this.ordersService.submitPatientUpload(id, body.fileUrl, patientId);
  }
}
