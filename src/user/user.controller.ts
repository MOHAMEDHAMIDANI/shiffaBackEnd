import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UseGuards,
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

@Controller('user')
@UseGuards(AuthGuard)
export class UserController {
  constructor(private readonly userService: UserService) {}

  /** GET /user/profile – return the authenticated user's profile */
  @Get('profile')
  async getProfile(@Req() req: Request) {
    return this.userService.getProfile(req.user!.sub);
  }

  /** PATCH /user/profile – update basic info (name, language, image) */
  @Patch('profile')
  async updateProfile(
    @Req() req: Request,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.userService.updateProfile(req.user!.sub, dto);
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
