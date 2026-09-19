import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { VisitService } from './visit.service';

@ApiTags('Public Verification')
@Controller('verify')
export class VisitVerifyController {
  constructor(private readonly visitService: VisitService) {}

  @Get('public/report/:id')
  @ApiOperation({
    summary: 'Public digital verification of a consultation report by ID',
  })
  async verifyReport(@Param('id') id: string) {
    return this.visitService.verifyReportPublic(id);
  }

  @Get('public/letter/:token')
  @ApiOperation({
    summary:
      'Public digital verification of a medical certificate or letter by token or ID',
  })
  async verifyLetter(@Param('token') token: string) {
    return this.visitService.verifyLetterPublic(token);
  }
}
