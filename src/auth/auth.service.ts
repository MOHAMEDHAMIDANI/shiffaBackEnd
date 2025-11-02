import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { UserRepository } from 'src/user/user.repository';
import { LoginUserDto, signUpDto } from './dto/auth.dto';
import { role_type } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { OtpService } from 'src/otp/otp.service';
@Injectable()
export class AuthService {
    constructor(
        private readonly configService: ConfigService,
        private readonly jwtService: JwtService,
        private readonly userRepository: UserRepository,
        private readonly OtpService: OtpService
    ) { }
    logger = new Logger(AuthService.name);
    async login(loginDto: LoginUserDto, res: Response) {
        const { firstName, lastName, phoneNumber } = loginDto;
        const user = await this.userRepository.findOneByFirsNameAndLastNameAndPhone(firstName, lastName, phoneNumber);

        if (!user) {
            throw new BadRequestException("User does not exist");
        }
    }

    async register(createUserDto: signUpDto, res: Response): Promise<void> {
        const { email, PhoneNumber, firstName, lastName } = createUserDto;
        this.logger.log(`Registering user with email: ${email}, PhoneNumber: ${PhoneNumber} firstName: ${firstName} lastName: ${lastName} `);
        const otp = this.OtpService.generateOtp()
        this.logger.log(`Generated OTP: ${otp} for PhoneNumber: ${PhoneNumber}`);
        const hashedOtp = await bcrypt.hash(otp, 10);
        const user = await this.userRepository.create({
            firstName,
            lastName,
            email,
            role: role_type.PATIENT,
            phoneNumber: PhoneNumber,
            otp: hashedOtp,
        });
        await this.issueTokens(user, res);
    }

    async logout(res: Response) {
        res.clearCookie('access_token');
        res.clearCookie('refresh_token');
        res.send({ message: 'Logged out' });
    }

    private async issueTokens(user: UserEntity, res: Response): Promise<void> {
        const payload = {
            role: user.role,
            phoneNumber: user.phoneNumber,
            sub: user.id
        }
        const accessToken = this.jwtService.sign(payload, {
            secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
            expiresIn: '1d'
        });
        const refreshToken = this.jwtService.sign(payload, {
            secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
            expiresIn: '7d'
        });
        res.cookie('access_token', accessToken, {
            secure: true,
            sameSite: 'none',
        });
        res.cookie('refresh_token', refreshToken, {
            secure: true,
            sameSite: 'none',
        });
        res.send(user);
    }

    async refreshToken(req: Request, res: Response) {
        // const refreshToken = req.cookies['refresh_token'];

        // if (!refreshToken) {
        //     throw new UnauthorizedException('Refresh token not found');
        // }
        // let payload;

        // try {
        //     payload = this.jwtService.verify(refreshToken, {
        //         secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
        //     });
        // } catch (error) {
        //     throw new UnauthorizedException('Invalid or expired refresh token');
        // }
        // const userExists = await this.userService.findOneById(payload.sub);

        // if (!userExists) {
        //     throw new BadRequestException('User no longer exists');
        // }

        // const expiresIn = 15000;
        // const expiration = Math.floor(Date.now() / 1000) + expiresIn;
        // const accessToken = this.jwtService.sign(
        //     { ...payload, exp: expiration },
        //     {
        //         secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
        //     },
        // );
        // res.cookie('access_token', accessToken, { httpOnly: true });

        // return accessToken;
        const refreshToken = req.cookies['refresh_token'];
        console.log(refreshToken);
        if (!refreshToken) {
            throw new UnauthorizedException('Refresh token not found');
        }

        let payload;

        try {
            payload = this.jwtService.verify(refreshToken, {
                secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
            });
        } catch (error) {
            throw new UnauthorizedException('Invalid or expired refresh token');
        }
        const user = await this.userRepository.findOneById(payload.sub);

        if (!user) {
            throw new BadRequestException('User no longer exists');
        }
        const accessToken = this.jwtService.sign(
            { phoneNumber: user.phoneNumber, sub: user.id, role: user.role },
            {
                secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
                expiresIn: '15m',
            }
        );
        const refreshTokenExpiresIn = Math.floor(payload.exp - Date.now() / 1000);
        if (refreshTokenExpiresIn < 60 * 60 * 24) {
            const newRefreshToken = this.jwtService.sign(
                { phoneNumber: user.phoneNumber, sub: user.id, role: user.role },
                {
                    secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
                    expiresIn: '7d',
                }
            );

            res.cookie('refresh_token', newRefreshToken, {
                httpOnly: true,
                secure: true,
                sameSite: 'none',
            });
        }
        res.cookie('access_token', accessToken, {
            httpOnly: true,
            secure: true,
            sameSite: 'none',
        });

        return res.json({ accessToken });

    }

    async getProfileOfUser(id: string) {
        const user = await this.userRepository.findOneById(id);
        if (!user) {
            throw new BadRequestException("User not found");
        }
        return user;
    }
    async getAllUsers() {
        return await this.userRepository.findAll();
    }
    async deleteUser(id: string) {
        await this.userRepository.delete(id);
    }

}
