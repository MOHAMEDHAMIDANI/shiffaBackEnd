import { Body, Controller, Post, Res } from '@nestjs/common';
import { LoginUserDto, signUpDto } from './dto/auth.dto';
import { AuthService } from './auth.service';
import { Response, response } from 'express';
import { VerifyOtpDto } from 'src/otp/dto/verify-otp.dto';
import { SendOtpDto } from 'src/otp/dto/send-otp.dto';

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

    @Post('/createAdminUser')
    async createAdminUser(@Body() signUpDto: signUpDto, @Res() response: Response) {
        return await this.authService.createAdminUser(signUpDto, response)
    }
}
