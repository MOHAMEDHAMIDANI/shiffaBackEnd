import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { StorageService } from './storage.service';

@ApiTags('Storage')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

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
    @Body('previousUrl') previousUrl?: string,
  ) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    const { publicUrl, path } = await this.storageService.uploadFile(file, {
      bucket: 'profile',
      folder: 'leave-proofs',
      previousPublicUrl: previousUrl || null,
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
  async deleteFile(@Body('url') url: string) {
    if (!url) {
      throw new BadRequestException('URL is required');
    }
    // Only allow deleting leave-proofs from profile bucket to prevent arbitrary deletion
    if (url.includes('leave-proofs')) {
      await this.storageService.deleteFromUrl('profile', url);
    }
    return { message: 'File deleted successfully' };
  }
}
