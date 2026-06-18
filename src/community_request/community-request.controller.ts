import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { CommunityRequestService } from './community-request.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';

@Controller('community-requests')
export class CommunityRequestController {
  constructor(private readonly service: CommunityRequestService) {}

  @Post()
  @UseGuards(AuthGuard)
  createRequest(@Req() req: any, @Body() data: any) {
    return this.service.createRequest(req.user.sub, data);
  }

  @Public()
  @Get()
  searchRequests(@Query() query: any) {
    return this.service.searchRequests(query);
  }

  @Get('mine')
  @UseGuards(AuthGuard)
  getMyRequests(@Req() req: any) {
    return this.service.getMyRequests(req.user.sub);
  }

  @Public()
  @Get(':id')
  getRequestDetails(@Param('id') id: string) {
    return this.service.getRequestDetails(id);
  }

  @Patch(':id/status')
  @UseGuards(AuthGuard)
  updateStatus(
    @Req() req: any,
    @Param('id') id: string,
    @Body('status') status: string,
  ) {
    return this.service.updateStatus(req.user.sub, id, status);
  }

  @Post(':id/respond')
  @UseGuards(AuthGuard)
  respondToRequest(
    @Req() req: any,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    return this.service.respondToRequest(req.user.sub, id, data);
  }

  @Get(':id/responses')
  @UseGuards(AuthGuard)
  getRequestResponses(@Req() req: any, @Param('id') id: string) {
    return this.service.getRequestResponses(req.user.sub, id);
  }
}
