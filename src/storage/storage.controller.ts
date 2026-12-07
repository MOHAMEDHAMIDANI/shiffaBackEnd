import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { StorageService } from './storage.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@ApiTags('Storage')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('storage')
@AuthorizedInHandler('own leave-proof files only (ownsKey)')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  /** Uploads through this endpoint live under leave-proofs/<userId>/ — a user may only replace or delete their own. */
  private ownsKey(userId: string, url?: string | null): boolean {
    if (!url || !userId) return false;
    const key = this.storageService.extractObjectKeyFromUrl('profile', url);
    return !!key && !key.includes('..') && key.startsWith(`leave-proofs/${userId}/`);
  }

  @Post('upload')
  @ApiOperation({ summary: 'Upload file attachment (images and PDFs up to 10MB)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
        previousUrl: {
          type: 'string',
          description: 'URL of previous attachment to replace/delete',
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
      fileFilter: (_req, file, cb) => {
        const allowedMime = [
          'image/jpeg',
          'image/png',
          'image/webp',
          'image/gif',
          'application/pdf',
        ];
        if (allowedMime.includes(file.mimetype)) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException(
              'Unsupported file type. Only images (JPEG, PNG, WEBP, GIF) and PDF documents are allowed.',
            ),
            false,
          );
        }
      },
    }),
  )
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
    @Body('previousUrl') previousUrl?: string,
  ) {
    const userId = req.user?.sub;
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    const { publicUrl, path } = await this.storageService.uploadFile(file, {
      bucket: 'profile',
      folder: `leave-proofs/${userId}`,
      // never delete a file the caller does not own
      previousPublicUrl: this.ownsKey(userId, previousUrl) ? previousUrl : null,
    });

    return {
      url: publicUrl,
      path,
      filename: file.originalname,
      size: file.size,
      mimetype: file.mimetype,
    };
  }

  @Delete('file')
  @ApiOperation({ summary: 'Delete an attachment file by URL' })
  async deleteFile(@Body('url') url: string, @Req() req: any) {
    if (!url) {
      throw new BadRequestException('URL is required');
    }
    // Only allow deleting leave-proofs from profile bucket to prevent arbitrary deletion
    if (this.ownsKey(req.user?.sub, url)) {
      await this.storageService.deleteFromUrl('profile', url);
    }
    return { message: 'File deleted successfully' };
  }
}
