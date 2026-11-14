import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { VitalsService } from './vitals.service';
import { AuthGuard } from 'src/auth/auth.guard';
import {
  PatientAccessGuard,
  PatientAccess,
} from 'src/patient/patient-access.guard';

@Controller('vitals')
@UseGuards(AuthGuard)
export class VitalsController {
  constructor(private readonly vitalsService: VitalsService) {}

  @Post()
  @UseGuards(PatientAccessGuard)
  @PatientAccess('contribute', { source: 'body', paramName: 'patientId' })
  async logVitals(@Body() body: any, @Req() req: any) {
    const data = {
      ...body,
      loggedById: req.user?.sub || req.user?.id,
    };
    return this.vitalsService.logVitals(data);
  }

  @Get('patient/:patientId')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getVitals(
    @Param('patientId') patientId: string,
    @Query('limit') limit?: string,
  ) {
    return this.vitalsService.getVitalsForPatient(
      patientId,
      limit ? Number(limit) : 50,
    );
  }

  @Get('patient/:patientId/trend')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  async getVitalsTrend(
    @Param('patientId') patientId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.vitalsService.getVitalsTrend(
      patientId,
      new Date(from),
      new Date(to),
    );
  }
}
