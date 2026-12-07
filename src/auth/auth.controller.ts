import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
  Query,
  SetMetadata,
} from '@nestjs/common';
import {
  AdminSignUpDto,
  FindEmailDto,
  FindPhoneDto,
  LoginUserDto,
  RecoverEmailConfirmDto,
  RecoverEmailRequestDto,
  RecoverPhoneConfirmDto,
  RecoverPhoneRequestDto,
  ResetPasswordConfirmDto,
  ReauthVerifyDto,
  ResetPasswordRequestDto,
  RestoreAccountDto,
  SetPasswordDto,
  VerifyRestoreOtpDto,
  signUpDto,
} from './dto/auth.dto';
import { AuthService } from './auth.service';
import { Request, Response, response } from 'express';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { VerifyOtpDto } from 'src/otp/dto/verify-otp.dto';
import { SendOtpDto } from 'src/otp/dto/send-otp.dto';
import { CreateClinicOwnerDto } from 'src/clinic_owner/dto/create-clinic_owner.dto';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { AuthGuard } from './auth.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { Throttle } from '@nestjs/throttler';
import { Public } from 'src/common/decorators/public.decorator';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900000 } }) // 5 requests per 15 minutes
  @Post('/signup')
  async signup(
    @Body() signUpDto: signUpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.register(signUpDto, request, response);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 900000 } }) // 20 requests per 15 minutes
  @Post('/login')
  async login(
    @Body() LoginUserDto: LoginUserDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.login(LoginUserDto, request, response);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 900000 } }) // 10 OTP verifications per 15 minutes
  @Post('/verifyOtp')
  async verifyOtp(
    @Body() verifyOtpDto: VerifyOtpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.verifyOtp(verifyOtpDto, request, response);
  }

  /** Resend the code of a sign-in challenge (keeps the same challengeId). */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('/resendChallenge')
  async resendChallenge(
    @Body('challengeId') challengeId: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.resendChallenge(challengeId, request, response);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 900000 } }) // 3 OTP regenerations per 15 minutes
  @Post('/regenerateOtp')
  async regenerateOtp(
    @Body() sendOtpDto: SendOtpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.regenerateOtp(sendOtpDto, request, response);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/restore-account')
  async restoreAccount(
    @Body() restoreAccountDto: RestoreAccountDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.restoreAccount(
      restoreAccountDto,
      request,
      response,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/verify-restore-otp')
  async verifyRestoreOtp(
    @Body() verifyRestoreOtpDto: VerifyRestoreOtpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.verifyRestoreOtp(
      verifyRestoreOtpDto,
      request,
      response,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/find-email')
  async findEmail(
    @Body() findEmailDto: FindEmailDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.findEmail(findEmailDto, request, response);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/find-phone')
  async findPhone(
    @Body() findPhoneDto: FindPhoneDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.findPhone(findPhoneDto, request, response);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/recover-email/request-otp')
  async requestRecoverEmailOtp(
    @Body() dto: RecoverEmailRequestDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.requestRecoverEmailOtp(
      dto,
      request,
      response,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/recover-email/confirm')
  async confirmRecoverEmail(
    @Body() dto: RecoverEmailConfirmDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.confirmRecoverEmail(
      dto,
      request,
      response,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/recover-phone/request-otp')
  async requestRecoverPhoneOtp(
    @Body() dto: RecoverPhoneRequestDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.requestRecoverPhoneOtp(
      dto,
      request,
      response,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/recover-phone/confirm')
  async confirmRecoverPhone(
    @Body() dto: RecoverPhoneConfirmDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.confirmRecoverPhone(
      dto,
      request,
      response,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/reset-password/request-otp')
  async requestResetPasswordOtp(
    @Body() dto: ResetPasswordRequestDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.requestResetPasswordOtp(
      dto,
      request,
      response,
    );
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('/reset-password/confirm')
  async confirmResetPassword(
    @Body() dto: ResetPasswordConfirmDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.confirmResetPassword(
      dto,
      request,
      response,
    );
  }

  /** "Confirm it's you" code for the signed-in account (keeps the session). */
  @Throttle({ default: { limit: 5, ttl: 900000 } })
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('/reauth/request-otp')
  async requestReauthOtp(@Req() req: Request) {
    return this.authService.requestReauthOtp(req.user.sub, req);
  }

  @Throttle({ default: { limit: 10, ttl: 900000 } })
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('/reauth/verify')
  async verifyReauthOtp(@Req() req: Request, @Body() dto: ReauthVerifyDto) {
    return this.authService.verifyReauthOtp(req.user.sub, dto.otp);
  }

  @Throttle({ default: { limit: 5, ttl: 900000 } })
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('/set-password')
  async setPassword(
    @Body() dto: SetPasswordDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return await this.authService.setPassword(req.user.sub, dto, req, res);
  }

  @UseGuards(AuthGuard)
  @Post('/logout')
  async logout(@Req() request: Request, @Res() response: Response) {
    return await this.authService.logout(request, response);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } }) // 60 refreshes per minute
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('/refreshToken')
  async refreshToken(@Res() response: Response, @Req() request: Request) {
    return await this.authService.refreshToken(request, response);
  }

  @UseGuards(AuthGuard)
  @Post('/verifyToken')
  async verifyToken() {
    return true;
  }

  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('/select-context')
  async selectContext(
    @Body() body: { facilityId: string; role: string },
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.selectContext(
      body.facilityId,
      body.role,
      request,
      response,
    );
  }

  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('/getUserFromToken')
  async getUserFromToken(
    @Res() response: Response,
    @Req() request: Request,
    @Query('branchId') branchId?: string,
  ) {
    return await this.authService.getUserFromToken(request.user.sub, branchId);
  }
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN)
  @Post('/createAdminUser')
  async createAdminUser(
    @Body() signUpDto: AdminSignUpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.createAdminUser(signUpDto, request, response);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN)
  @Post('/createClinicOwnerUser')
  async createClinicOwnerUser(
    @Body() createClinicOwnerDto: CreateClinicOwnerDto,
    @Res() response: Response,
  ) {
    return await this.authService.createClinicOwnerUser(
      createClinicOwnerDto,
      response,
    );
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN)
  @Post('/createPharmacyOwnerUser')
  async createPharmacyOwnerUser(
    @Body() signUpDto: AdminSignUpDto,
    @Res() response: Response,
  ) {
    return await this.authService.createOwnerUser(
      signUpDto,
      role_type.PHARMACY_OWNER,
      response,
    );
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN)
  @Post('/createLabOwnerUser')
  async createLabOwnerUser(
    @Body() signUpDto: AdminSignUpDto,
    @Res() response: Response,
  ) {
    return await this.authService.createOwnerUser(
      signUpDto,
      role_type.LAB_OWNER,
      response,
    );
  }

  /**
   * Creates a Hospital Owner account.
   * Hospital owners use the HOSPITAL_OWNER role — the hospital is a Clinic entity
   * with facilityType = HOSPITAL, created afterwards via /clinic/createClinicWithFirstBranch.
   */
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN)
  @Post('/createHospitalOwnerUser')
  async createHospitalOwnerUser(
    @Body() signUpDto: AdminSignUpDto,
    @Res() response: Response,
  ) {
    return await this.authService.createOwnerUser(
      signUpDto,
      role_type.HOSPITAL_OWNER,
      response,
    );
  }

  /**
   * Creates a Radiology Center Owner account.
   */
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN)
  @Post('/createRadiologyOwnerUser')
  async createRadiologyOwnerUser(
    @Body() signUpDto: AdminSignUpDto,
    @Res() response: Response,
  ) {
    return await this.authService.createOwnerUser(
      signUpDto,
      role_type.RADIOLOGY_OWNER,
      response,
    );
  }

  @Get('/myProfile')
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  async myProfile(@Req() req: Request, @Query('branchId') branchId?: string) {
    const user = await this.authService.getUserFromToken(
      req?.user.sub!,
      branchId,
      req?.user?.activeFacilityId ?? null,
    );
    // Re-attach the active context from the JWT payload so the frontend
    // can restore the role/facility on page refresh without re-selecting context.
    return {
      ...user,
      activeRole: req.user?.activeRole ?? (user as any).activeRole ?? null,
      activeFacilityId:
        req.user?.activeFacilityId ?? (user as any).activeFacilityId ?? null,
      activeFacilityType:
        req.user?.activeFacilityType ??
        (user as any).activeFacilityType ??
        null,
      // Owner & doctor of the active clinic: doctor pages open inside the clinic portal
      actsAsDoctor: !!(req.user as any)?.actsAsDoctor,
      ...((req.user as any)?.actsAsDoctor ? { doctorId: (req.user as any).doctorId } : {}),
    };
  }

}
