import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import { Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { FacilityScoped } from 'src/common/decorators/facility-scoped.decorator';
import { ImagingStudyService } from './imaging-study.service';
import { AttachStudyDto, PublicLinkDto, RegisterStudyDto, ResolveStudyDto, StudySharingDto } from './dto/imaging-study.dto';

const uuid = new ParseUUIDPipe();

/**
 * Patient imaging. The facility acted from is the `x-clinic-id` header
 * (selected facility in the portal); every route re-checks access.
 */
@Controller('imaging-studies')
@UseGuards(AuthGuard)
@FacilityScoped() // ImagingStudyService checks facility + patient access on every route
export class ImagingStudyController {
  constructor(private readonly svc: ImagingStudyService) {}

  /** The logged-in patient's studies. */
  @Get('my')
  @ActingPatientAware('VIEW')
  my(@Req() req: any, @ActingPatientId() actingPatientId?: string) {
    return this.svc.listMine(req.user.sub, actingPatientId);
  }

  @Get('patient/:patientId')
  forPatient(@Param('patientId', uuid) patientId: string, @Headers('x-clinic-id') clinicId: string, @Req() req: any) {
    return this.svc.listForPatient(req.user, clinicId, patientId);
  }

  /** Gateway studies waiting to be attached to an exam. */
  @Get('unmatched')
  unmatched(@Headers('x-clinic-id') clinicId: string, @Req() req: any) {
    return this.svc.unmatched(req.user, clinicId);
  }

  /** Images imported from a CD/USB/ZIP or a clinic device (archive uploaded first). */
  @Post()
  register(@Body() dto: RegisterStudyDto, @Headers('x-clinic-id') clinicId: string, @Req() req: any) {
    return this.svc.register(req.user, clinicId, dto as any);
  }

  @Post(':id/attach')
  attach(@Param('id', uuid) id: string, @Body() dto: AttachStudyDto, @Headers('x-clinic-id') clinicId: string, @Req() req: any) {
    return this.svc.attach(req.user, clinicId, id, dto);
  }

  /** Images that arrived for exams already sent, waiting for a decision. */
  @Get('waiting')
  waiting(@Headers('x-clinic-id') clinicId: string, @Req() req: any) {
    return this.svc.waiting(req.user, clinicId);
  }

  /** Every set of images of an exam, replaced and waiting ones included (imaging team). */
  @Get('exam/:orderId')
  forExam(@Param('orderId', uuid) orderId: string, @Req() req: any) {
    return this.svc.forExam(req.user, orderId);
  }

  /** Images that arrived after the exam was sent: a redo, extra images, or the wrong exam. */
  @Post(':id/resolve')
  resolve(@Param('id', uuid) id: string, @Body() dto: ResolveStudyDto, @Req() req: any) {
    return this.svc.resolve(req.user, id, dto.action);
  }

  /** Replaced images become current again (exam not sent yet). */
  @Post(':id/restore')
  restore(@Param('id', uuid) id: string, @Req() req: any) {
    return this.svc.restore(req.user, id);
  }

  @Patch(':id/sharing')
  sharing(@Param('id', uuid) id: string, @Body() dto: StudySharingDto, @Req() req: any) {
    return this.svc.setSharing(req.user, id, dto.shared);
  }

  @Post(':id/public-link')
  publicLink(@Param('id', uuid) id: string, @Body() dto: PublicLinkDto, @Headers('x-clinic-id') clinicId: string, @Req() req: any) {
    return this.svc.createPublicLink(req.user, id, dto?.days, clinicId);
  }

  @Delete(':id/public-link')
  revokePublicLink(@Param('id', uuid) id: string, @Headers('x-clinic-id') clinicId: string, @Req() req: any) {
    return this.svc.revokePublicLink(req.user, id, clinicId);
  }
}
