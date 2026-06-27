import { Controller, Get, Post, Param, Body, Query } from '@nestjs/common';
import { VitalsService } from './vitals.service';

@Controller('vitals')
export class VitalsController {
  constructor(private readonly vitalsService: VitalsService) {}

  @Post()
  async logVitals(@Body() body: any) {
    return this.vitalsService.logVitals(body);
  }

  @Get('patient/:patientId')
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
