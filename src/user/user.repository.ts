import { Injectable, Logger } from '@nestjs/common';
import { In, Repository, ILike } from 'typeorm';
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
  /** First user whose stored phone matches any of the given spellings (0…, 213…, +213…). */
  async findOneByPhoneVariants(variants: string[]): Promise<UserEntity | null> {
    if (!variants.length) return null;
    return this.repository.findOne({ where: { phoneNumber: In(variants) } });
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
      where: [
        {
          firstName: ILike(firstName),
          lastName: ILike(lastName),
          phoneNumber,
        },
        {
          firstName: ILike(lastName),
          lastName: ILike(firstName),
          phoneNumber,
        },
      ],
    });
  }

  async findOneByFirstNameAndLastNameAndEmail(
    firstName: string,
    lastName: string,
    email: string,
  ): Promise<UserEntity | null> {
    const normalizedEmail = email.toLowerCase().trim();
    return this.repository.findOne({
      where: [
        {
          firstName: ILike(firstName),
          lastName: ILike(lastName),
          email: normalizedEmail,
        },
        {
          firstName: ILike(lastName),
          lastName: ILike(firstName),
          email: normalizedEmail,
        },
      ],
    });
  }

  async findOneByIdentifierAndNameWithPassword(
    identifier: string,
    firstName?: string,
    lastName?: string,
  ): Promise<UserEntity | null> {
    const qb = this.repository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .addSelect('user.invitationToken')
      .where(
        '(LOWER(user.email) = LOWER(:identifier) OR user.phoneNumber = :identifier)',
        { identifier },
      );

    if (firstName && lastName && firstName.trim() && lastName.trim()) {
      qb.andWhere(
        '((user.firstName ILIKE :fn AND user.lastName ILIKE :ln) OR (user.firstName ILIKE :ln AND user.lastName ILIKE :fn))',
        { fn: firstName.trim(), ln: lastName.trim() },
      );
    } else if (firstName && firstName.trim()) {
      qb.andWhere('(user.firstName ILIKE :name OR user.lastName ILIKE :name)', {
        name: firstName.trim(),
      });
    }

    return qb.getOne();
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
      password: createUserDto.password ?? null,
      passwordSetAt: createUserDto.passwordSetAt ?? null,
      verificationExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const savedUser = await this.repository.save(user);
    return savedUser;
  }

  async findOneByPhoneWithPassword(
    phoneNumber: string,
  ): Promise<UserEntity | null> {
    return this.repository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .addSelect('user.invitationToken')
      .where('user.phoneNumber = :phoneNumber', { phoneNumber })
      .getOne();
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

  async findByEmailOrPhoneWithOtp(
    emailOrPhone: string,
  ): Promise<UserEntity | null> {
    const normalized = emailOrPhone.toLowerCase().trim();
    return this.repository
      .createQueryBuilder('user')
      .addSelect('user.otp')
      .where(
        '(LOWER(user.email) = :identifier OR user.phoneNumber = :identifier)',
        { identifier: normalized },
      )
      .getOne();
  }

  async findByInvitationToken(token: string): Promise<UserEntity | null> {
    return this.repository
      .createQueryBuilder('user')
      .addSelect('user.invitationToken')
      .where('user.invitationToken = :token', { token })
      .getOne();
  }
}
