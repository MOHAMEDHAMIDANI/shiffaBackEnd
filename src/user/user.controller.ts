import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { UserService } from './user.service';
import {
  UpdateProfileDto,
  InitiateEmailChangeDto,
  InitiatePhoneChangeDto,
  VerifyContactChangeDto,
  UpdateDoctorProfileDto,
  UpdateOwnerProfileDto,
} from './dto/user.dto';
import { FileInterceptor } from '@nestjs/platform-express';
import { StorageService } from 'src/storage/storage.service';

@Controller('user')
@UseGuards(AuthGuard)
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly storageService: StorageService,
  ) {}

  /** GET /user/profile – return the authenticated user's profile */
  @Get('profile')
  async getProfile(@Req() req: Request) {
    return this.userService.getProfile(req.user!.sub);
  }

  /** PATCH /user/profile – update basic info (name, language,) */
  @Patch('profile')
  async updateProfile(@Req() req: Request, @Body() dto: UpdateProfileDto) {
    return this.userService.updateProfile(req.user!.sub, dto);
  }

  @Patch('profile/image')
  // Max 5 MB for profile images — prevents Multer from buffering huge files in RAM
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async uploadDoc(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
  ) {
    const user = await this.userService.getProfile(req.user!.sub);
    if (!user) {
      throw new Error('User not found');
    }
    const { message, path, publicUrl } = await this.storageService.uploadFile(
      file,
      {
        bucket: 'profile',
        folder: 'profile',
        previousPublicUrl: user.profileImageUrl || null,
      },
    );
    if (!publicUrl) {
      throw new Error('Failed to upload file');
    }
    const updated = await this.userService.updateProfileImageUrl(
      req.user!.sub,
      publicUrl,
    );
    if (!updated) {
      throw new Error('Failed to update user profile with image URL');
    }
    return { message, path, publicUrl };
  }
  /** POST /user/change-email/initiate – send OTP to the new email */
  @Post('change-email/initiate')
  async initiateEmailChange(
    @Req() req: Request,
    @Body() dto: InitiateEmailChangeDto,
  ) {
    return this.userService.initiateEmailChange(req.user!.sub, dto);
  }

  /** POST /user/change-email/verify – verify OTP and apply new email */
  @Post('change-email/verify')
  async verifyEmailChange(
    @Req() req: Request,
    @Body() dto: VerifyContactChangeDto,
  ) {
    return this.userService.verifyEmailChange(req.user!.sub, dto);
  }

  /** POST /user/change-phone/initiate – send OTP for phone change */
  @Post('change-phone/initiate')
  async initiatePhoneChange(
    @Req() req: Request,
    @Body() dto: InitiatePhoneChangeDto,
  ) {
    return this.userService.initiatePhoneChange(req.user!.sub, dto);
  }

  /** POST /user/change-phone/verify – verify OTP and apply new phone */
  @Post('change-phone/verify')
  async verifyPhoneChange(
    @Req() req: Request,
    @Body() dto: VerifyContactChangeDto,
  ) {
    return this.userService.verifyPhoneChange(req.user!.sub, dto);
  }

  /** PATCH /user/doctor-profile – update doctor-specific fields */
  @Patch('doctor-profile')
  async updateDoctorProfile(
    @Req() req: Request,
    @Body() dto: UpdateDoctorProfileDto,
  ) {
    return this.userService.updateDoctorProfile(req.user!.sub, dto);
  }

  /** PATCH /user/owner-profile – update clinic-owner-specific fields */
  @Patch('owner-profile')
  async updateOwnerProfile(
    @Req() req: Request,
    @Body() dto: UpdateOwnerProfileDto,
  ) {
    return this.userService.updateOwnerProfile(req.user!.sub, dto);
  }
}
