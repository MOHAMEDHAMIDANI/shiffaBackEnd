import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { LoginUserDto, signUpDto } from './dto/auth.dto';
import { AuthService } from './auth.service';
import { Request, Response, response } from 'express';
import { VerifyOtpDto } from 'src/otp/dto/verify-otp.dto';
import { SendOtpDto } from 'src/otp/dto/send-otp.dto';
import { CreateClinicOwnerDto } from 'src/clinic_owner/dto/create-clinic_owner.dto';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { AuthGuard } from './auth.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) { }

    @Post('/hello')
    async hello() {
        return "Hello from AuthController"
    }
    @Post('/signup')
    async signup(@Body() signUpDto: signUpDto, @Res() response: Response) {
        return await this.authService.register(signUpDto, response)
    }

    @Post('/login')
    async login(@Body() LoginUserDto: LoginUserDto, @Res() response: Response) {
        return await this.authService.login(LoginUserDto, response)
    }

    @Post('/verifyOtp')
    async verifyOtp(@Body() verifyOtpDto: VerifyOtpDto, @Res() response: Response) {
        return await this.authService.verifyOtp(verifyOtpDto, response)
    }

    @Post('/regenerateOtp')
    async regenerateOtp(@Body() sendOtpDto: SendOtpDto, @Res() response: Response) {
        return await this.authService.regenerateOtp(sendOtpDto, response)
    }
    @Post('/logout')
    async logout(@Res() response: Response) {
        return await this.authService.logout(response)
    }

    @Post('/refreshToken')
    async refreshToken(@Res() response: Response, @Req() request: Request) {
        return await this.authService.refreshToken(request, response)
    }

    @UseGuards(AuthGuard)
    @Post('/verifyToken')
    async verifyToken() {
        return true;
    }
    @Post('/getUserFromToken')
    async getUserFromToken(@Res() response: Response, @Req() request: Request) {
        return await this.authService.getUserFromToken(request.user.sub)
    }
    // @UseGuards(AuthGuard, RolesGuard)
    // @Roles(role_type.ADMIN)
    @Post('/createAdminUser')
    async createAdminUser(@Body() signUpDto: signUpDto, @Res() response: Response) {
        return await this.authService.createAdminUser(signUpDto, response)
    }

    @UseGuards(AuthGuard, RolesGuard)
    @Roles(role_type.ADMIN)
    @Post('/createClinicOwnerUser')
    async createClinicOwnerUser(@Body() createClinicOwnerDto: CreateClinicOwnerDto, @Res() response: Response) {
        return await this.authService.createClinicOwnerUser(createClinicOwnerDto, response)
    }

    @Get('/myProfile')
    @UseGuards(AuthGuard)
    async myProfile(@Req() req: Request) {
        return await this.authService.getUserFromToken(req?.user.sub!)
    }
}
