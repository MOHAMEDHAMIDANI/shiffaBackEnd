import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import {
  DoctorSignatureAssetsService,
  SignatureAssetKind,
} from './doctor-signature-assets.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/**
 * The logged-in doctor's own signature / stamp images. No role guard: the
 * service resolves the doctor profile from the user id (an owner who is also a
 * doctor manages theirs too), and refuses anyone without one.
 */
@Controller('doctor/me/signature-assets')
@UseGuards(AuthGuard)
@AuthorizedInHandler('own signature assets only (req.user.sub)')
export class DoctorSignatureAssetsController {
  constructor(private readonly assets: DoctorSignatureAssetsService) {}

  @Get()
  status(@Req() req: any) {
    return this.assets.status(req.user.sub);
  }

  @Get(':kind')
  async read(@Param('kind') kind: SignatureAssetKind, @Req() req: any, @Res() res: Response) {
    const { buffer, mime } = await this.assets.readOwn(req.user.sub, kind);
    res.set({ 'Content-Type': mime, 'Cache-Control': 'private, no-store' });
    res.end(buffer);
  }

  @Post(':kind')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  upload(
    @Param('kind') kind: SignatureAssetKind,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    return this.assets.upload(req.user.sub, kind, file);
  }

  @Delete(':kind')
  remove(@Param('kind') kind: SignatureAssetKind, @Req() req: any) {
    return this.assets.remove(req.user.sub, kind);
  }
}
