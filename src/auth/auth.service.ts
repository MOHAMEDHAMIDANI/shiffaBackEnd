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
import { VerifyOtpDto } from 'src/otp/dto/verify-otp.dto';
import { OTPExpiredException } from 'src/common/exceptions/custom.exceptions';
import { SendOtpDto } from 'src/otp/dto/send-otp.dto';
import { patientRepository } from 'src/patient/patient.repository';
import { CreateClinicOwnerDto } from 'src/clinic_owner/dto/create-clinic_owner.dto';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
//TODO: Implement proper error handling and logging
//TODO: Implement rate limiting for login and OTP generation
//TODO: Ensure secure storage and transmission of OTPs
//TODO: add notifications and sms service integration
@Injectable()
export class AuthService {
    constructor(
        private readonly configService: ConfigService,
        private readonly jwtService: JwtService,
        private readonly userRepository: UserRepository,
        private readonly patientRepository: patientRepository,
        private readonly OtpService: OtpService,
        private readonly clinicOwnerRepository: ClinicOwnerRepository,
    ) { }
    logger = new Logger(AuthService.name);
    async login(loginDto: LoginUserDto, res: Response) {
        const { firstName, lastName, phoneNumber } = loginDto;
        const user = await this.userRepository.findOneByFirsNameAndLastNameAndPhone(firstName, lastName, phoneNumber);
        if (!user) {
            throw new BadRequestException("User does not exist");
        }
        this.logger.log(`Logging in user with email: ${user.email}, phoneNumber: ${user.phoneNumber} firstName: ${user.firstName} lastName: ${user.lastName} `);
        const otp = await this.OtpService.generateOtp();
        this.logger.log(`Generated OTP: ${otp} for phoneNumber: ${user.phoneNumber}`);
        const hashedOtp = await bcrypt.hash(String(otp), 10);
        await this.userRepository.update(user.id, { otp: hashedOtp, verificationExpiresAt: new Date(Date.now() + 10 * 60 * 1000) });
        return res.send({ message: 'OTP sent to your phone number' });
    }

    async register(createUserDto: signUpDto, res: Response): Promise<Response> {
        const { email, phoneNumber, firstName, lastName } = createUserDto;
        this.logger.log(`Registering user with email: ${email}, phoneNumber: ${phoneNumber} firstName: ${firstName} lastName: ${lastName} `);
        const otp = await this.OtpService.generateOtp()
        this.logger.log(`Generated OTP: ${otp} for phoneNumber: ${phoneNumber}`);
        const hashedOtp = await bcrypt.hash(String(otp), 10);
        const user = await this.userRepository.create({
            firstName: firstName,
            lastName: lastName,
            email: email,
            role: role_type.PATIENT,
            phoneNumber: phoneNumber,
            otp: hashedOtp,
        });
        if (user.role === role_type.PATIENT) {
            await this.patientRepository.attachUserToPatient(user.id);
        }
        return res.send({ message: 'OTP sent to your phone number' });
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
            email : user.email,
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
    async verifyOtp(verifyOtpDto: VerifyOtpDto, res: Response) {
        const { phoneNumber, otp } = verifyOtpDto;
        const isVerified = await this.OtpService.VerifyOtp(verifyOtpDto, res);
        if (isVerified) {
            const user = await this.userRepository.findOneByphoneNumber(phoneNumber);
            await this.issueTokens(user, res);
        } else {
            throw new OTPExpiredException("OTP verification failed or its not valid try again");
        }
    }
    async regenerateOtp(signUpDto: SendOtpDto, res: Response) {
        const message = await this.OtpService.regenerateOtp(signUpDto);
        return res.send({ message });
    }
    async createAdminUser(createUserDto: signUpDto, res: Response): Promise<Response> {
        const { email, phoneNumber, firstName, lastName } = createUserDto;
        this.logger.log(`Registering user as admin  with email: ${email}, phoneNumber: ${phoneNumber} firstName: ${firstName} lastName: ${lastName} `);
        const otp = this.OtpService.generateOtp()
        this.logger.log(`Generated OTP: ${otp} for phoneNumber: ${phoneNumber}`);
        const hashedOtp = await bcrypt.hash(String(otp), 10);
        const user = await this.userRepository.create({
            firstName: firstName,
            lastName: lastName,
            email: email,
            role: role_type.ADMIN,
            phoneNumber: phoneNumber,
            otp: hashedOtp,
        });
        return res.send({ message: 'OTP sent to your phone number' });
    }

    async createClinicOwnerUser(createClinicOwnerDto: CreateClinicOwnerDto, res: Response): Promise<Response> {
        const { user: createUserDto, businessLicense } = createClinicOwnerDto;
        this.logger.log(`Registering user as clinic owner with email: ${createUserDto} , with business license: ${businessLicense} `);
        const { email, phoneNumber, firstName, lastName } = createUserDto;
        const createdUser = await this.userRepository.create({
            firstName: firstName,
            lastName: lastName,
            email: email,
            role: role_type.CLINIC_OWNER,
            phoneNumber: phoneNumber,
            otp: null,
        });
        const clinicOwner = await this.clinicOwnerRepository.createCLinicOwner(businessLicense, createdUser);
        await this.clinicOwnerRepository.save(clinicOwner);
        if(!clinicOwner) throw new BadRequestException("Unable to create clinic owner user");
        return res.send({ message: 'Clinic owner user created successfully' });
    }
}
