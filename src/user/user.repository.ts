import { Injectable, Logger } from '@nestjs/common';
import { Repository, ILike } from 'typeorm';
import { UserEntity } from './entity/user.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { v4 as uuidv4 } from 'uuid';
import { createUserDto } from 'src/auth/dto/auth.dto';
import { UserNotFoundException } from 'src/common/exceptions/custom.exceptions';
import { patientRepository } from 'src/patient/patient.repository';
@Injectable()
export class UserRepository {
  constructor(
    @InjectRepository(UserEntity)
    private readonly repository: Repository<UserEntity>,
  ) {}
  logger = new Logger(UserRepository.name);

  async findOneById(id: string): Promise<UserEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findOneByphoneNumber(phoneNumber: string): Promise<UserEntity | null> {
    this.logger.log(`Finding user with phoneNumber: ${phoneNumber}`);
    const user = await this.repository.findOne({
      where: { phoneNumber: phoneNumber },
    });
    if (user) {
      this.logger.log(`User found with phoneNumber: ${phoneNumber}`);
      return user;
    } else {
      this.logger.log(`No user found with phoneNumber: ${phoneNumber}`);
      throw new UserNotFoundException('User not found');
    }
  }

  async findOneByEmail(email: string): Promise<UserEntity | null> {
    this.logger.log(`Finding user with email: ${email}`);
    return this.repository.findOne({ where: { email: email } });
  }

  async findOneByEmailOrPhone(
    email: string,
    phoneNumber: string,
  ): Promise<UserEntity | null> {
    this.logger.log(
      `Finding user with email: ${email} or phoneNumber: ${phoneNumber}`,
    );
    return this.repository.findOne({ where: [{ email }, { phoneNumber }] });
  }

  async findOneByFirsNameAndLastNameAndPhone(
    firstName: string,
    lastName: string,
    phoneNumber: string,
  ): Promise<UserEntity | null> {
    return this.repository.findOne({
      where: {
        firstName: ILike(firstName),
        lastName: ILike(lastName),
        phoneNumber,
      },
    });
  }

  async create(createUserDto: createUserDto): Promise<UserEntity> {
    this.logger.log(
      `Creating user with email: ${createUserDto.email}, phoneNumber: ${createUserDto.phoneNumber} firstName: ${createUserDto.firstName} lastName: ${createUserDto.lastName}`,
    );
    const user = this.repository.create({
      id: uuidv4(),
      email: createUserDto.email,
      firstName: createUserDto.firstName,
      lastName: createUserDto.lastName,
      phoneNumber: createUserDto.phoneNumber,
      otp: createUserDto.otp ? createUserDto.otp : null,
      role: createUserDto.role,
      isActive:
        createUserDto.isActive !== undefined ? createUserDto.isActive : true,
      invitationToken: createUserDto.invitationToken,
      invitationExpiresAt: createUserDto.invitationExpiresAt,
      verificationExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const savedUser = await this.repository.save(user);
    return savedUser;
  }
  async update(id: string, attrs: Partial<UserEntity>): Promise<UserEntity> {
    const user = await this.findOneById(id);
    if (!user) {
      throw new Error('User not found');
    }
    Object.assign(user, attrs);
    return this.repository.save(user);
  }

  async delete(id: string): Promise<void> {
    await this.repository.softDelete(id);
  }
  async findAll(): Promise<UserEntity[]> {
    return this.repository.find();
  }
  async save(user: UserEntity): Promise<UserEntity> {
    return this.repository.save(user);
  }

  async findByEmailOrPhone(emailOrPhone: string): Promise<UserEntity | null> {
    const normalized = emailOrPhone.toLowerCase().trim();
    return this.repository.findOne({
      where: [{ email: normalized }, { phoneNumber: normalized }],
    });
  }

  async findByInvitationToken(token: string): Promise<UserEntity | null> {
    return this.repository.findOne({ where: { invitationToken: token } });
  }
}
