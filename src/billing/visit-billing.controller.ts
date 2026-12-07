import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { VisitBillingService } from './visit-billing.service';
import { VisitLineDto, VisitLineUpdateDto } from './dto/billing.dto';
import { actsForSpecialty } from './acts-catalog/acts-catalog';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/**
 * The consultation's invoice, reached through the visit: the visit's doctor or the facility's
 * billing staff (checked in the service, per visit). Collecting money stays on
 * POST billing/invoices/:id/collect (billing staff only).
 */
@ApiTags('Billing')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('billing')
@AuthorizedInHandler('VisitBillingService.context: visit doctor or MANAGE_BILLING at the visit facility')
export class VisitBillingController {
  constructor(private readonly visits: VisitBillingService) {}

  /** Common acts of a specialty (suggestions when typing an act; no prices). */
  @Get('acts-catalog')
  actsCatalog(@Query('specialty') specialty?: string) {
    return actsForSpecialty(specialty).map((a) => ({ code: a.code, label: a.label, meta: a.meta ?? null }));
  }

  @Get('rights')
  rights(@Req() req: any, @Query('clinicId') clinicId?: string) {
    return this.visits.rights(req.user, clinicId);
  }

  @Get('visits/:visitId/invoice')
  get(@Req() req: any, @Param('visitId', ParseUUIDPipe) visitId: string) {
    return this.visits.get(req.user, visitId);
  }

  @Post('visits/:visitId/invoice/items')
  add(@Req() req: any, @Param('visitId', ParseUUIDPipe) visitId: string, @Body() dto: VisitLineDto) {
    return this.visits.addLine(req.user, visitId, dto);
  }

  @Patch('visits/:visitId/invoice/:invoiceId/items/:itemId')
  update(
    @Req() req: any,
    @Param('visitId', ParseUUIDPipe) visitId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: VisitLineUpdateDto,
  ) {
    return this.visits.updateLine(req.user, visitId, invoiceId, itemId, dto);
  }

  @Delete('visits/:visitId/invoice/:invoiceId/items/:itemId')
  remove(
    @Req() req: any,
    @Param('visitId', ParseUUIDPipe) visitId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.visits.removeLine(req.user, visitId, invoiceId, itemId);
  }

  @Post('visits/:visitId/invoice/:invoiceId/finalize')
  @HttpCode(HttpStatus.OK)
  finalize(
    @Req() req: any,
    @Param('visitId', ParseUUIDPipe) visitId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
  ) {
    return this.visits.finalize(req.user, visitId, invoiceId);
  }
}
