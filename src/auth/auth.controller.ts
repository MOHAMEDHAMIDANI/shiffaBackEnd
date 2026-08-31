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
import { LoginUserDto, signUpDto } from './dto/auth.dto';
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

  // Stricter rate limiting for auth endpoints: 5 requests per 15 minutes
  @Public()
  // @Throttle({ default: { limit: 5, ttl: 900000 } }) // 5 requests per 15 minutes
  @Post('/signup')
  async signup(
    @Body() signUpDto: signUpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.register(signUpDto, request, response);
  }

  // @Throttle({ default: { limit: 5, ttl: 900000 } }) // 5 requests per 15 minutes
  @Public()
  // @Throttle({ default: { limit: 5, ttl: 900000 } }) // 5 requests per 15 minutes
  @Post('/login')
  async login(
    @Body() LoginUserDto: LoginUserDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.login(LoginUserDto, request, response);
  }

  // @Throttle({ default: { limit: 10, ttl: 900000 } }) // 10 OTP verifications per 15 minutes
  @Public()
  // @Throttle({ default: { limit: 10, ttl: 900000 } }) // 10 OTP verifications per 15 minutes
  @Post('/verifyOtp')
  async verifyOtp(
    @Body() verifyOtpDto: VerifyOtpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.verifyOtp(verifyOtpDto, request, response);
  }

  // @Throttle({ default: { limit: 3, ttl: 900000 } }) // 3 OTP regenerations per 15 minutes
  @Public()
  @Post('/regenerateOtp')
  async regenerateOtp(
    @Body() sendOtpDto: SendOtpDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return await this.authService.regenerateOtp(sendOtpDto, request, response);
  }

  @UseGuards(AuthGuard)
  @Post('/logout')
  async logout(@Req() request: Request, @Res() response: Response) {
    return await this.authService.logout(request, response);
  }

  @Public()
  // @Throttle({ default: { limit: 10, ttl: 900000 } }) // 10 refreshes per 15 minutes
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
    @Body() signUpDto: signUpDto,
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
    @Body() signUpDto: signUpDto,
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
    @Body() signUpDto: signUpDto,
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
    @Body() signUpDto: signUpDto,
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
    @Body() signUpDto: signUpDto,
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
    };
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN)
  @Post('/seed-test-users')
  async seedTestUsers(@Res() response: Response) {
    const result = await this.authService.seedTestUsers();
    return response.json(result);
  }
}
