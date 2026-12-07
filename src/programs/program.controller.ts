import { Body, Controller, Delete, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNumber, IsOptional, Matches, Max, MaxLength, Min, IsString } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { ActingPatient, ActingPatientAware, ActingPatientContext } from 'src/patient/acting-patient';
import { ProgramService } from './program.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const uuid = new ParseUUIDPipe();

class CompleteStepDto {
  @IsOptional() @IsBoolean() skip?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10) answer?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsInt({ each: true }) checked?: number[];
  @IsOptional() @IsNumber() @Min(0.1) @Max(1000) value?: number;
  @IsOptional() @IsString() @MaxLength(10) @Matches(/^\d{2,3}\/\d{2,3}$/) bloodPressure?: string;
}

/**
 * Guided health programs. Routes follow the family member chosen in the
 * patient portal: reading needs VIEW, enrolling / completing steps MANAGE.
 */
@Controller('programs')
@UseGuards(AuthGuard)
export class ProgramController {
  constructor(private readonly programs: ProgramService) {}

  private pid(a?: ActingPatientContext) {
    if (!a?.patientId) throw new ForbiddenException('No health profile');
    return a.patientId;
  }

  @Get('catalog')
  @ActingPatientAware('VIEW')
  catalog(@ActingPatient() a: ActingPatientContext) {
    return this.programs.catalog(this.pid(a));
  }

  @Get('mine')
  @ActingPatientAware('VIEW')
  mine(@ActingPatient() a: ActingPatientContext) {
    return this.programs.mine(this.pid(a));
  }

  /** Steps of the week for the user and everyone they follow (dashboard card). */
  @AuthorizedInHandler('own programs only (req.user.sub)')
  @Get('week')
  week(@Req() req: any) {
    return this.programs.week(req.user.sub);
  }

  @Post('templates/:templateId/enroll')
  @ActingPatientAware('MANAGE')
  enroll(@ActingPatient() a: ActingPatientContext, @Param('templateId', uuid) templateId: string, @Req() req: any) {
    return this.programs.enroll(this.pid(a), req.user.sub, templateId, a.isSelf ? 'SELF' : 'FAMILY');
  }

  @Post('templates/:templateId/dismiss')
  @ActingPatientAware('MANAGE')
  dismiss(@ActingPatient() a: ActingPatientContext, @Param('templateId', uuid) templateId: string) {
    return this.programs.dismiss(this.pid(a), templateId);
  }

  @Get(':enrollmentId')
  @ActingPatientAware('VIEW')
  detail(@ActingPatient() a: ActingPatientContext, @Param('enrollmentId', uuid) id: string) {
    return this.programs.detail(this.pid(a), id);
  }

  @Post(':enrollmentId/steps/:stepKey')
  @ActingPatientAware('MANAGE')
  complete(
    @ActingPatient() a: ActingPatientContext,
    @Param('enrollmentId', uuid) id: string,
    @Param('stepKey') stepKey: string,
    @Body() dto: CompleteStepDto,
    @Req() req: any,
  ) {
    return this.programs.complete(this.pid(a), req.user.sub, id, String(stepKey).slice(0, 60), dto, !a.isSelf);
  }

  @Delete(':enrollmentId')
  @ActingPatientAware('MANAGE')
  stop(@ActingPatient() a: ActingPatientContext, @Param('enrollmentId', uuid) id: string) {
    return this.programs.stop(this.pid(a), id);
  }
}
