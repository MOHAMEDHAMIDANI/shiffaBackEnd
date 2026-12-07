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
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CommunityRequestService } from './community-request.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { CreateCommunityRequestDto } from './dto/create-community-request.dto';
import { SearchCommunityRequestDto } from './dto/search-community-request.dto';
import { UpdateStatusCommunityRequestDto } from './dto/update-status-community-request.dto';
import { RespondCommunityRequestDto } from './dto/respond-community-request.dto';

@Controller('community-requests')
export class CommunityRequestController {
  constructor(private readonly service: CommunityRequestService) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FilesInterceptor('photos', 10, {
      limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB per file
      fileFilter: (req, file, cb) => {
        if (!file.mimetype.match(/\/(jpg|jpeg|png|webp)$/i)) {
          return cb(
            new BadRequestException(
              'Only JPG, PNG, and WebP images are allowed',
            ),
            false,
          );
        }
        cb(null, true);
      },
    }),
  )
  createRequest(
    @Req() req: any,
    @Body() body: CreateCommunityRequestDto,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    if (files && files.length > 4) {
      throw new BadRequestException('A maximum of 4 photos is allowed');
    }
    return this.service.createRequest(req.user.sub, body, files);
  }

  @Public()
  @Get()
  searchRequests(@Query() query: SearchCommunityRequestDto) {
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
    @Body() dto: UpdateStatusCommunityRequestDto,
  ) {
    return this.service.updateStatus(req.user.sub, id, dto.status);
  }

  @Post(':id/respond')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(AuthGuard)
  respondToRequest(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: RespondCommunityRequestDto,
  ) {
    return this.service.respondToRequest(req.user.sub, id, dto);
  }

  @Get(':id/responses')
  @UseGuards(AuthGuard)
  getRequestResponses(@Req() req: any, @Param('id') id: string) {
    return this.service.getRequestResponses(req.user.sub, id);
  }
}
