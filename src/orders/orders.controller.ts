import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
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
  NotFoundException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { OrdersService } from './orders.service';
import { ExamRedoService } from './exam-redo.service';
import { AuthGuard } from 'src/auth/auth.guard';
import {
  ancillary_order_status,
  ancillary_order_type,
} from 'src/common/enum/all.enum';
import { AncillaryOrderPdfService } from './services/ancillary-order-pdf.service';
import { RadiologyReportPdfService } from './services/radiology-report-pdf.service';
import { PatientAccessService } from 'src/patient/patient-access.service';

import { Public } from 'src/common/decorators/public.decorator';
import { GetUserId } from 'src/common/decorators';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('orders')
@UseGuards(AuthGuard)
@AuthorizedInHandler('canAccessOrder / canClinicalPatient / canActOnImagingFacility / assertCanSignResult in every handler')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly ancillaryOrderPdfService: AncillaryOrderPdfService,
    private readonly patientAccessService: PatientAccessService,
    private readonly radiologyReportPdf: RadiologyReportPdfService,
    private readonly examRedo: ExamRedoService,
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
      scheduledFor,
      clinicalIndication,
      specialInstructions,
      isStat,
      orderingClinicId,
      orderingClinicPatientId,
      destinationClinicId,
      catalogItemId,
      detail,
      selfPerformed,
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

    // selfPerformed: the doctor runs the exam on their own device, nobody else has to act.
    return this.ordersService.createOrder(orderData, detail, { notifyFacility: selfPerformed !== true });
  }

  // ─── Patient Orders ────────────────────────────────────────

  @Get('my-orders')
  @ActingPatientAware('VIEW')
  async getMyOrders(
    @GetUserId() userId: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') clinicId?: string,
    @Query('type') type?: ancillary_order_type,
    @ActingPatientId() actingPatientId?: string,
  ) {
    if (!userId) return [];
    return this.ordersService.getOrdersForUserPatient(
      userId,
      type,
      branchId,
      clinicId,
      actingPatientId,
    );
  }

  // ─── Public Tracking & PDF Endpoints ───────────────────────

  @Throttle({ default: { limit: 20, ttl: 60000 } })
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
      // A result can be deposited only through a random token (the QR), never the accession number.
      depositAvailable:
        [ancillary_order_type.LAB, ancillary_order_type.RADIOLOGY].includes(order.type) &&
        !!id &&
        (id === order.externalQrToken || id === order.qrToken),
    };
  }

  /** Signed report of a publicly shared imaging document (share link must be valid). */
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('public-report/:token')
  @Public()
  async getPublicReportPdf(@Param('token') token: string, @Res() res: Response) {
    const orderId = await this.ordersService.findOrderOfPublicDocument(token);
    if (!orderId) throw new NotFoundException('No signed report for this document');
    const { buffer, fileName } = await this.radiologyReportPdf.generateForOrder(orderId);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Content-Length': buffer.length,
      'Cache-Control': 'private, no-store',
    });
    res.end(buffer);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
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

  // ─── Radiology: find a request from any doctor, take it over ──

  /** Reception of a radiology center: the code on the paper, or phone + date of birth. */
  @Get('radiology-requests/find')
  async findRadiologyRequests(
    @Req() req: any,
    @Query('facilityId', new ParseUUIDPipe()) facilityId: string,
    @Query('code') code?: string,
    @Query('phone') phone?: string,
    @Query('name') name?: string,
    @Query('civilId') civilId?: string,
    @Query('birthDate') birthDate?: string,
  ) {
    if (!(await this.patientAccessService.canActOnImagingFacility(req.user, facilityId, 'perform'))) {
      throw new ForbiddenException('You cannot receive patients at this center');
    }
    return this.ordersService.findMovableRadiologyRequests(facilityId, { code, phone, name, civilId, birthDate });
  }

  /** This center will do the exam (the patient came here instead). */
  @Post(':id/take-over')
  async takeOverRadiologyRequest(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { facilityId: string },
  ) {
    const facilityId = String(body?.facilityId || '');
    if (!/^[0-9a-f-]{36}$/i.test(facilityId)) throw new BadRequestException('facilityId required');
    if (!(await this.patientAccessService.canActOnImagingFacility(req.user, facilityId, 'perform'))) {
      throw new ForbiddenException('You cannot receive patients at this center');
    }
    return this.ordersService.takeOverRadiologyRequest(id, facilityId, req.user?.userId || req.user?.id || req.user?.sub);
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

  // ─── RIS: what the caller may do at a radiology facility ────

  /**
   * Lets the UI show only the actions the API will accept:
   * perform (exam / check-in), report (draft), sign (doctor of the facility).
   */
  @Get('imaging-capabilities/:facilityId')
  async imagingCapabilities(
    @Param('facilityId', new ParseUUIDPipe()) facilityId: string,
    @Req() req: any,
  ) {
    if (!(await this.patientAccessService.canAccessClinic(req.user, facilityId))) {
      throw new ForbiddenException('No access to this facility');
    }
    const [perform, report, sign, doctorId] = await Promise.all([
      this.patientAccessService.canActOnImagingFacility(req.user, facilityId, 'perform'),
      this.patientAccessService.canActOnImagingFacility(req.user, facilityId, 'report'),
      this.patientAccessService.canActOnImagingFacility(req.user, facilityId, 'sign'),
      this.patientAccessService.getFacilityDoctorId(req.user, facilityId),
    ]);
    return { perform, report, sign, doctorId };
  }

  // ─── Parameterized Routes & PDFs ───────────────────────────

  /**
   * Radiology report PDF of an order (signed, or the draft watermarked for the
   * reporting team). Referring doctors and patients only get signed reports.
   */
  @Get(':id/radiology-report.pdf')
  async getRadiologyReportPdf(@Param('id') id: string, @Req() req: any, @Res() res: Response) {
    if (!(await this.patientAccessService.canAccessOrder(req.user, id, 'read'))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    const result = await this.ordersService.getRadiologyResult(id);
    if (!result) throw new NotFoundException('No report for this order');
    if (!['FINAL', 'ADDENDUM'].includes(result.reportStatus)) {
      const isTeam =
        (await this.patientAccessService.canActOnImagingOrder(req.user, id, 'report')) ||
        (await this.patientAccessService.canActOnImagingOrder(req.user, id, 'perform'));
      if (!isTeam) throw new NotFoundException('The report is not signed yet');
    }
    const { buffer, fileName } = await this.radiologyReportPdf.generateForOrder(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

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
    // Clinical team of the order, or the radiology team performing it
    // (front desk checks patients in, technicians start/complete exams).
    const canAccess =
      (await this.patientAccessService.canAccessOrder(req.user, id, 'clinical')) ||
      (await this.patientAccessService.canActOnImagingOrder(req.user, id, 'perform'));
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
    const canReport = await this.patientAccessService.canActOnImagingOrder(
      req.user,
      id,
      'report',
    );
    if (!canReport) {
      throw new ForbiddenException(
        'Only the radiology team of the performing facility can write this report',
      );
    }
    return this.ordersService.submitRadiologyResult(
      id,
      body,
      req.user?.sub || req.user?.id,
    );
  }

  /**
   * Clinic / hospital imaging: send the images to the ordering doctor without a
   * report (closes the exam). The team performing the exam only.
   */
  @Post(':id/radiology-images/deliver')
  async deliverImages(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: any) {
    if (!(await this.patientAccessService.canActOnImagingOrder(req.user, id, 'perform'))) {
      throw new ForbiddenException({
        code: 'IMAGING_TEAM_ONLY',
        message: 'Only the imaging team of the performing facility can send these images',
      });
    }
    return this.ordersService.deliverImagesWithoutReport(id, req.user?.sub);
  }

  /** Links between an exam and its redo, and whether this person may ask for one. */
  @Get(':id/redo')
  async redoState(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: any) {
    if (!(await this.patientAccessService.canAccessOrder(req.user, id, 'read'))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    return this.examRedo.state(id, req.user);
  }

  /**
   * Redo an exam. Not sent yet: same exam, new images (imaging team). Already sent or signed:
   * a new exam linked to it (requesting doctor, or a doctor of the facility). Checked in the service.
   */
  @Post(':id/redo')
  redoExam(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: { reason?: string }, @Req() req: any) {
    return this.examRedo.redo(id, req.user, body?.reason);
  }

  /** `:id` is the radiology RESULT id. Signing doctors only. */
  @Post(':id/radiology-results/notify-critical')
  async notifyCritical(@Param('id') resultId: string, @Req() req: any) {
    await this.assertCanSignResult(req.user, resultId);
    await this.ordersService.notifyCriticalFinding(resultId);
    return { message: 'Critical finding notification sent' };
  }

  /** `:id` is the radiology RESULT id. Signing doctors only. */
  @Post(':id/radiology-results/finalize')
  async finalizeRadiologyResult(
    @Param('id') resultId: string,
    @Req() req: any,
  ) {
    const doctorId = await this.assertCanSignResult(req.user, resultId);
    const radiologistId = req.user?.sub || req.user?.id;
    return this.ordersService.finalizeResult(resultId, radiologistId, doctorId);
  }

  /** `:id` is the original radiology RESULT id. Signing doctors only. */
  @Post(':id/radiology-results/addendum')
  async createAddendum(
    @Param('id') resultId: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const doctorId = await this.assertCanSignResult(req.user, resultId);
    const radiologistId = req.user?.sub || req.user?.id;
    return this.ordersService.createAddendum(resultId, radiologistId, body, doctorId);
  }

  /** Returns the signing doctor's id (a doctor linked to the performing facility). */
  private async assertCanSignResult(user: any, resultId: string): Promise<string> {
    const orderId = await this.ordersService.getOrderIdForResult(resultId);
    if (!orderId) throw new NotFoundException('Radiology result not found');
    const facilityId = await this.ordersService.getPerformingFacilityId(orderId);
    const doctorId = facilityId
      ? await this.patientAccessService.getFacilityDoctorId(user, facilityId)
      : null;
    if (!doctorId) {
      throw new ForbiddenException(
        'Only a radiologist doctor of the performing facility can sign this report',
      );
    }
    return doctorId;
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
    const result = await this.ordersService.getRadiologyResult(
      id,
      clinicId || xClinicId,
    );
    if (!result) return null;
    // Only the performing radiology team sees drafts. Referring doctors and
    // patients see a report once it is signed.
    const isFinal = ['FINAL', 'ADDENDUM'].includes(result.reportStatus);
    // Clinic imaging closed without a report: the images are the whole result.
    const deliveredWithoutReport =
      !isFinal && (await this.ordersService.findOrderById(id).catch(() => null))?.status === ancillary_order_status.COMPLETED;
    if (!isFinal) {
      const isTeam = await this.patientAccessService.canActOnImagingOrder(
        req.user,
        id,
        'perform',
      ) || await this.patientAccessService.canActOnImagingOrder(
        req.user,
        id,
        'report',
      );
      if (!isTeam) {
        // Images may be available before the report is signed.
        return {
          id: result.id,
          orderId: result.orderId,
          reportStatus: result.reportStatus,
          resultDocumentId: result.resultDocumentId,
          dicomStudyInstanceUid: result.dicomStudyInstanceUid,
          studyDate: result.studyDate,
          addenda: [],
          deliveredWithoutReport,
        };
      }
    }
    return deliveredWithoutReport ? { ...result, deliveredWithoutReport } : result;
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
