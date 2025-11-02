import { Controller, Post, Res } from '@nestjs/common';
import { signUpDto } from './dto/auth.dto';
import { AuthService } from './auth.service';
import { Response, response } from 'express';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService : AuthService){}

    @Post('/signup')
    async signup(signUpDto : signUpDto , @Res() response : Response){
        return await this.authService.register(signUpDto , response)
    }   
}
