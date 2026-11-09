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
  ForbiddenException,
  BadRequestException,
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
import { PatientAccessService } from 'src/patient/patient-access.service';

import { Public } from 'src/common/decorators/public.decorator';
import { GetUserId } from 'src/common/decorators';

@Controller('orders')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly dicomWorklistService: DicomWorklistService,
    private readonly ancillaryOrderPdfService: AncillaryOrderPdfService,
    private readonly patientAccessService: PatientAccessService,
  ) {}

  // --- Live preview & digital signature ---------------------------------

  /** Live PDF preview of an order being written. Nothing is saved. */
  @Post('preview')
  async previewOrder(@Body() body: any, @Req() req: any, @Res() res: Response) {
    const patientId = body?.orderId
      ? (await this.ordersService.findOrderWithDetail(body.orderId)).order.patientId
      : body?.patientId;
    if (!patientId) throw new BadRequestException('patientId is required');
    if (!(await this.patientAccessService.canClinicalPatient(req.user, patientId))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    const { order, detail } = await this.ordersService.buildOrderPreview(body, req.user.sub);
    const printConfig =
      body?.printConfig && typeof body.printConfig === 'object' ? body.printConfig : null;
    const pdf = await this.ancillaryOrderPdfService.generatePdf(order, detail, { printConfig });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="apercu-demande.pdf"',
      'Content-Length': pdf.length,
      'Cache-Control': 'no-store',
    });
    res.end(pdf);
  }

  // ─── Create Order ──────────────────────────────────────────

  @Post()
  async createOrder(@Body() body: any, @Req() req: any) {
    const {
      patientId,
      clinicId,
      branchId,
      visitId,
      type,
      priority,
      destinationMode,
      externalDestinationName,
      serviceUnitId,
      scheduledFor,
      clinicalIndication,
      specialInstructions,
      isStat,
      orderingClinicId,
      orderingClinicPatientId,
      destinationClinicId,
      catalogItemId,
      detail,
    } = body;

    if (!patientId) {
      throw new BadRequestException('patientId is required');
    }

    const canAccess = await this.patientAccessService.canClinicalPatient(
      req.user,
      patientId,
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }

    if (clinicId) {
      const canClinic = await this.patientAccessService.canAccessClinic(
        req.user,
        clinicId,
      );
      if (!canClinic) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
    }

    const orderData: any = {
      patientId,
      clinicId: clinicId || null,
      branchId: branchId || null,
      visitId: visitId || null,
      type,
      priority,
      destinationMode,
      externalDestinationName,
      serviceUnitId: serviceUnitId || null,
      scheduledFor: scheduledFor ? new Date(scheduledFor) : null,
      clinicalIndication,
      specialInstructions,
      isStat: !!isStat,
      orderingClinicId: orderingClinicId || null,
      orderingClinicPatientId: orderingClinicPatientId || null,
      destinationClinicId: destinationClinicId || null,
      catalogItemId: catalogItemId || null,
      requesterId: req.user?.sub || req.user?.id,
    };

    return this.ordersService.createOrder(orderData, detail);
  }

  // ─── Patient Orders ────────────────────────────────────────

  @Get('my-orders')
  async getMyOrders(
    @GetUserId() userId: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') clinicId?: string,
    @Query('type') type?: ancillary_order_type,
  ) {
    if (!userId) return [];
    return this.ordersService.getOrdersForUserPatient(
      userId,
      type,
      branchId,
      clinicId,
    );
  }

  // ─── Public Tracking & PDF Endpoints ───────────────────────

  @Get('track/:id')
  @Public()
  async getPublicOrderTrack(@Param('id') id: string) {
    const { order, detail } = await this.ordersService.findOrderWithDetail(id);
    const signatureStatus = await this.ordersService.verifyOrderSignature(order, detail);
    return {
      signature: {
        status: signatureStatus,
        signedAt: order.signedAt ?? null,
      },
      order: {
        id: order.id,
        accessionNumber: order.accessionNumber,
        type: order.type,
        status: order.status,
        priority: order.priority,
        createdAt: order.createdAt,
        scheduledFor: order.scheduledFor,
        patient: order.patient
          ? {
              firstName: order.patient.firstName,
              lastName: order.patient.lastName
                ? order.patient.lastName.charAt(0) + '.'
                : '',
            }
          : null,
        requester: order.requester
          ? {
              firstName: order.requester.firstName,
              lastName: order.requester.lastName,
            }
          : null,
      },
      detail: detail
        ? {
            modality: detail.modality,
            bodyRegion: detail.bodyRegion,
            requestedTests: detail.requestedTests,
            clinicalHistorySummary: detail.clinicalHistorySummary,
          }
        : null,
    };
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

  // ─── Static Subpaths Before Parameterized Routes ──────────

  @Get('shared-radiology-results')
  async getSharedResults(
    @Req() req: any,
    @Headers('clinic-id') clinicId?: string,
    @Headers('x-clinic-id') xClinicId?: string,
    @Query('patientId') patientId?: string,
  ) {
    const targetClinicId = clinicId || xClinicId;
    if (!targetClinicId) {
      throw new BadRequestException('Clinic header is required');
    }
    const hasAccess = await this.patientAccessService.canAccessClinic(
      req.user,
      targetClinicId,
    );
    if (!hasAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    if (patientId) {
      const canRead = await this.patientAccessService.canReadPatient(
        req.user,
        patientId,
      );
      if (!canRead) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
    }
    return this.ordersService.getSharedResultsForClinic(
      targetClinicId,
      patientId,
    );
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

  // ─── Parameterized Routes & PDFs ───────────────────────────

  @Get(':id/pdf')
  async getOrderPdf(
    @Param('id') id: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'read',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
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
  async getOrder(@Param('id') id: string, @Req() req: any) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'read',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.ordersService.findOrderById(id);
  }

  /** Digitally sign an order (requesting doctor only). */
  @Patch(':id/sign')
  async signOrder(@Param('id') id: string, @Req() req: any) {
    const canAccess = await this.patientAccessService.canAccessOrder(req.user, id, 'clinical');
    if (!canAccess) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    return this.ordersService.signOrder(id, req.user.sub);
  }

  @Put(':id')
  async updateOrder(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'clinical',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    const {
      id: _id,
      patientId: _pid,
      requesterId: _reqId,
      accessionNumber: _acc,
      detail,
      ...orderData
    } = body;
    return this.ordersService.updateOrder(id, orderData, detail);
  }

  @Delete(':id')
  async deleteOrder(@Param('id') id: string, @Req() req: any) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'manage',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    await this.ordersService.deleteOrder(id);
    return { success: true };
  }

  @Get()
  async getOrders(
    @Req() req: any,
    @Query('visitId') visitId?: string,
    @Query('patientId') patientId?: string,
    @Query('userId') userId?: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') clinicId?: string,
    @Query('serviceUnitId') serviceUnitId?: string,
    @Query('destinationClinicId') destinationClinicId?: string,
    @Query('requesterId') requesterId?: string,
    @Query('status') status?: ancillary_order_status,
    @Query('type') type?: ancillary_order_type,
  ) {
    if (visitId) {
      const pid =
        await this.patientAccessService.resolvePatientFromVisit(visitId);
      if (
        !pid ||
        !(await this.patientAccessService.canReadPatient(req.user, pid))
      ) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
      return this.ordersService.getOrdersForVisit(visitId);
    }
    if (patientId) {
      const canRead = await this.patientAccessService.canReadPatient(
        req.user,
        patientId,
      );
      if (!canRead) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
      return this.ordersService.getOrdersForPatient(
        patientId,
        type,
        branchId,
        clinicId,
        userId,
      );
    }
    if (userId) {
      const callerId = req.user?.sub || req.user?.id;
      if (userId !== callerId) {
        const pid =
          await this.patientAccessService.resolvePatientFromUser(userId);
        if (
          !pid ||
          !(await this.patientAccessService.canReadPatient(req.user, pid))
        ) {
          throw new ForbiddenException(
            'You do not have permission to access this resource',
          );
        }
      }
      return this.ordersService.getOrdersForPatient(
        undefined,
        type,
        branchId,
        clinicId,
        userId,
      );
    }
    if (destinationClinicId) {
      const canClinic = await this.patientAccessService.canAccessClinic(
        req.user,
        destinationClinicId,
      );
      if (!canClinic) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
      return this.ordersService.getOrdersForDestinationClinic(
        destinationClinicId,
        status,
        type,
      );
    }
    if (clinicId) {
      const canClinic = await this.patientAccessService.canAccessClinic(
        req.user,
        clinicId,
      );
      if (!canClinic) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
      return this.ordersService.getOrdersForPatient(
        undefined,
        type,
        branchId,
        clinicId,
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
      const callerId = req.user?.sub || req.user?.id;
      if (
        requesterId !== callerId &&
        !this.patientAccessService.isPlatformAdmin(req.user)
      ) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
      return this.ordersService.getOrdersForRequester(requesterId);
    }
    return [];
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
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'clinical',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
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
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'clinical',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    const userId = req.user?.sub || req.user?.id;
    return this.ordersService.acknowledgeResult(id, userId);
  }

  // ─── Radiology Results ─────────────────────────────────────

  @Post(':id/radiology-result')
  async submitRadiologyResult(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'clinical',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.ordersService.submitRadiologyResult(id, body);
  }

  @Post(':id/radiology-results/notify-critical')
  async notifyCritical(@Param('id') id: string, @Req() req: any) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'clinical',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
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
    @Req() req: any,
    @Headers('clinic-id') clinicId?: string,
    @Headers('x-clinic-id') xClinicId?: string,
  ) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'read',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.ordersService.getRadiologyResult(id, clinicId || xClinicId);
  }

  @Get(':id/radiology-detail')
  async getRadiologyDetail(@Param('id') id: string, @Req() req: any) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'read',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.ordersService.getRadiologyDetail(id);
  }

  // ─── Lab Results ───────────────────────────────────────────

  @Post(':id/lab-result')
  async submitLabResult(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'clinical',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.ordersService.submitLabResult(id, body);
  }

  @Get(':id/lab-result')
  async getLabResult(@Param('id') id: string, @Req() req: any) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'read',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.ordersService.getLabResult(id);
  }

  @Get(':id/lab-detail')
  async getLabDetail(@Param('id') id: string, @Req() req: any) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'read',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.ordersService.getLabDetail(id);
  }

  // ─── Patient Document Upload ───────────────────────────────

  @Post(':id/patient-upload')
  async submitPatientUpload(
    @Param('id') id: string,
    @Body() body: { fileUrl: string },
    @Req() req: any,
  ) {
    const canAccess = await this.patientAccessService.canAccessOrder(
      req.user,
      id,
      'contribute',
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    const patientId = req.user?.sub || req.user?.id;
    return this.ordersService.submitPatientUpload(id, body.fileUrl, patientId);
  }
}
